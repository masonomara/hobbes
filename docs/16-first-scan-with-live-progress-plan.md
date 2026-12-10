# First scan with live progress plan

Feature: **First scan with live progress** (`docs/04-scope.md`, Phase 1): "a Workflow runs the full measurement (two containers, one per device), streams each run as it lands, shows timing-free findings after the first run, and shows the score once all 5 runs finish. Beyond capacity, scans queue with a visible position." Depends on *Site foundation*, *Measurement container*, and *Findings catalog*. Size M.

Written 2026-12-09 from `docs/01-goal.md`, `docs/04-scope.md`, plans 08, 10, and 14, and the code in `src/`, `test/`, `migrations/`, and `measure/`.

I built a throwaway draft outside the repo, and the code below comes from it.

- **Tested:**
  - It type-checks. 162 Worker tests and the 59 existing Python tests pass, and so does `measure/tests/smoke.sh`.
  - Real scans of `example.com` ran in Docker under `wrangler dev`. The latest showed its first run and early findings at 17 s, the score at 80 s, and finished at 81 s.
  - In Chrome at 375 px, the page kept itself up to date without reloading.
  - I replayed the Phase 2 and 3 code in task order on a clean copy. It type-checked and its tests passed after every task. The four fixes below came after that replay, and were tested together.
- **Not tested:** anything on Cloudflare itself, including real timings, cost, and the containers' start time.
- **Not written yet:** the tests marked *new* under Verification.

**The bar is Linear's website and Apple Notes** (decided, `docs/01-goal.md`, Experience Principles). Each choice has to help the user, the developer, and the agent at once:

- **Users**: enter a URL, and the scan fills in by itself. One number, one list, one button.
- **Developers**: one Worker, with no new package and no build step. One new file talks to containers, and one short script keeps pages live. Tests run without Docker.
- **Agents**: each container does one job, and one request (`GET /api/sites/<id>`) returns the whole live state of a scan.

I checked the plan against that bar again and fixed four things in the draft:

1. **A mistyped address sent the Sites screen into an endless reload.** The live script fetched the wrong page after a form error. I reproduced it in Chrome, and it now loads once and keeps the error.
2. **A new scan could flash "Number 1 in line"** for a moment, even with no line. The position now shows only after a 5-second wait.
3. **Scan again did nothing at the daily limit.** It now says "Too many scans today. Try again tomorrow."
4. **A store behind a password got its password page scored.** The scan now stops and says "This site is behind a password."

## Decisions

All five are settled (2026-12-09).

1. **Adding a site opens that site's screen.** It's new, at `/sites/<id>`, and it's where the scan shows live. *Scorecard and Findings screens* will build on it.
2. **Findings show as a count per system** ("Images 2"), not as titles. Today's titles are written for agents ("button-name — 12 node(s)"). Readable findings come with *Scorecard and Findings screens*.
3. **Only the home page gets the Lighthouse runs for now.** The crawl still covers up to 200 pages. *Golden paths* adds more measured pages.
4. **At most 20 scans run at once**, across all customers. It caps the bill, and it's one number in `wrangler.jsonc`.
5. **The two Lighthouse containers get 2 CPUs each**, not the 1 that `docs/03-research.md` assumed. I estimate $0.03 a scan if each device takes 3 minutes.
   - **We use Lighthouse and Chrome together, and no API.** Lighthouse is Google's open-source testing tool. It runs inside our container and drives a real Chrome there (`measure/lab.mjs`). Google's hosted version, the PageSpeed Insights API, isn't used.
   - Both share the container's CPUs, so Lighthouse asks for [at least 2 dedicated cores](https://github.com/GoogleChrome/lighthouse/blob/main/docs/variability.md) to keep scores steady.

## What exists today

- `src/analysis-workflow.ts`: the `measure` step always fails, so every site shows "Scan failed".
- `src/site-agent.ts`: starts runs (one at a time, 20 a day), marks their status, and stores findings (`recordFindings`). Every state change already reaches members' open WebSockets.
- `src/sites.ts`: the Sites screen and `LatestScore`. Nothing writes `sites.latest_score_json`.
- `measure/`: a tested image that answers `/lab`, `/site`, and `/findings`. Nothing in the Worker calls it.
- `wrangler.jsonc`: the `FILES` bucket exists and is unused.
- No page runs any JavaScript, and the Content Security Policy blocks all of it (`src/html.ts`).

## Approach

### One scan

```
start → resolve ─┬─ measure mobile ──┬─ score ─┬─ findings → finish
                 ├─ measure desktop ─┘         │
                 └─ measure site ──────────────┘
```

| Step | Does | Container |
| --- | --- | --- |
| resolve | Follows redirects to the site's real address. Stops if it's private or behind a password | `basic` |
| measure mobile, measure desktop | 5 Lighthouse runs and an axe pass | `standard-3` (2 CPUs, 8 GB) |
| measure site | Crawl and SEO | `standard-1` |
| score | Averages the medians and shows the score | none |
| findings | Runs the catalog over the files and stores the result | `standard-1` |

- **Each job gets its own container**, because work beside a Lighthouse run would skew its timings. The scope's "one per device" still holds for the Lighthouse runs.
- **The score doesn't wait for the crawl**, which can take minutes on a big site.
- **A job is retried once**, which covers a container or a deploy that died. A blocked, private, or locked site isn't retried.
- **If any job fails, the rest stop.** The site keeps its last score.

### Cloudflare's container API changed

The scope note names the `Container` class, `sleepAfter`, and `instance_type`. Cloudflare has since [deprecated that class](https://developers.cloudflare.com/containers/). This plan uses what replaced it: a plain Durable Object that starts its own container through `this.ctx.container`, with `scheduling_policy: "durable_object"`. It's in public beta.

`src/measurer.ts` is that object. It starts a container, runs one job, saves each file to R2 as it arrives, tells the site's agent, and destroys the container. A container therefore never outlives its job, which is what `sleepAfter` was for.

### Live progress

- The agent's live state gains the runs landed per device, the early findings, and the score.
- A 47-line script, `public/live.js`, listens to the site's WebSocket. On each change it fetches the page again and swaps in the parts marked `data-live`. Each page tells the script which address to fetch. **The server stays the only place that builds HTML.**
- This is the small script that plan 14 expected (Why server-rendered HTML). The Content Security Policy now allows scripts and connections from Hobbes's own address, and still blocks inline scripts.

### Findings after the first run

After the first Lighthouse run, the container runs the normal catalog on that one run. It keeps only results that don't depend on timing: Lighthouse's accessibility and best-practice checks, plus 11 named performance checks, such as unused JavaScript. They live only in the live state. The finished catalog replaces them.

### The queue

- Cloudflare holds back runs past the limit (`concurrency` on the Workflow), but it doesn't report a position.
- So `sites.scan_queued_at` records when a scan joined the queue and is cleared when it starts. The position is the number of sites with that time or earlier: "Number 3 in line".
- A scan with room to run starts in about a second, so the position shows only after 5 seconds.
- `wrangler dev` doesn't apply the limit, so a test covers the position.

### The screen

`/sites/<id>` shows, from top to bottom:

| State | Status | Below it |
| --- | --- | --- |
| Waiting | "Scanning", then "Number 3 in line" after 5 seconds | nothing |
| Running | "Scanning", then the score | Progress for **Mobile**, **Desktop**, and **All pages**, then the early findings per system |
| Done | The score | Findings per system, and **Scan again** |
| Failed | The reason, such as "This site blocked the scan." | The last findings, and **Scan again** |

**Scan again** is there because a finished or failed scan needs a next action (Experience Principles). At the limit of 20 scans a day, it says "Too many scans today. Try again tomorrow." Scores on the Sites screen update live too, and each site's name links to its screen.

### Private addresses

This does steps 2 and 3 of Private addresses in plan 14.

1. **Before the scan**, `address.py` looks up every hostname on the way through the redirects, and refuses any that isn't public.
2. **During the scan**, two checks cover an address that changes later, or a page that sends Chrome elsewhere:
   - Cloudflare answers 403 for plain-HTTP requests to private ranges (`interceptOutboundHttp`). It only covers port 80.
   - `lab.mjs` checks the address behind every response. If one is private, the run fails and its data is dropped.

**This replaces the firewall rule that plan 14 suggested.** The image has no firewall tool, and Docker on this machine doesn't let the container add rules, so one couldn't be tested before a deploy. One gap is left: a page can still send a blind request to a private address on another port. The container holds no secrets and Hobbes never shows the reply, so there's little to gain.

### Removing a site

`remove()` stops the Workflow, stops all five containers and waits for them, then deletes everything under `sites/<id>/` in R2. Waiting matters, because a running job would otherwise write files after the delete.

## Alternatives rejected

- **The `Container` class.** Deprecated.
- **One container for all jobs.** Jobs would skew each other's timings, or run one after another and take about twice as long.
- **The Workflow reading the container's stream itself.** A step's result is limited to 1 MiB, and one Lighthouse result can be larger.
- **Choosing early findings in TypeScript.** It would be a second catalog that drifts from the Python one.
- **Sending all the container's traffic through a Worker.** It adds time to every request and skews the performance score.
- **A framework, or templates in the browser.** The page would be built in two places.
- **Asking Workflows for the queue position.** It doesn't have one.
- **A `scores` table.** The ranges and versions are already in R2. *Scheduled analysis and trend* can add one when it needs history.

## Files

| File | Change |
| --- | --- |
| `measure/hobbes/tools/address.py` | New. Follows redirects, and refuses private addresses and locked sites |
| `measure/hobbes/tools/job.py` | `resolve` mode, early findings, the `address` and `locked` errors |
| `measure/hobbes/tools/crawl.py` | At most 200 pages. A site with no sitemap no longer fails |
| `measure/hobbes/tools/psi.py`, `measure/lab.mjs` | Refuse a page that loaded anything from a private address |
| `measure/server.py` | `/resolve`, early findings, and a connection bug fix |
| `src/measurer.ts` | New. Runs one job in one container |
| `src/analysis-workflow.ts` | The real steps |
| `src/site-agent.ts` | Progress, early findings, score, queue time, full removal |
| `src/sites.ts` | `latestScore`, the site screen, **Scan again**, links and live scores |
| `src/index.ts` | Two routes and two exports |
| `src/html.ts`, `public/live.js` (new), `public/style.css` | Live updates and the new screen's styles |
| `migrations/0005_scan_queue.sql` | New. `sites.scan_queued_at` |
| `wrangler.jsonc` | The container, its binding, and the limit of 20 |
| `vitest.config.ts`, `.gitignore` | Tests run without Docker |
| Tests | `test/measurer.test.ts` and `measure/tests/test_address.py` are new. `test/{helpers,workflow,agent,sites,banned-words}.test.ts`, `measure/tests/test_{job,server,psi,crawl}.py`, and `smoke.sh` change |

## Code

Blocks marked `diff` are changes to the current files.

### `vitest.config.ts` and `.gitignore`

Once `wrangler.jsonc` lists a container, `npm test` would build its image and need Docker. The setting that stops it can't go in `wrangler.jsonc`, because it also breaks containers in `npm run dev`. So the tests use a generated copy. `.gitignore` gains `wrangler.test.json`.

```diff
@@ -1,12 +1,19 @@
 import { cloudflareTest, readD1Migrations } from "@cloudflare/vitest-plugin";
+import { writeFileSync } from "node:fs";
 import { defineConfig } from "vitest/config";
+import { experimental_readRawConfig } from "wrangler";

 // wrangler.jsonc lists this secret as required, and tests have no .dev.vars.
 process.env.GITHUB_CLIENT_SECRET ??= "test-secret";

+// Tests fake the container, so they run without Docker. The plugin reads that choice only from a
+// config file, and paths in it are relative to the file, so a copy goes beside wrangler.jsonc.
+const { rawConfig } = experimental_readRawConfig({ config: "./wrangler.jsonc" });
+writeFileSync("./wrangler.test.json", JSON.stringify({ ...rawConfig, dev: { enable_containers: false } }));
+
 export default defineConfig(async () => ({
   plugins: [
     cloudflareTest({
-      wrangler: { configPath: "./wrangler.jsonc" },
+      wrangler: { configPath: "./wrangler.test.json" },
       miniflare: { bindings: { TEST_MIGRATIONS: await readD1Migrations("./migrations") } },
     }),
```

### `measure/hobbes/tools/address.py`

```python
"""address.py — where a site's URL leads, and a refusal if any hop isn't on the public internet."""

import ipaddress
import os
import socket
import urllib.error
import urllib.parse
import urllib.request

# The same browser name seo.py sends, so a site that redirects by user agent answers both alike.
UA = "Mozilla/5.0 (HobbesSEO)"


class NotPublic(Exception):
    """A URL that leads to a private address. The container never loads it."""


class Locked(Exception):
    """A site behind a password. Measuring it would score the password page."""


def check(url):
    u = urllib.parse.urlsplit(url)
    if u.scheme not in ("http", "https") or not u.hostname:
        raise NotPublic(url)
    if os.environ.get("HOBBES_ALLOW_PRIVATE"):   # set only by smoke.sh, whose site runs on the host
        return
    for *_, addr in socket.getaddrinfo(u.hostname, None, type=socket.SOCK_STREAM):
        if not ipaddress.ip_address(addr[0]).is_global:
            raise NotPublic(url)


class PublicOnly(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        check(newurl)
        return super().redirect_request(req, fp, code, msg, headers, newurl)


def resolve(url):
    """The URL after its redirects, with every hop checked. Raises NotPublic, Locked, or OSError when
    nothing answers. Any other error page is still an answer: the lab decides what it means."""
    check(url)
    req = urllib.request.Request(url, headers={"User-Agent": UA})
    try:
        with urllib.request.build_opener(PublicOnly).open(req, timeout=30) as r:
            final = r.geturl()
    except urllib.error.HTTPError as e:
        if e.code == 401:
            raise Locked(url)
        final = e.geturl()
    if urllib.parse.urlsplit(final).path.endswith("/password"):   # where a private Shopify store sends every page
        raise Locked(url)
    return final
```

### `measure/hobbes/tools/job.py`

```diff
@@ -17,5 +17,7 @@

 import json
+import shutil
 import sys
+import tempfile
 import traceback
 from pathlib import Path
@@ -23,4 +25,5 @@
 TOOLS = Path(__file__).resolve().parent
 sys.path.insert(0, str(TOOLS))
+import address
 import challenge
 import config
@@ -43,9 +46,34 @@


+# Lighthouse performance audits that don't depend on timing, so one run is enough to report them.
+STEADY = {f"perf/lighthouse/{a}" for a in (
+    "cache-insight", "duplicated-javascript-insight", "font-display-insight", "image-delivery-insight",
+    "legacy-javascript-insight", "render-blocking-insight", "total-byte-weight",
+    "unminified-css", "unminified-javascript", "unused-css-rules", "unused-javascript")}
+
+
+def early(raw, url, device):
+    """The findings one Lighthouse run is enough for, from the same catalog the finished scan uses."""
+    with tempfile.TemporaryDirectory() as tmp:
+        tmp = Path(tmp)
+        shutil.copy(psi.run_cache_path(raw, url, device, 0), psi.cache_path(tmp, url, device))
+        (tmp / "crawl.json").write_text("{}")
+        found = evaluation.as_json(evaluation.catalog(tmp))["findings"]
+    return [{"key": f["key"], "system": f["system"]} for f in found
+            if f["key"] in STEADY or f["key"].startswith(("a11y/lighthouse/", "bp/lighthouse/"))]
+
+
 def lab(run, device):
     raw = run / "raw"
     urls = config.golden_path()
+    first = psi.run_cache_path(raw, urls[0][1], device, 0)
+
+    def landed(path):
+        emit(path)
+        if path == first:
+            print(json.dumps({"early": early(raw, urls[0][1], device)}), flush=True)
+
     for label, url in urls:
-        psi.capture(raw, [(label, url)], True, strategies=(device,), on_run=emit)
+        psi.capture(raw, [(label, url)], True, strategies=(device,), on_run=landed)
         runs = sum(psi.run_cache_path(raw, url, device, i).exists() for i in range(psi.RUNS))
         if runs < MIN_RUNS:
@@ -81,4 +109,8 @@


+def resolve(run):
+    (run / "resolve.json").write_text(json.dumps({"url": address.resolve(config.golden_path()[0][1])}))
+
+
 def main():
     mode, run = sys.argv[1], Path(sys.argv[2])
@@ -89,4 +121,6 @@
         elif mode == "findings":
             findings(run)
+        elif mode == "resolve":
+            resolve(run)
         else:
             site(run)
@@ -94,4 +128,10 @@
         print(json.dumps({"error": "challenge", "message": str(e)}), flush=True)
         sys.exit(3)
+    except address.NotPublic as e:
+        print(json.dumps({"error": "address", "message": str(e)}), flush=True)
+        sys.exit(1)
+    except address.Locked as e:
+        print(json.dumps({"error": "locked", "message": str(e)}), flush=True)
+        sys.exit(1)
     except Failed as e:
         print(json.dumps({"error": "failed", "message": str(e)}), flush=True)
```

### `measure/server.py`

`Connection: close` fixes a bug the draft hit: the server closes each connection without saying so. The Worker then reused a dead one, and the second scan failed.

```diff
@@ -121,4 +121,6 @@
             self.send_header("Content-Type", content_type)
         self.send_header("Content-Length", str(len(data)))
+        # HTTP/1.0 closes after each reply. Unannounced, the caller reuses the dead connection.
+        self.send_header("Connection", "close")
         self.end_headers()
         self.wfile.write(data)
@@ -135,5 +137,5 @@

     def do_POST(self):
-        if self.path not in ("/lab", "/site", "/findings"):
+        if self.path not in ("/lab", "/site", "/findings", "/resolve"):
             return self.reply(404)
         files = None
@@ -153,6 +155,6 @@
         try:
             (run / "hobbes.toml").write_text(toml)
-            if files is not None:
-                return self.run_findings(run, files)
+            if files is not None or self.path == "/resolve":
+                return self.run_once(run, self.path.lstrip("/"), files or {})
             self.send_response(200)
             self.send_header("Content-Type", "application/x-ndjson")
@@ -175,9 +177,10 @@
         return proc, gone

-    def run_findings(self, run, files):
+    def run_once(self, run, mode, files):
+        """A job with one JSON reply, read from <run>/<mode>.json."""
         (run / "raw").mkdir()
         for name, text in files.items():
             (run / "raw" / name).write_text(text)
-        proc, gone = self.start_job(run, "findings")
+        proc, gone = self.start_job(run, mode)
         try:
             stdout, _ = proc.communicate(timeout=FINDINGS_TIMEOUT)
@@ -185,12 +188,12 @@
             stop(proc)
             proc.communicate()
-            failure = {"error": "timeout", "message": f"Findings took over {FINDINGS_TIMEOUT} s"}
+            failure = {"error": "timeout", "message": f"{mode} took over {FINDINGS_TIMEOUT} s"}
             return self.reply(422, json.dumps(failure), "application/json")
         if gone.is_set():
             return
-        out = run / "findings.json"
+        out = run / f"{mode}.json"
         if proc.returncode == 0 and out.exists():
             return self.reply(200, out.read_text(), "application/json")
-        failure = {"error": "failed", "message": "Findings failed"}
+        failure = {"error": "failed", "message": f"{mode} failed"}
         try:
             failure = json.loads(stdout.strip().splitlines()[-1])
@@ -208,4 +211,6 @@
                     self.send_file(run / "raw" / ev["file"])
                     sent.add(ev["file"])
+                elif "early" in ev:
+                    self.event(ev)
                 else:
                     failure = ev
```

### `measure/lab.mjs` and `measure/hobbes/tools/psi.py`

```diff
@@ -1,2 +1,3 @@
+import { BlockList, isIPv6 } from "node:net";
 import lighthouse, { desktopConfig } from "lighthouse";
 import puppeteer from "puppeteer-core";
@@ -7,4 +8,11 @@
 const CATEGORIES = ["performance", "accessibility", "best-practices", "seo"];

+// address.py checks where the URL leads before the scan. DNS can change after that, and a page can
+// send Chrome elsewhere, so the address each response came from is checked too.
+const PRIVATE = new BlockList();
+for (const [net, bits] of [["0.0.0.0", 8], ["10.0.0.0", 8], ["100.64.0.0", 10], ["127.0.0.0", 8], ["169.254.0.0", 16], ["172.16.0.0", 12], ["192.168.0.0", 16]]) PRIVATE.addSubnet(net, bits);
+for (const [net, bits] of [["::1", 128], ["fc00::", 7], ["fe80::", 10]]) PRIVATE.addSubnet(net, bits, "ipv6");
+const isPrivate = (ip) => !process.env.HOBBES_ALLOW_PRIVATE && PRIVATE.check(ip, isIPv6(ip) ? "ipv6" : "ipv4");
+
 // Lighthouse's Puppeteer recipe: no --enable-automation and no default viewport.
 const browser = await puppeteer.launch({
@@ -19,5 +27,8 @@
   // The main document's status. Lighthouse reports none when the document errored (a 403).
   let status = null;
+  let privateUrl = null;
   page.on("response", (r) => {
+    const ip = r.remoteAddress().ip?.replace(/^\[|\]$/g, "");
+    if (ip && isPrivate(ip)) privateUrl ??= r.url();
     if (r.request().isNavigationRequest() && r.frame() === page.mainFrame()) status = r.status();
   });
@@ -36,4 +47,5 @@
     out = { axe: await new AxePuppeteer(page).analyze(), _page: { status } };
   }
+  out._page.private = privateUrl;
   out._page.title = await page.title();
   out._page.html = (await page.content()).slice(0, 200_000);
```

```diff
@@ -22,4 +22,5 @@

 # Golden path comes from hobbes.toml via config.py (one source per client).
+import address
 import challenge
 from config import golden_path
@@ -95,4 +96,6 @@
     d = json.loads(stdout)
     page = d.pop("_page")
+    if page.get("private"):
+        raise address.NotPublic(page["private"])
     challenge.check(url, page["status"], page["title"], page["html"])
     return d, page
```

### `measure/hobbes/tools/crawl.py`

The crawl makes one request a second, so a site with 10,000 pages would take almost 3 hours.

```diff
@@ -26,4 +26,5 @@
 import tempfile
 import threading
+import urllib.error
 import urllib.parse
 import urllib.request
@@ -56,4 +57,5 @@
 # are identical every cycle.
 SAMPLE_SIZE = 100   # how many of the high-volume page type to keep when subsampling
+MAX_PAGES = 200     # at 1 request a second, a site with thousands of other pages would take hours


@@ -63,6 +65,8 @@
     sample_path set (or full=True), takes every page."""
     pat = config.sample_path()
-    if full or not pat:
-        return pages, "full sitemap" if full else "all pages (no sample_path set)"
+    if full:
+        return pages, "full sitemap"
+    if not pat:
+        return _cap(pages, "all pages (no sample_path set)")
     bucket = [p for p in pages if pat in p]
     other = [p for p in pages if pat not in p]
@@ -74,7 +78,16 @@
     chosen = sorted(set(other) | set(sample))
     note = f"all {len(other)} other + {len(sample)}/{len(bucket)} '{pat}' sampled"
-    return chosen, note
+    return _cap(chosen, note)


+def _cap(pages, note):
+    """Every Nth page, so the same sitemap always gives the same set."""
+    if len(pages) <= MAX_PAGES:
+        return pages, note
+    step = -(-len(pages) // MAX_PAGES)
+    chosen = pages[::step]
+    return chosen, f"{note}, then {len(chosen)}/{len(pages)} kept"
+
+
 def site_root():
     p = urllib.parse.urlparse(DEFAULT_URLS[0][1])
@@ -199,4 +212,8 @@
     try:
         sitemap, notes = expand_sitemap(root)
+    except urllib.error.HTTPError as e:
+        if e.code not in (404, 410):
+            sys.exit(f"✗ could not read sitemap ({e}).")
+        sitemap, notes = [], ["no sitemap"]
     except Exception as e:
         sys.exit(f"✗ could not read sitemap ({e}). The crawl is sitemap-driven; "
@@ -204,6 +221,6 @@
     for n in notes:
         print(f"  ⚠ {n}", file=sys.stderr, flush=True)
-    if not sitemap:
-        sys.exit("✗ sitemap expanded to 0 pages — nothing to crawl.")
+    if not sitemap:   # plenty of sites have none. The measured pages are still worth checking
+        sitemap = sorted({url for _, url in DEFAULT_URLS})
     pages, sample_note = select_pages(sitemap, full)
     print(f"  ✓ {len(sitemap)} pages in sitemap → crawling {len(pages)} ({sample_note})",
```

### `migrations/0005_scan_queue.sql`

```sql
-- When the site's scan joined the queue. Empty once it starts. Counting the earlier ones gives a
-- site's place in line, which Workflows doesn't report.
ALTER TABLE sites ADD COLUMN scan_queued_at TEXT;
CREATE INDEX sites_scan_queue ON sites(scan_queued_at) WHERE scan_queued_at IS NOT NULL;
```

### `wrangler.jsonc`

```diff
@@ -60,12 +60,30 @@
 				"name": "SITE_AGENT",
 				"class_name": "SiteAgent"
+			},
+			{
+				"name": "MEASURER",
+				"class_name": "Measurer"
 			}
 		]
 	},
+	"containers": [
+		{
+			"class_name": "Measurer",
+			"scheduling_policy": "durable_object",
+			"images": {
+				"measure": {
+					"dockerfile": "./measure/Dockerfile"
+				}
+			}
+		}
+	],
 	"workflows": [
 		{
 			"name": "analysis",
 			"binding": "ANALYSIS_WORKFLOW",
-			"class_name": "AnalysisWorkflow"
+			"class_name": "AnalysisWorkflow",
+			"concurrency": {
+				"limit": 20
+			}
 		}
 	],
@@ -76,4 +94,10 @@
 				"SiteAgent"
 			]
+		},
+		{
+			"tag": "v2",
+			"new_sqlite_classes": [
+				"Measurer"
+			]
 		}
 	]
```

### `src/site-agent.ts`

```diff
@@ -1,6 +1,19 @@
 import { Agent, type Connection, type ConnectionContext } from "agents";
+import { JOBS, measurer, runPrefix } from "./measurer";
+import type { LatestScore } from "./sites";

 type RunStatus = "queued" | "running" | "complete" | "failed";
-type Run = { id: string; status: RunStatus; startedAt: string; finishedAt: string | null; error: string | null };
+export type Run = {
+  id: string;
+  status: RunStatus;
+  startedAt: string;
+  finishedAt: string | null;
+  error: string | null;
+  // Lighthouse runs landed per device, and 1 once the crawl is done.
+  landed: { mobile: number; desktop: number; site: number };
+  score: LatestScore | null;
+  // What the first Lighthouse run already shows. The finished catalog replaces it.
+  early: { key: string; system: string }[];
+};
 type SiteState = { run: Run | null };

@@ -94,8 +107,18 @@
   }

-  // Closes every socket, stops a running scan, and deletes everything this agent stores.
+  // Closes every socket, stops a running scan, and deletes the site's files and this agent's storage.
   async remove() {
     for (const connection of this.getConnections()) connection.close(4004, "Site removed");
-    if (this.state.run) await this.stopWorkflow(this.state.run.id);
+    if (this.state.run) {
+      const { id } = this.state.run;
+      await this.stopWorkflow(id);
+      // Its containers outlive the Workflow, and would write files after they're deleted below.
+      await Promise.all(JOBS.map((job) => measurer(this.env, id, job).stop()));
+    }
+    for (;;) {
+      const { objects } = await this.env.FILES.list({ prefix: `sites/${this.name}/` });
+      if (!objects.length) break;
+      await this.env.FILES.delete(objects.map((o) => o.key));
+    }
     await this.destroy();
   }
@@ -145,8 +168,14 @@
     const startedAt = new Date(now).toISOString();
     this.sql`INSERT INTO analysis_runs (id, trigger, status, raw_prefix, started_at)
-             VALUES (${id}, ${trigger}, 'queued', ${`sites/${this.name}/runs/${id}/raw/`}, ${startedAt})`;
-    this.setState({ run: { id, status: "queued", startedAt, finishedAt: null, error: null } });
+             VALUES (${id}, ${trigger}, 'queued', ${`${runPrefix(this.name, id)}raw/`}, ${startedAt})`;
+    this.setState({
+      run: {
+        id, status: "queued", startedAt, finishedAt: null, error: null,
+        landed: { mobile: 0, desktop: 0, site: 0 }, score: null, early: [],
+      },
+    });
     try {
-      await this.runWorkflow("ANALYSIS_WORKFLOW", { runId: id }, { id });
+      await this.env.DB.prepare("UPDATE sites SET scan_queued_at = ? WHERE id = ?").bind(startedAt, this.name).run();
+      await this.runWorkflow("ANALYSIS_WORKFLOW", { runId: id, siteId: this.name }, { id });
     } catch (error) {
       // No Workflow exists to finish this run, so fail it here or it would block the site.
@@ -161,6 +190,6 @@
   // Called only by AnalysisWorkflow from inside a durable step, so it must be safe to repeat.
   async markRun(runId: string, status: Exclude<RunStatus, "queued">, error: string | null = null) {
-    const row = this.sql<Run>`
-      SELECT id, status, started_at AS startedAt, finished_at AS finishedAt, error FROM analysis_runs WHERE id = ${runId}`[0];
+    const row = this.sql<{ status: RunStatus; finishedAt: string | null; error: string | null }>`
+      SELECT status, finished_at AS finishedAt, error FROM analysis_runs WHERE id = ${runId}`[0];
     if (!row) throw new Error(`Unknown run ${runId}`);
     let current = row;
@@ -172,15 +201,41 @@
       // The summary lands before "complete" does, so a run is never complete without it. If this
       // write fails, the run stays running and the Workflow's fail step can still mark it failed.
-      if (status === "complete") await this.recordLatestRun(finishedAt!);
+      if (status === "complete") await this.recordLatestRun(finishedAt!, this.state.run!.score);
       this.sql`UPDATE analysis_runs SET status = ${status}, error = ${error}, finished_at = ${finishedAt} WHERE id = ${runId}`;
-      current = { ...row, status, error, finishedAt };
+      current = { status, error, finishedAt };
     }
     // A retried step for an older run must not overwrite the live run's state or the D1 summary.
     if (this.state.run?.id !== runId) return;
-    this.setState({ run: current });
+    this.updateRun(runId, current);
     // Repeated on a step retry, so a failed D1 write is retried until it lands.
+    if (status === "running") await this.env.DB.prepare("UPDATE sites SET scan_queued_at = NULL WHERE id = ?").bind(this.name).run();
     if (status === "failed") await this.recordLatestRun(current.finishedAt!);
   }

+  // The four below come from a running job or step, which may repeat, so each writes a whole value.
+  landed(runId: string, job: keyof Run["landed"], count: number) {
+    this.updateRun(runId, (run) => ({ landed: { ...run.landed, [job]: count } }));
+  }
+
+  foundEarly(runId: string, found: Run["early"]) {
+    this.updateRun(runId, (run) => ({ early: [...new Map([...run.early, ...found].map((f) => [f.key, f])).values()] }));
+  }
+
+  recordScore(runId: string, score: LatestScore) {
+    this.updateRun(runId, { score });
+  }
+
+  private updateRun(runId: string, change: Partial<Run> | ((run: Run) => Partial<Run>)) {
+    const { run } = this.state;
+    if (run?.id !== runId) return;
+    this.setState({ run: { ...run, ...(typeof change === "function" ? change(run) : change) } });
+  }
+
+  /** Open findings per system, from the last complete scan. */
+  systems(): { system: string; count: number }[] {
+    return this.sql<{ system: string; count: number }>`
+      SELECT system, count(*) AS count FROM findings WHERE status = 'open' GROUP BY system ORDER BY count DESC, system`;
+  }
+
   // Called only from a durable Workflow step, with a complete run's catalog. A repeat writes the
   // same values again, so it's safe to repeat without a guard.
@@ -213,6 +268,12 @@
   }

-  private async recordLatestRun(finishedAt: string) {
-    await this.env.DB.prepare("UPDATE sites SET latest_run_at = ? WHERE id = ?").bind(finishedAt, this.name).run();
+  // A failed run leaves the last score in place.
+  private async recordLatestRun(finishedAt: string, score: LatestScore | null = null) {
+    await this.env.DB.prepare(
+      `UPDATE sites SET latest_run_at = ?, latest_score_json = coalesce(?, latest_score_json), scan_queued_at = NULL
+        WHERE id = ?`,
+    )
+      .bind(finishedAt, score && JSON.stringify(score), this.name)
+      .run();
   }
 }
```

### `src/measurer.ts`

```ts
import { DurableObject, WorkerEntrypoint } from "cloudflare:workers";
import { getAgentByName } from "agents";
import type { Catalog } from "./site-agent";

export type Device = "mobile" | "desktop";
/** One container each, so no job slows another down. */
export const JOBS = ["resolve", "mobile", "desktop", "site", "findings"] as const;
export type Scan = { siteId: string; runId: string; url: string };
/** ranges-<device>.json: each page's median per metric. */
export type Ranges = Record<string, Record<string, { median: number }>>;
export type Failure = { error: "address" | "locked" | "challenge" | "failed"; message: string };
type Event = { file: string; text: string } | { early: { key: string; system: string }[] } | { done: { versions: unknown } } | Failure;

export const measurer = (env: Env, runId: string, job: (typeof JOBS)[number]) => env.MEASURER.getByName(`${runId}:${job}`);
export const runPrefix = (siteId: string, runId: string) => `sites/${siteId}/runs/${runId}/`;

// The crawl samples these instead of visiting every product.
const SAMPLE_PATH = "/products/";

// No page, redirect, or DNS change may lead Chrome to a private address.
const PRIVATE_RANGES = [
  "10.0.0.0/8", "100.64.0.0/10", "169.254.0.0/16", "172.16.0.0/12", "192.168.0.0/16", "fc00::/7", "fe80::/10",
];
export class DenyPrivate extends WorkerEntrypoint<Env> {
  override fetch() {
    return new Response("Forbidden", { status: 403 });
  }
}

/** Splits a job's reply into its events. A file can be several megabytes on one line. */
export async function* events(body: ReadableStream<Uint8Array>): AsyncGenerator<Event> {
  let parts: string[] = [];
  for await (const chunk of body.pipeThrough(new TextDecoderStream())) {
    const lines = chunk.split("\n");
    const rest = lines.pop()!;
    for (const line of lines) {
      yield JSON.parse(parts.join("") + line) as Event;
      parts = [];
    }
    parts.push(rest);
  }
}

// Runs one job in its own container. Holds no secrets and passes none: the container loads strangers' pages.
export class Measurer extends DurableObject<Env> {
  private job: Promise<unknown> | undefined;
  private stops = 0;

  async resolve(url: string): Promise<{ url: string } | Failure> {
    return this.inContainer("basic", async (port) => (await post(port, "resolve", { pages: [{ url }] })).json());
  }

  async lab(scan: Scan, device: Device): Promise<{ ranges: Ranges } | Failure> {
    const agent = await getAgentByName(this.env.SITE_AGENT, scan.siteId);
    let ranges: Ranges = {};
    let runs = 0;
    const failure = await this.stream("standard-3", "lab", { device, pages: [{ url: scan.url }] }, scan, async (event) => {
      if ("early" in event) return agent.foundEarly(scan.runId, event.early);
      if (event.file === `ranges-${device}.json`) ranges = JSON.parse(event.text) as Ranges;
      if (/-r\d\.psi\.json$/.test(event.file)) await agent.landed(scan.runId, device, ++runs);
    });
    return failure ?? { ranges };
  }

  async site(scan: Scan): Promise<Failure | null> {
    const failure = await this.stream("standard-1", "site", { pages: [{ url: scan.url }], sample_path: SAMPLE_PATH }, scan);
    if (!failure) await (await getAgentByName(this.env.SITE_AGENT, scan.siteId)).landed(scan.runId, "site", 1);
    return failure;
  }

  async findings(scan: Scan): Promise<Failure | null> {
    const prefix = `${runPrefix(scan.siteId, scan.runId)}raw/`;
    const files: Record<string, string> = {};
    for (const { key } of (await this.env.FILES.list({ prefix })).objects) {
      const name = key.slice(prefix.length);
      // The median runs, axe, SEO, and the crawl. Not the single runs, the ranges, or the crawl's HTML report.
      if (name !== "crawl.json" && !/(\.(axe|seo)|-(mobile|desktop)\.psi)\.json$/.test(name)) continue;
      files[name] = await (await this.env.FILES.get(key))!.text();
    }
    const reply = await this.inContainer("standard-1", async (port) =>
      (await post(port, "findings", { pages: [{ url: scan.url }], files })).json<Catalog | Failure>(),
    );
    if ("error" in reply) return reply;
    await (await getAgentByName(this.env.SITE_AGENT, scan.siteId)).recordFindings(scan.runId, reply);
    return null;
  }

  /** Ends the job, and waits until it can't write anything more. */
  async stop() {
    this.stops++;
    if (this.ctx.container?.running) await this.ctx.container.destroy();
    await this.job?.catch(() => {});
  }

  // Stores each file as it arrives. Null when the job finished.
  private async stream(
    instance: "standard-1" | "standard-3",
    path: "lab" | "site",
    body: object,
    scan: Scan,
    on?: (event: Extract<Event, { file: string } | { early: unknown }>) => Promise<void>,
  ): Promise<Failure | null> {
    const dir = runPrefix(scan.siteId, scan.runId);
    return this.inContainer(instance, async (port) => {
      for await (const event of events((await post(port, path, body)).body!)) {
        if ("error" in event) return event;
        if ("done" in event) {
          await this.env.FILES.put(`${dir}versions.json`, JSON.stringify(event.done.versions));
          return null;
        }
        if ("file" in event) await this.env.FILES.put(`${dir}raw/${event.file}`, event.text);
        await on?.(event);
      }
      throw new Error(`The container stopped during /${path}`);
    });
  }

  private async inContainer<T>(instance: "basic" | "standard-1" | "standard-3", use: (port: Fetcher) => Promise<T>): Promise<T> {
    const container = this.ctx.container!;
    // A retried step can find its last attempt still running.
    await this.stop();
    const { stops } = this;
    const run = async () => {
      for (const range of PRIVATE_RANGES) await container.interceptOutboundHttp(range, this.ctx.exports.DenyPrivate);
      if (this.stops !== stops) throw new Error("Stopped before the container started");
      container.start({ image: container.images.measure!, instance, enableInternet: true });
      try {
        const port = container.getTcpPort(8080);
        await ready(port);
        return await use(port);
      } finally {
        await container.destroy();
      }
    };
    const job = run();
    this.job = job;
    return job;
  }
}

async function ready(port: Fetcher) {
  for (let tries = 0; ; tries++) {
    try {
      if ((await port.fetch("http://measure/health")).ok) return;
    } catch (error) {
      if (tries >= 150) throw error;
    }
    await scheduler.wait(200);
  }
}

async function post(port: Fetcher, path: string, body: object): Promise<Response> {
  const res = await port.fetch(`http://measure/${path}`, { method: "POST", body: JSON.stringify(body) });
  // 422 carries a Failure. Anything else is a bug or a busy container.
  if (!res.ok && res.status !== 422) throw new Error(`/${path} answered ${res.status}: ${await res.text()}`);
  return res;
}
```

### `src/analysis-workflow.ts`

```ts
import { AgentWorkflow, type AgentWorkflowEvent, type AgentWorkflowStep } from "agents/workflows";
import { NonRetryableError } from "cloudflare:workflows";
import { type Device, type Failure, JOBS, measurer, type Scan } from "./measurer";
import type { SiteAgent } from "./site-agent";
import { latestScore } from "./sites";

// What members see. The container's own message can quote a tool's output, so it only goes to the logs.
const MESSAGES: Record<Failure["error"], string> = {
  address: "This site's address isn't public.",
  locked: "This site is behind a password.",
  challenge: "This site blocked the scan.",
  failed: "This site couldn't be scanned.",
};

// A retry covers a container or a deploy that died. It measures everything again, so it gets one.
const JOB = { retries: { limit: 1, delay: "10 seconds", backoff: "constant" }, timeout: "30 minutes" } as const;

export class AnalysisWorkflow extends AgentWorkflow<SiteAgent, { runId: string; siteId: string }> {
  async run(event: AgentWorkflowEvent<{ runId: string; siteId: string }>, step: AgentWorkflowStep) {
    const { runId, siteId } = event.payload;
    const job = (name: (typeof JOBS)[number]) => measurer(this.env, runId, name);
    try {
      await step.do("start", () => this.agent.markRun(runId, "running"));
      const url = await step.do("resolve", JOB, async () => {
        const site = await this.env.DB.prepare("SELECT url FROM sites WHERE id = ?").bind(siteId).first<{ url: string }>();
        return check(await job("resolve").resolve(site!.url)).url;
      });
      const scan: Scan = { siteId, runId, url };
      const lab = (device: Device) =>
        step.do(`measure ${device}`, JOB, async () => check(await job(device).lab(scan, device)).ranges);
      // The score waits for the two labs and not for the crawl, which can take longer.
      const score = Promise.all([lab("mobile"), lab("desktop")]).then((ranges) => {
        // Outside the step, so a missing category fails the run at once instead of being retried.
        const latest = latestScore(ranges);
        return step.do("score", () => this.agent.recordScore(runId, latest));
      });
      const site = step.do("measure site", JOB, async () => void check(await job("site").site(scan)));
      await Promise.all([score, site]);
      await step.do("findings", JOB, async () => void check(await job("findings").findings(scan)));
      await step.do("finish", () => this.agent.markRun(runId, "complete"));
    } catch (error) {
      const raw = error instanceof Error ? error.message : String(error);
      // Members see only what the code throws on purpose (a NonRetryableError, whose class name the
      // runtime prefixes). Anything else may carry internal detail, so it stays in the logs.
      const ours = raw.match(/^NonRetryableError: (.*)$/s);
      if (!ours) console.error(`Analysis run ${runId} failed:`, error);
      const message = ours ? ours[1]! : "The analysis failed";
      try {
        await step.do("fail", () => this.agent.markRun(runId, "failed", message));
      } catch (failError) {
        console.error(`Analysis run ${runId} couldn't be marked failed:`, failError);
        throw failError;
      }
      // One job failed, and the others would keep measuring for no one.
      await step.do("stop", async () => void (await Promise.all(JOBS.map((name) => job(name).stop()))));
      throw error;
    }
  }
}

function check<T>(result: T): Exclude<T, Failure> {
  if (result && typeof result === "object" && "error" in result) {
    const { error, message } = result as unknown as Failure;
    console.warn(`Measurement ended with ${error}: ${message}`);
    throw new NonRetryableError(MESSAGES[error]);
  }
  return result as Exclude<T, Failure>;
}
```

### `src/sites.ts`

```diff
@@ -1,4 +1,6 @@
 import { getAgentByName } from "agents";
-import type { Role, User } from "./auth";
+import { requireMember, type Role, type User } from "./auth";
+import type { Ranges } from "./measurer";
+import type { Run } from "./site-agent";
 import { errorText, formField, type Html, html, page, redirect } from "./html";

@@ -15,4 +17,19 @@
 }

+const METRICS: Record<keyof LatestScore, string> = { performance: "perf", accessibility: "a11y", bestPractices: "bp", seo: "seo" };
+
+/** Each category's median, averaged across pages and devices, and rounded down. */
+export function latestScore(ranges: Ranges[]): LatestScore {
+  const rows = ranges.flatMap((r) => Object.values(r));
+  const average = (metric: string) => {
+    const medians = rows.map((row) => row[metric]?.median ?? NaN);
+    const mean = medians.reduce((a, b) => a + b, 0) / medians.length;
+    // Lighthouse leaves a category out when one of its audits breaks. A score of the rest would mislead.
+    if (Number.isNaN(mean)) throw new Error(`A page has no ${metric} score`);
+    return Math.floor(mean);
+  };
+  return Object.fromEntries(Object.entries(METRICS).map(([key, metric]) => [key, average(metric)])) as LatestScore;
+}
+
 // Provisional: both will vary by plan once billing exists.
 const MAX_SITES = 10;
@@ -46,5 +63,5 @@
 <dialog popover id="remove-${site.id}" aria-labelledby="remove-${site.id}-title"><h2 id="remove-${site.id}-title">Remove ${name} and its results?</h2>
 <form method="post" action="/sites/remove"><input type="hidden" name="site" value="${site.id}"><button>Remove</button></form></dialog>`;
-  return html`<tr><th scope="row">${name}</th><td>${score}</td><td>${site.role === "owner" ? remove : ""}</td></tr>`;
+  return html`<tr><th scope="row"><a href="/sites/${site.id}">${name}</a></th><td id="score-${site.id}" data-live="${site.id}">${score}</td><td>${site.role === "owner" ? remove : ""}</td></tr>`;
 }

@@ -66,5 +83,6 @@
 ${errorText(failed?.error)}
 ${results.length ? html`<table><thead><tr><th scope="col">Site</th><th scope="col">Score</th><td></td></tr></thead><tbody>${results.map(siteRow)}</tbody></table>` : ""}
-</main>`,
+</main>
+<script src="/live.js" data-page="/" defer></script>`,
     failed ? 400 : 200,
   );
@@ -116,7 +134,60 @@
     });
   }
-  return redirect("/");
+  return redirect(inserted!.meta.changes ? `/sites/${id}` : "/");
 }

+const RUNS = 5;
+
+function progress(label: string, value: number | null, max: number): Html {
+  const bar = value === null ? html`<progress aria-label="${label}"></progress>` : html`<progress aria-label="${label}" value="${value}" max="${max}"></progress>`;
+  return html`<li><span>${label}</span>${bar}</li>`;
+}
+
+// One site: its scan while it runs, then its score and what was found.
+export async function siteScreen(env: Env, siteId: string, error?: string): Promise<Response> {
+  const site = await env.DB.prepare(
+    `SELECT url, latest_score_json AS score,
+            (SELECT count(*) FROM sites q WHERE q.removed_at IS NULL AND q.scan_queued_at <= s.scan_queued_at) AS place
+       FROM sites s WHERE id = ?`,
+  )
+    .bind(siteId)
+    .first<{ url: string; score: string | null; place: number }>();
+  const agent = await getAgentByName(env.SITE_AGENT, siteId);
+  const run = (await agent.currentRun()) as Run | null;
+  const active = run?.status === "queued" || run?.status === "running";
+  const score = active ? run.score : site!.score ? (JSON.parse(site!.score) as LatestScore) : null;
+  const systems = active ? countSystems(run.early) : await agent.systems();
+  // A scan with room to run starts in about a second, so only a longer wait is shown as a line.
+  const waiting = run?.status === "queued" && Date.now() - Date.parse(run.startedAt) > 5_000;
+  const status =
+    run?.status === "failed" ? (run.error ?? "") : waiting ? `Number ${site!.place} in line` : score ? blendedScore(score) : "Scanning";
+  return page(html`<header><a href="/">Sites</a></header>
+<main>
+<h1>${site!.url.replace("https://", "")}</h1>
+<div id="status" role="status" data-live="${siteId}"><p class="${typeof status === "number" ? "score" : "score text"}">${status}</p></div>
+<div id="scan" data-live="${siteId}"${run?.status === "queued" ? html` data-queued` : ""}>
+${run?.status === "running" ? html`<ul class="rows">${[progress("Mobile", run.landed.mobile, RUNS), progress("Desktop", run.landed.desktop, RUNS), progress("All pages", run.landed.site || null, 1)]}</ul>` : ""}
+${systems.length ? html`<ul class="rows">${systems.map((s) => html`<li><span>${s.system}</span><span>${s.count}</span></li>`)}</ul>` : ""}
+${active ? "" : html`<form method="post" action="/sites/scan"><input type="hidden" name="site" value="${siteId}"><button>Scan again</button></form>`}
+</div>
+${errorText(error)}
+</main>
+<script src="/live.js" data-page="/sites/${siteId}" defer></script>`, error ? 429 : 200);
+}
+
+function countSystems(found: Run["early"]) {
+  const counts = new Map<string, number>();
+  for (const { system } of found) counts.set(system, (counts.get(system) ?? 0) + 1);
+  return [...counts].map(([system, count]) => ({ system, count })).sort((a, b) => b.count - a.count || a.system.localeCompare(b.system));
+}
+
+export async function scanAgain(request: Request, env: Env): Promise<Response> {
+  const id = await formField(request, "site");
+  const member = await requireMember(request, env, id);
+  if (member instanceof Response) return redirect("/");
+  const result = await (await getAgentByName(env.SITE_AGENT, id)).startAnalysis("manual");
+  return "retryAfterSeconds" in result ? siteScreen(env, id, "Too many scans today. Try again tomorrow.") : redirect(`/sites/${id}`);
+}
+
 export async function removeSite(request: Request, env: Env, user: User): Promise<Response> {
   const id = await formField(request, "site");
```

### `src/index.ts`

```diff
@@ -5,11 +5,13 @@
 import { landing } from "./landing";
 import { codeScreen, sendCode, signInScreen, verifyCode } from "./sign-in";
-import { addSite, removeSite, sitesScreen } from "./sites";
+import { addSite, removeSite, scanAgain, siteScreen, sitesScreen } from "./sites";
 import { SESSION_EXPIRES_HEADER, SESSION_ID_HEADER } from "./site-agent";

 export { AnalysisWorkflow } from "./analysis-workflow";
+export { DenyPrivate, Measurer } from "./measurer";
 export { SiteAgent } from "./site-agent";

 const sitePattern = new URLPattern({ pathname: "/api/sites/:siteId" });
+const screenPattern = new URLPattern({ pathname: "/sites/:siteId" });
 const analysesPattern = new URLPattern({ pathname: "/api/sites/:siteId/analyses" });
 const agentPattern = new URLPattern({ pathname: "/agents/site-agent/:siteId" });
@@ -76,4 +78,6 @@
       return user ? addSite(request, env, user) : redirect("/sign-in");
     }
+    case "POST /sites/scan":
+      return scanAgain(request, env);
     case "POST /sites/remove": {
       const user = await currentUser(request, env);
@@ -82,4 +86,12 @@
   }

+  const screen = screenPattern.exec(request.url);
+  if (screen && (request.method === "GET" || request.method === "HEAD")) {
+    const siteId = screen.pathname.groups.siteId!;
+    const member = await requireMember(request, env, siteId);
+    // Signed out, or not a member: the home page says which.
+    return member instanceof Response ? redirect("/") : siteScreen(env, siteId);
+  }
+
   const site = sitePattern.exec(request.url);
   if (site && request.method === "GET") {
```

### `src/html.ts`

```diff
@@ -31,5 +31,5 @@
     headers: {
       "Content-Type": "text/html; charset=utf-8",
-      "Content-Security-Policy": "default-src 'none'; style-src 'self'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'",
+      "Content-Security-Policy": "default-src 'none'; style-src 'self'; script-src 'self'; connect-src 'self'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'",
     },
   });
```

### `public/live.js`

```js
// Keeps every [data-live] element current. Its value is a site ID, and that site's agent sends a
// message on each change. The page itself is fetched again, so the server stays the only renderer.
// The script tag names the page to fetch, because a form's error shows at the form's own address.
const { page } = document.currentScript.dataset;
let busy = false;
let again = false;

async function refresh() {
  if (busy) {
    again = true;
    return;
  }
  busy = true;
  try {
    const res = await fetch(page);
    if (!res.ok || res.redirected) return location.assign(page);
    const next = new DOMParser().parseFromString(await res.text(), "text/html");
    for (const el of document.querySelectorAll("[data-live]")) {
      const fresh = next.getElementById(el.id);
      if (!fresh) continue;
      if (el.innerHTML !== fresh.innerHTML) el.replaceChildren(...fresh.childNodes);
      el.toggleAttribute("data-queued", fresh.hasAttribute("data-queued"));
    }
  } finally {
    busy = false;
    if (again) {
      again = false;
      refresh();
    }
  }
}

function listen(siteId) {
  const socket = new WebSocket(`/agents/site-agent/${siteId}`);
  socket.onmessage = (event) => {
    if (JSON.parse(event.data).type === "cf_agent_state") refresh();
  };
  socket.onclose = (event) => {
    // Signed out, or the site was removed. Anything else is a dropped connection.
    if (event.code === 4001 || event.code === 4004) location.assign(page);
    else setTimeout(listen, 3000, siteId);
  };
}

for (const id of new Set([...document.querySelectorAll("[data-live]")].map((el) => el.dataset.live))) listen(id);
// A place in line changes when other sites' scans start, which this site's agent doesn't hear about.
setInterval(() => document.querySelector("[data-queued]") && refresh(), 10_000);
```

### `public/style.css`

```diff
@@ -34,4 +34,9 @@
 .sign-in form, dialog form { display: grid; gap: 0.75rem; }
 dialog .button { width: 100%; margin-top: 0.75rem; }
+.score { font-size: 3rem; font-weight: 600; line-height: 1.1; margin: 0.5rem 0 1.5rem; font-variant-numeric: tabular-nums; }
+.score.text { font-size: 1.125rem; font-weight: 400; color: var(--muted); }
+.rows { list-style: none; margin: 0 0 1.5rem; padding: 0; font-variant-numeric: tabular-nums; }
+.rows li { display: flex; justify-content: space-between; align-items: center; gap: 1rem; padding: 0.75rem 0; border-bottom: 1px solid var(--line); }
+progress { width: 50%; accent-color: var(--text); }

 /* The landing page is always dark: :root's light-dark() colors follow color-scheme. */
```

### `test/helpers.ts`

`mockMeasure` still lets a run finish without a container, and `failMeasure` ends every run with a chosen failure.

```diff
@@ -2,4 +2,5 @@
 import { env, exports } from "cloudflare:workers";
 import { vi } from "vitest";
+import { type Failure, Measurer } from "../src/measurer";
 import { hashToken, newToken, type Role } from "../src/auth";

@@ -78,10 +79,21 @@
   /^(\d{6}) is your Hobbes code/.exec(email.mock.calls.at(-1)![0].subject)![1]!;

-// For runs that aren't the subject of a test: they finish instead of failing at measure.
+const medians = (device: string) => ({
+  [`/ — ${device}`]: { perf: { median: 40 }, a11y: { median: 90 }, bp: { median: 80 }, seo: { median: 100 } },
+});
+
+// Stands in for every container, so a run finishes without Docker. The score step still runs.
 export async function mockMeasure() {
   const introspector = await introspectWorkflow(env.ANALYSIS_WORKFLOW);
   await introspector.modifyAll(async (m) => {
-    await m.mockStepResult({ name: "measure" }, {});
+    await m.mockStepResult({ name: "resolve" }, "https://example.com/");
+    await m.mockStepResult({ name: "measure mobile" }, medians("mobile"));
+    await m.mockStepResult({ name: "measure desktop" }, medians("desktop"));
+    await m.mockStepResult({ name: "measure site" }, {});
+    await m.mockStepResult({ name: "findings" }, {});
   });
   return introspector;
 }
+
+/** Every scan ends at its first job with this failure, without a container. */
+export const failMeasure = (failure: Failure) => vi.spyOn(Measurer.prototype, "resolve").mockResolvedValue(failure);
```

### `test/measurer.test.ts`

```ts
import { runInDurableObject } from "cloudflare:test";
import { env } from "cloudflare:workers";
import { getAgentByName } from "agents";
import { describe, expect, it, vi } from "vitest";
import { events, type Measurer, measurer, runPrefix, type Scan } from "../src/measurer";
import { ownerOfNewSite } from "./helpers";

const line = (event: object) => `${JSON.stringify(event)}\n`;

// A container that answers /health and one job. Records what happened to it.
function fakeContainer(reply: () => Response) {
  const log: string[] = [];
  const container = {
    running: false,
    images: { measure: "img" },
    interceptOutboundHttp: async (range: string) => {
      await scheduler.wait(5);
      log.push(`deny ${range}`);
    },
    start: (options: { enableInternet: boolean; env?: object }) => {
      container.running = true;
      log.push(`start ${JSON.stringify(options)}`);
    },
    destroy: async () => {
      container.running = false;
      log.push("destroy");
    },
    getTcpPort: () => ({ fetch: async (url: string) => (url.endsWith("/health") ? new Response() : reply()) }),
  };
  return { container, log };
}

async function scanOf(reply: () => Response, use: (m: Measurer, scan: Scan) => Promise<unknown>) {
  const { siteId } = await ownerOfNewSite();
  const scan = { siteId, runId: crypto.randomUUID(), url: "https://example.com/" };
  const { container, log } = fakeContainer(reply);
  const result = await runInDurableObject(measurer(env, scan.runId, "mobile"), async (m: Measurer, ctx) => {
    Object.defineProperty(ctx, "container", { value: container, configurable: true });
    return use(m, scan).catch((e: Error) => e.message);
  });
  return { scan, result, log };
}

describe("events", () => {
  it("joins a file split across chunks and splits events that share one", async () => {
    const big = "é".repeat(3_000_000);
    const bytes = new TextEncoder().encode(line({ file: "a", text: big }) + line({ file: "b", text: "2" }) + line({ done: { versions: {} } }));
    let at = 0;
    const body = new ReadableStream<Uint8Array>({
      pull(c) {
        if (at >= bytes.length) return c.close();
        c.enqueue(bytes.slice(at, (at += 65_537)));
      },
    });
    const seen = [];
    for await (const e of events(body)) seen.push("file" in e ? [e.file, e.text.length] : "done");
    expect(seen).toEqual([["a", 3_000_000], ["b", 1], "done"]);
  });
});

describe("a lab job", () => {
  const ranges = { "/ — mobile": { perf: { median: 90 } } };
  it("stores each file, returns the ranges, and destroys the container", async () => {
    const body = line({ file: "x-mobile-r0.psi.json", text: "{}" }) + line({ file: "ranges-mobile.json", text: JSON.stringify(ranges) }) + line({ done: { versions: { chrome: "1" } } });
    const { scan, result, log } = await scanOf(() => new Response(body), (m, s) => m.lab(s, "mobile"));
    expect(result).toEqual({ ranges });
    const dir = runPrefix(scan.siteId, scan.runId);
    const keys = (await env.FILES.list({ prefix: dir })).objects.map((o) => o.key.slice(dir.length));
    expect(keys.sort()).toEqual(["raw/ranges-mobile.json", "raw/x-mobile-r0.psi.json", "versions.json"]);
    expect(log.at(-1)).toBe("destroy");
    expect(log).toContain("deny 169.254.0.0/16");
    expect(log.find((l) => l.startsWith("start"))).not.toContain('"env"');
  });

  it("returns a challenge as a failure, and destroys the container", async () => {
    const { result, log } = await scanOf(() => new Response(line({ error: "challenge", message: "m" })), (m, s) => m.lab(s, "mobile"));
    expect(result).toEqual({ error: "challenge", message: "m" });
    expect(log.at(-1)).toBe("destroy");
  });

  it("throws when the stream ends early, so the step is retried", async () => {
    const { result } = await scanOf(() => new Response(line({ file: "a.seo.json", text: "{}" })), (m, s) => m.lab(s, "mobile"));
    expect(result).toBe("The container stopped during /lab");
  });

  it("never starts a container when stopped first", async () => {
    const { result, log } = await scanOf(() => new Response(), async (m, s) => {
      const job = m.lab(s, "mobile").catch((e: Error) => e.message);
      await vi.waitFor(() => expect(m["job"]).toBeDefined(), { interval: 0 });
      await m.stop();
      return job;
    });
    expect(result).toBe("Stopped before the container started");
    expect(log.some((l) => l.startsWith("start"))).toBe(false);
  });
});
```

### `test/workflow.test.ts`

```diff
@@ -2,7 +2,10 @@
 import { env } from "cloudflare:workers";
 import { getAgentByName } from "agents";
-import { describe, expect, it, vi } from "vitest";
-import { connect, get, mockMeasure, ownerOfNewSite, startRun } from "./helpers";
+import { afterEach, describe, expect, it, vi } from "vitest";
+import { Measurer } from "../src/measurer";
+import { connect, failMeasure, get, mockMeasure, ownerOfNewSite, startRun } from "./helpers";

+afterEach(() => vi.restoreAllMocks());
+
 const getSite = async (siteId: string, cookie: string) => {
   const res = await get(`/api/sites/${siteId}`, cookie);
@@ -25,4 +28,5 @@

   it("ends the run failed with the reason, then allows a new run", async () => {
+    failMeasure({ error: "challenge", message: "https://example.com/: challenge page (HTTP 403)" });
     await using introspector = await introspectWorkflow(env.ANALYSIS_WORKFLOW);
     const { siteId, cookie } = await ownerOfNewSite();
@@ -36,5 +40,5 @@
       id: first.runId,
       status: "failed",
-      error: "Measurement is not available yet",
+      error: "This site blocked the scan.",
     });

@@ -50,6 +54,6 @@
     await introspector.modifyAll(async (m) => {
       // A plain Error is retried, so skip the backoff between attempts.
-      await m.disableRetryDelays([{ name: "measure" }]);
-      await m.mockStepError({ name: "measure" }, new Error("connect ECONNREFUSED db-7.internal:5432"));
+      await m.disableRetryDelays([{ name: "resolve" }]);
+      await m.mockStepError({ name: "resolve" }, new Error("connect ECONNREFUSED db-7.internal:5432"));
     });
     const { siteId, cookie } = await ownerOfNewSite();
@@ -67,4 +71,5 @@
   const errorsFrom = async (opts: { failStepBreaks: boolean }) => {
     const logged = vi.spyOn(console, "error").mockImplementation(() => {});
+    failMeasure({ error: "failed", message: "m" });
     try {
       await using introspector = await introspectWorkflow(env.ANALYSIS_WORKFLOW);
@@ -90,5 +95,5 @@

   it("doesn't log a failure thrown on purpose as an error", async () => {
-    expect(await errorsFrom({ failStepBreaks: false })).not.toContain("Measurement is not available yet");
+    expect(await errorsFrom({ failStepBreaks: false })).not.toContain("This site couldn't be scanned.");
   });
 });
@@ -96,4 +101,5 @@
 describe("live progress", () => {
   it("shows a member's open socket each status of a run, and keeps the run in the site's storage", async () => {
+    failMeasure({ error: "failed", message: "m" });
     const { siteId, cookie } = await ownerOfNewSite();
     const ws = (await connect(siteId, cookie)).webSocket!;
@@ -122,2 +128,40 @@
   });
 });
+
+describe("a whole scan", () => {
+  const ranges = { "/ — x": { perf: { median: 41 }, a11y: { median: 90 }, bp: { median: 80 }, seo: { median: 100 } } };
+
+  it("shows the score before the crawl ends, and saves it when the run completes", async () => {
+    vi.spyOn(Measurer.prototype, "resolve").mockResolvedValue({ url: "https://www.example.com/" });
+    const lab = vi.spyOn(Measurer.prototype, "lab").mockResolvedValue({ ranges });
+    let endCrawl = () => {};
+    vi.spyOn(Measurer.prototype, "site").mockReturnValue(new Promise((r) => (endCrawl = () => r(null))));
+    vi.spyOn(Measurer.prototype, "findings").mockResolvedValue(null);
+    const { siteId, cookie } = await ownerOfNewSite();
+    await startRun(siteId, cookie);
+
+    const score = { performance: 41, accessibility: 90, bestPractices: 80, seo: 100 };
+    const saved = () => env.DB.prepare("SELECT latest_score_json AS s FROM sites WHERE id = ?").bind(siteId).first<string>("s");
+    await vi.waitFor(async () => expect((await getSite(siteId, cookie)).run).toMatchObject({ status: "running", score }));
+    expect(await saved()).toBeNull();
+    expect(lab.mock.calls.map(([scan, device]) => [scan.url, device]).sort()).toEqual([
+      ["https://www.example.com/", "desktop"],
+      ["https://www.example.com/", "mobile"],
+    ]);
+
+    endCrawl();
+    await vi.waitFor(async () => expect((await getSite(siteId, cookie)).run!.status).toBe("complete"));
+    expect(JSON.parse((await saved())!)).toEqual(score);
+  });
+
+  it("stops the other containers when one job fails", async () => {
+    vi.spyOn(Measurer.prototype, "resolve").mockResolvedValue({ url: "https://example.com/" });
+    vi.spyOn(Measurer.prototype, "lab").mockResolvedValue({ error: "challenge", message: "m" });
+    vi.spyOn(Measurer.prototype, "site").mockReturnValue(new Promise(() => {}));
+    const stop = vi.spyOn(Measurer.prototype, "stop");
+    const { siteId, cookie } = await ownerOfNewSite();
+    await startRun(siteId, cookie);
+    await vi.waitFor(() => expect(stop).toHaveBeenCalledTimes(5));
+    expect((await getSite(siteId, cookie)).run).toMatchObject({ status: "failed", error: "This site blocked the scan." });
+  });
+});
```

## Verification

### Success State checks (from `docs/01-goal.md`)

- [ ] A new user enters a URL and sees a scorecard with findings, with no repo connected. *(This feature covers entering the URL, the score, and findings counted per system. The category scores and the findings themselves come with* Scorecard and Findings screens*.)*

From Business Rules: **every limit is enforced server-side**.

### Tests

Container (Python):

- [x] **Address** *(new)*: loopback, private, link-local, and IPv6 private addresses are refused. So is a public URL that redirects to one. A 404 still counts as an answer. A 401, or a redirect to `/password`, counts as locked.
- [x] **Resolve** *(new)*: `/resolve` answers with the final URL, and with 422 `address` for a private one.
- [x] **Connection** *(new)*: every reply carries `Connection: close`. Write this first and see it fail.
- [x] **Early findings** *(new)*: they're sent once, after the first page's first run. They never include a timing-based check, and every one is in the full catalog for the same run.
- [x] **Private responses** *(new)*: `read_lab` refuses a page whose `_page.private` is set.
- [x] **Crawl** *(new)*: 1,000 pages become at most 200, the same ones each time. A missing or empty sitemap falls back to the measured page. A 500 still fails.

Worker:

- [x] **Measurer**: files split across chunks are joined. Files reach R2 and the ranges come back. The container is destroyed after success, a failure, or a lost stream, gets no environment variables, and never starts if it was stopped first.
- [x] **Workflow**: the score shows before the crawl ends and is saved when the run completes. Jobs use the address after redirects. One failed job stops the others. Members see the fixed message and never the container's own text.
- [x] **Score** *(new)*: medians are averaged across devices and rounded down. A missing category throws.
- [x] **Agent** *(new)*: early findings merge by key. Updates for an older run are ignored. A failed run keeps the last score.
- [x] **Queue** *(new)*: three waiting sites read 1, 2, and 3 in line. When the first starts, the others move up. A scan that has waited under 5 seconds says "Scanning". Removed sites don't count.
- [x] **Site screen** *(new)*: each state in The screen shows as listed. Another user goes to `/`.
- [x] **Scan again** *(new)*: a member starts a run. A non-member, or a signed-out visitor, starts nothing. The 21st scan in a day shows the limit message and starts nothing.
- [x] **Removal** *(new)*: the site's R2 files are gone, another site's files stay, and all five containers are told to stop.
- [x] **Banned words**: `src/measurer.ts` joins the list in `test/banned-words.test.ts`.

### Commands

- [x] `npm run typecheck && npm test`, with Docker not running
- [x] `python3 -m unittest discover -s measure/tests`
- [x] `bash measure/tests/smoke.sh` (needs Docker, about 8 minutes on a Mac)
- [x] `npm run db:migrate:local`, then `npm run dev` (now needs Docker), then a real scan in Chrome *(2026-12-10: run with `--persist-to` on throwaway state, so the migration isn't applied to the usual local database yet)*

## Risks

| Risk | Answer |
| --- | --- |
| The new container API is in beta | Only `src/measurer.ts` and `wrangler.jsonc` touch it |
| Timings, scores, and cost on Cloudflare are unmeasured | Step 2 of Your steps is the first real measurement. *Pass-bar calibration* sets the thresholds |
| A deploy in the middle of a scan kills its containers | The job is retried once, from the beginning. Deploy when few scans are running |
| Cloudflare doesn't promise to start waiting scans in order | The position can be off by a few. It still reaches the front |
| A page can send a blind request to a private address on a port other than 80 | See Private addresses. **Never give the container a secret** |
| A site behind a password can't be scanned | It fails with a clear reason instead of a wrong score. The check covers Shopify's password page and the browser's built-in login prompt, but not every custom login page. Entering a password or a test account, and handling MFA, comes with *Logged-in flows* (`docs/04-scope.md`), because it means storing customers' secrets |
| More measured pages could push `/findings` past its 64 MiB limit | One page is far below it. *Golden paths* has to check this |
| Stopping a scan logs "The container stopped during /lab" | Harmless. It's the stopped job ending |
| The container image now builds on every `npm run dev` and deploy | Docker has to be running. The first build takes minutes, and later ones reuse it |

## Your steps before this works in production

These replace steps 7 and 8 of plan 14, which were waiting for this feature. I won't deploy without asking. Run every command in Terminal, after `cd ~/Documents/hobbes`.

**1. Deploy** (about 10 minutes the first time)
1. Open Docker Desktop and wait until it says it's running.
2. Run `npx wrangler d1 migrations apply hobbes --remote` and answer `y`.
3. Run `npx wrangler deploy`. It builds the container image and uploads it.
- **Done when** `https://hobbes.app` shows the tiger. A new domain can take a few minutes.

**2. Try it** (about 10 minutes)
1. Click **Scan your site**, enter your email, and type the code you receive. Check spam if it isn't there in a minute.
2. Add a site you own. Its screen should open, fill in by itself, and end with a score.
3. Click **Scan again** when it's done. The two scores should be close.
4. Sign out, then sign in with **Continue with GitHub**. If your GitHub primary email is the one you used in step 1, you should see the same site.
- **If something fails**, run `npx wrangler tail`, try again, and send me what it prints.

**3. Check the cost** (the next day)
- In the Cloudflare dashboard, open the container usage for `hobbes` and divide it by the number of scans. If it's far above $0.03 a scan, tell me before you share the link.

## Checklist

### Phase 1: Container
- [x] Refuse private addresses
- [x] Server: resolve, early findings, connection fix
- [x] Check every response's address
- [x] Early findings
- [x] Crawl limits
- [x] Smoke test

### Phase 2: Run the scan
- [x] Tests without Docker
- [x] Live run state and queue time
- [x] Measurer and its settings
- [x] Measurer tests
- [x] Latest score
- [x] Workflow steps
- [x] Remove a site's files and containers

### Phase 3: Screens
- [x] Live updates and styles
- [x] Site screen

### Phase 4: Check and hand off
- [x] Browser check
- [x] Hand-off

## Task cards

Do them in order. Each uses the code in this plan. Write a task's tests first and see them fail.

## Task docs/16-first-scan-with-live-progress-plan.md · Phase 1, refuse private addresses
- Goal: the container follows a site's redirects, and refuses any address that isn't public and any site behind a password.
- Files: `measure/hobbes/tools/address.py` (new), `measure/hobbes/tools/job.py`, `measure/tests/test_address.py` (new)
- Steps:
  1. Write the Address tests from Verification. Mock `socket.getaddrinfo` for public names, and use a local `http.server` for redirects.
  2. Write `address.py` as in this plan.
  3. In `job.py`, add only the `address` import, the `resolve` function, its branch in `main`, and the handlers for `address.NotPublic` and `address.Locked`.
- Check: `python3 -m unittest discover -s measure/tests`
- Done when: all tests pass, old and new.
- Out of scope: early findings, `server.py`. Don't push.

## Task docs/16-first-scan-with-live-progress-plan.md · Phase 1, server: resolve, early findings, connection fix
- Goal: `server.py` answers `/resolve`, passes `early` events through, and says when it closes a connection (confirmed cause of a failed second scan: it closed without `Connection: close`, so the Worker reused a dead connection).
- Files: `measure/server.py`, `measure/tests/test_server.py`
- Steps:
  1. Write the Connection test and see it fail.
  2. Write the Resolve test, and one that an `early` event reaches the caller. Extend `FAKE_JOB` for both.
  3. Change `server.py` as in this plan. Keep the name `FINDINGS_TIMEOUT`, because a test patches it.
- Check: `python3 -m unittest discover -s measure/tests`
- Done when: all tests pass.
- Out of scope: `job.py`. Don't push.

## Task docs/16-first-scan-with-live-progress-plan.md · Phase 1, check every response's address
- Goal: a run fails if the page loaded anything from a private address.
- Files: `measure/lab.mjs`, `measure/hobbes/tools/psi.py`, `measure/tests/test_psi.py`
- Steps:
  1. Write the Private responses test.
  2. Change `psi.py` and `lab.mjs` as in this plan.
- Check: `python3 -m unittest discover -s measure/tests && node --check measure/lab.mjs`
- Done when: both pass. `smoke.sh` fails until the Smoke test task, because its fixture site has a private address.
- Out of scope: `smoke.sh`. Don't push.

## Task docs/16-first-scan-with-live-progress-plan.md · Phase 1, early findings
- Goal: the lab job sends the timing-free findings once its first run lands.
- Files: `measure/hobbes/tools/job.py`, `measure/tests/test_job.py`
- Steps:
  1. Write the Early findings tests, with a small Lighthouse result that fails one steady check, one timing check, and one accessibility check.
  2. Add `STEADY`, `early`, and the new `lab` to `job.py` as in this plan.
- Check: `python3 -m unittest discover -s measure/tests`
- Done when: all tests pass.
- Out of scope: `evaluation.py`. Don't push.

## Task docs/16-first-scan-with-live-progress-plan.md · Phase 1, crawl limits
- Goal: the crawl takes at most 200 pages and works without a sitemap.
- Files: `measure/hobbes/tools/crawl.py`, `measure/tests/test_crawl.py`
- Steps:
  1. Write the Crawl tests.
  2. Change `crawl.py` as in this plan.
- Check: `python3 -m unittest discover -s measure/tests`
- Done when: all tests pass.
- Out of scope: SiteOne's own settings. Don't push.

## Task docs/16-first-scan-with-live-progress-plan.md · Phase 1, smoke test
- Goal: the built image passes the smoke test with the new behavior.
- Files: `measure/tests/smoke.sh`
- Steps:
  1. Add `-e HOBBES_ALLOW_PRIVATE=1` to `docker run`, because the fixture site runs on the host.
  2. In `check`, for `mobile` and `desktop`, assert that the stream has exactly one `early` event, right after the first file.
  3. Add a step that posts `{"pages":[{"url":"http://$HOST/"}]}` to `/resolve` and expects `{"url": "http://$HOST/"}`.
  4. Add a step that runs `docker exec "$NAME" env -u HOBBES_ALLOW_PRIVATE node lab.mjs axe "http://$HOST/" mobile` and expects `_page.private` to be that URL.
- Check: `bash measure/tests/smoke.sh`
- Done when: every step passes, including the Hazel comparison.
- Out of scope: the Dockerfile. Don't push.

## Task docs/16-first-scan-with-live-progress-plan.md · Phase 2, tests without Docker
- Goal: tests read a generated config that turns containers off.
- Files: `vitest.config.ts`, `.gitignore`
- Steps:
  1. Change `vitest.config.ts` as in this plan.
  2. Add `wrangler.test.json` to `.gitignore`.
- Check: `npm run typecheck && npm test && git status --short`
- Done when: the tests pass and `wrangler.test.json` isn't listed.
- Out of scope: `wrangler.jsonc`. Don't push.

## Task docs/16-first-scan-with-live-progress-plan.md · Phase 2, live run state and queue time
- Goal: the agent keeps a run's progress, early findings, and score, and records when a scan is waiting.
- Files: `migrations/0005_scan_queue.sql` (new), `src/site-agent.ts`, `test/agent.test.ts`
- Steps:
  1. Write the Agent tests. Give the two existing `setState` calls in `test/agent.test.ts` the new fields: `landed: { mobile: 0, desktop: 0, site: 0 }, score: null, early: []`.
  2. Write the migration.
  3. Change `src/site-agent.ts` as in this plan, except `remove()`, the `measurer` import, and `runPrefix` (keep the current `raw_prefix` text). Do pass `siteId` to `runWorkflow`: the Workflow ignores it until its own task.
- Check: `npm run typecheck && npx vitest run test/agent.test.ts`
- Done when: both pass.
- Out of scope: the Workflow, removal. Don't push.

## Task docs/16-first-scan-with-live-progress-plan.md · Phase 2, measurer and its settings
- Goal: the Worker can run one job in its own container.
- Files: `src/measurer.ts` (new), `src/index.ts`, `wrangler.jsonc`
- Steps:
  1. Write `src/measurer.ts` as in this plan.
  2. Export `DenyPrivate` and `Measurer` from `src/index.ts`. Leave the routes for Phase 3.
  3. Change `wrangler.jsonc` as in this plan.
- Check: `npm run typecheck && npm test`
- Done when: both pass with Docker not running.
- Out of scope: calling it from the Workflow. Don't push.

## Task docs/16-first-scan-with-live-progress-plan.md · Phase 2, measurer tests
- Goal: the Measurer's handling of files, failures, and stops is tested with a fake container.
- Files: `test/measurer.test.ts` (new), `test/banned-words.test.ts`
- Steps:
  1. Write `test/measurer.test.ts` as in this plan.
  2. Add `src/measurer.ts` to the list in `test/banned-words.test.ts`.
- Check: `npx vitest run test/measurer.test.ts test/banned-words.test.ts`
- Done when: both pass.
- Out of scope: real containers. Don't push.

## Task docs/16-first-scan-with-live-progress-plan.md · Phase 2, latest score
- Goal: the two devices' medians become one `LatestScore`.
- Files: `src/sites.ts`, `test/sites.test.ts`
- Steps:
  1. Write the Score tests.
  2. Add `METRICS` and `latestScore` to `src/sites.ts` as in this plan, with the `Ranges` import.
  3. In the existing scan test, clear `latest_score_json` along with `latest_run_at`, because a finished run will now set it.
- Check: `npm run typecheck && npx vitest run test/sites.test.ts`
- Done when: both pass.
- Out of scope: the screens. Don't push.

## Task docs/16-first-scan-with-live-progress-plan.md · Phase 2, workflow steps
- Goal: a run measures the site, shows its score, and stores its findings.
- Files: `src/analysis-workflow.ts`, `test/helpers.ts`, `test/workflow.test.ts`
- Steps:
  1. Change the two test files as in this plan.
  2. Write `src/analysis-workflow.ts` as in this plan.
- Check: `npm run typecheck && npx vitest run test/workflow.test.ts`
- Done when: both pass.
- Out of scope: `src/site-agent.ts`. Don't push.

## Task docs/16-first-scan-with-live-progress-plan.md · Phase 2, remove a site's files and containers
- Goal: removing a site stops its containers and deletes its files.
- Files: `src/site-agent.ts`, `test/agent.test.ts`
- Steps:
  1. Write the Removal tests.
  2. Change `remove()` as in this plan, and use `runPrefix` for `raw_prefix`.
- Check: `npm run typecheck && npm test`
- Done when: both pass, including the workflow tests.
- Out of scope: the screens. Don't push.

## Task docs/16-first-scan-with-live-progress-plan.md · Phase 3, live updates and styles
- Goal: a page can keep its `data-live` parts current.
- Files: `public/live.js` (new), `src/html.ts`, `public/style.css`
- Steps:
  1. Write `public/live.js` as in this plan.
  2. Change the Content Security Policy in `src/html.ts`.
  3. Add the styles.
- Check: `node --check public/live.js && npm run typecheck && npm test`
- Done when: all three pass. The browser check covers the script itself, because the repo has no browser tests.
- Out of scope: the screens. Don't push.

## Task docs/16-first-scan-with-live-progress-plan.md · Phase 3, site screen
- Goal: each site has a screen that shows its scan live, then its score and findings per system.
- Files: `src/sites.ts`, `src/index.ts`, `test/sites.test.ts`
- Steps:
  1. Write the Queue, Site screen, and Scan again tests. Adding a site now goes to `/sites/<id>`, and the score's `<td>` has attributes, so change those two existing checks to match.
  2. Change `src/sites.ts` and `src/index.ts` as in this plan.
- Check: `npm run typecheck && npm test`
- Done when: both pass.
- Out of scope: category scores and finding details (*Scorecard and Findings screens*). Don't push.

## Task docs/16-first-scan-with-live-progress-plan.md · Phase 4, browser check
- Goal: a real scan works from sign-up to score on this machine.
- Files: this plan (ticks only)
- Steps:
  1. With Docker running, run `npm run db:migrate:local`, then `npm run dev`.
  2. In Chrome at 375 px wide, sign up at `http://localhost:8790` with the code from the terminal, and add `example.com`.
  3. Watch the screen without touching it. Progress, early findings, and the score should each appear by themselves. The console should show no errors.
  4. Click **Scan again**. The second scan should finish too.
  5. Add a second site and remove it mid-scan. `docker ps` should show no `workerd-` container left for it.
  6. On the Sites screen, with a site listed, add `localhost:3000`. The error should stay, and the page should load once.
  7. Repeat step 2 at 1280 px wide.
- Check: the screen at `http://localhost:8790/sites/<id>`
- Done when: every step behaves as described.
- Out of scope: deploying. Don't push.

## Task docs/16-first-scan-with-live-progress-plan.md · Phase 4, hand-off
- Goal: the docs match what was built.
- Files: `docs/04-scope.md`, `AGENTS.md`, this plan
- Steps:
  1. In `docs/04-scope.md`, tick this feature. Note that the container uses `ctx.container` with the `durable_object` policy instead of the `Container` class, `sleepAfter`, and `instance_type`, and that the app can go public once Your steps in this plan are done.
  2. Under *Scorecard and Findings screens*, note that `/sites/<id>` exists with links from the Sites screen, and that this feature replaces its counts per system with readable findings.
  3. Under *Golden paths*, note that it has to check the `/findings` size limit. Under *Logged-in flows*, note that it also lets an owner enter a store password or a test account, stored encrypted, and handles MFA. Today's containers hold no secrets, so it has to revisit Private addresses in this plan first.
  4. In `AGENTS.md`, add `src/measurer.ts` and `public/live.js` to Layout. Say that `npm run dev` needs Docker and `npm test` doesn't, and that the container must never get a secret. Remove `crawl.py` and `job.py` from No test setup, because both have unit tests.
  5. Tick everything done in this plan.
- Check: `npm run typecheck && npm test`
- Done when: both pass, and the notes are in.
- Out of scope: the steps under "Your steps before this works in production". Don't push.
