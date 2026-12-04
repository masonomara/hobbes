# Competitors Research

Researched 2026-12-03 against `01-goal.md`. No extra focus was given.

The bar for every idea below is Linear's website and Apple Notes: simple purpose, simple design, simple architecture, simple implementation. An idea stays only if it improves UX, DX, and AX at once without breaking anything (`01-goal.md`, Experience Principles). Every competitor is read the same way: what it does well, what Hobbes should steal, where Hobbes does better, and what that means for the technical build and for UX, DX, and AX. The Simplicity filter section applies the bar to every stolen idea.

Labels:
- **(verified)**: read on the linked page on 2026-12-03.
- **(third-party)**: from a review site, forum, or aggregator, not the vendor. Treat as unconfirmed.
- **(inferred)**: my reading of the evidence, not stated by any source.
- **(decided)**: you decided it in your notes on this doc, 2026-12-03.

## Recommendation

**Build Hobbes as a PR bot for site quality, like Renovate is for dependencies, not as a monitoring dashboard or a runtime optimizer (decided).** Every product here owns one piece of the loop. None I found owns all of it: measure the live site → group the findings → open a small PR that passes checks → measure the preview → deploy → re-measure. The full loop is the product. Each piece alone is commoditized or free.

The pitch in one line (proposed): **Hobbes finds what's wrong with your site, fixes it in a PR, and proves the fix with numbers before you deploy.**

1. **Lead with what only Hobbes does.** See Where Hobbes wins below. The gap is real, and narrower than the first pass found (inferred):
   - GitHub's accessibility scanner already goes scan → issue → Copilot PR, for free. It covers accessibility only, needs DIY setup, and measures nothing before or after.
   - Sentry Seer already goes runtime error → root cause → PR.
   - DebugBear measures and writes prompts for your own agent, but fixes nothing.
   - Hyperspeed and accessiBe "fix" sites with runtime injection, not source changes.
   - **Single-domain measure → fix → re-check loops already exist** (section 7):
     - Seology (SEO): fixes as PRs or direct Shopify edits, then re-scans. $0–$99/mo.
     - Accessibility Audit & Code Fix (accessibility, Shopify): fixes to a duplicate theme or as PRs, with one-click revert. $0–$149/mo.
     - Agent Sean (SEO): open source and self-hosted, with snapshot → apply → verify → revert.
     - ramp-ally (accessibility): keeps only the changes a re-run of axe confirms. It's still a skeleton.
   - What none of them does: measure a **preview** before deploy, or cover performance, accessibility, SEO, security, and dependencies in **one** loop. That narrower claim still holds. It rests on searches, and absence is hard to prove.
2. **Keep measurement Hobbes-owned.** It's the one part no fix-only competitor has, and every before/after proof depends on it. Copilot, Seer, and hand-run agents can all write a fix. None of them can show the fix worked on the live site. This extends the goal's "Hobbes-owned tools first" (decided).
3. **Use one fix pipeline, borrowed from Seer and from GitHub's accessibility-agent lessons:**
   - The order: fixability gate → research (read-only) → plan → implement → checks → capped CI retry → PR.
   - At most two sub-agents: a read-only researcher and an implementer.
   - Fixed phases with templated outputs.
   - A complexity threshold above which the agent writes a guidance card and no code.
   - A list of UI patterns the agent never touches.
   - The benchmark to beat: GitHub's **68% of 3,535 PRs resolved**.
   - This is `PROTOCOL.md`'s research → plan → build → diff-review, with the human gates replaced by checks.
4. **Steal the PR-bot habits developers already trust from Renovate.**
   - Grouped PRs.
   - One persistent list of findings with "Fix selected" and "Won't fix".
   - A confidence block on every PR.
   - Self-pausing when PRs go ignored.
   - A prompt export per finding for teams that want to use their own agent.
5. **Never say "compliant."** This is a hard rule for the UI, PR text, reports, emails, marketing, and the agent's own output.
   - In 2025 the FTC fined accessiBe $1M and barred it from claiming automation makes a site WCAG-compliant.
   - GitHub says only 35 of 55 WCAG A/AA criteria can be automated.
   - Hobbes reports risk signals and check results, never a compliance status. See the wording rules under accessiBe.
6. **URL → scorecard in under 60 seconds (proposed target).** That's Hobbes's answer to Hyperspeed's "install and see your score rise". A URL is the whole signup, and the first scorecard shows before any repo access. Research must confirm one Lighthouse run plus a light crawl fits in the time (see Open checks).
7. **Price against Shopify speed apps and per-contributor agent pricing, not against free bots.**
   - Hyperspeed charges $59 and $150/month. accessWidget charges $59–$479/month. Sentry Seer was $40 per active contributor and moves to usage credits on 2026-12-08.
   - The single-domain fix agents land in the same band: Accessibility Audit & Code Fix charges $49–$149/month, and Seology $29–$99/month with a free plan that includes 200 fixes/month.
   - Renovate and Dependabot are free, so dependency bumps can't be a headline feature. They can only be bundled into system fixes.
   - This supports the goal's hypothesis: a per-site subscription with a monthly fix allowance.
8. **Biggest open risk (inferred): Hobbes needs the site's source in GitHub.** Hyperspeed's buyers install it "with no coding" because most Shopify merchants don't keep their theme in git. A Shopify-first plan reaches only merchants with a developer or agency, which is the agency/freelancer buyer the goal's account model already serves. `/scope` should test this before committing to merchants.
   - **The no-GitHub route is a `/scope` question, not a research recommendation.** Seology and Accessibility Audit & Code Fix show that a Shopify app can reach merchants without GitHub: one edits store fields through Shopify's API, the other writes fixes to a duplicate theme. Hobbes could do the same, but that conflicts with the decided GitHub App model (`01-goal.md`). `/scope` decides whether a Shopify-app path belongs anywhere on the timeline (see Open checks and H3).

## Where Hobbes wins

Each value add is named against the competitor it beats. Marketing and the onboarding flow should lead with the first four.

| Value add | Beats | Why it holds |
| --- | --- | --- |
| **Proof before deploy**: every PR carries a measured before/after from its preview | Copilot + scanner, Seer, hand-run agents, Seology, Accessibility Audit & Code Fix | None of them measure the live result before deploy. Seology re-scans only after publishing, and the Shopify app tracks a score over time. Hobbes's measurement and preview step are the edge (H1b tests how long it lasts) |
| **Fixes in source, reviewable** | Hyperspeed, accessiBe overlays | Their changes are opaque runtime rewrites. Hobbes's are diffs in the repo the developer already owns. One-click revert is **not** unique: Accessibility Audit & Code Fix, Seology (Shopify edits, 90 days), and Agent Sean all have it, so it's expected, not a selling point |
| **One install, zero files in the repo** | GitHub scanner (PAT + workflow + Copilot plan), Renovate (onboarding PR + config), Agent Sean (self-hosted daemon plus your own LLM key), Hobbes v1 (manual wiring) | The first thing Hobbes puts in the repo is a real fix |
| **Every quality domain under one bar**: performance, accessibility, SEO, security, dependencies, legal risk signals | DebugBear (performance), scanner, accessiBe, and Accessibility Audit & Code Fix (accessibility), Seology and Agent Sean (SEO), Renovate (dependencies), Seer (errors) | A customer replaces several single-domain tools and gets one scorecard. Breadth is now the clearest gap, since single-domain fix loops already exist |
| **Grouped system fixes, not one PR per issue** | Scanner (one issue per finding), Renovate (one PR per dependency by default), Seology (one PR per file) | Fewer, larger, coherent PRs; the plan stage groups findings into systems by leverage |
| **No traffic needed** | Seer (needs error volume), RUM tools (need visitors) | Lab measurement finds problems on day one. `<Hobbes />` field data is extra, not required |
| **Honest coverage** | accessiBe | The score shows automated coverage beside a manual-review list, so customers trust it and Hobbes carries no FTC risk |
| **Codebase memory across jobs** (inferred) | Hand-run agents, which start cold every time | Server-side research docs are reused and refreshed per commit (`01-goal.md`, Agent Process) |

## Products compared

| Product | Loop piece it owns | Fixes in source? | Price (verified unless marked) |
| --- | --- | --- | --- |
| GitHub accessibility-scanner + Copilot | Scan → issue → agent PR (a11y only) | Yes, via Copilot | Free action (MIT); Copilot plan needed for PRs |
| Sentry Seer | Runtime error → root cause → PR | Yes | Team $29/mo + Seer ($40/contributor until 2026-12-08, then credits) |
| DebugBear | Lab + RUM + CrUX monitoring, recommendations | No (prompts for your agent) | Not verified; ~$49+/mo (third-party) |
| Hyperspeed (Shopify) | One-click speed optimization | Runtime/CDN + theme edits (unclear) | $59/mo, $150/mo + $1.50/1k pageviews |
| accessiBe | a11y overlay widget; accessFlow for devs | No (overlay) | accessWidget $59–$479/mo by traffic |
| Renovate / Dependabot | Dependency PR bot | Yes | Free hosted tiers |
| Seology | SEO audit → fix → re-scan | Yes (PR), or direct Shopify field edits | Free, $29/mo, $99/mo |
| Accessibility Audit & Code Fix (Shopify) | a11y audit → fix → score tracking | Yes (duplicate theme, PR on $99+, or patch) | Free, $49, $99, $149/mo |
| Agent Sean | SEO audit → fix → verify → revert, self-hosted | Yes (PR, or CMS APIs) | AGPL core; Cloud $9/mo, Team $14.99/seat |
| ramp-ally | a11y scan → fix → axe re-check → PR | Planned (skeleton) | Free (MIT) |

### 1. GitHub accessibility-scanner (+ Copilot coding agent)

**What it is (verified, [README](https://github.com/github/accessibility-scanner)).**
- A GitHub Action, MIT-licensed, in public preview, pinned at `@v3`.
- Scans a list of URLs with axe (the default) or `accesslint`, plus plugins, using Playwright.
- Files one GitHub issue per finding, or groups them by rule or by rule+URL, and assigns each issue to the Copilot coding agent, which opens a PR.
- Reopens a closed issue when its finding comes back, unless the issue carries `wontfix`.
- Logs in with a username and password, or with an `auth_context` of saved cookies and localStorage from a Playwright auth step.
- Setup: a workflow file, a fine-grained PAT stored as a secret (the default `GITHUB_TOKEN` won't do), and Actions minutes.

**GitHub's internal accessibility agent (verified, [blog, 2026-05-15](https://github.blog/ai-and-ml/github-copilot/building-a-general-purpose-accessibility-agent-and-what-we-learned-in-the-process/)).** This is a separate, unreleased system.
- Results: 3,535 PRs reviewed, a 68% resolution rate.
- What worked:
  - an orchestrator with only two sub-agents: a read-only reviewer/researcher and an implementer;
  - fixed phases: research → code audit → structured output;
  - template schemas for outputs;
  - a complexity score that switches the agent to guidance-only mode;
  - no code generation for drag and drop, toasts, rich text editors, tree views, or data grids.
- What failed:
  - one monolithic agent;
  - vague "use best practices" instructions;
  - the model's bias toward accessibility antipatterns;
  - the agent "desperately wanting to produce content", which they countered with anti-gaming rules;
  - token cost.
- Coverage: only 35 of 55 WCAG A/AA criteria can be checked deterministically.

**Does well:** free; lives where developers work; dedupes and reopens findings; supports logins; plugins.

**Steal:**
- Issue-per-finding dedupe, with a persistent "won't fix" state that survives re-scans.
- `auth_context` storage state for logged-in pages. This confirms the goal's UX Swarm login proposal.
- The two-agent, linear-phase, templated architecture and the high-risk-pattern exclusion list.

**Do better:**
- Setup: one GitHub App install instead of a PAT, a workflow, and a Copilot plan.
- Scope: performance, SEO, security, and legal risk signals, not accessibility alone.
- Proof: a measured preview before/after instead of none.
- Batching: grouped systems instead of one PR per issue.

**Implications.**
- *Tech*: Copilot will commoditize the accessibility fix step on its own (inferred). Hobbes's value has to live in grouping, measurement, and proof.
- *UX*: findings show as cards with a "won't fix" action that persists.
- *DX*: zero files in the repo beats this action's setup.
- *AX*: GitHub's phase order and exclusion list become standing rules in the fix agent's `CLAUDE.md`.

### 2. Sentry Seer (Autofix)

**What it is (verified, [Autofix docs](https://docs.sentry.io/product/ai-in-sentry/seer.md), [Seer budget](https://docs.sentry.io/pricing/quotas/manage-seer-budget), [pricing](https://sentry.io/pricing)).**
- Flow:
  1. Root cause, streamed live and linked to code lines and telemetry. Seer can ask the user questions.
  2. A solution the user can edit, for example "add regression tests".
  3. Code and a diff.
  4. A PR.
- After the PR, it pushes follow-up commits for failing CI, with capped attempts, and responds to `@sentry` PR comments (GitHub only).
- Automation: runs on its own for issues with ≥10 events in 14 days and a high enough ML "fixability" score. Projects can cap it at "Stop after Root Cause / Plan / PR Drafted".
- Handoff: code generation can go to Claude Code, Cursor, or the Copilot cloud agent instead.
- Inputs: errors, stack traces, traces, logs, profiles, and the linked repos.
- Price:
  - Sentry Team is $29/mo; Business is $89/mo.
  - Seer is an add-on billed per active contributor: anyone with 2+ PRs on a Seer repo in a month, bots excluded. The docs' examples use $40 each.
  - **On 2026-12-08 it moves to usage-based credits, through a "Seer Wallet" with a daily spend limit.**
  - Seer Code Review is removed on the same date.

**Does well:** the error-to-PR bug path; the fixability gate; capped CI iteration; agent handoff.

**Steal:**
- A fixability score that decides which findings Hobbes fixes on its own and which get a guidance card.
- Capped CI-retry commits on Hobbes's own PRs.
- A handoff option, which matches the ideation's "cards passed to their agent".

**Do better:**
- Seer needs the Sentry SDK and an existing error volume. Hobbes finds problems by measuring, with no traffic needed.
- Seer doesn't measure performance or quality before and after a fix.
- Seer's stop-stage setting and spend wallet are settings to learn. Hobbes stops at the PR by design and bills against a plain allowance (see Simplicity filter).

**Implications.**
- *Tech*: the `<Hobbes />` runtime-error path overlaps with Sentry (inferred). Keep it as an input to the bug path, not a full error tracker.
- *Pricing*: two big players, Sentry and Vercel, moved agent work to usage credits in 2026. That supports metering fixes, but behind an allowance, not a wallet.
- *UX*: stream the root cause live, as the goal's live-progress plan already proposes.
- *DX*: the capped CI retry means a developer rarely sees a red Hobbes PR.
- *AX*: Seer's stages match claude-setup's research-bug → fix.

### 3. DebugBear

**What it is (verified, [homepage](https://www.debugbear.com)):**
- Scheduled Lighthouse lab tests, RUM, CrUX, and uptime checks.
- Recommendations, INP debugging, and automatic change alerts.
- "Experiments" that preview an optimization's effect without deploying.
- **"AI agent prompts" for Claude Code or Cursor.** No automated fixing.

**Price: not verified.**
- The pricing page renders in JavaScript, and the fetch got no table.
- Third parties disagree:
  - [Toolradar](https://toolradar.com/tools/debugbear/pricing) lists $79/$125.
  - [GetApp](https://www.getapp.com/it-management-software/a/debugbear/) lists $125/$249/$899.
  - Reviews cite "from $49/mo" (third-party).
- DebugBear's own docs say billing is per pageview or test run ([billing docs](https://www.debugbear.com/docs/billing)).

**Does well:** credible measurement, with lab, field, and CrUX together; diagnostics; experiments.

**Steal:**
- Lab and field data side by side, each labeled. Hobbes v1 already does this.
- A prompt export per finding.
- Experiments map onto Hobbes's preview before/after, which is stronger: a real PR, not a simulation.

**Do better:** DebugBear stops at "here's a prompt". Hobbes opens the PR and proves the result.

**Implications.**
- *Tech*: self-hosted Lighthouse plus RUM is a proven product shape at this price (inferred).
- *UX*: every dashboard screen leads with a next action. DebugBear's AI prompts are a patch for not having one.
- *DX*: a prompt export keeps users from feeling trapped, as the ideation asks.
- *AX*: one templated finding format serves both Hobbes's own fix agent and the customer's agent. One format with two readers is simpler than two formats.

### 4. Hyperspeed (Shopify App Store)

**What it is (verified, [App Store listing](https://apps.shopify.com/hyperspeed), [pricing](https://hyperspeed.me/pricing)):**
- Rated 4.8 from 175 reviews; listed since 2019.
- Essentials: $59/mo flat, with a 7-day trial. Includes image compression, JS deferral, lazy loading, critical CSS, minification, app optimization, and preloading.
- Professional: $150/mo, with 100k pageviews included and $1.50 per 1k after. Adds concierge setup, CLS and LCP optimizers, and JS restructuring.
- Requests theme and script-tag edit access. Serves minified JS "from a CDN cache".
- Pitch: "no coding". One merchant review reports mobile PSI going from about 30 to over 70 (third-party, single anecdote).

**Does well:** one-click install; no developer needed; a monthly price merchants already accept; deferring app scripts, which targets the main cause of slow Shopify stores (inferred).

**Steal:**
- The $59–$150/mo price band as the anchor for a Shopify site.
- "App optimization" as a finding class. Third-party app embeds are often the worst offenders, and Hobbes's dependency checks already list app embeds.
- The speed of the first win (see Recommendation 6).

**Do better:**
- Changes are reviewable source diffs, not opaque runtime rewrites.
- Hobbes adds no script cost of its own; the `<Hobbes />` script is optional.
- Every change has a measured before/after and a one-click revert.

**Implications.**
- *Market*: Hyperspeed sells to merchants with no developer and no git, a group Hobbes can't serve (inferred). Hobbes's Shopify buyer is the merchant's developer or agency.
- *Tech*: app-embed fixes mean edits to Liquid theme source. The Hazel cycles are the first examples to mine (inferred).
- *UX*: the URL → scorecard moment has to feel as fast as an app install.
- *DX*: a diff the developer can read beats a black box they can't debug.
- *AX*: the fix agent needs Shopify-specific rules for app embeds and theme sections (inferred).

### 5. accessiBe (the anti-pattern)

**What it is (verified, [pricing](https://accessibe.com/pricing), [accessFlow pricing](https://accessibe.com/pricing/accessflow), [FTC final order, 2025-04-22](https://www.ftc.gov/news-events/news/press-releases/2025/04/ftc-approves-final-order-requiring-accessibe-pay-1-million)):**
- accessWidget is an overlay priced by traffic: Micro $59/mo (5k visits), Growth $179 (30k), Scale $479 (100k), and Enterprise at a custom price. Its own page says it "does not resolve every accessibility issue".
- accessFlow is a developer product with Essential, Professional, and Enterprise tiers by pages, domains, and users. It is sold through demos with no listed price.
- The FTC fined it $1M and barred it from claiming, without evidence, that automation makes any site WCAG-compliant or keeps it compliant. It was also barred from disguising ads as independent reviews.

**Does well:** sells hard on legal fear, and makes the sale with one script tag.

**Steal:** nothing from the product. The market signal is that accessiBe itself moved toward source-level fixes with accessFlow, which points the way Hobbes is already going (inferred).

**Avoid:**
- Overlays and runtime "fixes" of any kind.
- Compliance claims of any kind.
- Fake third-party reviews.

**Wording rules (now in `01-goal.md` Business Rules, decided):**
- Never use: "compliant", "compliance" as a status, "ADA-proof", "WCAG-certified", "lawsuit protection", "guaranteed", "legally safe".
- Use instead: "N automated checks passed", "M criteria need manual review", "risk signal", "no automated failures found".
- The rule covers the dashboard, PR titles and bodies, reports, emails, marketing, and every agent output.

**Implications.**
- *Tech*: `<Hobbes />` never changes the page it runs on. It only measures, so it can never become an overlay (inferred).
- *UX*: the manual-review list sits beside the automated score, so a perfect score never implies compliance.
- *DX*: no third-party widget runs on the customer's site.
- *AX*: the banned words go into the fix agent's standing rules, and a deterministic check scans every PR body and report for them before publishing.

### 6. Renovate (and Dependabot)

**What it is (verified, [Renovate docs](https://docs.renovatebot.com/), [Mend-hosted overview](https://docs.renovatebot.com/mend-hosted/overview/), [Dependabot security updates](https://docs.github.com/en/code-security/dependabot/dependabot-security-updates/about-dependabot-security-updates), [GitHub pricing](https://github.com/pricing)).**
- **Renovate** (AGPL-3.0; docs at v45.14.1):
  - Onboarding: install the GitHub App, then merge an onboarding PR that adds `renovate.json`. Renovate does nothing until that PR is merged.
  - The Dependency Dashboard is an issue listing pending, open, and ignored updates, with checkboxes to trigger any of them.
  - PRs are one per dependency by default; `groupName` batches them. Schedules use cron with hour granularity and an IANA timezone.
  - Automerge waits for required tests. Merge Confidence badges (age, adoption, passing, confidence) are built from data across Mend users.
  - The hosted Community Cloud is free for unlimited repos, with 1 job at a time, a run every 4 hours, and a 30-minute timeout.
- **Dependabot**:
  - Free on GitHub's Free plan for security and version updates, configured with `dependabot.yml`.
  - Security-update PRs bump to the minimum patched version.
  - Groups never mix ecosystems, or security updates with version updates.
  - It stops itself when maintainers ignore its PRs.

**Does well:** the PR-bot pattern developers already trust; batching; confidence data; free.

**Steal:**
- The dashboard with checkboxes, as the hobbes.com Findings screen: tick findings, and Hobbes fixes them as one grouped PR. The ideation describes exactly this.
- A confidence block on each PR, built from Hobbes's own data: the preview's measured before/after plus check status.
- Self-pausing when PRs go ignored.

**Do better:**
- No onboarding PR. It conflicts with "nothing added to the repo", so Hobbes's first PR is a real fix, not config.
- Dependency bumps are free elsewhere, so Hobbes runs them only inside a grouped system fix and doesn't sell them as a feature.
- No cron or config file for the customer. The plan sets the cadence.

**Implications.**
- *Tech*:
  - Renovate's AGPL means copying its code into closed, hosted Hobbes would force Hobbes to publish its source (inferred; confirm with counsel). Use OSV data directly for dependency checks instead.
  - Hobbes needs a job-concurrency and timeout model per plan tier, as Mend's tiers have.
- *UX*: one list of findings, each with a state (open, fixing, in PR, fixed, won't fix).
- *DX*: the "bot that opens small PRs" mental model is already familiar, so position Hobbes in those terms.
- *AX*: one system per job keeps each agent run small and its context focused.

### 7. Single-domain fix agents (Seology, Accessibility Audit & Code Fix, Agent Sean, ramp-ally)

`02-research.md` §3.8 found these four. Each runs a measure → fix → re-check loop for one domain, which makes them the closest products to Hobbes.

**Seology (verified, [automatic fixes](https://seology.ai/features/automatic-fixes), [pricing](https://seology.ai/pricing), [homepage](https://seology.ai/)):**
- Audits any public URL with no account. It also scans a connected GitHub repo (up to 50 files, Next.js-oriented) or a Shopify store.
- PR fixes:
  - Covers titles and metadata exports, meta descriptions, image alt text, Open Graph tags, JSON-LD, robots.txt and sitemap lines, and `poweredByHeader`.
  - Opens one branch, one file, and one commit per fix. "Fix all" opens one PR per file. Seology never merges.
  - If the AI returns an unchanged or unreadable file, no PR opens.
- Shopify fixes: writes SEO fields directly through OAuth, with 90 days of undo. Three modes: Plan (approve a batch), Approve (each fix), and Automatic.
- WordPress is audit-only.
- "Re-scan pages on demand to verify fixes and spot regressions." It's honest about limits: "score changes do not prove ranking gains"; rankings "are not guaranteed".
- Price:
  - Starter: free, with 1 Shopify store, 200 fixes/mo, and 30 AI actions/mo.
  - Growth: $29/mo, with 3 stores and 3,000 fixes.
  - Scale: $99/mo, with 10 stores, 15,000 fixes, and white-label.
- Unclear: whether Starter can open GitHub PRs, and whether "AI actions" and "AI credits" are the same thing.

**Accessibility Audit & Code Fix (verified, [Shopify App Store](https://apps.shopify.com/accessify-ada-audit)):**
- From accessify.app. Launched 2026-05-12. Rated 5.0 from 4 reviews.
- Two audits: one of the theme's Liquid and CSS, and one of the rendered pages "in a real browser". Each finding comes with its file, line, and snippet. The engine isn't named; the listing says only "45+ WCAG rule audit".
- Three ways to deliver a fix, "so your live theme is never edited":
  - a duplicate theme, with one-click revert;
  - a GitHub PR, on the Advanced and Enterprise plans only;
  - a copy-paste patch, on the free plan.
- Scheduled monitoring, email alerts, and score tracking. It doesn't describe a before/after for each fix.
- Price, in credits:
  - Free: 10 credits.
  - Standard: $49/mo, 100 credits.
  - Advanced: $99/mo, 400 credits, adds PRs.
  - Enterprise: $149/mo, 1,200 credits.
- **Its wording breaks Hobbes's rule.** The listing title is "ADA Compliance Scanner", and it sells a "printable compliance report" and a "weekly compliance digest". These are the claims the FTC order targeted.

**Agent Sean (verified, [README](https://github.com/seziro-team/agentsean)):**
- An open-source, self-hosted SEO agent: "finds issues and actually fixes them" "as a diff you can read and revert".
- Detection: 425 checks across 25 detector families, from a custom robots.txt-respecting crawler plus Search Console, Analytics, PageSpeed, and CrUX data. It runs weekly and after deploys, and ranks findings by a published priority formula.
- Fix delivery:
  - PRs for git repos.
  - Native CMS APIs (WordPress, Webflow, Wix, and others).
  - Shopify SEO fields, with "Theme writes refused".
  - A Cloudflare Worker overlay for Squarespace and similar hosts.
- Safety:
  - Autonomy tiers: T1 auto-apply, T2 rate-limited auto, T3 always needs a human click, T4 refused.
  - A 7-day observe-only period for every new site, which can't be set to zero.
  - An executor that runs snapshot → apply → verify → record, a 15-check deterministic validator, and `sean revert <id>`.
- The model: bring your own key (Anthropic, OpenAI, Google, OpenRouter, or Ollama). It's used for "judgement only", "deterministic first", and the LLM "never holds a credential and never calls a write API".
- Try it with `npx agentsean audit <url>`, with no install or account.
- License: AGPL-3.0 core, with a commercial `ee/` directory. Cloud is $9/mo; Team is $14.99/seat.
- Adoption: 1 star, 59 commits.

**ramp-ally (verified, [README](https://github.com/swayamasarawala/ramp-ally)):**
- Planned to take a URL plus a repo, find issues with Playwright and axe-core, have an LLM (NVIDIA Nemotron) write a small change for each, re-run axe, keep only the changes that pass, and open one PR. "Automated checks don't establish full WCAG compliance."
- Status: "project skeleton". The pipeline isn't built yet. MIT; 3 commits, 0 stars.

**Does well:**
- Proof that single-domain fix loops ship at $0–$149/mo.
- Seology's honest disclaimers.
- The Shopify app's two audits (source and rendered page) with exact file and line.
- Agent Sean's credential boundary and published priority formula.
- ramp-ally's rule that the deterministic tool, not the LLM, decides whether a fix worked.

**Steal:**
- **The tool judges the fix** (ramp-ally, Agent Sean). After the implementer edits, Hobbes re-runs the same deterministic check for each finding and drops any change that doesn't clear it before the PR opens. The plan template's "invents nothing" rule gets a matching "claims nothing unverified".
- **The LLM never holds a credential or calls a write API** (Agent Sean). The agent edits files in a sandbox; deterministic code pushes the branch and opens the PR with the installation token.
- **A published priority formula** (Agent Sean). Hobbes v1 already has one (impact ÷ effort). Show it on the Findings screen so the ranking isn't a black box.
- **File and line for every finding, from both the source and the rendered page** (Accessibility Audit & Code Fix). Hazel's findings already cite pages. Adding the source location helps both the developer and the agent.
- **Disclaimer wording** (Seology): "score changes do not prove ranking gains". It fits next to Hobbes's banned-word rule.
- **A no-account first audit** (Seology's URL audit, `npx agentsean audit <url>`). This confirms the URL → scorecard plan and the proposed `hobbes` CLI.

**Do better:**
- Breadth: one loop across five domains, not one domain each.
- Proof: measure the preview before deploy, not re-scan after it.
- Grouping: system PRs, not one PR per file (Seology).
- No settings: Seology's three modes, Agent Sean's four tiers and observe-only week, and the Shopify app's credits all ask the customer to configure risk. Hobbes's fixability gate makes that call internally, and the PR is the only review.
- Hosting: Agent Sean needs a self-hosted daemon and the customer's own LLM key. Hobbes is one App install.
- Wording: none of Hobbes's output says "compliance", unlike the Shopify app.

**Implications.**
- *Tech*:
  - Verification by re-running the deterministic check belongs inside the implement step, before the PR, not only at the preview.
  - Agent Sean is AGPL, so the same caution as Renovate applies: learn from its design and don't copy its code (inferred).
- *UX*: show the priority formula and each finding's file and line. Offer no autonomy settings.
- *DX*: one App install beats a self-hosted daemon. A free URL audit without an account is now expected.
- *AX*: the credential boundary and the tool-judges-the-fix rule go into the fix agent's standing rules.
- *Pricing*: Seology's free tier includes 200 fixes/mo (simple SEO field edits), and the Shopify app starts at $49. A free Hobbes tier with no fixes looks stingy next to Seology. A free tier with a few small fixes may be needed (H4).

### Also seen

- **Vercel Agent** ([pricing docs](https://vercel.com/docs/agent/pricing), [changelog](https://vercel.com/changelog/vercel-agent-has-updated-pricing)).
  - Code review and incident investigations, billed as token pass-through plus a fee. Observability Plus includes 10 investigations per cycle. Since 2026-06-30 there is no separate wallet to pre-load. These figures come from search excerpts; I didn't fetch the page.
  - A forum post reports surprise charges ([community](https://community.vercel.com/t/beta-vercel-agent-code-reviews-auto-billed-me-on-demand-charges-621-19/51433)) (third-party).
  - **Lesson: metered agent work needs a hard cap the customer can see.**
- **Lighthouse "Agentic Browsing" category** ([Chrome docs](https://developer.chrome.com/docs/lighthouse/agentic-browsing), [DebugBear write-up](https://www.debugbear.com/blog/lighthouse-agentic-browsing)).
  - An experimental pass/fail category with no score. It arrived in Lighthouse 13.3 (May 2026) and needs Chrome 150+.
  - It checks accessibility-tree structure, layout shifts, WebMCP, and `llms.txt`.
  - Deferred: a possible later finding class ("is your site usable by AI agents?") once it leaves experimental status.
- **Hand-run agent PRs** ([example: Devin](https://github.com/adotak/vitadrive/pull/29), [example: Claude](https://github.com/M-anil111/seat-outlet/pull/87)).
  - Developers already ask coding agents to "fix the Lighthouse findings", with good results.
  - This is Hobbes's real substitute: a developer with Claude Code and an afternoon (inferred). Hobbes beats it on proof, memory, schedule, and breadth, not on the fix itself.

## Simplicity filter

Each stolen idea is scored on UX, DX, and AX: **+** helps, **0** neutral, **−** hurts. An idea with any **−** is cut or reshaped. Most kept ideas are invisible to the customer, which is the point.

| Idea (source) | UX | DX | AX | Verdict |
| --- | --- | --- | --- | --- |
| Measured preview before/after on every PR (Hobbes) | + | + | + | **Keep.** The core value |
| Fixability gate (Seer) | + fewer bad PRs | + | + agent gets only fixable work | **Keep**, invisible |
| Two sub-agents, fixed phases, templated output (GitHub) | 0 | + | + | **Keep**, invisible |
| Complexity threshold → guidance card (GitHub) | + a card beats a bad PR | + | + | **Keep** |
| Never-touch pattern list (GitHub) | + | + | + | **Keep** |
| Capped CI-retry commits (Seer) | 0 | + no red PRs | + | **Keep**, invisible |
| Findings list: "Fix selected", "Won't fix" (Renovate, scanner) | + | + | + one system per job | **Keep** |
| Stable finding IDs, dedupe, reopen on regression (scanner) | + | + | + | **Keep**, invisible |
| Confidence block in each PR (Renovate) | + | + | 0 | **Keep** |
| Prompt export per finding (DebugBear, Seer handoff) | + | + | + same format as Hobbes's own agent | **Keep** |
| Self-pause when PRs are ignored (Dependabot) | + no spam | + | 0 | **Keep**, invisible |
| `auth_context` storage state for logins (scanner) | + | 0 | + | **Keep**, for the UX Swarm beta |
| Banned-word check on all output (accessiBe lesson) | + | 0 | + | **Keep**, invisible |
| Owner-set stop stage: root cause / plan / PR (Seer) | − one more setting | 0 | 0 | **Cut.** The PR already is the stop point, and nothing deploys without the owner |
| Spend wallet with a daily limit (Seer) | − a balance to manage | 0 | 0 | **Reshape**: a monthly fix allowance per plan, with one hard cap the owner can see |
| Customer-set cron schedules (Renovate) | − | − config | 0 | **Cut.** The plan sets the cadence; analysis also runs after each deploy |
| Onboarding PR with a config file (Renovate) | − | − a file in the repo | 0 | **Cut** |
| Traffic-based pricing (accessiBe, Hyperspeed Pro) | − hard to predict | 0 | 0 | **Cut.** A flat per-site price is easier to understand |
| Agentic Browsing category (Lighthouse) | 0 | 0 | 0 | **Defer** until it's stable |
| Re-run the deterministic check per finding; drop changes that fail it before the PR (ramp-ally, Agent Sean) | + no unproven fixes | + | + the tool, not the model, judges | **Keep**, invisible |
| LLM never holds a credential or calls a write API (Agent Sean) | 0 | + safer | + smaller blast radius | **Keep**, invisible |
| Published priority formula on the Findings screen (Agent Sean) | + ranking is explainable | + | 0 | **Keep** |
| File and line per finding (Accessibility Audit & Code Fix) | + | + | + | **Keep** |
| Execution modes or autonomy tiers (Seology, Agent Sean) | − settings to learn | 0 | 0 | **Cut.** The fixability gate decides internally; the PR is the review |
| Observe-only first week (Agent Sean) | − delays the first value | 0 | 0 | **Cut.** Hobbes only opens PRs, so it never needs a waiting period |
| Fix credits (Accessibility Audit & Code Fix) | − a unit to learn | 0 | 0 | **Cut.** A plain monthly fix allowance instead |

## What this means for the build

**Technical**
- Measurement stays Hobbes-owned, because every proof depends on it (Recommendation 2).
- Fix pipeline: fixability gate → research (read-only) → plan → implement → checks → capped CI retry → PR. It includes the never-touch pattern list and the complexity threshold for guidance-only mode (Recommendation 3).
- Findings need stable IDs, dedupe, reopen on regression, and a persistent "won't fix" state.
- Fixes draw from a monthly allowance with one visible hard cap.
- Logged-in pages use `auth_context`-style storage state, in both scans and UX Swarm.
- A deterministic banned-word check runs on every PR body, report, and email.
- After the implementer edits, the same deterministic check re-runs for each finding, and changes that fail are dropped before the PR opens.
- The agent works only on files in a sandbox. Deterministic code holds the installation token and does the push and the PR.

**UX**
- URL → scorecard in under 60 seconds, before any repo access.
- One findings list with "Fix selected" and "Won't fix".
- Automated coverage shows beside the manual-review list. **Never say "compliant."**
- No settings for stop stages, schedules, wallets, execution modes, or credits.
- The Findings screen shows the priority formula and each finding's file and line.

**DX**
- One App install and nothing added to the repo.
- Grouped, small PRs with a confidence block: the preview before/after and the checks passed.
- A prompt export per finding for teams that use their own agent.
- Self-pause when PRs go unmerged.

**AX**
- At most two sub-agents, a fixed phase order, templated outputs, anti-gaming rules, the never-touch list, and the banned words.
- Feed the agent the curated, already-fixed findings from the Hazel cycles, which GitHub called its "strongest asset".
- One finding format serves Hobbes's agent and the customer's agent.
- The tool, not the model, decides whether a fix worked. The model never holds a credential.

## Verified vs inferred

**Verified** (on the linked pages, 2026-12-03):
- Each product's features and prices listed above, except DebugBear's prices.
- The FTC order terms.
- GitHub's 68% / 3,535 PRs and the 35-of-55 WCAG figure.
- Seer's move to credits on 2026-12-08.
- The Renovate and Dependabot free tiers.
- The Lighthouse Agentic Browsing category.
- Seology's, Accessibility Audit & Code Fix's, Agent Sean's, and ramp-ally's features, prices, and status, from their own pages.

**Not verified:**
- DebugBear's prices.
- Whether Hyperspeed edits theme files or works purely at runtime.
- The Vercel Agent figures beyond the search excerpts.
- The price of the Copilot plan the scanner needs.
- Which engine Accessibility Audit & Code Fix uses, and whether Seology's free Starter plan can open GitHub PRs.
- What Agent Sean's "verify" step measures.

**Inferred** (my reading; no source states it):
- That no product does the full loop, meaning preview measurement before deploy across every domain. Single-domain loops do exist (section 7). This rests on searches, and absence is hard to prove.
- That most Shopify merchants don't keep their themes in git.
- That Copilot will commoditize the accessibility fix step.
- That AGPL rules out reusing Renovate code.
- That agencies are the better first buyer.

**Open checks** (for `/research-goal` or `/scope`):
- Whether one Lighthouse run plus a light crawl fits the 60-second scorecard target on a typical Shopify page.
- The share of Shopify stores that use the GitHub theme integration.
- The real per-fix token cost from the Hazel cycles.
- **For `/scope`:** whether a Shopify-app path, editing themes through Shopify's API or a duplicate theme without GitHub, belongs anywhere on the timeline. It conflicts with the decided GitHub App model, and Seology and Accessibility Audit & Code Fix show it works.

## Scratch: competing hypotheses

**How to read the numbers.** Each is my subjective probability that the hypothesis holds. They are not statistical confidence intervals, because no sample exists to compute one. The range shows how far the number could move on evidence I could get cheaply. **None of these rests on customer data.** The only direct evidence is one pilot site (Hazel) and the competitor pages above. So I lowered every estimate from the first draft that leaned on the absence of a competitor or on an analogy. "Was" is the previous pass. This pass added the four single-domain fix agents and moved H1b and H3.

Three cheap checks would move most of the table:
1. The per-fix cost from the Hazel cycles moves H4.
2. The share of Shopify stores with a GitHub-connected theme moves H2 and H3.
3. Five agency interviews move H1a, H2, and H5.

| # | Hypothesis | Was | Now (range) | Evidence behind it | What would change it |
| --- | --- | --- | --- | --- | --- |
| H1a | The full measure → fix → proof loop is something site owners pay for, above what they pay single-domain tools | 50% | 50% (35–65) | **For:** no full-loop competitor found; GitHub's 68% resolution shows agent fixes work; Hyperspeed and accessiBe prove people pay $59+/mo for "make my site better"; four teams have independently built single-domain fix loops, so builders see the need. **Against:** no customer has paid for Hobbes; those four have almost no adoption (4 reviews, 0–1 stars), so they show what builders believe, not what buyers do; the gap may be in demand, not just in supply. Unchanged: the new evidence cuts both ways | Agencies quoting a price in interviews raises it. Pilot owners merging Hobbes PRs untouched raises it. Interviewees saying "we'd just run Claude Code" lowers it |
| H1b | Measurement and proof stay a durable moat | 30% | 25% (15–40) | **Against:** Lighthouse and axe are open source, and DebugBear or GitHub could add fix PRs or before/after quickly. Accessibility Audit & Code Fix already writes fixes to a duplicate theme, which is one step from measuring it as a preview. Seology already re-scans after a fix. **For:** a preview before/after needs deploy integration on each platform, which takes real work to copy | A competitor shipping preview before/after lowers it sharply. The moat may turn out to be the curated fix data and per-site codebase memory instead, which is worth testing |
| H2 | The first buyer is agencies and freelancers with several dev-owned sites | 45% | 45% (30–60) | **For:** the account model already fits; Hyperspeed's no-git merchants are out of reach. **Against:** agencies have in-house developers and Claude Code (the hand-run substitute), and may resist a tool that does their billable work | Agency interviews. A high share of git-connected Shopify themes would shift weight toward H3 |
| H3 | Shopify merchants through the App Store, competing with Hyperspeed head-on | 20% | 25% (10–40) | **Against:** the decided GitHub App model excludes no-git merchants; Hyperspeed has a 6-year head start and 175 reviews. **For:** a large market at a known price. Seology and Accessibility Audit & Code Fix show that a Shopify app can fix stores without GitHub (store fields through the API, or a duplicate theme), and both price per store, so the technical route is proven. That raised the estimate | Whether to take that route conflicts with the decided GitHub App model, so it's a `/scope` decision (Open checks), not a research one. Low adoption of those two apps would lower it. H2 and H3 don't cover every buyer: in-house teams at mid-size brands are a third option no one has tested |
| H4 | A per-site subscription in the $49–$150 band with a monthly fix allowance | 40% | 40% (25–55) | **For:** four verified anchors now fall in or near the band (Hyperspeed $59–$150, accessWidget $59+, Accessibility Audit & Code Fix $49–$149, Seology $29–$99). **Against:** the anchors are for tools that do less, and per-fix cost is unknown. If a fix costs ~$10+ in tokens, an allowance in this band holds only 2–5 fixes. Seology's free plan includes 200 fixes/mo, which puts pressure on a free tier with no fixes | The Hazel per-fix cost. Agency willingness to pay per site |
| H5 | A per-finding prompt export is expected, and it doesn't cannibalize Hobbes fixes | 40% | 40% (25–55) | **For:** DebugBear ships it, and Seer hands off to external agents (2 of 6 products). **Against:** "table stakes" is a strong claim from 2 examples, and cannibalization is untested | Free users who export prompts and never upgrade, versus exports that lead to paid fixes |
| H6 | The `<Hobbes />` error feed stays a bug-path input, not a Sentry competitor | 75% | 75% (65–85) | **For:** Sentry is mature at $29/mo, and the simplicity bar argues against building an error tracker. Raised from the first draft by your Linear/Apple Notes note | Customers asking to drop Sentry for Hobbes |
| H7 | Lighthouse Agentic Browsing becomes a selling point in 2027 | 20% | 20% (10–35) | **Against:** experimental, unscored, and it needs a Chrome origin trial; PSI doesn't run it yet | The category gets a score, or PSI adopts it |
