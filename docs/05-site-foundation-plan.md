# Site foundation plan

Feature: **Site foundation**, from `04-scope.md` Phase 1 (line 8): "the Workers API, D1 for users, sites, and memberships, one Durable Object per site for its data, schedule, and live progress, R2 for raw captures and docs, and Workflows for jobs. Every request checks membership." Depends on nothing. Size M.

Written 2026-12-04 from `01-goal.md`, `04-scope.md`, `03-research.md` (§1 item 1, §4.1, §4.2), and `02-research.md` (§1.1, §2, §2.1, §4 item 6).

## What this repo has today

No product code. The repo holds `CLAUDE.md`, `PROTOCOL.md`, `.claude/commands/`, `docs/`, and `reference-projects/` (reference only, decided in `01-goal.md` line 13). There is no `package.json`, `tsconfig.json`, `.gitignore`, test runner, or CI. So this plan creates the project skeleton, and every later Phase 1 feature builds on it.

What the reference code teaches this feature:
- `reference-projects/ux-swarm-private/supabase/schema.sql` limits every table to the user's own rows with row-level security (lines 29–38, 94–100), and constrains job status to `queued | running | complete | failed` (lines 76–77). Hobbes keeps the same four statuses. Per-site Durable Objects replace RLS for site data; the Worker's membership check replaces it for D1 (`02-research.md` §2.1, §4 item 6).
- `reference-projects/hazel/hobbes/tools/baseline.py` writes captures into a per-cycle `raw/` folder (line 74) and aborts rather than writing half a scorecard (`01-goal.md` line 124). Hobbes keeps both: each run gets its own R2 prefix, and a failed step marks the run `failed` instead of finishing it.

## Approach

One Worker at the repo root, written in TypeScript, with four bindings:

| Binding | Kind | Holds |
| --- | --- | --- |
| `DB` | D1 `hobbes` | `users`, `sessions`, `sites`, `memberships` |
| `SITE_AGENT` | Durable Object `SiteAgent` (Agents SDK, SQLite) | one per site, named by site ID: `analysis_runs`, live run state |
| `ANALYSIS_WORKFLOW` | Workflow `AnalysisWorkflow` | one instance per analysis run |
| `FILES` | R2 `hobbes-files` | `sites/<siteId>/runs/<runId>/raw/…`, later stage docs |

Request flow:

```
browser ── cookie ──► Worker fetch
                        ├─ /api/sites/:siteId/...  → requireMember(D1, one query) → SiteAgent RPC
                        └─ /agents/site-agent/:id  → routeAgentRequest(onBeforeConnect/onBeforeRequest
                                                     → requireMember) → SiteAgent WebSocket (readonly)
SiteAgent.startAnalysis() → INSERT run (queued) → setState → runWorkflow(ANALYSIS_WORKFLOW)
AnalysisWorkflow: step "start" → agent.markRun(running) · step "measure" · step "finish" → agent.markRun(complete)
                  any throw → step "fail" → agent.markRun(failed, message) → rethrow
SiteAgent.markRun() → UPDATE run → setState (broadcast) → on finish, UPDATE sites.latest_run_at in D1
```

Why this shape:
- It's the architecture `03-research.md` §1 item 1 and `02-research.md` §1.1 chose and you approved: Workers, D1 for the global tables, one Agents SDK Durable Object per site, R2, Workflows, split by site from day one.
- **Identity lives in the foundation; sign-in doesn't.** "Every request checks membership" needs to know who the user is, so the foundation owns the `sessions` table and the lookup. Creating sessions (email code, GitHub) belongs to *Sign up and add a site*. Tests insert session rows directly.
- **One query decides access.** `requireMember` joins `sessions` to `memberships` for the cookie's hashed token and the site in the path, and returns the role. No row means 404, so a non-member can't learn whether a site exists.
- **The agent is reached only through the Worker.** `routeAgentRequest` handles `/agents/*`, and both its hooks run `requireMember` before the request wakes the agent. Every connection is readonly (`shouldConnectionBeReadonly` returns `true`), so a browser can watch state but never set it. No method is marked `@callable`.
- **The agent owns run status.** The Workflow changes status only by calling the agent's `markRun` over RPC from inside a durable step, so a retried step can't double-apply, and the browser sees every change through `setState`.
- **One active run per site**, enforced in the agent's SQLite (business rule: every limit is enforced on the server, `01-goal.md` line 348). A second request while a run is `queued` or `running` gets `409` with the active run's ID.
- **Tables exist only when a feature needs them** (decided, `02-research.md` §2). The foundation creates only the columns it reads or writes. Repo, billing, and control-proof columns arrive with their features as new migrations.
- **No UI.** The first screen arrives with *Sign up and add a site*, which also picks how static assets are served. Experience Principles still apply to the DX and AX: one `npm test`, one `npm run typecheck`, and one `wrangler dev` cover everything.

### Package versions (checked 2026-12-04 with `npm view`)

| Package | Version | Why |
| --- | --- | --- |
| `agents` | 0.34.1 | `Agent`, `routeAgentRequest`, `getAgentByName`, `AgentWorkflow` |
| `wrangler` | 4.171.0 | dev, D1 migrations, `wrangler types` |
| `@cloudflare/vitest-plugin` | 1.10.3 | Workers test runtime; the renamed `@cloudflare/vitest-pool-workers` (renamed 2026-08-19); peer `vitest ^4.1.0 \|\| ^5.0.0` |
| `vitest` | 5.1.2 | test runner |
| `typescript` | 7.0.2 | `tsc --noEmit` |

Runtime types come from `wrangler types` (generates `worker-configuration.d.ts`), not `@cloudflare/workers-types`. npm, not pnpm: `ux-swarm-private/web` uses npm with `package-lock.json`, and it adds no tool.

## Alternatives rejected

- **One shared D1 for site data.** Hits D1's 10 GB cap in ~6 months at 1,000 sites daily, and runs one query at a time (`02-research.md` §2.1). Per-site agents also isolate customers.
- **Hono or another router.** Workers support `URLPattern` natively, and the foundation has three routes. Revisit if the route count grows past what a short table reads well.
- **A separate progress Durable Object or polling.** The Agents SDK's `setState` already broadcasts to connected WebSockets (`03-research.md` §4.1).
- **Leave the Workflow to *First scan with live progress*.** The scope puts Workflows in the foundation, and the run lifecycle (status, failure, R2 prefix, D1 summary) is the part every job reuses. The foundation ships the lifecycle; *First scan* fills in the `measure` step.
- **A placeholder `measure` step that succeeds.** A run that "completes" with no measurement would teach the wrong thing. Until the Measurement container exists, `measure` throws `NonRetryableError("Measurement is not available yet")`, so a run ends `failed` with that message. Tests mock the step's result to cover success.
- **JWTs instead of sessions.** A signed token can't be revoked before it expires; a session row can. One D1 read per request is cheap, and the same query does the membership check.
- **403 for non-members.** It confirms the site exists. 404 doesn't.
- **A role-permission matrix now.** Every role may view and start an analysis today. Owner-only actions (billing, deploy, remove site) bring the matrix with them.
- **Creating remote Cloudflare resources** (D1 database, R2 bucket) and deploying. Those act on your Cloudflare account, so this plan runs everything locally. The checklist lists the commands for you to run when you want a deploy.

## Files to create

All new. Paths are from the repo root.

| File | Purpose |
| --- | --- |
| `.gitignore` | `node_modules/`, `.wrangler/`, `.dev.vars` |
| `package.json`, `package-lock.json` | scripts: `dev`, `test`, `typecheck`, `types`, `db:migrate:local` |
| `tsconfig.json` | strict, `include: ["src", "test", "worker-configuration.d.ts"]` so `reference-projects/` is never compiled |
| `wrangler.jsonc` | bindings, DO migration, Workflow, `vars.APP_ORIGIN` |
| `worker-configuration.d.ts` | generated by `wrangler types`, committed |
| `vitest.config.ts` | `cloudflareTest()` plugin, `include: ["test/**/*.test.ts"]`, D1 migrations as a test binding |
| `migrations/0001_init.sql` | D1 schema |
| `src/index.ts` | Worker `fetch`, routes, exports `SiteAgent` and `AnalysisWorkflow` |
| `src/auth.ts` | `requireMember`, `checkOrigin`, `hashToken` |
| `src/site-agent.ts` | `SiteAgent`: schema migrations, run lifecycle, state |
| `src/analysis-workflow.ts` | `AnalysisWorkflow`: start → measure → finish, fail on any error |
| `test/apply-migrations.ts` | applies D1 migrations before each test file |
| `test/seed.ts` | inserts a user, session, site, and membership for tests |
| `test/auth.test.ts`, `test/agent.test.ts`, `test/workflow.test.ts` | see Verification |

## Code for the non-obvious parts

### `wrangler.jsonc`

```jsonc
{
  "name": "hobbes",
  "main": "src/index.ts",
  "compatibility_date": "2026-12-01",
  "compatibility_flags": ["nodejs_compat"],
  "vars": { "APP_ORIGIN": "http://localhost:8787" },
  "d1_databases": [{ "binding": "DB", "database_name": "hobbes", "database_id": "local", "migrations_dir": "migrations" }],
  "r2_buckets": [{ "binding": "FILES", "bucket_name": "hobbes-files" }],
  "durable_objects": { "bindings": [{ "name": "SITE_AGENT", "class_name": "SiteAgent" }] },
  "workflows": [{ "name": "analysis", "binding": "ANALYSIS_WORKFLOW", "class_name": "AnalysisWorkflow" }],
  "migrations": [{ "tag": "v1", "new_sqlite_classes": ["SiteAgent"] }]
}
```

`database_id` is replaced with the real ID when you create the remote database.

### `migrations/0001_init.sql`

```sql
CREATE TABLE users (
  id TEXT PRIMARY KEY,
  email TEXT NOT NULL UNIQUE,
  github_user_id INTEGER UNIQUE,
  created_at TEXT NOT NULL
);

-- id is the SHA-256 hex of the cookie token, so a leaked table can't be replayed.
CREATE TABLE sessions (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX sessions_user ON sessions(user_id);

CREATE TABLE sites (
  id TEXT PRIMARY KEY,
  url TEXT NOT NULL,
  latest_score_json TEXT,
  latest_run_at TEXT,
  created_at TEXT NOT NULL
);

CREATE TABLE memberships (
  site_id TEXT NOT NULL REFERENCES sites(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role TEXT NOT NULL CHECK (role IN ('owner', 'member', 'operator')),
  created_at TEXT NOT NULL,
  PRIMARY KEY (site_id, user_id)
);
CREATE INDEX memberships_user ON memberships(user_id);
```

### `src/auth.ts`: one query decides access

```ts
export type Role = "owner" | "member" | "operator";
export type Member = { userId: string; role: Role };

const COOKIE = "__Host-session";

export async function requireMember(request: Request, env: Env, siteId: string): Promise<Member | Response> {
  const token = readCookie(request, COOKIE);
  if (!token) return new Response("Unauthorized", { status: 401 });
  const row = await env.DB.prepare(
    `SELECT s.user_id AS userId, m.role AS role
       FROM sessions s
       LEFT JOIN memberships m ON m.user_id = s.user_id AND m.site_id = ?2
      WHERE s.id = ?1 AND s.expires_at > ?3`,
  ).bind(await hashToken(token), siteId, new Date().toISOString()).first<{ userId: string; role: Role | null }>();
  if (!row) return new Response("Unauthorized", { status: 401 });
  if (!row.role) return new Response("Not found", { status: 404 });
  return { userId: row.userId, role: row.role };
}

// Cookies ride along on cross-site POSTs and WebSocket upgrades; Origin is how we refuse them.
export function checkOrigin(request: Request, env: Env): Response | null {
  return request.headers.get("Origin") === env.APP_ORIGIN ? null : new Response("Forbidden", { status: 403 });
}
```

`hashToken` is `crypto.subtle.digest("SHA-256", …)` as hex. `readCookie` parses the `Cookie` header. Both stay in this file.

### `src/index.ts`: routes

```ts
const routes = {
  site: new URLPattern({ pathname: "/api/sites/:siteId" }),
  analyses: new URLPattern({ pathname: "/api/sites/:siteId/analyses" }),
};

export default {
  async fetch(request, env) {
    const agentResponse = await routeAgentRequest(request, env, {
      onBeforeConnect: (req) => guardAgent(req, env),
      onBeforeRequest: (req) => guardAgent(req, env),
    });
    if (agentResponse) return agentResponse;
    // GET /api/sites/:siteId → { id, url, role, latestRunAt, run: agent.state.run }
    // POST /api/sites/:siteId/analyses → checkOrigin, requireMember, agent.startAnalysis("manual")
    //   → 202 { runId } or 409 { runId } when one is active
    return new Response("Not found", { status: 404 });
  },
} satisfies ExportedHandler<Env>;

// /agents/site-agent/<siteId>: the only agent class, named by site ID.
async function guardAgent(req: Request, env: Env): Promise<Response | void> {
  const match = new URLPattern({ pathname: "/agents/site-agent/:siteId" }).exec(req.url);
  if (!match) return new Response("Not found", { status: 404 });
  const denied = checkOrigin(req, env);
  if (denied) return denied;
  const member = await requireMember(req, env, match.pathname.groups.siteId!);
  if (member instanceof Response) return member;
}
```

The exact hook return types get checked against `agents` 0.34.1 during build.

### `src/site-agent.ts`: per-site schema and run lifecycle

```ts
type RunStatus = "queued" | "running" | "complete" | "failed";
type Run = { id: string; status: RunStatus; startedAt: string; finishedAt: string | null; error: string | null };
export type SiteState = { run: Run | null };

// Append-only. Each agent applies what it hasn't seen when it wakes.
const MIGRATIONS = [
  `CREATE TABLE analysis_runs (
     id TEXT PRIMARY KEY,
     trigger TEXT NOT NULL CHECK (trigger IN ('manual', 'signup', 'schedule', 'deploy')),
     status TEXT NOT NULL CHECK (status IN ('queued', 'running', 'complete', 'failed')),
     raw_prefix TEXT NOT NULL,
     error TEXT,
     started_at TEXT NOT NULL,
     finished_at TEXT
   )`,
];

export class SiteAgent extends Agent<Env, SiteState> {
  initialState: SiteState = { run: null };

  async onStart() {
    const sql = this.ctx.storage.sql;
    this.ctx.storage.transactionSync(() => {
      sql.exec("CREATE TABLE IF NOT EXISTS hobbes_schema (version INTEGER NOT NULL)");
      const version = sql.exec<{ version: number }>("SELECT version FROM hobbes_schema").toArray()[0]?.version ?? 0;
      for (const statement of MIGRATIONS.slice(version)) sql.exec(statement);
      sql.exec("DELETE FROM hobbes_schema");
      sql.exec("INSERT INTO hobbes_schema (version) VALUES (?)", MIGRATIONS.length);
    });
  }

  shouldConnectionBeReadonly() {
    return true;
  }

  async startAnalysis(trigger: "manual" | "signup"): Promise<{ runId: string; started: boolean }> {
    const active = this.sql<{ id: string }>`SELECT id FROM analysis_runs WHERE status IN ('queued', 'running')`[0];
    if (active) return { runId: active.id, started: false };
    const id = crypto.randomUUID();
    const startedAt = new Date().toISOString();
    this.sql`INSERT INTO analysis_runs (id, trigger, status, raw_prefix, started_at)
             VALUES (${id}, ${trigger}, 'queued', ${`sites/${this.name}/runs/${id}/raw/`}, ${startedAt})`;
    this.setState({ run: { id, status: "queued", startedAt, finishedAt: null, error: null } });
    await this.runWorkflow("ANALYSIS_WORKFLOW", { runId: id }, { id });
    return { runId: id, started: true };
  }

  // Called only by AnalysisWorkflow from inside a durable step.
  async markRun(runId: string, status: Exclude<RunStatus, "queued">, error: string | null = null) {
    // ... UPDATE the row only from an earlier status, setState, and on complete/failed
    // UPDATE sites SET latest_run_at in D1.
  }
}
```

The `SELECT` and `INSERT` in `startAnalysis` run with no `await` between them, so the Durable Object's input gate makes the check-then-insert atomic: two concurrent requests can't both start a run.

The table prefix `hobbes_` keeps our tables apart from the SDK's own `cf_agents_*` tables.

### `src/analysis-workflow.ts`

```ts
export class AnalysisWorkflow extends AgentWorkflow<SiteAgent, { runId: string }> {
  async run(event: AgentWorkflowEvent<{ runId: string }>, step: AgentWorkflowStep) {
    const { runId } = event.payload;
    try {
      await step.do("start", () => this.agent.markRun(runId, "running"));
      await step.do("measure", async () => {
        throw new NonRetryableError("Measurement is not available yet");
      });
      await step.do("finish", () => this.agent.markRun(runId, "complete"));
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      await step.do("fail", () => this.agent.markRun(runId, "failed", message));
      throw error;
    }
  }
}
```

*First scan with live progress* replaces the `measure` body with the container call and its per-run progress.

### As built: where the code differs from the snippets above

The snippets above are the plan. The code departs from them as follows; the code is right.

- **Routing (`src/index.ts`).** `routeAgentRequest` runs only for `/agents/site-agent/:siteId`, and `siteId` is read once outside the hooks, which share one `guard`. Any other `/agents/*` path is a 404 from the Worker.
- **Origin check (`src/auth.ts`).** `checkOrigin` skips plain `GET` and `HEAD` requests (same-origin reads send no `Origin`) and checks everything else, including WebSocket upgrades. `index.ts` calls it for every non-agent route instead of only `POST …/analyses`.
- **Reading a run.** `SiteAgent` has a `currentRun()` method, and the Worker calls it instead of reading `agent.state.run`.
- **Run status moves (`src/site-agent.ts`).** An `ALLOWED_FROM` table limits which status each status can follow, and `markRun` throws on an illegal move. A finished run stays finished.
- **`markRun` and D1.** For `complete`, the `sites.latest_run_at` write happens before the status changes, so a run is never `complete` without its summary. If that write fails, the run stays `running` and the Workflow's `fail` step marks it `failed`. For `failed`, the write happens after, and a retried step repeats it. A retried step for a run that is no longer the agent's current run changes nothing.
- **Workflow start failure.** If `runWorkflow` throws, `startAnalysis` marks the run `failed` and rethrows, so a run that never started can't block the site.
- **Error text (`src/analysis-workflow.ts`).** The `fail` step strips the runtime's leading `XxxError: ` before storing the message.
- **Exports.** `MIGRATIONS` is exported so the migration test can compare against its length.
- **Config.** `.gitignore` also lists `.DS_Store`. `tsconfig.json` also includes `vitest.config.ts`. `wrangler.jsonc` holds the real D1 ID and the production `APP_ORIGIN`, and `npm run dev` serves on port 8790 and overrides the origin to match with `--var` (8787 is taken by the Claude Code proxy on the author's machine). Tests run with the production origin.
- **Repo tooling.** A Stop hook (`.claude/hooks/stop-checks.sh`, `.claude/settings.json`) runs `typecheck` and `lint` when Claude stops. There is no `lint` script yet, so it is skipped.

## Verification

### Success State checks (copied from `01-goal.md`)

- [x] A new user enters a URL and sees a scorecard with findings, with no repo connected. *(This feature proves the path under it: a member can start an analysis on a site with no repo, watch its status change live over the agent's WebSocket (`test/workflow.test.ts`, "live progress"), and the run's row lands in the site's own storage. The URL entry, scorecard, and findings come with later Phase 1 features. Writing captures to R2 (`FILES`) also waits for *First scan with live progress*, because `measure` can't produce any yet.)*

From Business Rules (`01-goal.md` line 348): **Every limit is enforced server-side.** Here: one active analysis per site.

### Tests (`npm test`, all in the Workers runtime)

`test/auth.test.ts`, through `SELF.fetch`:
- [x] No cookie → `401`. Unknown token → `401`. Expired session → `401`.
- [x] Valid session, not a member of the site → `404`, for both `/api/sites/:id` and `/agents/site-agent/:id`.
- [x] Each of `owner`, `member`, `operator` → `200` on `GET /api/sites/:id`.
- [x] `POST /api/sites/:id/analyses` with a wrong or missing `Origin` → `403`, and no run is created.
- [x] Any other agent path (`/agents/other/:id`) → `404`.

`test/agent.test.ts`:
- [x] A member's WebSocket upgrade returns `101` and the agent sends its current state (after the identity message).
- [x] A state update sent by that client is rejected, and the stored state is unchanged.
- [x] A second `POST …/analyses` while a run is active → `409` with the same run ID.
- [x] Waking an agent twice applies each migration once (`hobbes_schema.version` equals `MIGRATIONS.length`, and the table exists once).

`test/workflow.test.ts`, with `introspectWorkflowInstance`:
- [x] `measure` mocked to succeed → run ends `complete`, agent state shows `complete`, and `sites.latest_run_at` is set in D1.
- [x] `measure` unmocked → run ends `failed` with "Measurement is not available yet", and a new run can then start.

### Commands

- [x] `npm run typecheck` (`wrangler types && tsc --noEmit`) passes.
- [x] `npm test` passes.
- [x] Local smoke test: `npm run db:migrate:local`, seed one user, session, site, and membership with `wrangler d1 execute hobbes --local --command "…"`, run `npm run dev`, then `curl -H "Cookie: __Host-session=<token>" localhost:8790/api/sites/<id>` returns the site, and the same request with another site's ID returns `404`.

## Risks

| Risk | Mitigation |
| --- | --- |
| `agents` is 0.x and moves fast (0.17 in June, 0.34 now). Hook names or return types in the snippets may differ | Pin the exact version. Check each API against the installed package's types during build, not against these snippets |
| The test plugin was renamed in August 2026, and some Cloudflare pages still show the old package and config | Use `@cloudflare/vitest-plugin` with `cloudflareTest()`; follow the current configuration page |
| TypeScript 7 is the new native compiler, and a tool may not support it yet | If `wrangler types` output or the test plugin breaks under it, fall back to TypeScript 6 and note it in the plan |
| A Workflow that dies outside a step leaves a run `running` forever, which blocks new runs | Workflows retry steps durably; a stale-run sweep belongs with *Scheduled analysis and trend*, which adds the agent's schedule |
| Per-site migrations run on wake, so a bad migration breaks every site as it wakes | Each migration runs in one transaction with its version bump; tests cover a fresh agent and a re-woken one |
| `sites.latest_run_at` in D1 and the run in the agent can disagree if the D1 write fails | The agent is the source of truth; D1 holds only the summary for the cross-site Sites screen (`02-research.md` §2.1). The `finish` step retries the D1 write |
| Origin check depends on `APP_ORIGIN` per environment | One `vars` value per wrangler environment; a wrong value fails closed (`403`) |

## Checklist

### Phase 1: Project skeleton
- [x] Add `.gitignore`, `package.json` (pinned versions above), `tsconfig.json`, `wrangler.jsonc`, `vitest.config.ts`
- [x] `npm install`; generate and commit `worker-configuration.d.ts`
- [x] `npm run typecheck` passes on an empty Worker that returns `404`

### Phase 2: D1 and membership
- [x] Write `migrations/0001_init.sql`; `test/apply-migrations.ts`; `test/seed.ts`
- [x] Write `test/auth.test.ts` (failing first)
- [x] Write `src/auth.ts` and the `/api/sites/:siteId` route until the auth tests pass

### Phase 3: Site agent
- [x] Write `test/agent.test.ts` (failing first)
- [x] Write `src/site-agent.ts`: migrations, readonly connections, `startAnalysis`, `markRun`
- [x] Wire `routeAgentRequest` with `guardAgent`, and `POST /api/sites/:siteId/analyses`, until the agent tests pass

### Phase 4: Analysis workflow
- [x] Write `test/workflow.test.ts` (failing first)
- [x] Write `src/analysis-workflow.ts`; finish `markRun`'s D1 summary write, until the workflow tests pass

### Phase 5: Check and hand off
- [x] `npm run typecheck` and `npm test` pass
- [x] Local smoke test from Verification passes
- [x] List the remote setup for you to run when you choose to deploy: `wrangler d1 create hobbes` (put its ID in `wrangler.jsonc`), `wrangler r2 bucket create hobbes-files`, `wrangler d1 migrations apply hobbes --remote`, set `APP_ORIGIN`, `wrangler deploy`
