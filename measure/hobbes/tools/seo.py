#!/usr/bin/env python3
"""
seo.py — fetch each golden page's HTML into raw/, plus whether sitemap.xml and
robots.txt load (once per site). evaluation.py re-parses the HTML with Page.

No API key needed (plain HTML fetch). Retry, per-page cache (*.seo.json), and a
challenge check before anything is cached.
"""

import json
import sys
import urllib.error
import urllib.parse
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from html.parser import HTMLParser

import address
import challenge
from psi import slug
MAX_CONCURRENCY = 4
OPENER = urllib.request.build_opener(address.PublicOnly)   # no redirect may lead to a private address
OG_REQUIRED = ["og:title", "og:image", "og:url", "og:type"]


def cache_path(raw, url):
    return raw / f"{slug(url)}.seo.json"


def site_cache(raw):
    """Cache for the two once-per-site checks (sitemap.xml / robots.txt presence)."""
    return raw / "site.seo.json"


class Page(HTMLParser):
    """Pulls the SEO-relevant bits out of one page in a single pass."""

    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.title = ""
        self._in_title = False
        self.metas = {}          # name/property (lowercased) -> content
        self.headings = []       # heading levels in document order
        self.h1 = 0

    def handle_starttag(self, tag, attrs):
        a = dict(attrs)
        if tag == "title":
            self._in_title = True
        elif tag == "meta":
            key = a.get("name") or a.get("property")
            if key:
                self.metas[key.lower()] = a.get("content", "") or ""
        elif tag in ("h1", "h2", "h3", "h4", "h5", "h6"):
            lvl = int(tag[1])
            self.headings.append(lvl)
            if lvl == 1:
                self.h1 += 1

    def handle_endtag(self, tag):
        if tag == "title":
            self._in_title = False

    def handle_data(self, data):
        if self._in_title:
            self.title += data


def fetch(url, fresh, raw, tries=4, timeout=30):
    """Returns {html, xrobots, final_url} or None. 4xx → page issue, no retry."""
    cf = cache_path(raw, url)
    if not fresh and cf.exists():
        print(f"  ⤿ cached {url}", file=sys.stderr, flush=True)
        return json.loads(cf.read_text())
    req = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0 (HobbesSEO)"})
    last = None
    for attempt in range(1, tries + 1):
        try:
            with OPENER.open(req, timeout=timeout) as r:
                charset = r.headers.get_content_charset() or "utf-8"
                data = {
                    "html": r.read().decode(charset, "replace"),
                    "xrobots": r.headers.get("X-Robots-Tag", "") or "",
                    "final_url": r.geturl(),
                }
            challenge.check(url, 200, _quick_title(data["html"]), data["html"])
            cf.write_text(json.dumps(data))
            print(f"  ✓ {url}", file=sys.stderr, flush=True)
            return data
        except urllib.error.HTTPError as e:
            body = e.read().decode("utf-8", "replace")
            challenge.check(url, e.code, _quick_title(body), body)
            if 400 <= e.code < 500:
                print(f"  ✗ {url}: HTTP {e.code}", file=sys.stderr, flush=True)
                return None
            last = f"HTTP {e.code}"
        except (urllib.error.URLError, TimeoutError) as e:
            last = str(e)
        print(f"  retry {attempt}/{tries} ({url}): {last}", file=sys.stderr, flush=True)
    print(f"  ✗ GAVE UP {url}: {last}", file=sys.stderr, flush=True)
    return None


def head_ok(levels):
    """No skipped level going deeper (h2 -> h4 fails). Going back up is fine."""
    prev = 0
    for lvl in levels:
        if prev and lvl > prev + 1:
            return False
        prev = lvl
    return True


def site_file(root, path):
    try:
        req = urllib.request.Request(root + path, headers={"User-Agent": "Mozilla/5.0"})
        with OPENER.open(req, timeout=20) as r:
            return "✓" if r.status == 200 else "✗"
    except Exception:
        return "✗"


def _quick_title(html):
    p = Page()
    p.feed(html)
    return p.title


def capture(raw, urls, fresh):
    """Fetch each golden page's HTML into raw/*.seo.json and the two site-level
    files (sitemap.xml, robots.txt presence) into raw/site.seo.json."""
    with ThreadPoolExecutor(max_workers=min(MAX_CONCURRENCY, len(urls))) as ex:
        list(ex.map(lambda lu: fetch(lu[1], fresh, raw), urls))
    sc = site_cache(raw)
    if fresh or not sc.exists():
        root = "{0.scheme}://{0.netloc}".format(urllib.parse.urlparse(urls[0][1]))
        sc.write_text(json.dumps({
            "sitemap.xml": site_file(root, "/sitemap.xml"),
            "robots.txt": site_file(root, "/robots.txt"),
        }))

