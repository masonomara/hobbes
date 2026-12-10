#!/usr/bin/env python3
"""
psi.py — Lighthouse for the golden path, as PSI-shaped docs in raw/.

Each page×device is measured RUNS times and the MEDIAN run (by performance score) is
kept. Single-run lab scores swing too much to compare cycle-to-cycle (a page drew perf
89 then 73 an hour apart).

ENGINE: Hobbes runs Lighthouse locally (lab.mjs, in the measurement container) and
emits PSI-shaped docs, so no API key is needed. Lab only: no CrUX field data.
capture() writes the median doc and the per-run files. ranges() summarises the runs.
"""

import hashlib
import json
import statistics
import subprocess
import sys
from collections import Counter
from pathlib import Path

import address
import challenge
from config import golden_path

DEFAULT_URLS = golden_path()
# Never two Lighthouse runs at once on one machine: they'd skew each other's timings.
# One device per container, one run at a time.
RUNS = 5
LAB = Path(__file__).resolve().parent.parent.parent / "lab.mjs"   # the Node runner, next to hobbes/ in the image


def _hazel_slug(url):
    return "".join(c if c.isalnum() else "_" for c in url)[:80]


def slug(url):
    """The filename stem for a URL. Hazel's evaluation.py rebuilds it on its own, so it stays
    Hazel's unless truncation could make two measured pages share a file."""
    short = _hazel_slug(url)
    if len(url) <= 80 or {u for _, u in golden_path() if _hazel_slug(u) == short} == {url}:
        return short
    return f"{short}-{hashlib.sha1(url.encode()).hexdigest()[:8]}"


def cache_path(raw, url, strategy):
    return raw / f"{slug(url)}-{strategy}.psi.json"


def run_cache_path(raw, url, strategy, i):
    """One run's doc, run 0 to RUNS-1, for ranges(). The selected median is written to
    cache_path(), the canonical doc findings read, so downstream sees one coherent run."""
    return raw / f"{slug(url)}-{strategy}-r{i}.psi.json"


def axe_path(raw, url, strategy):
    return raw / f"{slug(url)}-{strategy}.axe.json"


def unique_labels(urls):
    """(label, url) pairs with each repeated label made unique by its URL, so pages that share
    a label (two /products/... URLs without labels) don't overwrite each other."""
    counts = Counter(label for label, _ in urls)
    return [(f"{label} ({url})" if counts[label] > 1 else label, url) for label, url in urls]


def perf_score(d):
    """Performance category score 0–1 of a PSI doc, or -1 if absent."""
    s = (d or {}).get("lighthouseResult", {}).get("categories", {}).get("performance", {}).get("score")
    return s if s is not None else -1.0


def median_run(runs):
    """The median PSI doc by performance score. Lighthouse's own guidance for a
    stable number is the median *run*, not per-metric medians (which would build an
    incoherent frankenstein doc). Returns one real, internally-consistent run. Runs with no
    score are left out, as ranges() leaves them out, so the two medians match."""
    ordered = sorted([d for d in runs if perf_score(d) >= 0] or runs, key=perf_score)
    return ordered[len(ordered) // 2]


def run_lab(mode, url, device, timeout):
    """Runs lab.mjs. On a timeout it sends SIGTERM first, so Puppeteer can close Chrome:
    SIGKILL would leave Chrome running."""
    with subprocess.Popen(["node", str(LAB), mode, url, device], stdout=subprocess.PIPE,
                          stderr=subprocess.PIPE, text=True) as p:
        try:
            out, err = p.communicate(timeout=timeout)
        except subprocess.TimeoutExpired:
            p.terminate()
            try:
                p.communicate(timeout=10)
            except subprocess.TimeoutExpired:
                p.kill()
            raise
    return subprocess.CompletedProcess(p.args, p.returncode, out, err)


def read_lab(url, stdout):
    """lab.mjs's output as (doc, page), with `_page` split off. Raises Challenged when a
    challenge page stood in for the page."""
    d = json.loads(stdout)
    page = d.pop("_page")
    if page.get("private"):
        raise address.NotPublic(page["private"])
    challenge.check(url, page["status"], page["title"], page["html"])
    return d, page


def fetch(url, strategy, tries=2, timeout=150):
    """One local Lighthouse run, as a PSI-shaped doc, or None after `tries` failures.
    Raises Challenged when a challenge page stood in for the page: that run is never
    scored, and the job stops."""
    last = None
    for attempt in range(1, tries + 1):
        try:
            r = run_lab("lighthouse", url, strategy, timeout)
            if r.returncode == 0:
                d, _ = read_lab(url, r.stdout)
                if not d["lighthouseResult"].get("runtimeError"):
                    return d
                last = d["lighthouseResult"]["runtimeError"].get("code")
            else:
                last = r.stderr.strip()[-300:]
        except subprocess.TimeoutExpired:
            last = f"timed out after {timeout}s"
        print(f"  retry {attempt}/{tries} ({strategy} {url}): {last}", file=sys.stderr, flush=True)
    print(f"  ✗ GAVE UP {strategy} {url}: {last}", file=sys.stderr, flush=True)
    return None


def score(lh, cat):
    """A category's score 0–100, or None if absent."""
    s = lh.get("categories", {}).get(cat, {}).get("score")
    return round(s * 100) if s is not None else None


def audit(lh, aid, rounded):
    """An audit's number (milliseconds for a timing) put through `rounded`, or None if absent."""
    v = lh.get("audits", {}).get(aid, {}).get("numericValue")
    return rounded(v) if v is not None else None


def a11y_audit_failed(audit):
    """The single predicate for 'this accessibility audit failed': a binary
    axe-core check that scored 0. evaluation.py's A11Y catalog rides this. Manual
    checks (keyboard, screen reader, focus) come back as 'manual' scoreDisplayMode
    and are intentionally excluded. Those stay human."""
    return audit.get("scoreDisplayMode") == "binary" and audit.get("score") == 0


def capture(raw, label, url, strategy, on_run=None):
    """Run Lighthouse RUNS times on a page into raw/ — the median to cache_path() and each run to
    run_cache_path(). `on_run(path)` fires as each run lands. One run at a time, so a Challenged
    run stops everything after it."""
    runs = []
    for i in range(RUNS):
        print(f"… running {label} {strategy} (run {i+1}/{RUNS})", file=sys.stderr, flush=True)
        d = fetch(url, strategy)
        if d is not None:
            path = run_cache_path(raw, url, strategy, i)
            path.write_text(json.dumps(d))
            runs.append(d)
            if on_run:
                on_run(path)
    if not runs:
        return
    med = median_run(runs)
    cache_path(raw, url, strategy).write_text(json.dumps(med))
    spread = sorted(round(perf_score(d) * 100) for d in runs if perf_score(d) >= 0)
    print(f"  ✓ {label} {strategy} — perf {round(perf_score(med)*100)} "
          f"(median of {len(runs)}: {'/'.join(map(str, spread)) or '—'})",
          file=sys.stderr, flush=True)


def _seconds(ms):
    return round(ms / 1000, 2)


def _metrics(lh):
    """One run's value for every row of ranges(), None where the run has none."""
    return {
        "perf": score(lh, "performance"),
        "a11y": score(lh, "accessibility"),
        "bp": score(lh, "best-practices"),
        "seo": score(lh, "seo"),
        "lcp_s": audit(lh, "largest-contentful-paint", _seconds),
        "cls": audit(lh, "cumulative-layout-shift", lambda v: round(v, 3)),
        "fcp_s": audit(lh, "first-contentful-paint", _seconds),
        "ttfb_s": audit(lh, "server-response-time", _seconds),
        "tbt_ms": audit(lh, "total-blocking-time", round),
        "si_s": audit(lh, "speed-index", _seconds),
        "benchmark_index": lh.get("environment", {}).get("benchmarkIndex"),
    }


def ranges(raw, urls, strategy):
    """Median, low, high, and run count per metric for each page, from the per-run files
    in raw/ (the shape of the planned `scores` table). A run missing a metric is skipped
    for that metric, so `runs` can be below RUNS."""
    out = {}
    for label, url in unique_labels(urls):
        files = [run_cache_path(raw, url, strategy, i) for i in range(RUNS)]
        runs = [_metrics(json.loads(f.read_text()).get("lighthouseResult", {})) for f in files if f.exists()]
        row = {}
        for name in runs[0] if runs else ():
            vals = [r[name] for r in runs if r[name] is not None]
            if vals:
                row[name] = {"median": statistics.median_high(vals), "low": min(vals), "high": max(vals), "runs": len(vals)}
        if row:
            out[f"{label} — {strategy}"] = row
    return out
