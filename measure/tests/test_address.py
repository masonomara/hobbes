import http.server
import json
import os
import socket
import subprocess
import sys
import tempfile
import threading
import unittest
from pathlib import Path
from unittest import mock

HERE = Path(__file__).resolve().parent
TOOLS = HERE.parent / "hobbes" / "tools"
os.environ["HOBBES_TOML"] = str(HERE / "fixtures" / "hobbes.toml")
sys.path.insert(0, str(TOOLS))
import address
import seo

ADDRESSES = {"public.test": "93.184.216.34", "private.test": "10.0.0.1"}


def lookup(host, port, *a, **kw):
    """Names resolve as ADDRESSES says. A connection, which names its port, lands on this machine."""
    ip = ADDRESSES.get(host, host) if port is None else "127.0.0.1"
    family = socket.AF_INET6 if ":" in ip else socket.AF_INET
    return [(family, socket.SOCK_STREAM, 6, "", (ip, port or 0))]


class Site(http.server.BaseHTTPRequestHandler):
    def log_message(self, *a):
        pass

    def do_GET(self):
        port = self.server.server_address[1]
        moved = {"/": f"http://public.test:{port}/home", "/to-private": f"http://private.test:{port}/",
                 "/shop": "/password"}
        status = {"/missing": 404, "/login": 401}.get(self.path, 200)
        self.send_response(302 if self.path in moved else status)
        if self.path in moved:
            self.send_header("Location", moved[self.path])
        self.send_header("Content-Length", "0")
        self.end_headers()


class Address(unittest.TestCase):
    def setUp(self):
        httpd = http.server.ThreadingHTTPServer(("127.0.0.1", 0), Site)
        threading.Thread(target=httpd.serve_forever, daemon=True).start()
        self.addCleanup(httpd.server_close)
        self.addCleanup(httpd.shutdown)
        self.site = f"http://public.test:{httpd.server_address[1]}"
        self.enterContext(mock.patch.object(socket, "getaddrinfo", side_effect=lookup))

    def test_private_addresses_are_refused(self):
        for host in ("127.0.0.1", "10.0.0.1", "172.16.0.1", "192.168.1.1", "100.64.0.1", "169.254.169.254", "0.0.0.0",
                     "[::1]", "[fc00::1]", "[fe80::1]", "[::ffff:127.0.0.1]", "private.test"):
            with self.subTest(host), self.assertRaises(address.NotPublic):
                address.resolve(f"http://{host}/")

    def test_a_name_with_one_private_address_is_refused(self):
        both = lookup("public.test", None) + lookup("private.test", None)
        with mock.patch.object(socket, "getaddrinfo", return_value=both), self.assertRaises(address.NotPublic):
            address.resolve("http://public.test/")

    def test_redirects_are_followed_to_the_last_public_url(self):
        self.assertEqual(address.resolve(f"{self.site}/"), f"{self.site}/home")

    def test_a_public_url_that_redirects_to_a_private_one_is_refused(self):
        with self.assertRaises(address.NotPublic):
            address.resolve(f"{self.site}/to-private")

    def test_a_404_is_still_an_answer(self):
        self.assertEqual(address.resolve(f"{self.site}/missing"), f"{self.site}/missing")

    def test_a_401_and_a_password_page_are_locked(self):
        for path in ("/login", "/shop"):
            with self.subTest(path), self.assertRaises(address.Locked):
                address.resolve(self.site + path)


    def test_the_seo_fetches_refuse_a_redirect_to_a_private_address(self):
        with tempfile.TemporaryDirectory() as tmp:
            with self.assertRaises(address.NotPublic):
                seo.fetch(f"{self.site}/to-private", True, Path(tmp))
            self.assertEqual(list(Path(tmp).iterdir()), [])
        self.assertEqual(seo.site_file(self.site, "/to-private"), "✗")


class Job(unittest.TestCase):
    def test_a_private_url_ends_the_job_with_an_address_error(self):
        with tempfile.TemporaryDirectory() as tmp:
            toml = Path(tmp) / "hobbes.toml"
            toml.write_text('[[golden_path]]\nurl = "http://127.0.0.1/"\n')
            r = subprocess.run([sys.executable, str(TOOLS / "job.py"), "resolve", tmp], capture_output=True, text=True,
                               env={**os.environ, "HOBBES_TOML": str(toml)})
        self.assertEqual((r.returncode, json.loads(r.stdout)), (1, {"error": "address", "message": "http://127.0.0.1/"}))


if __name__ == "__main__":
    unittest.main()
