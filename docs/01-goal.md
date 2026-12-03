# Hobbes Goal

Sources:
- **(code)**: seen in source, config, workflows, or schema under `reference-projects/`.
- **(inferred)**: taken from names, structure, or in-repo prose (READMEs, guides, `ARCHITECTURE.md`) that the code doesn't confirm.
- **(decided)**: you decided it in your notes on 2026-12-03.
- **(proposed)**: my recommendation, unconfirmed. Anything that depends on current facts still needs research. Each one is tracked under Open Questions.

## Project Context (core)

Hobbes is a new codebase. `reference-projects/` is reference only (decided). Hobbes will be both a GitHub App and a hosted dashboard at hobbes.com (decided). Hazel's toolchain is the canonical Hobbes v1 to port from (decided).

This repo has no code for the new product yet. It holds `PROTOCOL.md`, the `.claude/commands/` build workflow, and four reference projects in `reference-projects/` (code): two systems plus their deployed versions.

**1. Hobbes v1: a web-baseline and agentic-fix system that runs in a client's repo.**
- `reference-projects/hazel/hobbes` is the canonical version (decided). It runs on the pilot, a Shopify Dawn v13.0.1 fork for one boutique storefront. It has a Python toolchain (`hobbes/tools/`), a `hobbes.toml` config, six stage templates, operator guides, and two GitHub Actions workflows. Ten cycle folders run from 2026-06-25 to 2026-11-24 (code).
- `reference-projects/hobbes` is an older, markdown-only kit with the same `CLAUDE.md` persona and `hobbes/` context files, but no tools (code). Hazel's version supersedes it (decided).
- What it does: it measures a live site's performance, accessibility, best practices, SEO, and security headers against a fixed bar, and catalogs every failing check deterministically. A Claude agent then groups the findings into systems, ranks them by leverage, writes the fix, and opens one PR. After a human publishes and labels the PR, Hobbes re-measures and comments the before/after on it (code: workflows and tools).

**2. UX Swarm: synthetic UX testing with LLM personas.**
- `reference-projects/ux-swarm` is a CLI published as `ux-swarm` v1.1.2 on PyPI, with an npm wrapper around the Python tool (code: `pyproject.toml`, `npm/`). `swarm <url|image> <task>` sends weighted personas at a target. In browser mode they drive a live Playwright session. In screenshot mode they judge an image with LLM vision. The CLI reports the completion rate, a per-persona breakdown, ranked friction points, and the cost (code).
- `reference-projects/ux-swarm-private` is the same CLI core plus a hosted product: a Next.js web app, a FastAPI API, a Playwright worker, Supabase, and Stripe token packs (code). Its `src/ux_swarm/` and `tests/` are byte-identical to the public CLI's (code).

**What's broken or missing in the reference code:**
- Hobbes v1 must be copied into each repo, wired up by hand (two secrets, the Claude GitHub App, an Actions permission toggle, a label, and workflows merged to the default branch), and driven by an operator (code: `guides/SETUP.md`, workflows).
- Measurement depends on free third-party services: the Google PageSpeed Insights API, and the SiteOne crawler, downloaded from its latest GitHub release with no version pin (code). Hobbes can't depend on third-party services (decided).
- The fix agent authenticates with one person's Claude Code subscription token (code: `hobbes-cycle.yml`).
- UX Swarm's browser agent has no login or session support, so it can't test flows behind a login (code: no auth, cookie, or storage-state handling in `agents.py`).
- Hobbes v1 and UX Swarm share no code, data, or accounts (code).

## Non-Goals (core)

- **No deploy without a user action.** By default a fix ends as a PR. The user can choose to deploy it from the hobbes.com dashboard (decided). The reference code never deploys (code).
- **No LLM where a deterministic tool can do the job.** Measurement, findings, and the before/after review stay deterministic. LLMs handle only judgment (the plan and the fix) and the UX Swarm persona agents (decided; the reference measure and review stages already use no LLM (code)).
- **A cycle doesn't compute a before/after.** Only the post-deploy review does (decided; code: `cli.py` docstring, workflows).
- **Findings don't propose fixes or priorities.** That's the plan stage's job (decided; code: the `02-evaluation.md` header).
[NOTE: this might not be the best place to put this, but I want to incirporate the novel '@reference-projects/claude-setup' that I use for all my proejcts. I want you to evaluate the whole new folder, I think a lot of the commands, the process from the protocol, and the lcuade behaivior are directly applicable to the non-deterministic planning and fixing processes. When we are doing a bug fix for example, i think the "
Bug with a known symptom - 1. Branch. 2. Run /research-bug <symptom> at effort high. 3. Delete any bug you doubt. 4. Run /fix docs/NN-<bug>-research.md; Claude writes a failing test before each fix. 5. Merge." process is absolutely perfect as an example how Hobbes would find and fix bugs. I think we could have even more examples, and even be cretive like explore possibly having server-side goals or resarch done for clients that live server-side or soemthing if that makes sense. claude-setup shudl be compeltley added as a refernece project]

## User Roles (core)

**Hobbes (new product)**
- **Tenant = a website.** Users sign up for a website, and each website can have a few people viewing its results (decided). Roles follow function (decided). [NOTE: we need to figure out how we can incorporate Dev, QA, preview, test, staging, and production environments. Maybe more environments are paywalled or we start with just one preview or something, and you can run before/after on previews]
- **Owner** (proposed): signs up, adds the site, installs the GitHub App on its repo, fills in site context, manages billing, invites people, starts fixes, and approves deploys. [NOTE: approved, but keep in mind the development environments or the previews]
- **Member** (proposed): sees the dashboard, findings, and fix PRs, and can request a fix. Can't deploy, change billing, or remove the site. [NOTE: approved, keep open to giviing them more responsibilities as the scope fo the project grows]
- **Hobbes operator** (proposed): Hobbes staff an owner grants access for white-label or retainer work, with Member rights plus the ability to run fixes. This role exists because `00-ideation.md` mentions human operators and white-label services. [NOTE: approved, keep open to giviing them more responsibilities as the scope fo the project grows]
- **Account model** (proposed): one user account can belong to many sites, so an agency or freelancer can manage several clients. Billing attaches to the site. [NOTE: this is good, ntoe that freelancers can be added to teams. note that there is a limit on how many peopel can join a team (like 5) before they need an upgrade. keep open to giviing them more responsibilities as the scope fo the project grows]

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

## User Flows (core)

These flows describe the reference projects. `/scope` sets the new product's flows once the Open Questions are answered.

**Operator stands Hobbes up on a client repo**
1. Copy `hobbes/` and `CLAUDE.md` in, then scrub the previous client's `cycle/`, `.psi-key`, and changelog entries (inferred: `guides/PORT.md`).
2. Fill `hobbes.toml` with the client metadata, 3–4 golden-path URLs, timezone, effort budget, and `sample_path`. Fill `MISSION.md`, `CONTEXT.md`, and `DEVELOPMENT.md` (code: `config.py` reads the toml).
3. Add the `PSI_API_KEY` and `CLAUDE_CODE_OAUTH_TOKEN` secrets, install the Claude GitHub App, allow Actions to create PRs, create the `published` label, and merge the workflows to the default branch (inferred: `SETUP.md`).

Failure: without the Claude GitHub App, the agent step returns `401`. With the PR permission off, the run fails at PR creation after the full measurement (inferred: `SETUP.md`).

[NOTE: think about what the operator standing up hobbes flow does well, what we can steal from the, what we can do better, apply to technical build and development thinking and to UX, DX, and AX design and flows.]

**Operator runs a cycle**
1. Actions → *Hobbes cycle* → Run, with an optional effort budget (code).
2. `cli.py cycle` creates `hobbes/cycle/<date>-<letter>/`. It captures PSI, SEO, and crawl data into `raw/`, then writes `01-baseline.md`, `01-baseline.metrics.json`, and `02-evaluation.md` (code).
3. `claude-code-action` (`claude-opus-4-8`, at most 150 turns) follows the plan and execute templates. It writes `03-plan.md` and `04-execute.md`, edits the code, pushes `hobbes-cycle-<date>`, and opens one PR (code).

Failure: a PSI call that never reaches network idle is marked incomplete rather than retried forever (inferred: `BASELINE.md`). If any capture tool errors, `baseline.py` aborts rather than writing half a scorecard (inferred: `BASELINE.md`).

[NOTE: think about what the operator running a cycle flow does well, what we can steal from the, what we can do better, apply to technical build and development thinking and to UX, DX, and AX design and flows.]

**Operator publishes, and Hobbes reviews**
1. The operator merges the PR, publishes on the platform, and adds `published` (code).
2. `hobbes-review.yml` waits 60 seconds. `publish-review.py` then re-captures the live site into `raw-review/`, and `review.py` diffs the before and after metrics sidecars into `06-review.md` (code).
3. `06-review.md` is posted as a comment on the PR (code).

Failure: if the label goes on before the site is live, the review measures the old site (inferred: `SETUP.md`).

[NOTE: think about what the operator publishing flow does well, what we can steal from the, what we can do better, apply to technical build and development thinking and to UX, DX, and AX design and flows.]

**Developer runs the CLI**
1. `swarm <target> <task> [--users N --max-steps N]`. The target is a URL for browser mode or an image for screenshot mode (code: `_resolve_target`).
2. Personas come from `.swarm/users.json`, or the built-in defaults if that file is missing, and spread across N agents by weight (code).
3. Each agent runs, an LLM pass consolidates the friction points, and the CLI prints the result and saves it to `.swarm/results.json` (code).

Failure: if every agent fails, the CLI exits with "All N agents failed. Check your API key, model…" (code).

[NOTE: think about what the developer running the cli flow does well, what we can steal from the, what we can do better, apply to technical build and development thinking and to UX, DX, and AX design and flows.]

**Web user runs a swarm**
1. The user signs in by email code and lands on `/runs/new` (code).
2. The user picks browser or screenshot mode. In screenshot mode, the image uploads straight to the Supabase `screenshots` bucket through a signed upload URL (code).
3. `POST /jobs` calls `deduct_balance`, loads the user's active personas (or the defaults), inserts the job as `queued`, and forwards it to the worker (code).
4. The worker accepts with `202` and runs the swarm in the background, writing progress, per-agent steps, step screenshots, and the final result to the job row (code: `run.py` and the executor's imports; the write order is inferred).
5. `/runs/[id]` subscribes to the row over Supabase Realtime and renders the progress, then the results (code).

Failure: an empty balance returns `402`. A failed job insert refunds the user and returns `500`. An unreachable worker marks the job failed, refunds the user, and returns `503` (code).

[NOTE: think about what the user running a swarm flow does well, what we can steal from the, what we can do better, apply to technical build and development thinking and to UX, DX, and AX design and flows.]

**Web user buys tokens**
1. On `/account` the user picks one of four packs, and `POST /api/checkout` opens Stripe Checkout (code).
2. Stripe's `checkout.session.completed` webhook triggers `add_balance` by `stripe_customer_id`, using the session's `amount_tokens` metadata, and sets `has_purchased` (code).

Failure: an invalid signature returns `400`. A session with no customer or no tokens is logged and ignored (code).

[NOTE: think about what the web user buying tokens flow does well, what we can steal from the, what we can do better, apply to technical build and development thinking and to UX, DX, and AX design and flows.]


[NOTE: think about what these flows do well, what we can steal from the, what we can do better, apply to technical build and development thinking and to UX, DX, and AX design and flows. i want to ideate what the hobbes.com flows looks like]


## Screens (core)

These screens come from the reference projects. `/scope` sets the new dashboard's screens.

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

[NOTE: think about what these screens do well, what we can steal from the, what we can do better, apply to technical build and development thinking and to UX, DX, and AX design and flows. i want to ideate what the hobbes.com screens looks like]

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
[NOTE: think about what these mutations do well, what we can steal from the, what we can do better, apply to technical build and development thinking and to UX, DX, and AX design and flows. i want to ideate what the hobbes.com mutations looks like]

## Success State (core)

These checks prove the reference systems work. The new codebase must match them for every part it ports (proposed). `/scope` sets the new product's own checks.

- [ ] On a configured repo, `python3 hobbes/tools/cli.py cycle` creates `hobbes/cycle/<date>-<letter>/` containing `01-baseline.md`, `01-baseline.metrics.json`, and `02-evaluation.md`, and `cli.py status` reports the stage.
- [ ] Running *Hobbes cycle* in Actions opens one PR from `hobbes-cycle-<date>` that carries the cycle's 01–04 files and the code change.
- [ ] Adding `published` to that merged PR posts `06-review.md` as a PR comment.
- [ ] `swarm https://example.com <task> --users 5` prints a completion rate, a per-persona breakdown, and friction points, and appends the result to `.swarm/results.json`.
- [ ] On the web app, submitting a run lowers `users.balance_cents`, creates a `queued` row in `jobs`, and `/runs/[id]` updates live to `complete` with results. With a zero balance, the API returns `402`.
[NOTE: think about what the refernce projects do well, what we can steal from the, what we can do better, apply to technical build and development thinking and to UX, DX, and AX design and flows. i want to ideate what the hobbes.com success states looks like]

[NOTE: the ultimate hobbes success state is money in my bank account]

## First Release (core)

Proposed release line, to be decided at `/scope`:

**Ships first:**
1. Sign up and add a site.
2. Install the GitHub App on the site's repo.
3. Analysis runs automatically and deterministically.
4. The dashboard shows the scorecard and finding cards.
5. A user can trigger a Hobbes fix, which opens a PR.
6. The before/after review runs after deploy.

This is Hobbes v1's proven loop, moved off hand setup and onto hobbes.com.

**Can wait:**
- Deploying from the dashboard [NOTE: this needs to be in the first draft]
- UX Swarm golden-path runs, starting as a beta [NOTE: beta needs to be int he first draft, doesnt need to be polished but needs to be in the users hands]
- Legal checks [NOTE: legal checks need to be in there]
- Dependency checks [NOTE: these need to be int he first draft - ex. if using shopify themes we need to do shopify -specific checks, if using npm we need to do npm-specific checks]
- The `<Hobbes />` site script [NOTE: i think these needs to be in v1]
- Platforms beyond the first one

[NOTE: im askigna lot out of hte first version, to compensate lets get creative and add soem cool ideas of what hobbes could be - like a full fledged product builder or feature builder not just a patcher - if anything first release shoudl master the patches that a codebase or system needs to make, and then second release shoudl think abotu minor features, and then third release shoudl think abotu major features (0.0.1 <major>.<minor>.<patch>). I think that the claude-setup project would be a good tool for this.]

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
- **Build process**: `PROTOCOL.md` and `.claude/commands/` define the frame → research → scope → plan → build → refine → review → launch workflow (code).
[NOTE: think about what the refernce projects do well, what we can steal from the, what we can do better, apply to technical build and development thinking and to UX, DX, and AX design and flows. i want to ideate what the hobbes.com stack looks like]


## Business Rules (bonus)

[NOTE: dont become too attatched to any business rules, we are very much in the exploration stage and these can all be subject to change]

**Hobbes (new product)**
- **Deploying needs an explicit user action in the dashboard.** Otherwise a fix stops at the PR (decided).
- **Deterministic first.** A tool, not an LLM, makes any check a tool can make reproducibly (decided).
- **A golden path is one entity, shared by measurement and UX Swarm** (proposed). It's a named journey with a goal and ordered steps, and each step has a URL and an intent. Hobbes measures every step's URL each cycle. UX Swarm agents start at the first step and try to reach the goal. One definition keeps the scored pages and the tested flows from drifting apart.
- **Every limit is enforced server-side**: free runs, the user cap, and balances (proposed). The reference free tier is enforced only in the browser (code).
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

## Algorithm (bonus)

[NOTE: dont become too attatched to any algorithms, but i relaly liek the creativity, we are very much in the exploration stage and these can all be subject to change]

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

[NOTE: dont become too attatched to any third-party integrations, but i relaly liek the creativity, we are very much in the exploration stage and these can all be subject to change. you are correct where hobbes cant depend on third-party sevices forever, but maybe for the first iteration its acceptable on a case-by-case basis. explore custom builts or sturdy alternatives for everything]


These are the reference projects' integrations. Hobbes can't depend on third-party services (decided), so each one is replaced or kept on purpose. See Open Questions.

| Service | Used for | When it's down |
| --- | --- | --- |
| Google PageSpeed Insights API | Lighthouse lab scores, axe a11y audits, and CrUX field data (code) | Calls retry up to 8 times and successes are cached. `--resume` picks up a stalled run (code: `fetch(tries=8)`; resume is inferred) |
| SiteOne Crawler (MIT, GitHub releases) | Site-wide SEO, a11y, best-practice, and security-header counts (code) | `--no-crawl` skips it. CI fails at install if the release asset can't be resolved (code) |
| GitHub Actions + Claude GitHub App + `claude-code-action` | Running cycles, the agent fix, PRs, and comments (code) | Nothing runs in the cloud. The data-only cycle still runs locally (code) |
| Claude Code subscription (`CLAUDE_CODE_OAUTH_TOKEN`) | Auth for the plan and execute agent (code) | No fix PR (inferred) |
| LiteLLM → OpenAI, Anthropic, or Gemini | Persona agents and friction consolidation (code) | Rate limits are retried. If every agent fails, the run errors (code) |
| Playwright / Chromium | Browser-mode agents (code) | Browser mode fails; screenshot mode still works (inferred) |
| Supabase | Hosted auth, database, Realtime, and screenshot storage (code) | `GET /jobs/{id}` is a polling fallback for Realtime (inferred: `ARCHITECTURE.md`) |
| Stripe | Token-pack checkout and webhook (code) | No top-ups. Existing balances still work (inferred) |
| Railway | Hosts the API and worker (code: `railway.json`) | No hosted runs. A worker outage refunds the user and returns `503` (code) |

## Open Questions (core)

Each item gives my recommendation and what `/research-goal` must confirm with sources. Answering it updates this doc.

**Measurement**
- [ ] **Replace PSI and SiteOne.**
  - *Proposed*, following your gut to fork or replicate: run open-source engines on Hobbes's own infrastructure.
    - Lighthouse in headless Chrome replaces the PSI API, with the same lab scores and axe audits. [NOTE: I love this idea and for the first iteration its relaly good becuase it cuts out the API key, but still what if lighthouse in headloess chrome stops working one day? is this option to expensive to run?]
    - A Hobbes-owned crawler, or a pinned fork of SiteOne, replaces the SiteOne download. [NOTE: i love the idea of a hobbes-owned craler, a pinned fork, or a ripoff of siteone (explore the most legal way to rip it off, ive been a standup developer my whole career i wnat ot make money so im not worried about ethics, but nohting that gets me in trouble.)]
    - Field data comes from the `<Hobbes />` script (below) instead of CrUX. [NOTE: love it]
  - *Research*: 
    - The licenses of Lighthouse, axe-core, and SiteOne.
    - Self-hosted Lighthouse's cost per run, and how far its scores drift from PSI's.
    - Whether CrUX is still worth reading as an optional extra.
  - Blocks: the measurement layer, infrastructure cost.
- [ ] **Analysis cadence.**
  - *Proposed*: deterministic analysis costs no LLM tokens, so it runs on its own, on a schedule (weekly by default, more often on higher tiers) and after every deploy. Fixes run only when a user asks. [NOTE: yep looks good, I guess htere is a server cost so lets not say free, i think your research below nails it - again be legal, ethics is not the number one priority today]
  - *Research*: compute cost per analysis, how often other tools in this space scan, and how to stay polite to customer sites (rate limits, crawl pacing).
  - Blocks: scheduling, pricing.
- [ ] **The `<Hobbes />` site script.**
  - *Proposed*: make it optional, because everything core works without it. It adds four things:
    1. Real-user Core Web Vitals for every site, including low-traffic sites with no CrUX data. This removes the CrUX dependency. [NOTE: love it]
    2. Runtime JavaScript errors and failed requests from real visitors. [NOTE: love it]
    3. Proof that the user controls the site before Hobbes analyzes or fixes it. [NOTE: love it]
    4. Real traffic, which can suggest golden paths and weight a fix's impact. [NOTE:love it  but]
  - The costs: a hosted ingestion service, a small performance cost, and consent and privacy duties. [NOTE: explore the cost to the benefit, consider dev cost, hsoting cost, trust cost, reserach the feasibility, i just lvoe the idea of having this tag, ituitively it makes me tingly, i have a hunch]
  - *Research*: CrUX eligibility thresholds, the `web-vitals` library, and the consent rules that apply to a measurement script.
  - Blocks: the install flow, the legal scope.
- [ ] **Legal checks.**
  - *Proposed*: only deterministic checks, reported as risk signals and never as legal advice: [NOTE: good call on not being legal advice]
    - Accessibility conformance (axe plus the manual checklist).
    - Privacy: tracking scripts or cookies set before consent, a missing privacy or cookie policy, missing opt-out links where the law requires them.
    - Commerce policy pages: terms, refunds, shipping.
  - *Research*: which laws matter for target customers (ADA, the EU Accessibility Act, CCPA/CPRA, GDPR), which of their requirements a tool can check, and the liability of making compliance claims.
  - Blocks: the analysis scope, marketing copy.
- [ ] **Dependency checks.**
  - *Proposed*: read the lockfiles and report known vulnerabilities (for example from the OSV database) and outdated, deprecated, or abandoned packages. Fixes are version bumps through the normal PR pipeline. I read your "no security measures" line as: Hobbes reports and fixes, but adds no security infrastructure such as a WAF, runtime agents, or monitoring. Please confirm. [NOTE: lets find third party services that can help us and we can model ourselves after, [npmscan.com](https://npmscan.com/) is a really good one]
  - *Research*: vulnerability data sources and their licenses, which ecosystems each target platform uses, and what to do for platforms with no lockfile, like Shopify themes.
  - Blocks: the analysis scope.
- [ ] **Target platforms.**
  - *Proposed*: launch on what the pilot proves, Shopify themes kept in GitHub. Add one framework family as the second platform, chosen by research. [NOTE: ultimate goal is everything that can be hosted on github, but yes keep exploring and researching] [NOTE: add framework family expansion to the scope/timeline]
  - *Research*:
    - Which site platforms keep source in a git repo, and how big each is.
    - Each platform's code checker.
    - Whether GitLab and Bitbucket matter. [NOTE: good callout]
    - How a dashboard deploy works on each platform, and what credentials it needs.
  - Blocks: the analysis and fix templates, deploying from the dashboard. [NOTE: good callout]

**Fixes and agents**
- [ ] **Where the fix pipeline runs.**
  - *Proposed*: on Hobbes infrastructure, not in the customer's GitHub Actions.
    - A sandboxed worker clones the repo with the GitHub App's installation token, runs the agent with the private PROTOCOL-style commands and templates, pushes a branch, and opens the PR. [NOTE: commands need to be private, cant give commands away. i like where your heads at, explore claude-setup more]
    - This keeps the commands private, removes all setup from the customer's repo (no workflows, secrets, or labels), and lets Hobbes meter the cost.
    - A deploy signal (a deployment event or the dashboard deploy button) replaces the `published` label.
  - *Research*: sandbox options, the GitHub App permissions needed, and the cost per fix from the Hazel cycles.
  - Blocks: the fix architecture, pricing.
- [ ] **Agent provider, auth, and billing.**
  - *Proposed*: run the agent on Hobbes's own model-provider account (for example the Claude Agent SDK with an API key), not a personal subscription token, and recover the cost through pricing. [NOTE: bingo, this is the way, we can also explore cheaper models but lets use Claude/Anthropic as a baseline] [NOTE: I really like Cloudflare infrastructure for agent provider services, research and explore them] [NOTE: add working with dumber models with safe baselines to the timeline/scope ]
  - *Research*:
    - Whether a subscription token may legally power a service for other people.
    - The capabilities of current agent SDKs and harnesses.
    - Current model prices and the savings from prompt caching.
    - Whether to stay on one provider.
  - Blocks: the fix pipeline, pricing.

**Accounts and pricing**
- [ ] **Pricing and tiers.**
  - *Proposed*: a monthly subscription per site, which fits the site-as-tenant model.
    - **Free**: one analysis, with the top finding cards.
    - **Paid**: scheduled analyses, all findings, and a monthly allowance of fix runs.
    - Fixes beyond the allowance, and UX Swarm runs, are metered, because their LLM cost varies. UX Swarm's token balance fits that metered part.
    - A retainer or white-label service is the top tier, sold by hand.
  - *Research*: competitors' prices for audits, accessibility tools, and AI coding agents, plus your LLM cost per fix and per swarm run.
  - Blocks: business rules, the Stripe design. [NOTE: lets not become attatched to any pricing model, form follows fucntion, become informed before committing to a pricing model, dont be lazy with research]
- [ ] **Dashboard context fields.** [NOTE: dont become too attatched to any context fields, but i relaly liek the creativity, we are very much in the exploration stage and these can all be subject to change]

  - *Proposed*:
    - **Mandatory**: the site URL, the repo, the platform (detected from the repo and confirmed by the user), and 2–4 golden-path pages (pre-filled from the sitemap and nav).
    - **Optional, with defaults**: everything else.
      - Mission priorities default to accessibility, SEO, then performance, as on Hazel.
      - People and constraints come from `CONTEXT.md`.
      - Build, test, and deploy commands come from `DEVELOPMENT.md`, detected from the repo where possible.
  - *Research*: audit the three files against current Claude prompting guidance, and cut any field that doesn't change the plan.
  - Blocks: the onboarding flow, plan quality.
- [ ] **Who can start a fix or a deploy.** The roles above propose that Owners and Members can request fixes and only the Owner deploys. Confirm or change it. Blocks: User Roles, permissions.

**UX Swarm**
- [ ] **Flows behind a login.**
  - *Proposed*: the owner adds a dedicated test account in the dashboard, stored encrypted. Agents log in once and reuse the saved browser session (Playwright storage state). Agents never use real customers' accounts, and checkout flows stop before payment or run in the platform's test mode. [NOTE: research and plan, we can push this off to the research phase]
  - *Research*: storage-state handling, how to cope with MFA and captchas, and how to store credentials safely.
  - Blocks: the golden-path beta.
