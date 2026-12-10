#!/usr/bin/env python3
"""
server.py — the measurement container's HTTP contract. One job at a time.

  GET  /health   200
  POST /lab      {"device": "mobile"|"desktop", "pages": [{"url", "label"?}]}
  POST /site     {"pages": [...], "sample_path"?: "/products/"}
  POST /findings {"pages": [...], "files": {"<name>": "<file text>"}}
  POST /resolve  {"pages": [{"url"}]}

/findings takes the raw/ files a catalog reads (crawl.json, and <slug>-<device>.psi.json,
.axe.json, .seo.json) and answers 200 with findings.json ({"systems", "findings",
"markdown"}), 400 for a bad body, 409 while a job runs, or 422 with {"error", "message"}
when the catalog can't be built (no crawl.json) or takes over FINDINGS_TIMEOUT. It's one
reply, not a stream. The body may be up to 64 MiB.

/resolve answers 200 with {"url"}, where the first page's URL leads after its redirects, or 422
with "address" for a private address and "locked" for a site behind a password.

/lab and /site answer with NDJSON: {"file", "text"} for each file in raw/ (Lighthouse runs as they
land, the rest when the job ends), {"early"} after /lab's first run, then {"done": {"versions"}} or {"error", "message"}.
A stream that ends with neither means the container died.
"""

import json
import os
import re
import select
import shutil
import signal
import socket
import subprocess
import sys
import tempfile
import threading
import time
import urllib.parse
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

HERE = Path(__file__).resolve().parent
JOB = HERE / "hobbes" / "tools" / "job.py"
VERSIONS_FILE = HERE / "versions.json"
MAX_BODY = 64 * 1024
MAX_FINDINGS_BODY = 64 * 1024 * 1024
MAX_PAGES = 10
FINDINGS_TIMEOUT = 60   # seconds. A catalog takes about one
# \w is Unicode-aware, so it covers every str.isalnum() character psi.slug keeps.
FILE_NAME = re.compile(r"[\w-]{1,120}\.(psi|axe|seo)\.json|crawl\.json")

busy = threading.Lock()


def toml_str(value):
    """A TOML basic string. JSON escapes everything TOML needs escaped except DEL, and
    ensure_ascii=False keeps non-BMP characters as themselves (TOML has no surrogate pairs)."""
    if "\x7f" in value:
        raise ValueError("control characters aren't allowed")
    value.encode()
    return json.dumps(value, ensure_ascii=False)


def validate(path, body):
    """The request, checked. Returns (hobbes.toml text, extra job args) or raises ValueError.
    The URLs started out as user input, so this is the trust boundary."""
    if not isinstance(body, dict):
        raise ValueError("body must be an object")
    args = []
    if path == "/lab":
        if body.get("device") not in ("mobile", "desktop"):
            raise ValueError("device must be mobile or desktop")
        args = [body["device"]]
    pages = body.get("pages")
    if not isinstance(pages, list) or not 1 <= len(pages) <= MAX_PAGES:
        raise ValueError(f"pages must be a list of 1 to {MAX_PAGES}")
    lines = []
    for page in pages:
        if not isinstance(page, dict) or not isinstance(page.get("url"), str):
            raise ValueError("each page needs a url")
        u = urllib.parse.urlsplit(page["url"])
        if u.scheme not in ("http", "https") or not u.hostname:
            raise ValueError("each url must be http(s) with a host")
        lines += ["[[golden_path]]", f"url = {toml_str(page['url'])}"]
        if "label" in page:
            if not isinstance(page["label"], str) or not 0 < len(page["label"]) <= 64:
                raise ValueError("label must be a string of 1 to 64 characters")
            lines.append(f"label = {toml_str(page['label'])}")
    sample = body.get("sample_path")
    if path == "/site" and sample is not None:
        if not isinstance(sample, str) or not sample.startswith("/") or len(sample) > 200:
            raise ValueError("sample_path must start with /")
        lines += ["[cycle]", f"sample_path = {toml_str(sample)}"]
    return "\n".join(lines) + "\n", args


def validate_files(body):
    """The raw/ files of a /findings body, checked: flat names the tools read, JSON text contents."""
    files = body.get("files")
    if not isinstance(files, dict) or not files:
        raise ValueError("files must be an object of file names to text")
    for name, text in files.items():
        if not FILE_NAME.fullmatch(name) or len(name.encode()) > 255:
            raise ValueError(f"bad file name: {name[:60]}")
        if not isinstance(text, str):
            raise ValueError(f"{name} must be a string")
        try:
            text.encode()
        except UnicodeEncodeError:
            raise ValueError(f"{name} has a lone surrogate") from None
        try:
            json.loads(text)
        except ValueError:
            raise ValueError(f"{name} isn't valid JSON") from None
    return files


class Handler(BaseHTTPRequestHandler):
    def log_message(self, *a):
        pass

    def reply(self, status, text="", content_type=None):
        data = text.encode()
        self.send_response(status)
        if content_type:
            self.send_header("Content-Type", content_type)
        self.send_header("Content-Length", str(len(data)))
        # HTTP/1.0 closes after each reply. Unannounced, the caller reuses the dead connection.
        self.send_header("Connection", "close")
        self.end_headers()
        self.wfile.write(data)

    def event(self, obj):
        self.wfile.write(json.dumps(obj).encode() + b"\n")
        self.wfile.flush()

    def send_file(self, f):
        self.event({"file": f.name, "text": f.read_text(errors="replace")})

    def do_GET(self):
        self.reply(200 if self.path == "/health" else 404)

    def do_POST(self):
        if self.path not in ("/lab", "/site", "/findings", "/resolve"):
            return self.reply(404)
        files = {}
        try:
            length = int(self.headers.get("Content-Length", ""))
            if not 0 < length <= (MAX_FINDINGS_BODY if self.path == "/findings" else MAX_BODY):
                raise ValueError("body too large or missing")
            body = json.loads(self.rfile.read(length))
            toml, args = validate(self.path, body)
            if self.path == "/findings":
                files = validate_files(body)
        except ValueError as e:   # json.JSONDecodeError is a ValueError
            return self.reply(400, str(e))
        if not busy.acquire(blocking=False):
            return self.reply(409, "A job is already running")
        run = Path(tempfile.mkdtemp(prefix="hobbes-"))
        mode = self.path.lstrip("/")
        reply = None
        try:
            (run / "hobbes.toml").write_text(toml)
            if mode in ("findings", "resolve"):
                reply = self.run_once(run, mode, files)
            else:
                self.send_response(200)
                self.send_header("Content-Type", "application/x-ndjson")
                self.send_header("Connection", "close")
                self.end_headers()
                self.close_connection = True
                self.run_job(run, mode, args)
        finally:
            shutil.rmtree(run, ignore_errors=True)
            busy.release()
        # Only now: the caller may send its next job as soon as it has the reply.
        if reply:
            self.reply(*reply, "application/json")

    def start_job(self, run, mode, *args):
        """job.py on run/, watched for the caller hanging up. Returns (proc, gone)."""
        env = {**os.environ, "HOBBES_TOML": str(run / "hobbes.toml")}
        # Its own process group, so stopping it reaches node, Chrome, and SiteOne too.
        proc = subprocess.Popen([sys.executable, str(JOB), mode, str(run), *args],
                                stdout=subprocess.PIPE, text=True, env=env, start_new_session=True)
        gone = threading.Event()
        threading.Thread(target=self.watch_caller, args=(proc, gone), daemon=True).start()
        return proc, gone

    def run_once(self, run, mode, files):
        """A job with one JSON reply, read from <run>/<mode>.json. Returns (status, text), or
        None when the caller has gone."""
        (run / "raw").mkdir()
        for name, text in files.items():
            (run / "raw" / name).write_text(text)
        proc, gone = self.start_job(run, mode)
        try:
            stdout, _ = proc.communicate(timeout=FINDINGS_TIMEOUT)
        except subprocess.TimeoutExpired:
            stop(proc)
            proc.communicate()
            failure = {"error": "timeout", "message": f"{mode} took over {FINDINGS_TIMEOUT} s"}
            return 422, json.dumps(failure)
        if gone.is_set():
            return None
        out = run / f"{mode}.json"
        if proc.returncode == 0 and out.exists():
            return 200, out.read_text()
        failure = {"error": "failed", "message": f"{mode} failed"}
        try:
            failure = json.loads(stdout.strip().splitlines()[-1])
        except (IndexError, ValueError):
            pass
        return 422, json.dumps(failure)

    def run_job(self, run, mode, args):
        proc, gone = self.start_job(run, mode, *args)
        sent, failure = set(), None
        try:
            for line in proc.stdout:
                ev = json.loads(line)
                if "file" in ev:
                    self.send_file(run / "raw" / ev["file"])
                    sent.add(ev["file"])
                elif "early" in ev:
                    self.event(ev)
                else:
                    failure = ev
            if gone.is_set():
                return
            if proc.wait() == 0:
                for f in sorted((run / "raw").iterdir()):
                    if f.name not in sent:
                        self.send_file(f)
                self.event({"done": {"versions": json.loads(VERSIONS_FILE.read_text())}})
            else:
                self.event(failure or {"error": "failed", "message": "Measurement failed"})
        except (BrokenPipeError, ConnectionResetError):
            gone.set()
            stop(proc)   # the caller went away. Don't keep measuring for no one
        finally:
            proc.stdout.close()
            proc.wait()

    def watch_caller(self, proc, gone):
        """Stops the job when the caller hangs up, even while the job writes nothing. The
        request is read in full, so the socket turns readable only at EOF."""
        while proc.poll() is None and not gone.is_set():
            try:
                readable, _, _ = select.select([self.connection], [], [], 0.5)
            except OSError:
                return   # the handler closed the socket, which it does only after the job ends
            try:
                hung_up = readable and not self.connection.recv(1, socket.MSG_PEEK)
            except OSError:
                hung_up = True
            if hung_up:
                gone.set()
                stop(proc)


def stop(proc):
    """SIGTERM to the job's whole group, so Puppeteer can close Chrome, and wait until every
    process in it has exited. SIGKILL what's left after 10 s. macOS answers EPERM, not ESRCH,
    for a group whose processes are all zombies, so both mean nothing is left to stop."""
    for sig in (signal.SIGTERM, signal.SIGKILL):
        try:
            os.killpg(proc.pid, sig)
        except (ProcessLookupError, PermissionError):
            return
        for _ in range(100):
            proc.poll()   # reap job.py, or it would keep the group alive
            try:
                os.killpg(proc.pid, 0)
            except (ProcessLookupError, PermissionError):
                return
            time.sleep(0.1)


def make_server(port):
    return ThreadingHTTPServer(("0.0.0.0", port), Handler)


if __name__ == "__main__":
    make_server(8080).serve_forever()
