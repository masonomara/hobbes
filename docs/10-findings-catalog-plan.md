# Findings catalog plan

Feature: **Findings catalog** (`04-scope.md`, Phase 1). Turns raw captures into findings with stable IDs that dedupe across runs and reopen on regression, grouped into systems, each with its check, evidence, and affected pages. Matches Hazel's `evaluation.py` output on the same `raw/`.

Depends on: *Measurement container* (built, `08`, reviewed in `09`). *First scan with live progress*, *Passive security checks*, *Legal checks*, *Fix pipeline*, *UX Swarm golden-path beta*, *Prompt export*, the `hobbes` CLI, and *Agentic Browsing findings* build on it.

## What this is for

The goal is revenue (`01-goal.md`, Success State). Findings are what Hobbes sells against:

- **The free scan's hook.** A stranger enters a URL and sees what's wrong with their site. The free tier shows the top findings (`01-goal.md`, Pricing).
- **The paid unit.** A user picks a system and gets one PR (Phase 4). Systems are defined here.
- **The proof that keeps them paying.** A finding that resolves after a Hobbes PR is the before/after. One that reopens is the next fix.
- **Near-zero cost.** No model tokens, about a second of container time per run.

**The bar** is Linear's website and Apple Notes (`01-goal.md`, Experience Principles). One purpose: turn `raw/` into a short list of what's wrong, the same way every time. This feature has no screen, so the bar applies to what it hands the screens and agents:

- One record per finding, with the same key and fields for the screen (UX), the API (DX), and the fix agent (AX). *Prompt export* (Phase 9) reuses it unchanged.
- One SQLite table with eight columns. A system is a plain name.
- Hazel's `what`, `why`, `source`, and `target` text is written for agents. *Scorecard and Findings screens* shouldn't show it as helper text or secondary labels. If a finding only makes sense with them, fix the layout.

## What exists today

- **Hazel's catalog** (`reference-projects/hazel/hobbes/tools/evaluation.py`, 1,109 lines, read in full):
  - It reads `raw/*.psi.json` (median docs, via `psi.cache_path`), `raw/*.seo.json` (with an inline copy of Hazel's slug, line 194), and `raw/crawl.json` (`load_psi`, `load_seo`, `load_crawl`, lines 180–203). It never reads `.axe.json`, because Hazel had no full axe pass.
  - Five extractors, `a11y_findings`, `seo_findings`, `perf_findings`, `sec_findings`, and `bp_findings` (lines 256–1016), each return a list of `F(title, what, why, source, target, measured, golden, site, evidence)` dicts (line 242).
  - It imports its predicates from the capture tools so findings can't drift from the scorecard: `a11y_audit_failed` (`psi.py:191`), `Page`, `head_ok`, `OG_REQUIRED` (`seo.py`), and `table_rows`, `detail_rows`, `rollup_texts`, `count_for`, `header_set` (`crawl.py:294–415`).
  - `main()` (line 1048) renders `### <DOMAIN>-<n> · <title>` blocks in the fixed order A11Y, SEO, PERF, SEC, BP. **Those IDs are positional**: `A11Y-1` is whatever sorts first in this run (line 1101). Titles carry counts (`label-content-name-mismatch — 55 node(s)` in two Hazel cycles), so neither the ID nor the title is a stable identity.
  - `perf_findings` always emits "Lab performance below target", even when every score passes (line 717).
  - The template (`templates/02-evaluation-template.md`) says the plan stage groups findings into systems, and that "systems cut across the finding domains. A missing-alt system spans A11Y and SEO."
- **The container** (`measure/`, built in `08`): `POST /lab` and `POST /site` stream `raw/` files as NDJSON (`measure/server.py`). `job.py` runs each mode against `$HOBBES_TOML`. Lab writes `<slug>-<device>.psi.json` (median), `-r<i>.psi.json` (runs), `<slug>-<device>.axe.json` (`{"axe": <axe-core results>}`), and `ranges-<device>.json`. Site writes `<slug>.seo.json`, `site.seo.json`, `crawl.json` (with SiteOne's HTML-report detail folded in as `_detail`, `crawl.py:300`), and `crawl-report.html`. `psi.slug()` keeps Hazel's filename unless two measured pages would share it (`09` item 8). Smoke check 6 already runs Hazel's unchanged `evaluation.py` on the container's `raw/` and requires `A11Y-1`, `SEO-1`, `PERF-1`, `SEC-1`, and `BP-1` (`measure/tests/smoke.sh:108–125`).
- **The Worker** (`src/site-agent.ts`): per-site SQLite with append-only `MIGRATIONS` (one table, `analysis_runs`, with `raw_prefix = sites/<siteId>/runs/<runId>/raw/`). `markRun()` is called from durable Workflow steps and is safe to repeat. `startAnalysis()` allows one queued or running run per site. `src/analysis-workflow.ts`'s `measure` step still throws. *First scan with live progress* adds the container binding and the Workflow calls (`04-scope.md`, annotated in `08`).
- **Data model** (`03-research.md` §4.2 and `02-research.md:117`): `findings(id, analysis_run_id, finding_key, system, severity, evidence_r2_key, pages_json)`, with "finding_key is stable across runs, so the dashboard can show a trend per finding". Evidence goes to R2 to keep each run near 7 KB in SQLite (`03-research.md:216`). C adds a persistent "won't fix" per `finding_key` and a file and line per finding (`03-research.md:214`); both come with later features.

## Approach

Three parts, split where the state lives:

1. **The catalog stays Python and stays Hazel's.** `evaluation.py` is copied into `measure/hobbes/tools/` and edited lightly. It still imports the same predicates from `psi.py`, `seo.py`, and `crawl.py`, so findings can't drift from what the container measured. Each finding gains a **stable key** built from its check's identity, never from counts or titles, and a **system**. `main()` splits into `catalog(raw)` (the findings) and `render(sections, name)` (Hazel's markdown, unchanged), plus `as_json(sections)`.
2. **The container answers `POST /findings`.** The lab and site jobs run in three containers, so no single job has all of `raw/`. The caller sends the files it needs, and the container replies with the catalog as JSON and Hazel's markdown. It's stateless and takes about a second.
3. **The site agent owns the lifecycle.** `SiteAgent.recordFindings(runId, catalog)` writes the catalog to R2 beside `raw/`, then in one transaction: inserts new keys as `open`, updates keys seen again (dedupe), reopens keys that were `resolved` (regression), and resolves open keys the run didn't see. Repeating it rewrites the same values, so it's safe to repeat, like `markRun()`, with no guard column. The Workflow call that feeds it is *First scan*'s, as the container binding was.

**Stable keys.** `<domain>/<tool>/<check id>` where the tool has an ID for it, else a fixed name for Hazel's hand-written checks:

| Extractor | Key |
| --- | --- |
| `a11y_findings`, Lighthouse rules | `a11y/lighthouse/<rule>` (e.g. `a11y/lighthouse/button-name`) |
| `a11y_findings`, SiteOne detail | `a11y/siteone/<analysis>` (e.g. `a11y/siteone/missing-aria-labels`) |
| `a11y_findings`, SiteOne count fallback | `a11y/siteone/prevalence` |
| new `axe_findings` | `a11y/axe/<rule>` |
| `seo_findings` | `seo/description-missing`, `seo/heading-structure`, `seo/image-alt`, `seo/open-graph`, `seo/title-duplicate`, `seo/description-duplicate`, `seo/broken-links` |
| `perf_findings` | `perf/lab-score`, `perf/lighthouse/<audit>`, `perf/slowest-urls` |
| `sec_findings` | `sec/headers`, `sec/cors-wildcard`, `sec/brotli` |
| `bp_findings` | `bp/lighthouse/<audit>`, `bp/siteone/<analysis name, lowercased, spaces to dashes>` (the transform `bp_findings` already uses for `detail_rows`, line 990) |

One finding per check per site, as Hazel aggregates it. The pages it hits stay in Hazel's `golden` (labels × device) and `site` (sitewide count) fields, which are the "affected pages". The positional `A11Y-1` stays as `displayId`, because the plan stage quotes it (`03-plan-template.md`).

**Systems.** A static map in a new `systems.py`, from key to system, with every unmapped key falling to its domain's catch-all. The first map covers the checks seen across Hazel's ten cycles and the IDs in `A11Y_KNOW` and `BP_KNOW`:

| System | Keys |
| --- | --- |
| Images | `a11y/lighthouse/image-alt`, `a11y/siteone/missing-image-alt-attributes`, `a11y/axe/image-alt`, `seo/image-alt`, `perf/lighthouse/image-delivery-insight`, `bp/lighthouse/image-aspect-ratio`, `bp/siteone/webp-support`, `bp/siteone/avif-support` |
| Names and labels | `a11y/lighthouse/{button-name,link-name,frame-title,label-content-name-mismatch}`, `a11y/siteone/{missing-aria-labels,missing-labels,missing-roles,missing-html-lang-attribute}` |
| Headings | `a11y/lighthouse/heading-order`, `seo/heading-structure` |
| Titles and descriptions | `seo/description-missing`, `seo/description-duplicate`, `seo/title-duplicate`, `seo/open-graph` |
| JavaScript | `perf/lighthouse/{unused-javascript,unminified-javascript,legacy-javascript-insight,duplicated-javascript-insight,bootup-time,mainthread-work-breakdown,forced-reflow-insight}` |
| CSS | `perf/lighthouse/{unused-css-rules,unminified-css}` |
| Loading | `perf/lab-score`, `perf/slowest-urls`, `perf/lighthouse/{render-blocking-insight,network-dependency-tree-insight,lcp-discovery-insight,lcp-breakdown-insight,cache-insight,total-byte-weight}` |
| Layout shifts | `perf/lighthouse/{layout-shifts,cls-culprits-insight}` |
| Response headers | `sec/headers`, `sec/cors-wildcard`, `sec/brotli` |
| Accessibility, SEO, Performance, Security, Best practices | everything else in that domain |

A system is data, not judgment about priority or the fix, so it stays inside the goal's rule that findings don't propose fixes or priorities. It's what makes Phase 4's "a user picks a system" possible before any agent runs. Keys never depend on systems, so moving a check to another system later changes no key and reopens nothing.

**Is it deterministic?** The assignment is: `system_for(key, domain)` is a dictionary lookup with no other input, and a key comes from the check's ID in the pinned tool's output. The same `raw/` always gives the same systems, and a unit test runs the catalog twice to prove it. Two things around it aren't fixed forever, and neither is per-run randomness:

- **The map is authored.** We wrote it once, in code, from Hazel's cycles. Changing it is a reviewed commit that applies from the next run on, never a per-run choice.
- **Which findings exist can wobble.** Accessibility, SEO, security, and crawl findings don't depend on timing. Some performance audits do (`forced-reflow-insight`, `layout-shifts`), so one week's median run can flag one and the next week's can't. That makes the finding resolve and reopen, not change system. See Risks.

**Full axe-core.** The container runs a full axe pass because Lighthouse runs only a subset (`03-research.md` line 233), and nothing reads it yet. A new `axe_findings` reports the rules axe failed that no median Lighthouse doc's accessibility category contains, so a rule is reported once. They're appended to the A11Y section, after Hazel's, so Hazel's IDs don't move.

**What "matches Hazel" means here**, so it can be tested: with no `.axe.json` in `raw/`, the port's markdown equals Hazel's unchanged `evaluation.py` output byte for byte, except the `Site: … Generated <stamp>` line. With `.axe.json` files, the only difference is the appended `a11y/axe/*` findings and the total in the header.

**The `/findings` contract.**

- Request: `{"pages": [...], "files": {"<name>": "<text>", ...}}`. `pages` is the same list the lab and site jobs got, because `evaluation.py` finds files by the golden path's slugs. `files` holds the median `*.psi.json`, `*.axe.json`, `*.seo.json`, and `crawl.json`. Per-run `-r<i>` files, `ranges-*.json`, and `crawl-report.html` aren't needed.
- Response `200`: `{"systems": [...], "findings": [...], "markdown": "..."}`. `systems` lists every system name in display order. Each finding is `{key, displayId, domain, system, title, what, why, source, target, measured, golden, site, evidence}`.
- `400` for a bad body: a file name outside `^[A-Za-z0-9_-]{1,120}\.(psi|axe|seo)\.json$` or `crawl.json` (so no path can escape the run folder), a non-string file, a body over 64 MiB, or the same page checks as `/lab`. `422` when `crawl.json` is missing (Hazel exits on it, line 1067). `409` while another job runs.
- Size: about six median LHRs at roughly 0.5–1.5 MB each, plus `crawl.json`. A Durable Object's outbound request body may be up to 100 MiB (verified 2026-12-08: [Durable Objects limits](https://developers.cloudflare.com/durable-objects/platform/limits/)).

**Storage.** R2 holds the full catalog per run at `sites/<siteId>/runs/<runId>/findings.json` (systems and findings, with evidence and `displayId`s) and `02-evaluation.md`, beside `raw/`. The agent's SQLite holds one table, `findings`, one row per key with its current state: `key`, `status` (`open` or `resolved`), `domain`, `system`, the latest `title`, `first_seen_run_id`, `last_seen_run_id`, and `resolved_run_id`.

- **Dedupe**: a key seen again updates its row and moves `last_seen_run_id`.
- **Resolve**: a complete run resolves every open row whose `last_seen_run_id` isn't this run, and sets `resolved_run_id`.
- **Reopen**: a resolved key seen again goes back to `open` and keeps its `resolved_run_id`. An open finding with a `resolved_run_id` has come back after a fix: that's the regression, with no extra column.

The research sketch has one `findings` row per run, which has nowhere to keep a finding's status across runs. A per-finding trend can be read from each run's `findings.json` when a screen needs it. Severity isn't in the scope item and Hazel has none, so it's left out. "Won't fix" comes with *Fix request and Fix detail* as a third `status` value.

## Alternatives rejected

- **Rewrite the catalog in TypeScript in the Worker.** No container call, but 1,100 lines of extractors plus `crawl.py`'s report parser and `seo.py`'s `HTMLParser` subclass would be rewritten, the shared predicates would fork, and "matches Hazel" would become a test of two codebases. Python keeps one source of truth.
- **Run the catalog at the end of the `/site` job.** The lab files come from two other containers, so the site job never has them.
- **Let the container read R2 itself** through an outbound intercept. It adds a binding and an intercept the container doesn't have, for files the caller has already read once to write them.
- **Key by title, or by Hazel's `A11Y-1`.** Titles carry counts and IDs are positions, so both change when nothing was fixed.
- **One key per check and page.** Finer reopen tracking, but many more rows, and Hazel, the plan template, and a fix all work per check. Pages stay in `golden` and `site`.
- **Systems = Hazel's five domains.** Simplest and an exact match, but "Performance" isn't one PR, and Hazel's own template says systems cut across domains.
- **Systems grouped by an LLM.** Against the goal's non-goal: findings stay deterministic. No model writes a key, a system, or evidence, here or later. The plan stage reads systems and can split one into several PRs, but never reassigns a finding.
- **A per-run `run_findings` table, a `reopened_count`, and a `findings_at` guard.** In the first draft of this plan. Nothing in the scope item reads them: the trend per finding is in each run's `findings.json`, a regression is an open row with a `resolved_run_id`, and the writes are safe to repeat without a guard. Cut to keep one table.
- **System IDs beside system names.** A system is stored on its findings and rewritten every run, and no key depends on it, so renaming one changes nothing durable. The name is enough.
- **Ignore `.axe.json` until a later feature.** Strict byte parity on every `raw/`, but the full axe pass the measurement container runs would have no reader, and no later Phase 1–3 feature claims it.
- **Resolve findings on a partial catalog** (for example after the first Lighthouse run). Sitewide and timing findings would resolve whenever their inputs hadn't landed yet. Only a complete run's catalog goes to `recordFindings`.

## The agent process: not in this feature

This feature is deterministic end to end and calls no model. The agent process, claude-setup's `.claude/commands/` ported as private stages, starts in *Fix pipeline* (Phase 4, `04-scope.md` line 105), with *Bug path* and *Codebase memory*. This feature is what those stages read:

| Fix pipeline stage | From `.claude/commands/` | What it reads from this feature |
| --- | --- | --- |
| Fixability gate | none (new) | a system's findings: keys, evidence, pages |
| Research (read-only) | `research-system.md` | the same, plus the repo |
| Plan | `plan.md` | `02-evaluation.md` and the system's keys. "The plan invents nothing": it cites keys from this run |
| Build | `build.md` | the plan |
| Per-finding re-check | none: it's `catalog()` itself | the catalog of the PR's measured `raw/`. A key that's gone is fixed. One that's still there fails the re-check |
| Diff review | `diff-review.md` | the plan and the diff |
| Bug path | `research-bug.md` → `fix.md` | a finding, a runtime error, or typed text as the symptom |

So this feature commits to two things the agent process depends on: a key means the same check on every run, and `catalog()` runs unchanged on any `raw/`, including a preview's.

**Prompts.** Every prompt an agent reads should be compiled in one list and rewritten for the model that reads it, keeping its meaning, following the model's prompting guide (for example [Prompting Claude Opus 5.5](https://platform.claude.com/docs/en/build-with-claude/prompt-engineering/prompting-claude-opus-5-5); `04-scope.md` starts each stage on Sonnet 5.5). The agent-facing text this feature emits, for that list:

- `render()`'s header paragraph in `02-evaluation.md` ("The problem catalog — dense, deterministic, agent-facing. …").
- The explainers: `A11Y_KNOW`, `CRAWL_A11Y_KNOW`, `BP_KNOW`, `BP_CRAWL_WHY`, and the `why` strings written inline in each extractor of `evaluation.py`.
- Lighthouse's and axe-core's own titles and descriptions. They're the tools' text, passed through, not ours to rewrite.

They stay byte for byte as Hazel wrote them here. Parity with Hazel is how this port is checked, and a rewrite can only be judged against the agent that reads it, which doesn't exist until *Fix pipeline*. The rest of the list is the commands in the table above and Hazel's `templates/02-evaluation-template.md`, `03-plan-template.md`, and `04-execute-template.md`. Compiling and rewriting it is *Fix pipeline*'s first task, checked on Hazel's fixed findings (the eval *Cheaper models per stage* describes).

## Files

```
measure/hobbes/tools/
  evaluation.py        copied from Hazel, then: keys, catalog()/render()/as_json(), axe_findings, load_seo via seo.cache_path
  systems.py           new: SYSTEMS (display order) and system_for(key, domain)
  job.py               new mode: job.py findings <run_dir>
measure/server.py      POST /findings
measure/tests/
  test_evaluation.py   new: builds a small raw/ in a temp folder; parity, keys, systems, axe
  test_job.py          the findings mode
  test_server.py       /findings validation and reply
  smoke.sh             check 6: byte parity on the container's raw/, then POST /findings
src/site-agent.ts      Catalog types, one migration, recordFindings()
test/findings.test.ts  new: lifecycle, R2 writes, repeat safety
```

`Dockerfile` doesn't change: `COPY hobbes/tools` already copies the folder. `wrangler.jsonc` doesn't change: `FILES` is already bound.

## Code for the non-obvious parts

### `evaluation.py`: keys and the split

`F` gains a keyword-only `key`. `render_finding` reads only the fields it already reads, so the markdown doesn't change.

```python
def F(title, what, why, source, target, measured, golden, site, evidence, *, key):
    return dict(title=title, what=what, why=why, source=source, target=target,
                measured=measured, golden=golden, site=site, evidence=evidence, key=key)

# a11y_findings, the Lighthouse loop:
out.append(F(f"{rule} — {len(nodes)} node(s)", ..., ev, key=f"a11y/lighthouse/{rule}"))
```

```python
def load_seo(raw):
    """Through seo.cache_path, so a long URL finds the file the container wrote (09 item 8).
    The same path as Hazel's inline slug for any URL of 80 characters or fewer."""
    out = {}
    for label, url in DEFAULT_URLS:
        f = seo_cache(raw, url)
        if f.exists():
            out[label] = json.loads(f.read_text()).get("html", "")
    return out


def catalog(raw):
    """Every finding in raw/, by domain, in Hazel's order. The caller checks for crawl.json."""
    psi, crawl = load_psi(raw), load_crawl(raw)
    return {
        "A11Y": a11y_findings(psi, crawl) + axe_findings(load_axe(raw), psi),
        "SEO": seo_findings(load_seo(raw), crawl),
        "PERF": perf_findings(psi, crawl),
        "SEC": sec_findings(crawl),
        "BP": bp_findings(psi, crawl),
    }


def render(sections, name):
    """Hazel's 02-evaluation.md, unchanged: main()'s old body from `site = …` to the join."""


def as_json(sections):
    return {
        "systems": SYSTEMS,
        "findings": [
            {"key": f["key"], "displayId": f"{d}-{i}", "domain": d,
             "system": system_for(f["key"], d),
             **{k: f[k] for k in ("title", "what", "why", "source", "target",
                                  "measured", "golden", "site", "evidence")}}
            for d, _, _ in DOMAINS for i, f in enumerate(sections[d], 1)
        ],
    }
```

`main()` keeps its arguments and its `crawl.json` exit, then writes `render(catalog(raw), rd.name)`.

### `axe_findings`

```python
def load_axe(raw):
    out = {}
    for label, url in DEFAULT_URLS:
        for strat in STRATS:
            f = raw / f"{psi_slug(url)}-{strat}.axe.json"
            if f.exists():
                out[(label, strat)] = json.loads(f.read_text()).get("axe", {})
    return out


def _axe_target(node):
    # A target entry is a list of selectors when the node is inside a shadow root or an iframe.
    return " ".join(t if isinstance(t, str) else " >>> ".join(t) for t in node.get("target", []))


def axe_findings(axe, psi):
    """Rules the full axe-core pass failed that Lighthouse's accessibility category doesn't run.
    Lighthouse's rules stay in a11y_findings, so each rule is reported once."""
    lh_rules = {ref["id"] for lh in psi.values()
                for ref in lh.get("categories", {}).get("accessibility", {}).get("auditRefs", [])}
    agg = {}
    for (label, strat), res in axe.items():
        for v in res.get("violations", []):
            if v["id"] in lh_rules:
                continue
            e = agg.setdefault(v["id"], {"pages": set(), "nodes": {},
                                         "help": v.get("help", ""), "desc": v.get("description", "")})
            e["pages"].add(f"{label} — {strat}")
            for n in v.get("nodes", []):
                e["nodes"][_axe_target(n)] = (n.get("html") or "").strip()
    # Then the same sort, evidence, and F(...) shape as the Lighthouse loop in a11y_findings,
    # with source "axe-core · `<rule>`", A11Y_KNOW or (help, description) for what and why,
    # and key=f"a11y/axe/{rule}".
```

### `systems.py`

```python
"""Which system each finding belongs to. A system is the set of checks one body of work usually
clears, never a priority or a fix. A lookup with no other input, so the same key always lands in
the same system. Keys never depend on this map."""

SYSTEMS = [  # display order
    "Images", "Names and labels", "Headings", "Titles and descriptions", "JavaScript", "CSS",
    "Loading", "Layout shifts", "Response headers",
    "Accessibility", "SEO", "Performance", "Security", "Best practices",
]
CATCH_ALL = {"A11Y": "Accessibility", "SEO": "SEO", "PERF": "Performance",
             "SEC": "Security", "BP": "Best practices"}
BY_KEY = {
    "a11y/lighthouse/image-alt": "Images",
    # ... every key in the Systems table above
}


def system_for(key, domain):
    return BY_KEY.get(key, CATCH_ALL[domain])
```

### `job.py findings`

```python
def findings(run):
    raw = run / "raw"
    if not (raw / "crawl.json").exists():
        raise Failed("crawl.json is missing")
    sections = evaluation.catalog(raw)
    (run / "findings.json").write_text(json.dumps(
        {**evaluation.as_json(sections), "markdown": evaluation.render(sections, config.today())}))
```

`server.py` writes each posted file into `<run>/raw/`, runs `job.py findings <run>` with `HOBBES_TOML` set (the tools read the golden path at import, so it's a subprocess, as for the other modes), and replies with `findings.json` as `application/json`. It doesn't use `run_job()`'s NDJSON stream, because that echoes every file in `raw/` back, and `/findings` has no progress to stream. A failed job maps to `422` with its `message`.

### `SiteAgent.recordFindings`

```ts
export type Domain = "A11Y" | "SEO" | "PERF" | "SEC" | "BP";
export type Finding = {
  key: string; displayId: string; domain: Domain; system: string;
  title: string; what: string; why: string; source: string; target: string;
  measured: string; golden: string; site: string; evidence: string[];
};
export type Catalog = { systems: string[]; findings: Finding[]; markdown: string };

// Appended to MIGRATIONS. An open row with a resolved_run_id came back after a fix: a regression.
`CREATE TABLE findings (
   key TEXT PRIMARY KEY,
   status TEXT NOT NULL CHECK (status IN ('open', 'resolved')),
   domain TEXT NOT NULL,
   system TEXT NOT NULL,
   title TEXT NOT NULL,
   first_seen_run_id TEXT NOT NULL,
   last_seen_run_id TEXT NOT NULL,
   resolved_run_id TEXT
 )`,
```

```ts
// Called only from a durable Workflow step, with a complete run's catalog. A repeat writes the
// same values again, so it's safe to repeat without a guard.
async recordFindings(runId: string, catalog: Catalog) {
  const run = this.sql<{ status: RunStatus; raw_prefix: string }>`
    SELECT status, raw_prefix FROM analysis_runs WHERE id = ${runId}`[0];
  if (!run) throw new Error(`Unknown run ${runId}`);
  if (run.status !== "running") throw new Error(`Run ${runId} is ${run.status}`);
  const dir = run.raw_prefix.slice(0, -"raw/".length);
  await this.env.FILES.put(`${dir}findings.json`, JSON.stringify({ systems: catalog.systems, findings: catalog.findings }));
  await this.env.FILES.put(`${dir}02-evaluation.md`, catalog.markdown);
  const sql = this.ctx.storage.sql;
  this.ctx.storage.transactionSync(() => {
    // New keys open. Keys seen again stay one row (dedupe), and resolved ones open again (reopen).
    for (const f of catalog.findings) {
      sql.exec(`INSERT INTO findings (key, status, domain, system, title, first_seen_run_id, last_seen_run_id)
                VALUES (?, 'open', ?, ?, ?, ?, ?)
                ON CONFLICT (key) DO UPDATE SET status = 'open', domain = excluded.domain,
                  system = excluded.system, title = excluded.title, last_seen_run_id = excluded.last_seen_run_id`,
               f.key, f.domain, f.system, f.title, runId, runId);
    }
    // Open findings this complete run didn't see are fixed.
    sql.exec(`UPDATE findings SET status = 'resolved', resolved_run_id = ?
              WHERE status = 'open' AND last_seen_run_id != ?`, runId, runId);
  });
}
```

Only one run is queued or running per site (`startAnalysis()`), and a run must be `running` here, so two runs' catalogs can't interleave. Each statement binds at most 6 parameters, well under the 100 per query a Durable Object allows (verified 2026-12-08, same page).

## Verification

### Success State checks (copied from `01-goal.md`)

- [ ] A new user enters a URL and sees a scorecard with findings, with no repo connected. *(This feature supplies the findings. The URL entry, the Workflow call, and the screens come with later Phase 1 features, so this box stays open.)*
- [ ] On a configured repo, `python3 hobbes/tools/cli.py cycle` creates `hobbes/cycle/<date>-<letter>/` containing `01-baseline.md`, `01-baseline.metrics.json`, and `02-evaluation.md`, and `cli.py status` reports the stage. *(Only the part this feature ports applies: the container writes `02-evaluation.md` from `raw/`, matching Hazel's. See smoke check 6.)*

### Unit tests (`python3 -m unittest discover -s measure/tests`, stdlib only, written before the code they test)

`test_evaluation.py` builds a small `raw/` in a temp folder from Python dicts: two golden pages, both devices, a few failing Lighthouse audits with nodes and items, one SEO page missing its description, and a `crawl.json` with `tables`, `summary`, and `_detail` rows. No large fixture files.

- [x] Parity: Hazel's unchanged `evaluation.py`, copied into a temp `tools/` beside the container's tools as smoke check 6 does, and the port write the same markdown for that `raw/`, except the `Site:` line.
- [x] Every finding has a key, keys are unique in a run, and two runs over the same `raw/` give identical JSON.
- [x] Removing one failing node from `button-name` changes its title and keeps its key.
- [x] `a11y/lighthouse/image-alt` and `seo/image-alt` land in `Images`; an unknown `perf/lighthouse/<x>` lands in `Performance`; every name in `BY_KEY` and `CATCH_ALL` is in `SYSTEMS`.
- [x] With an `.axe.json` whose violations include a rule Lighthouse runs and one it doesn't: only the second becomes `a11y/axe/<rule>`, it comes after Hazel's A11Y findings, and Hazel's findings keep their `displayId`s.
- [x] A golden URL longer than 80 characters that shares its first 80 with another golden URL loads its own `.seo.json`.
- [x] `job.findings` without `crawl.json` raises `Failed`.
- [x] `/findings`: `../x.psi.json`, `a/b.psi.json`, `x.txt`, a non-string file, and a body over the cap → `400`; no `crawl.json` → `422`; a second job while one runs → `409`; a valid body → `200` with `systems`, `findings`, and `markdown`.

### Worker tests (`npm test`, `test/findings.test.ts`)

- [x] A first catalog inserts every key as `open` and puts `findings.json` and `02-evaluation.md` in R2 beside `raw/`.
- [x] A second run seeing the same key keeps one `findings` row and moves `last_seen_run_id` (dedupe).
- [x] A second run without a key resolves it with `resolved_run_id`.
- [x] A third run with that key again reopens it: `open`, with the second run's `resolved_run_id` kept, and `first_seen_run_id` still the first run.
- [x] Calling `recordFindings` twice for one run leaves every row as the first call left it, including a key the first call reopened and one it resolved.
- [x] Calling it for a run that isn't `running` throws and writes nothing.
- [x] The migrations still apply once across wake-ups (the existing `per-site migrations` test, unchanged).

### Smoke test (`measure/tests/smoke.sh`, Docker)

- [x] Check 6a: on the container's `raw/` without its `.axe.json` files, the port and Hazel's unchanged `evaluation.py` write the same markdown except the `Site:` line, and it holds `A11Y-1`, `SEO-1`, `PERF-1`, `SEC-1`, and `BP-1` (the current check).
- [x] Check 6b: `POST /findings` with that run's median, axe, SEO, and crawl files → `200`, with at least one finding in every domain, every key unique, and every system in `systems`.

### Commands

- [x] `python3 -m unittest discover -s measure/tests` passes.
- [x] `bash measure/tests/smoke.sh` passes (needs Docker running).
- [x] `npm run typecheck` and `npm test` pass.

## Risks

- **Tool upgrades change keys.** If Lighthouse renames an audit (as it renamed most to `*-insight`) or SiteOne renames an analysis, the old key resolves and a new one opens. Versions are pinned and upgrades are deliberate (`08`), so the upgrade's PR should list renamed IDs. A rename map is cheap to add then, not now.
- **"Lab performance below target" never resolves.** Hazel emits `perf/lab-score` on every run, even when every score passes. Parity keeps it. *Pass-bar calibration* sets per-metric thresholds and should make it conditional.
- **Resolution by absence.** A finding resolves when a complete run doesn't see it, so a changed golden path or a sitemap change that shifts the crawl sample can resolve a finding nobody fixed, and it reopens if the page comes back. The measurement container already fails a run that's missing a page (`09` item 3). *Golden paths* (Phase 2) should treat a removed page's findings knowingly.
- **The SiteOne count fallback flips keys.** If the HTML report doesn't parse, sitewide a11y comes out as `a11y/siteone/prevalence` instead of per-analysis keys, and the run after resolves one set and opens the other. It's Hazel's fallback for old caches; the container always parses the report, so this should only happen if SiteOne's report format changes.
- **Timing findings can flap.** Some performance audits (`forced-reflow-insight`, `layout-shifts`, `lcp-discovery-insight`) depend on timing, and findings come from the median run, so one can resolve one week and reopen the next with nothing changed. That's noise in exactly the signal the owner pays for. Hazel's ten cycles hint at it: `Layout shift culprits` appears in 7 of 10 and `LCP request discovery` in 5, though some of that is real fixes and regressions. *Pass-bar calibration* runs for weeks and should measure the flap rate per audit. If it's real, the fix is a rule in `recordFindings` (resolve a timing finding only after two runs without it), not a change to keys or systems.
- **The systems map is a first draft** from Hazel's ten cycles. Checks it doesn't name land in their domain's catch-all, so nothing is hidden. *Fix pipeline* will show whether the groups make good single PRs.
- **Body size.** Six LHRs plus a large `crawl.json` should be a few MB, well under 64 MiB and the 100 MiB outbound limit. Real sizes come from the first deployed run.
- **Live progress needs more.** *First scan* wants timing-free findings after the first run. That needs a partial catalog (no median yet, no crawl), which `catalog()` doesn't support, and it must never reach `recordFindings`. Flagged for that feature.

## Checklist

### Phase 1: Port the catalog
- [x] Copy Hazel's `evaluation.py` into `measure/hobbes/tools/`, unedited, in its own commit
- [x] Write `test_evaluation.py`'s `raw/` builder and the parity test
- [x] Keys, `catalog()`, `render()`, `as_json()`, and `load_seo` via `seo.cache_path`, test first
- [x] `systems.py` and `system` in `as_json()`, test first
- [x] `axe_findings`, test first

### Phase 2: The `/findings` endpoint
- [x] `job.py findings`, test first
- [x] `server.py` `POST /findings`, test first
- [x] Smoke check 6a and 6b

### Phase 3: Findings lifecycle in the site agent
- [x] Migrations, types, and `recordFindings()`, tests first

### Phase 4: Check and hand off
- [x] All commands in Verification pass (53 unit tests, smoke checks 1–9, typecheck, 35 Worker tests; 2026-12-09)
- [x] Note for *First scan with live progress*: the `/findings` contract, which files to send, that only a complete run's catalog goes to `recordFindings()`, and the partial-catalog gap in Risks
  - Call `POST /findings` on the measure container once, after the lab (both devices) and site jobs have written all of `raw/`. Body: `{"pages": [...same list the jobs got...], "files": {name: text}}`. Send the median `<slug>-<device>.psi.json`, `<slug>-<device>.axe.json`, `<slug>.seo.json`, `site.seo.json`, and `crawl.json`. Don't send `-r<i>.psi.json`, `ranges-*.json`, or `crawl-report.html`.
  - `200` returns `{systems, findings, markdown}`; `400` is a bad body, `422` is a missing `crawl.json` or a job error, `409` is a busy container. Body cap 64 MiB.
  - Pass `{systems, findings, markdown}` to `SiteAgent.recordFindings(runId, catalog)` from a durable Workflow step, after the run is `running` and before it's marked complete. It's safe to repeat. Call it only with a complete run's catalog: it resolves every open key the run didn't see.
  - Gap: `catalog()` has no partial mode (no median yet, no crawl), so timing-free findings can't show after the first Lighthouse run. Add that there, and keep it away from `recordFindings()`.
- [x] Note for *Fix pipeline*: the stage-to-command table and the agent-facing text listed in "The agent process: not in this feature", for its prompt audit
  - See "The agent process: not in this feature" above: the stage table (what each stage reads from the catalog), the two commitments (stable keys; `catalog()` runs unchanged on any `raw/`, including a preview's), and the agent-facing text list (`render()` header, `A11Y_KNOW`, `CRAWL_A11Y_KNOW`, `BP_KNOW`, `BP_CRAWL_WHY`, inline `why` strings). Compile and rewrite them there, judged by the eval on Hazel's fixed findings, not by parity.

## Task cards

## Task docs/10-findings-catalog-plan.md · Phase 1, copy
- Goal: Hazel's `evaluation.py` lives in the container's tools, byte for byte, so later edits show up as a clean diff.
- Files: `measure/hobbes/tools/evaluation.py`
- Steps:
  1. `cp reference-projects/hazel/hobbes/tools/evaluation.py measure/hobbes/tools/evaluation.py`
  2. Commit it alone, naming `docs/10-findings-catalog-plan.md`.
- Check: `cmp reference-projects/hazel/hobbes/tools/evaluation.py measure/hobbes/tools/evaluation.py && HOBBES_TOML=measure/tests/fixtures/hobbes.toml python3 -c "import sys; sys.path.insert(0, 'measure/hobbes/tools'); import evaluation"`
- Done when: the files are identical and the module imports.
- Out of scope: any edit to the file. Don't push.

## Task docs/10-findings-catalog-plan.md · Phase 1, parity test
- Goal: a stdlib test that fails if the port's markdown ever stops matching Hazel's unchanged `evaluation.py` on the same `raw/`.
- Files: `measure/tests/test_evaluation.py`
- Steps:
  1. Set `HOBBES_TOML` to a temp TOML with two golden pages before importing anything from `measure/hobbes/tools` (`config.py` reads it at import; see `test_job.py`'s first lines).
  2. Write `build_raw(raw)`: median `<slug>-<device>.psi.json` for both pages and devices (use `psi.cache_path`), with failing `button-name` (two nodes), `image-alt`, one perf audit with items (`render-blocking-insight`), and `errors-in-console`; one `<slug>.seo.json` with no meta description and an `<img>` without alt; a `crawl.json` with `tables.seo.rows`, `tables.security.rows` (one header flagged), `summary.items`, and `_detail.accessibility` rows. Read `evaluation.py`'s loaders and extractors for the exact shapes.
  3. Test: copy `measure/hobbes/tools` to a temp `tools/`, copy Hazel's `evaluation.py` there as `evaluation.py`, run it with `--run-dir <tmp> --out hazel.md`; run `measure/hobbes/tools/evaluation.py --run-dir <tmp> --out port.md`; compare with the line starting `Site:` removed from both. Also assert the markdown has `A11Y-1`, `SEO-1`, `PERF-1`, `SEC-1`, and `BP-1`.
- Check: `python3 -m unittest discover -s measure/tests`
- Done when: the new test passes against the unedited copy, and fails if a line in `render_finding` is changed (try it, then revert).
- Out of scope: `evaluation.py`, other tests. Don't push.

## Task docs/10-findings-catalog-plan.md · Phase 1, keys and split
- Goal: every finding carries a stable key, and the catalog is available as data and as Hazel's markdown.
- Files: `measure/hobbes/tools/evaluation.py`, `measure/tests/test_evaluation.py`
- Steps:
  1. Tests first: `catalog()` + `as_json()` over `build_raw` gives a key on every finding, unique keys, and identical JSON on a second call; removing one `button-name` node changes its title, not its key; a long golden URL sharing 80 characters with another loads its own `.seo.json`.
  2. Add keyword-only `key` to `F` and pass the key from this plan's key table at every `F(...)` call.
  3. Change `load_seo` to use `seo.cache_path` (import it as `seo_cache`).
  4. Split `main()` into `catalog(raw)`, `render(sections, name)`, and `as_json(sections)` as in this plan's snippet, without `axe_findings` and `system` for now. `main()` keeps its arguments and its `crawl.json` exit.
- Check: `python3 -m unittest discover -s measure/tests`
- Done when: the new tests and the parity test pass.
- Out of scope: systems, axe, the server. Don't push.

## Task docs/10-findings-catalog-plan.md · Phase 1, systems
- Goal: every finding names a system from a deterministic map, with domain catch-alls.
- Files: `measure/hobbes/tools/systems.py` (new), `measure/hobbes/tools/evaluation.py`, `measure/tests/test_evaluation.py`
- Steps:
  1. Tests first: `a11y/lighthouse/image-alt` and `seo/image-alt` → `Images`; an unknown `perf/lighthouse/x` → `Performance`; every name in `BY_KEY` and `CATCH_ALL` is in `SYSTEMS`.
  2. Write `systems.py` with `SYSTEMS`, `CATCH_ALL`, `BY_KEY` (every key in this plan's Systems table), and `system_for`.
  3. In `as_json`, add `"systems"` and each finding's `"system"`.
- Check: `python3 -m unittest discover -s measure/tests`
- Done when: the tests pass and the parity test still passes.
- Out of scope: the markdown (it shows no system). Don't push.

## Task docs/10-findings-catalog-plan.md · Phase 1, axe
- Goal: rules the full axe pass failed that Lighthouse doesn't run become A11Y findings, once each, after Hazel's.
- Files: `measure/hobbes/tools/evaluation.py`, `measure/tests/test_evaluation.py`
- Steps:
  1. Tests first: add `<slug>-mobile.axe.json` (`{"axe": {"violations": [...]}}`) with one violation for a rule in the Lighthouse docs' accessibility `auditRefs` and one that isn't (`region`). Only `a11y/axe/region` appears; it's the last A11Y finding; the A11Y `displayId`s before it are unchanged. Include one node whose `target` is a nested list.
  2. Write `load_axe`, `_axe_target`, and `axe_findings` as in this plan, building each finding like the Lighthouse loop in `a11y_findings`.
  3. Append `axe_findings(load_axe(raw), psi)` to the A11Y list in `catalog()`.
- Check: `python3 -m unittest discover -s measure/tests`
- Done when: the tests pass and the parity test (no `.axe.json` in its `raw/`) still passes.
- Out of scope: the `axe` mode in `lab.mjs`. Don't push.

## Task docs/10-findings-catalog-plan.md · Phase 2, job mode
- Goal: `job.py findings <run_dir>` writes `<run_dir>/findings.json` with the catalog and Hazel's markdown.
- Files: `measure/hobbes/tools/job.py`, `measure/tests/test_job.py`
- Steps:
  1. Tests first: no `crawl.json` → `job.Failed`; with a minimal `raw/` (`{"tables": {}}` as `crawl.json` is enough), `findings.json` has `systems`, `findings`, and `markdown`.
  2. Write `findings(run)` as in this plan and dispatch `findings` in `main()`.
  3. Update the module docstring's mode list.
- Check: `python3 -m unittest discover -s measure/tests`
- Done when: the tests pass.
- Out of scope: `server.py`. Don't push.

## Task docs/10-findings-catalog-plan.md · Phase 2, endpoint
- Goal: `POST /findings` takes the pages and the needed `raw/` files and replies with the catalog as JSON.
- Files: `measure/server.py`, `measure/tests/test_server.py`
- Steps:
  1. Tests first, in `test_server.py`'s style: `400` for the file names `../x.psi.json`, `a/b.psi.json`, `x.txt`, a non-string file value, and a body over the cap; `422` with no `crawl.json`; `409` while the busy lock is held; `200` with `systems`, `findings`, `markdown` for a minimal valid body.
  2. Validate with `validate()` for `pages`, then `files` against `^[A-Za-z0-9_-]{1,120}\.(psi|axe|seo)\.json$` or `crawl.json`. Allow a 64 MiB body for this route only; `/lab` and `/site` keep `MAX_BODY`.
  3. Under the busy lock: temp run folder, write the TOML and files, run `job.py findings` as a subprocess with `HOBBES_TOML`, reply `200` with `findings.json`, or `422` with the job's `{"error": ..., "message"}` message. Remove the folder in `finally`.
  4. Update the module docstring's contract.
- Check: `python3 -m unittest discover -s measure/tests`
- Done when: the tests pass.
- Out of scope: `run_job()` and the NDJSON routes. Don't push.

## Task docs/10-findings-catalog-plan.md · Phase 2, smoke
- Goal: the container's real `raw/` proves byte parity with Hazel and a working `/findings`.
- Files: `measure/tests/smoke.sh`
- Steps:
  1. Check 6a: copy `$T/raw` without `*.axe.json` to a second folder; run Hazel's copy (as now) and the container's `evaluation.py` on it; `diff` the two with the `Site:` line removed. Keep the `A11Y-1` … `BP-1` check.
  2. Check 6b: build a JSON body from the run's median `*.psi.json` (not `-r<i>`), `*.axe.json`, `*.seo.json`, and `crawl.json`, with the same pages, using `python3 -I -c` as the script already does for JSON; `POST /findings`; require `200`, a finding in each domain, unique keys, and every system in `systems`.
- Check: `bash measure/tests/smoke.sh` with Docker running
- Done when: smoke passes end to end.
- Out of scope: the other smoke checks. Don't push.

## Task docs/10-findings-catalog-plan.md · Phase 3, lifecycle
- Goal: the site agent stores each complete run's findings, dedupes by key, reopens regressions, resolves what's gone, and writes the catalog to R2, safely on repeat.
- Files: `src/site-agent.ts`, `test/findings.test.ts` (new)
- Steps:
  1. Tests first, in `test/findings.test.ts`: seed a site, insert `running` runs through `runInDurableObject` (or start one with `mockMeasure` as `agent.test.ts` does), and call `recordFindings` with small catalogs. Cover: first insert + R2 objects; dedupe; resolve; reopen keeps `resolved_run_id` and `first_seen_run_id`; a repeat changes no row; a non-running run throws and writes nothing.
  2. Add the `Domain`, `Finding`, and `Catalog` types, the one migration, and `recordFindings()` as in this plan. The existing `per-site migrations` test reads `MIGRATIONS.length`, so it covers the new migration unchanged.
- Check: `npm run typecheck && npm test`
- Done when: all tests pass.
- Out of scope: `src/analysis-workflow.ts` (its `measure` step belongs to *First scan*), API routes, screens. Don't push.

## Task docs/10-findings-catalog-plan.md · Phase 4, check and hand off
- Goal: every check passes, *First scan* knows how to call this, and *Fix pipeline* knows what it reads from it.
- Files: `docs/10-findings-catalog-plan.md`
- Steps:
  1. Run `python3 -m unittest discover -s measure/tests`, `bash measure/tests/smoke.sh`, `npm run typecheck`, and `npm test`.
  2. Tick each passing box in Verification. Under the Phase 4 checklist, write the two hand-off notes: for *First scan*, the `/findings` contract, the files to send, complete-run-only `recordFindings()`, and the partial-catalog gap; for *Fix pipeline*, a pointer to "The agent process: not in this feature" and its list of agent-facing text.
- Check: the four commands above.
- Done when: all pass and the note is written.
- Out of scope: wiring the Workflow. Don't push.
