# Measurement container review

Diff review of branch `phase-1-url-scan/measurement-container` against `main`, checked against `08-measurement-container-plan.md`. Written 2026-12-08.

`main` doesn't have the site foundation yet, so `main...HEAD` includes it too. `06` and `07` already reviewed that work, so this review covers the commits after `6fcd287`.

**Checks at review time**

- `python3 -m unittest discover -s measure/tests` passes (23 tests). `npm run typecheck` passes. `npm test` passes (30 tests).
- `measure/tests/smoke.sh` was **not run**: Docker wasn't running. The image build and parity check are unverified here.
- Items marked *reproduced* were run in a throwaway copy, using Lighthouse 13.7.0 from the lockfile and the Mac's Chrome 158 or stubbed data, not the container image.

## Findings

### Bugs

1. **The axe pass loses Lighthouse's device emulation, so mobile and desktop axe runs see the same page.** `measure/lab.mjs:26-27`. After `lighthouse()` returns, the page is 756×469, DPR 1, with a headless desktop user agent, for both `mobile` and `desktop` (*reproduced*). The plan named this as an assumption to confirm first and gave the fallback: set viewport and user agent from `lighthouse/core/config/constants.js` (`08` line 141). The Phase 1 note (`08` line 348) confirms the URL and the axe version, not the emulation, but the task is ticked.

    - [x] Files: `measure/lab.mjs`, `measure/tests/smoke.sh`. Check: smoke: each `.axe.json` reports the device's window width and user agent.

2. **A blocked page with an unlisted title is never detected as a challenge.** `measure/lab.mjs:22-23`. On a `403`, Lighthouse reports `ERRORED_DOCUMENT_REQUEST` and the `network-requests` audit has no items, so `_page.status` is `null` (*reproduced*). `challenge.check` needs a blocking status before it reads the markers, so only the title test can fire. The axe pass always sends `status: null` (`lab.mjs:27`). Smoke check 4 passes only because its fixture is titled "Just a moment..." (`measure/tests/smoke.sh:81-82`).

    - [x] Files: `measure/lab.mjs`, `measure/tests/fixture_site.py`, `measure/tests/smoke.sh`. Check: smoke: a `403` page with an unlisted title ends in `error: challenge`.

3. **A job where every Lighthouse run fails still ends with `done`.** `measure/hobbes/tools/psi.py:204-205` skips a page with no runs, and `job.py:34-46` carries on. For the `403` page in item 2, the stream was `.axe.json` (axe results for the block page), `ranges-mobile.json`, then `done` (*reproduced*). A blocked page is reported as a successful run, against D5. A page with 1 of 5 runs also ends with `done`. `/site` does the same when `seo.fetch` returns `None` for a page (`seo.py:135`).

    - [x] Files: `measure/hobbes/tools/job.py`, `measure/tests/test_job.py` (new). Check: unit tests: a page with too few runs, or no SEO fetch, fails the job.

4. **The axe pass scores Chrome's error page when the URL doesn't load.** `measure/lab.mjs:26-27` ignores the Lighthouse result. For an unresolvable host it exits `0` with violations for `chrome-error://chromewebdata/` (*reproduced*), and `job.py:39-45` saves them as the page's `.axe.json`.

    - [x] Files: `measure/lab.mjs`, `measure/hobbes/tools/job.py`, `measure/tests/test_job.py`, `measure/tests/smoke.sh`. Check: unit test: an error status fails the job. smoke: the axe pass exits non-zero for an unresolvable host.

5. **Chrome is left running after a timeout.** `measure/hobbes/tools/psi.py:109` kills only `node` when the 150 s timeout hits. 8 Chrome processes were still alive 5 s later (*reproduced*). The retry then runs beside them, which breaks "never two Lighthouse runs at once" and skews timings. `job.py:39` has the same timeout.

    - [x] Files: `measure/hobbes/tools/psi.py`, `measure/hobbes/tools/job.py`, `measure/tests/test_psi.py`, `measure/tests/smoke.sh`. Check: unit test: a timeout lets the runner clean up. smoke: no Chrome process is left.

6. **A caller going away doesn't reliably stop the job.** `measure/server.py:137-138` (from reading the code):
    - `proc.kill()` kills `job.py` only. Its `node`, Chrome, or `siteone-crawler` child keeps running, and the container accepts the next job beside it.
    - A disconnect is noticed only on a write. The axe phase and the whole `/site` job write nothing until the end, so the container keeps answering `409` while it measures for no one.

    - [x] Files: `measure/server.py`, `measure/hobbes/tools/job.py`, `measure/tests/test_server.py`, `measure/tests/smoke.sh`. Check: unit test: a disconnect stops a silent job. smoke: no Chrome process is left and the next job is accepted.

7. **Pages with the same label overwrite each other in `ranges-<device>.json`.** `measure/hobbes/tools/psi.py:368` keys on the label. Without a `label`, `/products/a` and `/products/b` both become `/products`, and only one row survives (*reproduced*). The server allows missing and repeated labels.

    - [x] Files: `measure/hobbes/tools/psi.py`, `measure/tests/test_psi.py`. Check: unit test: two pages with one label keep two rows.

8. **Long URLs that share their first 80 characters overwrite each other's files.** `measure/hobbes/tools/psi.py:76,84` truncate the slug. Two product URLs differing only in a trailing colour map to one file (*reproduced*), so one page's runs, median, and axe results replace the other's. The truncation is Hazel's; the server now accepts any URL (`server.py:56-61`). `seo.py` should be checked for the same pattern.

    - [x] Files: `measure/hobbes/tools/config.py`, `measure/hobbes/tools/psi.py`, `measure/hobbes/tools/seo.py`, `measure/tests/test_psi.py`. Check: unit test: URLs that share 80 characters get different files.

9. **The ranges median can differ from the median run's score when a run is lost.** `measure/hobbes/tools/psi.py:366` averages the two middle values, while `median_run()` (`psi.py:94`) takes the upper one. For 50, 60, 80, 90 the ranges say 70 and the canonical doc says 80 (*reproduced*). The plan says the two are equal (`08` line 207).

    - [x] Files: `measure/hobbes/tools/psi.py`, `measure/tests/test_psi.py`. Check: unit test: with 4 runs, the ranges median is the median run's score.

10. **A lone surrogate in a URL or label passes validation, then crashes after the `200`.** `measure/server.py:117` raises `UnicodeEncodeError` (*reproduced* at the write). The stream ends with no `done` or `error` instead of a `400`, and the temp folder is left behind because the write is before the `try`.

    - [x] Files: `measure/server.py`, `measure/tests/test_server.py`. Check: unit test: a lone surrogate is rejected.

11. **The crawl will probably fail on large sites.** `measure/hobbes/tools/crawl.py:220` passes every chosen page in one `--include-regex` argument. Linux limits one argument to 128 KiB, roughly 2,000 URLs. Without `sample_path`, every sitemap page is chosen. Unconfirmed: from reading the code, not run. `crawl.py` is Hazel's, unedited as planned.

    - [x] Files: `measure/hobbes/tools/crawl.py`, `measure/tests/test_crawl.py` (new). Check: reproduce with SiteOne in the image; unit test: no argument reaches 128 KiB.

12. **A hostile sitemap can make the container fetch any URL.** `measure/hobbes/tools/crawl.py:142` follows child sitemap `<loc>`s with `urllib`, including private hosts and `file://`. The plan's risk covers rejecting private URLs when a site is added (`08` line 339), which doesn't cover these or redirects. Unconfirmed: from reading the code.

    - [x] Files: `measure/hobbes/tools/crawl.py`, `measure/tests/test_crawl.py`. Check: unit test: `file://` and private hosts are refused, including through a redirect.

### Missed tasks

13. **The parity check is weaker than smoke check 6.** The plan requires findings in the A11Y, SEO, PERF, SEC, and BP sections (`08` line 325). `measure/tests/smoke.sh:106-107` checks only that the PERF, SEC, and BP headings exist. The box is ticked.

    - [x] Files: `measure/tests/smoke.sh`. Check: smoke check 6 requires `PERF-1`, `SEC-1`, and `BP-1`.

The `lab.mjs` emulation check is also missed; see item 1. The unticked Success State box (`08` line 306) is expected.

### Changes outside the plan

14. **Eight `.pyc` files are committed.** They're under `measure/__pycache__/`, `measure/hobbes/tools/__pycache__/`, and `measure/tests/__pycache__/` (commits `1a70fdf`, `a1c248e`). `.gitignore` has no `__pycache__` entry, and `measure/.dockerignore` doesn't exclude them, so `COPY hobbes/tools` puts local bytecode in the image.

    - [x] Files: `.gitignore`, `measure/.dockerignore`, the eight `.pyc` files. Check: `git ls-files` lists no `.pyc`, and the built image has none.

### Found while fixing

15. **The ranges median can still differ from the median run's score when a run has no performance score.** `measure/hobbes/tools/psi.py:92-103`. `median_run()` counts such a run and sorts it first (`-1`), while `ranges()` skips it. For none, 50, 60, 80, 90 the ranges say 80 and the median run scores 60 (*reproduced* with stubbed data). The `perf_score` docstring says such runs sort last, which is wrong.

    - [x] Files: `measure/hobbes/tools/psi.py`, `measure/tests/test_psi.py`. Check: unit test: with one run missing its score, the ranges median is the median run's score.

16. **Every Chrome run leaves zombie processes in the container.** `server.py` is PID 1 (`measure/Dockerfile` `CMD`) and never reaps the orphans it inherits. One smoke lab job left 27 zombie `chrome` processes. They hold no memory, but they use PID slots, and they keep a stopped job's process group alive, so item 6's `stop()` would always wait out its full 20 s.

    - [x] Files: `measure/Dockerfile`, `measure/tests/smoke.sh`. Check: smoke: no zombie `chrome` is left after the lab jobs.

17. **SiteOne skips its security analysis when the site's URL has a port.** `measure/hobbes/tools/crawl.py` passed the URL's `netloc` to `--allowed-domain-for-crawling`. With a port (the smoke fixture's `:8765`), SiteOne 2.5.1 still crawls the pages, but its security table comes back empty, so no `SEC` finding can exist. Found through item 13's stronger check, which failed on `SEC-1`.

    - [x] Files: `measure/hobbes/tools/crawl.py`, `measure/tests/smoke.sh`. Check: smoke check 6 finds `SEC-1`.

## My review
