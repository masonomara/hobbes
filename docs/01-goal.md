# Hobbes Goal

Sources:
- **(code)**: seen in source, config, workflows, or schema under `reference-projects/`.
- **(inferred)**: taken from names, structure, or in-repo prose (READMEs, guides, `ARCHITECTURE.md`) that the code doesn't confirm.
- **(decided)**: you decided it in your notes on 2026-12-03.
- **(proposed)**: my recommendation, unconfirmed. Anything that depends on current facts still needs research. Each one is tracked under Open Questions.

We are in exploration. Business rules, algorithms, integrations, pricing, and context fields are all provisional, and research can overturn any of them (decided).

## Project Context (core)

Hobbes is a new codebase. `reference-projects/` is reference only (decided). Hobbes will be both a GitHub App and a hosted dashboard at hobbes.app (decided). Hazel's toolchain is the canonical Hobbes v1 to port from (decided).

This repo has no code for the new product yet. It holds `PROTOCOL.md`, the `.claude/commands/` build workflow, and five reference projects in `reference-projects/` (code): three systems, two of them with deployed versions.

**1. Hobbes v1: a web-baseline and agentic-fix system that runs in a client's repo.**
- `reference-projects/hazel/hobbes` is the canonical version (decided). It runs on the pilot, a Shopify Dawn v13.0.1 fork for one boutique storefront. It has a Python toolchain (`hobbes/tools/`), a `hobbes.toml` config, six stage templates, operator guides, and two GitHub Actions workflows. Ten cycle folders run from 2026-06-25 to 2026-11-24 (code).
- `reference-projects/hobbes` is an older, markdown-only kit with the same `CLAUDE.md` persona and `hobbes/` context files, but no tools (code). Hazel's version supersedes it (decided).
- What it does: it measures a live site's performance, accessibility, best practices, SEO, and security headers against a fixed bar, and catalogs every failing check deterministically. A Claude agent then groups the findings into systems, ranks them by leverage, writes the fix, and opens one PR. After a human publishes and labels the PR, Hobbes re-measures and comments the before/after on it (code: workflows and tools).

**2. UX Swarm: synthetic UX testing with LLM personas.**
- `reference-projects/ux-swarm` is a CLI published as `ux-swarm` v1.1.2 on PyPI, with an npm wrapper around the Python tool (code: `pyproject.toml`, `npm/`). `swarm <url|image> <task>` sends weighted personas at a target. In browser mode they drive a live Playwright session. In screenshot mode they judge an image with LLM vision. The CLI reports the completion rate, a per-persona breakdown, ranked friction points, and the cost (code).
- `reference-projects/ux-swarm-private` is the same CLI core plus a hosted product: a Next.js web app, a FastAPI API, a Playwright worker, Supabase, and Stripe token packs (code). Its `src/ux_swarm/` and `tests/` are byte-identical to the public CLI's (code).

**3. claude-setup: the Claude Code build process you use on every project.**
- `reference-projects/claude-setup` holds `PROTOCOL.md`, `CLAUDE.md`, `docs/README.md`, `docs/templates/goal-template.md`, and 18 commands in `.claude/commands/` (code). This repo's own `PROTOCOL.md`, `CLAUDE.md`, and commands are byte-identical copies (code).
- `PROTOCOL.md` runs eight gated stages: frame → research → scope → plan → build → refine → review → launch. Each stage starts in a fresh session, writes a numbered doc in `docs/`, and ends with a commit. A human gate (answered questions, resolved notes, ticked boxes, passing checks) closes each stage. Shortcuts cover a small change, a bug with a known symptom, independent features, and a new feature on a live project (code).
- `CLAUDE.md` sets the agent's standing rules: do only what was asked, verify with a real check before reporting done, write a failing test before each bug fix, never weaken a test, and keep planning docs numbered and never renumbered (code).
- Hobbes's planning and fixing run on this process. See Agent Process.

**What's broken or missing in the reference code:**
- Hobbes v1 must be copied into each repo, wired up by hand (two secrets, the Claude GitHub App, an Actions permission toggle, a label, and workflows merged to the default branch), and driven by an operator (code: `guides/SETUP.md`, workflows).
- Measurement depends on free third-party services: the Google PageSpeed Insights API, and the SiteOne crawler, downloaded from its latest GitHub release with no version pin (code). Hobbes can't depend on third-party services long term, but the first iteration may, case by case (decided).
- The fix agent authenticates with one person's Claude Code subscription token (code: `hobbes-cycle.yml`).
- UX Swarm's browser agent has no login or session support, so it can't test flows behind a login (code: no auth, cookie, or storage-state handling in `agents.py`).
- Hobbes v1 and UX Swarm share no code, data, or accounts (code).
- claude-setup assumes one developer at a terminal. Nothing in it runs unattended or for a customer (code).

## Non-Goals (core)

- **No deploy without a user action.** By default a fix ends as a PR. The user can choose to deploy it from the hobbes.app dashboard (decided). The reference code never deploys (code).
- **No LLM where a deterministic tool can do the job.** Measurement, findings, and the before/after review stay deterministic. LLMs handle only judgment (research, the plan, the fix, the diff review) and the UX Swarm persona agents (decided; the reference measure and review stages already use no LLM (code)).
- **A cycle doesn't compute a before/after.** Only the post-deploy review does (decided; code: `cli.py` docstring, workflows).
- **Findings don't propose fixes or priorities.** That's the plan stage's job (decided; code: the `02-evaluation.md` header).
- **Hobbes's commands and templates never ship to customers.** They run only on Hobbes infrastructure (decided).

## Agent Process (proposed)

Hobbes's non-deterministic work is a private, server-side port of claude-setup. Automated checks replace claude-setup's human gates: the customer's only required review is the PR itself (decided). Hobbes v1 already has the same shape: numbered stage files, templates per stage, and the filesystem as state.

| claude-setup | Hobbes on a customer site |
| --- | --- |
| Frame: `/frame-code`, the goal template | Onboarding: Hobbes drafts the site's goal (mission, context, development commands) from the repo and the live site and uses it right away. The owner never has to confirm it, and can edit it any time (decided). Jobs treat the draft as a hint, not a contract |
| `/research-code`, `/research-system` | Codebase research per site, stored server-side and reused by later jobs. Each research doc records the commit it read. Before a job uses it, Hobbes re-reads the parts whose files changed since that commit, so new features don't leave it stale |
| `/research-bug <symptom>` → `/fix` | The bug path. A symptom (a failing check, a `<Hobbes />` runtime error, a UX Swarm friction point, or text the user types) → a research doc of confirmed causes with file:line → a fix with a failing test first for each confirmed cause → a PR. Unconfirmed causes are left out of the fix |
| `/research-market`, `/research-goal` | An idea, not a commitment: server-side research for the client (how comparable sites score, convert, and price), sold as a recurring report for extra revenue |
| `/scope` | Only in the major release, where Hobbes builds larger features. Patch and minor jobs skip it |
| `/plan` + `/notes` | Hobbes plans and builds without waiting. The owner can open the plan's key points and add a note, but never has to (decided). A job asks at most a few questions, each with a default, so it never blocks on an answer |
| `/build`, then `/diff-review` | Execute, then a second agent run reviews the diff against the plan before the PR opens |
| `/refine` | An optional cleanup job with behavior unchanged |
| `/security` | Security review as an analysis type |
| `/launch` | The deploy checklist, shown only when the owner has steps to take (decided): Hobbes does its share and lists the owner's steps |
| `/concise` | Tightens customer-facing reports |
| `CLAUDE.md` | The agent's standing rules on every run |
| The Stop hook (typecheck and lint) | The platform's checker (for example Shopify Theme Check, `tsc`, `eslint`) gates every PR |
| Model · effort per stage | A model per stage: the Claude baseline for research and planning, cheaper models where deterministic checks catch their mistakes |

The shortcuts become job types sized by risk: a patch runs plan-then-build in one job, a bug runs the bug path, a minor feature runs plan → build → diff-review, and a major feature adds scope first.

What carries over unchanged: checks before a PR opens (tests, the platform checker, re-measurement, and the diff review must pass), docs as state, a fresh context per stage (each stage is its own agent run that reads the docs), a failing test before each bug fix, no weakened tests, and real checks before "done".

The stage docs stay server-side and hidden from users (decided). Users see only key points: a short summary in the PR description and on the dashboard.

## User Roles (core)

**Hobbes (new product)**

Roles will gain responsibilities as the product's scope grows (decided).

- **Tenant = a website.** Users sign up for a website, and each website can have a few people viewing its results (decided). Roles follow function (decided).
- **Environments**: each site has more than one environment. The first release supports production plus the preview the platform already makes for each PR (proposed). See Open Questions.
- **Owner** (decided): signs up, adds the site, installs the GitHub App on its repo, can edit the site context, manages billing, invites people, starts fixes, and deploys to production.
- **Member** (decided): sees the dashboard, findings, and fix PRs, and can request a fix. Can't deploy to production, change billing, or remove the site. Whether a Member can deploy to a preview is open.
- **Hobbes operator** (decided): Hobbes staff an owner grants access for white-label or retainer work, with Member rights plus the ability to run fixes. This role exists because `00-ideation.md` mentions human operators and white-label services.
- **Account model** (decided): one user account can belong to many sites, so an agency or freelancer can manage several clients. An owner can add a freelancer to a site's team. Billing attaches to the site. A team has a member cap (about 5) before the site needs an upgrade.

The reference projects' roles (code):

**Hobbes v1** has no accounts or sign-in. Its roles exist only as responsibilities in the files and workflows.
- **Operator**: sets up the repo, triggers *Hobbes cycle*, reviews and merges the PR, publishes the site on the client's platform, then adds the `published` label (code: workflows, `SETUP.md`). On Hazel, the operator is the only person who publishes the live theme (code: `hazel/hobbes/CONTEXT.md`).
- **Client owner**: owns brand and final sign-off. `CONTEXT.md` names them as the sign-off for brand-visible work (code: the Hazel `CONTEXT.md`; nothing enforces the role).
- **Hobbes (the agent)**: reads `MISSION.md` and `DEVELOPMENT.md` in full, and the other context files on demand. It writes `03-plan.md`, `04-execute.md`, code, and the PR. It never edits `MISSION.md`, `CONTEXT.md`, or `DEVELOPMENT.md`, which are marked "Human-owned" (code: file headers, `CLAUDE.md`).

**UX Swarm CLI**
- **Developer**: installs the CLI and supplies their own OpenAI, Anthropic, or Gemini API key through `swarm config` (code: `config.py`, `wizard.py`). Config lives in `.swarm/config.json` locally or `~/.config/ux-swarm/config.json` globally (code).

**Hosted UX Swarm**
- **Signed-in user**: signs in with an email one-time code (code: `signInWithOtp` in `AuthModal.tsx`). On first sign-in the account gets 750,000 tokens and is marked onboarded (code: `auth/callback/route.ts`, `actions/onboarding.ts`). The user can run swarms, edit their own personas, view their own runs, and buy token packs. Row-level security limits every table to the user's own rows (code: `schema.sql`). Account fields: `email`, `balance_cents` (which holds tokens, not cents), `free_runs_used`, `has_purchased`, `is_onboarded`, `stripe_customer_id` (code).
- The code has no admin or team role (code).

**claude-setup**
- **Developer**: runs each stage, answers open questions, writes notes, ticks features, and commits docs. **Claude** writes the docs and code, ticks tasks, and commits code once checks pass (code: `PROTOCOL.md`).

## User Flows (core)

The reference flows come first, each with what to keep and what to improve. The hobbes.app flows follow; `/scope` settles them.

**Operator stands Hobbes up on a client repo**
1. Copy `hobbes/` and `CLAUDE.md` in, then scrub the previous client's `cycle/`, `.psi-key`, and changelog entries (inferred: `guides/PORT.md`).
2. Fill `hobbes.toml` with the client metadata, 3–4 golden-path URLs, timezone, effort budget, and `sample_path`. Fill `MISSION.md`, `CONTEXT.md`, and `DEVELOPMENT.md` (code: `config.py` reads the toml).
3. Add the `PSI_API_KEY` and `CLAUDE_CODE_OAUTH_TOKEN` secrets, install the Claude GitHub App, allow Actions to create PRs, create the `published` label, and merge the workflows to the default branch (inferred: `SETUP.md`).

Failure: without the Claude GitHub App, the agent step returns `401`. With the PR permission off, the run fails at PR creation after the full measurement (inferred: `SETUP.md`).

- *Keep*: three context files, each with one job; golden paths declared up front; one config file; failure modes documented with their exact symptoms.
- *Improve*: one GitHub App install replaces the copying, secrets, label, and workflows. Hobbes detects the platform, URLs, and commands from the repo and sitemap, and drafts the context itself. Setup ends with a check that names the failing step in seconds, instead of failing at PR creation after a full measurement.

**Operator runs a cycle**
1. Actions → *Hobbes cycle* → Run, with an optional effort budget (code).
2. `cli.py cycle` creates `hobbes/cycle/<date>-<letter>/`. It captures PSI, SEO, and crawl data into `raw/`, then writes `01-baseline.md`, `01-baseline.metrics.json`, and `02-evaluation.md` (code).
3. `claude-code-action` (`claude-opus-4-8`, at most 150 turns) follows the plan and execute templates. It writes `03-plan.md` and `04-execute.md`, edits the code, pushes `hobbes-cycle-<date>`, and opens one PR (code).

Failure: a PSI call that never reaches network idle is marked incomplete rather than retried forever (inferred: `BASELINE.md`). If any capture tool errors, `baseline.py` aborts rather than writing half a scorecard (inferred: `BASELINE.md`).

- *Keep*: numbered stage files as state; deterministic measurement before any LLM; one trigger, one PR; the effort budget; aborting rather than writing half a scorecard.
- *Improve*: a schedule, a deploy, or a click starts the run, not the Actions UI. Measurement (cheap, frequent) splits from fixing (paid, on request). Progress shows live. Raw captures and stage docs go to Hobbes's storage instead of the repo. Each stage runs as its own agent run, and the model per stage is configured, not hard-coded.

**Operator publishes, and Hobbes reviews**
1. The operator merges the PR, publishes on the platform, and adds `published` (code).
2. `hobbes-review.yml` waits 60 seconds. `publish-review.py` then re-captures the live site into `raw-review/`, and `review.py` diffs the before and after metrics sidecars into `06-review.md` (code).
3. `06-review.md` is posted as a comment on the PR (code).

Failure: if the label goes on before the site is live, the review measures the old site (inferred: `SETUP.md`).

- *Keep*: a deterministic before/after, posted where developers already look.
- *Improve*: a deployment event (a GitHub deployment status, a platform webhook, or the dashboard deploy button) triggers the review instead of a label plus a 60-second wait. Hobbes measures the PR's preview before merge, so the owner sees the before/after before production changes. Every Hobbes change that reaches production has a revert ready, one click away (decided).

**Developer runs the CLI**
1. `swarm <target> <task> [--users N --max-steps N]`. The target is a URL for browser mode or an image for screenshot mode (code: `_resolve_target`).
2. Personas come from `.swarm/users.json`, or the built-in defaults if that file is missing, and spread across N agents by weight (code).
3. Each agent runs, an LLM pass consolidates the friction points, and the CLI prints the result and saves it to `.swarm/results.json` (code).

Failure: if every agent fails, the CLI exits with "All N agents failed. Check your API key, model…" (code).

- *Keep*: one command, defaults that work with no config, local result history, the cost printed with every run, a failure message that names the likely cause.
- *Improve (DX)*: a `hobbes` CLI that runs the deterministic analysis locally and reads the site's dashboard results (proposed). An MCP server for customers' own coding agents is a side idea, never a main feature or key integration (decided).

**Web user runs a swarm**
1. The user signs in by email code and lands on `/runs/new` (code).
2. The user picks browser or screenshot mode. In screenshot mode, the image uploads straight to the Supabase `screenshots` bucket through a signed upload URL (code).
3. `POST /jobs` calls `deduct_balance`, loads the user's active personas (or the defaults), inserts the job as `queued`, and forwards it to the worker (code).
4. The worker accepts with `202` and runs the swarm in the background, writing progress, per-agent steps, step screenshots, and the final result to the job row (code: `run.py` and the executor's imports; the write order is inferred).
5. `/runs/[id]` subscribes to the row over Supabase Realtime and renders the progress, then the results (code).

Failure: an empty balance returns `402`. A failed job insert refunds the user and returns `500`. An unreachable worker marks the job failed, refunds the user, and returns `503` (code).

- *Keep*: the price shown before the run; an atomic deduction with refunds on every failure; live progress; step replay; direct signed uploads.
- *Improve*: swarms run on the site's saved golden paths instead of a task typed per run; friction points become findings beside the deterministic ones; the deduction, insert, and enqueue happen in one transaction; every limit is enforced on the server.

**Web user buys tokens**
1. On `/account` the user picks one of four packs, and `POST /api/checkout` opens Stripe Checkout (code).
2. Stripe's `checkout.session.completed` webhook triggers `add_balance` by `stripe_customer_id`, using the session's `amount_tokens` metadata, and sets `has_purchased` (code).

Failure: an invalid signature returns `400`. A session with no customer or no tokens is logged and ignored (code).

- *Keep*: hosted Stripe Checkout, a balance changed only by the verified webhook.
- *Improve*: billing attaches to the site, not the user; the webhook records each event ID so a retry can't credit twice; research decides between subscriptions, metered usage, and packs.

**hobbes.app flows (proposed)**
1. **Add a site.** The user signs up and enters a URL. Hobbes runs a first deterministic analysis right away, with no repo access, and shows the scorecard. Value comes before setup.
2. **Connect the repo.** The owner installs the Hobbes GitHub App and picks the repo. Hobbes detects the platform and commands and drafts the site's goal from the repo and live site, with no questions asked. The owner can edit it later.
3. **Prove site control.** Hobbes uses a step the platform already asks of the owner, so proof adds nothing extra: on Shopify, the crawler signature; on Vercel, Netlify, and Cloudflare, the GitHub App install plus the host's production deploy serving the site's URL; a DNS TXT record as the fallback (decided, `02-research.md` Q4). The `<Hobbes />` script isn't the proof. Hobbes opens its install PR only when the owner asks (decided, `03-research.md` D6).
4. **Analyze.** Analysis runs on a schedule and after every deploy. The dashboard shows the scorecard, its trend, findings grouped into systems, and the next recommended fix.
5. **Fix.** A user picks a system, or accepts Hobbes's pick. Hobbes plans, builds, and reviews its own diff without waiting, and the PR opens with platform checks passing and a short summary of what changed and why.
6. **Bug path.** A user types a symptom or clicks a runtime error. Hobbes runs the bug path from Agent Process.
7. **Preview and deploy.** Hobbes measures the PR's preview and shows the before/after. The owner deploys from the dashboard, or merges and publishes as usual. Hobbes re-measures production after the deploy event and flags regressions. A one-click revert stays ready for every deployed change.
8. **Test the golden paths (beta).** UX Swarm runs personas through each saved golden path and adds friction points to the findings.
9. **Invite the team.** The owner invites members and freelancers up to the plan's cap.
10. **Pay.** The owner picks a plan and pays through Stripe.

## Screens (core)

These screens come from the reference projects, followed by proposed hobbes.app screens. `/scope` settles them.

**Hobbes v1** has no UI. Its surfaces are the cycle markdown files, the PR, the PR comment, and `cli.py status` (code).

**UX Swarm CLI** uses terminal screens: a live Rich progress display, a results table, `swarm results [n]`, `swarm expand`, `swarm users`, and the `swarm config` wizard (code: `cli.py`, `display.py`).

**Hosted UX Swarm** (code: `web/src/app`):
- **`/`**: the landing page with the auth modal. Signing in routes to `/runs/new`.
- **`/runs`**: redirects to `/runs/new`.
- **`/runs/new`**: `RunForm`. It has a browser/screenshot toggle, a URL or image drop, a task, and config (users default 20, max steps default 8, viewport default 1280, max concurrent default 5). Free users are capped at 3 runs and 10 users per run.
- **`/runs/[id]`**: live `JobProgress`, then `SwarmResults`, with per-agent detail and a step replay (`JourneyPlayer`).
- **`/personas`**: list, add, edit, toggle active, re-weight, and delete personas.
- **`/account`**: token balance or free runs left, plus `BuyTokensModal`.
- **`/buy`**: redirects to `/account`.
- **Sidebar**, shared by every signed-in page: the user's jobs and balance.

*Keep*: few routes, live progress, step replay, recent jobs and the balance always in view. *Improve*: scope every screen to a site, and put Hobbes's output in the places developers already work: the PR, a PR comment, email.

**hobbes.app screens (proposed)**
- **Sites**: every site the user belongs to, with its score, for agencies and freelancers.
- **Site overview**: the scorecard, its trend, environments, and the next recommended fix.
- **Findings**: grouped by system, each with its check, evidence, and affected pages.
- **Fixes** and **Fix detail**: the plan's key points, live progress, the PR link, the preview before/after, the deploy button, and the revert button.
- **Golden paths**: the paths, their measured pages, and UX Swarm runs with step replay.
- **Context**: the site's goal fields Hobbes drafted, for the owner to edit if they want.
- **Reports**: shareable and white-label reports of the before/after history.
- **Team** and **Billing**.
- Off-site: the PR, the PR comment, a weekly email digest.

## Key Mutations (core)

**Hobbes v1**
- Create a cycle folder and its files, `01-` through `04-` (code).
- Commit, push the branch, and open the PR. The agent uses `git` and `gh` (code).
- Post the before/after PR comment (code).

**Hosted UX Swarm**
- **Create job.** This spans `users` and `jobs` and isn't one transaction. `deduct_balance` (an atomic conditional `UPDATE … WHERE balance >= amount`) runs first, then the insert, then the forward to the worker. `refund_balance` undoes a failure after the deduction (code).
- **Worker writes the job row**: status, progress, agent states, and the result (code).
- **Increment `free_runs_used`**: a trigger fires when a job's status changes to `complete`, only for users who haven't purchased (code).
- **Add balance**: the Stripe webhook calls `add_balance`, which also sets `has_purchased` (code).
- **Initialize account**: an upsert on the user row, plus default personas inserted (code: `onboarding.ts`; that the defaults are seeded is inferred).
- **Persona create, update, toggle, and delete**: Next.js server actions (code).

*Keep*: atomic conditional updates for anything metered, refunds on failure, row-level security. *Improve*: one transaction plus a queue for job creation, an idempotency key on every job-creating call and webhook, and an audit record of who started each fix and deploy.

**hobbes.app mutations (proposed)**
- Create a site; record the GitHub App installation and repo.
- Draft the site's context; edit it.
- Create an analysis run; write its raw captures, scorecard, and findings.
- Create a fix or bug job; write each stage doc server-side; add an optional note to a plan.
- Open the PR; record each preview and production deployment; write the before/after review; revert a deployed change.
- Create a golden path; create a UX Swarm run and its results.
- Invite, remove, or change the role of a team member.
- Change the subscription; record metered usage.

## Success State (core)

The ultimate success state is revenue in your bank account (decided).

These checks prove the reference systems work. The new codebase must match them for every part it ports (proposed).

- [ ] On a configured repo, `python3 hobbes/tools/cli.py cycle` creates `hobbes/cycle/<date>-<letter>/` containing `01-baseline.md`, `01-baseline.metrics.json`, and `02-evaluation.md`, and `cli.py status` reports the stage.
- [ ] Running *Hobbes cycle* in Actions opens one PR from `hobbes-cycle-<date>` that carries the cycle's 01–04 files and the code change.
- [ ] Adding `published` to that merged PR posts `06-review.md` as a PR comment.
- [ ] `swarm https://example.com <task> --users 5` prints a completion rate, a per-persona breakdown, and friction points, and appends the result to `.swarm/results.json`.
- [ ] On the web app, submitting a run lowers `users.balance_cents`, creates a `queued` row in `jobs`, and `/runs/[id]` updates live to `complete` with results. With a zero balance, the API returns `402`.

**hobbes.app checks (proposed; `/scope` settles them)**
- [ ] A new user enters a URL and sees a scorecard with findings, with no repo connected.
- [ ] After the GitHub App install, a requested fix opens one PR whose platform checks pass, and the dashboard shows the preview's before/after.
- [ ] Deploying from the dashboard updates production, and the post-deploy review appears on the PR and in the dashboard.
- [ ] A page with `<Hobbes />` installed sends Core Web Vitals and runtime errors that appear in the dashboard.
- [ ] A customer pays for a plan, and the payout reaches your bank account.

## First Release (core)

Proposed release line, to be decided at `/scope`:

**Ships first** (decided, except where marked):
1. Sign up and add a site.
2. Install the GitHub App on the site's repo.
3. Analysis runs automatically and deterministically.
4. The dashboard shows the scorecard and finding cards.
5. A user can trigger a Hobbes fix, which opens a PR.
6. The before/after review runs after deploy.
7. Deploying from the dashboard.
8. UX Swarm golden-path runs as a beta: unpolished, but in users' hands.
9. Legal checks.
10. Dependency checks, specific to the platform: Shopify theme checks for Shopify themes, npm checks for npm projects.
11. The `<Hobbes />` site script.
12. Security checks on the site's security measures, beyond the six headers (proposed placement; security is a core part of what Hobbes offers (decided)).

**Can wait:**
- Platforms beyond the first one

This first release is large, and a larger release delays the first revenue. To offset it, the first release only makes patches (decided).

**Release ladder** (proposed; named for the parts of `<major>.<minor>.<patch>`):
1. **Patch release (first)**: Hobbes masters the fixes a codebase or system needs: performance, accessibility, SEO, security headers, dependency bumps, legal risk signals, and bugs from runtime errors.
2. **Minor release**: small features through scope → plan → build, such as adding structured data, a cookie consent banner, or a missing policy page.
3. **Major release**: Hobbes as a feature and product builder, running the full claude-setup process for a customer.

**Later ideas** (proposed):
- Framework family expansion, one family at a time, toward everything that can be hosted on GitHub (decided goal).
- Cheaper models on mechanical stages, gated by safe baselines: deterministic re-measurement, the platform checker, tests, and a Claude diff review must all pass.
- A regression guard: Hobbes measures the preview of every PR in the repo, not only its own, and comments the before/after.
- Recurring client research reports (competitors, market, conversion), written server-side, as extra revenue. Not committed.
- A `hobbes` CLI for customers' developers. An MCP server for their agents, as a side extra only.

The UX Swarm CLI is already public on PyPI and npm (code). Hobbes v1 runs only on the pilot repo (code).

## Stack and Conventions (core)

Research will recommend the new codebase's stack. The reference projects use:

- **Hobbes v1**: Python ≥ 3.11, stdlib only (`tomllib`); the SiteOne crawler binary; GitHub Actions; `anthropics/claude-code-action@v1` (code). Conventions:
  - The filesystem is the state machine: the files in a cycle folder show its stage.
  - Cycle folders are named `<YYYY-MM-DD>-<letter>`, with dates pinned to `[cycle].timezone`.
  - `raw/` is git-ignored, and the metrics JSON sidecars are committed.
  - Human-owned standing context is `UPPERCASE.md`; templates and generated output are lowercase.
  - Secrets come only from env vars (code).
- **UX Swarm core**: Python ≥ 3.11, `click`, `litellm`, `playwright`, `pydantic`, `rich`; built with `uv` (code).
- **Hosted UX Swarm**:
  - FastAPI with Supabase JWT checks against JWKS (`python-jose`) (code).
  - Next.js 16.2.4, React 19.2.4, `@supabase/ssr`, `stripe` (code).
  - Supabase Postgres with RLS, RPCs, triggers, Realtime, and Storage (code).
  - The API and the worker are separate Railway services built from Dockerfiles (code).
  - The web app runs on Vercel (inferred: `@vercel/analytics`, `ARCHITECTURE.md`).
- **claude-setup**: markdown commands and docs only, no runtime (code).
- **Build process**: `PROTOCOL.md` and `.claude/commands/` define the frame → research → scope → plan → build → refine → review → launch workflow (code).

*Keep*: stdlib-only measurement tools that run anywhere; docs and files as state; row-level security; live progress pushed to the browser; the API separated from the workers; containerized workers.

**hobbes.app stack (proposed; research confirms current products, limits, and pricing)**
- **Cloudflare first**, which you prefer: Workers for the API and GitHub webhooks, Queues for jobs, Durable Objects for live progress and per-site state, R2 for raw captures and screenshots, and Containers or the Sandbox SDK for Lighthouse, the crawler, and agent runs.
- **Known-good fallback**: the hosted UX Swarm stack (Next.js, FastAPI, Supabase, Railway), already proven in `ux-swarm-private`.
- Port Hobbes v1's Python tools into a container unchanged first, then replace parts only where research shows a gain.

## Experience Principles (bonus)

The bar is Linear's website and Apple Notes: a simple purpose, simple design, simple architecture, and simple implementation (decided). Every decision must improve UX, DX, and AX at once, without breaking anything (decided). A choice that helps one and hurts another gets reworked or dropped. The checks below are proposed:

- **Purpose**: Hobbes finds what's wrong with a site and fixes it with a PR. Every screen and feature serves that.
- **UX**: a URL is enough to see a scorecard. A fix takes one click. Hobbes never requires an approval, a form, or an answer before it works; it asks at most a few questions, each with a default. Every deployed change has a one-click revert.
- **DX**: one GitHub App install, and nothing added to the repo. Each PR is small, passes the repo's own checks, and explains itself in a few lines.
- **AX**: each agent run has one job and reads its inputs from docs. Deterministic checks verify every agent output. The standing rules stay short.
- **Architecture**: few moving parts, one infrastructure provider where possible, Hobbes-owned tools, and a port of what works before any rebuild.
- **Screens**: no taglines, helper text, or secondary labels. If a screen needs them to make sense, fix the layout (decided 2026-12-09).
- **Avoid**: required review steps, long onboarding forms, open-ended questions, and dashboards that show data without a next action.

## Business Rules (bonus)

**Hobbes (new product)**
- **Deploying needs an explicit user action in the dashboard.** Otherwise a fix stops at the PR (decided).
- **Deterministic first.** A tool, not an LLM, makes any check a tool can make reproducibly (decided).
- **Commands and docs stay private.** The agent's commands and templates run only on Hobbes infrastructure, and its stage docs stay server-side. Users see key points only (decided).
- **Hobbes-owned tools first.** Hobbes builds or forks its own tools wherever it can. Third-party services are interim (decided).
- **Every deployed change can be reverted in one click** (decided).
- **Hobbes never waits on a human before opening a PR.** Notes and answers are optional; the PR is the only required review (decided).
- **Hobbes never claims compliance** (decided; `02-competitors-research.md`). The FTC fined accessiBe $1M in 2025 for claiming automation makes a site WCAG-compliant, and only 35 of 55 WCAG A/AA criteria can be checked automatically.
  - Never use: "compliant", "compliance" as a status, "ADA-proof", "WCAG-certified", "lawsuit protection", "guaranteed", "legally safe".
  - Use instead: "N automated checks passed", "M criteria need manual review", "risk signal", "no automated failures found".
  - Applies to the dashboard, PR titles and bodies, reports, emails, marketing, and every agent output. A deterministic check scans PR bodies, reports, and emails for the banned words before they go out.
- **A golden path is one entity, shared by measurement and UX Swarm** (proposed). It's a named journey with a goal and ordered steps, and each step has a URL and an intent. Hobbes measures every step's URL each cycle. UX Swarm agents start at the first step and try to reach the goal. One definition keeps the scored pages and the tested flows from drifting apart.
- **Every limit is enforced server-side**: free runs, the team cap, and balances (proposed). The reference free tier is enforced only in the browser (code).
- **Columns are named for what they hold** (proposed). The reference `balance_cents` column holds tokens (code).

**Carried over from the reference code**
- **Hobbes's hard line.** The agent never posts publicly, publishes, purchases, messages a real person, deletes important work, makes irreversible changes, exposes private data, or changes credentials without sign-off (code: `CLAUDE.md`).
- **One trigger, one PR.** A CI cycle runs measure and fix together into one PR, so the fix is never planned against stale data (code: `hobbes-cycle.yml`).
- **Same `raw/`, same findings.** `evaluation.py` reads only `raw/` and imports the same predicates as the scorecard (code: imports; the "same IDs every time" guarantee is inferred).
- **The plan invents nothing.** Every system must cite real finding IDs from the cycle (code: `03-plan-template.md`).
- **The effort budget is a ceiling.** Execute walks the plan top-down until the next system won't fit the budget, and must finish the whole batch (code: `04-execute-template.md`; default `effort_budget = 100` in `hobbes.toml`).
- **The review fires only for a merged PR on the default branch that carries the `published` label**, or on a manual dispatch with a PR number (code: `hobbes-review.yml`).
- **The pass bar is the same for every client.** Lighthouse performance ≥ 90, accessibility 100, best practices ≥ 95, SEO ≥ 95; LCP ≤ 2.5 s, INP ≤ 200 ms, CLS ≤ 0.1; zero axe failures; zero site-wide SEO, a11y, and structure failures; all six security headers present (inferred: `BASELINE.md` prose; the code renders against these).
- **UX Swarm balance can't go negative.** `CHECK (balance_cents >= 0)` plus the conditional deduction enforce it (code).
- **Checks before a PR opens; a failing test before each bug fix; no weakened tests** (code: claude-setup `PROTOCOL.md`, `CLAUDE.md`; automated checks replace its human gates (decided)).

## Algorithm (bonus)

- **Plan leverage**: priority = impact (1–5, rated against `MISSION.md`) ÷ effort (1–5, rated against `DEVELOPMENT.md` and `CONTEXT.md`), sorted in descending order (code: `03-plan-template.md`).
- **PSI median**: each page is measured 3 times per device, and the run with the median performance score is kept. CrUX field data is read separately and labeled (code: `psi.py` `median_run`, `field`).
- **Crawl sample**: the sitemap is expanded, nested indexes included. Every non-`sample_path` page is crawled, plus a deterministic slice of `sample_path` pages, at 1 request per second with 1 worker (code: `crawl.py` `select_pages`, `expand_sitemap`; the rate is inferred from `BASELINE.md`).
- **Swarm completion**: rate = completed ÷ n, with margin of error = 1.96 × √(p(1−p)/n) (code: `swarm.py` `_aggregate`).
- **Persona distribution**: each persona gets `round(weight / Σweight × n)` slots. The list is truncated to n, and the first persona fills any shortfall (code: `users.py`).
- **Hosted run price in tokens**:
  - Screenshot mode estimates `users × (1800 in + 300 out)` LLM tokens. Browser mode estimates `users × max_steps × (1500 in + 200 out)`.
  - Both estimates get +20% for the consolidation pass, then are priced at $3 per million input tokens and $15 per million output tokens.
  - The dollar cost is multiplied by 3 (markup) and converted at 75,000 tokens per dollar, rounded up, with a minimum of 1 (code: `credits.py`).
  - The packs are 750k tokens for $10, 1.5M for $20, 4M for $50, and 8M for $100 (code).

## Third-Party Integrations (bonus)

These are the reference projects' integrations. Hobbes can't depend on third-party services long term, but the first iteration may, case by case (decided). Each row names a custom build or sturdier alternative. Every row, the current service included, stays open to research findings (decided). See Open Questions.

| Service | Used for | When it's down | Alternative (proposed; open to research) |
| --- | --- | --- | --- |
| Google PageSpeed Insights API | Lighthouse lab scores, axe a11y audits, and CrUX field data (code) | Calls retry up to 8 times and successes are cached. `--resume` picks up a stalled run (code: `fetch(tries=8)`; resume is inferred) | Self-hosted Lighthouse in headless Chrome; field data from `<Hobbes />` |
| SiteOne Crawler (MIT, GitHub releases) | Site-wide SEO, a11y, best-practice, and security-header counts (code) | `--no-crawl` skips it. CI fails at install if the release asset can't be resolved (code) | A pinned fork, or a Hobbes-owned crawler |
| GitHub Actions + Claude GitHub App + `claude-code-action` | Running cycles, the agent fix, PRs, and comments (code) | Nothing runs in the cloud. The data-only cycle still runs locally (code) | The Hobbes GitHub App plus Hobbes workers |
| Claude Code subscription (`CLAUDE_CODE_OAUTH_TOKEN`) | Auth for the plan and execute agent (code) | No fix PR (inferred) | Hobbes's own Anthropic API account; cheaper models later |
| LiteLLM → OpenAI, Anthropic, or Gemini | Persona agents and friction consolidation (code) | Rate limits are retried. If every agent fails, the run errors (code) | Keep the library; a second provider as failover |
| Playwright / Chromium | Browser-mode agents (code) | Browser mode fails; screenshot mode still works (inferred) | Keep (self-hosted open source), or a hosted browser service |
| Supabase | Hosted auth, database, Realtime, and screenshot storage (code) | `GET /jobs/{id}` is a polling fallback for Realtime (inferred: `ARCHITECTURE.md`) | Cloudflare storage and Durable Objects, or self-hosted Supabase |
| Stripe | Token-pack checkout and webhook (code) | No top-ups. Existing balances still work (inferred) | Keep; a merchant of record if sales tax handling demands it |
| Railway | Hosts the API and worker (code: `railway.json`) | No hosted runs. A worker outage refunds the user and returns `503` (code) | Cloudflare Workers and Containers |

## Open Questions (core)

Each item gives my recommendation and what `/research-goal` must confirm with sources. Answering it updates this doc.

**Measurement**
- [ ] **Replace PSI and SiteOne.**
  - *Proposed*: Hobbes-owned tools first (decided). Run open-source engines on Hobbes's own infrastructure, and treat any fork or outside service as a step toward a Hobbes-owned tool.
    - Lighthouse in headless Chrome replaces the PSI API, with the same lab scores and axe audits, and no API key (decided). Hobbes pins the Lighthouse and Chrome versions in its own image, so an upstream release can't break a running site's scores until Hobbes upgrades on purpose. Because the source is open, a fork stays possible if the project is abandoned. PSI stays an optional fallback.
    - A Hobbes-owned crawler replaces the SiteOne download. A pinned fork of SiteOne can bridge the gap until it's ready (decided: any of these is acceptable; a Hobbes-owned crawler is preferred). SiteOne is MIT-licensed (code), and MIT permits copying, modifying, and selling the code as long as the copyright and license notice ship with it. The SiteOne name and logo aren't covered, so Hobbes can't use them.
    - Field data comes from the `<Hobbes />` script on sites whose owner installs it, and from CrUX, kept as an optional extra, wherever CrUX has data (decided, `03-research.md` D6). The script is opt-in, so it can't replace CrUX for every site.
  - *Research*:
    - The licenses of Lighthouse, axe-core, SiteOne, and every component SiteOne bundles, and what each requires of a closed-source hosted product.
    - Self-hosted Lighthouse's cost per run at 10, 100, and 1,000 sites, and how far its scores drift from PSI's.
    - What breaks Lighthouse in practice (Chrome changes, bot blocking by the customer's host) and how others handle it.
    - Whether CrUX is still worth reading as an optional extra.
  - Blocks: the measurement layer, infrastructure cost.
- [ ] **Analysis cadence.**
  - *Proposed*: deterministic analysis uses no LLM tokens but still costs compute. It runs on a schedule (weekly by default, more often on higher tiers) and after every deploy. Fixes run only when a user asks.
  - *Research*: compute cost per analysis; how often other tools in this space scan; how to stay polite to customer sites (rate limits, crawl pacing, robots.txt); and the terms of service clause that authorizes Hobbes to crawl and test a customer's site, so every scan is legal.
  - Blocks: scheduling, pricing.
- [ ] **The `<Hobbes />` site script.**
  - *Proposed*: ships in the first release (decided), but stays optional to install, because everything core works without it. Hobbes opens the install PR only when the owner asks (decided, `03-research.md` D6). It adds three things on the sites that install it:
    1. Real-user Core Web Vitals, including on low-traffic sites with no CrUX data. CrUX stays an optional extra for every other site (decided, `03-research.md` D6).
    2. Runtime JavaScript errors and failed requests from real visitors, which feed the bug path (decided). Runtime-error bug jobs exist only on sites that opted in.
    3. Real traffic, which can suggest golden paths and weight a fix's impact.
  - It is not the proof of site control. The proof uses steps the platform already asks of the owner (see User Flows, step 3) (decided, `02-research.md` Q4).
  - The costs: a hosted ingestion service, a small performance cost on the customer's site, and consent and privacy duties.
  - *Research*: weigh cost against benefit across development cost, hosting cost per million beacons, the script's weight and its effect on the customer's own scores, and trust (what customers and visitors accept on their site). Also CrUX eligibility thresholds, the `web-vitals` library, comparable scripts (analytics, RUM, and error-tracking tags) and how they win installs, and the consent rules that apply to a measurement script.
  - Blocks: the install flow, the legal scope.
- [ ] **Legal checks.**
  - *Proposed*: only deterministic checks, reported as risk signals and never as legal advice (decided):
    - Accessibility conformance (axe plus the manual checklist).
    - Privacy: tracking scripts or cookies set before consent, a missing privacy or cookie policy, missing opt-out links where the law requires them.
    - Commerce policy pages: terms, refunds, shipping.
  - *Research*: which laws matter for target customers (ADA, the EU Accessibility Act, CCPA/CPRA, GDPR), which of their requirements a tool can check, and the liability of making compliance claims.
  - Blocks: the analysis scope, marketing copy.
- [ ] **Dependency and security checks.**
  - Security is a core part of what Hobbes checks, fixes, and recommends, on customer sites and on hobbes.app itself (decided).
  - *Proposed*, dependencies: checks specific to each platform (decided). For npm projects, read the lockfile and report known vulnerabilities (for example from the OSV database) and outdated, deprecated, or abandoned packages. For Shopify themes, which have no lockfile, run Shopify's theme checks and check vendored scripts and app embeds. Fixes are version bumps through the normal PR pipeline.
  - *Proposed*, security measures: deterministic checks beyond the six headers, such as TLS configuration, a Content Security Policy that works, cookie flags, mixed content, exposed files (`.env`, `.git/`, source maps), third-party scripts without integrity hashes, and secrets committed to the repo. Hobbes fixes what lives in the repo and recommends the rest (for example a WAF or host settings).
  - *Research*: services to learn from and model Hobbes after, starting with [npmscan.com](https://npmscan.com/), then tools like Socket, Snyk, Dependabot, Renovate, `npm audit`, OSV-Scanner, and site security scanners: what each checks, its data source and license, and its price. Also which ecosystems each target platform uses, and which security checks are legal to run against a site Hobbes is authorized to scan.
  - Blocks: the analysis scope.
- [ ] **Target platforms.**
  - *Proposed*: launch on what the pilot proves, Shopify themes kept in GitHub. Expand one framework family at a time, in the order research picks, toward the goal of everything that can be hosted on GitHub (decided goal). `/scope` places each expansion on the timeline.
  - *Research*:
    - Which site platforms keep source in a git repo, and how big each is.
    - Each platform's code checker.
    - Whether GitLab and Bitbucket matter.
    - How a dashboard deploy and a preview work on each platform, and what credentials each needs.
  - Blocks: the analysis and fix templates, deploying from the dashboard.
- [ ] **Environments.**
  - *Proposed*: the first release supports production plus the per-PR preview each platform already makes (a Shopify unpublished theme, a Vercel, Netlify, or Cloudflare Pages preview URL). Hobbes measures the preview before merge and production after deploy. Named extra environments (dev, QA, test, staging) come on higher tiers. Members may deploy to previews; only the Owner deploys to production.
  - *Research*: how each target platform exposes previews and deployment events, and how competitors price extra environments.
  - Blocks: the review flow, the deploy flow, roles, pricing.

**Fixes and agents**
- [ ] **Where the fix pipeline runs.**
  - *Proposed*: on Hobbes infrastructure, not in the customer's GitHub Actions.
    - A sandboxed worker clones the repo with the GitHub App's installation token, runs the agent through the claude-setup stages in Agent Process, pushes a branch, and opens the PR. The commands, templates, and stage docs stay private (decided).
    - This removes all setup from the customer's repo (no workflows, secrets, or labels) and lets Hobbes meter the cost.
    - A deploy signal (a deployment event or the dashboard deploy button) replaces the `published` label.
  - *Research*: sandbox options, the GitHub App permissions needed, and the cost per fix from the Hazel cycles.
  - Blocks: the fix architecture, pricing.
- [ ] **Agent provider, auth, and billing.**
  - *Proposed*: run the agent on Hobbes's own Anthropic account (for example the Claude Agent SDK with an API key), not a personal subscription token, and recover the cost through pricing (decided). Claude is the baseline. Cheaper models get tested against it, and run on a stage only where safe baselines catch their mistakes (see the release ladder).
  - *Proposed*: Cloudflare is the first candidate to host and run the agents, because you've found it cheap and reliable: sandboxes or containers for the agent runs, an AI gateway in front of the model calls for caching, cost tracking, and failover, and Workers AI as one source of cheaper models. Claude stays the model baseline either way.
  - *Research*:
    - Whether a subscription token may legally power a service for other people.
    - The capabilities of current agent SDKs and harnesses.
    - Cloudflare's agent infrastructure (the Agents SDK, Sandbox SDK, Containers, Workers AI, and AI Gateway): what each does, its limits, and its price.
    - Current model prices and the savings from prompt caching.
    - Which cheaper models match the Claude baseline on which stages, measured on the Hazel cycles.
    - Whether to stay on one provider.
  - Blocks: the fix pipeline, pricing.

**Accounts and pricing**
- [ ] **Pricing and tiers.**
  - *Proposed*: no pricing model is chosen. Research decides it, and the model follows how the product works (decided). A starting hypothesis to test:
    - A monthly subscription per site, which fits the site-as-tenant model.
    - **Free**: one analysis, with the top finding cards, plus a small monthly allowance of patch fixes per site, to collect users and test these hypotheses (decided, `03-research.md` D4). Free fixes need the GitHub App and proof of site control. A per-site cap and a global monthly free budget bound their cost, and `/scope` sets the allowance once the first fixes log their cost.
    - **Paid**: scheduled analyses, all findings, a monthly allowance of fix runs, and a team of up to about 5.
    - Fixes beyond the allowance, and UX Swarm runs, are metered, because their LLM cost varies. UX Swarm's token balance fits that metered part.
    - More environments and larger teams on higher tiers.
    - A retainer or white-label service is the top tier, sold by hand.
  - *Research*: in depth, with sources: competitors' prices for audits, accessibility tools, RUM scripts, dependency scanners, and AI coding agents; how each charges (per site, per seat, per run); plus your LLM and compute cost per analysis, per fix, and per swarm run.
  - Blocks: business rules, the Stripe design.
- [ ] **Dashboard context fields.**
  - *Proposed*:
    - **Mandatory**: the site URL, the repo, the platform (detected from the repo), and 2–4 golden-path pages (pre-filled from the sitemap and nav). The user only types the URL and picks the repo; the rest is detected and editable later.
    - **Optional, with defaults**: everything else.
      - Mission priorities default to accessibility, SEO, then performance, as on Hazel.
      - People and constraints come from `CONTEXT.md`.
      - Build, test, and deploy commands come from `DEVELOPMENT.md`, detected from the repo where possible.
  - *Research*: audit the three files against current Claude prompting guidance and claude-setup's goal template, and cut any field that doesn't change the plan.
  - Blocks: the onboarding flow, plan quality.

**UX Swarm**
- [ ] **Flows behind a login.** Deferred to the research phase (decided).
  - *Proposed*: the owner adds a dedicated test account in the dashboard, stored encrypted. Agents log in once and reuse the saved browser session (Playwright storage state). Agents never use real customers' accounts, and checkout flows stop before payment or run in the platform's test mode.
  - *Research*: storage-state handling, how to cope with MFA and captchas, and how to store credentials safely.
  - Blocks: the golden-path beta.
