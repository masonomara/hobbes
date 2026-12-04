# Hobbes Research

[NOTE: I want this to be as perfect as linear’s website or apple notes. Simple purpose, simple design, simple architecture, simple implementation.  Every decision should elevate the user experience (UX), the developer experience (DX), and agent experience (AX) at once, without breaking anything]

Research on what it takes to build `01-goal.md`: the architecture, the data model, the services, the hardest parts, and the risks. Written 2026-12-03.

Labels:
- **(verified)**: confirmed by the linked source on 2026-12-03. Prices and limits change, so re-check them before `/scope` commits to a number.
- **(inferred)**: my reasoning from verified facts, the reference code, or experience. Not confirmed by a source.
- **(code)**: read in `reference-projects/`.

---

## 1. Recommendation

**Build Hobbes on Cloudflare, with the measurement tools ported into a container, the agent run as the Claude Agent SDK in a sandbox under Hobbes's own API key, and every deploy and revert done as a GitHub merge.** [NOTE: I dig it]

### 1.1 The shape

```
hobbes.com (Worker + static UI)
  ├─ API + GitHub webhooks + Stripe webhooks ── Worker
  ├─ App data ──────────────────────────────── D1 (SQLite)
  ├─ Raw captures, stage docs, screenshots ─── R2
  ├─ Live progress per run ─────────────────── Durable Object (WebSocket)
  ├─ Job orchestration ─────────────────────── Workflows (durable steps, retries, sleep)
  │     ├─ Analysis ──► Container: pinned Chrome + Lighthouse + axe + crawler + the Hazel Python tools
  │     └─ Fix ───────► Sandbox: Claude Agent SDK + the private claude-setup commands + platform checker
  └─ <Hobbes /> beacons ───────────────────── Worker → Workers Analytics Engine
```

The pieces, and why each one:

1. **Workers + D1 + R2 + Durable Objects + Workflows for the app.** One provider, which you prefer (decided), and every piece is billed by use, so cost tracks customers. Workflows gives each analysis and fix a durable, step-by-step run that survives restarts and can `sleep` until a deploy lands, which replaces the 60-second wait in `hobbes-review.yml` (code). Workflows supports up to 25,000 steps per instance and can pause for hours or days (verified: [limits](https://developers.cloudflare.com/workflows/reference/limits), [changelog](https://developers.cloudflare.com/changelog/post/2026-03-03-step-limits-to-25k/)). [NOTE: i dig it]
2. **Measurement: port Hazel's Python tools into one container image, unchanged at first, then swap PSI for local Lighthouse.** Pin Chrome, Lighthouse, and the crawler binary inside the image, so an upstream release can't move a customer's scores until Hobbes upgrades on purpose. Keep the scorecard, the finding IDs, and `evaluation.py`'s contract ("same `raw/`, same findings") exactly as they are (code). [NOTE: seems good, a little out of my knowledge]
3. **Fixes: the Claude Agent SDK inside a Cloudflare Sandbox, authenticated with Hobbes's Anthropic API key.** The Agent SDK is the Claude Code harness packaged as a library (verified: [hosting docs](https://code.claude.com/docs/en/agent-sdk/hosting)), so the claude-setup commands run as written, which is the cheapest faithful port of the Agent Process. Cloudflare publishes a tutorial that does exactly this: clone a GitHub repo into a sandbox, run Claude Code on it, and read back the diff (verified: [coding agent runner](https://developers.cloudflare.com/sandbox/get-started/build-a-coding-agent-runner/), [Claude Code on Sandbox](https://developers.cloudflare.com/sandbox/tutorials/claude-code/)). A subscription token is not an option: Anthropic doesn't allow Claude.ai plan credentials to power another product, and tells Agent SDK builders to use API keys (verified: [Claude Code legal and compliance](https://code.claude.com/docs/en/legal-and-compliance); [The Register, 2026-02-20](https://www.theregister.com/2026/02/20/anthropic_clarifies_ban_third_party_claude_access)). [NOTE: greeat find on the coudflare tutorial and the claude.ai plan credientials]
4. **Deploy = merge, revert = a revert PR, both done by the Hobbes GitHub App.** Every target host already deploys production when the production branch changes: the Shopify GitHub integration keeps a theme in sync with commits to its connected branch (verified: [Shopify GitHub integration](https://shopify.dev/docs/storefronts/themes/tools/github)), and Vercel, Netlify, and Cloudflare Pages do the same (inferred, from common knowledge of those products). So the dashboard's Deploy button merges the PR, and Revert opens and merges a revert PR. Hobbes needs no per-platform deploy credentials. The alternative on Shopify, publishing through the Admin API, needs `write_themes` **plus an exemption Shopify grants case by case** (verified: [`themePublish`](https://shopify.dev/docs/api/admin-graphql/latest/mutations/themePublish)), so avoid it.
5. **Sign in with GitHub, through the same GitHub App.** The fix flow needs the App anyway, and its user sign-in gives the repo list for free (inferred). Email one-time codes cover owners and members without GitHub. See open question Q2.

### 1.2 What it costs to run (inferred estimates, from verified unit prices)

| Unit | Estimate | How I got it |
| --- | --- | --- |
| One analysis (3 golden pages × 2 devices × 3 Lighthouse runs, plus a small crawl) | **$0.02–$0.05** compute | ~18 Lighthouse runs at ~25 s each on a `standard-2` container (1 vCPU, 6 GiB) ≈ $0.000036/s ([Containers pricing](https://developers.cloudflare.com/containers/platform/pricing/)), plus the crawl. Run it on Hazel to replace this guess with a measured number |
| Weekly analysis, 100 sites | ~$10–$20/month | 430 analyses/month |
| Daily analysis, 1,000 sites | ~$600–$1,500/month | 30,000 analyses/month. Cadence is the main lever on compute cost |
| One patch fix (plan → build → diff review) on Opus 5.5 | **~$3–$20** in tokens | Opus 5.5 is $4 / $20 per million input / output tokens, with cache reads at about 5% of input ([Claude pricing](https://platform.claude.com/docs/en/about-claude/pricing)). Hazel's cycles allowed up to 150 turns (code); 150 turns averaging 80k tokens of context is ~12M input tokens, mostly cache reads. **The Hazel cycles recorded no token usage**, so measure the first port |
| One sandbox for a fix | ~$0.05–$0.20 | 10–30 minutes on a small container (Containers pricing above) |
| One million `<Hobbes />` beacons | ~$0.55 | $0.25 per million Analytics Engine writes ([verified](https://www.cloudflare.com/en-ca/rates/)) plus about $0.30 per million Worker requests (not re-verified) |

Conclusion (inferred): analysis is cheap enough to run on a schedule for every paying site; fixes are what cost money and should be metered or capped per plan. That matches the goal's pricing hypothesis. [NOTE: good research]

### 1.3 Answers to the goal's open questions, in short

| Goal question | Recommendation |
| --- | --- |
| Replace PSI and SiteOne | Lighthouse 13.x + pinned Chrome in Hobbes's container now. Pin SiteOne v2.x (MIT, now a single Rust binary) in the same image now, and replace it with a Hobbes-owned crawler later. Keep PSI as a calibration check, not a dependency |
| Analysis cadence | Weekly by default, after every deploy, and daily on higher tiers. Polite by default: 1 request/second, robots.txt respected, a signed identity (see §4.2) [NOTE:  sounds good]|
| `<Hobbes />` | Worth building, but **not as the proof of site control** and **not as the reason to drop CrUX** in the first release. Ship it as a small, cookieless script for runtime errors and real-user vitals. Details in §3.3 [NOTE: sounds good]|
| Legal checks | Report deterministic risk signals only, and never claim "compliant" (the FTC fined accessiBe $1M for exactly that). §3.5 [NOTE: good callout on never claiming compliant]|
| Dependency and security | OSV-Scanner (Apache-2.0) for lockfiles. Shopify Theme Check for themes. Only passive checks against the live site until control is proven. §3.6 [NOTE: sounds good]|
| Target platforms | Shopify themes in GitHub first, as decided. Vercel/Netlify/Cloudflare Pages Next.js or Astro sites second, because they emit GitHub deployment events and per-PR previews for free (inferred). §3.7 [NOTE: lets focus on all three of these] |
| Environments | Production first. Previews second: easy on Vercel-type hosts, hard on Shopify. §3.7 |
| Where the fix pipeline runs | Hobbes's Cloudflare Sandbox, not the customer's Actions. §3.4 |
| Agent provider | Hobbes's own Anthropic API key, Opus 5.5 as the baseline, behind Cloudflare AI Gateway for logging and cost tracking. §3.4 [NOTE: good, but lets explore more agent providers, soemthign about using an anthropic api key when cloudlfare has a more robust (feel free to counter argue me on this) agent workflow system]|
| Pricing | Per-site subscription with a monthly fix allowance; fixes beyond it metered. Run `/research-market` for competitor pricing before `/scope` sets numbers. §3.8 [NOTE: sounds plausible but note to work off market research a bit more on this]|
| Context fields | Keep the three files' roles but cut them to what changes a plan. §3.9 [NOTE: yep] |
| UX Swarm behind a login | Public flows only in the beta. Logged-in flows later with a dedicated test account and Playwright storage state. §3.10 [NOTE: cool, just note in the scope] |

---

## 2. Data model

A first cut. The goal's business rules drive the shape: a site is the tenant, billing attaches to the site, a golden path is one entity, every limit is enforced on the server, and columns are named for what they hold.

[NOTE: looks good, but form should follow fucntion, dont be too attatched to any of these]

```
users            id, email, github_user_id?, created_at
sites            id, url, name, platform, repo_installation_id?, repo_full_name?,
                 production_branch, plan, stripe_customer_id, stripe_subscription_id,
                 control_proven_at?, control_method?, created_at
memberships      site_id, user_id, role (owner | member | operator), invited_by, created_at
                 -- the team cap is a COUNT check inside the insert transaction
invites          id, site_id, email, role, token_hash, expires_at, accepted_at?
site_context     site_id, version, fields_json, drafted_by (hobbes | user), commit_sha, created_at
                 -- append-only, so a plan can cite the context version it read
golden_paths     id, site_id, name, goal, position
golden_path_steps id, golden_path_id, position, url, intent
environments     id, site_id, kind (production | preview), url, pr_number?, created_at

analysis_runs    id, site_id, environment_id, trigger (schedule | deploy | manual | signup),
                 status, tool_versions_json, raw_prefix (R2), started_at, finished_at
scores           analysis_run_id, page_url, device, category, value
findings         id, analysis_run_id, finding_key (e.g. A11Y-1), system, severity,
                 evidence_json, pages_json
                 -- finding_key is stable across runs, so the dashboard can show a trend per finding

jobs             id, site_id, kind (patch | bug | minor | major | refine | swarm),
                 requested_by, status, model_per_stage_json, idempotency_key UNIQUE,
                 cost_tokens_in, cost_tokens_out, cost_usd_micros, started_at, finished_at
job_stages       job_id, stage (research | plan | build | diff_review | ...), status,
                 doc_r2_key, summary (the customer-visible key points)
job_findings     job_id, finding_id   -- "the plan invents nothing": every job cites real findings
pull_requests    id, job_id, site_id, number, branch, head_sha, state, merged_sha?
deployments      id, site_id, pull_request_id?, environment_id, kind (deploy | revert),
                 requested_by, merge_sha, live_at?, revert_of?
reviews          id, deployment_id, before_run_id, after_run_id, comment_url

rum_*            in Analytics Engine, not D1: site_id, page, metric, value, device, ts
runtime_errors   site_id, fingerprint, message, first_seen, last_seen, count  -- grouped in D1

swarm_runs       id, job_id, golden_path_id, personas_json, completion_rate, margin, result_r2_key
usage_events     id, site_id, kind, quantity, stripe_meter_event_id?, created_at
stripe_events    event_id PRIMARY KEY, processed_at   -- a webhook retry can't apply twice
audit_log        id, site_id, actor_user_id, action, target, created_at
```

Notes:
- **D1 fits the app data** (inferred): each D1 database holds up to 10 GB on Workers Paid (verified: [D1 limits](https://developers.cloudflare.com/d1/platform/limits)). Raw captures, stage docs, and screenshots go to R2, and beacons go to Analytics Engine, so D1 only holds metadata. If one database ever gets tight, split it by site later. [NOTE: shoudl we preemptively split? whats the cost of preparing for thousands fo websites?]
- **D1 has no row-level security**, unlike the Supabase reference (code). Every query must go through one data-access layer that takes the site ID and checks membership. This is the main security trade of leaving Supabase (inferred).
- **Every metered action follows the reference's good pattern** (code): one conditional update that checks the balance, the job insert, and the enqueue in one transaction, plus an idempotency key.

---

## 3. The options I weighed, and why

### 3.1 Where the app runs

| Option | For | Against | Verdict |
| --- | --- | --- | --- |
| **Cloudflare (Workers, D1, R2, DO, Workflows, Containers, Sandbox)** | One provider; billed by use; Workflows gives durable jobs; Sandbox has a ready Claude Code tutorial; Analytics Engine fits beacons | No row-level security; Sandbox SDK is still 0.x with a 1.0 coming that changes the API (verified: [git workflows guide](https://developers.cloudflare.com/sandbox/guides/git-workflows/index.md)); limits shift between doc versions | **Choose** |
| The UX Swarm stack (Next.js on Vercel, FastAPI and worker on Railway, Supabase) | Proven in `ux-swarm-private` (code); RLS; Realtime | Four providers; Railway workers are always-on cost; the goal asks for one provider where possible | Fallback only |
| Hybrid: Cloudflare app + Supabase Postgres | Keeps RLS and Postgres | Two providers for state; latency between them | Only if D1 proves too limiting [NOTE: whats the cost of preparing for thousands fo websites?]]|

Container facts that matter (verified: [Containers pricing](https://developers.cloudflare.com/containers/platform/pricing/), [FAQ](https://developers.cloudflare.com/containers/faq/), [higher limits](https://developers.cloudflare.com/changelog/post/2025-09-24-higher-container-resource-limits)): instance types range from 1/16 vCPU to 4 vCPU and 12 GiB; CPU is billed only when active; cold starts are often 1–3 s; an account can run up to 100 vCPU and 400 GiB of memory at once. Sandbox pricing is the Containers pricing plus Workers and Durable Objects (verified: [Sandbox pricing](https://developers.cloudflare.com/sandbox/platform/pricing)).

### 3.2 Measurement

**Lighthouse locally, not PSI.**
- Lighthouse is Apache-2.0 (inferred from general knowledge; the search didn't return its LICENSE file, so confirm it). axe-core is MPL-2.0 (verified: [licenses.dev](https://licenses.dev/npm/axe-core/4.7.0)). MPL's copyleft applies to modified MPL files, not to the whole product (inferred). So using axe-core unmodified inside a hosted product creates no obligation to publish Hobbes's code, but a lawyer should confirm before launch.
- The latest Lighthouse is 13.x (13.6.0 reported 2026-10-27), and it needs Node 22.19+ (verified, one source each: [newreleases](https://newreleases.io/project/npm/lighthouse/release/13.6.0), [Lighthouse 13 blog](https://developer.chrome.com/blog/lighthouse-13-0)).
- **Scores will differ from PSI.** PSI uses a 1.2× CPU slowdown on its slow servers, while local Lighthouse defaults to 4×, and the same page can range 45–55 in one tool and 50–75 in another (verified: [DebugBear](https://www.debugbear.com/blog/why-is-my-lighthouse-score-different-from-pagespeed-insights), [Lighthouse variability](https://raw.githubusercontent.com/GoogleChrome/lighthouse/HEAD/docs/variability.md)). What to do (inferred): run on one fixed instance type, keep Hazel's median-of-3 rule (code), store the Lighthouse and Chrome versions with each run, and run PSI and local side by side on Hazel for a few weeks to set the pass bar for the new engine. **The pass bar in `BASELINE.md` (performance ≥ 90 and so on) was set against PSI**, so it must be recalibrated, not carried over blindly. [NOTE: lets think abotu more sophisticated ways to attack this]
- Lighthouse runs only a subset of axe rules (inferred). Running full axe-core through Playwright on each golden page adds findings at little cost. [NOTE: cool lets do it]

**Cloudflare Browser Rendering (now Browser Run) is not the right engine** for Lighthouse: it's billed at $0.09 per browser-hour after 10 free hours (verified: [pricing](https://developers.cloudflare.com/browser-rendering/pricing/)), but I found no docs for running Lighthouse on it, and you can't pin the Chrome version. A container with pinned Chrome is the Hobbes-owned option (inferred). Browser Run may still suit UX Swarm's browser agents later. [NOTE: good find]

**Crawler.** SiteOne Crawler is MIT and has been a single Rust binary since v2.0.0; v2.5.1 was released 2026-06-27 (verified, secondary: [dev.co](https://dev.co/testing/open-source/siteone-crawler), [SiteOne docs](https://crawler.siteone.io/introduction/overview/)). Pin a version and its checksum in the image instead of downloading `latest` as the Hazel workflow does (code). A Hobbes-owned crawler is a later build: Hazel's `crawl.py` already does the sitemap expansion and sampling (code), so the owned crawler only needs the per-page checks that SiteOne now supplies. [NOTE: cool]

**CrUX.** Keep reading it as an optional extra while it's free. CrUX covers only origins that are publicly discoverable and "sufficiently popular", and Google doesn't publish the threshold (verified: [CrUX methodology](https://developer.chrome.com/docs/crux/methodology)). So small stores often have no CrUX data, which is the real case for `<Hobbes />`.

### 3.3 The `<Hobbes />` script

What it can deliver, and at what cost:

| Benefit | Assessment |
| --- | --- |
| Real-user Core Web Vitals for low-traffic sites | **Real.** `web-vitals` 6.2.3 is ~2 KB brotli-compressed (verified: [npm](https://npmjs.com/package/web-vitals), [Snyk](https://security.snyk.io/package/npm/web-vitals)). But a site needs enough visits for the numbers to mean anything, so the smallest sites still get thin data (inferred) |
| Runtime JS errors that feed the bug path | **The strongest benefit.** No other source gives Hobbes these, and they turn into concrete, reproducible bug jobs (inferred) |
| Proof of site control | **Weak as the only proof.** Anyone can paste a tag into a site they control, which is the point, but on Shopify the owner needs theme access to add it, and that's the same as repo access (inferred). Better proofs: see Q4 |
| Real traffic to suggest golden paths | Real, later. Needs page-level aggregation and more data than vitals |

| Cost | Assessment |
| --- | --- |
| Hosting | Small: about $0.55 per million beacons (§1.2) |
| Performance cost on the customer's site | Small if the script is async, ~2–5 KB, and sends with `sendBeacon` on page hide (inferred). Hobbes must measure its own tag and show the number, or the "fix your performance" product slows the site |
| Trust and consent | **The real cost.** In the EU, reading or storing anything on the visitor's device generally needs consent, and the CNIL's consent exemption for audience measurement is narrow: it requires use only on the site operator's behalf and only anonymous statistics (verified: [CNIL sheet 16](https://www.cnil.fr/en/sheet-ndeg16-use-analytics-your-websites-and-applications)). Whether a script that sets no cookies and reads no storage needs consent at all is **not verified**; it's a question for a lawyer (Q8) |
| Development | ~1–2 weeks for a first version: the script, an ingestion Worker, error grouping, and dashboard views (inferred) |

Recommendation: build it, keep it optional as decided, and design it so the consent question is easy: no cookies, no storage, no visitor IDs, no IP storage, sampled, and data used only for that site's own report. Lead with runtime errors in the marketing, not vitals. Install becomes a one-line PR from Hobbes (the theme's `layout/theme.liquid` or the app shell), which keeps "nothing added to the repo by hand" true, but contradicts "nothing added to the repo" (Q6). [NOTE: good call out, keep it lightweight where a lawyer cannot scrutize it]

### 3.4 The fix pipeline and the agent

| Option | For | Against | Verdict |
| --- | --- | --- | --- |
| **Agent SDK in a Cloudflare Sandbox** | The Claude Code harness runs claude-setup's commands as written; you host it, so commands and stage docs stay private (decided); one provider; Cloudflare's tutorial covers the clone-run-diff loop | You own the image, the egress proxy, and the sandbox lifecycle. The Agent SDK spawns a `claude` CLI process, so it isn't a stateless call (verified: [hosting docs](https://code.claude.com/docs/en/agent-sdk/hosting)) | **Choose** |
| Claude Managed Agents | Anthropic hosts the loop and the sandbox; billed at token rates plus $0.08 per session-hour of runtime (verified: [announcement](https://claude.com/blog/claude-managed-agents)); credentials can sit in a vault | Beta; ties the fix runtime to one model provider, which conflicts with testing cheaper non-Claude models later; the platform checker (Shopify CLI, `npm`, `tsc`) must run in Anthropic's container (inferred) | Strong second. Spike it for a day before building (Q3) [NOTE: we shoudl go for the value buy, we can add fucntionality or upgrade if the results arent good enough]|
| The customer's GitHub Actions (Hazel's way) | Proven (code) | Needs setup in every repo; exposes the commands; can't meter cost; a personal token isn't allowed | Reject |

How a fix job runs (inferred, from the goal's Agent Process and the tutorials above):
1. A Workflow step mints a GitHub App installation token scoped to the one repo.
2. A Sandbox starts from Hobbes's image: Node, Python, git, the Claude Code CLI, the platform checkers (Shopify CLI with Theme Check, which has been built into the Shopify CLI since January 2024 ([verified](https://shopify.dev/docs/storefronts/themes/tools/theme-check/migrate))), and the private commands.
3. Each stage (research → plan → build → diff review) is its own Agent SDK `query()` with a fresh context that reads the previous stage's doc, as in claude-setup.
4. The checks gate the PR: the platform checker, the repo's tests, and re-measuring the preview where one exists.
5. Stage docs go to R2; the branch is pushed; the PR opens with the summary.

Model calls go through Cloudflare AI Gateway for logs, cost tracking, and failover (the Claude Code tutorial already routes through it, verified above). Hobbes's API key never enters the sandbox as plain text if the egress proxy injects it (inferred, from the Agent SDK [secure deployment](https://code.claude.com/docs/en/agent-sdk/secure-deployment) guidance).

**Model costs** (verified: [Claude pricing](https://platform.claude.com/docs/en/about-claude/pricing), [prompt caching](https://platform.claude.com/docs/en/build-with-claude/prompt-caching), [batch](https://platform.claude.com/docs/en/build-with-claude/batch-processing)):

| Model | Input / output per million tokens | Use in Hobbes (inferred) |
| --- | --- | --- |
| Claude Opus 5.5 | $4 / $20; cache reads $0.20 | The baseline for research, plan, build, and diff review |
| Claude Sonnet 5.5 | $2 / $10; cache reads $0.10 | First candidate for build on patches, once diff review and checks catch its mistakes |
| Claude Haiku 5.5 | $0.10 / $0.50 | UX Swarm personas and friction consolidation; summarizing PR text |
| Claude Fable 5.2 | $8 / $40 | Not needed for patches |

Cache writes cost 1.25× input for 5 minutes and 2× for 1 hour. The Batch API halves the price but isn't interactive, so it suits only offline work such as a monthly client report (verified, sources above).

Hazel ran `claude-opus-4-8` (code). Before the port, re-run two or three Hazel cycles on Opus 5.5 at medium and high effort, and record tokens and cost per stage. That gives the real cost per fix and the baseline that cheaper models must match.

### 3.5 Legal checks

- **Never claim compliance.** In April 2025 the FTC finalized an order making accessiBe pay $1M and barring it from claiming its automated product makes sites WCAG-compliant without evidence (verified: [FTC](https://ftc.gov/news-events/news/press-releases/2025/04/ftc-approves-final-order-requiring-accessibe-pay-1-million)). Hobbes's copy should say "found N accessibility issues" and "fixed N", never "compliant" or "ADA-safe" (inferred).
- **Demand is real.** About 3,117 federal ADA website suits were filed in 2025, up ~27%, with roughly 70% against e-commerce (verified, though mostly from vendors that sell accessibility tools: [Level Access](https://www.levelaccess.com/blog/2024-u-s-web-accessibility-litigation-key-trends-and-strategies-for-mitigating-risk/), [accessiBe](https://accessibe.com/blog/knowledgebase/accessibility-lawsuits-impact-for-ecommerce)). The European Accessibility Act has been enforceable since 2025-06-28 and covers e-commerce (verified: [BCLP](https://www.bclplaw.com/en-US/events-insights-news/website-accessibility-requirements-in-the-us-and-eu.html)). This is Hobbes's sharpest sales message for Shopify stores (inferred).
- **What a tool can check deterministically** (inferred): axe failures; trackers or cookies set before any consent interaction (load the page in a fresh browser and list cookies and third-party requests); missing privacy, terms, refund, and shipping pages; a missing "Do Not Sell or Share" link for sites that seem to target California. Everything else is a human's call.
[NOTE: good research]

### 3.6 Dependency and security checks

- **npm and other lockfiles: OSV-Scanner.** Apache-2.0, covers 11+ ecosystems and 19+ lockfile types, and can check licenses against an allowlist. Its `fix` command (guided remediation) is experimental (verified: [OSV-Scanner](https://github.com/google/osv-scanner)). Use it for findings; let the agent write the version bump, with tests as the gate.
- **Malicious packages:** npmscan.com is a free, behavior-based web scanner for malicious packages, not a CVE scanner, made by one indie developer in November 2025 (verified: [Indie Hackers](https://www.indiehackers.com/product/npm-scan)). Learn from it, don't depend on it. Socket ($25/developer/month on Team) is the commercial reference for the same idea (verified, secondary: [Socket pricing](https://socket.dev/pricing)).
- **Shopify themes:** no lockfile. Theme Check, plus a scan of vendored JS files in `assets/` against known library versions, plus a list of app embeds (inferred).
- **Site security checks.** Passive checks are safe on any site: headers, TLS, cookie flags, mixed content, and missing SRI (inferred). Probing for exposed files (`/.env`, `/.git/HEAD`, source maps) sends requests that look like an attack, so run them only after site control is proven and the terms of service authorize them (inferred).

### 3.7 Platforms, previews, and deploy signals

| | Shopify theme in GitHub | Vercel / Netlify / Cloudflare Pages |
| --- | --- | --- |
| Production deploy | Merge to the branch connected to the live theme (verified, Shopify GitHub integration doc above) | Merge to the production branch (inferred) |
| "It's live" signal | **None found.** Hobbes polls the storefront after the merge (inferred) | GitHub deployment and `deployment_status` events: Vercel syncs deployment status to GitHub through the Deployments API (verified: [Vercel for GitHub](https://vercel.com/docs/git/vercel-for-github)) |
| Per-PR preview | **Hard.** Branches must be connected to themes by hand in the admin (inferred from the integration doc); the CLI can push an unpublished theme, but needs a Theme Access password from the owner (verified: [CI/CD](https://shopify.dev/docs/storefronts/themes/tools/cli/ci-cd)); and preview URLs can redirect under Lighthouse because `preview_theme_id` is stripped (verified, one community report: [thread](https://community.shopify.dev/t/automatically-generate-theme-preview-links/24376)) | **Free.** Every PR gets a preview URL and a deployment event (inferred) |
| Bot blocking | **High risk.** Since 2026-05-07 Shopify rate-limits unsigned bots more strictly and shows "verify your connection" pages (verified: [forum](https://community.shopify.dev/t/theme-dev-proxy-intermittently-returns-403-verify-your-connection-since-may-7-2026-bot-rate-limit-change/34440)). The fix is a crawler signature the merchant creates under Online Store → Preferences → Crawler access, sent as three HTTP headers (verified: [Shopify changelog](https://changelog.shopify.com/posts/authorize-custom-crawlers-and-tools-with-new-crawler-access-keys)). Third-party guides say signatures last at most 3 months and can't be renewed (unverified) | Depends on the host's firewall. Registering Hobbes as a Cloudflare signed agent with Web Bot Auth helps for sites behind Cloudflare (verified: [Cloudflare Web Bot Auth](https://developers.cloudflare.com/bots/concepts/bot/signed-agents/web-bot-auth/)) |
| Checker | Theme Check (Shopify CLI) | `tsc`, `eslint`, the framework build |

What follows (inferred):
- On Shopify, the first release measures production before and after the deploy, as Hazel does today. Preview before/after on Shopify is a stretch goal that needs the owner's Theme Access password.
- The crawler signature is also the cleanest **proof of control** on Shopify: only someone with admin access can create it.
- The **second platform should be Vercel-hosted Next.js or Astro sites**, because previews and deploy events come free and `tsc`/`eslint` are strong gates. Ask `/research-market` to size the market for both.
- **GitLab and Bitbucket**: not researched. Skip them until a paying customer asks.

### 3.8 Pricing and billing

Competitor price anchors (verified, but mostly from aggregators, which disagree; confirm with `/research-market`):
- DebugBear, performance monitoring: from about $49–$125/month ([SaaSworthy](https://www.saasworthy.com/product/debugbear/pricing), [Software Advice](https://www.softwareadvice.com/website-monitoring/debugbear-profile/)).
- Sentry, errors: Team from $26/month with 50K errors ([Sentry](https://sentry.io/pricing/)).
- Snyk, dependency scanning: Team at $25 per contributing developer per month, 5–10 developers ([Snyk](https://snyk.io/pricing/)).
- Socket: Team at $25 per developer per month (secondary, above).

Hobbes bundles all four jobs plus the fixes. A per-site subscription that's priced above any single tool and below their sum, with a fix allowance, fits both the costs in §1.2 and the goal's hypothesis (inferred).

[NOTE: refer to market research]

Stripe:
- Subscriptions plus usage meters cover "subscription + metered fixes". Stripe's newer pricing-plans API is in preview (verified: [pricing plans](https://docs.stripe.com/billing/subscriptions/usage-based/pricing-plans)). Use the stable meters API (inferred). I didn't find Stripe Billing's current fee percentage; check [stripe.com/pricing](https://stripe.com/pricing).
- **Merchant of record:** Stripe Managed Payments adds 3.5% per transaction on top of processing fees and handles global indirect tax (verified: [Stripe support](https://support.stripe.com/questions/managed-payments-pricing)). For a solo founder selling SaaS internationally, that's likely worth it over registering for sales tax and VAT yourself (inferred; Q9).

### 3.9 Context fields

The three Hazel files work (code), but the goal wants every field that doesn't change a plan cut. Proposed rule (inferred): keep a field only if a stage template reads it **and** a past Hazel plan would have changed without it. Cut the rest. A first audit against Hazel's cycles:
- **Required, detected:** URL, repo, platform, production branch, golden paths, build/test/check commands.
- **Optional, with defaults:** mission priorities (default: accessibility, SEO, performance), people and sign-off, brand constraints, "never touch" paths.
- **Read the three files against current Claude prompting guidance** (`/claude-api prompt-audit` does this) during the port, not now.

### 3.10 UX Swarm behind a login

- Playwright's own pattern is to log in once, save the storage state, and reuse it (verified: [Playwright auth](https://playwright.dev/docs/auth)). TOTP MFA can be automated with a stored seed (verified: [Checkly](https://checklyhq.com/docs/learn/playwright/authentication)). Treat storage-state files and seeds as passwords.
- Shopify's customer login and checkout sit behind hCaptcha and Cloudflare verification, and automated tests get stuck there (verified: [forum](https://community.shopify.dev/t/automated-e2e-tests-for-logged-in-checkout-and-customer-account-ui-extensions-get-stuck-on-hcaptcha-cloudflare-verification-whats-the-supported-approach/38209)). So for the beta: public golden paths only (home → collection → product → add to cart), stopping before checkout. Logged-in flows come after the beta.
- Encrypt stored credentials with a per-site key and keep the master key as a Workers secret (inferred).

[NOTE: good research]

---

## 4. The hardest parts

1. **Getting a clean measurement from a datacenter.** Shopify and Cloudflare-fronted sites block or rate-limit datacenter traffic by IP reputation and fingerprint (verified: [Checkly](https://www.checklyhq.com/blog/monitoring-shopify-store-playwright-checkly)). A blocked run produces a "verify your connection" page that Lighthouse happily scores. Hobbes must detect challenge pages and fail the run loudly instead of scoring them, as Hazel aborts instead of writing half a scorecard (code). Signed requests are the fix, and they need the merchant's action on Shopify.
2. **Stable scores.** Score noise on shared containers can swamp the effect of a small fix, and the before/after is the product's proof. A fixed instance type, median-of-N, versions pinned and recorded, and showing ranges rather than single numbers (inferred).
3. **Knowing when a deploy is live** on platforms with no deployment event, starting with Shopify. Hazel solved it with a human-applied label (code). Polling the storefront for a change in the served HTML after the merge is the likely answer, but needs a spike (inferred).
4. **Fix quality without a human gate.** The goal removes claude-setup's human gates (decided). The diff review, the platform checker, tests, and re-measurement replace them. Many Shopify themes have no tests at all (inferred, Hazel has none (code)), so the checker and re-measurement carry most of the weight. Keep patch PRs small.
5. **Porting claude-setup to run unattended.** The commands assume a developer answers questions and resolves notes (code). Every question needs a default, and every stage needs a machine-checkable "done", as the goal says. That rewrite of the templates is the core intellectual work.
6. **Multi-tenant security without RLS.** One missing site-ID check leaks a customer's findings. And a sandbox holding a repo token runs model-written code: scope the token to one repo, give it a short life, and limit egress (inferred).

## 5. Main risks

| Risk | Likelihood | Effect | Mitigation |
| --- | --- | --- | --- |
| Shopify tightens bot access further, or crawler signatures stay manual and expire every ~3 months | High | Scheduled analysis silently fails | Detect challenge pages; email the owner before a signature expires; apply to be a registered crawler if Shopify opens that (Q4) |
| Fix cost per PR is higher than estimated | Medium | Margins vanish on the fix allowance | Measure on Hazel first; cap tokens with task budgets; meter fixes beyond the allowance |
| Cloudflare Sandbox SDK 1.0 changes the API | High (announced) | Rework | Wrap sandbox calls in one module; or choose Managed Agents |
| Accessibility claims create liability | Medium | FTC or customer claims | Never say "compliant"; terms state that findings are signals, not legal advice |
| Lighthouse scores differ from PSI, and customers compare | High | "Your score is wrong" | Show the engine and version; link the PSI result as a cross-check; explain on the scorecard |
| A fix breaks a live store after a one-click deploy | Medium | Lost trust, lost sales | Re-measure after the deploy; one-click revert (decided); flag regressions automatically |
| Shopify merchants don't use GitHub | High (inferred) | Small market for a GitHub-only product | Target agencies and freelancers who already do; size it in `/research-market` (Q1) |
| The first release is too big | High | Late revenue | `/scope` should cut previews, UX Swarm, and the script to "fast follow" if the first paying customer doesn't need them |

---

## 6. Open questions for you

Each has my default, so nothing blocks on it.

- [ ] **Q1. Who is the first buyer?** Shopify merchants with themes in GitHub are rare (inferred); agencies and freelancers who manage several Shopify stores in GitHub are the likely buyer, and the account model already supports them (decided). *Default:* target agencies and freelancers first; run `/research-market` to confirm. [NOTE: trust market research]
- [ ] **Q2. Sign-in.** *Default:* GitHub sign-in through the Hobbes App, plus email codes for members without GitHub. Alternative: a hosted auth service (Clerk, WorkOS), which adds a provider. [NOTE: whatever makes for the simplest UX, DX, and AX]
- [ ] **Q3. Agent runtime.** *Default:* Agent SDK in a Cloudflare Sandbox. Do you want a one-day spike of Claude Managed Agents first? It removes the sandbox work but adds a beta dependency and ties the runtime to one model provider.  [NOTE: whatever makes for the simplest UX, DX, and AX]
- [ ] **Q4. Proof of site control.** Options: the Shopify crawler signature (Shopify only), a DNS TXT record, a meta tag or file Hobbes adds by PR, or the `<Hobbes />` beacon. *Default:* repo install plus a Hobbes PR that adds a verification file (proves both code and domain once deployed); crawler signature on Shopify.  [NOTE: whatever makes for the simplest UX, DX, and AX]
- [ ] **Q5. Scan before proof.** The goal shows a scorecard for any URL before setup. *Default:* allow one passive analysis (Lighthouse, headers, TLS) of any URL; run crawls, exposed-file probes, and schedules only after proof of control.  [NOTE: whatever makes for the simplest UX, DX, and AX]
- [ ] **Q6. "Nothing added to the repo."** The script tag, a verification file, and a Shopify theme's script snippet are all repo changes. *Default:* each arrives as a Hobbes PR the owner merges, so nothing is added by hand. Is that acceptable?  [NOTE: whatever makes for the simplest UX, DX, and AX]
- [ ] **Q7. Shopify previews.** *Default:* the first release measures production before and after deploy only; preview before/after on Shopify needs the owner's Theme Access password and comes later.  [NOTE: whatever makes for the simplest UX, DX, and AX]
- [ ] **Q8. Consent for `<Hobbes />`.** Does a cookieless, storage-free script need consent under the EU ePrivacy rules? I couldn't verify this. *Default:* design it to collect nothing personal, and ask a lawyer before the EU launch. [NOTE: good call out, keep it lightweight where a lawyer cannot scrutize it]
- [ ] **Q9. Merchant of record.** *Default:* Stripe Managed Payments (3.5% on top of processing) so you don't register for sales tax and VAT yourself. [NOTE: whatever makes for the simplest UX, DX, and AX]
- [ ] **Q10. Cost baseline.** May I re-run two Hazel cycles on Opus 5.5 with token logging, to replace the estimates in §1.2? It spends real API money (~$10–$40, inferred). [NOTE: no not yet]

## 7. What I didn't verify

- Lighthouse's license (assumed Apache-2.0) and whether its axe-core bundle is modified.
- Stripe Billing's fee percentage, and Cloudflare Workers' per-request price (I used ~$0.30 per million from memory).
- Whether Shopify accepts Web Bot Auth signatures from a third party's own registered keys, or only merchant-created ones.
- The 3-month maximum life of a Shopify crawler signature (third-party guides only).
- Accessibility-tool pricing (Siteimprove, AudioEye, accessiBe) and AI-fix competitors. `/research-market` should cover these.
- Whether Managed Agents environments can install the Shopify CLI and run the repo's own checks.

[NOTE: maybe resarch these?]
