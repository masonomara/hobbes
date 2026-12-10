# Scope

Written 2026-12-04 from `01-goal.md` and `03-research.md` (decisions D1–D6). The first release is Shopify themes kept in GitHub, patch fixes only (decided). "Independent" means the feature shares no files or dependencies with the other features in its phase, so it can be built in its own worktree.

## Phase 1: Scan a URL
Delivers: anyone signs up, enters a URL, watches the scan run live, and gets a scorecard with findings grouped by system. No repo needed.

- [x] **Site foundation**: the Workers API, D1 for users, sites, and memberships, one Durable Object per site for its data, schedule, and live progress, R2 for raw captures and docs, and Workflows for jobs. Every request checks membership.
  - Depends on: none
  - Size: M
  - First release: yes
- [x] **Measurement container**: Hazel's Python tools ported unchanged into a container with pinned Chrome, Lighthouse 13.x, full axe-core, and a pinned SiteOne v2.x. 5 runs per device, median and range stored, tool versions recorded. A challenge page fails the run instead of being scored.
  - Depends on: none · independent
  - Size: L
  - First release: yes
- [x] **Findings catalog**: turns raw captures into findings with stable IDs that dedupe across runs and reopen on regression, grouped into systems, each with its check, evidence, and affected pages. Matches Hazel's `evaluation.py` output on the same `raw/`.
  - Depends on: Measurement container
  - Size: M
  - First release: yes
- [x] **Banned-word check**: a deterministic scan for "compliant", "ADA-proof", and the rest of the banned list, run on every PR body, report, email, and dashboard string before it goes out.
  - *From `12-banned-word-check-plan.md` (decided 2026-12-09): nothing sends text yet, so each feature below calls `bannedWords()` (`src/banned-words.ts`) on the text as the reader sees it, not its HTML, and sends only when it returns nothing. Quotes, code, and URLs aren't exempt. A hit in Hobbes's own words is reworded. A hit in text quoted from the customer's site drops that line and keeps the finding. A hit in Lighthouse's or axe's own text drops that text and keeps the finding, with the audit or rule ID as its title if the title was dropped.*
    - *PR titles, bodies, and comments: Fix pipeline, Before/after review, One-click revert, `<Hobbes />` script and ingestion (its install PR), Preview environments, Regression guard.*
    - *Emails: Sign up and add a site, Shopify blocked-scan handling, Weekly email digest.*
    - *Reports: Reports.*
    - *Dashboard: Scorecard and Findings screens adds its source to the list in `test/banned-words.test.ts` and scans each finding's text and evidence. Fix request and Fix detail scans the plan's key points.*
  - Depends on: none · independent
  - Size: S
  - First release: yes
- [x] **Sign up and add a site**: email-code and GitHub sign-in, enter a URL, and the Sites screen listing every site the user belongs to with its latest score.
  - Depends on: Site foundation
  - Size: M
  - First release: yes
- [x] **First scan with live progress**: a Workflow runs the full measurement (two containers, one per device), streams each run as it lands, shows timing-free findings after the first run, and shows the score once all 5 runs finish. Beyond capacity, scans queue with a visible position.
  - *From `08-measurement-container-plan.md` (decided 2026-12-04): this feature also adds the measurement container's Worker binding (`Container` class, `containers` entry in `wrangler.jsonc`, `sleepAfter`, `instance_type`) and the Workflow call. The Measurement container ships the image and its contract only, because adding the binding with nothing using it could break the existing tests.*
  - *From `14-sign-up-and-add-site-plan.md`: `addSite` already starts the run, so this feature only has to make `measure` work. It writes `sites.latest_score_json` in the `LatestScore` shape (`src/sites.ts`) before the run is marked complete, each number being the average of that category's medians across pages and devices. It does steps 2 and 3 of Private addresses in that plan. Removing a site must also delete its R2 files and stop a running scan. The app can't go public until this ships.*
  - *From `16-first-scan-with-live-progress-plan.md`: the container uses `ctx.container` with the `durable_object` scheduling policy (`src/measurer.ts`) instead of the `Container` class, `sleepAfter`, and `instance_type`, which Cloudflare has deprecated. The app can go public once Your steps in that plan are done.*
  - Depends on: Site foundation, Measurement container, Findings catalog
  - Size: M
  - First release: yes
- [ ] **Scorecard and Findings screens**: Site overview (scorecard, ranges, engine and version, next recommended fix) and Findings (grouped by system, with automated checks passed beside the criteria that need manual review).
  - *From `14-sign-up-and-add-site-plan.md`: links each row on the Sites screen to its site, and builds pages with `html` and `page` (`src/html.ts`).*
  - *From `16-first-scan-with-live-progress-plan.md`: `/sites/<id>` exists, with links to it from the Sites screen. It shows findings as a count per system, and this feature replaces those counts with readable findings.*
  - Depends on: First scan with live progress, Banned-word check
  - Size: M
  - First release: yes
- [ ] **Shopify blocked-scan handling** (D5): signs scans with Hobbes's Web Bot Auth keys, says plainly when Shopify blocked a run, and gives the store's owner one guided step to create the crawler signature, stored encrypted, with an email before it expires.
  - Depends on: First scan with live progress
  - Size: M
  - First release: yes
- [ ] **Pass-bar calibration**: runs PSI and Hobbes side by side on Hazel for a few weeks and sets per-metric thresholds on the median, so the pass bar no longer rests on PSI numbers.
  - Depends on: Measurement container
  - Size: S
  - First release: yes

## Phase 2: Connect the repo
Delivers: the owner installs the GitHub App, proves control of the site, and gets a drafted context, golden paths, and analysis that runs on a schedule without asking.

- [ ] **GitHub App install**: one install, pick the repo, record the installation on the site. Nothing is added to the repo.
  - Depends on: Sign up and add a site
  - Size: M
  - First release: yes
- [ ] **Shopify-to-GitHub guide** (D2): an in-product guide for merchants whose theme isn't in GitHub yet: get the live theme into a repo, connect the branch, preview, then publish.
  - Depends on: none · independent
  - Size: S
  - First release: yes
- [ ] **Proof of site control**: the Shopify crawler signature counts as proof; DNS TXT is the fallback. Fixes and authorized probes need it.
  - Depends on: GitHub App install, Shopify blocked-scan handling
  - Size: M
  - First release: yes
- [ ] **Platform detection and context draft**: detects a Shopify theme and its commands from the repo, drafts the site's goal (mission, context, development) from the repo and live site with no questions, and records the commit it read. A non-Shopify repo keeps scans but is told fixes aren't supported yet.
  - Depends on: GitHub App install
  - Size: M
  - First release: yes
- [ ] **Golden paths**: one entity shared by measurement and UX Swarm: a named journey with a goal and ordered steps, each with a URL and intent. Pre-filled from the sitemap and nav; every step's URL is measured each run.
  - *From `16-first-scan-with-live-progress-plan.md`: more measured pages could push `/findings` past its 64 MiB limit, so this feature has to check that.*
  - Depends on: First scan with live progress
  - Size: M
  - First release: yes
- [ ] **Context screen**: the owner edits the drafted context and golden paths any time, never required.
  - Depends on: Platform detection and context draft, Golden paths
  - Size: S
  - First release: yes
- [ ] **Scheduled analysis and trend**: the per-site agent runs analysis weekly by default and shows the score trend on Site overview.
  - Depends on: First scan with live progress
  - Size: S
  - First release: yes

## Phase 3: Broader checks
Delivers: findings cover security beyond the six headers, legal risk signals, and dependency risks, all deterministic and worded as risk signals.

- [ ] **Passive security checks**: TLS configuration, a working Content Security Policy, cookie flags, mixed content, and third-party scripts without integrity hashes, on any site.
  - Depends on: Findings catalog · independent
  - Size: M
  - First release: yes
- [ ] **Authorized security checks**: exposed-file probes (`.env`, `.git/`, source maps) once control is proven, and secrets committed to the repo.
  - Depends on: Proof of site control, GitHub App install
  - Size: M
  - First release: yes
- [ ] **Legal checks**: accessibility failures, trackers or cookies set before consent, missing privacy, terms, refund, and shipping pages, and a missing "Do Not Sell or Share" link, reported as risk signals and never as legal advice.
  - Depends on: Findings catalog · independent
  - Size: M
  - First release: yes
- [ ] **Dependency checks**: Theme Check, OSV data on vendored JS in `assets/` and on any lockfile in the repo, and a list of app embeds with their cost. Bumps go out inside system fixes, never as a headline.
  - Depends on: GitHub App install · independent
  - Size: M
  - First release: yes

## Phase 4: Patch fixes
Delivers: a user picks a system, or accepts Hobbes's pick, and gets one PR that passes Theme Check, with a short summary, without any approval step. Free sites get a small monthly allowance.

- [ ] **Fix sandbox**: deterministic code clones with the installation token, strips the credential, lets the agent edit, then pushes and opens the PR after the agent exits. The Anthropic key is attached by the Worker on the way out.
  - Depends on: GitHub App install
  - Size: L
  - First release: yes
- [ ] **Fix pipeline**: claude-setup ported as private stages, each a fresh Agent SDK run on Sonnet 5.5: fixability gate → research → plan → build → per-finding re-check → diff review → Theme Check → PR → capped CI-retry commits. Complex findings become guidance cards; a never-touch list bars risky UI patterns. Every question has a default.
  - *From `10-findings-catalog-plan.md` (decided 2026-12-09): the first task compiles every prompt an agent reads (`.claude/commands/`, Hazel's templates, and the findings text listed in `10`'s "The agent process" section) and rewrites each for the model that reads it, keeping its meaning, following that model's prompting guide. The rewrite is checked on Hazel's fixed findings.*
  - Depends on: Fix sandbox, Findings catalog, Platform detection and context draft
  - Size: L
  - First release: yes
- [ ] **Codebase memory**: per-site research stored server-side, stamped with its commit, and re-read only where files changed before a job uses it.
  - Depends on: Fix pipeline
  - Size: M
  - First release: yes
- [ ] **Fix request and Fix detail**: "Fix selected" and "Won't fix" on findings, Hobbes's pick by the published priority formula, live stage progress, the plan's key points with an optional note, a confidence block, and the PR link.
  - Depends on: Fix pipeline, Scorecard and Findings screens
  - Size: M
  - First release: yes
- [ ] **Bug path**: a typed symptom or a failing check → research of confirmed causes with file and line → a failing test before each fix → a PR. Unconfirmed causes are left out.
  - Depends on: Fix pipeline
  - Size: M
  - First release: yes
- [ ] **Usage metering and free allowance** (D4): logs tokens and cost per stage, enforces the per-site free allowance and the global monthly free budget on the server, and says so when either is spent. The allowance size is set from the first fixes' logged cost on Hazel.
  - Depends on: Fix pipeline
  - Size: M
  - First release: yes

## Phase 5: Deploy and prove
Delivers: the owner deploys a fix from the dashboard, Hobbes re-measures production once it's live, posts the before/after on the PR and dashboard, flags regressions, and keeps a one-click revert ready.

- [ ] **Deploy from the dashboard**: the owner merges the PR through the GitHub App; Shopify's integration syncs the branch. Recorded in the audit log.
  - Depends on: Fix request and Fix detail
  - Size: M
  - First release: yes
- [ ] **Shopify live detection**: polls the storefront until a merge to the production branch is live, whether it came from the dashboard or a normal merge, then starts the post-deploy analysis.
  - Depends on: GitHub App install, Scheduled analysis and trend
  - Size: M
  - First release: yes
- [ ] **Before/after review**: Hazel's `review.py` ported: diffs the before and after runs, posts the result as a PR comment and on Fix detail, and flags regressions.
  - Depends on: Shopify live detection
  - Size: M
  - First release: yes
- [ ] **One-click revert**: opens and merges a revert of any deployed Hobbes change, then reviews it like any deploy.
  - Depends on: Deploy from the dashboard, Before/after review
  - Size: M
  - First release: yes

## Phase 6: Field data and golden-path beta
Delivers: owners who ask get the `<Hobbes />` script, whose runtime errors feed the bug path, and UX Swarm runs personas through the golden paths, logged-in ones included, adding friction points to the findings.

- [ ] **`<Hobbes />` script and ingestion** (D6): a ~2 KB tag sending vitals and runtime errors with no cookies or visitor ID, stored in Analytics Engine. The install PR opens only when the owner clicks the button. Hobbes shows the tag's own cost.
  - Depends on: Fix sandbox, Site foundation · independent
  - Size: M
  - First release: yes
- [ ] **Runtime errors into the bug path**: grouped errors from opted-in sites appear on the dashboard and start bug jobs.
  - Depends on: `<Hobbes />` script and ingestion, Bug path
  - Size: S
  - First release: yes
- [ ] **UX Swarm golden-path beta**: the UX Swarm core in a container runs weighted personas through each golden path, with live progress, step replay, and friction points as findings.
  - Depends on: Golden paths, Findings catalog · independent
  - Size: L
  - First release: yes
- [ ] **Logged-in flows** (§3.5): a dedicated test account with its session saved, encrypted per site; Shopify's emailed login code read by a per-site inbox; request routing blocks checkout, payment, deletion, and messages to real people. Both login routes need a spike before this is committed.
  - *From `16-first-scan-with-live-progress-plan.md`: this feature also lets an owner enter a store password or a test account, stored encrypted, and handles MFA. Today's containers hold no secrets, so it has to revisit Private addresses in that plan first.*
  - Depends on: UX Swarm golden-path beta
  - Size: M
  - First release: yes

## Phase 7: Teams and billing
Delivers: an owner invites up to about 5 people, picks a plan, and pays; fixes beyond the allowance are metered under one cap the owner can see.

- [ ] **Auth provider**: moves sign-in and sessions to a hosted provider and matches accounts by verified email. Replaces `docs/02-research.md` Q2.
  - Depends on: Sign up and add a site
  - Size: M
  - First release: no
- [ ] **Team and roles**: invite, remove, and change the role of Owners, Members, and Hobbes operators, with the team cap and every permission enforced on the server.
  - Depends on: Sign up and add a site · independent
  - Size: M
  - First release: yes
- [ ] **Billing**: a per-site Stripe subscription in the $49–$150 band with Stripe meters for fixes and swarm runs beyond the allowance, Managed Payments as merchant of record, webhooks deduplicated by event ID, and one spend cap that defaults to the allowance.
  - Depends on: Usage metering and free allowance
  - Size: M
  - First release: yes

---
**First public release line**: every item on the First Release list in `01-goal.md` is in: sign up and add a site (Phase 1), the GitHub App (2), automatic deterministic analysis (1–2), the scorecard and finding cards (1), fixes that open PRs (4), the post-deploy before/after (5), deploying from the dashboard (5), the UX Swarm beta (6), legal, dependency, and security checks (3), and the `<Hobbes />` script (6). It ships on Shopify only and makes patches only, as decided. Phase 7 is above the line too, though the list doesn't name it: free fixes cost real money, so a public release needs a paid plan to reach the goal's success state (revenue), and the goal decided each site has a small team.
---

## Phase 8: Second framework family and previews
Delivers: sites on Vercel, Netlify, or Cloudflare get fixes, and every Hobbes PR carries a measured before/after from its preview before merge.

- [ ] **Next framework family**: detection, the platform's checker (`tsc`, `eslint`, its build), and fix rules for the family that free-scan signups point to.
  - Depends on: Fix pipeline
  - Size: L
  - First release: no
- [ ] **Deploy signal reader**: one reader for GitHub deployment statuses (Vercel), commit statuses (Netlify), and check runs (Cloudflare), which also proves control when the host's production deploy serves the site's URL.
  - Depends on: GitHub App install · independent
  - Size: M
  - First release: no
- [ ] **Preview environments**: measures each Hobbes PR's preview and shows the before/after before merge; Members may deploy to previews, only Owners to production.
  - Depends on: Deploy signal reader, Before/after review
  - Size: M
  - First release: no
- [ ] **Shopify preview spike** (D3): push the PR branch to an unpublished theme with the owner's Theme Access password and measure it. Built only if users ask for proof before deploy.
  - Depends on: Before/after review · independent
  - Size: M
  - First release: no

## Phase 9: PR-bot habits and reach
Delivers: Hobbes behaves like a PR bot developers trust over time, and its results reach people outside the dashboard.

- [ ] **Self-pause**: Hobbes stops opening PRs on a site whose PRs go ignored, and says so.
  - Depends on: Fix request and Fix detail · independent
  - Size: S
  - First release: no
- [ ] **Prompt export**: copy any finding as a prompt for the customer's own agent, in the same format Hobbes's agent reads.
  - Depends on: Findings catalog · independent
  - Size: S
  - First release: no
- [ ] **Weekly email digest**: the week's score, new findings, and fixes, with the next recommended fix.
  - Depends on: Scheduled analysis and trend, Banned-word check · independent
  - Size: S
  - First release: no
- [ ] **Reports**: shareable and white-label reports of a site's before/after history.
  - Depends on: Before/after review
  - Size: M
  - First release: no
- [ ] **Regression guard**: measures the preview of every PR in the repo, not only Hobbes's, and comments the before/after.
  - Depends on: Preview environments
  - Size: M
  - First release: no
- [ ] **Named environments**: dev, QA, test, and staging on higher tiers.
  - Depends on: Preview environments, Billing
  - Size: M
  - First release: no
- [ ] **Cheaper models per stage**: an eval built from Hazel's fixed findings, and a stage moves to a cheaper model only where re-measurement, the checker, tests, and the diff review all keep passing.
  - Depends on: Usage metering and free allowance
  - Size: M
  - First release: no

## Phase 10: Minor release
Delivers: Hobbes builds small features, not only patches, such as structured data, a cookie consent banner, or a missing policy page.

- [ ] **Minor feature jobs**: plan → build → diff review for a small feature, started from a finding or a typed request.
  - Depends on: Fix pipeline
  - Size: L
  - First release: no

## Phase 11: Major release and later ideas
Delivers: Hobbes builds larger features with the full claude-setup process, plus side tools for developers.

- [ ] **Major feature jobs**: scope → plan → build → diff review for a larger feature, with the site's research reused.
  - Depends on: Minor feature jobs, Codebase memory
  - Size: L
  - First release: no
- [ ] **`hobbes` CLI**: runs the deterministic analysis locally and reads the site's dashboard results. An MCP server stays a side extra.
  - Depends on: Measurement container, Findings catalog · independent
  - Size: M
  - First release: no
- [ ] **Agentic Browsing findings**: Lighthouse's experimental agent-readiness category as a finding class.
  - Depends on: Findings catalog · independent
  - Size: S
  - First release: no
- [ ] **Client research reports** (an idea, not committed): recurring server-side reports on how comparable sites score, convert, and price.
  - Depends on: Codebase memory
  - Size: M
  - First release: no
