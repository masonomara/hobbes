# Site foundation review

Diff review of branch `phase-1-url-scan/site-foundation` against `main`, checked against `05-site-foundation-plan.md`. Written 2026-12-04.

At review time, `npm run typecheck` passes and `npm test` passes (3 files, 18 tests).

## Findings

### Bugs

1. [x] **A failed Workflow start blocks the site's analyses for good.** `src/site-agent.ts:64-67` inserts the run as `queued` and sets state, then awaits `runWorkflow`. If `runWorkflow` throws (Workflows outage, binding error, instance-ID clash), the request returns 500, but the row stays `queued`. No Workflow exists to move it on, so every later `POST …/analyses` gets `409` with that dead run ID (`src/site-agent.ts:60-61`). The plan's stale-run risk (`05` line 342) covers a Workflow that dies mid-run, not one that never starts. The plan snippet has the same gap (`05` lines 260-263).
    - Files: `src/site-agent.ts`, `test/agent.test.ts`
    - Check: new test: `runWorkflow` throws → request fails, run ends `failed`, next start succeeds (fails first)

2. [x] **A retried step for an old run overwrites the live state of a newer run.** `src/site-agent.ts:76-96`: when the status hasn't changed, `markRun` skips the update but still calls `setState` with that run and rewrites `sites.latest_run_at`. How it happens: run A's `fail` step updates SQL, then its D1 write throws. The step backs off. A is now `failed` in SQL, so the member starts run B. A's retry then broadcasts `{ run: A, failed }` over B's `queued`/`running` state, and `GET /api/sites/:id` returns A until B's next `markRun`. If B has already finished, the retry also moves `latest_run_at` back to A's older `finished_at`. The repeat path should touch state and D1 only when `runId` is still the agent's latest run.
    - Files: `src/site-agent.ts`, `test/agent.test.ts`
    - Check: new test: repeat `markRun` for an old run leaves a newer run's state and `latest_run_at` alone (fails first)

3. [x] **When the `finish` D1 write runs out of retries, the run says `complete` but the Workflow says errored.** `src/site-agent.ts:78` makes `markRun(failed)` a no-op once the row is `complete`. So if the `finish` step's D1 write keeps failing until the step's retry limit, the `fail` step (`src/analysis-workflow.ts:18`) does nothing. The instance ends errored, the agent shows `complete`, and `sites.latest_run_at` is never written. The plan's mitigation, "the `finish` step retries the D1 write" (`05` line 344), holds only until the default step retry limit, and `step.do` at `src/analysis-workflow.ts:14` doesn't set one.
    - Files: `src/site-agent.ts`, `test/agent.test.ts`
    - Check: new test: D1 write failing on `complete` leaves the run `running`, so `fail` can still mark it `failed` (fails first)

4. [x] **The Origin check also runs on plain HTTP agent requests, and same-origin GETs don't send Origin.** `src/index.ts:12-14` runs `checkOrigin` from both `onBeforeConnect` and `onBeforeRequest`. Browsers send `Origin` on WebSocket upgrades and cross-origin requests, but not on same-origin `GET`s. So any later HTTP `GET` from the app to `/agents/site-agent/:id` gets `403`. Nothing calls that path today. This is as planned (`05` lines 205-209), so it's a plan-level nit.
    - Files: `src/auth.ts`, `src/index.ts`, `test/agent.test.ts`
    - Check: new test: plain `GET` to the agent route with no `Origin` is not `403`; existing 403 tests still pass (fails first)

### Tests that are weaker than the plan's line

5. [x] **The readonly test can pass without proving anything.** `test/agent.test.ts:80-84` sends a forged state, sleeps 200 ms, and then checks that the state is still `null`. If the agent hasn't handled the message yet, the test passes anyway. Nothing checks that the client was refused (the plan says "is rejected", `05` line 321). Waiting for the SDK's error reply to the readonly connection would make the test deterministic.
    - Files: `test/agent.test.ts`
    - Check: the test itself: waits for the readonly error reply, no sleep

6. [x] **"Sends the current state first" isn't checked.** The test name at `test/agent.test.ts:59` and the plan (`05` line 320, "after the identity message") both make a claim about message order. The test resolves on the first `cf_agent_state` message from any point in the stream and never looks at what came before it.
    - Files: `test/agent.test.ts`
    - Check: the test itself: asserts message order

7. [x] **The migration test hardcodes the version.** `test/agent.test.ts:127` expects `1`, but the plan says it should equal `MIGRATIONS.length` (`05` line 323). When a second migration is added, the test will fail even though the code is right. Also, the `agent` parameter at `test/agent.test.ts:116` is unused.
    - Files: `src/site-agent.ts`, `test/agent.test.ts`
    - Check: the test itself: compares against `MIGRATIONS.length`

8. [x] **A passing test run prints six "uncaught exception" stacks.** They come from `NonRetryableError: Measurement is not available yet`, rethrown at `src/analysis-workflow.ts:19` and re-reported by the SDK's `_runWithErrorReporting`. The runs that trigger them are `test/agent.test.ts:90` and `test/workflow.test.ts:43`. The errors are expected, but the noise will hide a real uncaught error later.
    - Files: `vitest.config.ts` or tests
    - Check: `npm test` output has no uncaught-exception stacks, all tests still pass
    - Result: partly fixed. The tests that don't check failure now mock `measure`, which cut the output from 9 `uncaught exception` lines to 3. The 3 left come from the one test that checks the failure path on purpose (`test/workflow.test.ts`). `@cloudflare/vitest-plugin` has no option to filter the runtime's stderr, so they can't be removed without dropping that test.

### Missed tasks

9. [x] **The Success State check is still unticked, and nothing tests its "watch live" part.** `docs/05-site-foundation-plan.md:306` says this feature proves that a member can "watch its status change live over the agent's WebSocket, and the run's result lands in the site's own storage." No test keeps a socket open while a run goes `queued → running → failed/complete`. The only socket test (`test/agent.test.ts:59`) sees the initial `{ run: null }`. Nothing writes to R2 (`FILES`), because `measure` always throws. The item should either get a broadcast test, or its note should say which part is deferred.
    - Files: `test/workflow.test.ts`, `docs/05-site-foundation-plan.md`
    - Check: new test: a socket sees `queued → running → failed`, and the run row is in the site's agent storage

### Changes outside the plan

10. [ ] **Remote config is committed, though the plan kept everything local.** Commits `409aee5` and `861b124` set the real D1 ID (`wrangler.jsonc:15`) and the production origin `APP_ORIGIN = https://hobbes.mason-omara.workers.dev` (`wrangler.jsonc:9`). The plan left both for you to do at deploy time (`05` lines 71, 104, 113, 371). Side effects:
    - Local dev now depends on `--var APP_ORIGIN:http://localhost:8787` in `package.json:6`. Wrangler splits on the first `:` and rejoins the rest, so the value parses correctly. But the Phase 5 smoke test ran before this change and used only `GET`s, so no one has checked a local `POST` under the new script.
    - Tests now run with the production origin (`test/agent.test.ts:19` reads `env.APP_ORIGIN`). They pass, but they no longer match local dev.
    - `worker-configuration.d.ts:7` types `APP_ORIGIN` as the literal production URL.
    - The plan's mitigation was "one `vars` value per wrangler environment" (`05` line 345). What shipped is a CLI override instead of an `env` block.
    - Files: `wrangler.jsonc`, `package.json`
    - Check: local smoke test: `npm run dev`, then `POST …/analyses` with `Origin: http://localhost:8787` returns 202
    - Result: the smoke test passes through the same `--var APP_ORIGIN:…` mechanism, with the dev server on port 8788 because something else (`caveman-p`, PID 1406) holds port 8787 on this machine. `GET /api/sites/s1` → 200, an unknown site → 404, `POST …/analyses` with the matching Origin → 202 and the run ends `failed` ("Measurement is not available yet"), `POST` with the production Origin → 403, and the following `GET` shows `latestRunAt` set. I didn't run `npm run dev` itself, so the 8787 default is still untried.
    - Question: the config points at production and tests run with the production origin. Do you want that left as is, or moved into a wrangler `env` block (which means redeclaring every binding there and deploying with `--env`)? I changed nothing.

11. [ ] **A Stop hook was added in the same branch.** `.claude/hooks/stop-checks.sh` and `.claude/settings.json` (commit `fb11f9f`) are repo tooling, not part of the feature. Two consequences: the hook runs `wrangler types` on every stop, which rewrites `worker-configuration.d.ts` (`stop-checks.sh:15-16` through the `typecheck` script), and it runs a `lint` script that doesn't exist. `--if-present` silently skips the missing script.
    - Files: `.claude/hooks/stop-checks.sh`
    - Check: no check; a decision for you
    - Question: the hook is repo tooling you added on purpose, and nothing in it is broken. `--if-present` skips the missing `lint` script, and `wrangler types` leaves `worker-configuration.d.ts` unchanged when `wrangler.jsonc` hasn't changed. Keep it as is, or drop the `lint` call until a `lint` script exists? I changed nothing.

12. [x] **`tsconfig.json` has settings the plan didn't list.** `tsconfig.json:11` sets `experimentalDecorators: true`, but `src/` has no decorators, and the plan says no method is `@callable` (`05` line 43). `tsconfig.json:13` adds `vitest.config.ts` to `include`, beyond the plan's list (`05` line 81).
    - Files: `tsconfig.json`
    - Check: `npm run typecheck` and `npm test` pass without `experimentalDecorators`
    - Result: removed `experimentalDecorators`; typecheck and tests pass. Kept `vitest.config.ts` in `include` so the config is type-checked, and recorded it in the plan (item 13).

13. [x] **Code that departs from the plan's snippets, with the plan doc not updated.** Each looks right, but the plan doc no longer matches the code:
    - `src/index.ts:21-29` calls `routeAgentRequest` only for `/agents/site-agent/:siteId` and reads `siteId` once, outside the hooks. The plan called it for every request (`05` lines 192-195).
    - `src/index.ts:31-34` checks Origin on every non-`GET`/`HEAD` request before routing. The plan checked it only on `POST …/analyses`.
    - `src/index.ts:45` and `src/site-agent.ts:54-56` add a `currentRun()` RPC method in place of the plan's `agent.state.run`.
    - `src/site-agent.ts:29-33` adds an `ALLOWED_FROM` transition table, and `markRun` throws on illegal moves.
    - `src/analysis-workflow.ts:16-17` strips a leading `XxxError: ` from step errors before storing them.
    - `.gitignore:4` adds `.DS_Store`.
    - Files: `docs/05-site-foundation-plan.md`
    - Check: read-through; no code

## My review
