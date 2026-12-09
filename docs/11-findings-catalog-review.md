# Findings catalog review

Diff review of branch `phase-1-url-scan/findings-catalog` against `main`, checked against `10-findings-catalog-plan.md`. Written 2026-12-09.

`main` doesn't have the site foundation or the measurement container yet, so `main...HEAD` includes them too. `06`, `07`, and `09` already reviewed that work, so this review covers the commits after `28635b3`.

**Checks at review time**

- `python3 -m unittest discover -s measure/tests` passes (53 tests). `npm run typecheck` passes. `npm test` passes (35 tests).
- `measure/tests/smoke.sh` was not rerun. The plan records it passing on 2026-12-09 (Phase 4).

## Findings

### Bugs

1. **A golden URL with a non-ASCII letter makes `/findings` answer `400`.** `measure/server.py:43`. `FILE_NAME` only allows `[A-Za-z0-9_-]`, but Hazel's slug keeps any character where `str.isalnum()` is true (`measure/hobbes/tools/psi.py:78`). `https://ex.com/café` gives `https___ex_com_café-mobile.psi.json`, which the lab job writes and `/findings` rejects (checked). `/lab` accepts the URL, since `validate()` only checks scheme and host, so the run measures fine and then can't be catalogued.

    - [x] Files: `measure/server.py`, `measure/tests/test_server.py`. Check: unit test: `/findings` accepts `https___ex_com_café-mobile.psi.json`. Names are also capped at 255 UTF-8 bytes, since a 120-character non-ASCII name would pass `\w` and then fail to write on Linux.

2. **A lone surrogate in a file value gets no reply.** `measure/server.py:160`. `validate_files` checks that each value is a `str`, and `json.loads` turns `"\ud800"` into one. `write_text` then raises `UnicodeEncodeError` inside `run_findings`, after the `400` handling, so the handler raises and the connection closes with no status. `validate()` already rejects lone surrogates in pages through `toml_str` (`09` item 10). Files skip that check.

    - [x] Files: `measure/server.py`, `measure/tests/test_server.py`. Check: unit test: a file value with `\ud800` gets `400`.

3. **Two golden pages with the same label lose one page's axe findings.** `measure/hobbes/tools/evaluation.py:199`. `load_axe` keys by `(label, strat)`, so the second page overwrites the first. Duplicate labels happen whenever labels are left out: `_page_label` labels `/products/a` and `/products/b` both `/products` (`measure/hobbes/tools/config.py:93-94`), and `09` item 7 made `ranges` handle that case. `load_psi` (line 189) and `load_seo` (line 208) have the same overwrite. Those two are Hazel's, but `load_seo` was edited in this feature. A dropped page also changes which findings appear, so a later run with distinct labels would open and resolve keys nobody fixed.

    - [x] Files: `measure/hobbes/tools/evaluation.py`, `measure/tests/test_evaluation.py`. Check: unit test: two pages with one label keep both pages' PSI, axe, and SEO data. Repeated labels become `label (url)`, as in `ranges`, in every per-page loop of `evaluation.py`.

4. **`/findings` has no timeout and no hang-up watch.** `measure/server.py:162`. `subprocess.run` waits forever, and `run_findings` doesn't use `watch_caller`. A catalog that hangs (for example on a huge `crawl.json`) holds the busy lock, so every later `/lab`, `/site`, and `/findings` call gets `409` until the container restarts. The plan expects about a second per call, so a short timeout would cost nothing.

    - [x] Files: `measure/server.py`, `measure/tests/test_server.py`. Check: unit tests: a slow catalog gets `422` and frees the lock; a caller that hangs up stops the job and its children. The timeout is 60 s (`FINDINGS_TIMEOUT`) and answers `422` with `error: timeout`. Two fixes came with it: `watch_caller` returns when `select` fails on the closed socket (it used to die with an `EBADF` traceback after every job), and `stop()` treats macOS's `EPERM` for an all-zombie group as done, which made the timeout test flaky.

5. **A file that isn't valid JSON gives a generic `422`.** `measure/server.py:162-174`. `validate_files` doesn't parse the values, so a corrupt `.psi.json` crashes `job.py` with a traceback on stderr, and the reply is `{"error": "failed", "message": "Findings failed"}`, with no file name. The plan lists `400` for a bad body. A caller can't tell a bad upload from a catalog bug.

    - [x] Files: `measure/server.py`, `measure/tests/test_server.py`. Check: unit test: a file that isn't JSON gets `400` naming the file.

### Missed tasks and test gaps

6. **The repeat test doesn't cover a key the repeated call resolved.** `test/findings.test.ts:68`. The plan's check is "including a key the first call reopened and one it resolved". In the test, `c` is resolved by `r2`, and the call that gets repeated is `r3`, which resolves nothing. Repeating `r2` (or giving `r3` a key to resolve) would cover it.

    - [x] No change: the finding is mistaken. `r2` sees `b` and `c` and resolves only `a`. The repeated `r3` sees `a` and `b`, so it reopens `a` and resolves `c` (`c`'s `last_seen_run_id` is `r2`, so `site-agent.ts:186-189` sets `resolved_run_id = r3`). `toEqual(first)` compares whole rows, `resolved_run_id` included. Check: read against `recordFindings`. `npm test` passes.

7. **No test that a run's own `.axe.json` lines up with `load_axe`'s file name for a long URL.** `measure/hobbes/tools/job.py:60` now writes `{psi.slug(url)}-{device}.axe.json`, and `load_axe` reads the same name (`evaluation.py:193-199`). They agree, but the long-URL test (`test_a_long_golden_url_loads_its_own_seo_file`) only covers `.seo.json`. The plan didn't ask for it, so this is a gap, not a miss.

    - [x] Files: `measure/tests/test_evaluation.py`. Check: `test_a_long_golden_url_loads_its_own_axe_file` passes. It names each `.axe.json` after the page's `.psi.json`, as `job.lab` did before `a0d80b7`.

### Changes outside the plan

8. **`measure/hobbes/tools/psi.py:133-140`**: new `read_lab()`, shared by `fetch()` and the axe pass in `job.lab`; and `ranges()` restructured (`psi.py:395-407`). Behavior looks unchanged. Commit `a0d80b7` ("measurement refinement"), which names no doc.

    - [x] No change: reported for the record. Check: none.

9. **`measure/hobbes/tools/job.py:47-60`**: `lab()` unpacks `(label, url)`, uses `read_lab`, and builds the `.axe.json` name from `psi.slug` instead of `psi.cache_path(...).name`. Same file name. Same commit `a0d80b7`.

    - [x] No change: reported for the record. Check: none.

10. **`measure/hobbes/tools/crawl.py:208`**: `pin_regexes` computes the chunk size once. No behavior change. Same commit `a0d80b7`.

    - [x] No change: reported for the record. Check: none.

11. **`measure/server.py`**: `send_file()` helper for `run_job` and a removed blank line. Same commit `a0d80b7`.

    - [x] No change: reported for the record. Check: none.

12. **`docs/04-scope.md`**: *Measurement container* ticked (`a0d80b7`), plus the Fix pipeline prompt audit line (`238026d`). **`docs/01-goal.md`**: the screens rule (`238026d`).

    - [x] No change: reported for the record. Check: none.

13. **`PROTOCOL.md`** rewritten and **`opencode/AGENTS.md`** added (`1c0889b`, "updated protocol"). Workflow files, unrelated to this feature.

    - [x] No change: reported for the record. Check: none.

## My review
