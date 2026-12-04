# Measurement container plan

Feature: **Measurement container** (`04-scope.md`, Phase 1). Hazel's Python tools ported into a container with pinned Chrome, Lighthouse 13.x, full axe-core, and a pinned SiteOne v2.x. 5 runs per device, median and range stored, tool versions recorded. A challenge page fails the run instead of being scored.

Depends on: none. *Findings catalog*, *First scan with live progress*, and *Pass-bar calibration* build on it.

## What exists today

- **The Worker side** (`docs/05-site-foundation-plan.md`, built): `src/analysis-workflow.ts` has a `measure` step that throws `NonRetryableError("Measurement is not available yet")`. `src/site-agent.ts` creates `analysis_runs` with a `raw_prefix` of `sites/<siteId>/runs/<runId>/raw/`. R2 is bound as `FILES` in `wrangler.jsonc`. Nothing produces raw captures yet.
- **Hazel's tools** (`reference-projects/hazel/hobbes/tools/`), the code to port:
  - `config.py` reads `hobbes.toml` from a fixed path, `HOBBES / "hobbes.toml"` (line 20), and `cfg()` parses it on every call (line 84). `golden_path()` returns `[(label, url)]`, and `sample_path()` reads `[cycle].sample_path`.
  - `psi.py` calls the PageSpeed Insights API in `fetch()` (line 114) with `RUNS = 3` and `MAX_CONCURRENCY = 3`. `capture()` (line 200) writes each run to `<slug>-<strategy>-r<i>.psi.json` and the median run, chosen by performance score in `median_run()` (line 99), to `<slug>-<strategy>.psi.json`. It always runs both strategies. `DEFAULT_URLS = golden_path()` runs at import.
  - `seo.py` fetches each golden page's HTML with `urllib` into `<slug>.seo.json`, plus `site.seo.json` for `sitemap.xml` and `robots.txt` (`capture()`, line 257).
  - `crawl.py` expands the sitemap, serves a flat sitemap on localhost, runs `siteone-crawler` from `PATH` (`BIN`, line 52), and writes `crawl.json` and `crawl-report.html` (`run_crawl()`, line 184).
  - `evaluation.py` reads only `raw/*.psi.json`, `raw/*.seo.json`, and `raw/crawl.json` (lines 180–205), and accepts `--run-dir` and `--out` (line 1050). It reads only `lighthouseResult` from each PSI doc.
  - `capture.py`, `baseline.py`, `cli.py`, `review.py`, and `publish-review.py` render markdown digests for the repo cycle. Hobbes doesn't use them in this feature.
- **Decisions this plan follows** (`03-research.md`): 5 runs per page and device, never two Lighthouse runs at once on one machine (line 110). Two containers, one per device (line 111). Full axe-core on every golden page, because Lighthouse runs only a subset (line 233). Pin SiteOne's version and checksum (line 237). A challenge page fails the run (D5, line 367). The per-site `scores` table holds `median, low, high, runs` per page, device, and metric (line 198).

## Approach

A Docker image, `measure/`, with a small stdlib Python HTTP server. The Worker sends it one job and reads back a stream of files. The Python tools stay Hazel's, with a short list of edits, so `evaluation.py` (and later the *Findings catalog*) reads the container's `raw/` unchanged.

**The container's contract.** Two jobs, one at a time per container:

- `POST /lab` with `{"device": "mobile" | "desktop", "pages": [{"label"?, "url"}]}` runs Lighthouse 5 times per page in series, then one full axe-core run per page. It's one call per device, so the Workflow runs two containers at once, as decided.
- `POST /site` with `{"pages": [...], "sample_path"?}` runs `seo.py` and the SiteOne crawl. It doesn't depend on the device, so it's its own job. The caller decides where it runs. I recommend a third container in parallel, because the crawl runs at 1 request per second and would double one device's wait.
- `GET /health` returns `200`.

The response is NDJSON, one event per line:

- `{"file": "<name>", "text": "<contents>"}`: a file in `raw/`. Each Lighthouse run is sent as soon as it lands, which is what *First scan with live progress* will stream. Every other file is sent once the job ends.
- `{"done": {"versions": {...}}}` is the last line of a job that succeeded.
- `{"error": "challenge" | "failed", "message": "..."}` is the last line of a job that failed.
- A stream that ends without `done` or `error` means the container died. The caller treats it as failed.

The Worker writes each file to R2 under the run's `raw_prefix`, so R2 holds the same `raw/` that Hazel's tools write to disk. That wiring belongs to *First scan with live progress*, not here.

**Lighthouse runs locally instead of through PSI.** A Node script, `measure/lab.mjs`, launches the pinned Chrome with `puppeteer-core`, hands the page to Lighthouse's Node API, and prints `{"lighthouseResult": lhr}`. That is the PSI response's shape, so `psi.py`'s renderers, `median_run()`, and `evaluation.py` read it unchanged. `psi.fetch()` calls this script instead of the PSI API. Lighthouse 13.7.0 pins `axe-core` 4.14.1 exactly (`npm view lighthouse dependencies.axe-core`), and the full axe run uses `@axe-core/puppeteer` 4.14.1, so both use the same engine.

**5 runs, median, and range.** `RUNS` goes from 3 to 5. The median run is still the canonical doc that findings read (`median_run()`, unchanged). A new `psi.ranges()` writes `ranges-<device>.json` with `median`, `low`, `high`, and `runs` for each page and metric, which is the shape of the planned `scores` table. Each LHR also records `environment.benchmarkIndex`, so a slow machine shows up in the data (`03-research.md` line 235).

**Tool versions** are written to `/app/versions.json` at image build time: Chrome, Lighthouse, axe-core, SiteOne, Node, and Python. They're sent in the `done` event. Each LHR also carries `lighthouseVersion` and `userAgent`.

**Challenge pages.** A new `challenge.py` holds one predicate, used by `psi.fetch()` on every Lighthouse run, by the axe run, and by `seo.fetch()`. A match raises `Challenged`, which stops the job. The server ends the stream with `{"error": "challenge"}` and doesn't send that run's file, so a challenge page is never scored. Runs that already landed stay in R2, which is useful for debugging, but the run's status is `failed`.

**Edits to Hazel's tools.** Listed in full because the scope calls the port "unchanged":

| File | Edit | Why |
| --- | --- | --- |
| `config.py` | `_TOML` reads `$HOBBES_TOML`, falling back to the old path | Each job writes its config into its own run folder, and the tests can use a fixture |
| `psi.py` | `fetch()` runs `lab.mjs` and checks for a challenge; `capture()` drops `load_key()`, takes `strategies` and an `on_run` callback; `RUNS = 5`; `MAX_CONCURRENCY = 1`; new `ranges()` | Local Lighthouse, one device per container, live progress, never two runs at once |
| `seo.py` | `fetch()` checks for a challenge before caching | A challenge page must not be scored as the page's HTML |
| `crawl.py` | none | `siteone-crawler` is on `PATH` in the image |

## Alternatives rejected

- **Run the Lighthouse CLI as a subprocess.** It's simpler to call, but the CLI doesn't return the page's final HTML and title, which the challenge check needs. With the Node API, Lighthouse and the challenge check use the same page and the same run.
- **Let the Workflow orchestrate each run (one container call per run).** Each run would become a durable step, but the 5-run loop and the median would move out of `psi.py` into TypeScript. That breaks "port unchanged" and the `evaluation.py` match.
- **Return one tarball at the end.** It's simpler, but live progress would need a second channel.
- **Playwright for axe.** `03-research.md` line 233 says "through Playwright". The decided point is full axe-core instead of Lighthouse's subset. Lighthouse already drives Chrome through `puppeteer-core`, so `@axe-core/puppeteer` adds one small package where Playwright would add a second browser driver. It's the same axe-core version either way. *Decided 2026-12-04; `03-research.md` line 233 is annotated to match.*
- **Put `seo.py` and the crawl in the mobile container.** It fits "two containers", but the crawl alone can take minutes at 1 request per second, and it would make one device's wait much longer than the other's.
- **Add the Worker's `Container` class and binding now.** The contract is enough to build and test the image. The binding, `sleepAfter`, `instance_type`, and the Workflow step all change together in *First scan with live progress*. Adding a `containers` entry to `wrangler.jsonc` now also risks the `@cloudflare/vitest-plugin` test run, with nothing calling it yet. *Decided 2026-12-04; `04-scope.md`'s *First scan with live progress* entry is annotated to match.*
- **Copy `capture.py`, `baseline.py`, and the templates too.** They render the repo cycle's markdown digest, which hobbes.com doesn't show. `evaluation.py` comes with the *Findings catalog*.
- **Keep PSI as the engine.** Ruled out by the goal: Hobbes-owned tools first, and PSI stays an optional cross-check.

## Files

```
measure/
  Dockerfile               pinned base, Chrome, Node packages, SiteOne, versions.json
  .dockerignore
  package.json             lighthouse, puppeteer-core, @axe-core/puppeteer, @puppeteer/browsers (exact pins)
  package-lock.json
  lab.mjs                  node lab.mjs lighthouse|axe <url> <device> → JSON on stdout
  server.py                HTTP contract, request validation, NDJSON stream
  hobbes/tools/
    config.py psi.py seo.py crawl.py   copied from Hazel, with the edits above
    challenge.py           new: the challenge predicate and Challenged
    job.py                 new: `job.py lab <run_dir> <device>` / `job.py site <run_dir>`
  tests/
    test_challenge.py test_psi.py test_server.py
    fixtures/hobbes.toml fixtures/challenge-cloudflare.html fixtures/plain.html
    smoke.sh               docker build, run, and the checks in Verification
```

The root `package.json` and `tsconfig.json` don't change. The Worker code doesn't change.

**Pinned versions** (checked 2026-12-04):

| Tool | Version | Source |
| --- | --- | --- |
| Lighthouse | 13.7.0 (needs Node ≥ 22.19) | `npm view lighthouse version engines` |
| puppeteer-core | 26.0.0 (Lighthouse's own dependency range) | `npm view` |
| axe-core / `@axe-core/puppeteer` | 4.14.1 / 4.14.1 | `npm view` |
| `@puppeteer/browsers` | 3.3.1 | `npm view` |
| Chrome for Testing | 158.0.8127.107 (Stable) | `last-known-good-versions.json` |
| SiteOne Crawler | v2.5.1, `siteone-crawler-v2.5.1-linux-musl-x64.tar.gz` (the glibc build needs glibc 2.39, and bookworm has 2.36), sha256 `bd96b950…06fd` in the Dockerfile | `gh api repos/janreges/siteone-crawler/releases/latest` |
| Base image | `node:22-bookworm-slim`, pinned by digest at build; Debian's `python3` (3.11, for `tomllib`) and `tzdata` | |

## Code for the non-obvious parts

### `measure/lab.mjs`

```js
import lighthouse, { desktopConfig } from "lighthouse";
import puppeteer from "puppeteer-core";
import { AxePuppeteer } from "@axe-core/puppeteer";

const [mode, url, device] = process.argv.slice(2);
const CATEGORIES = ["performance", "accessibility", "best-practices", "seo"];

// Lighthouse's Puppeteer recipe: no --enable-automation and no default viewport.
const browser = await puppeteer.launch({
  executablePath: process.env.CHROME_PATH,
  defaultViewport: null,
  ignoreDefaultArgs: ["--enable-automation"],
  // Root-free container, no user namespaces for Chrome's sandbox. The container is the isolation boundary.
  args: ["--no-sandbox", "--disable-dev-shm-usage"],
});
try {
  const page = await browser.newPage();
  const config = device === "desktop" ? desktopConfig : undefined;
  let out;
  if (mode === "lighthouse") {
    const { lhr } = await lighthouse(url, { output: "json", logLevel: "error", onlyCategories: CATEGORIES }, config, page);
    const doc = lhr.audits["network-requests"]?.details?.items?.find((r) => r.url === lhr.mainDocumentUrl);
    out = { lighthouseResult: lhr, _page: { status: doc?.statusCode ?? null } };
  } else {
    // Lighthouse's own emulation for this device, so axe sees the layout Lighthouse scored.
    await lighthouse(url, { onlyAudits: ["viewport"], logLevel: "error" }, config, page);
    out = { axe: await new AxePuppeteer(page).analyze(), _page: { status: null } };
  }
  out._page.title = await page.title();
  out._page.html = (await page.content()).slice(0, 200_000);
  process.stdout.write(JSON.stringify(out));
} finally {
  await browser.close();
}
```

To confirm in Phase 1: the page stays on the audited URL after `lighthouse()` returns, so `page.content()` is the page Lighthouse scored. If it doesn't, read the title and HTML through a `page.on("framenavigated")` hook during the run instead. The axe mode's one-audit Lighthouse pass is the simplest way to reuse its emulation. If it turns out to reset emulation on return, set the viewport and user agent from `lighthouse/core/config/constants.js` instead.

### `measure/hobbes/tools/challenge.py`

```python
class Challenged(Exception):
    """A bot challenge stood in for the page. The run fails. It's never scored."""

# Titles of interstitials that replace the whole page.
TITLES = ("just a moment", "attention required", "verify your connection", "access denied")
# Markup that a challenge interstitial carries. Real pages embed Turnstile or hCaptcha on forms,
# so markup alone counts only on a blocking status.
MARKERS = ("challenges.cloudflare.com", "cf-chl-", "hcaptcha.com", "verify your connection")
BLOCKING = {403, 429, 503}


def check(url, status, title, html):
    t = (title or "").strip().lower()
    if t.startswith(TITLES):
        raise Challenged(f"{url}: challenge page ({title.strip()})")
    h = (html or "").lower()
    if status in BLOCKING and any(m in h for m in MARKERS):
        raise Challenged(f"{url}: challenge page (HTTP {status})")
```

The markers are a first guess. *Shopify blocked-scan handling* will tune them against a real Shopify "verify your connection" page (`03-research.md` §4.14 is still open). The fixtures cover the Cloudflare and Shopify cases as they're known today.

### `psi.py` edits

```python
RUNS = 5
MAX_CONCURRENCY = 1   # never two Lighthouse runs at once on one machine
LAB = TOOLS.parent.parent / "lab.mjs"

def fetch(url, strategy, tries=2, timeout=150):
    """One local Lighthouse run, as a PSI-shaped doc, or None after `tries` failures.
    Raises Challenged when a challenge page stood in for the page."""
    last = None
    for attempt in range(1, tries + 1):
        try:
            r = subprocess.run(["node", str(LAB), "lighthouse", url, strategy],
                               capture_output=True, text=True, timeout=timeout)
            if r.returncode == 0:
                d = json.loads(r.stdout)
                page = d.pop("_page")
                challenge.check(url, page["status"], page["title"], page["html"])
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
```

In `capture(raw, urls, fresh, strategies=("mobile", "desktop"), on_run=None)`: remove `key = load_key()`, build `jobs` from `strategies`, call `fetch(url, strat)`, and call `on_run(rf)` after `rf.write_text(...)`. `Challenged` isn't caught, so it surfaces from `list(ex.map(...))` and stops the job.

`ranges(raw, urls, strategy)` reads the per-run files with the same `score`, `audit_s`, `audit_ms`, and `audit_raw` helpers the scorecard uses, and returns:

```python
{"<label> — <device>": {"perf": {"median": 87, "low": 81, "high": 90, "runs": 5}, "lcp_s": {...}, ...}}
```

The metrics are `perf`, `a11y`, `bp`, `seo`, `lcp_s`, `cls`, `fcp_s`, `ttfb_s`, `tbt_ms`, `si_s`, and `benchmark_index`. Non-numeric `"—"` cells are skipped, and `runs` counts what's left. The perf median equals the median run's perf score. Other metrics are per-metric medians, so for example the LCP median can differ from the median run's LCP. The scorecard shows ranges from `ranges-*.json`. Findings read the median run, as Hazel's do.

### `job.py`

```python
def lab(run, device):
    raw = run / "raw"
    urls = config.golden_path()
    psi.capture(raw, urls, True, strategies=(device,), on_run=emit)
    for label, url in urls:
        r = subprocess.run(["node", str(LAB), "axe", url, device], capture_output=True, text=True, timeout=150, check=True)
        d = json.loads(r.stdout)
        page = d.pop("_page")
        challenge.check(url, page["status"], page["title"], page["html"])
        (raw / f"{psi.cache_path(raw, url, device).name.removesuffix('.psi.json')}.axe.json").write_text(json.dumps(d))
    (raw / f"ranges-{device}.json").write_text(json.dumps(psi.ranges(raw, urls, device)))

def site(run):
    raw = run / "raw"
    urls = config.golden_path()
    seo.capture(raw, urls, True)
    crawl.capture(raw, True, False)

def emit(path):
    print(json.dumps({"file": path.name}), flush=True)

# main: mkdir raw, dispatch; on Challenged print {"error": "challenge", "message": str(e)} and exit 3.
```

### `server.py`, the streaming loop

```python
def run_job(self, mode, args, toml):
    run = Path(tempfile.mkdtemp(prefix="hobbes-"))
    (run / "hobbes.toml").write_text(toml)
    env = {**os.environ, "HOBBES_TOML": str(run / "hobbes.toml")}
    proc = subprocess.Popen([sys.executable, str(JOB), mode, str(run), *args],
                            stdout=subprocess.PIPE, text=True, env=env)
    sent, failure = set(), None
    try:
        for line in proc.stdout:
            ev = json.loads(line)
            if "file" in ev:
                self.send_event(file_event(run / "raw" / ev["file"]))
                sent.add(ev["file"])
            else:
                failure = ev
        code = proc.wait()
        if code == 0:
            for f in sorted((run / "raw").iterdir()):
                if f.name not in sent:
                    self.send_event(file_event(f))
            self.send_event({"done": {"versions": VERSIONS}})
        else:
            self.send_event(failure or {"error": "failed", "message": "Measurement failed"})
    except (BrokenPipeError, ConnectionResetError):
        proc.kill()   # the caller went away. Don't keep measuring for no one
    finally:
        shutil.rmtree(run, ignore_errors=True)
```

Request validation happens at this boundary. The server returns `400` for: a body that isn't JSON; `device` not in `mobile`/`desktop` on `/lab`; `pages` not a list of 1–10 entries; a `url` that isn't `http(s)://` with a host; a `label` that isn't a short string; or a `sample_path` that doesn't start with `/`. A second job while one runs gets `409`. The TOML is built from the validated values, with `json.dumps` for each string (a JSON string is a valid TOML basic string for these inputs). Only internal callers reach the container, but the URL started out as user input.

### `Dockerfile`, the pinning parts

```dockerfile
FROM --platform=linux/amd64 node:22-bookworm-slim@sha256:<digest recorded at build>
ARG CHROME_VERSION=158.0.8127.107
ARG SITEONE_VERSION=2.5.1
ARG SITEONE_SHA256=<recorded at build>
RUN apt-get update && apt-get install -y --no-install-recommends python3 tzdata ca-certificates curl \
 && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
RUN npx @puppeteer/browsers install chrome@${CHROME_VERSION} --path /opt/chrome --install-deps
ENV CHROME_PATH=/opt/chrome/chrome/linux-${CHROME_VERSION}/chrome-linux64/chrome
RUN curl -fsSL -o /tmp/siteone.tgz \
      https://github.com/janreges/siteone-crawler/releases/download/v${SITEONE_VERSION}/siteone-crawler-v${SITEONE_VERSION}-linux-x64.tar.gz \
 && echo "${SITEONE_SHA256}  /tmp/siteone.tgz" | sha256sum -c - \
 && mkdir /opt/siteone && tar -xzf /tmp/siteone.tgz -C /opt/siteone && rm /tmp/siteone.tgz \
 && ln -s "$(find /opt/siteone -name siteone-crawler -type f)" /usr/local/bin/siteone-crawler
COPY lab.mjs server.py ./
COPY hobbes/tools hobbes/tools
RUN node -e 'const v=n=>require(n+"/package.json").version; console.log(JSON.stringify({
      chrome: process.env.CHROME_VERSION, lighthouse: v("lighthouse"), axe_core: v("axe-core"),
      siteone: process.env.SITEONE_VERSION, node: process.versions.node }))' > versions.json \
 && python3 -c 'import json,sys; d=json.load(open("versions.json")); d["python"]=sys.version.split()[0]; json.dump(d,open("versions.json","w"))'
USER node
EXPOSE 8080
CMD ["python3", "server.py"]
```

Chrome for Testing ships only for linux x64, so the image is `linux/amd64`, which is also what Cloudflare Containers run. If `--install-deps` isn't in `@puppeteer/browsers` 3.3.1, install the packages listed in `chrome-linux64/deb.deps`, which ships inside the Chrome zip. Lighthouse's `package.json` may not be reachable through `require` because of its `exports` map. If so, read it with `fs` from `node_modules/lighthouse/package.json`.

## Verification

### Success State checks (copied from `01-goal.md`)

- [ ] A new user enters a URL and sees a scorecard with findings, with no repo connected. *(This feature supplies the measurement under it: the container turns URLs into the `raw/` that findings and the scorecard read. The URL entry, the Workflow call, the scorecard, and the findings come with later Phase 1 features, so this box stays open until they land.)*
- [x] On a configured repo, `python3 hobbes/tools/cli.py cycle` creates `hobbes/cycle/<date>-<letter>/` containing `01-baseline.md`, `01-baseline.metrics.json`, and `02-evaluation.md`, and `cli.py status` reports the stage. *(Only the part this feature ports applies: the container's `raw/` must let Hazel's unchanged `evaluation.py` write `02-evaluation.md`. See smoke check 6.)*

### Unit tests (`python3 -m unittest discover -s measure/tests`, stdlib only, written before the code they test)

- [x] `challenge.check`: a Cloudflare "Just a moment..." fixture raises; a page titled "Verify your connection" raises; a `403` page with `challenges.cloudflare.com` raises; a `200` page with an hCaptcha contact form doesn't raise; the plain fixture doesn't raise.
- [x] `psi.capture` with `fetch` stubbed: one strategy produces 5 per-run files and one median file, and none for the other strategy; `on_run` fires once per run, in order; the median file is the middle run by perf score.
- [x] `psi.capture` with the third `fetch` raising `Challenged`: the exception propagates, runs 4 and 5 are never attempted, and no median file is written.
- [x] `psi.ranges` over 5 stubbed docs: correct `median`, `low`, `high`, and `runs` per metric; a `"—"` cell is skipped and `runs` drops to 4.
- [x] `seo.fetch` with `urlopen` stubbed to return a challenge page: raises `Challenged` and writes no `.seo.json`.
- [x] `server` validation: each bad body listed above → `400`; a second job while one is running → `409`; a valid body produces TOML that parses back to the same pages and `sample_path` *(read back with `tomllib`, since `config.py` reads its path once at import)*.

### Smoke test (`measure/tests/smoke.sh`, Docker)

1. [x] `docker build --platform linux/amd64 -t hobbes-measure measure` succeeds, and the SiteOne checksum check passes.
2. [x] `docker run` then `curl localhost:8080/health` → `200`.
3. [x] `POST /lab` with `{"device":"mobile","pages":[{"url":"https://example.com/"}]}`: 5 `-r<i>.psi.json` events arrive one at a time, then the median, the `.axe.json`, and `ranges-mobile.json`, then `done` with every version set. Each LHR's `lighthouseVersion` is `13.7.0`, and its `userAgent` names Chrome 158.
4. [x] `POST /lab` for a page that serves `fixtures/challenge-cloudflare.html` with `403` (a host-side `python3 -m http.server`-style fixture server, reached through `host.docker.internal`) → the stream ends with `{"error":"challenge"}`, and no median file is sent.
5. [x] `POST /site` with Hazel's three golden-path URLs and `"sample_path": "/products/"` → `.seo.json` files, `site.seo.json`, `crawl.json`, `crawl-report.html`, then `done`.
6. [x] Parity: write the files from checks 3 (for both devices, with Hazel's three URLs) and 5 into `<tmp>/raw/`, then run Hazel's unchanged `python3 reference-projects/hazel/hobbes/tools/evaluation.py --run-dir <tmp> --out <tmp>/02-evaluation.md` → exit `0`, with findings in the A11Y, SEO, PERF, SEC, and BP sections.

### Commands

- [x] `python3 -m unittest discover -s measure/tests` passes.
- [x] `measure/tests/smoke.sh` passes.
- [x] `npm run typecheck` and `npm test` at the root still pass. The Worker doesn't change, but the stop hook runs them anyway.

## Risks

- **Lighthouse scores differ from PSI.** Local Lighthouse throttles differently (`03-research.md` line 234), so Hazel's PSI-era numbers won't match. *Pass-bar calibration* owns that. This feature records `benchmarkIndex` and the full range so the comparison is possible.
- **Local timings on an Apple Silicon Mac are meaningless.** The `linux/amd64` image runs under emulation, so the smoke test checks correctness, not speed. Real timings come from the first deployed run.
- **Job length.** 3 pages × 5 runs × ~25 s is about 6–7 minutes per device container, longer than the ~2 minutes in `03-research.md` line 111, which assumed one page. The crawl can take longer. *First scan with live progress* must stream this response from a Workflow step without hitting a subrequest or step timeout. Verify those limits then.
- **Challenge false positives and misses.** The markers are unverified against a real Shopify challenge. A miss scores a challenge page. A false positive fails a real scan. The fixtures pin today's behavior, and *Shopify blocked-scan handling* tunes it. SiteOne's crawl doesn't run the check at all: a challenged crawl shows up as `403` or `503` pages in `crawl.json`. Flagged for that feature.
- **Chrome without its sandbox** visits arbitrary URLs. The container VM is the boundary, and it runs as the non-root `node` user. The Worker must still reject private and loopback URLs when a site is added (*Sign up and add a site*), because the container would fetch them.
- **Pinned versions go stale.** That's on purpose: upgrades happen deliberately. Dependabot isn't set up for `measure/` (see the end of this doc).
- **`lab.mjs` assumptions** (the page stays on the audited URL after `lighthouse()` returns, and how the axe mode gets its emulation) are checked first, in Phase 1.

## Checklist

### Phase 1: Image and Lighthouse runner
- [x] Write `measure/package.json` with exact pins and generate `package-lock.json` with `npm install` inside `measure/`
- [x] Write `measure/lab.mjs` and the `Dockerfile` (base digest, Chrome, SiteOne checksum, `versions.json`)
- [x] Build the image; run `node lab.mjs lighthouse https://example.com/ mobile` and `… axe …` inside it; confirm the `lab.mjs` assumptions in Risks *(confirmed on example.com: the page stays on the audited URL, so title and HTML are the scored page's; axe ran against it and reports axe-core 4.14.1; Lighthouse 13.7.0, Chrome 158. The `Dockerfile` has no `--platform` on `FROM` because Docker warns on a constant there. Build with `docker build --platform linux/amd64`.)*

### Phase 2: Port the tools
- [x] Copy `config.py`, `psi.py`, `seo.py`, and `crawl.py` from `reference-projects/hazel/hobbes/tools/` into `measure/hobbes/tools/`, unedited, in their own commit
- [x] Write `test_challenge.py`, `test_psi.py`, and the `seo.fetch` test (failing first)
- [x] Write `challenge.py`; make the `config.py`, `psi.py`, and `seo.py` edits until the tests pass *(as built: `capture()` runs a plain loop instead of a one-worker thread pool, because a pool would keep running queued jobs after a `Challenged`. `seo.fetch` also checks 4xx and 5xx bodies, since a blocked page arrives as an `HTTPError`. 14 tests pass.)*

### Phase 3: Job runner and server
- [x] Write `test_server.py` (failing first)
- [x] Write `job.py` and `server.py` until the tests pass *(as built: the TOML builder also rejects DEL and writes non-ASCII as itself, since JSON's surrogate-pair escapes aren't valid TOML. 23 tests pass.)*

### Phase 4: Smoke test and parity
- [x] Write the fixtures and `measure/tests/smoke.sh` *(as built: the smoke test measures a small fixture site served from the host by `tests/fixture_site.py`, not example.com or Hazel's live store. That keeps it deterministic and puts no load on a client's production site. The fixture has a nameless button and a page with no meta description, so parity can require `A11Y-1` and `SEO-1`. Two pages, 5 runs each, both devices: about 5 minutes under amd64 emulation.)*
- [x] Smoke checks 1–5 pass
- [x] Parity check 6 passes against Hazel's unchanged `evaluation.py` *(16 findings on the fixture. The first full run found two image bugs the unit tests couldn't: the glibc SiteOne build, and `/app/tmp` not being writable by `node`. Both fixed in the `Dockerfile`.)*

### Phase 5: Check and hand off
- [x] `python3 -m unittest discover -s measure/tests`, `smoke.sh`, `npm run typecheck`, and `npm test` pass
- [x] Note for *First scan with live progress*: the NDJSON contract, the run lengths measured in Phase 4, and the `Container` binding still to add
  - Contract: `POST /lab` (one device) and `POST /site` stream NDJSON, ending in `done` (with `versions`) or `error` (`challenge` or `failed`). A stream with neither means the container died. One job per container; a second gets `409`.
  - Run length: the 2-page fixture, 5 runs per device, took about 5 minutes for the whole smoke test under amd64 emulation on a Mac. That's not a Cloudflare number. Measure real timings on the first deployed run, and check the Workflow step and subrequest limits before streaming a multi-minute response.
  - Still to add there: the `Container` class, `containers` entry, `sleepAfter`, `instance_type`, and the Workflow call. Dependabot entries for `measure/` are also still open.

Not in this plan, worth considering: Dependabot `docker` and `npm` entries for `/measure`, so pinned upgrades arrive as PRs.
