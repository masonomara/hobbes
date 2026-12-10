# First scan with live progress review

Diff review of branch `phase-1-url-scan/first-scan-with-live-progress` against `main`, checked against `16-first-scan-with-live-progress-plan.md`. Written 2026-12-10, at commit `0397e55`.

**What was compared:** the diff from `731ac27` to `0397e55`. GitHub's `main` already contains `731ac27` (pull request 7), so this is what a pull request would show. The local `main` is out of date and would also show the two earlier features.

**Checks at review time**

- `npm run typecheck` passes. `npm test` passes (177 tests), and so do the 74 Python tests.
- `bash measure/tests/smoke.sh` passes, with Docker.
- I applied the plan's code blocks to a copy of `731ac27` and compared the result with the branch. The code is the same except for items 9 and 10, plus comments. So the bugs below are in the plan's code too.
- "Confirmed" means I reproduced it in a throwaway test, now deleted. "From reading" means I didn't run it.
- Not checked: the screens in a browser, a scan through `npm run dev`, and anything on Cloudflare.

## Findings

### Bugs

1. **The Sites screen says "Scan failed" while a new scan is running.** `src/sites.ts:61`. If a site's first scan failed and you click **Scan again**, its own screen says "Scanning", but its row on the Sites screen says "Scan failed" until the new scan ends (confirmed). The row only looks at `latest_run_at`, which the failed scan set. This couldn't happen before, because there was no way to scan again from a screen.
    - [x] Files: `src/sites.ts`, possibly `src/site-agent.ts`, and `test/sites.test.ts`. Check: new test: a site with a failed scan and a running one shows "Scanning" on the Sites screen.

2. **Removing a site can miss a job that is just starting or just ending.** `src/measurer.ts:89` (`stop`), called from `src/site-agent.ts:116`. The plan says removal waits until no job can write files. `stop()` only knows about a job while it's inside `inContainer`, which leaves two gaps:
    - **Before:** `findings` first reads its files from R2 (`:73`), and `lab` first looks up the agent (`:54`). If `stop()` runs then, it returns at once, and the container starts afterwards (confirmed for `findings` and `lab`). A `lab` job would then measure for minutes and write files for a removed site, which nothing deletes.
    - **After:** `findings` calls `recordFindings` (`:84`) and `site` calls `landed` (`:67`) once the container is gone, so `stop()` doesn't wait for them. `recordFindings` writes two files to R2, and either call can wake the deleted agent, which creates its tables again (from reading).

    Each gap is short, about a second at most, so this is rare.
    - [x] Files: `src/measurer.ts`, `test/measurer.test.ts`. Check: new tests: `stop()` called right after `findings()` or `lab()` means no container ever starts, and `stop()` doesn't return before `recordFindings` has.

3. **A page that has lost access reconnects every 3 seconds forever.** `public/live.js:41`. The script leaves the page only on close codes 4001 and 4004, which the agent sends on an open socket. If the connection was already down, the server refuses the new one with 401 (signed out) or 404 (removed), and the browser reports that as an ordinary dropped connection. The script never stops trying (confirmed), and the page keeps showing its old state.
    - It happens when a laptop wakes after its session expired, and on the Sites screen for a site whose removal failed partway, because the Owner still sees that row (confirmed: listed, and its socket gets 404).
    - Each try counts toward the limit of 300 requests a minute per IP address (`src/index.ts`). Ten sites use 200 of them.
    - [x] Files: `public/live.js`. Check: in a browser, delete the session from the local database, restart the dev server, and see the page go to `/`. There's no test setup for this file.

4. **One failed refresh reloads the whole page, and can leave the user on an error page.** `public/live.js:16`. Any answer that isn't a success, such as a 500 during a deploy or a 429 from the rate limit, makes the script open the page again (confirmed). If the error is still there, the user gets a bare "Too many requests" or a server error, with no script left to recover. A reload also clears a half-typed address on the Sites screen.
    - [x] Files: `public/live.js`. Check: in a browser, make one refresh answer 500. The page should stay as it is and catch up on the next change.

5. **The crawl job follows a redirect to a private address (minor).** `measure/hobbes/tools/seo.py:77`. The plan says one gap is left, a blind request whose reply is never seen. But `seo.py` fetches the page with Python, not Chrome, and follows redirects with no address check. A site can answer `/resolve` normally, then redirect this later request to a private address. The reply is saved to R2 as the page's HTML and goes into the findings (confirmed with two local servers). Cloudflare's block covers only port 80. There's little to reach from the container today, and the screens show only counts, but *Scorecard and Findings screens* will show more.
    - [x] Files: `measure/hobbes/tools/seo.py`, `measure/tests/test_address.py` or `test_psi.py`. Check: new test: a fetch that redirects to a private address is refused. `address.PublicOnly` already does this for `/resolve`.

6. **A site with 201 pages gets 101 crawled (minor).** `measure/hobbes/tools/crawl.py:88`. Over 200 pages, the crawl takes every 2nd, 3rd, or Nth page, so just past the limit the count drops by half. The plan says the crawl covers up to 200 pages, which is still true, but adding one page to a site can halve its crawl and make its findings look fixed. From reading.
    - [x] Files: `measure/hobbes/tools/crawl.py`, `measure/tests/test_crawl.py`. Check: 201 pages become 200, and the same ones each time.

### Missed tasks and gaps

Every task in the plan's checklist is ticked, and the code for each one is there. The Success State box is right to stay open, because it needs the next feature.

7. **The Measurer tests cover less than the ticked box says.** `docs/16-first-scan-with-live-progress-plan.md:1426`, `test/measurer.test.ts:81-99`.
    - The box says the container is destroyed after a lost stream. That test checks only the error. The code does destroy it.
    - `resolve`, `site`, and `findings` are never run against the fake container. So nothing tests which files `findings` sends to the catalog (`src/measurer.ts:73-79`).
    - The "stopped first" test waits until the job is registered before it calls `stop()`, so it can't see item 2.
    - [x] Files: `test/measurer.test.ts`. Check: the lost-stream test expects `destroy` last, and a new test checks the file names `findings` sends.

8. **Your usual local database doesn't have migration `0005` yet.** `docs/16-first-scan-with-live-progress-plan.md:1441` says so in a note, and `wrangler d1 migrations list hobbes --local` confirms it. Until it's applied, `npm run dev` can't start a scan or open a site's screen, because both use `scan_queued_at`.
    - [x] Files: none. Check: run `npm run db:migrate:local`.

### Changes outside the plan

None of these look wrong. Each needs only a yes or no from you.

9. **A `timeout` failure was added.** `src/measurer.ts:11`, `src/analysis-workflow.ts:13`. The container already answers `timeout` when `/resolve` or `/findings` takes over 60 seconds, and the plan's code had no message for it. Members see "This site couldn't be scanned." It has no test.
    - [ ] Files: none, or `test/workflow.test.ts`. Check: you keep it, with or without a test.
    - Question: keep it? It stays until you say no.

10. **The site screen says "Scan failed" when a site has no run and no score.** `src/sites.ts:162-167`. The plan's code said "Scanning" there, forever, when the first scan never reached the agent. It has a test.
    - [ ] Files: none. Check: you keep it.
    - Question: keep it? It stays until you say no.

11. **Comments and one generated file changed too.** The header comments of `measure/server.py`, `measure/hobbes/tools/job.py`, and `measure/hobbes/tools/crawl.py` now describe the new behavior, and `worker-configuration.d.ts` was regenerated for the new binding. The plan lists neither change. One line in `job.py:16` runs well past the others.
    - [ ] Files: none, or `measure/hobbes/tools/job.py`. Check: you keep them.
    - The long line in `job.py` is wrapped. Question: keep the rest? They stay until you say no.

## My review

12. https://hobbes.app/sites/remove leads to this error screen: 

```
Error 1101 Ray ID: a679ed07b903c9ad • 2026-12-10 05:42:23 UTC
Worker threw exception
What happened?
You've requested a page on a website (hobbes.app) that is on the Cloudflare network. An unknown error occurred while rendering the page.

What can I do?
If you are the owner of this website:
refer to Workers - Errors and Exceptions and check Workers Logs for hobbes.app.

Cloudflare Ray ID: a679ed07b903c9ad • Your IP: Click to reveal • Performance & security by Cloudflare
```
    - Cause: the agent's removal ends with the SDK's `destroy()`, which aborts the agent. The abort can reach the Worker before the reply does, as an error named `destroyed` ([cloudflare/agents #2700](https://github.com/cloudflare/agents/issues/2700)). `removeSite` throws it, so the memberships are never deleted and the site stays listed. The live database fits: both sites removed since the last deploy still have their membership.
    - [x] Files: `src/sites.ts`, `test/sites.test.ts`. Check: new test: an agent that aborts as it's destroyed still leaves the site gone from the Owner's list.

13. The remove site button jsut isnt working, once I press continue on the modal nothing happens
    - Cause: removal closes the page's own socket with 4004, and `public/live.js` answers by opening `/`, which cancels the form that is still being sent (confirmed in Chrome with a 2-second answer: `POST /sites/remove` ends in `net::ERR_ABORTED`). A canceled request can stop the removal partway, and the page comes back with the site still listed. Item 12 also leaves it listed.
    - [x] Files: `public/live.js`. Check: in Chrome with a slow answer, the form isn't canceled and the site is gone from the list.

14. im relaly unclear what everythign deos one ach screen, keep it simple but add a little bit of information, no lonely numebrs they shoudl always be associated with something, more descriptive please, i have no way on the browser to actually tell whats happening/if it worked
    - [x] Files: `src/sites.ts`, `public/style.css`, `test/sites.test.ts`. Check: the Sites screen and the site screen in a browser, while scanning, done, failed, and partly removed: every number says what it counts, and the text says what is happening or how it ended.
    - Done without helper text: scores say "out of 100", counts say "issues", progress says "2 of 5 done", sections have names, the status says when a scan finished or why it failed, a partly removed site says "Removal didn’t finish", and a button says "Removing", "Adding", or "Starting" after you press it.
    - Question: do you also want sentences that explain things, such as what the score covers or what a mobile test is? `01-goal.md` says "no taglines, helper text, or secondary labels" (decided 2026-12-09), so I added none. If yes, that line needs to change.
