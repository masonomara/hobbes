#!/usr/bin/env python3
"""
job.py — one measurement job inside the container, run by server.py.

  job.py lab  <run_dir> <device>   Lighthouse x5 per page, a full axe-core pass, and the
                                   per-metric ranges, for one device
  job.py site <run_dir>            the SEO page fetches and the SiteOne crawl
  job.py findings <run_dir>        <run_dir>/findings.json from raw/: the catalog, its systems,
                                   and Hazel's markdown. Needs crawl.json
  job.py resolve <run_dir>         <run_dir>/resolve.json: {"url"}, the first page's URL after its redirects

Reads the golden path from $HOBBES_TOML and writes into <run_dir>/raw/, the same files
Hazel's cycle writes. stdout carries one JSON event per line: {"file": name} as each
Lighthouse run lands, {"early": [{"key", "system"}]} after the first, or
{"error": "challenge", "message": ...} when a challenge page stood in for a page, or
{"error": "failed", "message": ...} when a page couldn't be measured. `resolve` reports
"address" for a private address and "locked" for a site behind a password.
Exit 3 on a challenge, 1 on any other failure.
"""

import json
import shutil
import sys
import tempfile
import traceback
from pathlib import Path

TOOLS = Path(__file__).resolve().parent
sys.path.insert(0, str(TOOLS))
import address
import challenge
import config
import crawl
import evaluation
import psi
import seo

# Fewer successful Lighthouse runs than this for a page fails the job: a median of one or two
# runs isn't the comparable number the 5 runs are for.
MIN_RUNS = 3


class Failed(Exception):
    """A page couldn't be measured. The job fails rather than report part of it."""


def emit(path):
    print(json.dumps({"file": path.name}), flush=True)


# Lighthouse performance audits that don't depend on timing, so one run is enough to report them.
STEADY = {f"perf/lighthouse/{a}" for a in (
    "cache-insight", "duplicated-javascript-insight", "font-display-insight", "image-delivery-insight",
    "legacy-javascript-insight", "render-blocking-insight", "total-byte-weight",
    "unminified-css", "unminified-javascript", "unused-css-rules", "unused-javascript")}


def early(raw, url, device):
    """The findings one Lighthouse run is enough for, from the same catalog the finished scan uses."""
    with tempfile.TemporaryDirectory() as tmp:
        tmp = Path(tmp)
        shutil.copy(psi.run_cache_path(raw, url, device, 0), psi.cache_path(tmp, url, device))
        (tmp / "crawl.json").write_text("{}")
        found = evaluation.as_json(evaluation.catalog(tmp))["findings"]
    return [{"key": f["key"], "system": f["system"]} for f in found
            if f["key"] in STEADY or f["key"].startswith(("a11y/lighthouse/", "bp/lighthouse/"))]


def lab(run, device):
    raw = run / "raw"
    urls = config.golden_path()
    first = psi.run_cache_path(raw, urls[0][1], device, 0)

    def landed(path):
        emit(path)
        if path == first:
            print(json.dumps({"early": early(raw, urls[0][1], device)}), flush=True)

    for label, url in urls:
        psi.capture(raw, [(label, url)], True, strategies=(device,), on_run=landed)
        runs = sum(psi.run_cache_path(raw, url, device, i).exists() for i in range(psi.RUNS))
        if runs < MIN_RUNS:
            raise Failed(f"{url}: {runs} of {psi.RUNS} Lighthouse runs succeeded")
    for _label, url in urls:
        r = psi.run_lab("axe", url, device, 150)
        if r.returncode != 0:
            raise Failed(f"{url}: the axe pass failed: {r.stderr.strip()[-300:]}")
        d, page = psi.read_lab(url, r.stdout)
        if page["status"] is None or page["status"] >= 400:
            raise Failed(f"{url}: the axe pass got HTTP {page['status']}")
        (raw / f"{psi.slug(url)}-{device}.axe.json").write_text(json.dumps(d))
    (raw / f"ranges-{device}.json").write_text(json.dumps(psi.ranges(raw, urls, device)))


def site(run):
    raw = run / "raw"
    urls = config.golden_path()
    seo.capture(raw, urls, True)
    missing = [url for _label, url in urls if not seo.cache_path(raw, url).exists()]
    if missing:
        raise Failed(f"Couldn't fetch {', '.join(missing)}")
    crawl.capture(raw, True, False)


def findings(run):
    raw = run / "raw"
    if not (raw / "crawl.json").exists():
        raise Failed("crawl.json is missing")
    sections = evaluation.catalog(raw)
    (run / "findings.json").write_text(json.dumps(
        {**evaluation.as_json(sections), "markdown": evaluation.render(sections, config.today())}))


def resolve(run):
    (run / "resolve.json").write_text(json.dumps({"url": address.resolve(config.golden_path()[0][1])}))


def main():
    mode, run = sys.argv[1], Path(sys.argv[2])
    (run / "raw").mkdir(parents=True, exist_ok=True)
    try:
        if mode == "lab":
            lab(run, sys.argv[3])
        elif mode == "findings":
            findings(run)
        elif mode == "resolve":
            resolve(run)
        else:
            site(run)
    except challenge.Challenged as e:
        print(json.dumps({"error": "challenge", "message": str(e)}), flush=True)
        sys.exit(3)
    except address.NotPublic as e:
        print(json.dumps({"error": "address", "message": str(e)}), flush=True)
        sys.exit(1)
    except address.Locked as e:
        print(json.dumps({"error": "locked", "message": str(e)}), flush=True)
        sys.exit(1)
    except Failed as e:
        print(json.dumps({"error": "failed", "message": str(e)}), flush=True)
        sys.exit(1)
    except Exception:
        traceback.print_exc()
        sys.exit(1)


if __name__ == "__main__":
    main()
