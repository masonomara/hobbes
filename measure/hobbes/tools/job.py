#!/usr/bin/env python3
"""
job.py — one measurement job inside the container, run by server.py.

  job.py lab  <run_dir> <device>   Lighthouse x5 per page, a full axe-core pass, and the
                                   per-metric ranges, for one device
  job.py site <run_dir>            the SEO page fetches and the SiteOne crawl

Reads the golden path from $HOBBES_TOML and writes into <run_dir>/raw/, the same files
Hazel's cycle writes. stdout carries one JSON event per line: {"file": name} as each
Lighthouse run lands, or {"error": "challenge", "message": ...} when a challenge page
stood in for a page. Exit 3 on a challenge, 1 on any other failure.
"""

import json
import subprocess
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


def emit(path):
    print(json.dumps({"file": path.name}), flush=True)


def lab(run, device):
    raw = run / "raw"
    urls = config.golden_path()
    psi.capture(raw, urls, True, strategies=(device,), on_run=emit)
    for _label, url in urls:
        r = subprocess.run(["node", str(psi.LAB), "axe", url, device],
                           capture_output=True, text=True, timeout=150, check=True)
        d = json.loads(r.stdout)
        page = d.pop("_page")
        challenge.check(url, page["status"], page["title"], page["html"])
        name = psi.cache_path(raw, url, device).name.removesuffix(".psi.json")
        (raw / f"{name}.axe.json").write_text(json.dumps(d))
    (raw / f"ranges-{device}.json").write_text(json.dumps(psi.ranges(raw, urls, device)))


def site(run):
    raw = run / "raw"
    urls = config.golden_path()
    seo.capture(raw, urls, True)
    crawl.capture(raw, True, False)


def main():
    mode, run = sys.argv[1], Path(sys.argv[2])
    (run / "raw").mkdir(parents=True, exist_ok=True)
    try:
        lab(run, sys.argv[3]) if mode == "lab" else site(run)
    except challenge.Challenged as e:
        print(json.dumps({"error": "challenge", "message": str(e)}), flush=True)
        sys.exit(3)
    except Exception:
        traceback.print_exc()
        sys.exit(1)


if __name__ == "__main__":
    main()
