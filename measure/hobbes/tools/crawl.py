#!/usr/bin/env python3
"""
crawl.py — whole-site SiteOne crawl into raw/crawl.json. The counts and the
per-URL detail feed the findings catalog (evaluation.py).

Covers what the golden-path tools can't: every URL on the site.

DRIVEN BY THE SITEMAP, for a reproducible page set. Earlier cycles seeded a
link-discovery crawl from the homepage with a hard URL cap. The sample wandered
(200→164 pages) because the host throttled a different random subset each run and
the cap truncated the rest, so cycle-over-cycle counts were noise. Now we expand
the sitemap to the authoritative page list (SiteOne does NOT recurse a nested
sitemap *index*, so we expand it here), serve it as one flat sitemap on localhost,
and crawl exactly that set: pinned with --include-regex, gentle pace so 429s stay
near zero, no truncation. Same sitemap → same pages → comparable numbers.
"""

import html
import http.server
import json
import re
import shutil
import socketserver
import subprocess
import sys
import tempfile
import threading
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path

import config
from psi import DEFAULT_URLS  # single source of truth for the site

BIN = "siteone-crawler"
UA = "hobbes-baseline/1.0 (+SiteOne sitemap crawl)"
# Pace: hosts often rate-limit site HTML hard (a leaky bucket — a burst of ~33
# pages then 429 for the rest), and SiteOne has no 429 retry, so a throttled page
# is a lost page and the sample wanders again. We stay UNDER the limit: 1 req/s,
# 1 worker, serialized. Images are skipped. alt/heading/SEO/security are HTML/
# header checks that don't need the bytes. Pulling hundreds of images would both
# crawl for hours and, ironically, was the only thing diluting the origin
# hit-rate. We replace that dilution with a low rate instead. Image weight/format
# is judged on the golden path by PSI.
LIMITS = ["--max-reqs-per-sec=1", "--workers=1", "--timeout=15",
          "--disable-images", "--regex-filtering-only-for-pages"]

# Default crawl is a STRATIFIED SAMPLE, not the whole sitemap: every distinct
# low-volume page type every cycle, plus a fixed deterministic slice of the one
# high-volume type (named by [cycle].sample_path, e.g. "/products/"). That type is
# template-driven, so a slice reveals the same template-level issues (missing
# description, heading order, missing alt) as the whole would, without hammering
# the host past its throttle. With no sample_path set, every page is in it.
# Either way it stops at MAX_PAGES.
# full=True overrides this and crawls the entire sitemap (slow, for an occasional
# complete audit). The sample is deterministic, so the page set — and the counts —
# are identical every cycle.
SAMPLE_SIZE = 100   # how many of the high-volume page type to keep when subsampling
MAX_PAGES = 200     # at 1 request a second, a site with thousands of other pages would take hours


def select_pages(pages, full):
    """Choose the crawl set from the full sitemap. Returns (chosen, note).
    Subsamples the one high-volume page type named by [cycle].sample_path. Keeps
    at most MAX_PAGES. full=True takes every page."""
    pat = config.sample_path()
    if full:
        return pages, "full sitemap"
    if not pat:
        return _cap(pages, "all pages (no sample_path set)")
    bucket = [p for p in pages if pat in p]
    other = [p for p in pages if pat not in p]
    if len(bucket) > SAMPLE_SIZE:
        step = len(bucket) // SAMPLE_SIZE           # deterministic: every Nth, sorted
        sample = bucket[::step][:SAMPLE_SIZE]
    else:
        sample = bucket
    chosen = sorted(set(other) | set(sample))
    note = f"all {len(other)} other + {len(sample)}/{len(bucket)} '{pat}' sampled"
    return _cap(chosen, note)


def _cap(pages, note):
    """MAX_PAGES pages, evenly spread, so the same sitemap always gives the same set."""
    if len(pages) <= MAX_PAGES:
        return pages, note
    chosen = [pages[i * len(pages) // MAX_PAGES] for i in range(MAX_PAGES)]
    return chosen, f"{note}, then {len(chosen)}/{len(pages)} kept"


def site_root():
    p = urllib.parse.urlparse(DEFAULT_URLS[0][1])
    return f"{p.scheme}://{p.netloc}/"


class Refused(Exception):
    """A sitemap URL off the site's own host. A hostile sitemap can't send the fetch elsewhere."""


def _check_host(url, host):
    u = urllib.parse.urlsplit(url)
    if u.scheme not in ("http", "https") or u.netloc.lower() != host.lower():
        raise Refused(f"refused {u.scheme}://{u.netloc}: not the site's host")


def _fetch(url, host):
    """GET a sitemap on `host` only, following redirects only on `host`."""
    class SameHost(urllib.request.HTTPRedirectHandler):
        def redirect_request(self, req, fp, code, msg, headers, newurl):
            _check_host(newurl, host)
            return super().redirect_request(req, fp, code, msg, headers, newurl)

    _check_host(url, host)
    req = urllib.request.Request(url, headers={"User-Agent": UA})
    opener = urllib.request.build_opener(SameHost)
    return opener.open(req, timeout=30).read().decode("utf-8", "replace")


def _locs(xml):
    return [html.unescape(m.strip()) for m in re.findall(r"<loc>\s*([^<]+?)\s*</loc>", xml)]


def _is_page(url):
    """A crawlable HTML page — a clean path with no file extension. Page URLs are
    extensionless paths. This drops child sitemaps (.xml) and non-HTML sitemap
    entries like /agents.md or /robots.txt."""
    last = urllib.parse.urlparse(url).path.rstrip("/").rsplit("/", 1)[-1]
    return "." not in last


def expand_sitemap(root):
    """The authoritative page list. SiteOne crawls a *flat* sitemap but does NOT
    recurse a sitemap *index* (many hosts serve `sitemap.xml` as an index of
    child sitemaps), so we expand it here. Fetch the index, follow each child,
    collect every non-sitemap <loc>. Returns (sorted unique pages, note)."""
    host = urllib.parse.urlsplit(root).netloc
    idx = _fetch(root + "sitemap.xml", host)
    top = _locs(idx)
    pages, notes = [], []
    if "<sitemapindex" in idx:
        for child in top:
            if child.lower().rstrip("/").split("?")[0].endswith(".xml") or "sitemap" in child.lower():
                try:
                    pages += [u for u in _locs(_fetch(child, host)) if _is_page(u)]
                except Exception as e:
                    notes.append(f"child sitemap failed ({child.split('/')[-1].split('?')[0]}): {e}")
            elif _is_page(child):
                pages.append(child)
    else:                                   # already a flat sitemap
        pages = [u for u in top if _is_page(u)]
    return sorted(set(pages)), notes


def serve_flat_sitemap(pages):
    """Serve the expanded page list as one flat sitemap on an ephemeral localhost
    port. SiteOne is seeded here, then crawls the real (external) page URLs via
    --allowed-domain-for-crawling. Returns (httpd, seed_url). The caller shuts it down."""
    body = ('<?xml version="1.0" encoding="UTF-8"?>\n'
            '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n'
            + "".join(f"<url><loc>{html.escape(u)}</loc></url>\n" for u in pages)
            + "</urlset>\n").encode("utf-8")

    class Handler(http.server.BaseHTTPRequestHandler):
        def do_GET(self):
            self.send_response(200)
            self.send_header("Content-Type", "application/xml")
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)

        def log_message(self, *a):
            pass

    httpd = socketserver.TCPServer(("127.0.0.1", 0), Handler)
    threading.Thread(target=httpd.serve_forever, daemon=True).start()
    return httpd, f"http://127.0.0.1:{httpd.server_address[1]}/sitemap.xml"


PIN_REGEX_BYTES = 64 * 1024


def pin_regexes(pages):
    """PCREs that together match exactly the sitemap pages (optional trailing slash).
    With --regex-filtering-only-for-pages this pins crawled *pages* to the sitemap
    set — no link-discovery wander — while assets still load for analysis. Split so
    no one regex nears Linux's 128 KiB limit on a single argument or line."""
    chunks, chunk, size = [], [], 0
    for u in pages:
        e = re.escape(u)
        n = len(e.encode()) + 1   # +1 for the "|" separator
        if chunk and size + n > PIN_REGEX_BYTES:
            chunks.append(chunk)
            chunk, size = [], 0
        chunk.append(e)
        size += n
    chunks.append(chunk)
    return ["^(" + "|".join(c) + ")/?$" for c in chunks]


def run_crawl(fresh, cache, full=False):
    if not fresh and cache.exists():
        print(f"  ⤿ cached crawl ({cache.name})", file=sys.stderr, flush=True)
        return json.loads(cache.read_text())
    if not shutil.which(BIN):
        sys.exit(f"✗ {BIN} not found — install: brew install janreges/tap/siteone-crawler")
    root = site_root()
    # The hostname alone: with a port, SiteOne crawls the pages but its security analyzer skips them.
    host = urllib.parse.urlparse(root).hostname

    print(f"… expanding sitemap for {root}", file=sys.stderr, flush=True)
    try:
        sitemap, notes = expand_sitemap(root)
    except urllib.error.HTTPError as e:
        if e.code not in (404, 410):
            sys.exit(f"✗ could not read sitemap ({e}).")
        sitemap, notes = [], ["no sitemap"]
    except Exception as e:
        sys.exit(f"✗ could not read sitemap ({e}). The crawl is sitemap-driven; "
                 f"confirm {root}sitemap.xml is reachable.")
    for n in notes:
        print(f"  ⚠ {n}", file=sys.stderr, flush=True)
    if not sitemap:   # plenty of sites have none. The measured pages are still worth checking
        sitemap = sorted({url for _, url in DEFAULT_URLS})
    pages, sample_note = select_pages(sitemap, full)
    print(f"  ✓ {len(sitemap)} pages in sitemap → crawling {len(pages)} ({sample_note})",
          file=sys.stderr, flush=True)

    httpd, seed = serve_flat_sitemap(pages)
    print(f"… crawling {len(pages)} pages (1 req/s, 1 worker, images off) — be patient",
          file=sys.stderr, flush=True)
    # Two durable outputs in raw/: the JSON and the HTML report. The JSON drops all per-analysis detail, so we ALSO
    # emit the HTML report — the only place SiteOne writes the offending element,
    # its occurrence count, and the affected URLs — and parse it into _detail below.
    # The default tmp/ text dump stays off. Seed from the localhost flat sitemap.
    # Pin pages to the chosen set. Allow crawling/asset-loading on the real domain.
    report = cache.parent / "crawl-report.html"
    # The pinning regexes go in a config file, not argv: every sitemap page can be thousands
    # of URLs. It's kept out of raw/, which is the job's output.
    pins = tempfile.NamedTemporaryFile("w", suffix=".conf", delete=False)
    pins.write("".join(f"--include-regex={r}\n" for r in pin_regexes(pages)))
    pins.close()
    cmd = [BIN, f"--url={seed}", f"--config-file={pins.name}",
           f"--allowed-domain-for-crawling={host}",
           "--allowed-domain-for-external-files=*",
           f"--max-visited-urls={len(pages) * 2 + 1000}",
           "--output=json", f"--output-json-file={cache}",
           f"--output-html-report={report}",
           "--output-text-file=",
           "--hide-progress-bar", "--no-color"] + LIMITS
    try:
        r = subprocess.run(cmd, stdout=subprocess.DEVNULL)
    finally:
        httpd.shutdown()
        Path(pins.name).unlink()
    if r.returncode != 0 or not cache.exists():
        sys.exit(f"✗ crawl failed (exit {r.returncode}).")
    data = json.loads(cache.read_text())
    try:                                     # parse the report detail into the JSON
        data["_detail"] = parse_html_report(report.read_text(errors="replace"))
    except Exception as e:                   # detail is a bonus — never sink the crawl
        print(f"  ⚠ could not parse HTML report detail ({e})", file=sys.stderr, flush=True)
        data["_detail"] = {}
    data["_sitemapPages"] = len(sitemap)
    data["_sampledPages"] = len(pages)
    data["_sampleNote"] = sample_note
    data["_full"] = full
    cache.write_text(json.dumps(data))
    print(f"  ✓ crawl complete · {cache.name}", file=sys.stderr, flush=True)
    return data


def capture(raw, fresh, full):
    """Crawl the whole site into raw/crawl.json (or reuse the cache)."""
    return run_crawl(fresh, raw / "crawl.json", full)


def table_rows(tables, name):
    return (tables.get(name) or {}).get("rows") or []


# ── HTML-report detail ────────────────────────────────────────────────────────
# SiteOne's JSON drops the per-analysis detail: results[].extras is empty, and
# tables.accessibility (etc.) carry only critical/warning counts. The element-level
# detail — the offending markup, its occurrence count, and the affected URLs —
# lives ONLY in the HTML report. So we emit the report, parse it, and fold the
# detail into crawl.json. Each analyzer (accessibility, best-practices, security)
# renders a detail table of Severity · Occurs · Detail (element markup) · Affected
# URLs. One parser pulls them all.
_DETAIL_DOMAINS = ("accessibility", "best-practices", "security", "seo")
_GENERIC_TBL = {"table", "table-bordered", "table-hover", "table-sortable",
                "table-with-show-more", "table-compact"}


def _cell_text(td):
    return re.sub(r"\s+", " ", re.sub(r"<[^>]+>", " ", html.unescape(td))).strip()


def _cell_value(td):
    """The detail cell stores the raw element markup in data-value (it survives
    HTML-encoding cleanly). SiteOne writes the sentinel 'complex-data' when the
    value is too complex for the attribute — fall back to the cell text then."""
    m = re.search(r"data-value='([^']*)'", td)
    v = html.unescape(m.group(1)).strip() if m else ""
    return v if v and v != "complex-data" else _cell_text(td)


def parse_html_report(report_html):
    """Every SiteOne analyzer detail table → {domain: [row]}, where a row is
    {analysis, severity, occurs, detail, urls}. Only the severity-based detail
    tables are pulled (Severity + Affected URLs columns); per-URL metadata tables
    are left to the JSON. A table is attributed to the nearest preceding domain
    summary table. Best-effort — a parse failure returns whatever was read."""
    out = {}
    for tm in re.finditer(r"<table id='[^']*'[^>]*class='([^']*)'[^>]*>(.*?)</table>",
                          report_html, re.S):
        classes, body = tm.group(1), tm.group(2)
        analysis = next((c for c in classes.split() if c not in _GENERIC_TBL), None)
        if not analysis:
            continue
        ths = [_cell_text(t).lower() for t in re.findall(r"<th[^>]*>(.*?)</th>", body, re.S)]
        if "severity" not in ths or not any("affected url" in t for t in ths):
            continue
        pre = report_html[: tm.start()]
        at, dom = -1, "other"
        for d in _DETAIL_DOMAINS:
            for sm in re.finditer(r"<table id='[^']*'[^>]*class='[^']*\b" + re.escape(d)
                                  + r"\b[^']*'", pre):
                if sm.start() > at:
                    at, dom = sm.start(), d
        for r in re.findall(r"<tr[^>]*>(.*?)</tr>", body, re.S):
            tds = re.findall(r"<td[^>]*>.*?</td>", r, re.S)
            if len(tds) < 4:
                continue
            sev = _cell_text(tds[0]).lower()
            if sev not in ("critical", "warning", "notice", "ok"):
                continue
            out.setdefault(dom, []).append({
                "analysis": analysis,
                "severity": sev,
                "occurs": int(re.sub(r"\D", "", _cell_text(tds[1])) or 0),
                "detail": _cell_value(tds[2]),
                "urls": re.findall(r'href="([^"]+)"', tds[3]),
            })
    return out


def detail_rows(data, *, analysis=None, domain=None):
    """Parsed HTML-report detail rows, filtered by analysis class (e.g.
    'missing-aria-labels') or domain ('accessibility'). Empty if the report
    wasn't parsed (an old cache) — callers fall back to the count tables."""
    rows = []
    for dom, drows in (data.get("_detail") or {}).items():
        if domain and dom != domain:
            continue
        for r in drows:
            if analysis and r.get("analysis") != analysis:
                continue
            rows.append(r)
    return rows


def rollup_texts(data):
    """Every headline line SiteOne computed — summary items + quality-score
    deduction reasons. Page-level counts ('52 page(s) with …') live ONLY here,
    not in the per-URL tables, so findings read them from this rollup."""
    texts = [i.get("text", "") for i in ((data.get("summary") or {}).get("items") or [])]
    for c in ((data.get("qualityScores") or {}).get("categories")) or []:
        for d in (c.get("deductions") or []):
            texts.append(d.get("reason", ""))
    return texts


def count_for(texts, needle):
    """First integer in the first rollup line that mentions `needle` (case-
    insensitive), else 0. E.g. count_for(t, 'skipped heading') -> 52."""
    nl = needle.lower()
    for t in texts:
        if nl in t.lower():
            m = re.search(r"\d+", t)
            if m:
                return int(m.group())
    return 0


def header_set(tables, name):
    """A security header counts as 'set' only if the crawl flagged no critical/
    warning responses for it. If it's absent from the table, nothing flagged it."""
    for r in table_rows(tables, "security"):
        if (r.get("header") or "").lower() == name.lower():
            return int(r.get("critical") or 0) == 0 and int(r.get("warning") or 0) == 0
    return True
