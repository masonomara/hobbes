#!/usr/bin/env python3
"""
job.py — one measurement job inside the container, run by server.py.

  job.py lab  <run_dir> <device>   Lighthouse x5 per page, a full axe-core pass, and the
                                   per-metric ranges, for one device
  job.py site <run_dir>            the SEO page fetches and the SiteOne crawl

Reads the golden path from $HOBBES_TOML and writes into <run_dir>/raw/, the same files
Hazel's cycle writes. stdout carries one JSON event per line: {"file": name} as each
Lighthouse run lands, or {"error": "challenge", "message": ...} when a challenge page
stood in for a page, or {"error": "failed", "message": ...} when a page couldn't be
measured. Exit 3 on a challenge, 1 on any other failure.
"""

import json
import sys
import traceback
from pathlib import Path

TOOLS = Path(__file__).resolve().parent
sys.path.insert(0, str(TOOLS))
import challenge
import config
import crawl
import psi
import seo

# Fewer successful Lighthouse runs than this for a page fails the job: a median of one or two
# runs isn't the comparable number the 5 runs are for.
MIN_RUNS = 3


class Failed(Exception):
    """A page couldn't be measured. The job fails rather than report part of it."""


def emit(path):
    print(json.dumps({"file": path.name}), flush=True)


def lab(run, device):
    raw = run / "raw"
    urls = config.golden_path()
    for page in urls:
        psi.capture(raw, [page], True, strategies=(device,), on_run=emit)
        url = page[1]
        runs = sum(psi.run_cache_path(raw, url, device, i).exists() for i in range(psi.RUNS))
        if runs < MIN_RUNS:
            raise Failed(f"{url}: {runs} of {psi.RUNS} Lighthouse runs succeeded")
    for _label, url in urls:
        r = psi.run_lab("axe", url, device, 150)
        if r.returncode != 0:
            raise Failed(f"{url}: the axe pass failed: {r.stderr.strip()[-300:]}")
        d = json.loads(r.stdout)
        page = d.pop("_page")
        challenge.check(url, page["status"], page["title"], page["html"])
        if page["status"] is None or page["status"] >= 400:
            raise Failed(f"{url}: the axe pass got HTTP {page['status']}")
        name = psi.cache_path(raw, url, device).name.removesuffix(".psi.json")
        (raw / f"{name}.axe.json").write_text(json.dumps(d))
    (raw / f"ranges-{device}.json").write_text(json.dumps(psi.ranges(raw, urls, device)))


def site(run):
    raw = run / "raw"
    urls = config.golden_path()
    seo.capture(raw, urls, True)
    missing = [url for _label, url in urls if not seo.cache_path(raw, url).exists()]
    if missing:
        raise Failed(f"Couldn't fetch {', '.join(missing)}")
    crawl.capture(raw, True, False)


def main():
    mode, run = sys.argv[1], Path(sys.argv[2])
    (run / "raw").mkdir(parents=True, exist_ok=True)
    try:
        lab(run, sys.argv[3]) if mode == "lab" else site(run)
    except challenge.Challenged as e:
        print(json.dumps({"error": "challenge", "message": str(e)}), flush=True)
        sys.exit(3)
    except Failed as e:
        print(json.dumps({"error": "failed", "message": str(e)}), flush=True)
        sys.exit(1)
    except Exception:
        traceback.print_exc()
        sys.exit(1)


if __name__ == "__main__":
    main()
