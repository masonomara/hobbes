import http.client
import json
import os
import socket
import sys
import tempfile
import threading
import time
import tomllib
import unittest
from pathlib import Path
from unittest import mock

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent))
import server

LAB_BODY = {"device": "mobile", "pages": [{"url": "https://example.test/", "label": "Home"}]}


def labeled(body, label):
    """body with one page whose label tells FAKE_JOB how to behave."""
    return {**body, "pages": [{"url": "https://example.test/", "label": label}]}


def wait_for(condition, seconds=5):
    for _ in range(int(seconds / 0.05)):
        if condition():
            return
        time.sleep(0.05)

# A stand-in for hobbes/tools/job.py: `fake_job.py <mode> <run_dir> [device]`.
FAKE_JOB = """
import json, sys, time
from pathlib import Path
mode, run = sys.argv[1], Path(sys.argv[2])
raw = run / "raw"; raw.mkdir(exist_ok=True)
behavior = (run / "hobbes.toml").read_text()
if "silent" in behavior:   # a child that outlives a plain kill of this process, then no output
    import subprocess
    child = subprocess.Popen([sys.executable, "-c", "import time; time.sleep(60)"])
    Path(__import__("os").environ["FAKE_CHILD_PID"]).write_text(str(child.pid))
    time.sleep(60)
if "slow" in behavior:
    time.sleep(2)
if "challenge" in behavior:
    print(json.dumps({"error": "challenge", "message": "blocked"}), flush=True); sys.exit(3)
if mode == "findings":
    if not (raw / "crawl.json").exists():
        print(json.dumps({"error": "failed", "message": "crawl.json is missing"}), flush=True); sys.exit(1)
    (run / "findings.json").write_text(json.dumps({"systems": [], "findings": [], "markdown": "# x"}))
    sys.exit(0)
if mode == "resolve":
    if "private" in behavior:
        print(json.dumps({"error": "address", "message": "http://10.0.0.1/"}), flush=True); sys.exit(1)
    (run / "resolve.json").write_text(json.dumps({"url": "https://www.example.test/"}))
    sys.exit(0)
(raw / "a.json").write_text('{"n": 1}')
print(json.dumps({"file": "a.json"}), flush=True)
if "early" in behavior:
    print(json.dumps({"early": [{"key": "k", "system": "Images"}]}), flush=True)
(raw / "b.json").write_text('{"n": 2}')
"""


class Validation(unittest.TestCase):
    def check_bad(self, path, body):
        with self.assertRaises(ValueError):
            server.validate(path, body)

    def test_each_bad_body_is_rejected(self):
        self.check_bad("/lab", [])
        self.check_bad("/lab", {**LAB_BODY, "device": "tablet"})
        self.check_bad("/lab", {"pages": LAB_BODY["pages"]})
        self.check_bad("/lab", {**LAB_BODY, "pages": []})
        self.check_bad("/lab", {**LAB_BODY, "pages": [{"url": "https://example.test/"}] * 11})
        self.check_bad("/lab", {**LAB_BODY, "pages": ["https://example.test/"]})
        self.check_bad("/lab", {**LAB_BODY, "pages": [{"url": "file:///etc/passwd"}]})
        self.check_bad("/lab", {**LAB_BODY, "pages": [{"url": "https:///nohost"}]})
        self.check_bad("/lab", {**LAB_BODY, "pages": [{"url": "https://example.test/", "label": "x" * 100}]})
        self.check_bad("/site", {"pages": LAB_BODY["pages"], "sample_path": "products"})
        self.check_bad("/lab", {**LAB_BODY, "pages": [{"url": "https://example.test/\x7f"}]})
        self.check_bad("/lab", {**LAB_BODY, "pages": [{"url": "https://example.test/\ud800"}]})
        self.check_bad("/lab", {**LAB_BODY, "pages": [{"url": "https://example.test/", "label": "\ud800"}]})
        self.check_bad("/site", {"pages": LAB_BODY["pages"], "sample_path": "/\ud800"})

    def test_a_valid_body_becomes_toml_the_tools_can_read(self):
        body = {"device": "desktop", "pages": [
            {"url": "https://example.test/", "label": 'Ho"me\\'},
            {"url": "https://example.test/collections/all"}]}
        toml, args = server.validate("/lab", body)
        parsed = tomllib.loads(toml)
        self.assertEqual(args, ["desktop"])
        self.assertEqual(parsed["golden_path"][0], {"url": "https://example.test/", "label": 'Ho"me\\'})
        self.assertEqual(parsed["golden_path"][1], {"url": "https://example.test/collections/all"})
        self.assertNotIn("cycle", parsed)

    def test_non_ascii_and_control_characters_survive_the_toml(self):
        label = "Café 😀\ttab\nline"
        toml, _ = server.validate("/lab", {"device": "mobile", "pages": [{"url": "https://example.test/é", "label": label}]})
        page = tomllib.loads(toml)["golden_path"][0]
        self.assertEqual((page["url"], page["label"]), ("https://example.test/é", label))

    def test_site_carries_sample_path(self):
        toml, args = server.validate("/site", {"pages": LAB_BODY["pages"], "sample_path": "/products/"})
        self.assertEqual(args, [])
        self.assertEqual(tomllib.loads(toml)["cycle"]["sample_path"], "/products/")


FINDINGS_BODY = {"pages": LAB_BODY["pages"], "files": {"crawl.json": "{}", "a-mobile.psi.json": "{}"}}


class Http(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        job = Path(self.tmp.name) / "fake_job.py"
        job.write_text(FAKE_JOB)
        versions = Path(self.tmp.name) / "versions.json"
        versions.write_text('{"lighthouse": "13.7.0"}')
        self.enterContext(mock.patch.object(server, "JOB", job))
        self.enterContext(mock.patch.object(server, "VERSIONS_FILE", versions))
        self.httpd = server.make_server(0)
        self.port = self.httpd.server_address[1]
        threading.Thread(target=self.httpd.serve_forever, daemon=True).start()
        self.addCleanup(self.httpd.server_close)
        self.addCleanup(self.httpd.shutdown)

    def post(self, path, body, raw=False):
        c = http.client.HTTPConnection("127.0.0.1", self.port, timeout=10)
        c.request("POST", path, body if raw else json.dumps(body), {"Content-Type": "application/json"})
        r = c.getresponse()
        return r.status, r.read().decode()

    def start_slow_lab(self):
        """A /lab job that holds the lock for about 2 s. Join the returned thread."""
        first = threading.Thread(target=self.post, args=("/lab", labeled(LAB_BODY, "slow")))
        first.start()
        wait_for(server.busy.locked)
        return first

    def test_findings_rejects_bad_file_names_and_values(self):
        for name in ("../x.psi.json", "a/b.psi.json", "x.txt", "中" * 120 + ".psi.json"):
            body = {**FINDINGS_BODY, "files": {name: "{}", "crawl.json": "{}"}}
            self.assertEqual(self.post("/findings", body)[0], 400, name)
        body = {**FINDINGS_BODY, "files": {"crawl.json": {"a": 1}}}
        self.assertEqual(self.post("/findings", body)[0], 400)
        self.assertEqual(self.post("/findings", {**FINDINGS_BODY, "files": []})[0], 400)

    def test_findings_rejects_a_lone_surrogate_in_a_file(self):
        body = {**FINDINGS_BODY, "files": {"crawl.json": '{"a": "\ud800"}'}}
        self.assertEqual(self.post("/findings", body)[0], 400)

    def test_findings_rejects_a_file_that_is_not_json_by_name(self):
        body = {**FINDINGS_BODY, "files": {"crawl.json": "{}", "a-mobile.psi.json": "{trunc"}}
        status, text = self.post("/findings", body)
        self.assertEqual(status, 400)
        self.assertIn("a-mobile.psi.json", text)

    def test_findings_accepts_a_non_ascii_slug(self):
        body = {**FINDINGS_BODY, "files": {"crawl.json": "{}", "https___ex_com_café-mobile.psi.json": "{}"}}
        self.assertEqual(self.post("/findings", body)[0], 200)

    def test_findings_rejects_a_body_over_the_cap(self):
        s = socket.create_connection(("127.0.0.1", self.port))
        s.sendall(b"POST /findings HTTP/1.1\r\nHost: x\r\n"
                  + f"Content-Length: {server.MAX_FINDINGS_BODY + 1}\r\n\r\n".encode())
        self.assertIn(b" 400 ", s.recv(100))
        s.close()

    def test_findings_without_crawl_json_is_422(self):
        body = {**FINDINGS_BODY, "files": {"a-mobile.psi.json": "{}"}}
        status, text = self.post("/findings", body)
        self.assertEqual(status, 422)
        self.assertEqual(json.loads(text), {"error": "failed", "message": "crawl.json is missing"})

    def test_findings_replies_with_findings_json(self):
        status, text = self.post("/findings", FINDINGS_BODY)
        self.assertEqual(status, 200)
        self.assertEqual(sorted(json.loads(text)), ["findings", "markdown", "systems"])

    def test_findings_while_a_job_runs_is_409(self):
        first = self.start_slow_lab()
        self.assertEqual(self.post("/findings", FINDINGS_BODY)[0], 409)
        first.join()

    def test_health(self):
        c = http.client.HTTPConnection("127.0.0.1", self.port, timeout=5)
        c.request("GET", "/health")
        self.assertEqual(c.getresponse().status, 200)

    def test_bad_requests_get_400_and_unknown_paths_404(self):
        self.assertEqual(self.post("/lab", "not json", raw=True)[0], 400)
        self.assertEqual(self.post("/lab", {**LAB_BODY, "device": "tablet"})[0], 400)
        self.assertEqual(self.post("/elsewhere", LAB_BODY)[0], 404)

    def test_a_job_streams_sent_files_then_the_rest_then_done(self):
        status, text = self.post("/lab", LAB_BODY)
        self.assertEqual(status, 200)
        events = [json.loads(line) for line in text.splitlines()]
        self.assertEqual(events[0], {"file": "a.json", "text": '{"n": 1}'})
        self.assertEqual(events[1], {"file": "b.json", "text": '{"n": 2}'})
        self.assertEqual(events[2], {"done": {"versions": {"lighthouse": "13.7.0"}}})
        self.assertEqual(len(events), 3)

    def test_early_findings_reach_the_caller_before_the_job_ends(self):
        _, text = self.post("/lab", labeled(LAB_BODY, "early"))
        events = [json.loads(line) for line in text.splitlines()]
        self.assertEqual(events[1], {"early": [{"key": "k", "system": "Images"}]})
        self.assertIn("done", events[-1])

    def test_resolve_replies_with_the_final_url_or_422(self):
        status, text = self.post("/resolve", {"pages": LAB_BODY["pages"]})
        self.assertEqual((status, json.loads(text)), (200, {"url": "https://www.example.test/"}))
        status, text = self.post("/resolve", labeled({}, "private"))
        self.assertEqual((status, json.loads(text)["error"]), (422, "address"))

    def test_every_reply_says_the_connection_closes(self):
        for method, path, body in (("GET", "/health", None), ("POST", "/lab", {}), ("POST", "/lab", LAB_BODY),
                                   ("POST", "/findings", FINDINGS_BODY), ("POST", "/nope", {})):
            with self.subTest(f"{method} {path}"):
                c = http.client.HTTPConnection("127.0.0.1", self.port, timeout=10)
                c.request(method, path, json.dumps(body) if body is not None else None)
                r = c.getresponse()
                r.read()
                self.assertEqual(r.headers["Connection"], "close")

    def test_a_failed_job_ends_with_its_error_and_no_done(self):
        status, text = self.post("/lab", labeled(LAB_BODY, "challenge"))
        events = [json.loads(line) for line in text.splitlines()]
        self.assertEqual(events, [{"error": "challenge", "message": "blocked"}])

    def test_a_second_job_while_one_runs_gets_409(self):
        first = self.start_slow_lab()
        self.assertEqual(self.post("/lab", LAB_BODY)[0], 409)
        first.join()
        self.assertEqual(self.post("/lab", LAB_BODY)[0], 200)

    def test_a_caller_that_goes_away_stops_a_silent_job_and_its_children(self):
        for path, body in (("/lab", LAB_BODY), ("/findings", FINDINGS_BODY)):
            with self.subTest(path):
                self.hang_up(path, body)

    def hang_up(self, path, body):
        pid_file = Path(self.tmp.name) / "child.pid"
        pid_file.unlink(missing_ok=True)
        self.enterContext(mock.patch.dict(os.environ, FAKE_CHILD_PID=str(pid_file)))
        data = json.dumps(labeled(body, "silent")).encode()
        s = socket.create_connection(("127.0.0.1", self.port))
        s.sendall(f"POST {path} HTTP/1.1\r\nHost: x\r\nContent-Type: application/json\r\n".encode()
                  + f"Content-Length: {len(data)}\r\n\r\n".encode() + data)
        wait_for(lambda: pid_file.exists() and pid_file.read_text())
        child = int(pid_file.read_text())
        s.close()
        wait_for(lambda: not server.busy.locked() and not alive(child), seconds=10)
        self.assertFalse(alive(child))
        self.assertEqual(self.post(path, body)[0], 200)

    def test_findings_that_run_too_long_get_422_and_free_the_lock(self):
        with mock.patch.object(server, "FINDINGS_TIMEOUT", 0.5):
            status, text = self.post("/findings", labeled(FINDINGS_BODY, "slow"))
        self.assertEqual(status, 422)
        self.assertEqual(json.loads(text)["error"], "timeout")
        wait_for(lambda: not server.busy.locked())
        self.assertEqual(self.post("/findings", FINDINGS_BODY)[0], 200)


def alive(pid):
    try:
        os.kill(pid, 0)
    except ProcessLookupError:
        return False
    return True


if __name__ == "__main__":
    unittest.main()
