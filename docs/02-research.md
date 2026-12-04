# Hobbes Research

Research on what it takes to build `01-goal.md`: the architecture, the data model, the services, the hardest parts, and the risks. Written 2026-12-03; notes addressed the same day.

Labels:
- **(verified)**: confirmed by the linked source on 2026-12-03. Prices and limits change, so re-check them before `/scope` commits to a number.
- **(inferred)**: my reasoning from verified facts, the reference code, or experience. Not confirmed by a source.
- **(code)**: read in `reference-projects/`.
- **(decided)**: you decided it in your notes on this doc or the goal.

## The bar

Linear's website and Apple Notes: a simple purpose, simple design, simple architecture, and simple implementation. Every decision must improve UX, DX, and AX at once, without breaking anything (decided). Each recommendation below was checked against that bar:

| Decision | UX (the site owner) | DX (the customer's developers, and you building Hobbes) | AX (the agents) |
| --- | --- | --- | --- |
| One provider: Cloudflare | Fast everywhere | One account, one deploy tool, one bill | One place for logs and model calls |
| One agent per site (§1.1) | Live progress with no refresh | One object owns a site's data, schedule, and progress | A job reads one site's state, nothing else |
| Deploy = merge, revert = revert PR | One button each | No deploy credentials; the history stays in git | No platform APIs to learn |
| The private claude-setup stages | One click to a PR | PRs are small and pass the repo's checks | Each run has one job and reads its inputs from docs |
| A tiny `<Hobbes />` script | Optional, no consent banner changes | One-line PR to install | Runtime errors become concrete bug jobs |

The one place the bar strains: on Shopify, the owner must create a crawler signature in the admin and replace it every 3 months (§3.7). Hobbes keeps it to one guided step and emails before it expires.

---

## 1. Recommendation

**Build Hobbes on Cloudflare, with the measurement tools ported into a container, the agent run as the Claude Agent SDK in a sandbox under Hobbes's own API key, and every deploy and revert done as a GitHub merge.** You approved this shape (decided).

### 1.1 The shape

```
hobbes.com (Worker + static UI)
  ├─ API + GitHub webhooks + Stripe webhooks ── Worker
  ├─ Accounts, memberships, billing, site list ─ D1 (one small database)
  ├─ One agent per site ──────────────────────── Durable Object (Agents SDK): the site's own SQLite
  │                                               (runs, findings, jobs), its schedule, live progress
  ├─ Raw captures, stage docs, screenshots ───── R2
  ├─ Jobs ───────────────────────────────────── Workflows, started by the site's agent
  │     ├─ Analysis ──► Container: pinned Chrome + Lighthouse + axe + crawler + the Hazel Python tools
  │     └─ Fix ───────► Sandbox: Claude Agent SDK + the private claude-setup commands + platform checker
  │                      model calls ──► AI Gateway ──► Claude (any provider later)
  └─ <Hobbes /> beacons ───────────────────── Worker → Workers Analytics Engine
```

The pieces, and why each one:

1. **Workers + D1 + R2 + Workflows, plus one agent per site.** One provider, which you prefer (decided), and every piece is billed by use, so cost tracks customers. The per-site agent is a Durable Object from Cloudflare's Agents SDK: each one has its own SQLite database, can schedule its own work by delay, date, or cron, pushes state changes to connected browsers over WebSocket, and can start Workflows (verified: [Agent class](https://developers.cloudflare.com/agents/agent-class/), [Agents SDK v0.3.7](https://developers.cloudflare.com/changelog/2026-02-03-agents-workflows-integration)). So one object holds a site's data, runs its analysis schedule, and streams live progress. That replaces three separate pieces from the first draft: a shared app database for every run, a separate progress object, and a cron. Workflows gives each analysis and fix a durable, step-by-step run that survives restarts and can sleep until a deploy lands, which replaces the 60-second wait in `hobbes-review.yml` (code). Workflows allows up to 25,000 steps per instance (verified: [limits](https://developers.cloudflare.com/workflows/reference/limits), [changelog](https://developers.cloudflare.com/changelog/post/2026-03-03-step-limits-to-25k/)). Why split by site from day one: §2.1.
2. **Measurement: port Hazel's Python tools into one container image, unchanged at first, then swap PSI for local Lighthouse.** In plain terms: Hobbes runs the same tests Google's PageSpeed Insights runs, but on its own machines with every tool version frozen, so a score only changes when the site changes. Keep the scorecard, the finding IDs, and `evaluation.py`'s contract ("same `raw/`, same findings") exactly as they are (code). Add a full axe-core run per golden page (decided; §3.2).
3. **Fixes: the Claude Agent SDK inside a Cloudflare Sandbox, authenticated with Hobbes's Anthropic API key, with Claude Sonnet 5.5 as the starting model.** The Agent SDK is the Claude Code harness packaged as a library (verified: [hosting docs](https://code.claude.com/docs/en/agent-sdk/hosting)), so the claude-setup commands run as written. Cloudflare publishes a tutorial that does exactly this: clone a GitHub repo into a sandbox, run Claude Code on it, and read back the diff (verified: [coding agent runner](https://developers.cloudflare.com/sandbox/get-started/build-a-coding-agent-runner/), [Claude Code on Sandbox](https://developers.cloudflare.com/sandbox/tutorials/claude-code/)). A subscription token is not an option: Anthropic doesn't allow Claude.ai plan credentials to power another product, and tells Agent SDK builders to use API keys (verified: [Claude Code legal and compliance](https://code.claude.com/docs/en/legal-and-compliance); [The Register, 2026-02-20](https://www.theregister.com/2026/02/20/anthropic_clarifies_ban_third_party_claude_access)). Start with the value buy, Sonnet 5.5, and upgrade a stage to Opus 5.5 only where its checks fail too often (decided: "go for the value buy"). Every model call goes through Cloudflare AI Gateway, so trying other providers later is a configuration change. Why Claude, and why not Cloudflare's own models: §3.4.
4. **Deploy = merge, revert = a revert PR, both done by the Hobbes GitHub App.** Every target host deploys production when the production branch changes: the Shopify GitHub integration keeps a theme in sync with commits to its connected branch (verified: [Shopify GitHub integration](https://shopify.dev/docs/storefronts/themes/tools/github)), and Vercel, Netlify, and Cloudflare deploy from git pushes (verified: §3.7). So the dashboard's Deploy button merges the PR, and Revert opens and merges a revert PR. Hobbes needs no per-platform deploy credentials. The alternative on Shopify, publishing through the Admin API, needs `write_themes` **plus an exemption Shopify grants case by case** (verified: [`themePublish`](https://shopify.dev/docs/api/admin-graphql/latest/mutations/themePublish)), so avoid it.
5. **Sign in with GitHub through the same GitHub App, plus email one-time codes.** The fix flow needs the App anyway, and its user sign-in gives the repo list for free (inferred). Email codes cover owners and members without GitHub (Q2, resolved).

### 1.2 What it costs to run (inferred estimates, from verified unit prices)

| Unit | Estimate | How I got it |
| --- | --- | --- |
| One analysis (3 golden pages × 2 devices × 5 Lighthouse runs, plus axe and a small crawl) | **$0.03–$0.08** compute | ~30 Lighthouse runs at ~25 s each on a `standard-2` container (1 vCPU, 6 GiB) ≈ $0.000036/s ([Containers pricing](https://developers.cloudflare.com/containers/platform/pricing/)), plus the crawl. Five runs instead of Hazel's three, for stability (§3.2) |
| Weekly analysis, 100 sites | ~$15–$35/month | 430 analyses/month |
| Daily analysis, 1,000 sites | ~$900–$2,400/month | 30,000 analyses/month. Cadence is the main lever on compute cost |
| One patch fix (plan → build → diff review) on Sonnet 5.5 | **~$1.50–$10** in tokens | Sonnet 5.5 is $2 / $10 per million input / output tokens, with cache reads at $0.10 ([Claude pricing](https://platform.claude.com/docs/en/about-claude/pricing)). Hazel's cycles allowed up to 150 turns (code); 150 turns averaging 80k tokens of context is ~12M input tokens, mostly cache reads. On Opus 5.5, double it. **The Hazel cycles recorded no token usage**, and you've said not to spend on a measurement yet (Q10), so this stays an estimate until the first real fixes run |
| One sandbox for a fix | ~$0.05–$0.20 | 10–30 minutes on a small container (Containers pricing above) |
| One million `<Hobbes />` beacons | ~$0.55 | $0.25 per million Analytics Engine writes ([rates](https://www.cloudflare.com/en-ca/rates/)) plus $0.30 per million Worker requests beyond the 10 million included in the $5/month Workers Paid plan ([Workers pricing](https://developers.cloudflare.com/workers/platform/pricing/)) |

Conclusion (inferred): analysis is cheap enough to run on a schedule for every paying site; fixes are what cost money and should be metered or capped per plan. That matches the goal's pricing hypothesis.

### 1.3 Answers to the goal's open questions, in short

| Goal question | Recommendation |
| --- | --- |
| Replace PSI and SiteOne | Lighthouse 13.x + pinned Chrome in Hobbes's container now. Pin SiteOne v2.x (MIT, now a single Rust binary) in the same image now, and replace it with a Hobbes-owned crawler later. Keep PSI as a calibration check, not a dependency |
| Analysis cadence | Weekly by default, after every deploy, and daily on higher tiers. Polite by default: 1 request/second, robots.txt respected, a signed identity (§3.7) |
| `<Hobbes />` | Worth building, but **not as the proof of site control** and **not as the reason to drop CrUX** in the first release. Ship it as a tiny script that collects almost nothing (§3.3) |
| Legal checks | Report deterministic risk signals only, and never claim "compliant" (the FTC fined accessiBe $1M for exactly that). §3.5 |
| Dependency and security | OSV-Scanner (Apache-2.0) for lockfiles. Shopify Theme Check for themes. Only passive checks against the live site until control is proven. §3.6 |
| Target platforms | Shopify themes in GitHub first, as decided. Then Next.js and Astro sites on **all three** git-deploy hosts at once: Vercel, Netlify, and Cloudflare (decided). §3.7 |
| Environments | Production first. Previews next: easy on the three hosts, hard on Shopify. §3.7 |
| Where the fix pipeline runs | Hobbes's Cloudflare Sandbox, not the customer's Actions. §3.4 |
| Agent provider | Cloudflare runs everything; the model is chosen per stage behind AI Gateway. Start on Claude Sonnet 5.5, upgrade a stage to Opus 5.5 where needed, and test open models on Workers AI once Hobbes has its own eval. §3.4 |
| Pricing | A per-site subscription in the $49–$150/month band with a monthly fix allowance, fixes beyond it metered under a hard spend cap the user sets, following `02-competitors-research.md` (decided: work off market research). §3.8 |
| Context fields | Keep the three files' roles but cut them to what changes a plan. §3.9 |
| UX Swarm behind a login | Public flows only in the beta; logged-in flows later. **Carry to `/scope`** (decided). §3.10 |

---

## 2. Data model

A first sketch, not a commitment: form follows function, so a table exists only once a feature in `/scope` needs it, and any of these can change or disappear (decided). The goal's business rules drive the shape: a site is the tenant, billing attaches to the site, a golden path is one entity, every limit is enforced on the server, and columns are named for what they hold.

**Global, in D1** (small: one row per user, site, and membership):

```
users            id, email, github_user_id?, created_at
sites            id, url, name, platform, repo_installation_id?, repo_full_name?,
                 production_branch, plan, stripe_customer_id, stripe_subscription_id,
                 control_proven_at?, control_method?,
                 latest_score_json, latest_run_at          -- feeds the agency "Sites" screen
memberships      site_id, user_id, role (owner | member | operator), invited_by, created_at
                 -- the team cap is a COUNT check inside the insert transaction
invites          id, site_id, email, role, token_hash, expires_at, accepted_at?
stripe_events    event_id PRIMARY KEY, processed_at          -- a webhook retry can't apply twice
```

**Per site, in that site's agent** (its own SQLite database):

```
site_context     version, fields_json, drafted_by (hobbes | user), commit_sha, created_at
                 -- append-only, so a plan can cite the context version it read
golden_paths     id, name, goal, position
golden_path_steps id, golden_path_id, position, url, intent
environments     id, kind (production | preview), url, pr_number?, created_at

analysis_runs    id, environment_id, trigger (schedule | deploy | manual | signup),
                 status, tool_versions_json, raw_prefix (R2), started_at, finished_at
scores           analysis_run_id, page_url, device, metric, median, low, high, runs
findings         id, analysis_run_id, finding_key (e.g. A11Y-1), system, severity,
                 evidence_r2_key, pages_json
                 -- finding_key is stable across runs, so the dashboard can show a trend per finding

jobs             id, kind (patch | bug | minor | major | refine | swarm),
                 requested_by, status, model_per_stage_json, idempotency_key UNIQUE,
                 cost_tokens_in, cost_tokens_out, cost_usd_micros, started_at, finished_at
job_stages       job_id, stage (research | plan | build | diff_review | ...), status,
                 doc_r2_key, summary (the customer-visible key points)
job_findings     job_id, finding_id   -- "the plan invents nothing": every job cites real findings
pull_requests    id, job_id, number, branch, head_sha, state, merged_sha?
deployments      id, pull_request_id?, environment_id, kind (deploy | revert),
                 requested_by, merge_sha, live_at?, revert_of?
reviews          id, deployment_id, before_run_id, after_run_id, comment_url
runtime_errors   fingerprint, message, first_seen, last_seen, count
swarm_runs       id, job_id, golden_path_id, personas_json, completion_rate, margin, result_r2_key
usage_events     id, kind, quantity, stripe_meter_event_id?, created_at
audit_log        id, actor_user_id, action, target, created_at
```

**Elsewhere:** real-user vitals in Analytics Engine (`site_id, path, metric, value, device, ts`); raw captures, finding evidence, stage docs, and screenshots in R2.

Notes:
- **Every metered action follows the reference's good pattern** (code): one conditional update that checks the balance, the job insert, and the enqueue in one transaction, plus an idempotency key. With a per-site agent, the balance and the job live in the same database, so this is one local transaction (inferred).
- **Scores store the median and range**, not one number, because §3.2 compares distributions.

### 2.1 Preparing for thousands of sites

You asked whether to split preemptively and what preparing for thousands of sites costs. **Yes, split by site from day one. It costs almost nothing in money; the cost is a little design work.**

Storage per analysis (inferred): 30 score rows plus ~26 finding rows (Hazel's latest run had 26 findings (code)). With finding evidence inline, that's ~55 KB per run; with evidence in R2, ~7 KB.

| Setup | 1,000 sites, daily analysis | Verdict |
| --- | --- | --- |
| One shared D1, evidence inline | ~1.65 GB/month, so the 10 GB cap per D1 database (verified: [D1 limits](https://developers.cloudflare.com/d1/platform/limits)) is hit in **~6 months**. And each D1 database runs one query at a time: ~1,000 queries/second at 1 ms each (verified, same page) | A migration under load, later |
| One shared D1, evidence in R2 | ~210 MB/month, cap in ~4 years | Works, but every site's queries still share one queue |
| **One agent per site** (Durable Object SQLite, 10 GB each, no account-wide cap (verified: [Durable Objects FAQ](https://developers.cloudflare.com/durable-objects/reference/faq))) | ~20 MB per site per year; ~20 GB total after a year ≈ **$3/month** at $0.20/GB-month beyond 5 GB included. Row writes (~1.8M/month) fall inside the 50M included (verified: [Durable Objects pricing](https://developers.cloudflare.com/durable-objects/platform/pricing)) | **Choose** |
| Supabase Postgres (the hybrid) | Pro is $25/month with 8 GB of disk, then $0.125/GB (one Supabase page says $0.195) (verified: [Supabase pricing](https://supabase.com/pricing)). One Postgres handles thousands of sites easily (inferred) | Cheap too, but adds a second provider for state |

So money doesn't decide it at this scale: every option is under ~$100/month for 1,000 sites (inferred). What decides it:
- **Isolation.** A site's agent can only read its own database, so one missing site-ID check can't leak another customer's findings. That replaces most of what row-level security did in the Supabase reference (code), and removes the risk in §4 item 6 for site data (inferred).
- **No migration later.** Moving from one shared database to per-site databases under load is the expensive kind of rewrite (inferred).
- **The design cost:** screens that span sites (an agency's Sites list) read the `latest_score_json` summary in D1, which each site's agent writes after a run. And schema changes run inside each agent when it next wakes, instead of once (inferred).

---

## 3. The options I weighed, and why

### 3.1 Where the app runs

| Option | For | Against | Verdict |
| --- | --- | --- | --- |
| **Cloudflare (Workers, D1, R2, Agents SDK, Workflows, Containers, Sandbox)** | One provider; billed by use; per-site agents give isolation and scale; Sandbox has ready coding-agent tutorials; Analytics Engine fits beacons | Sandbox SDK is still 0.x with a 1.0 coming that changes the API (verified: [git workflows guide](https://developers.cloudflare.com/sandbox/guides/git-workflows/index.md)); limits shift between doc versions | **Choose** |
| The UX Swarm stack (Next.js on Vercel, FastAPI and worker on Railway, Supabase) | Proven in `ux-swarm-private` (code); RLS; Realtime | Four providers; Railway workers are always-on cost; the goal asks for one provider where possible | Fallback only |
| Hybrid: Cloudflare app + Supabase Postgres | Keeps RLS and Postgres | Two providers for state; latency between them; about the same money as per-site agents (§2.1) | Only if per-site agents prove too limiting |

Container facts that matter (verified: [Containers pricing](https://developers.cloudflare.com/containers/platform/pricing/), [FAQ](https://developers.cloudflare.com/containers/faq/), [higher limits](https://developers.cloudflare.com/changelog/post/2025-09-24-higher-container-resource-limits)): instance types range from 1/16 vCPU to 4 vCPU and 12 GiB; CPU is billed only when active; cold starts are often 1–3 s; an account can run up to 100 vCPU and 400 GiB of memory at once. Sandbox pricing is the Containers pricing plus Workers and Durable Objects (verified: [Sandbox pricing](https://developers.cloudflare.com/sandbox/platform/pricing)).

### 3.2 Measurement

**Lighthouse locally, not PSI.**
- Lighthouse is Apache-2.0 (verified: [Wikipedia](https://en.wikipedia.org/wiki/Lighthouse_(software)), [ecosyste.ms](https://awesome.ecosyste.ms/projects/github.com%2Fgooglechrome%2Flighthouse)). axe-core is MPL-2.0 (verified: [licenses.dev](https://licenses.dev/npm/axe-core/4.7.0)). MPL's copyleft applies to modified MPL files, not to the whole product (inferred). So using both unmodified inside a hosted product creates no obligation to publish Hobbes's code, but a lawyer should confirm before launch.
- The latest Lighthouse is 13.x (13.6.0 reported 2026-10-27), and it needs Node 22.19+ (verified, one source each: [newreleases](https://newreleases.io/project/npm/lighthouse/release/13.6.0), [Lighthouse 13 blog](https://developer.chrome.com/blog/lighthouse-13-0)).
- **Full axe-core on every golden page** (decided). Lighthouse runs only a subset of axe rules (inferred); running full axe-core through Playwright adds findings at little cost.

**Scores will differ from PSI, and scores are noisy.** PSI uses a 1.2× CPU slowdown on its slow servers, while local Lighthouse defaults to 4×, and the same page can range 45–55 in one tool and 50–75 in another (verified: [DebugBear](https://www.debugbear.com/blog/why-is-my-lighthouse-score-different-from-pagespeed-insights)). **The pass bar in `BASELINE.md` (performance ≥ 90 and so on) was set against PSI** (code), so it can't be carried over blindly. The before/after is the product's proof, so Hobbes should attack noise in layers, cheapest first:

1. **Control the machine** (verified: [Lighthouse variability](https://github.com/GoogleChrome/lighthouse/blob/master/docs/variability.md)). One fixed instance type; never two Lighthouse runs at once on one machine, because they skew each other; and Lighthouse's own advice is to pick one environment as the standard and calibrate the others to it through throttling settings. Hobbes records each run's CPU benchmark (`benchmarkIndex`, in every Lighthouse report) and throws out runs from a machine that benchmarks outside the normal band (inferred).
2. **More runs, and keep the spread.** The median of 5 runs is about twice as stable as 1 run (verified, same source). Use 5, not Hazel's 3 (code), and store the median **and** the low-high range for every metric.
3. **Lean on what doesn't wobble** (inferred). Timings (LCP, TBT) are noisy; the causes are nearly deterministic: page weight, request count, render-blocking resources, unused JavaScript, image sizes, DOM size, third-party scripts. Findings and fixes should target these causes, and the before/after should lead with them ("removed 420 KB of unused JavaScript") with the timing change as support.
4. **Compare distributions, not two numbers** (inferred). Run before and after interleaved in the same container (A, B, A, B…), then report the difference with a confidence interval: "LCP improved 320 ms (±90 ms)". If the interval crosses zero, the honest report is "no measurable change", not a made-up win. Interleaving works when both versions are live at once: a preview against production. After a production deploy only the new version exists, so compare against the stored pre-deploy runs from the same machine type.
5. **Let real users settle it** (inferred). Where `<Hobbes />` or CrUX has enough traffic, the 75th-percentile field value over the following days is the final word, and the dashboard shows it when it arrives.
6. **Later, if needed: replay the network** (inferred). Record a page load once and replay it for every run, which removes the customer's server-speed noise. Powerful, but a real build; only if layers 1–4 aren't enough.

The pass bar becomes per-metric thresholds checked against the median (for example LCP ≤ 2.5 s), set by running PSI and Hobbes side by side on Hazel for a few weeks. The 0–100 score stays on the scorecard because people know it, but it doesn't decide pass or fail (inferred).

**Cloudflare Browser Rendering (now Browser Run) is not the right engine** for Lighthouse: it's billed at $0.09 per browser-hour after 10 free hours (verified: [pricing](https://developers.cloudflare.com/browser-rendering/pricing/)), but I found no docs for running Lighthouse on it, and you can't pin the Chrome version. A container with pinned Chrome is the Hobbes-owned option (inferred). Browser Run may still suit UX Swarm's browser agents later.

**Crawler.** SiteOne Crawler is MIT and has been a single Rust binary since v2.0.0; v2.5.1 was released 2026-06-27 (verified, secondary: [dev.co](https://dev.co/testing/open-source/siteone-crawler), [SiteOne docs](https://crawler.siteone.io/introduction/overview/)). Pin a version and its checksum in the image instead of downloading `latest` as the Hazel workflow does (code). A Hobbes-owned crawler is a later build: Hazel's `crawl.py` already does the sitemap expansion and sampling (code), so the owned crawler only needs the per-page checks that SiteOne now supplies.

**CrUX.** Keep reading it as an optional extra while it's free. CrUX covers only origins that are publicly discoverable and "sufficiently popular", and Google doesn't publish the threshold (verified: [CrUX methodology](https://developer.chrome.com/docs/crux/methodology)). So small stores often have no CrUX data, which is the real case for `<Hobbes />`.

### 3.3 The `<Hobbes />` script

What it can deliver, and at what cost:

| Benefit | Assessment |
| --- | --- |
| Real-user Core Web Vitals for low-traffic sites | **Real.** `web-vitals` 6.2.3 is ~2 KB brotli-compressed (verified: [npm](https://npmjs.com/package/web-vitals), [Snyk](https://security.snyk.io/package/npm/web-vitals)). But a site needs enough visits for the numbers to mean anything, so the smallest sites still get thin data (inferred) |
| Runtime JS errors that feed the bug path | **The strongest benefit.** No other source gives Hobbes these, and they turn into concrete, reproducible bug jobs (inferred) |
| Proof of site control | **Weak as the only proof.** On Shopify the owner needs theme access to add it, which is the same as repo access (inferred). Proofs are settled in Q4 |
| Real traffic to suggest golden paths | Real, later. Needs page-level aggregation and more data than vitals |

| Cost | Assessment |
| --- | --- |
| Hosting | Small: about $0.55 per million beacons (§1.2) |
| Performance cost on the customer's site | Small if the script is async, ~2–5 KB, and sends with `sendBeacon` on page hide (inferred). Hobbes must measure its own tag and show the number, or the "fix your performance" product slows the site |
| Trust and consent | **The real cost.** In the EU, reading or storing anything on the visitor's device generally needs consent, and the CNIL's consent exemption for audience measurement is narrow: it requires use only on the site operator's behalf and only anonymous statistics (verified: [CNIL sheet 16](https://www.cnil.fr/en/sheet-ndeg16-use-analytics-your-websites-and-applications)). Whether a script that sets no cookies and reads no storage needs consent at all is not verified |
| Development | ~1–2 weeks for a first version: the script, an ingestion Worker, error grouping, and dashboard views (inferred) |

**Recommendation: build it so light there's nothing for a lawyer to scrutinize** (decided). The script sends only:
- for vitals: the metric name and value, the page path with the query string and fragment removed, and "mobile" or "desktop" from the viewport width;
- for errors: the message, the file and line, and a hash of the stack.

It never sets cookies, never reads or writes browser storage, never fingerprints, and creates no visitor ID. The ingestion Worker drops the IP address and user agent before storing anything. Data is used only for that site's own report, never pooled across sites. That keeps it inside the shape the CNIL exemption describes and leaves no personal data to argue about (inferred). Lead with runtime errors in the marketing, not vitals. Install is a one-line PR from Hobbes (the theme's `layout/theme.liquid` or the app shell) (Q6, resolved).

### 3.4 The fix pipeline and the agent

**Your question: why use an Anthropic API key when Cloudflare has a more robust agent system?** My counter-argument: Cloudflare's agent system is the stage, not the actor. It's the best place to *run* agents: sandboxes, durable workflows, per-site agents with state and schedules, and a model gateway. But it makes no frontier models and ships no coding harness of its own. Its Sandbox docs host other vendors' harnesses: Claude Code, OpenAI Codex, OpenCode, Pi, Cursor, Devin, Claude Managed Agents, and the OpenAI Agents API (verified: [Sandbox coding agents](https://developers.cloudflare.com/sandbox/coding-agents/)). So it isn't "Anthropic or Cloudflare". Hobbes uses Cloudflare for everything it runs, and picks the model per stage behind AI Gateway. That leaves two real choices: the harness, and the model.

**The harness** (the program that drives the agent's loop and tools):

| Option | For | Against | Verdict |
| --- | --- | --- | --- |
| **Claude Agent SDK (Claude Code) in a Cloudflare Sandbox** | claude-setup's commands are Claude Code commands and run as written; Cloudflare's tutorial covers clone → run → diff; you host it, so commands and stage docs stay private (decided) | Claude models only (inferred); you own the image and the sandbox lifecycle; the SDK spawns a `claude` CLI process (verified: [hosting docs](https://code.claude.com/docs/en/agent-sdk/hosting)) | **Choose**: the simplest faithful port |
| OpenCode in a Cloudflare Sandbox | Works with 75+ models, including Workers AI; routes model calls through AI Gateway, and the Worker attaches the API key, so the sandbox never sees it (verified: [OpenCode on Sandbox](https://developers.cloudflare.com/sandbox/coding-agents/opencode/)); reads `.claude/skills` (verified: [OpenCode skills](https://opencode.ai/en/docs/skills)) | Reads `AGENTS.md` over `CLAUDE.md` when both exist, and Claude Code's `.claude/commands` would need rewriting as OpenCode commands or skills (verified, one source: [OpenCode rules](https://mintlify.com/anomalyco/opencode/rules), [comparison](https://horadecodar.com.br/skills-claude-code-opencode/)) | The path to cheaper non-Claude models, once Hobbes has an eval to prove they're good enough |
| Claude Managed Agents with a self-managed Cloudflare environment | Anthropic runs the loop; the sandbox runs in Hobbes's Cloudflare account; Cloudflare publishes the template (verified: [Cloudflare guide](https://developers.cloudflare.com/sandbox/coding-agents/claude-managed-agents/)). Environments can install apt, npm, and pip packages, so the Shopify CLI fits (verified: [environments](https://platform.claude.com/docs/en/managed-agents/environments)) | Beta; Claude only; adds $0.08 per session-hour of runtime on top of tokens (verified: [announcement](https://claude.com/blog/claude-managed-agents)) | Not the value buy. Fallback if hosting the harness becomes the bottleneck |
| OpenAI Codex in a Cloudflare Sandbox | Supported by Cloudflare (verified, Sandbox coding agents above) | OpenAI models only, through the Responses API (verified, same source); claude-setup would need porting | Reject for now |
| The customer's GitHub Actions (Hazel's way) | Proven (code) | Needs setup in every repo; exposes the commands; can't meter cost; a personal token isn't allowed | Reject |

**The model:**

| Model | Input / output per million tokens | Role (inferred) |
| --- | --- | --- |
| Claude Sonnet 5.5 | $2 / $10; cache reads $0.10 | **The starting model for every fix stage** (the value buy) |
| Claude Opus 5.5 | $4 / $20; cache reads $0.20 | The upgrade for any stage whose checks fail too often. Also try Opus at low effort before assuming it costs more per finished fix |
| Claude Haiku 5.5 | $0.10 / $0.50 | UX Swarm personas and friction consolidation; PR summaries |
| Kimi K2.6 on Workers AI | ~$0.95 / $4.00; cached input $0.16 (verified, secondary: [usagepricing](https://www.usagepricing.com/blueprint/cloudflare-workers-ai)) | A candidate for build and research once an eval exists |
| DeepSeek V4 Flash on Workers AI | $0.44 / $1.32 (verified, a Cloudflare preview page: [Workers AI pricing](https://developers.cloudflare.com/workers-ai/platform/pricing/)) | Same |

Claude prices are verified ([pricing](https://platform.claude.com/docs/en/about-claude/pricing), [prompt caching](https://platform.claude.com/docs/en/build-with-claude/prompt-caching), [batch](https://platform.claude.com/docs/en/build-with-claude/batch-processing)): cache writes cost 1.25× input for 5 minutes and 2× for 1 hour; the Batch API halves the price but isn't interactive, so it suits only offline work such as a monthly client report.

Why start on Claude and not open models (inferred):
- **Public benchmarks don't separate them anymore.** On SWE-bench Verified, Claude Opus 5 scores 97.0%, DeepSeek V4 Pro 96.4%, and Kimi K3 93.4%, and the benchmark is now saturated, so its maintainer has stopped running it on new models (verified: [Vals.ai](https://www.vals.ai/benchmarks/swebench)). Only Hobbes's own eval on real Shopify fixes can tell them apart.
- **Change one thing at a time.** Swapping the harness *and* the model at once makes a drop in quality impossible to attribute. Port claude-setup onto Claude Code first; once fixes pass reliably, the saved jobs become the eval, and OpenCode plus a cheaper model can be tested against it.
- **The upgrade and downgrade paths stay open.** AI Gateway sits in front of every call, so a model change is a configuration change, not a rebuild.

How a fix job runs (inferred, from the goal's Agent Process and the tutorials above):
1. The site's agent starts a Workflow, which mints a GitHub App installation token scoped to the one repo.
2. A Sandbox starts from Hobbes's image: Node, Python, git, the Claude Code CLI, the platform checkers (Shopify CLI with Theme Check, which has been built into the Shopify CLI since January 2024 ([verified](https://shopify.dev/docs/storefronts/themes/tools/theme-check/migrate))), and the private commands.
3. Each stage (research → plan → build → diff review) is its own Agent SDK `query()` with a fresh context that reads the previous stage's doc, as in claude-setup.
4. The checks gate the PR: the platform checker, the repo's tests, and re-measuring the preview where one exists.
5. Stage docs go to R2; the branch is pushed; the PR opens with the summary.

Hobbes's API key never enters the sandbox: the Worker attaches it on the way out, as Cloudflare's coding-agent tutorials do (verified, OpenCode guide above).

### 3.5 Legal checks

- **Never claim compliance.** In April 2025 the FTC finalized an order making accessiBe pay $1M and barring it from claiming its automated product makes sites WCAG-compliant without evidence (verified: [FTC](https://ftc.gov/news-events/news/press-releases/2025/04/ftc-approves-final-order-requiring-accessibe-pay-1-million)). Hobbes's copy should say "found N accessibility issues" and "fixed N", never "compliant" or "ADA-safe" (inferred).
- **Demand is real.** About 3,117 federal ADA website suits were filed in 2025, up ~27%, with roughly 70% against e-commerce (verified, though mostly from vendors that sell accessibility tools: [Level Access](https://www.levelaccess.com/blog/2024-u-s-web-accessibility-litigation-key-trends-and-strategies-for-mitigating-risk/), [accessiBe](https://accessibe.com/blog/knowledgebase/accessibility-lawsuits-impact-for-ecommerce)). The European Accessibility Act has been enforceable since 2025-06-28 and covers e-commerce (verified: [BCLP](https://www.bclplaw.com/en-US/events-insights-news/website-accessibility-requirements-in-the-us-and-eu.html)). This is Hobbes's sharpest sales message for Shopify stores (inferred).
- **What a tool can check deterministically** (inferred): axe failures; trackers or cookies set before any consent interaction (load the page in a fresh browser and list cookies and third-party requests); missing privacy, terms, refund, and shipping pages; a missing "Do Not Sell or Share" link for sites that seem to target California. Everything else is a human's call.

### 3.6 Dependency and security checks

- **npm and other lockfiles: OSV-Scanner.** Apache-2.0, covers 11+ ecosystems and 19+ lockfile types, and can check licenses against an allowlist. Its `fix` command (guided remediation) is experimental (verified: [OSV-Scanner](https://github.com/google/osv-scanner)). Use it for findings; let the agent write the version bump, with tests as the gate.
- **Malicious packages:** npmscan.com is a free, behavior-based web scanner for malicious packages, not a CVE scanner, made by one indie developer in November 2025 (verified: [Indie Hackers](https://www.indiehackers.com/product/npm-scan)). Learn from it, don't depend on it. Socket ($25/developer/month on Team) is the commercial reference for the same idea (verified, secondary: [Socket pricing](https://socket.dev/pricing)).
- **Shopify themes:** no lockfile. Theme Check, plus a scan of vendored JS files in `assets/` against known library versions, plus a list of app embeds (inferred).
- **Site security checks.** Passive checks are safe on any site: headers, TLS, cookie flags, mixed content, and missing SRI (inferred). Probing for exposed files (`/.env`, `/.git/HEAD`, source maps) sends requests that look like an attack, so run them only after site control is proven and the terms of service authorize them (inferred).

### 3.7 Platforms, previews, and deploy signals

Shopify first (decided), then Next.js and Astro sites on all three git-deploy hosts together (decided). The three hosts signal differently, but all through GitHub, so the GitHub App can read every one of them without a host account (inferred):

| | Shopify theme in GitHub | Vercel | Netlify | Cloudflare (Workers Builds / Pages) |
| --- | --- | --- | --- | --- |
| Production deploy | Merge to the branch connected to the live theme (verified, Shopify GitHub integration above) | Merge to the production branch (inferred) | Same (inferred) | Same (verified: [Pages GitHub integration](https://developers.cloudflare.com/pages/configuration/git-integration/github-integration/)) |
| "It's live" signal | **None found.** Hobbes polls the storefront after the merge (inferred) | GitHub deployment status events through the Deployments API (verified: [Vercel for GitHub](https://vercel.com/docs/git/vercel-for-github)) | Commit statuses and checks, **not** GitHub Deployments (verified: [Netlify notifications](https://docs.netlify.com/deploy/deploy-notifications/), [community thread](https://answers.netlify.com/t/deploy-preview-as-deployment-environments-on-github/93131)) | Check runs per build (verified: [Workers Builds GitHub integration](https://developers.cloudflare.com/workers/ci-cd/builds/git-integration/github-integration/)) |
| Per-PR preview | **Hard.** Branches must be connected to themes by hand in the admin (inferred from the integration doc); the CLI can push an unpublished theme, but needs a Theme Access password from the owner (verified: [CI/CD](https://shopify.dev/docs/storefronts/themes/tools/cli/ci-cd)); and preview URLs can redirect under Lighthouse because `preview_theme_id` is stripped (verified, one report: [thread](https://community.shopify.dev/t/automatically-generate-theme-preview-links/24376)) | Free: preview URL on the deployment (inferred) | Free: a Deploy Preview link in a PR comment and the commit status (verified, Netlify notifications above) | Free: a PR comment with a commit preview URL and a stable branch preview URL (verified: [Workers preview URLs](https://developers.cloudflare.com/changelog/2025-07-23-workers-preview-urls)) |
| Bot blocking | **High risk.** Since 2026-05-07 Shopify rate-limits unsigned bots more strictly and shows "verify your connection" pages (verified: [forum](https://community.shopify.dev/t/theme-dev-proxy-intermittently-returns-403-verify-your-connection-since-may-7-2026-bot-rate-limit-change/34440)). The fix is a crawler signature the merchant creates under Online Store → Preferences → Crawler access, sent as three HTTP headers (verified: [Shopify changelog](https://changelog.shopify.com/posts/authorize-custom-crawlers-and-tools-with-new-crawler-access-keys)). A signature lasts at most 3 months and can't be renewed (verified, from the localized Shopify help page and tool vendors: [Lumar](https://help.lumar.io/hc/en-us/articles/47435078768657-Crawling-Shopify-Websites-with-Lumar), [Sitebulb](https://support.sitebulb.com/en/articles/12232037-crawling-shopify-websites-with-sitebulb)) | Depends on each site's firewall. Registering Hobbes as a Cloudflare signed agent with Web Bot Auth helps for sites behind Cloudflare (verified: [Cloudflare Web Bot Auth](https://developers.cloudflare.com/bots/concepts/bot/signed-agents/web-bot-auth/)) | Same | Same |
| Checker | Theme Check (Shopify CLI) | `tsc`, `eslint`, the framework build | Same | Same |

What follows (inferred):
- One signal reader covers all three hosts: wait for the host's deployment status, commit status, or check run on the commit to succeed, then read the preview URL from it or from the host's PR comment. The GitHub App needs read access to deployments, statuses, and checks.
- On Shopify, the first release measures production before and after the deploy, as Hazel does today (Q7, resolved).
- **Third-party signatures on Shopify are unreliable.** Shopify's changelog tells bots to sign with Web Bot Auth and says Cloudflare enrollment isn't needed (verified: [Shopify dev changelog](https://shopify.dev/changelog/posts/bots-and-agents-should-identify-themselves-via-web-bot-auth)), but developers report Shopify rejecting valid third-party signatures or still returning 429s (verified, forum reports: [rejected](https://community.shopify.dev/t/web-auth-auth-valid-signatures-not-accepted/36894), [429](https://community.shopify.dev/t/third-party-web-bot-auth-crawler-coralbay-uk-signature-validates-but-shopify-storefronts-return-429/38542)). So the merchant-created signature stays the reliable path on Shopify for now. Register Hobbes's own Web Bot Auth keys anyway; they cost little and help on Cloudflare-fronted sites.
- **GitLab and Bitbucket**: not researched. Skip them until a paying customer asks.

### 3.8 Pricing and billing

**Pricing follows `02-competitors-research.md`** (decided: work off market research). Its findings, which win over the anchors below where they differ:
- Price against Shopify speed apps and per-contributor agent pricing, not against free bots: Hyperspeed charges $59 and $150/month, and accessWidget $59–$479/month by traffic. Its hypothesis H4 is a per-site subscription in the **$49–$150/month band plus metered fixes**.
- Sentry Seer and Vercel Agent both moved agent work to usage credits in 2026, and Vercel users report surprise charges. So **metered fixes need a hard spend cap the user sets**.
- Renovate and Dependabot are free, so dependency bumps are bundled, never a headline feature.
- H4's open check is the real cost per fix. If one fix costs more than ~$10 in tokens, the allowance shrinks or the price rises. My estimate on Sonnet 5.5 is ~$1.50–$10 (§1.2), inside that line but not by much.

Extra anchors from this doc's own searches (verified, but mostly from aggregators, which disagree):
- DebugBear, performance monitoring: from about $49–$125/month ([SaaSworthy](https://www.saasworthy.com/product/debugbear/pricing), [Software Advice](https://www.softwareadvice.com/website-monitoring/debugbear-profile/)).
- AudioEye, accessibility: from $49/month; accessiBe from $49–$59/month ([Software Advice](https://softwareadvice.com/website-accessibility/small-business), [Capterra](https://www.capterra.com/p/212877/accessiBe/pricing/)). Siteimprove publishes no price.
- Sentry, errors: Team from $26/month with 50K errors ([Sentry](https://sentry.io/pricing/)).
- Snyk, dependency scanning: Team at $25 per contributing developer per month, 5–10 developers ([Snyk](https://snyk.io/pricing/)). Socket: $25 per developer per month (secondary, above).

Nearest competitors found so far (verified, from their own pages): [Seology](https://seology.ai/features/automatic-fixes) (AI SEO fixes as GitHub PRs or directly on Shopify), [Accessibility Audit & Code Fix](https://apps.shopify.com/accessify-ada-audit) (a Shopify app that sends a11y fixes as GitHub PRs), and open-source agents such as [ramp-ally](https://github.com/swayamasarawala/ramp-ally) (a11y fixes as PRs) and [Agent Sean](https://github.com/seziro-team/agentsean) (SEO fixes). None combines performance, accessibility, SEO, security, and dependencies in one product (inferred, from one search), which matches `02-competitors-research.md`'s conclusion that no product owns the full measure → fix → preview → deploy loop. That doc doesn't cover these four; fold them into its next pass.

Hobbes bundles what those tools do separately, plus the fixes. A per-site subscription priced above any single tool and below their sum, with a fix allowance, fits both the costs in §1.2 and the goal's hypothesis (inferred).

Stripe:
- Subscriptions plus usage meters cover "subscription + metered fixes". Stripe Billing's pay-as-you-go fee is 0.7% of billing volume (verified: [Stripe Billing pricing](https://stripe.com/en-us/billing/pricing)). Stripe's newer pricing-plans API is in preview (verified: [pricing plans](https://docs.stripe.com/billing/subscriptions/usage-based/pricing-plans)); use the stable meters API (inferred).
- **Merchant of record: Stripe Managed Payments** (Q9, resolved). It adds 3.5% per transaction on top of processing fees and handles global indirect tax (verified: [Stripe support](https://support.stripe.com/questions/managed-payments-pricing)), so you never register for sales tax or VAT yourself.

### 3.9 Context fields

The three Hazel files work (code), but the goal wants every field that doesn't change a plan cut. Proposed rule (inferred): keep a field only if a stage template reads it **and** a past Hazel plan would have changed without it. Cut the rest. A first audit against Hazel's cycles:
- **Required, detected:** URL, repo, platform, production branch, golden paths, build/test/check commands.
- **Optional, with defaults:** mission priorities (default: accessibility, SEO, performance), people and sign-off, brand constraints, "never touch" paths.
- **Read the three files against current Claude prompting guidance** (`/claude-api prompt-audit` does this) during the port, not now.

### 3.10 UX Swarm behind a login

**Carry to `/scope`:** the beta covers public golden paths only; logged-in flows come after it (decided).

- Playwright's own pattern is to log in once, save the storage state, and reuse it (verified: [Playwright auth](https://playwright.dev/docs/auth)). TOTP MFA can be automated with a stored seed (verified: [Checkly](https://checklyhq.com/docs/learn/playwright/authentication)). Treat storage-state files and seeds as passwords.
- Shopify's customer login and checkout sit behind hCaptcha and Cloudflare verification, and automated tests get stuck there (verified: [forum](https://community.shopify.dev/t/automated-e2e-tests-for-logged-in-checkout-and-customer-account-ui-extensions-get-stuck-on-hcaptcha-cloudflare-verification-whats-the-supported-approach/38209)). So the beta runs home → collection → product → add to cart, and stops before checkout.
- When logged-in flows arrive: encrypt stored credentials with a per-site key and keep the master key as a Workers secret (inferred).

---

## 4. The hardest parts

1. **Getting a clean measurement from a datacenter.** Shopify and Cloudflare-fronted sites block or rate-limit datacenter traffic by IP reputation and fingerprint (verified: [Checkly](https://www.checklyhq.com/blog/monitoring-shopify-store-playwright-checkly)). A blocked run produces a "verify your connection" page that Lighthouse happily scores. Hobbes must detect challenge pages and fail the run loudly instead of scoring them, as Hazel aborts instead of writing half a scorecard (code). Signed requests are the fix, and on Shopify they need the merchant's action every 3 months.
2. **Stable scores.** Score noise can swamp the effect of a small fix, and the before/after is the product's proof. §3.2 lays out the layered approach.
3. **Knowing when a deploy is live** on Shopify, which has no deployment event. Hazel solved it with a human-applied label (code). Polling the storefront for a change in the served HTML after the merge is the likely answer, but needs a spike (inferred).
4. **Fix quality without a human gate.** The goal removes claude-setup's human gates (decided). The diff review, the platform checker, tests, and re-measurement replace them. Many Shopify themes have no tests at all (inferred; Hazel has none (code)), so the checker and re-measurement carry most of the weight. Keep patch PRs small. Starting on Sonnet 5.5 makes this sharper: watch the check-failure rate per stage and upgrade where it's high.
5. **Porting claude-setup to run unattended.** The commands assume a developer answers questions and resolves notes (code). Every question needs a default, and every stage needs a machine-checkable "done", as the goal says. That rewrite of the templates is the core intellectual work.
6. **Sandbox security.** A sandbox holding a repo token runs model-written code: scope the token to one repo, give it a short life, keep the API key outside the sandbox, and limit egress to GitHub and the gateway (inferred). Per-site agents remove the cross-tenant data risk (§2.1), but the global D1 still needs a membership check on every request.

## 5. Main risks

| Risk | Likelihood | Effect | Mitigation |
| --- | --- | --- | --- |
| Shopify tightens bot access further, or signatures stay manual and expire every 3 months | High | Scheduled analysis silently fails | Detect challenge pages; email the owner before a signature expires; keep testing Hobbes's own Web Bot Auth keys against Shopify |
| Fix cost per PR is higher than estimated | Medium | Margins vanish on the fix allowance | Start on Sonnet 5.5; cap tokens with task budgets; meter fixes beyond the allowance; log cost per stage from the first real fix |
| Sonnet 5.5 fixes fail checks too often | Medium | Slow, noisy PRs | Upgrade that stage to Opus 5.5; it's a configuration change behind AI Gateway |
| Cloudflare Sandbox SDK 1.0 changes the API | High (announced) | Rework | Wrap sandbox calls in one module; or move to Managed Agents with the Cloudflare environment |
| Accessibility claims create liability | Medium | FTC or customer claims | Never say "compliant"; terms state that findings are signals, not legal advice |
| Lighthouse scores differ from PSI, and customers compare | High | "Your score is wrong" | Show the engine and version; link the PSI result as a cross-check; lead with causes and ranges, not one score |
| A fix breaks a live store after a one-click deploy | Medium | Lost trust, lost sales | Re-measure after the deploy; one-click revert (decided); flag regressions automatically |
| Shopify merchants don't use GitHub | High (`02-competitors-research.md`) | Small market for a GitHub-only product | Sell to agencies and freelancers who already do; `/scope` tests it (Q1) |
| The first release is too big | High | Late revenue | `/scope` should cut previews, UX Swarm, and the script to "fast follow" if the first paying customer doesn't need them |

---

## 6. Open questions for you

You delegated Q2–Q7 and Q9 to whatever makes the simplest UX, DX, and AX; I've settled each that way and ticked it. Q1 follows the market research.

- [ ] **Q1. Who is the first buyer?** Agencies and freelancers who keep their clients' Shopify themes in GitHub (decided: trust market research). `02-competitors-research.md` reaches the same answer: most Shopify merchants don't keep their theme in git, so the reachable slice is merchants with a developer or agency, and the account model already serves them. That doc leaves one check for `/scope`: test this before committing to merchants. Left open until `/scope` runs that check.
- [x] **Q2. Sign-in.** GitHub sign-in through the Hobbes App, plus email one-time codes for members without GitHub. Simplest because the App is required anyway and adds no auth provider.
- [x] **Q3. Agent runtime.** The Claude Agent SDK in a Cloudflare Sandbox, starting on Sonnet 5.5, with no Managed Agents trial first. Simplest because Cloudflare's tutorial already covers it and the commands run unchanged (§3.4).
- [x] **Q4. Proof of site control.** Use what each platform already makes the owner do, so proof adds no extra step:
  - **Shopify:** the crawler signature, which only an admin can create and which Hobbes needs anyway to scan.
  - **Vercel, Netlify, Cloudflare:** the GitHub App install plus the host's production deploy for that repo serving the site's URL (inferred: the deploy signal in §3.7 names the URL).
  - **Fallback:** a DNS TXT record.
  This drops the verification-file PR from the first draft, which needed an extra merge.
- [x] **Q5. Scan before proof.** One passive analysis (Lighthouse, axe, headers, TLS) of any URL, so a URL is enough to see a scorecard. Crawls, exposed-file probes, and schedules wait for proof of control.
- [x] **Q6. Repo changes.** Every change Hobbes needs in a repo (the script tag, the Shopify snippet) arrives as a Hobbes PR the owner merges. Nothing is added by hand.
- [x] **Q7. Shopify previews.** The first release measures Shopify production before and after deploy only. Preview before/after on Shopify needs the owner's Theme Access password and comes later.
- [x] **Q8. Consent for `<Hobbes />`.** Settled by design: the script collects so little that there's nothing personal to scrutinize (§3.3). Still worth one lawyer's read before an EU launch.
- [x] **Q9. Merchant of record.** Stripe Managed Payments (§3.8).
- [x] **Q10. Cost baseline.** Not yet (decided). The estimates in §1.2 stand until the first real fixes log their cost.

## 7. What's still unverified

You asked me to research the list from the first draft. Results:

| Item | Result |
| --- | --- |
| Lighthouse's license | **Verified:** Apache-2.0 (§3.2) |
| Stripe Billing's fee | **Verified:** 0.7% of billing volume, pay as you go (§3.8) |
| Cloudflare Workers' request price | **Verified:** $0.30 per million beyond 10 million included, $5/month minimum (§1.2) |
| Shopify signature life | **Verified:** at most 3 months, not renewable (§3.7) |
| Shopify accepting a third party's own signature keys | **Unresolved:** Shopify says to sign; developers report rejections and 429s; no official list of accepted keys (§3.7) |
| Managed Agents environments running the Shopify CLI | **Verified:** they install apt, npm, and pip packages (§3.4) |
| Accessibility-tool pricing and AI-fix competitors | **Covered** by `02-competitors-research.md`, plus AudioEye anchors and four more competitors here (§3.8) |

Still unverified, and why it can wait:
- Whether axe-core is modified inside Lighthouse's bundle. It only matters if Hobbes modifies and ships axe-core files, which it won't.
- Whether a script that stores nothing needs EU consent. Settled by design (Q8); one lawyer's read before an EU launch.
- How quickly Shopify serves a merged theme change. A spike during the build (§4 item 3).
