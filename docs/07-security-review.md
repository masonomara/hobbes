# Security review

Security audit of the Worker on branch `phase-1-url-scan/site-foundation`, written 2026-12-04. Scope:
- `src/`, `migrations/`, `wrangler.jsonc`, `package.json` and its lockfile, and `.claude/hooks/`
- files tracked in git, checked for secrets

How I checked:
- I read the code and the installed `agents` 0.34.1 package.
- `npm audit` found 0 vulnerabilities, with and without dev dependencies.
- I probed a local `npm run dev` server with `curl`, using the seeded session.

No high-severity issues. The membership check is on every route, and no secrets are committed. Most findings matter more once later features add sign-out, member removal, and a real measurement step.

## Findings

1. [x] **Medium: no limit on how often a member can start analyses.** `src/index.ts:44-52`, `src/site-agent.ts:58-61`.
    - What: the only limit is one active run per site. A member can start a new run the moment the last one ends, without limit. `01-goal.md` (Business Rules) says every limit is enforced server-side. Each run fails instantly today. Once *First scan* fills in `measure`, every run starts a paid container and a crawl of the customer's site.
    - Fix: add a per-site limit in `startAnalysis`, next to the active-run check. For example, a minimum gap since the last run's `started_at` plus a daily cap, counted in `analysis_runs`, returning `429` with `Retry-After`. Do it in the agent so concurrent requests can't race past it.
    - Files: `src/site-agent.ts`, `src/index.ts`, `test/agent.test.ts`
    - Check: new test: with 20 runs started in the last 24 hours, `POST …/analyses` returns `429` with `Retry-After` and starts nothing (fails first)
    - Result: `startAnalysis` enforces a rolling cap of 20 runs per site per 24 hours, in the agent next to the active-run check, and the route returns `429` with `Retry-After` in seconds. I left out the minimum gap between runs: one active run at a time already spaces runs out, and a gap would block retrying straight after a failed run, which `05` requires.
    - Decision (2026-12-04): 20 runs per site per day stands for now. It's provisional and subject to change, and it will vary by plan once billing exists. The constant is marked that way in `src/site-agent.ts`.

2. [x] **Medium: unauthenticated requests cost a D1 query each, with no rate limit.** `src/auth.ts:21-30`, `src/index.ts:25,35,47`.
    - What: any request with a `__Host-session` cookie, valid or not, runs a D1 query. An attacker can send unlimited requests with random tokens and drive D1 reads and Worker CPU, which is billed per request.
    - Fix: add a Workers Rate Limiting binding, keyed on `CF-Connecting-IP`, in front of `requireMember`. Return `429` before the D1 query. As a cheap first filter, reject tokens that aren't the expected format, such as the wrong length or characters, before hashing.
    - Files: `wrangler.jsonc`, `worker-configuration.d.ts`, `src/index.ts`, `test/auth.test.ts`
    - Check: new test: one IP over the limit gets `429` on a request that would otherwise reach `requireMember` (fails first)
    - Result: a `RATE_LIMITER` binding (`wrangler.jsonc`, 300 requests per 60 seconds, `namespace_id` `1001`) is checked first in `fetch`, keyed on `CF-Connecting-IP`, and returns `429` with `Retry-After: 60`. I left out the token-format filter: there's no token format until *Sign up and add a site* creates sessions, so that feature should add it.

3. [x] **Low: an open WebSocket keeps receiving live state after its access ends.** `src/index.ts:12-17,25`, `src/site-agent.ts:50-52`.
    - What: membership and session expiry are checked once, when the socket connects. If the session then expires, or the user signs out or is removed from the site, the socket keeps receiving every `setState` broadcast until it disconnects. Today the state is only run status, and nothing can sign a user out or remove a member yet, hence low. It becomes medium when those features land.
    - Fix: in `onConnect`, store the user ID and session expiry on the connection, with `connection.setState`. Add an agent method the Worker calls on sign-out and member removal, which closes that user's connections. On each broadcast, or on a schedule, close connections whose session has expired.
    - Files: `src/auth.ts`, `src/index.ts`, `src/site-agent.ts`, `test/agent.test.ts`
    - Check: new test: a socket whose session has expired is closed at the next broadcast and never receives the new state (fails first)
    - Result: the Worker's guard stamps the session expiry on an `x-hobbes-session-expires` header it always overwrites, `SiteAgent.onConnect` keeps it on the connection, and `setState` closes expired connections (code `4001`) before broadcasting. I didn't add the method that closes one user's sockets on sign-out or member removal, because neither exists yet. *Sign up and add a site* and the team feature should add it with their callers, and they'll need the user ID on the connection too.

4. [x] **Low: raw internal error messages are shown to every member.** `src/site-agent.ts:71`, `src/analysis-workflow.ts:17-18`.
    - What: `startAnalysis` and the Workflow's `fail` step store `error.message` as the run's `error`. `setState` broadcasts it to every connected member, and `GET /api/sites/:id` returns it. Today the messages are harmless ("Measurement is not available yet"). Once `measure` calls a container, D1 or other services, their error text can include internal hostnames, binding names, URLs with tokens, or stack details.
    - Fix: store a short public message chosen by the code, such as "Measurement failed" or "Couldn't start the analysis". Keep only `NonRetryableError` messages the code writes on purpose. Log the raw error server-side with `console.error`, tagged with the run ID.
    - Files: `src/site-agent.ts`, `src/analysis-workflow.ts`, `test/agent.test.ts`, `test/workflow.test.ts`
    - Check: new test: `measure` throwing an internal error leaves a public message on the run (fails first)
    - Result: the run's `error` is now either the text of a `NonRetryableError` the code throws on purpose, or a fixed "The analysis failed" / "The analysis couldn't start". The raw error goes to `console.error` with the run ID. The existing start-failure test's expected text changed from the raw "Workflows unavailable" to "The analysis couldn't start", because the old expectation asserted the leak.

5. [x] **Low: the Origin check compares the `Upgrade` header case-sensitively, but the SDK doesn't.** `src/auth.ts:39` against `node_modules/agents/dist/agent-routing.js:135`.
    - What: `checkOrigin` treats a request as a read-only `GET` unless `Upgrade` is exactly `websocket`. The SDK upgrades any casing. A `GET` with `Upgrade: WebSocket` would skip the Origin check and still upgrade. It isn't exploitable today: browsers send lowercase `websocket`, and a page can't set the header. A local probe with `Upgrade: WebSocket` and a foreign Origin also got `403`, so the dev runtime appears to normalize the value. But the guard depends on behavior it doesn't control.
    - Fix: compare `request.headers.get("Upgrade")?.toLowerCase() === "websocket"`, and add a test that sends the capitalized header with a wrong Origin.
    - Files: `src/auth.ts`, `test/agent.test.ts`
    - Check: new test: `Upgrade: WebSocket` with a wrong Origin gets `403` (fails first)
    - Result: `checkOrigin` now lowercases the header before comparing. The new test passed even before the fix, so it couldn't fail first. The workerd runtime lowercases the `Upgrade` value before the Worker sees it: a request sent as `WebSocket` reached the old check as `websocket` and got `403`. So the old code wasn't exploitable here, and the fix is defense in depth that doesn't depend on that runtime detail. The test stays as a regression guard.

6. [x] **Low: session expiry relies on string comparison of an unconstrained text column.** `src/auth.ts:27`, `migrations/0001_init.sql:12`.
    - What: `s.expires_at > ?3` compares ISO strings. That is correct only if every writer stores the exact `toISOString()` format (UTC, milliseconds, `Z`). The column is `TEXT` with no check. If *Sign up and add a site* writes a different format, such as SQLite's `datetime('now', '+30 days')`, which has no `T` or `Z`, the comparison goes wrong. A space sorts before `T`, so those sessions would always look expired. Other formats could make sessions never expire.
    - Fix: store `expires_at` as an `INTEGER` of epoch milliseconds and compare against `Date.now()`, or add a `CHECK` that the text matches the ISO format. Do it before the sign-in feature writes the first real session.
    - Files: `migrations/0002_session_expiry_ms.sql`, `src/auth.ts`, `test/seed.ts`, `test/auth.test.ts`
    - Check: new test: D1 refuses a session whose expiry isn't epoch milliseconds (fails first); existing expiry tests still pass
    - Result: `migrations/0002_session_expiry_ms.sql` recreates `sessions` with `expires_at INTEGER` and `CHECK (typeof(expires_at) = 'integer')`, and `requireMember` compares it against `Date.now()`. It applied cleanly to the local dev database. Note for deploy: `wrangler d1 migrations apply hobbes --remote` drops and recreates `sessions`, deleting any session rows there. Decision (2026-12-04): there are no remote sessions, and any that turn up can be wiped, so applying it remotely is fine. The local smoke-test session was dropped too. It gets reseeded with an integer `expires_at` before the next smoke test.

7. [x] **Low: authenticated JSON responses have no cache or sniffing headers.** `src/index.ts:41,51`.
    - What: the site and run data in `GET /api/sites/:id` can be stored by shared caches or the browser's disk cache. There's no `X-Content-Type-Options` header either.
    - Fix: send `Cache-Control: no-store` and `X-Content-Type-Options: nosniff` on every response. One wrapper around the `fetch` handler's return value covers all routes.
    - Files: `src/index.ts`, `test/auth.test.ts`
    - Check: new test: success, `401`, `404` and `403` responses all carry `Cache-Control: no-store` and `X-Content-Type-Options: nosniff` (fails first)
    - Result: routing moved into `route()`, and `fetch` adds both headers to every response except an accepted WebSocket upgrade. That response can't be rebuilt, and it carries no cacheable data.

8. [x] **Low: `.DS_Store` is tracked in git.** Repo root, committed in `3054eae` (first commit, on `main`).
    - What: it lists the file and folder names of the directory it came from, which may include names that were never committed. `.gitignore:4` now ignores it, but the tracked copy stays.
    - Fix: `git rm --cached .DS_Store` and commit.
    - Files: `.DS_Store`
    - Check: `git ls-files .DS_Store` prints nothing
    - Result: untracked with `git rm --cached`. The file stays on disk and `.gitignore` covers it. Earlier commits still hold it, and only a history rewrite would remove it from them. Not worth it unless a folder name in it is sensitive.

9. [x] **Low: no automated dependency checks.** `package.json`, `package-lock.json`.
    - What: `npm audit` is clean today, and versions are pinned exactly with a committed lockfile, which is good. But exact pins never pick up a patch release on their own, and `agents` is 0.x and moves fast. Nothing tells you when a pinned version gets an advisory.
    - Fix: turn on Dependabot (or Renovate) security updates for npm. Run `npm audit --omit=dev` in CI once CI exists.
    - Files: `.github/dependabot.yml`
    - Check: the file parses as YAML; GitHub validates it on push (no local runner)
    - Result: `.github/dependabot.yml` asks for weekly npm version updates from the repo root, and it parses as YAML. Dependabot alerts and security updates are turned on in the repo settings (done, 2026-12-04). GitHub validates the file once it reaches the default branch. Add `npm audit --omit=dev` when CI exists.

## Checked, no finding

- **Auth on writes.** The only write route, `POST /api/sites/:id/analyses`, runs `checkOrigin` and then `requireMember` before it touches the agent (`src/index.ts:29-30,47-48`). The agent is never woken, or created, for a non-member, because `getAgentByName` runs only after the membership check (`src/index.ts:40,49`).
- **Browser access to agent methods.** Every connection is readonly (`src/site-agent.ts:50-52`). The SDK answers a client's state frame with `cf_agent_state_error` (`node_modules/agents/dist/websockets-W4uhRg4-.js:843-850`). It refuses RPC to any method not marked `@callable` (`node_modules/agents/dist/src-BO1FdLK1.js:2099`), and none are marked, so `startAnalysis` and `markRun` aren't reachable from a socket. The Cap'n Web transport (`?__agents_transport=capnweb`) carries the same frames through one method, `__cf_agent_send`, so the same checks apply.
- **Other agent paths.** Only `/agents/site-agent/:siteId` reaches `routeAgentRequest`. Sub-paths and other agent names get a 404 from the Worker (`src/index.ts:9,21-27`). A member's plain HTTP `GET` there returns `404 Not implemented`, with no CORS headers.
- **Cross-site requests.** No route sends CORS headers. A cross-site preflight to the write route gets `403`. Cross-site `POST`s and WebSocket upgrades with a foreign or missing `Origin` get `403` (tests in `test/auth.test.ts` and `test/agent.test.ts`).
- **Data across roles.** All three roles see the same site data (URL, latest run time, their own role, the current run). `01-goal.md` gives Members and Hobbes operators the right to see results, so that's by design. A signed-in non-member gets `404`, not `403`, so site existence doesn't leak.
- **SQL injection.** Every D1 and agent SQL statement binds its values (`?` placeholders, or the SDK's `sql` tagged template). No string-built SQL takes input.
- **Path input.** `siteId` from the URL is used only as a bound SQL value and, after the membership check, as the agent name and in the R2 prefix. Because membership must match an existing, server-generated site ID, crafted IDs (encoded slashes, `..`, very long strings) fail closed.
- **Secrets.** No keys or tokens in tracked files. `wrangler.jsonc` holds only the D1 database ID and the public origin, and neither is secret. `.dev.vars` is ignored. `reference-projects/ux-swarm-private/worker/.env.example` has only placeholders (`sb_secret_your-secret-key-here`). A pattern scan for Anthropic, AWS, GitHub and Supabase keys found nothing real. Session tokens are stored only as SHA-256 hashes, and nothing logs the cookie or token.
- **Dependencies.** `npm audit`: 0 vulnerabilities in production and dev dependencies.

## My review
