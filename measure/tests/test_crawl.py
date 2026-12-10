import http.server
import json
import os
import re
import socket
import sys
import tempfile
import threading
import unittest
import urllib.error
from pathlib import Path
from unittest import mock

HERE = Path(__file__).resolve().parent
os.environ["HOBBES_TOML"] = str(HERE / "fixtures" / "hobbes.toml")
sys.path.insert(0, str(HERE.parent / "hobbes" / "tools"))
import crawl

ARG_LIMIT = 128 * 1024   # Linux's MAX_ARG_STRLEN


class Command(unittest.TestCase):
    def run_crawl(self, pages, full=True):
        seen = {}

        def run(cmd, **kw):
            seen["cmd"] = cmd
            conf = next((a.split("=", 1)[1] for a in cmd if a.startswith("--config-file=")), None)
            seen["config"] = Path(conf).read_text() if conf else ""
            out = next(a.split("=", 1)[1] for a in cmd if a.startswith("--output-json-file="))
            Path(out).write_text(json.dumps({}))
            return mock.Mock(returncode=0)

        with tempfile.TemporaryDirectory() as tmp, \
             mock.patch.object(crawl, "expand_sitemap", side_effect=[pages if isinstance(pages, Exception) else (pages, [])]), \
             mock.patch.object(crawl.shutil, "which", return_value="/bin/siteone-crawler"), \
             mock.patch.object(crawl.subprocess, "run", side_effect=run):
            crawl.run_crawl(True, Path(tmp) / "crawl.json", full=full)
        return seen

    def test_no_argument_reaches_128_kib_for_a_large_sitemap(self):
        pages = [f"https://example.test/products/a-fairly-long-product-handle-{i}" for i in range(20_000)]
        seen = self.run_crawl(pages)
        self.assertTrue(all(len(a.encode()) < ARG_LIMIT for a in seen["cmd"]))
        self.assertLess(sum(len(a.encode()) for a in seen["cmd"]), ARG_LIMIT)
        regexes = [line.split("=", 1)[1] for line in seen["config"].splitlines()
                   if line.startswith("--include-regex=")]
        self.assertGreater(len(regexes), 1)
        self.assertTrue(all(len(r.encode()) < ARG_LIMIT for r in regexes))
        for page in (pages[0], pages[-1], pages[12_345] + "/"):
            self.assertTrue(any(re.search(r, page) for r in regexes), page)
        self.assertFalse(any(re.search(r, "https://example.test/products/other") for r in regexes))


    def pages_crawled(self, sitemap):
        config = self.run_crawl(sitemap, full=False)["config"]
        return re.sub(r"\\", "", config)

    def test_a_site_with_no_sitemap_or_an_empty_one_crawls_the_measured_page(self):
        missing = [urllib.error.HTTPError("https://example.test/sitemap.xml", code, "", {}, None) for code in (404, 410)]
        for sitemap in (*missing, []):
            with self.subTest(sitemap):
                self.assertEqual(self.pages_crawled(sitemap), "--include-regex=^(https://example.test/)/?$\n")

    def test_a_sitemap_that_errors_still_fails(self):
        with self.assertRaises(SystemExit):
            self.run_crawl(urllib.error.HTTPError("https://example.test/sitemap.xml", 500, "", {}, None))


class SelectPages(unittest.TestCase):
    def test_at_most_200_pages_are_kept_and_the_same_ones_each_time(self):
        pages = [f"https://example.test/blog/{i:04}" for i in range(1_000)]
        products = [f"https://example.test/products/{i:04}" for i in range(1_000)]
        for sample_path, sitemap in (("/products/", pages + products), ("", pages)):
            with self.subTest(sample_path), mock.patch.object(crawl.config, "sample_path", return_value=sample_path):
                chosen, _ = crawl.select_pages(sitemap, False)
                self.assertGreater(len(chosen), 100)
                self.assertLessEqual(len(chosen), 200)
                self.assertEqual(crawl.select_pages(sitemap, False)[0], chosen)
        self.assertEqual(len(crawl.select_pages(pages, True)[0]), 1_000)

    def test_a_site_just_past_the_limit_keeps_200_pages(self):
        for total in (201, 399, 401):
            pages = [f"https://example.test/blog/{i:04}" for i in range(total)]
            with self.subTest(total), mock.patch.object(crawl.config, "sample_path", return_value=""):
                chosen, _ = crawl.select_pages(pages, False)
                self.assertEqual(len(set(chosen)), 200)
                self.assertEqual(crawl.select_pages(pages, False)[0], chosen)


class Sitemap(http.server.BaseHTTPRequestHandler):
    """A site whose sitemap index points its children elsewhere."""

    def log_message(self, *a):
        pass

    def do_GET(self):
        host = self.headers["Host"]
        if self.path == "/redirect-sitemap.xml":
            self.send_response(302)
            self.send_header("Location", "http://10.0.0.1/sitemap.xml")
            self.end_headers()
            return
        if self.path == "/sitemap.xml":
            children = ["file:///etc/sitemap.xml", "http://169.254.169.254/latest/sitemap.xml",
                        f"http://{host}/redirect-sitemap.xml", f"http://{host}/pages-sitemap.xml"]
            body = "<sitemapindex>" + "".join(f"<sitemap><loc>{c}</loc></sitemap>" for c in children) + "</sitemapindex>"
        else:
            body = f"<urlset><url><loc>http://{host}/about</loc></url></urlset>"
        data = body.encode()
        self.send_response(200)
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)


class ExpandSitemap(unittest.TestCase):
    def test_children_off_the_sites_host_are_refused_including_through_a_redirect(self):
        httpd = http.server.ThreadingHTTPServer(("127.0.0.1", 0), Sitemap)
        threading.Thread(target=httpd.serve_forever, daemon=True).start()
        self.addCleanup(httpd.server_close)
        self.addCleanup(httpd.shutdown)
        root = f"http://127.0.0.1:{httpd.server_address[1]}/"
        with mock.patch.object(socket, "create_connection", wraps=socket.create_connection) as connect:
            pages, notes = crawl.expand_sitemap(root)
        self.assertEqual(pages, [root + "about"])
        self.assertEqual(len(notes), 3, notes)
        self.assertTrue(all("refused" in n for n in notes), notes)
        self.assertEqual({c.args[0][0] for c in connect.call_args_list}, {"127.0.0.1"})


if __name__ == "__main__":
    unittest.main()
