# Banned-word check review

Diff review of branch `phase-1-url-scan/banned-word-list` against `main`, checked against `12-banned-word-check-plan.md`. Written 2026-12-09. The diff is one commit, `f9aa9c6`.

**Checks at review time**

- `npx tsc --noEmit` passes. `npx vitest run` passes (63 tests). `python3 -m unittest discover -s measure/tests` passes (59 tests).
- The plan's last check (put "compliant" in a `why` string and see test 4 fail) was repeated on an in-memory copy of `evaluation.py`, not by editing the file. `bannedWords()` returns `["compliant"]` for it.

## Findings

### Bugs

1. **"WCAG 2.2 Level AA certified" passes the check.** `src/banned-words.ts:9`. Between "wcag" and "certif", the pattern allows only non-letters and the letter "a", so the word "Level" breaks the match. "WCAG 2.2 level AA certification" passes too (both checked). "Level AA" is WCAG's own wording, so this is a likely way to write the banned claim. The plan says a false alarm is better than a miss. The reverse order, "certified to WCAG 2.2 AA", also passes; the plan doesn't list that form.
    - [x] Files: `src/banned-words.ts`, `test/banned-words.test.ts`. Check: unit tests: "WCAG 2.2 Level AA certified", "WCAG 2.2 level AA certification", and the reverse, "certified to WCAG 2.2 AA", are hits.

2. **An invisible character inside a word hides it (minor).** `src/banned-words.ts:6-7`. "compliant" with a soft hyphen or a zero-width space in it returns `[]` (checked), though a reader sees the banned word. The plan has callers scan text "as the reader sees it", and nothing strips these characters. It is most likely in text copied from a customer's page.
    - [x] Files: `src/banned-words.ts`, `test/banned-words.test.ts`. Check: unit tests: "compliant" with a soft hyphen or a zero-width space in it is a hit.

### Missed tasks and gaps

Every task in the plan's checklist is done, and `src/banned-words.ts` matches the plan's code. These are gaps in what the plan covers.

3. **The scope note leaves out two features that open PRs.** `docs/04-scope.md:22`. It names Fix pipeline, Before/after review, and Regression guard. One-click revert (`docs/04-scope.md:147`) opens a revert PR, and the `<Hobbes />` script (`docs/04-scope.md:155`) opens an install PR and depends on Fix sandbox, not Fix pipeline. Neither is told to call `bannedWords()`, but the rule covers all PR titles and bodies (`docs/01-goal.md:347`).
    - [x] Files: `docs/04-scope.md`. Check: read every feature in the scope that opens a PR; each is named or goes through Fix pipeline. That read also added *Preview environments*, whose before/after goes on the PR (Phase 8, Delivers).

4. **The test of today's text leaves out `src/auth.ts`.** `test/banned-words.test.ts:54`. Its "Unauthorized", "Not found", and "Forbidden" replies are Worker messages (`src/auth.ts:22-41`), which the plan's Context says the test covers. The plan's own file list omits it too. It has no banned words today (checked), so this only matters for later edits.
    - [x] Files: `test/banned-words.test.ts`. Check: the new "auth has no banned words" test passes.

5. **No rule covers a hit in Lighthouse's or axe's own text.** `docs/04-scope.md:21`. The note covers Hobbes's words (reword) and the customer's words (drop the line). Findings also use Lighthouse and axe titles and descriptions directly (`measure/hobbes/tools/evaluation.py:321`, `:438`, `:888`, `:1028`). Hobbes can't reword those at the source, and dropping a title leaves the finding without one. No finding hits this today: the only two matches in the pinned Lighthouse's English strings don't reach a finding, and axe's rule text has none (checked). A version bump could change that.
    - [x] Files: `docs/04-scope.md`. Check: read the new rule against the title fallbacks in `evaluation.py`.

6. **A listed risk doesn't happen today (doc only).** `docs/12-banned-word-check-plan.md:89` says Lighthouse's "spec-compliant" deprecation message is a hit. The function does match it, but `evaluation.py:1021` takes only the item's source URL for that audit, so the message never reaches a finding.
    - [x] Files: `docs/12-banned-word-check-plan.md`. Check: read against `evaluation.py:1019-1024`.

### Changes outside the plan

None. The *Findings catalog* tick in `docs/04-scope.md:16` belongs to another feature, but the plan's checklist includes it.

## My review
