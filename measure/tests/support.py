"""Shared by the tests: puts measure/ and its tools on the import path, with the fixture config.
Import it before any tool."""
import os
import sys
import tempfile
import threading
import unittest
from http.server import ThreadingHTTPServer
from pathlib import Path

HERE = Path(__file__).resolve().parent
FIXTURES = HERE / "fixtures"
TOOLS = HERE.parent / "hobbes" / "tools"
os.environ["HOBBES_TOML"] = str(FIXTURES / "hobbes.toml")
sys.path[:0] = [str(TOOLS), str(HERE.parent)]


class TmpDir(unittest.TestCase):
    """A test with a temporary folder, self.tmp."""

    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.tmp = Path(tmp.name)


def serve(test, httpd):
    """Runs httpd until the test ends. Returns its port."""
    threading.Thread(target=httpd.serve_forever, daemon=True).start()
    test.addCleanup(httpd.server_close)
    test.addCleanup(httpd.shutdown)
    return httpd.server_address[1]


def serve_handler(test, handler):
    return serve(test, ThreadingHTTPServer(("127.0.0.1", 0), handler))
