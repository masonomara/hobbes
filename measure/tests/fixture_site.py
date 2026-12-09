#!/usr/bin/env python3
"""A tiny site for smoke.sh: python3 fixture_site.py PORT. Pages come from fixtures/site/,
/sitemap.xml lists them under the Host the caller used, /blocked is a Cloudflare challenge, and
/blocked-untitled is the same challenge under a title challenge.py doesn't list."""
import sys
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

FIXTURES = Path(__file__).resolve().parent / "fixtures"
SITE = FIXTURES / "site"
PAGES = ["/", "/products/a", "/products/b"]


class Handler(BaseHTTPRequestHandler):
    def log_message(self, *a):
        pass

    def send(self, status, body, content_type="text/html; charset=utf-8"):
        data = body.encode()
        self.send_response(status)
        self.send_header("Content-Type", content_type)
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def do_GET(self):
        path = self.path.split("?")[0]
        if path == "/blocked":
            return self.send(403, (FIXTURES / "challenge-cloudflare.html").read_text())
        if path == "/blocked-untitled":
            page = (FIXTURES / "challenge-cloudflare.html").read_text()
            return self.send(403, page.replace("<title>Just a moment...</title>", "<title>Fixture Shop</title>"))
        if path == "/sitemap.xml":
            host = self.headers["Host"]
            locs = "".join(f"<url><loc>http://{host}{p}</loc></url>" for p in PAGES)
            return self.send(200, f'<?xml version="1.0"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">{locs}</urlset>', "application/xml")
        if path == "/robots.txt":
            return self.send(200, "User-agent: *\nAllow: /\n", "text/plain")
        name = "index.html" if path == "/" else path.strip("/") + ".html"
        file = SITE / name
        if file.is_file():
            return self.send(200, file.read_text())
        self.send(404, "<title>Not found</title>")


if __name__ == "__main__":
    ThreadingHTTPServer(("0.0.0.0", int(sys.argv[1])), Handler).serve_forever()
