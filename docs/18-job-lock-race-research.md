# Job lock race research

Why `test_resolve_replies_with_the_final_url_or_422` fails at random. Written 2026-12-10, at commit `c46bbd1`. No code was changed.

**Answer:** your diagnosis is right, and it's the only cause I found. `/resolve` and `/findings` send their whole reply before the server frees its job lock, so a caller that sends its next job at once can get `409`. Replying after the release fixes it. Production can't hit this.

"Confirmed" means I reproduced it with throwaway scripts, now deleted. "From reading" means I didn't run it.

## Deployed state

It plays no part. The test runs the server inside the test process, on `127.0.0.1`, with a fake job. I checked anyway: the remote D1 database has all 5 migrations in `migrations/`. (This project uses D1, so I ran a `SELECT` on `d1_migrations` with `wrangler` instead of `supabase migration list`.)

## How often it fails

| Run | Failures |
| --- | --- |
| The test alone, first batch | 13 of 100 |
| The test alone, second batch | 8 of 150 |
| All of `test_server.Http` | 4 of 40 |
| The whole Python suite, as the commit hook runs it | 0 of 25 |

All 13 failures in the first batch were the same error: the second request got the plain text `A job is already running`, which isn't JSON. No other test failed in any of these runs. 25 clean runs don't show that the hook is safe, because it runs the same test.

The refactor in `c46bbd1` didn't cause this. The server has replied before releasing since `/findings` was added in `b979221`. The test that exposes it came with `/resolve` in `fa09c7e`.

## Confirmed bugs

1. **The server replies to `/resolve` and `/findings` before it frees the job lock.** `measure/server.py:196`, `:201`, and `:207` send the reply. `:172` frees the lock.

    Sequence:
    1. The first job ends. `run_once` sends the reply with a `Content-Length`, so the caller has all of it without waiting for the connection to close.
    2. The caller sends its next job. The server handles it in a new thread.
    3. The first thread is still deleting the run's folder (`:171`). It frees the lock 0.4 to 1.0 ms after the reply.
    4. The second thread tries the lock (`:156`) 0.6 to 1.3 ms after the reply. The two ranges overlap. If the second thread gets there first, it answers `409` (`:157`).

    Where it can show up:
    - **This test**, `measure/tests/test_server.py:204` and `:206`: the only test that sends a second job right after a `/resolve` or `/findings` reply (confirmed).
    - **The test after any `/findings` or `/resolve` test.** All tests share one lock (`server.py:51`), and closing a test's server doesn't wait for its request threads. It takes a stall of about 0.45 s, because stopping the server usually takes about that long (confirmed by slowing the folder removal: nothing at 0.05 s, other tests fail at 0.45 s).
    - **The Docker smoke test**, `measure/tests/smoke.sh:86`, which sends `/resolve` and then `/lab`. `curl` stops reading at `Content-Length` too. It was refused 0 of 40 times at normal speed and 40 of 40 with the removal slowed by 0.05 s (confirmed against the fake job, not in Docker).

    `test_findings_that_run_too_long_get_422_and_free_the_lock` has the same race. It passes because it waits for the lock first (`test_server.py:255`), which hides the bug.

    Proposed fix, in `measure/server.py`:
    - `run_once` returns `(status, text)`, or `None` when the caller has gone, instead of replying.
    - `do_POST` sends that reply after its `finally` block, once the folder is deleted and the lock is free. The reply goes out about 0.5 ms later than today.

    Tried on a copy: 0 failures in 150 runs, alternating with the 8 in 150 above. Every `Http` test also passes with the folder removal slowed by 0.05, 0.6, and 2 s.

    - [x] Files: `measure/server.py`, `measure/tests/test_server.py`. Check: a new test that slows `server.shutil.rmtree` by 0.2 s and sends a second job right after a `/resolve` reply. It gets `409` every time today and `200` with the fix. Then remove the wait at `test_server.py:255`, so that test checks the lock too.

## Paths that can't cause it, or need no fix

- **Production** (from reading). Only `src/measurer.ts` reaches the container, and it sends one job to each container it starts. `inContainer` destroys the container when the job ends (`:154`). A retried step, or a second call while one runs, first goes through `stop()` (`:98`), which destroys the running container and waits for the old job. Cloudflare's docs say [`destroy()` resolves when the container is destroyed](https://developers.cloudflare.com/containers/api/durable-object-container/). `ready()` repeats only `/health`, which doesn't use the lock.
- **`/lab` and `/site`**. These streams have no `Content-Length`, so a caller that reads to the end sees it only after the lock is free: 0 of 100 refused (confirmed). A caller that sends its next job at the `done` line, before the stream ends, was refused 22 of 100 times (confirmed). Nothing does that: the Worker destroys the container at `done`, and the tests and `curl` read to the end.
- **Requests answered `400` or `404`**. They never take the lock.
- **The two tests that expect `409`**. They wait until the lock is taken, and the job then holds it for 2 s.

## Suspected, unconfirmed

1. **Unconfirmed: the hang-up test could get `409` on a stalled machine.** `measure/tests/test_server.py:246`. It waits up to 10 s for the lock, then sends the next job either way. `stop()` gives a job 10 s to exit before it kills it (`server.py:259`), so a job that ignores the first signal would still hold the lock. The fake job exits at once, and I never saw this fail. The fix above doesn't change it.

    - [ ] Files: `measure/tests/test_server.py`. Check: the hang-up test, with a fake job that ignores the first signal.
    - **Question:** should I fix this? I left it out, because `01-goal.md` says of the bug path: "Unconfirmed causes are left out of the fix." The fix would be a wait longer than the 10 s `stop()` can take.
2. **Unconfirmed: `watch_caller` can signal the wrong processes.** `measure/server.py:250`. This can't cause the `409`, but it's in the same flow. The caller closes its connection after a normal reply, the watcher takes that for a hang-up, and it calls `stop()` on a job that has already exited. That happened on 50 of 50 `/resolve` jobs (confirmed). It's harmless unless the system has already given the dead job's process group ID to something else, which I didn't see and is very unlikely within milliseconds. Possible fix: check `proc.poll()` again before calling `stop()`.

    - [ ] Files: `measure/server.py`, `measure/tests/test_server.py`. Check: a new test that `stop()` isn't called after a normal `/resolve` reply.
    - **Question:** should I fix this? I left it out for the same reason. The extra `stop()` call is confirmed, but harm from it isn't.
