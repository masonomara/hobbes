# Findings catalog review

Diff review of branch `phase-1-url-scan/findings-catalog` against `main`, checked against `10-findings-catalog-plan.md`. Written 2026-12-09.

`main` doesn't have the site foundation or the measurement container yet, so `main...HEAD` includes them too. `06`, `07`, and `09` already reviewed that work, so this review covers the commits after `28635b3`.

**Checks at review time**

- `python3 -m unittest discover -s measure/tests` passes (53 tests). `npm run typecheck` passes. `npm test` passes (35 tests).
- `measure/tests/smoke.sh` was not rerun. The plan records it passing on 2026-12-09 (Phase 4).

## Findings

### Bugs

1. **A golden URL with a non-ASCII letter makes `/findings` answer `400`.** `measure/server.py:43`. `FILE_NAME` only allows `[A-Za-z0-9_-]`, but Hazel's slug keeps any character where `str.isalnum()` is true (`measure/hobbes/tools/psi.py:78`). `https://ex.com/café` gives `https___ex_com_café-mobile.psi.json`, which the lab job writes and `/findings` rejects (checked). `/lab` accepts the URL, since `validate()` only checks scheme and host, so the run measures fine and then can't be catalogued.

2. **A lone surrogate in a file value gets no reply.** `measure/server.py:160`. `validate_files` checks that each value is a `str`, and `json.loads` turns `"\ud800"` into one. `write_text` then raises `UnicodeEncodeError` inside `run_findings`, after the `400` handling, so the handler raises and the connection closes with no status. `validate()` already rejects lone surrogates in pages through `toml_str` (`09` item 10). Files skip that check.

3. **Two golden pages with the same label lose one page's axe findings.** `measure/hobbes/tools/evaluation.py:199`. `load_axe` keys by `(label, strat)`, so the second page overwrites the first. Duplicate labels happen whenever labels are left out: `_page_label` labels `/products/a` and `/products/b` both `/products` (`measure/hobbes/tools/config.py:93-94`), and `09` item 7 made `ranges` handle that case. `load_psi` (line 189) and `load_seo` (line 208) have the same overwrite. Those two are Hazel's, but `load_seo` was edited in this feature. A dropped page also changes which findings appear, so a later run with distinct labels would open and resolve keys nobody fixed.

4. **`/findings` has no timeout and no hang-up watch.** `measure/server.py:162`. `subprocess.run` waits forever, and `run_findings` doesn't use `watch_caller`. A catalog that hangs (for example on a huge `crawl.json`) holds the busy lock, so every later `/lab`, `/site`, and `/findings` call gets `409` until the container restarts. The plan expects about a second per call, so a short timeout would cost nothing.

5. **A file that isn't valid JSON gives a generic `422`.** `measure/server.py:162-174`. `validate_files` doesn't parse the values, so a corrupt `.psi.json` crashes `job.py` with a traceback on stderr, and the reply is `{"error": "failed", "message": "Findings failed"}`, with no file name. The plan lists `400` for a bad body. A caller can't tell a bad upload from a catalog bug.

### Missed tasks and test gaps

6. **The repeat test doesn't cover a key the repeated call resolved.** `test/findings.test.ts:68`. The plan's check is "including a key the first call reopened and one it resolved". In the test, `c` is resolved by `r2`, and the call that gets repeated is `r3`, which resolves nothing. Repeating `r2` (or giving `r3` a key to resolve) would cover it.

7. **No test that a run's own `.axe.json` lines up with `load_axe`'s file name for a long URL.** `measure/hobbes/tools/job.py:60` now writes `{psi.slug(url)}-{device}.axe.json`, and `load_axe` reads the same name (`evaluation.py:193-199`). They agree, but the long-URL test (`test_a_long_golden_url_loads_its_own_seo_file`) only covers `.seo.json`. The plan didn't ask for it, so this is a gap, not a miss.

### Changes outside the plan

8. **`measure/hobbes/tools/psi.py:133-140`**: new `read_lab()`, shared by `fetch()` and the axe pass in `job.lab`; and `ranges()` restructured (`psi.py:395-407`). Behavior looks unchanged. Commit `a0d80b7` ("measurement refinement"), which names no doc.

9. **`measure/hobbes/tools/job.py:47-60`**: `lab()` unpacks `(label, url)`, uses `read_lab`, and builds the `.axe.json` name from `psi.slug` instead of `psi.cache_path(...).name`. Same file name. Same commit `a0d80b7`.

10. **`measure/hobbes/tools/crawl.py:208`**: `pin_regexes` computes the chunk size once. No behavior change. Same commit `a0d80b7`.

11. **`measure/server.py`**: `send_file()` helper for `run_job` and a removed blank line. Same commit `a0d80b7`.

12. **`docs/04-scope.md`**: *Measurement container* ticked (`a0d80b7`), plus the Fix pipeline prompt audit line (`238026d`). **`docs/01-goal.md`**: the screens rule (`238026d`).

13. **`PROTOCOL.md`** rewritten and **`opencode/AGENTS.md`** added (`1c0889b`, "updated protocol"). Workflow files, unrelated to this feature.

## My review
