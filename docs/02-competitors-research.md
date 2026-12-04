# Competitors Research

[NOTE: I want this to be as perfect as linear’s website or apple notes. Simple purpose, simple design, simple architecture, simple implementation.  Every decision should elevate the user experience (UX), the developer experience (DX), and agent experience (AX) at once, without breaking anything]

[NOTE: always think about what the competitors do well, what we can steal from the, what we can do better, apply to technical build and development thinking and to UX, DX, and AX design and flows.]

Researched 2026-12-03 against `01-goal.md`. No extra focus was given.

Labels:
- **(verified)**: read on the linked page on 2026-12-03.
- **(third-party)**: from a review site, forum, or aggregator, not the vendor. Treat as unconfirmed.
- **(inferred)**: my reading of the evidence, not stated by any source.

## Recommendation

**Build Hobbes as a PR bot for site quality, like Renovate is for dependencies, not as a monitoring dashboard or a runtime optimizer.** Every product here owns one piece of the loop. None I found owns all of it: measure the live site → group the findings → open a small PR that passes checks → measure the preview → deploy → re-measure. The full loop is the product. Each piece alone is commoditized or free.

[NOTE: I dig this idea, elts mvoe forward with this]

1. **The gap is real but narrow (inferred).** GitHub's accessibility scanner already goes scan → issue → Copilot PR, for free, but only for accessibility, with DIY setup and no before/after. Sentry Seer already goes runtime error → root cause → PR. DebugBear measures and writes prompts for your own agent, but fixes nothing. Hyperspeed and accessiBe "fix" sites with runtime injection, not source changes. I found no product that does the full measure → fix → preview → deploy loop (one extended search turned up only hand-run agent PRs). [NOTE: lean into our value adds over the competition]
2. **Copy from Renovate and Seer, which are proven:**
   - Grouped, scheduled PRs.
   - One persistent list of pending work, with checkboxes to trigger a fix.
   - A fixability score that decides what runs automatically.
   - Automation that can be capped at a chosen stage ("stop after root cause / plan / PR").
   - Capped auto-iteration on failing CI.
   - A handoff to the customer's own coding agent.
3. **Copy GitHub's accessibility-agent lessons into the fix pipeline.** They match `PROTOCOL.md` closely:
   - Two sub-agents at most (a read-only researcher and an implementer).
   - Fixed linear phases.
   - Templated outputs.
   - A complexity threshold above which the agent gives guidance and writes no code.
   - A list of UI patterns it never touches.
   - Their benchmark to beat: **68% of 3,535 PRs resolved**.
4. **Never claim compliance.** In 2025 the FTC fined accessiBe $1M and barred it from claiming that automation makes a site WCAG-compliant. GitHub says only 35 of 55 WCAG A/AA criteria can be automated. Hobbes's legal checks must stay "risk signals" (the goal already says this), and the marketing must say the same.
5. **Price against Shopify speed apps and per-contributor agent pricing, not against free bots.**
   - Hyperspeed charges $59 and $150/month. accessWidget charges $59–$479/month. Sentry Seer was $40 per active contributor and moves to usage credits on 2026-12-08.
   - Renovate and Dependabot are free, so dependency bumps can't be a headline feature. They can only be bundled.
   - This supports the goal's hypothesis: a per-site subscription plus metered fixes.
6. **Biggest open risk (inferred).** Hobbes needs the site's source in GitHub. Hyperspeed's buyers install it "with no coding" because most Shopify merchants don't keep their theme in git. The Shopify-first plan targets the slice of merchants who have a developer or agency. That slice is the agency/freelancer buyer the goal's account model already serves, which argues for selling to agencies first. `/scope` should test this before committing to merchants.

## Products compared

| Product | Loop piece it owns | Fixes in source? | Price (verified unless marked) |
| --- | --- | --- | --- |
| GitHub accessibility-scanner + Copilot | Scan → issue → agent PR (a11y only) | Yes, via Copilot | Free action (MIT); Copilot plan needed for PRs |
| Sentry Seer | Runtime error → root cause → PR | Yes | Team $29/mo + Seer ($40/contributor until 2026-12-08, then credits) |
| DebugBear | Lab + RUM + CrUX monitoring, recommendations | No (prompts for your agent) | Not verified; ~$49+/mo (third-party) |
| Hyperspeed (Shopify) | One-click speed optimization | Runtime/CDN + theme edits (unclear) | $59/mo, $150/mo + $1.50/1k pageviews |
| accessiBe | a11y overlay widget; accessFlow for devs | No (overlay) | accessWidget $59–$479/mo by traffic |
| Renovate / Dependabot | Dependency PR bot | Yes | Free hosted tiers |

### 1. GitHub accessibility-scanner (+ Copilot coding agent)

**What it is (verified, [README](https://github.com/github/accessibility-scanner)).** A GitHub Action (MIT, public preview, pinned `@v3`). It scans a list of URLs with axe (default) or `accesslint`, plus plugins, using Playwright. It files one GitHub issue per finding (or groups them by rule or rule+URL) and assigns each issue to the Copilot coding agent, which opens a PR. It reopens closed issues when a finding comes back, unless they carry `wontfix`. Login works through a username and password, or an `auth_context` of saved cookies and localStorage from a Playwright auth step. Setup needs a workflow file, a fine-grained PAT stored as a secret (the default `GITHUB_TOKEN` won't do), and Actions minutes.

**GitHub's internal accessibility agent (verified, [blog, 2026-05-15](https://github.blog/ai-and-ml/github-copilot/building-a-general-purpose-accessibility-agent-and-what-we-learned-in-the-process/)).** This is a separate, unreleased system.
- Results: 3,535 PRs reviewed, a 68% resolution rate.
- What worked: an orchestrator with only two sub-agents (a read-only reviewer/researcher and an implementer), fixed phases (research → code audit → structured output), template schemas, a complexity score that switches the agent to guidance-only mode, and no code generation for drag and drop, toasts, rich text editors, tree views, or data grids.
- What failed: one monolithic agent; vague "use best practices" instructions; the model's bias toward accessibility antipatterns; the agent "desperately wanting to produce content" (so they wrote anti-gaming rules); and token cost.
- Coverage: only 35 of 55 WCAG A/AA criteria can be checked deterministically.

**Does well:** free; lives where developers work; dedupes and reopens findings; supports logins; plugins.
**Copy:**
- Issue-per-finding dedupe, with a persistent "won't fix" state that survives re-scans.
- `auth_context` storage state for logged-in pages. This confirms the goal's UX Swarm login proposal.
- The two-agent, linear-phase, templated architecture and the high-risk-pattern exclusion list.
**Do better:**
- Setup: a PAT plus a workflow plus a Copilot plan versus one GitHub App install.
- Scope: accessibility only versus performance, SEO, security, and legal.
- Proof: no before/after measurement and no preview check versus a measured preview.
- Batching: one PR per issue versus grouped systems.
**Implications.**
- *Tech*: the a11y fix step alone will be commoditized by Copilot (inferred). Hobbes's value has to be in grouping, measurement, and proof.
- *UX*: show findings as cards with a "won't fix" action that persists.
- *DX*: zero files in the repo beats this action's setup.
- *AX*: adopt GitHub's phase order and exclusion list as standing rules in the fix agent's `CLAUDE.md`.

### 2. Sentry Seer (Autofix)

**What it is (verified, [Autofix docs](https://docs.sentry.io/product/ai-in-sentry/seer.md), [Seer budget](https://docs.sentry.io/pricing/quotas/manage-seer-budget), [pricing](https://sentry.io/pricing)).**
- Flow: root cause (streamed live, linked to code lines and telemetry; it can ask the user questions) → solution, which the user can edit (for example, "add regression tests") → code and diff → PR.
- After the PR: it pushes follow-up commits for failing CI, with capped attempts, and responds to `@sentry` PR comments (GitHub only).
- Automation: it runs on issues with ≥10 events in 14 days and a high enough ML "fixability" score. Projects cap it at "Stop after Root Cause / Plan / PR Drafted".
- Handoff: code generation can go to Claude Code, Cursor, or the Copilot cloud agent instead.
- Inputs: errors, stack traces, traces, logs, profiles, and the linked repos.
- Price: Team $29/mo, Business $89/mo. Seer is an add-on billed per active contributor (anyone with 2+ PRs on a Seer repo in a month; bots excluded); the docs' examples use $40 each. **On 2026-12-08 it moves to usage-based credits through a "Seer Wallet" with a daily spend limit.** Seer Code Review is being removed on the same date.

**Does well:** the error-to-PR bug path; the fixability gate; stage caps; CI iteration; agent handoff.
**Copy:**
- A fixability score that decides automatic versus on-request runs.
- An owner-set stop stage. This fits "never blocks on a human" while letting cautious owners stop at the plan.
- Capped CI-retry commits on Hobbes's own PRs.
- A wallet with a daily spend limit for metered fixes.
- A handoff option, which matches the ideation's "cards passed to their agent".
**Do better:**
- Seer needs the Sentry SDK and an existing error volume. Hobbes finds problems by measuring, with no traffic needed.
- Seer doesn't measure performance or quality before and after a fix.
**Implications.**
- *Tech*: the `<Hobbes />` runtime-error path competes directly with Sentry (inferred). Keep it as a feed for the bug path, not a full error tracker.
- *Pricing*: two big players (Sentry, Vercel) have moved agent work to usage credits in 2026, which supports metered fixes.
- *UX*: stream the root cause live, as the goal's live-progress plan already proposes.
- *AX*: the gated stages match claude-setup's research-bug → fix.

### 3. DebugBear

**What it is (verified, [homepage](https://www.debugbear.com)):**
- Scheduled Lighthouse lab tests, RUM, CrUX, and uptime.
- Recommendations, INP debugging, and automatic change alerts.
- "Experiments" that preview an optimization's effect without deploying.
- **"AI agent prompts" for Claude Code or Cursor.** No automated fixing.
**Price: not verified.** The pricing page renders in JavaScript and the fetch got no table. Third parties disagree: [Toolradar](https://toolradar.com/tools/debugbear/pricing) lists $79/$125; [GetApp](https://www.getapp.com/it-management-software/a/debugbear/) lists $125/$249/$899; reviews cite "from $49/mo" (third-party). DebugBear's own docs say billing is per pageview or test run ([billing docs](https://www.debugbear.com/docs/billing)).

**Does well:** credible measurement (lab, field, and CrUX together); diagnostics; experiments.
**Copy:**
- Lab and field side by side, each labeled. Hobbes v1 already does this.
- Experiments map onto Hobbes's preview before/after, which is stronger: a real PR, not a simulation.
- A prompt export per finding, as a free-tier hook.
**Do better:** DebugBear stops at "here's a prompt". Hobbes opens the PR and proves the result.
**Implications.**
- *Tech*: self-hosted Lighthouse plus RUM is a proven product shape at this price (inferred).
- *UX*: lead every dashboard with a next action, the gap that DebugBear's AI prompts are patching.
- *DX/AX*: a per-finding prompt export costs little and keeps users from feeling trapped. The ideation asks for exactly that.

### 4. Hyperspeed (Shopify App Store)

**What it is (verified, [App Store listing](https://apps.shopify.com/hyperspeed), [pricing](https://hyperspeed.me/pricing)):**
- Rated 4.8 from 175 reviews; listed since 2019.
- Essentials, $59/mo flat with a 7-day trial: image compression, JS deferral, lazy loading, critical CSS, minification, app optimization, preloading.
- Professional, $150/mo with 100k pageviews and $1.50 per 1k after: adds concierge setup, CLS and LCP optimizers, and JS restructuring.
- Requests theme and script-tag edit access. Serves minified JS "from a CDN cache".
- Pitch: "no coding". One merchant review reports mobile PSI going from about 30 to over 70 (third-party, single anecdote).

**Does well:** one-click install; no developer needed; monthly price merchants already accept; app-script deferral, which targets the real cause of slow Shopify stores (inferred).
**Copy:**
- The price band ($59–$150/mo) as the anchor for a Shopify site.
- "App optimization" as a finding class: third-party app embeds are often the worst offenders, and Hobbes's dependency checks already list app embeds.
**Do better:**
- Changes are reviewable source diffs, not opaque runtime rewrites.
- Hobbes adds no script cost of its own (the `<Hobbes />` script is optional).
- Every change has a measured before/after and a one-click revert.
**Implications.**
- *Market*: Hyperspeed sells to merchants with no developer and no git, a group Hobbes can't serve (inferred). Hobbes's Shopify buyer is the merchant's developer or agency.
- *UX*: Hobbes needs a demo moment as fast as "install and see your score rise". The goal's "enter a URL, see the scorecard" is that moment.

### 5. accessiBe (the anti-pattern)

**What it is (verified, [pricing](https://accessibe.com/pricing), [accessFlow pricing](https://accessibe.com/pricing/accessflow), [FTC final order, 2025-04-22](https://www.ftc.gov/news-events/news/press-releases/2025/04/ftc-approves-final-order-requiring-accessibe-pay-1-million)):**
- accessWidget is an overlay priced by traffic: Micro $59/mo (5k visits), Growth $179 (30k), Scale $479 (100k), Enterprise custom. Its own page says it "does not resolve every accessibility issue".
- accessFlow is a developer product with Essential, Professional, and Enterprise tiers by pages, domains, and users, sold through demos with no listed price.
- The FTC fined it $1M and barred it from claiming automation makes any site WCAG-compliant, or keeps it compliant, without evidence. It was also barred from disguising ads as independent reviews.

**Does well:** sells hard on legal fear, and makes the sale with one script tag.
**Copy:** traffic-based pricing as one axis to test. accessiBe also moved toward source-level fixes (accessFlow), a sign the market is heading Hobbes's way (inferred).
**Avoid:**
- Overlays and runtime "fixes" of any kind.
- Any wording like "compliant", "ADA-proof", or "lawsuit protection".
- Fake third-party reviews.
**Implications.**
- *Legal and marketing*: report "N automated checks passed; M criteria need manual review", using GitHub's 35-of-55 coverage figure as the honest framing.
- *UX*: show the manual-review list beside the automated score, so a perfect score never implies compliance.

### 6. Renovate (and Dependabot)

**What it is (verified, [Renovate docs](https://docs.renovatebot.com/), [Mend-hosted overview](https://docs.renovatebot.com/mend-hosted/overview/), [Dependabot security updates](https://docs.github.com/en/code-security/dependabot/dependabot-security-updates/about-dependabot-security-updates), [GitHub pricing](https://github.com/pricing)).**
- **Renovate** (AGPL-3.0, docs at v45.14.1):
  - Onboarding: install the GitHub App, then merge an onboarding PR that adds `renovate.json`. Renovate does nothing until that PR is merged.
  - The Dependency Dashboard is an issue listing pending, open, and ignored updates, with checkboxes to trigger any of them.
  - PRs are one per dependency by default; `groupName` batches them. Schedules use cron with hour granularity and an IANA timezone.
  - Automerge waits for required tests. Merge Confidence badges (age, adoption, passing, confidence) are built from data across Mend users.
  - The hosted Community Cloud is free for unlimited repos: 1 job at a time, runs every 4 hours, 30-minute timeout.
- **Dependabot** is free on GitHub's Free plan for security and version updates, configured with `dependabot.yml`. Security-update PRs bump to the minimum patched version. Groups never mix ecosystems or mix security with version updates. It stops itself when maintainers ignore its PRs.

**Does well:** the PR bot pattern developers already trust; batching and schedules; confidence data; free.
**Copy:**
- The dashboard-with-checkboxes, as the hobbes.com Findings screen: tick findings, and Hobbes fixes them as one grouped PR. The ideation describes exactly this.
- Confidence badges on each PR, made from Hobbes's own data: the measured preview before/after plus check status.
- Schedules with timezones (Hobbes v1 already pins a timezone).
- Self-pausing when PRs go ignored.
**Do better / differ:**
- The onboarding PR conflicts with the goal's "nothing added to the repo". Hobbes's first PR should be a real fix, not config.
- Dependency bumps are free elsewhere, so Hobbes should run them only as part of a grouped system fix, not sell them as a feature.
**Implications.**
- *Tech*: Renovate's AGPL means copying its code into closed hosted Hobbes would require publishing Hobbes's source (inferred; confirm with counsel). Use OSV data directly for dependency checks instead. Hobbes also needs a job-concurrency and timeout model per plan tier, as the Mend tiers have.
- *DX*: the "bot that opens small PRs" mental model is already familiar, so position Hobbes in its terms.

### Also seen

- **Vercel Agent** ([pricing docs](https://vercel.com/docs/agent/pricing), [changelog](https://vercel.com/changelog/vercel-agent-has-updated-pricing)). Code review and incident investigations, with token pass-through plus a fee. Observability Plus includes 10 investigations per cycle. Since 2026-06-30 there is no separate wallet to pre-load (verified from search excerpts; the page itself wasn't fetched). A forum post reports surprise charges ([community](https://community.vercel.com/t/beta-vercel-agent-code-reviews-auto-billed-me-on-demand-charges-621-19/51433)) (third-party). **Lesson: metered agent pricing needs hard caps the user sets.**
- **Lighthouse "Agentic Browsing" category** ([Chrome docs](https://developer.chrome.com/docs/lighthouse/agentic-browsing), [DebugBear write-up](https://www.debugbear.com/blog/lighthouse-agentic-browsing)). An experimental, unscored pass/fail category (Lighthouse 13.3, May 2026; needs Chrome 150+) that checks accessibility-tree structure, layout shifts, WebMCP, and `llms.txt`. A cheap, current finding class for Hobbes's scorecard ("is your site usable by AI agents?"), once it stabilizes.
- **Hand-run agent PRs** ([example: Devin](https://github.com/adotak/vitadrive/pull/29), [example: Claude](https://github.com/M-anil111/seat-outlet/pull/87)). Developers already ask coding agents to "fix the Lighthouse findings", with good results. This is Hobbes's real substitute: a developer with Claude Code and an afternoon (inferred).

## What this means for the build

**Technical**
- Keep measurement Hobbes-owned. It is the part no fix-only competitor has, and the before/after proof depends on it. [NOTE: this is a strong finding]
- Pipeline shape: fixability gate → research (read-only) → plan → implement → checks → capped CI retry → PR. Include a high-risk pattern exclusion list and a complexity threshold that switches to guidance-only mode. [NOTE: this is a strong finding]
- Findings need stable IDs, dedupe, reopen-on-regression, and a persistent dismissed state.
- Metered fixes need a wallet or allowance with a hard spend cap set by the user.
- Use `auth_context`-style storage state for logged-in pages, in both scans and UX Swarm.

**UX**
- URL → scorecard first, as fast as Hyperspeed's install moment. [NOTE: great goal]
- A findings list with checkboxes, plus "Fix selected" and "Won't fix".
- An optional stop stage per site (root cause / plan / PR), defaulting to PR.
- Show automated coverage beside the manual-review list. Never say "compliant". [NOTE: NEVER SAY COMPLIANT]

**DX**
- One App install, nothing added to the repo. Grouped, small PRs with a confidence block (preview before/after, checks passed).
- A prompt export per finding for teams that want to use their own agent.
- Self-pause when PRs go unmerged.

**AX**
- Two sub-agents at most, fixed phase order, templated outputs, anti-gaming rules, and an explicit list of patterns the agent never touches.
- Feed the agent the curated, already-fixed findings from the Hazel cycles, GitHub's "strongest asset".

## Verified vs inferred

**Verified** (on the linked pages, 2026-12-03):
- Each product's features and prices listed above, except DebugBear's prices.
- The FTC order terms.
- GitHub's 68% / 3,535 PRs and the 35-of-55 WCAG figure.
- Seer's move to credits on 2026-12-08.
- The Renovate and Dependabot free tiers.
- The Lighthouse Agentic Browsing category.

**Not verified:**
- DebugBear's prices.
- Whether Hyperspeed edits theme files or works purely at runtime.
- Vercel Agent figures beyond the search excerpts.
- The price of the Copilot plan the scanner needs.

**Inferred** (my reading, no source states it):
- That no product does the full loop. This rests on searches, and absence is hard to prove.
- That most Shopify merchants don't keep themes in git.
- That the a11y fix step will be commoditized.
- That AGPL rules out reusing Renovate code.
- That agencies are the better first buyer.

## Scratch: competing hypotheses

| # | Hypothesis | Confidence | What would change it |
| --- | --- | --- | --- |
| H1 | Hobbes wins as a PR-first site-quality bot (the Renovate model) whose moat is measured proof, not the fix itself | 60% | A competitor shipping measure → fix → preview before/after (watch GitHub's scanner adding Lighthouse, or DebugBear adding fix PRs) lowers it. Pilot owners merging most Hobbes PRs untouched raises it |
| H2 | The first buyer is agencies and freelancers with several dev-owned sites, not individual merchants | 50% | Data on how many Shopify stores use the GitHub theme integration. Interviews with 5 agencies on whether they'd pay per site |
| H3 | Shopify merchants via the App Store, competing with Hyperspeed head-on | 25% | Falls further if few merchants have a git-connected theme. Rises if Hobbes can edit themes through the Shopify API without GitHub |
| H4 | Per-site subscription in the $49–$150 band plus metered fixes with a capped wallet | 50% | Real per-fix cost from the Hazel cycles. If one fix costs more than ~$10 in tokens, the allowance has to shrink or the price has to rise |
| H5 | A per-finding prompt export (DebugBear-style) is table stakes and doesn't cannibalize Hobbes fixes | 45% | Free users who export prompts and never upgrade, versus exports that lead to paid fixes |
| H6 | The `<Hobbes />` error feed should stay a bug-path input, not grow into a Sentry competitor | 70% | Customers asking to drop Sentry for Hobbes |
| H7 | Lighthouse Agentic Browsing becomes a selling point ("agent-ready site") in 2027 | 30% | Whether the category leaves experimental status and PSI adopts it |

[NOTE: further scrutizine the confidence intervals]
