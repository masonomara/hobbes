# Sign up and add a site review

Diff review of branch `phase-1-url-scan/sign-up-and-add-site` against `main`, checked against `14-sign-up-and-add-site-plan.md`. Written 2026-12-09, at commit `016d36c`. Fixed the same day, except items 8 and 12, which each need an answer from you.

**Checks at review time**

- `npm run typecheck` passes. `npm test` passes (138 tests), but its output is full of uncaught errors (item 3).
- A script compared the plan's code blocks with the branch. `src/html.ts`, `src/email.ts`, `src/sign-in.ts`, `src/github.ts`, `src/landing.ts`, `src/sites.ts`, `public/style.css`, and both migrations match exactly. I compared `src/auth.ts`, `src/index.ts`, and `src/site-agent.ts` by reading; the only extra is item 10. So the bugs below in those files are in the plan's code too.
- "Confirmed" means I reproduced it in a throwaway test, now deleted. "From reading" means I didn't run it.
- Not checked: the screens in a browser, real GitHub sign-in, and real email delivery.

## Findings

### Bugs

1. **If the site agent fails during a removal, the removal can't be finished.** `src/sites.ts:117-126`. The memberships are deleted in D1 first, and then the agent is called. If that call fails, the Owner gets an error page. Trying again does nothing, because they no longer have an Owner membership. The agent keeps its runs and findings, and open sockets stay open (confirmed: after a failed call and a retry, the agent still had its run). The plan says sockets close and the agent deletes its data.
    - [x] Files: `src/sites.ts`, `test/sites.test.ts`. Check: new test: the agent call fails once, the Owner can retry or the cleanup still happens, and the agent ends up with no runs.
    - *Fixed: marking the site removed ends access, the agent is cleared next, and the memberships go last, so the Owner still sees the site and can remove it again.*

2. **The URL check accepts private names that end in two dots.** `src/sites.ts:30-35`. Only one trailing dot is removed, so the suffix check misses the rest. `localhost..` is saved as `https://localhost.`, and `a.local..` and `metadata.google.internal..` pass too (confirmed). The plan says this check rejects single-word hosts and private suffixes. Nothing fetches these URLs yet, and the plan's two later checks in *First scan* should also catch them. `foo.localdomain` and `x.private` pass as well, because those suffixes aren't on the list.
    - [x] Files: `src/sites.ts`, `test/sites.test.ts`. Check: unit tests: `localhost..`, `a.local..`, and `metadata.google.internal..` are rejected, and `shop.com.` is still accepted.
    - *Fixed: every trailing dot is removed before the check. .localdomain and .private are on the list now too.*

3. **Removing a site while its scan is running makes the scan call a deleted agent.** `src/site-agent.ts:97-100`, `src/site-agent.ts:134`. `remove()` deletes the agent's tables, but the Workflow keeps going and calls `markRun`, which throws "no such table: analysis_runs". One run of `test/sites.test.ts` printed this 40 times, and the tests still pass. From reading, a later Workflow call can also wake the agent again and recreate its empty tables, which nothing then deletes. `docs/04-scope.md` already gives "stop a running scan" to *First scan*, so you may choose to leave this until then. The window is tiny today because every scan fails at once, but it grows to the length of a real scan.
    - [x] Files: `src/site-agent.ts`, `test/sites.test.ts`. Check: removing a site mid-scan logs no uncaught errors and leaves no tables behind.
    - *Fixed: removing a site stops its Workflow before deleting the tables. This does the 'stop a running scan' part of *First scan* in `04-scope.md`; deleting R2 files is still left for it. Checked in the local Workflows runtime, not on Cloudflare.*

4. **Signing out can show an error page.** `src/auth.ts:69-73`. If any one of the user's site agents fails, `signOut` throws before it clears the cookie. The session is already deleted, so the user is signed out (confirmed), but that agent's sockets may stay open until the next broadcast after the session's original expiry, up to 30 days.
    - [x] Files: `src/auth.ts`, `test/auth.test.ts`. Check: new test: with one failing agent, sign-out still redirects and clears the cookie, and the other sites' sockets close.
    - *Fixed: a failing site agent is logged, and sign-out carries on. That agent's sockets can still stay open until its next broadcast after the session's expiry.*

5. **A site can show "Scanning" forever (from reading).** `src/sites.ts:98-103`. The comment says `startAnalysis` has already marked the run failed. That's only true if the call reached the agent. If the agent can't be reached, no run exists, `latest_run_at` stays empty, and the row says "Scanning" until the user removes the site.
    - [x] Files: `src/sites.ts`, `test/sites.test.ts`. Check: new test: the agent call fails, and the row shows "Scan failed".
    - *Fixed.*

6. **A form post with the wrong content type crashes the request (minor).** `src/sign-in.ts:43`, `src/sign-in.ts:89`, `src/sites.ts:73`, `src/sites.ts:115`. `request.formData()` throws on anything that isn't a form, so a JSON `POST /sign-in` gives a server error instead of a `400` (confirmed). Browsers never send this from these forms, but scripts and bots will.
    - [x] Files: the two source files above, or `src/index.ts`, and `test/routes.test.ts`. Check: new test: a JSON `POST /sign-in` gets a `400`.
    - *Fixed in `src/index.ts`: a POST outside `/api/` that isn't a URL-encoded form gets a `400` before any handler runs.*

7. **`HEAD /` returns `404` (minor).** `src/index.ts:46-52`. The routes match `GET` only, so uptime monitors and link checkers that send `HEAD` will report the landing page as missing (confirmed).
    - [x] Files: `src/index.ts`, `test/routes.test.ts`. Check: new test: `HEAD /` and `HEAD /sign-in` return `200`.
    - *Fixed for `/` and `/sign-in`.*

### Missed tasks and gaps

Every task in the plan's checklist is ticked, and the code for each one is there.

8. **Eight boxes under Verification are still unticked.** `docs/14-sign-up-and-add-site-plan.md:864-869` (HTML, Sessions, Email, Codes, GitHub, Landing) and `:887-888` (the two commands). The tests for the first six exist and pass, and so does `npm run typecheck && npm test`. The browser check is ticked at `:986` but not at `:888`. The Success State box at `:858` is right to stay open, because it needs the next two features.
    - [ ] Files: `docs/14-sign-up-and-add-site-plan.md`. Check: each box that's done is ticked. Tick `:888` only if the browser check, including GitHub, was done.
    - *Ticked: the six tests and `npm run typecheck && npm test`. **Question:** did your browser check include signing in with GitHub? The Phase 5 box says the check was done, but nothing records the GitHub part. If it did, tick `:888` and this item.*

9. **The Scans test doesn't check what the plan asks for, and it depends on timing.** `test/sites.test.ts:106-121`. The plan says adding a site "starts one `signup` run". The test only checks that some run exists, not its trigger or that there's just one. It also expects "Scanning" at line 113 while the mocked scan is running. If that scan finishes first, the row says "Scan failed" and the test fails. It passed 6 times out of 6 here, so this is a risk, not a failure I saw.
    - [x] Files: `test/sites.test.ts`. Check: the test reads `analysis_runs` and finds one row with the trigger `signup`, and the "Scanning" check can't race the scan.
    - *Fixed. Passed 6 times out of 6, and the mocked scan has finished before any check of the row.*

### Changes outside the plan

10. **`onWorkflowError` was added to the site agent.** `src/site-agent.ts:71-75`, commit `016d36c`. The plan doesn't mention it, and it has no test. It also logs too quietly in one case (from reading): if the Workflow's last step, which marks the run failed, throws, nothing else logs that error. It now shows only as `console.info`, where the SDK used to call `console.error`. The comment's claim that the run is already marked failed is wrong in that case.
    - [x] Files: `src/site-agent.ts`, `test/workflow.test.ts`. Check: an error from the `fail` step reaches `console.error`, and "Measurement is not available yet" doesn't.
    - *Fixed in `src/analysis-workflow.ts`, where the error happens: a failing `fail` step is logged with `console.error`. The comment on `onWorkflowError` now says what's true.*

11. **A commit cites a doc that doesn't exist.** The message of `016d36c` names `docs/15-workflow-hung-research.md`. It isn't in `docs/` or on any branch, so the reason for item 10 is lost. This review takes number 15, the next unused one.
    - [x] Files: none, or a new research doc with the next number. Check: the reason for `onWorkflowError` is written down somewhere, or you decide it isn't needed.
    - *The reason is in the comment above `onWorkflowError` in `src/site-agent.ts`: the SDK's default logs failures we threw on purpose as errors. I didn't recreate the missing research doc, because its contents aren't recorded anywhere.*

12. **The branch also contains the whole *Banned-word check* feature.** `src/banned-words.ts`, most of `test/banned-words.test.ts`, `docs/12-banned-word-check-plan.md`, `docs/13-banned-word-check-review.md`, and its notes and two ticks in `docs/04-scope.md:16-25`. `main` doesn't have it yet, and this feature depends on it. It was reviewed in `13`, so I didn't review it again. A pull request from this branch to `main` would include both features unless that one merges first.
    - [ ] Files: none. Check: you decide whether to merge the banned-word branch first.
    - ***Question:** merge the banned-word branch to `main` first, or let this branch's pull request carry both features?*

## My review
