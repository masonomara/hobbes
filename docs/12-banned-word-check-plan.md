# Banned-word check plan

Feature: **Banned-word check** (`docs/04-scope.md`, Phase 1). Depends on nothing. *Scorecard and Findings screens* and *Weekly email digest* depend on it.

## Context

Hobbes never claims compliance (`docs/01-goal.md`, Business Rules). The FTC fined accessiBe $1M for that claim. The goal asks for a deterministic check on text before it goes out.

**Nothing sends PR bodies, reports, or emails yet, and there is no dashboard.** The only outgoing text today is the findings catalog and the Worker's messages. So this feature ships:

1. The check, as one function.
2. A test that runs it on the text that exists today.
3. A scope note naming each later feature that must call it.

## Approach

**No exemptions: a false alarm is better than a miss** (decided). Quotes, code, URLs, and disclaimers are all scanned.

`src/banned-words.ts` exports one pure function. The Worker sends everything, so the check lives there, with one word list.

```ts
// Words Hobbes never uses (docs/01-goal.md, Business Rules). Matching is loose on purpose, with no
// exemption for quotes or code: a false alarm is better than a miss.
const GAP = String.raw`[^\p{L}\p{N}]*`; // any spacing, dash, or markup between two words
const BANNED = new RegExp(
  `(?:${[
    "complian", // compliant, compliance, noncompliant
    "guarantee",
    `ada${GAP}proof`,
    String.raw`wcag(?:[^\p{L}]|a)*certif`, // also "WCAG 2.2 AA certified"
    `lawsuit${GAP}protect`,
    `legally${GAP}safe`,
  ].join("|")})\\p{L}*`,
  "giu",
);

/** Every banned word in the text, as written. Text goes out only when this is empty. */
export function bannedWords(text: string): string[] {
  return text.match(BANNED) ?? [];
}
```

I ran these patterns read-only (without the trailing `\p{L}*`, which only makes the reported word whole). They caught every variant tried, and found nothing in Hazel's 32 past cycle docs or in today's findings and Worker source.

### What a hit does

The text isn't sent. Nothing is rewritten automatically, because swapping words could change the meaning.

- **Hobbes's own words**: the caller gets the matches, and the agent or template is reworded.
- **Text quoted from the customer's site** ("Guaranteed delivery"): the quoted line is left out, and the finding stays. One store's wording then can't block its whole scan, report, or PR.

Callers scan the text as the reader sees it: Markdown for PRs, and the plain text of an email or report. In HTML, a tag could split a phrase, as in `WCAG <b>certified</b>`.

## Files

| File | Change |
| --- | --- |
| `docs/12-banned-word-check-plan.md` | New: this plan, per the docs rules |
| `src/banned-words.ts` | New: the function above |
| `test/banned-words.test.ts` | New: the tests below |
| `docs/04-scope.md` | Tick the item and add the caller note |

`recordFindings()` doesn't change: it stores the catalog, and the check runs when text goes out.

### Tests

1. **Hits**: every listed word, and the variants: case, `noncompliant`, `_compliant_`, a non-breaking hyphen, a line break inside a phrase, `WCAG **certified**`, `WCAG 2.2 AA certified`.
2. **No exemptions**: inline code, a code fence, and the URL `/pages/ada-compliance` are all hits.
3. **Passes**: the goal's four replacement phrases, "WCAG AA contrast", and "security certificate".
4. **Today's text**: `evaluation.py`, `systems.py`, `index.ts`, `site-agent.ts`, and `analysis-workflow.ts`, imported with Vite's `?raw`, return `[]`. Later, the dashboard's source joins this list. If `vite/client` types clash with the Worker types, declare `*?raw` in `test/raw.d.ts` instead.

### Scope note

Added under the item in `docs/04-scope.md`, with the two rules under "What a hit does". These features call `bannedWords()` and send only on an empty result:

- **PR titles, bodies, and comments**: *Fix pipeline*, *Before/after review*, *Regression guard*
- **Emails**: *Sign up and add a site*, *Shopify blocked-scan handling*, *Weekly email digest*
- **Reports**: *Reports*
- **Dashboard**: *Scorecard and Findings screens* adds its source to test 4 and scans each finding's text and evidence; *Fix request and Fix detail* scans the agent-written key points

## Verification

- `npx vitest run test/banned-words.test.ts`
- `npm run typecheck && npm test`
- Temporarily put "compliant" in a `why` string in `evaluation.py`, confirm test 4 fails, then revert it.

## Risks

- **False alarms, accepted.** "Canada proof", "rankings aren't guaranteed", and Lighthouse's own "spec-compliant" deprecation message are all hits. That message doesn't reach a finding today: `evaluation.py` keeps only the item's source URL for that audit.
- **It matches words, not meaning.** "Your site meets every ADA rule" passes. The fix agent's standing rules must cover that (`docs/02-competitors-research.md`).

## Checklist

- [x] Write `docs/12-banned-word-check-plan.md`
- [x] Write the tests and see them fail, then write `src/banned-words.ts` until they pass
- [x] Run everything under Verification
- [x] Add the scope note, tick the item in `docs/04-scope.md`, and tick this list
- [x] Commit on `phase-1-url-scan/banned-word-list`, without pushing. `docs/04-scope.md` already has your uncommitted tick for *Findings catalog*, so that line goes in too. `reference-projects/hobbes/` stays untracked.

## Task card

## Task docs/12-banned-word-check-plan.md · the check
- Goal: one function lists every banned word in a text, and a test keeps today's outgoing text free of them.
- Files: `src/banned-words.ts` (new), `test/banned-words.test.ts` (new)
- Steps:
  1. Write the four test groups under Tests. Run them and see them fail.
  2. Write `src/banned-words.ts` as in this plan.
- Check: `npm run typecheck && npm test`
- Done when: all tests pass, and adding "compliant" to a `why` string in `evaluation.py` fails the fourth group (try it, then revert).
- Out of scope: `recordFindings()`, the Python tools, any sender. Don't push.
