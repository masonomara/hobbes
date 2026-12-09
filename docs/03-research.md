# Hobbes Research (merged)

Merges the two research docs written since `01-goal.md` (there is no scope doc yet):
- **R** = `docs/02-research.md`: architecture, data model, services, hardest parts, risks.
- **C** = `docs/02-competitors-research.md`: competitors, what to steal, the simplicity filter, hypotheses.

Merged 2026-12-03; notes addressed 2026-12-04. The inputs are unchanged. A citation like (R:49) or (C:64) points to that line in the input, which holds the full context and any links not repeated here.

Labels carry over from the inputs:
- **(verified)**: confirmed by the linked source on 2026-12-03. Prices and limits change; re-check before `/scope` commits to a number.
- **(third-party)**: from a review site, forum, or aggregator, not the vendor.
- **(inferred)**: reasoning, not stated by a source.
- **(code)**: read in `reference-projects/`.
- **(decided)**: you decided it in your notes on an input or the goal.
- **(merge)**: a call made in this doc, where the inputs disagree or only make sense together.

## The bar

Linear's website and Apple Notes: a simple purpose, simple design, simple architecture, and simple implementation. Every decision must improve UX, DX, and AX at once, without breaking anything (decided). Each merged pick below was checked against it:

| Pick | UX (the site owner) | DX (the customer's developers, and you building Hobbes) | AX (the agents) |
| --- | --- | --- | --- |
| A PR bot for the full loop (§1) | One place to see what's wrong and one click to a fix | A bot that opens small PRs is a model developers already trust | One system per job keeps each run small |
| The first scan is the full measurement (§3.4) | The first number never gets revised | The first scan is the baseline every before/after compares to | Plans start from stable data |
| Four stages, two roles (§3.2) | A guidance card beats a bad PR | PRs arrive passing their checks | One job per run; the tool, not the model, judges the fix |
| Credentials outside the agent (§3.3) | A compromised run can't touch the store | Nothing to configure | Smaller blast radius |
| Logged-in flows with blocked actions (§3.5) | Real flows get tested, and nothing is ever bought | One test account, no scripts | Code blocks payments, not the prompt |
| GitHub required, with a guided setup (D2) | One guided flow | Every fix is a diff in a repo they own | One code path: git |
| Free fixes while Hobbes learns (§3.7) | Value before paying | Try it on a real repo with no purchase | The same pipeline for free and paid fixes |
| The script only on request (§3.6) | Nothing lands on the site unasked | The repo stays untouched until they say so | No change |

Where the bar strains: a Shopify merchant who isn't in GitHub yet has two manual steps before the first fix, which are moving the theme into GitHub (D2) and creating the crawler signature (R:23). Hobbes keeps both inside one guided flow on hobbes.com.

---

## 1. Recommendation

**Build Hobbes as a PR bot for site quality, like Renovate is for dependencies (decided, C:15), on Cloudflare, with Hobbes-owned measurement in a container, the fix agent run as the Claude Agent SDK in a Cloudflare Sandbox under Hobbes's own API key, and every deploy and revert done as a GitHub merge (decided, R:29).** The full loop is the product: measure the live site → group the findings → open a small PR that passes checks → measure → deploy → re-measure. Each piece alone is commoditized or free (C:15).

Pitch (proposed, C:17): **Hobbes finds what's wrong with your site, fixes it in a PR, and proves the fix with numbers before you deploy.** The merge found that the last clause isn't true on Shopify in the first release: Shopify gets a production before/after only (R:372). So on Shopify the pitch says "proves the fix with numbers after deploy, with one-click revert" (decided, D3; §3.1).

The first launch follows this research, casts a wide net, and adjusts to user feedback (decided). Any site can get a free scan, every buyer type can sign up, and the free tier gives fixes away while Hobbes collects users and tests its hypotheses (D1, D3, D4).

The merged shape:

1. **Infrastructure** (R:33–53): Workers for the API and webhooks; D1 for accounts, memberships, billing, and the site list; one Agents SDK Durable Object per site holding that site's SQLite data, schedule, and live progress; R2 for raw captures, stage docs, and screenshots; Workflows for each analysis and fix job; Workers Analytics Engine for `<Hobbes />` beacons. Split by site from day one (R:143–159).
2. **Measurement, Hobbes-owned** (R:50, C:30): Hazel's Python tools ported unchanged into a container with pinned Chrome, Lighthouse 13.x, full axe-core, and a pinned SiteOne v2.x. 5 runs per page and device, median plus range stored, causes reported ahead of timings (R:175–191). The first scan of a URL uses the same full measurement; there is no quick scan (decided, §3.4). PSI and CrUX stay optional cross-checks (R:72, R:197).
3. **One fix pipeline** (merge of R:254–261 and C:31–38; see §3.2): fixability gate → research (read-only) → plan → build → re-run each finding's deterministic check and drop changes that fail it → diff review → platform checker and tests → PR → capped CI-retry commits. Each stage is a fresh Agent SDK `query()` that reads the previous stage's doc; only build can write. A complexity threshold turns a finding into a guidance card instead of code, and a never-touch list bars risky UI patterns. Start every stage on Claude Sonnet 5.5 behind AI Gateway; upgrade a stage to Opus 5.5 only where its checks fail too often (decided, R:51).
4. **Credentials stay out of the agent's reach** (merge, §3.3): Hobbes's Anthropic key is attached by the Worker on the way out (R:261); the GitHub installation token is used by deterministic code to clone and push, not by the agent (C:418).
5. **PR-bot habits developers trust** (C:39–44, C:356–357): one persistent findings list with "Fix selected" and "Won't fix"; stable finding IDs that dedupe and reopen on regression; grouped system PRs; a confidence block on every PR; self-pause when PRs go ignored; a prompt export per finding; the priority formula and each finding's file and line shown on the Findings screen.
6. **Never say "compliant"** (decided, C:45, R:265), with a deterministic banned-word check on every PR body, report, and email (C:254).
7. **Price** (decided, R:81, C:50–54): a per-site subscription in the $49–$150/month band with a monthly fix allowance; fixes beyond it metered under one hard cap the owner can see. Stripe subscriptions plus meters, with Stripe Managed Payments as merchant of record (R:312–314). The free tier includes a small monthly allowance of patch fixes (decided, §3.7).
8. **Buyers: a wide net** (decided, D1): agencies, freelancers, in-house teams, and merchants, all on the same account model. Hobbes watches who signs up, connects a repo, merges, and pays, and narrows from there. Both inputs expect agencies and freelancers to lead (R:362, C:55).
9. **GitHub is required for fixes** (decided, D2). hobbes.com includes an in-product guide for moving a Shopify theme into GitHub, so merchants without a developer can still connect.
10. **UX Swarm beta covers logged-in flows** (decided, §3.5): a test account's saved session, with checkout and payments blocked by code.
11. **`<Hobbes />` ships only when the owner asks** (decided, §3.6).

---

## 2. Where the inputs agree

| Topic | What both say | Where |
| --- | --- | --- |
| The bar | Linear's website and Apple Notes; every decision must improve UX, DX, and AX at once (decided) | R:11–23, C:5 |
| The gap | No product owns the full measure → fix → proof loop across performance, accessibility, SEO, security, and dependencies. Single-domain fix loops exist: [Seology](https://seology.ai/features/automatic-fixes), [Accessibility Audit & Code Fix](https://apps.shopify.com/accessify-ada-audit), [Agent Sean](https://github.com/seziro-team/agentsean), [ramp-ally](https://github.com/swayamasarawala/ramp-ally). Both note this rests on searches (inferred) | R:308, C:19–29, C:476 |
| Measurement is Hobbes-owned | Run open-source engines on Hobbes infrastructure; the before/after is the product's proof | R:50, R:177–191, C:30, C:428 |
| Lab and field side by side | Keep CrUX as an optional extra; `<Hobbes />` adds field data; nothing requires traffic | R:197, C:69, C:189 |
| Fix pipeline stages | claude-setup's research → plan → build → diff review, with the human gates replaced by checks (decided in the goal) | R:257, C:38 |
| Fixes run on Hobbes infrastructure | Not the customer's GitHub Actions: no setup in the repo, cost can be metered | R:79, R:235, C:66 |
| One GitHub App install | Replaces Hazel's PAT, secrets, label, and workflows. Renovate's onboarding PR and GitHub's scanner setup are the counter-examples | R:52–53, C:66, C:122, C:279 |
| Never claim compliance | The FTC finalized a $1M order against accessiBe in April 2025 ([FTC](https://www.ftc.gov/news-events/news/press-releases/2025/04/ftc-approves-final-order-requiring-accessibe-pay-1-million); R cites the same page as [ftc.gov](https://ftc.gov/news-events/news/press-releases/2025/04/ftc-approves-final-order-requiring-accessibe-pay-1-million)) | R:265, C:45–48, C:231–248 |
| Price band | Per-site subscription in $49–$150/month with a monthly fix allowance; metered fixes need a hard cap because Sentry Seer and Vercel Agent moved agent work to usage credits in 2026 and Vercel users report surprise charges | R:296–300, C:50–54, C:380–383, C:503 |
| Dependency bumps | Renovate and Dependabot are free, so bumps are bundled into system fixes, never a headline feature | R:299, C:53, C:280 |
| Dependency data | Use OSV, not Renovate's AGPL code: R picks [OSV-Scanner](https://github.com/google/osv-scanner) (Apache-2.0); C says use OSV data directly (inferred; confirm AGPL with counsel) | R:271, C:285 |
| `<Hobbes />` errors | Runtime errors feed the bug path; the script is not an error tracker or overlay, and never changes the page | R:206, C:164, C:251, C:505 (H6, 75%) |
| No customer cron | Cadence is set by the plan and by deploys: weekly by default, after every deploy, daily on higher tiers | R:73, C:281, C:413 |
| First buyer | Most Shopify merchants don't keep themes in git, so the reachable slice is merchants with a developer or agency (inferred); `/scope` must test it | R:353, R:362, C:55, C:501 (H2, 45%) |
| Per-fix cost is the key unknown | If a fix costs more than ~$10 in tokens, the allowance shrinks or the price rises. R estimates ~$1.50–$10 on Sonnet 5.5; Hazel's cycles recorded no token usage; you said not to spend on a measurement yet (decided, Q10) | R:62, R:300, R:375, C:485, C:503 |
| Logins use storage state | Playwright storage state ([Playwright auth](https://playwright.dev/docs/auth)), matching the scanner's `auth_context` | R:327, C:95, C:118 |
| Live progress | Stream progress (and the root cause) live; the per-site agent pushes state over WebSocket | R:49, C:166 |

---

## 3. Where they conflict

### 3.1 Proof before deploy, on Shopify

- **C:** the first value add is "every PR carries a measured before/after from its preview" (C:64), and it's in the pitch (C:17). H1b rests the moat on preview measurement (C:500).
- **R:** Shopify per-PR previews are hard: branches are connected to themes by hand; the CLI can push an unpublished theme but needs a Theme Access password ([Shopify CI/CD](https://shopify.dev/docs/storefronts/themes/tools/cli/ci-cd)); preview URLs can redirect under Lighthouse because `preview_theme_id` is stripped ([thread](https://community.shopify.dev/t/automatically-generate-theme-preview-links/24376)) (R:284). So the first Shopify release measures production before and after deploy only (Q7, R:372). Previews are free on Vercel, Netlify, and Cloudflare (R:284).
- **Decided (D3):** keep Shopify first and production-only before/after, as R resolved, but change the pitch for Shopify to "proves the fix with numbers after deploy, with one-click revert" until a Shopify preview spike passes. Don't market preview proof on a platform where it doesn't run.
- **Why:** C's own "Where Hobbes wins" table is the marketing source, and a promise the first release can't keep is the fastest way to lose trust. A possible route C surfaced: Accessibility Audit & Code Fix writes fixes to a duplicate theme (C:314). Hobbes could push the PR branch to an unpublished theme and measure that, using the owner's Theme Access password, without needing `themePublish`'s case-by-case exemption (R:52), which only gates publishing (inferred; the redirect report still needs testing). This is decision D3.

### 3.2 The fix pipeline's shape

- **R:** four stages, each a fresh Agent SDK `query()` reading the previous doc: research → plan → build → diff review; checks gate the PR (R:257–259).
- **C:** fixability gate → research (read-only) → plan → implement → checks → capped CI retry → PR, with **at most two sub-agents**, a read-only researcher and an implementer, from GitHub's lesson that a monolithic agent failed (C:31–38, C:100–111). Plus per-finding deterministic re-check before the PR (C:354), a complexity threshold → guidance card, and a never-touch list.
- **Pick (merge):** R's four fresh-context stages with C's additions (the order in §1 item 3). Read C's "two sub-agents" as two *roles*: research, plan, and diff review are read-only; only build writes.
- **Why:** the goal keeps a second-agent diff review (`01-goal.md`, Agent Process), and GitHub's failure was one agent doing everything, not too many fresh contexts. The role split keeps C's point (a read-only researcher can't damage code) without dropping the diff review.

### 3.3 Who holds the GitHub token

- **R:** the Workflow mints a one-repo installation token; the sandbox holds it and runs model-written code, so scope it to one repo, keep it short-lived, and limit egress to GitHub and the gateway (R:255, R:340).
- **C:** "the LLM never holds a credential or calls a write API" (from Agent Sean); deterministic code pushes the branch and opens the PR (C:337, C:355, C:418, C:435).
- **Pick (merge):** C's rule, with R's limits as defense in depth. Deterministic code clones, strips the credential from the remote, lets the agent edit, then pushes and opens the PR after the agent exits.
- **Why:** it shrinks the blast radius of a prompt-injected or confused agent to the working tree. Whether the Sandbox SDK's git helpers leave the token readable inside the container needs a spike (inferred).

### 3.4 URL → scorecard in under 60 seconds

- **C:** a URL is the whole signup and the first scorecard shows in under 60 seconds (proposed, C:49); open check whether one Lighthouse run plus a light crawl fits (C:483).
- **R:** a full analysis is 3 pages × 2 devices × 5 runs, ~25 s per run, and never two Lighthouse runs at once on one machine (R:59, R:184–185). Before proof of control, only one passive analysis runs (R:370). Unsigned bots on Shopify get "verify your connection" pages since 2026-05-07 (R:285), and a challenge page must fail the run, not be scored (R:335).
- **Decided: the robust version.** The first scan of a URL is the full measurement: 5 runs per device, median and range, plus axe, headers, and TLS. There's no quick scan. Two containers run at once, one per device, each doing its 5 runs back to back. That takes about 2 minutes (5 × ~25 s plus a 1–3 s cold start) and costs about $0.01 in compute (inferred, from R:59 and R:173). The 60-second target is dropped.
- **Why:** a quick number that later changes would teach the owner that Hobbes's numbers move, and the before/after is the product's proof (R:182). Running every run at once in parallel could finish faster, but 10 page loads at the same moment from datacenter IPs is exactly what Shopify's bot limits catch (R:285, R:335), and it breaks R's politeness rule (R:73) (inferred).
- **How the wait stays short in feel (inferred):** live progress shows each run as it lands. Deterministic findings that don't depend on timing (axe failures, missing headers, page weight, render-blocking resources) appear after the first run, because they don't wobble (R:186). The score appears once, when all 5 runs finish.
- **Capacity:** at 1 vCPU per container, the account's 100-vCPU limit (R:173) allows about 50 first scans at once. Beyond that, scans queue with a visible position (inferred).
- Shopify stores without a crawler signature: see D5.

### 3.5 Logged-in pages in the UX Swarm beta

- **C:** keep `auth_context` storage state "for the UX Swarm beta" and for scans (C:409, C:432).
- **R:** the beta covers public golden paths only; logged-in flows come later (decided, carry to `/scope`) (R:83, R:325). Shopify customer login and checkout sit behind hCaptcha and Cloudflare verification ([forum](https://community.shopify.dev/t/automated-e2e-tests-for-logged-in-checkout-and-customer-account-ui-extensions-get-stuck-on-hcaptcha-cloudflare-verification-whats-the-supported-approach/38209)), so the beta stops before checkout (R:328).
- **Decided: C, with dangerous actions blocked.** The UX Swarm beta and scans both reach logged-in pages through a saved browser session. This replaces R's earlier "public paths only" decision.
  - **Test account only.** The owner adds a dedicated test account, never a real customer's (`01-goal.md`, UX Swarm). Hobbes logs in once, saves the Playwright storage state, reuses it, and logs in again when it expires (C:95, [Playwright auth](https://playwright.dev/docs/auth)). Credentials and saved sessions are encrypted per site, with the master key as a Workers secret (R:329).
  - **Code blocks the dangerous actions, not the persona prompt.** The browser's request routing aborts checkout submission, payment, order placement, account or data deletion, email or password changes, and form posts that would message a real person (contact, reviews, newsletter). Reaching checkout counts as completing the golden path. This puts Hobbes's hard line in code: it never purchases, messages a real person, or deletes important work (`01-goal.md`, Business Rules) (inferred).
  - **Shopify sign-in is an emailed code.** New customer accounts sign in with a one-time six-digit code sent by email, with no password, and legacy password accounts are deprecated (verified 2026-12-04: [Shopify customer accounts](https://help.shopify.com/en/manual/customers/customer-accounts), [compare features](https://help.shopify.com/en/manual/customers/customer-accounts/upgrade/compare-features), [changelog, 2026-02-26](https://changelog.shopify.com/posts/legacy-customer-accounts-are-now-deprecated)). So the test account's email should be an inbox Hobbes reads, for example a per-site address routed to a Cloudflare Email Worker that hands the code to the login step (inferred; verify Email Workers before `/plan`).
  - **The captcha risk remains.** Shopify's login and checkout can show hCaptcha or Cloudflare verification to automated browsers (R:328). If the login step gets challenged, the fallback is for the owner to sign in once in a browser session Hobbes hosts, and Hobbes saves that session (inferred). Spike both login routes before committing the beta.
- **Why:** C's storage-state method is proven by GitHub's scanner (C:95), and logged-in flows are where much of the real friction is. Blocking dangerous actions in code keeps the hard line without asking the persona agents to behave.

### 3.6 "Nothing added to the repo" vs the `<Hobbes />` install PR

- **C:** "One install, zero files in the repo"; "the first thing Hobbes puts in the repo is a real fix" (C:66, C:279).
- **R:** every repo change Hobbes needs, including the script tag in `layout/theme.liquid` or the app shell, arrives as a Hobbes PR the owner merges (Q6, R:221, R:371).
- **Decided: only when the owner asks** (D6). The dashboard offers the script as one button. Hobbes opens the install PR only when the owner clicks it, and never adds config files.
- **What follows (inferred):** runtime-error bug jobs and Hobbes's own field data exist only for sites that opt in. Every other site uses lab data plus CrUX where CrUX has data (R:197). The first Hobbes PR is a fix unless the owner asks for the script first.

### 3.7 A free tier with fixes

- **C:** Seology's free plan includes 200 fixes/month and Accessibility Audit & Code Fix has 10 free credits, so a free Hobbes tier with no fixes "looks stingy"; a free tier with a few small fixes may be needed (C:376, C:503).
- **R / goal:** free = one analysis with the top findings; fixes cost ~$1.50–$10 each in tokens (R:62), and fixes are what cost money (R:66).
- **Decided: lean generous** (D4). The free tier includes a small monthly allowance of patch fixes per site, to collect users and test the hypotheses (H1a, H4, H5). This replaces the goal's "free = one analysis" hypothesis.
- **How the cost stays bounded (inferred):**
  - `/scope` sets the allowance once the first real fixes log their cost (Q10). At R's ~$1.50–$10 per fix (R:62), each free fix is a real expense.
  - The spend cap from §3.9 sits at the free allowance, so a free site can't run past it.
  - One global monthly budget for free fixes pauses new free fixes when it's spent, and the dashboard says so.
  - Free fixes need the GitHub App and proof of control (R:365–368), which limits abuse from throwaway sites.
- **Why:** Seology gives away 200 small fixes a month and Accessibility Audit & Code Fix gives away 10 credits (C:376), so a free tier without fixes looks stingy. What the free users do is the cheapest test of whether people want the full loop (H1a).

### 3.8 Which value adds lead the marketing

- **R:** for `<Hobbes />`, "lead with runtime errors in the marketing, not vitals" (R:221); the bar table lists one-button deploy and revert as a UX win (R:19).
- **C:** lead with proof before deploy, fixes in source, one install, and breadth (C:60); one-click revert is expected, not a selling point, because three competitors have it (C:65).
- **Pick:** C for the product's marketing; R's "lead with runtime errors" for the script's own install pitch. Revert stays a feature, not a headline.

### 3.9 Who sets the spend cap

- **R:** "a hard spend cap the user sets" (R:81, R:298).
- **C:** no settings; "one hard cap the owner can see" (C:412, C:431, C:441).
- **Pick (merge):** one cap, defaulting to the plan's allowance (no overage), which the owner can raise. That's one setting, and only for those who want overage.

### 3.10 Price anchors that disagree

| Anchor | R | C | Pick |
| --- | --- | --- | --- |
| Sentry Team | $26/month with 50K errors ([Sentry](https://sentry.io/pricing/)) (R:305) | $29/month; Business $89 ([pricing](https://sentry.io/pricing)) (C:146) | **Both right**: $26 billed annually, $29 monthly; Business $80 / $89 (verified, secondary, 2026-12-03: [last9](https://last9.io/blog/sentry-pricing/), [Activepieces](https://www.activepieces.com/blog/sentry-pricing-2026-developer-team-business-plans.md)) |
| accessiBe | From $49–$59/month ([Capterra](https://www.capterra.com/p/212877/accessiBe/pricing/)) (R:304) | accessWidget Micro $59/month (5k visits), Growth $179, Scale $479 ([vendor](https://accessibe.com/pricing)) (C:232) | **C**: the vendor's own page |
| DebugBear | ~$49–$125/month ([SaaSworthy](https://www.saasworthy.com/product/debugbear/pricing), [Software Advice](https://www.softwareadvice.com/website-monitoring/debugbear-profile/)) (R:303) | Not verified: [Toolradar](https://toolradar.com/tools/debugbear/pricing) $79/$125; [GetApp](https://www.getapp.com/it-management-software/a/debugbear/) $125/$249/$899; reviews "from $49" (C:178–184) | **Unverified**: the vendor page renders in JavaScript; billing is per pageview or test run ([billing docs](https://www.debugbear.com/docs/billing)) |

---

## 4. Facts and findings in only one input

### 4.1 From R: architecture and platform limits

- Agents SDK: each agent is a Durable Object with its own SQLite, schedules by delay, date, or cron, pushes state over WebSocket, and can start Workflows (verified: [Agent class](https://developers.cloudflare.com/agents/agent-class/), [Agents SDK v0.3.7](https://developers.cloudflare.com/changelog/2026-02-03-agents-workflows-integration)) (R:49). This replaces the goal's shared app database, separate progress object, and cron.
- Workflows: durable step-by-step runs that survive restarts and can sleep until a deploy lands, replacing `hobbes-review.yml`'s 60-second wait (code); up to 25,000 steps per instance (verified: [limits](https://developers.cloudflare.com/workflows/reference/limits), [changelog](https://developers.cloudflare.com/changelog/post/2026-03-03-step-limits-to-25k/)) (R:49).
- Containers: 1/16 vCPU to 4 vCPU and 12 GiB; CPU billed only when active; cold starts often 1–3 s; up to 100 vCPU and 400 GiB per account at once (verified: [pricing](https://developers.cloudflare.com/containers/platform/pricing/), [FAQ](https://developers.cloudflare.com/containers/faq/), [higher limits](https://developers.cloudflare.com/changelog/post/2025-09-24-higher-container-resource-limits)). Sandbox pricing = Containers + Workers + Durable Objects ([Sandbox pricing](https://developers.cloudflare.com/sandbox/platform/pricing)) (R:173).
- Sandbox SDK is 0.x with an announced 1.0 that changes the API (verified: [git workflows guide](https://developers.cloudflare.com/sandbox/guides/git-workflows/index.md)) (R:169). Mitigation: wrap sandbox calls in one module (R:349).
- Alternatives weighed: the UX Swarm stack (Next.js on Vercel, FastAPI and worker on Railway, Supabase) is fallback only; a Cloudflare + Supabase hybrid only if per-site agents prove too limiting (R:170–171).
- Cloudflare Browser Rendering (now Browser Run): $0.09 per browser-hour after 10 free hours ([pricing](https://developers.cloudflare.com/browser-rendering/pricing/)); no docs for Lighthouse on it and Chrome can't be pinned, so not for measurement; may suit UX Swarm later (R:193).

### 4.2 From R: data model (a sketch, not a commitment; decided, R:89)

```
D1 (global)
users            id, email, github_user_id?, created_at
sites            id, url, name, platform, repo_installation_id?, repo_full_name?,
                 production_branch, plan, stripe_customer_id, stripe_subscription_id,
                 control_proven_at?, control_method?, latest_score_json, latest_run_at
memberships      site_id, user_id, role (owner | member | operator), invited_by, created_at
invites          id, site_id, email, role, token_hash, expires_at, accepted_at?
stripe_events    event_id PRIMARY KEY, processed_at

Per-site agent SQLite
site_context     version, fields_json, drafted_by (hobbes | user), commit_sha, created_at
golden_paths     id, name, goal, position
golden_path_steps id, golden_path_id, position, url, intent
environments     id, kind (production | preview), url, pr_number?, created_at
analysis_runs    id, environment_id, trigger, status, tool_versions_json, raw_prefix, started_at, finished_at
scores           analysis_run_id, page_url, device, metric, median, low, high, runs
findings         id, analysis_run_id, finding_key, system, severity, evidence_r2_key, pages_json
jobs             id, kind, requested_by, status, model_per_stage_json, idempotency_key UNIQUE,
                 cost_tokens_in, cost_tokens_out, cost_usd_micros, started_at, finished_at
job_stages       job_id, stage, status, doc_r2_key, summary
job_findings     job_id, finding_id
pull_requests    id, job_id, number, branch, head_sha, state, merged_sha?
deployments      id, pull_request_id?, environment_id, kind (deploy | revert), requested_by,
                 merge_sha, live_at?, revert_of?
reviews          id, deployment_id, before_run_id, after_run_id, comment_url
runtime_errors   fingerprint, message, first_seen, last_seen, count
swarm_runs       id, job_id, golden_path_id, personas_json, completion_rate, margin, result_r2_key
usage_events     id, kind, quantity, stripe_meter_event_id?, created_at
audit_log        id, actor_user_id, action, target, created_at
```

Full version with comments at R:91–141. Real-user vitals go to Analytics Engine; evidence and docs to R2. Metered actions use one local transaction (balance check, job insert, enqueue) plus an idempotency key (R:140). C adds two fields this sketch lacks: a persistent "won't fix" state per `finding_key` (C:430) and a source file and line per finding (C:357) (merge).

Why split by site (R:145–159): storage per analysis ~55 KB with evidence inline, ~7 KB with evidence in R2 (Hazel's latest run had 26 findings (code)). One shared D1 hits its 10 GB cap in ~6 months at 1,000 sites daily and runs one query at a time (verified: [D1 limits](https://developers.cloudflare.com/d1/platform/limits)). Per-site Durable Object SQLite has 10 GB each with no account-wide cap (verified: [FAQ](https://developers.cloudflare.com/durable-objects/reference/faq)); ~20 GB after a year ≈ $3/month at $0.20/GB-month beyond 5 GB, and ~1.8M row writes/month fit in the 50M included (verified: [pricing](https://developers.cloudflare.com/durable-objects/platform/pricing)). Supabase Pro is $25/month with 8 GB, then $0.125/GB (one page says $0.195) (verified: [Supabase pricing](https://supabase.com/pricing)). Money doesn't decide it; isolation and no later migration do. The cost: cross-site screens read `latest_score_json` in D1, and schema changes run per agent on wake.

### 4.3 From R: costs (inferred from verified unit prices, R:55–66)

| Unit | Estimate |
| --- | --- |
| One analysis (3 pages × 2 devices × 5 runs, plus axe and a small crawl) | $0.03–$0.08 compute; `standard-2` ≈ $0.000036/s ([Containers pricing](https://developers.cloudflare.com/containers/platform/pricing/)) |
| Weekly analysis, 100 sites | ~$15–$35/month |
| Daily analysis, 1,000 sites | ~$900–$2,400/month; cadence is the main compute lever |
| One patch fix on Sonnet 5.5 | ~$1.50–$10 in tokens; Sonnet 5.5 is $2 / $10 per million in / out, cache reads $0.10 ([Claude pricing](https://platform.claude.com/docs/en/about-claude/pricing)); Hazel allowed up to 150 turns (code). Double on Opus 5.5 |
| One fix sandbox | ~$0.05–$0.20 (10–30 minutes) |
| One million `<Hobbes />` beacons | ~$0.55: $0.25 per million Analytics Engine writes ([rates](https://www.cloudflare.com/en-ca/rates/)) + $0.30 per million Worker requests beyond 10M included in the $5/month plan ([Workers pricing](https://developers.cloudflare.com/workers/platform/pricing/)) |

### 4.4 From R: measurement

- Lighthouse is Apache-2.0 ([Wikipedia](https://en.wikipedia.org/wiki/Lighthouse_(software)), [ecosyste.ms](https://awesome.ecosyste.ms/projects/github.com%2Fgooglechrome%2Flighthouse)); axe-core is MPL-2.0 ([licenses.dev](https://licenses.dev/npm/axe-core/4.7.0)). Using both unmodified in a hosted product shouldn't oblige publishing Hobbes's code (inferred; a lawyer should confirm) (R:178).
- Lighthouse 13.6.0 reported 2026-10-27; needs Node 22.19+ ([newreleases](https://newreleases.io/project/npm/lighthouse/release/13.6.0), [Lighthouse 13 blog](https://developer.chrome.com/blog/lighthouse-13-0)) (R:179).
- Full axe-core on every golden page through Playwright (decided), since Lighthouse runs only a subset (inferred) (R:180).
  - *Changed in `08-measurement-container-plan.md` (decided 2026-12-04): axe runs through `@axe-core/puppeteer`, not Playwright. Lighthouse already drives Chrome through Puppeteer, so this avoids a second browser driver, and the axe-core version is the same either way.*
- PSI uses 1.2× CPU slowdown, local Lighthouse 4×; the same page can range 45–55 in one tool and 50–75 in another ([DebugBear](https://www.debugbear.com/blog/why-is-my-lighthouse-score-different-from-pagespeed-insights)). `BASELINE.md`'s pass bar was set against PSI (code) (R:182).
- Noise, cheapest first (R:184–189): control the machine and record `benchmarkIndex` ([Lighthouse variability](https://github.com/GoogleChrome/lighthouse/blob/master/docs/variability.md)); median of 5 is about twice as stable as 1; lead with near-deterministic causes (bytes, requests, blocking resources); compare distributions with a confidence interval, interleaving A/B when both versions are live; let field data settle it; network replay only if needed.
- The pass bar becomes per-metric thresholds on the median, calibrated by running PSI and Hobbes side by side on Hazel for a few weeks; the 0–100 score stays on the scorecard but doesn't decide pass or fail (R:191).
- SiteOne is MIT and a single Rust binary since v2.0.0; v2.5.1 released 2026-06-27 (secondary: [dev.co](https://dev.co/testing/open-source/siteone-crawler), [SiteOne docs](https://crawler.siteone.io/introduction/overview/)). Pin version and checksum instead of `latest` (code) (R:195).
- CrUX covers only "sufficiently popular" origins, threshold unpublished ([CrUX methodology](https://developer.chrome.com/docs/crux/methodology)), so small stores often lack it (R:197).

### 4.5 From R: the `<Hobbes />` script

- `web-vitals` 6.2.3 is ~2 KB brotli ([npm](https://npmjs.com/package/web-vitals), [Snyk](https://security.snyk.io/package/npm/web-vitals)) (R:205).
- Weak as the only proof of control: on Shopify, adding it needs theme access, same as repo access (inferred) (R:207). This overturns the goal's proposal that its first beacon proves control.
- Consent: the CNIL exemption for audience measurement requires use only on the operator's behalf and anonymous statistics ([CNIL sheet 16](https://www.cnil.fr/en/sheet-ndeg16-use-analytics-your-websites-and-applications)) (R:214).
- Design (decided, R:217–221): sends only metric name and value, path without query or fragment, mobile/desktop; for errors, message, file and line, stack hash. No cookies, storage, fingerprinting, or visitor ID; the Worker drops IP and user agent; data is never pooled across sites. Hobbes must measure and show its own tag's cost (R:213). ~1–2 weeks to build (inferred) (R:215).

### 4.6 From R: harness and model

- The Agent SDK is the Claude Code harness as a library and spawns a `claude` CLI process ([hosting docs](https://code.claude.com/docs/en/agent-sdk/hosting)); Cloudflare tutorials clone a repo into a sandbox, run Claude Code, and read back the diff ([coding agent runner](https://developers.cloudflare.com/sandbox/get-started/build-a-coding-agent-runner/), [Claude Code on Sandbox](https://developers.cloudflare.com/sandbox/tutorials/claude-code/)) (R:51).
- Subscription tokens can't power another product; Anthropic tells Agent SDK builders to use API keys ([legal and compliance](https://code.claude.com/docs/en/legal-and-compliance); [The Register, 2026-02-20](https://www.theregister.com/2026/02/20/anthropic_clarifies_ban_third_party_claude_access)) (R:51).
- Cloudflare's Sandbox hosts Claude Code, OpenAI Codex, OpenCode, Pi, Cursor, Devin, Claude Managed Agents, and the OpenAI Agents API ([Sandbox coding agents](https://developers.cloudflare.com/sandbox/coding-agents/)) (R:225).
- OpenCode: 75+ models including Workers AI; AI Gateway with the Worker attaching the key ([OpenCode on Sandbox](https://developers.cloudflare.com/sandbox/coding-agents/opencode/)); reads `.claude/skills` ([OpenCode skills](https://opencode.ai/en/docs/skills)); prefers `AGENTS.md` and would need commands rewritten ([OpenCode rules](https://mintlify.com/anomalyco/opencode/rules), [comparison](https://horadecodar.com.br/skills-claude-code-opencode/)). The path to cheaper models once an eval exists (R:232).
- Claude Managed Agents with a Cloudflare environment ([guide](https://developers.cloudflare.com/sandbox/coding-agents/claude-managed-agents/)); environments install apt, npm, pip ([environments](https://platform.claude.com/docs/en/managed-agents/environments)); beta, $0.08 per session-hour on top of tokens ([announcement](https://claude.com/blog/claude-managed-agents)). Fallback only (R:233).
- Codex: OpenAI models only via the Responses API; rejected for now. The customer's Actions: rejected (R:234–235).
- Models (R:239–247): Sonnet 5.5 $2/$10 (start); Opus 5.5 $4/$20, cache reads $0.20 (upgrade; also try low effort); Haiku 5.5 $0.10/$0.50 (swarm personas, PR summaries); Kimi K2.6 on Workers AI ~$0.95/$4.00, cached $0.16 (secondary: [usagepricing](https://www.usagepricing.com/blueprint/cloudflare-workers-ai)); DeepSeek V4 Flash $0.44/$1.32 ([Workers AI pricing](https://developers.cloudflare.com/workers-ai/platform/pricing/)). Cache writes 1.25× for 5 minutes, 2× for 1 hour; Batch halves price but isn't interactive ([prompt caching](https://platform.claude.com/docs/en/build-with-claude/prompt-caching), [batch](https://platform.claude.com/docs/en/build-with-claude/batch-processing)).
- SWE-bench Verified is saturated: Opus 5 97.0%, DeepSeek V4 Pro 96.4%, Kimi K3 93.4%; its maintainer stopped running new models ([Vals.ai](https://www.vals.ai/benchmarks/swebench)). Only Hobbes's own eval can separate models; change harness and model one at a time (R:250–252).
- Theme Check has been built into the Shopify CLI since January 2024 ([verified](https://shopify.dev/docs/storefronts/themes/tools/theme-check/migrate)) (R:256).

### 4.7 From R: legal, dependency, and security checks

- About 3,117 federal ADA website suits in 2025, up ~27%, ~70% against e-commerce (mostly vendor sources: [Level Access](https://www.levelaccess.com/blog/2024-u-s-web-accessibility-litigation-key-trends-and-strategies-for-mitigating-risk/), [accessiBe](https://accessibe.com/blog/knowledgebase/accessibility-lawsuits-impact-for-ecommerce)); the European Accessibility Act enforceable since 2025-06-28 and covers e-commerce ([BCLP](https://www.bclplaw.com/en-US/events-insights-news/website-accessibility-requirements-in-the-us-and-eu.html)) (R:266).
- Deterministic legal signals: axe failures; trackers or cookies before consent; missing privacy, terms, refund, and shipping pages; a missing "Do Not Sell or Share" link for California-targeting sites (R:267).
- OSV-Scanner covers 11+ ecosystems and 19+ lockfile types, checks licenses, and its `fix` is experimental (R:271).
- npmscan.com: free behavior-based malicious-package scanner by one indie developer, November 2025 ([Indie Hackers](https://www.indiehackers.com/product/npm-scan)); Socket Team $25/developer/month (secondary: [Socket pricing](https://socket.dev/pricing)) (R:272).
- Shopify themes: Theme Check, a scan of vendored JS in `assets/`, and a list of app embeds (R:273).
- Passive site checks on any site (headers, TLS, cookie flags, mixed content, SRI); exposed-file probes only after control is proven and the terms authorize them (R:274).

### 4.8 From R: platforms, deploy signals, and bot access

- Deploy = merge on every target: Shopify's GitHub integration syncs the connected branch ([Shopify GitHub integration](https://shopify.dev/docs/storefronts/themes/tools/github)); publishing via Admin API needs `write_themes` plus a case-by-case exemption ([`themePublish`](https://shopify.dev/docs/api/admin-graphql/latest/mutations/themePublish)) (R:52).
- "It's live" signals (R:283): Shopify none (poll the storefront); Vercel via GitHub deployment statuses ([Vercel for GitHub](https://vercel.com/docs/git/vercel-for-github)); Netlify via commit statuses and checks, not Deployments ([Netlify notifications](https://docs.netlify.com/deploy/deploy-notifications/), [thread](https://answers.netlify.com/t/deploy-preview-as-deployment-environments-on-github/93131)); Cloudflare via check runs ([Workers Builds](https://developers.cloudflare.com/workers/ci-cd/builds/git-integration/github-integration/), [Pages](https://developers.cloudflare.com/pages/configuration/git-integration/github-integration/)). Cloudflare preview URLs per commit and branch ([changelog](https://developers.cloudflare.com/changelog/2025-07-23-workers-preview-urls)). One signal reader covers all three hosts (R:289).
- Shopify bot access: stricter unsigned-bot limits since 2026-05-07 ([forum](https://community.shopify.dev/t/theme-dev-proxy-intermittently-returns-403-verify-your-connection-since-may-7-2026-bot-rate-limit-change/34440)); a merchant-created crawler signature under Online Store → Preferences → Crawler access, three headers ([changelog](https://changelog.shopify.com/posts/authorize-custom-crawlers-and-tools-with-new-crawler-access-keys)), lasting at most 3 months and not renewable ([Lumar](https://help.lumar.io/hc/en-us/articles/47435078768657-Crawling-Shopify-Websites-with-Lumar), [Sitebulb](https://support.sitebulb.com/en/articles/12232037-crawling-shopify-websites-with-sitebulb)) (R:285). Hobbes emails before expiry (R:23).
- Web Bot Auth: Shopify says sign with it and no Cloudflare enrollment is needed ([Shopify dev changelog](https://shopify.dev/changelog/posts/bots-and-agents-should-identify-themselves-via-web-bot-auth)), but developers report rejected signatures and 429s ([rejected](https://community.shopify.dev/t/web-auth-auth-valid-signatures-not-accepted/36894), [429](https://community.shopify.dev/t/third-party-web-bot-auth-crawler-coralbay-uk-signature-validates-but-shopify-storefronts-return-429/38542)). Register Hobbes's keys anyway; they help on Cloudflare-fronted sites ([Web Bot Auth](https://developers.cloudflare.com/bots/concepts/bot/signed-agents/web-bot-auth/)) (R:291).
- Datacenter traffic gets blocked by IP reputation and fingerprint ([Checkly](https://www.checklyhq.com/blog/monitoring-shopify-store-playwright-checkly)); detect challenge pages and fail loudly (R:335).
- GitLab and Bitbucket: not researched; skip until a customer asks (R:292).

### 4.9 From R: billing, context fields, UX Swarm, and resolved questions

- Stripe Billing pay-as-you-go fee 0.7% ([Stripe Billing pricing](https://stripe.com/en-us/billing/pricing)); the pricing-plans API is in preview ([pricing plans](https://docs.stripe.com/billing/subscriptions/usage-based/pricing-plans)), so use stable meters; Managed Payments adds 3.5% and handles global indirect tax ([Stripe support](https://support.stripe.com/questions/managed-payments-pricing)) (R:312–314).
- Other anchors: AudioEye from $49/month ([Software Advice](https://softwareadvice.com/website-accessibility/small-business)); Siteimprove unpublished; Snyk Team $25 per contributing developer, 5–10 developers ([Snyk](https://snyk.io/pricing/)) (R:304–306).
- Context fields (R:316–321): keep a field only if a stage reads it and a past Hazel plan would change without it. Required and detected: URL, repo, platform, production branch, golden paths, commands. Optional with defaults: priorities, people and sign-off, brand constraints, never-touch paths. Run `/claude-api prompt-audit` on the three files during the port.
- UX Swarm: TOTP MFA can be automated with a stored seed ([Checkly](https://checklyhq.com/docs/learn/playwright/authentication)); treat storage state and seeds as passwords; encrypt credentials per site with the master key as a Workers secret (R:327–329).
- Resolved (R:363–375): Q2 GitHub App sign-in plus email codes; Q3 Agent SDK in Sandbox on Sonnet 5.5, no Managed Agents trial; Q4 proof of control = Shopify crawler signature, or App install plus the host's deploy serving the URL, with DNS TXT as fallback; Q5 one passive scan before proof; Q6 repo changes as Hobbes PRs; Q7 Shopify production-only before/after; Q8 consent settled by design (lawyer read before EU launch); Q9 Managed Payments; Q10 no cost baseline yet.

### 4.10 From R: hardest parts and risks

Hardest (R:335–340): clean measurement from a datacenter; stable scores; knowing when a Shopify deploy is live (Hazel used a human label (code)); fix quality without a human gate (many themes have no tests; Hazel has none (code)); porting claude-setup to run unattended (every question needs a default, every stage a machine-checkable "done"); sandbox security, plus a membership check on every D1 request.

| Risk | Likelihood | Mitigation |
| --- | --- | --- |
| Shopify tightens bot access; signatures stay manual and expire | High | Detect challenge pages; email before expiry; keep testing Web Bot Auth |
| Fix cost higher than estimated | Medium | Sonnet 5.5 first; token budgets; meter beyond allowance; log cost per stage |
| Sonnet 5.5 fails checks too often | Medium | Upgrade that stage to Opus 5.5 |
| Sandbox SDK 1.0 changes the API | High | One wrapper module, or Managed Agents |
| Accessibility claims create liability | Medium | Never say "compliant"; terms say findings aren't legal advice |
| Lighthouse differs from PSI | High | Show engine and version; link PSI; lead with causes and ranges |
| A one-click deploy breaks a live store | Medium | Re-measure; one-click revert; flag regressions |
| Merchants don't use GitHub | High | Sell to agencies; `/scope` tests it |
| First release too big | High | Cut previews, UX Swarm, and the script to fast follow if the first customer doesn't need them |

(R:342–354)

### 4.11 From C: competitors

- **GitHub accessibility-scanner** ([README](https://github.com/github/accessibility-scanner)) (C:88–131): MIT Action in public preview at `@v3`; axe or `accesslint` via Playwright; one issue per finding or grouped, assigned to Copilot for a PR; reopens returning findings unless `wontfix`; logs in with credentials or `auth_context`; needs a workflow, a fine-grained PAT, and Actions minutes. Copilot will likely commoditize the accessibility fix step (inferred).
- **GitHub's internal accessibility agent** ([blog, 2026-05-15](https://github.blog/ai-and-ml/github-copilot/building-a-general-purpose-accessibility-agent-and-what-we-learned-in-the-process/)): 68% of 3,535 PRs resolved. Worked: two sub-agents, fixed phases, template schemas, complexity score → guidance-only, no code for drag and drop, toasts, rich text editors, tree views, or data grids. Failed: a monolithic agent, vague "best practices" instructions, antipattern bias, the agent "desperately wanting to produce content" (countered with anti-gaming rules), token cost. Only 35 of 55 WCAG A/AA criteria are deterministically checkable. Curated fixed findings were its "strongest asset"; Hazel's cycles are Hobbes's equivalent (C:452).
- **Sentry Seer** ([Autofix docs](https://docs.sentry.io/product/ai-in-sentry/seer.md), [Seer budget](https://docs.sentry.io/pricing/quotas/manage-seer-budget), [pricing](https://sentry.io/pricing)) (C:133–168): root cause → editable solution → diff → PR; capped CI follow-up commits; responds to `@sentry` comments; auto-runs for issues with ≥10 events in 14 days and a high fixability score; stop-stage setting; handoff to Claude Code, Cursor, or Copilot. Seer is $40 per active contributor (2+ PRs/month, bots excluded) until 2026-12-08, then usage credits through a "Seer Wallet" with a daily limit; Seer Code Review is removed that day.
- **DebugBear** ([homepage](https://www.debugbear.com)) (C:170–199): scheduled Lighthouse, RUM, CrUX, uptime, INP debugging, change alerts, "Experiments" that preview an optimization without deploying, and AI prompts for Claude Code or Cursor; no automated fixing. Self-hosted Lighthouse plus RUM is a proven shape at this price (inferred).
- **Hyperspeed** ([App Store](https://apps.shopify.com/hyperspeed), [pricing](https://hyperspeed.me/pricing)) (C:201–227): 4.8 from 175 reviews, listed since 2019; Essentials $59/month flat with a 7-day trial; Professional $150/month with 100k pageviews then $1.50 per 1k; requests theme and script-tag access; "no coding". One review reports mobile PSI ~30 → 70+ (third-party). Steal "app optimization" as a finding class; app embeds are often the worst offenders (inferred).
- **accessiBe** ([pricing](https://accessibe.com/pricing), [accessFlow](https://accessibe.com/pricing/accessflow)) (C:229–254): its widget page says it "does not resolve every accessibility issue"; accessFlow is a demo-sold developer product, a move toward source fixes (inferred); the FTC order also barred disguising ads as independent reviews. Banned words and replacement wording are in `01-goal.md` Business Rules (decided).
- **Renovate / Dependabot** ([Renovate docs](https://docs.renovatebot.com/), [Mend-hosted](https://docs.renovatebot.com/mend-hosted/overview/), [Dependabot](https://docs.github.com/en/code-security/dependabot/dependabot-security-updates/about-dependabot-security-updates), [GitHub pricing](https://github.com/pricing)) (C:256–289): Renovate AGPL-3.0, docs at v45.14.1; does nothing until the onboarding PR merges; Dependency Dashboard issue with checkboxes; one PR per dependency unless `groupName`; hourly cron with IANA timezone; Merge Confidence badges from Mend-wide data; Community Cloud free with 1 job at a time, every 4 hours, 30-minute timeout. Dependabot bumps to the minimum patched version, never mixes ecosystems or security with version updates, and stops when ignored. Hobbes needs a job concurrency and timeout model per tier.
- **Seology** ([automatic fixes](https://seology.ai/features/automatic-fixes), [pricing](https://seology.ai/pricing), [homepage](https://seology.ai/)) (C:295–308): audits any public URL with no account; scans a GitHub repo (up to 50 files, Next.js-oriented) or a Shopify store; one branch, file, and commit per fix, never merges, no PR on unchanged or unreadable output; Shopify field edits with 90-day undo and Plan / Approve / Automatic modes; WordPress audit-only; honest disclaimers ("score changes do not prove ranking gains"). Free (1 store, 200 fixes, 30 AI actions), $29 (3 stores, 3,000 fixes), $99 (10 stores, 15,000 fixes, white-label).
- **Accessibility Audit & Code Fix** ([App Store](https://apps.shopify.com/accessify-ada-audit)) (C:310–323): accessify.app, launched 2026-05-12, 5.0 from 4 reviews; audits Liquid/CSS and rendered pages with file, line, and snippet; "45+ WCAG rule audit", engine unnamed; delivers via duplicate theme with revert, PR (Advanced+), or patch (free); credits: free 10, $49/100, $99/400 with PRs, $149/1,200. Its "ADA Compliance Scanner" title and "compliance report" break Hobbes's wording rule.
- **Agent Sean** ([README](https://github.com/seziro-team/agentsean)) (C:325–340): 425 checks in 25 detector families; robots-respecting crawler plus Search Console, Analytics, PageSpeed, CrUX; weekly and after deploys; published priority formula; PRs, CMS APIs, Shopify SEO fields ("theme writes refused"), or a Worker overlay; autonomy tiers T1–T4; 7-day observe-only period; snapshot → apply → verify → record, a 15-check validator, `sean revert <id>`; bring-your-own-key, LLM for "judgement only" and never holds a credential; `npx agentsean audit <url>`; AGPL core with `ee/`; Cloud $9/month, Team $14.99/seat; 1 star, 59 commits.
- **ramp-ally** ([README](https://github.com/swayamasarawala/ramp-ally)) (C:342–344): planned URL + repo → Playwright and axe → NVIDIA Nemotron writes changes → re-run axe → keep passing changes → one PR. Still a skeleton; MIT; 3 commits, 0 stars.
- **Vercel Agent** ([pricing docs](https://vercel.com/docs/agent/pricing), [changelog](https://vercel.com/changelog/vercel-agent-has-updated-pricing), [community](https://community.vercel.com/t/beta-vercel-agent-code-reviews-auto-billed-me-on-demand-charges-621-19/51433)) (C:380–383): token pass-through plus a fee; Observability Plus includes 10 investigations per cycle; no pre-loaded wallet since 2026-06-30 (search excerpts only).
- **Lighthouse Agentic Browsing** ([Chrome docs](https://developer.chrome.com/docs/lighthouse/agentic-browsing), [DebugBear](https://www.debugbear.com/blog/lighthouse-agentic-browsing)) (C:384–387): experimental pass/fail category since Lighthouse 13.3 (May 2026), needs Chrome 150+; checks the accessibility tree, layout shifts, WebMCP, and `llms.txt`. Deferred as a later finding class.
- **Hand-run agent PRs** ([Devin](https://github.com/adotak/vitadrive/pull/29), [Claude](https://github.com/M-anil111/seat-outlet/pull/87)) (C:388–390): the real substitute is a developer with Claude Code and an afternoon (inferred). Hobbes beats it on proof, memory, schedule, and breadth.

### 4.12 From C: product ideas the simplicity filter kept or cut

Kept, beyond §1 (C:396–423): stable finding IDs with reopen on regression; capped CI-retry commits; the banned-word check; codebase memory across jobs as a value add (inferred, C:71); honest coverage showing automated checks beside a manual-review list (C:70); one finding format for Hobbes's agent and the customer's agent (C:199); Shopify-specific agent rules for app embeds and theme sections (inferred, C:227); a `hobbes` CLI confirmed by no-account audits elsewhere (C:359).

Cut: owner-set stop stages; a spend wallet (reshaped into the allowance and cap); customer cron; an onboarding PR; traffic-based pricing; execution modes or autonomy tiers; an observe-only first week; fix credits. Deferred: Agentic Browsing.

### 4.13 From C: hypotheses (subjective probabilities, none from customer data, C:488–506)

| # | Hypothesis | Now (range) |
| --- | --- | --- |
| H1a | Owners pay for the full loop above single-domain tools | 50% (35–65) |
| H1b | Measurement and proof stay a durable moat | 25% (15–40); the moat may be curated fix data and per-site memory |
| H2 | First buyer is agencies and freelancers | 45% (30–60) |
| H3 | Shopify merchants via the App Store, against Hyperspeed | 25% (10–40); in-house teams at mid-size brands are an untested third buyer |
| H4 | $49–$150 per site with a fix allowance | 40% (25–55); at ~$10+ per fix the allowance holds 2–5 fixes |
| H5 | A prompt export is expected and doesn't cannibalize fixes | 40% (25–55) |
| H6 | `<Hobbes />` errors stay a bug-path input | 75% (65–85) |
| H7 | Agentic Browsing sells in 2027 | 20% (10–35) |

Three cheap checks move most of the table: the per-fix cost from Hazel, the share of Shopify stores with a GitHub-connected theme, and five agency interviews (C:492–495).

### 4.14 Still unverified (union of R:391–394 and C:467–486)

- Whether axe-core is modified inside Lighthouse's bundle (only matters if Hobbes ships modified axe files, which it won't).
- Whether a script that stores nothing needs EU consent (lawyer read before an EU launch).
- How quickly Shopify serves a merged theme change (spike during build).
- Whether Shopify accepts a third party's own signature keys.
- DebugBear's prices; whether Hyperspeed edits theme files; Vercel Agent figures beyond excerpts; the Copilot plan price the scanner needs; Accessibility Audit & Code Fix's engine; whether Seology's free plan opens GitHub PRs; what Agent Sean's "verify" measures.
- That AGPL rules out reusing Renovate or Agent Sean code (confirm with counsel).
- How often a full first scan (two devices at once) gets challenged on an unsigned Shopify store; the share of Shopify stores using the GitHub integration; the real per-fix token cost.
- Whether a Cloudflare Email Worker can receive Shopify's login codes for a test account, and whether Shopify's login challenges automated browsers (§3.5).

---

## 5. Decisions you need to make

You decided all six in your notes on 2026-12-04. The rule across them: the first launch follows this research and casts a wide net, and feedback can change any of these later (decided).

- [x] **D1. Who is the first buyer? Decided: a wide net.** Sign up agencies, freelancers, in-house teams, and merchants. The account model already serves all of them (`01-goal.md`, User Roles), and the URL scan works on any site. Hobbes records which kind of account signs up, connects a repo, merges a PR, and pays, and narrows the pitch to whoever converts (inferred: sites per account separates agencies from single-site owners without asking a signup question). Both inputs still expect agencies and freelancers to lead (H2, 45%). *Unblocks*: `/scope`, the onboarding flow, the pitch. *Still open*: the five agency interviews and the share of GitHub-connected Shopify themes, now as checks on the launch, not gates before it.
- [x] **D2. Does a no-GitHub Shopify-app path belong on the timeline? Decided: no. Fixes need GitHub, and hobbes.com includes an in-product guide for moving a Shopify theme into GitHub.** What the guide has to cover (verified 2026-12-04):
  - Connecting: in the theme library, Add theme → Connect from GitHub, then pick the account, the repo, and the branch. Only repos the merchant can write to qualify. A disconnected branch can't be reconnected to the same theme; reconnecting adds a new theme ([Shopify GitHub integration](https://shopify.dev/docs/storefronts/themes/tools/github)).
  - Getting the live theme into a repo: Shopify publishes no one-step path. The known route is to download the live theme (Shopify emails a link) or pull it with the Shopify CLI, commit the files to a new repo, then connect the branch. That creates a new theme in the library, which the merchant publishes once Shopify finishes syncing ([community thread](https://community.shopify.com/t/how-do-i-push-an-existing-theme-to-a-github-repo/638322); Shopify's own guidance is to connect `main` and publish the resulting theme: [version control](https://shopify.dev/docs/themes/best-practices/version-control)).
  - Caveats: the integration supports only Shopify's default theme folder structure, and one report says files added with `shopify theme push` can be missing from the commit ([thread](https://community.shopify.dev/t/github-integration-ignores-new-files-added-via-shopify-theme-push/37428)).
  - Publishing the connected copy changes the live store, so the guide should have the merchant preview it first (inferred).
  - *Unblocks*: `/scope`'s platform roadmap. `sites.repo_*` stays optional, because a site exists for its free scan before a repo is connected, but every fix requires it. H3 (an App Store path) drops out of the first launch.
- [x] **D3. What does Shopify's first release promise as proof? Decided: (a).** On Shopify, a production before/after plus one-click revert. Preview proof is marketed only where it runs: Vercel, Netlify, and Cloudflare (§3.1). The Shopify preview spike (unpublished theme with the owner's Theme Access password) stays open as the next step if users ask for proof before deploy. Since any site can get a free scan, signups from other platforms show which platform to add next (inferred). *Unblocks*: the pitch line, the first-release feature list, the review flow.
- [x] **D4. Does the free tier include fixes? Decided: yes, generously.** A small monthly allowance of patch fixes per site, bounded as described in §3.7. *Unblocks*: pricing tiers and the Stripe design. *Still open for `/scope`*: the allowance's size and the global free budget, once the first fixes log their cost.
- [x] **D5. What does a URL scan do on Shopify before the merchant creates a crawler signature? Decided: run it for anyone, and be honest when Shopify blocks it.** Hobbes runs the full scan (§3.4), signed with its own Web Bot Auth keys anyway (R:291). If a run hits a challenge page, Hobbes fails that run instead of scoring it (R:335) and says plainly that Shopify blocked the scan. For the store's owner, it shows the one guided step to create the crawler signature. *Unblocks*: the first impression and the onboarding order. *Still open*: how often an unsigned scan gets challenged (§4.14).
- [x] **D6. When does the `<Hobbes />` install PR go out? Decided: only when the owner asks** (§3.6). *Unblocks*: the install flow. Runtime-error bug jobs start only on sites that opted in.
