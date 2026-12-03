# How to Run the Claude Code Build Process

Nov 29, 2026 · @Mason O'Mara

Do the setup once per project, then run the eight stages in order. Every file you need is at the end of this doc.

## Quick reference

| Stage | Command | You end with | Model · effort | Gate |
| --- | --- | --- | --- | --- |
| 1. Frame | `/frame-code` or `/frame-audit` | 01-goal.md | Opus · medium | Every open question answered |
| 2. Research | `/research-goal`, `-code`, `-market`, `-system`, `-bug`; `/research-merge` to combine | NN-topic-research.md | Opus · high (bugs: xhigh) | Your notes resolved |
| 3. Scope | `/scope` | NN-scope.md | Opus · medium | Phases ticked, release line agreed |
| 4. Plan | `/plan`, then `/notes` until clean | NN-feature-plan.md | Opus · high | No NOTE: left |
| 5. Build | `/build`, then `/diff-review` | code, ticked plan, NN-feature-review.md | Opus · medium (small phases: Sonnet) | Boxes ticked, checks pass |
| 6. Refine | `/refine` | a diff with no behavior change | Opus · medium | Tests pass |
| 7. Review | `/fix` | ticked review file | Sonnet or Opus · medium | Every fix ticked |
| 8. Launch | `/security`, `/fix`, `/launch` | NN-launch-X-Y-Z.md | Opus · high for `/security`, medium after | Your items confirmed |

At every stage: start a fresh session, end with a commit, and leave no question open.

## File naming

Name every doc `NN-<topic>-<type>.md`, where NN is the next unused two-digit number in `docs/`. Types are goal, research, scope, plan, and review; launch docs are `NN-launch-<version>.md`, dashes for dots. Numbers only go up, so the folder reads as the project's history.

```text
docs/
  README.md
  templates/goal-template.md
  01-goal.md
  02-codebase-research.md
  03-competitors-research.md
  04-research.md                  merged from 02 and 03
  05-scope.md
  06-notifications-plan.md
  07-notifications-review.md
  08-auth-plan.md
  09-auth-review.md
  10-security-review.md
  11-launch-0-1-0.md
  12-ui-plan.md
  13-ui-review.md
  14-launch-1-0-0.md
```

Commands pick the number. For a file you make by hand, run `ls docs` and take the next one. Never renumber or delete a doc; when two of the same type disagree, the higher number wins.

## One-time setup

About 15 minutes, all copy and paste.

- [ ] **Create the folders.** In the repo root: `mkdir -p docs/templates docs/screenshots .claude/commands`
- [ ] **Add CLAUDE.md.** Paste the CLAUDE.md block below into `CLAUDE.md` at the repo root. Claude reads it every session.
- [ ] **Add the docs README.** Paste its block into `docs/README.md`.
- [ ] **Add the goal template.** Paste its block into `docs/templates/goal-template.md`.
- [ ] **Add the commands.** Paste each command block into the file its heading names, inside `.claude/commands/`. Or paste the whole section into Claude Code with `Create each file below exactly as written, at the path in its heading.`
- [ ] **Add a check hook.** Paste into Claude Code: `Add a Stop hook to .claude/settings.json that runs this project's typecheck and lint once each time you finish responding. If either fails, block the stop and send the errors back to you so you fix them before handing back to me. Use stop_hook_active so it can't loop forever.` To confirm it fires, ask Claude to introduce one type error and then stop. The check runs once per response, so a 30-file change pays for one check, not 30.
- [ ] **Confirm the commands load.** In a new session, type `/`. All 18 commands should appear.
- [ ] **Commit.** `git add -A && git commit -m "Set up Claude workflow"`

If a command or hook misbehaves, ask Claude Code how your version does it; these features change between releases.

## Every project, stage by stage

Start each stage in a fresh session with the model and effort from the quick reference. Claude commits code once its checks pass; you commit docs with `git add docs && git commit -m "<file name>"`.

### Stage 1: Frame

1. Pick your starting point:
   - **Existing code:** run `/frame-code`. Claude writes `docs/01-goal.md` and marks each claim (code) or (inferred).
   - **New project:** copy `docs/templates/goal-template.md` to `docs/01-goal.md`, fill it in, then run `/frame-audit`. Claude flags gaps and marks its additions (added).
2. Confirm or delete every (inferred) and (added) item.
3. Answer each Open Question in the file.
4. Add `NOTE:` lines where something is wrong, then run `/notes docs/01-goal.md`. Repeat until no notes remain.
5. Check that Success State holds 3–5 checks you could run yourself.
6. Commit `01-goal`.

### Stage 2: Research

1. Run the research you need; each command writes its own file:
   - `/research-goal`: what it takes to build the goal (approaches, architecture, libraries, risks)
   - `/research-code <repo URL and branches>`: a prior codebase
   - `/research-market`: competitors and alternatives, with web sources
   - `/research-system <subsystem>`: one part of the existing code
   - `/research-bug <symptom>`: a bug hunt, at effort xhigh
2. **Several research files:** run each in its own session, then run `/research-merge` in a new one. It writes one `NN-research.md` with a recommendation, agreements, conflicts and which side it picks, every source, and the decisions it needs from you. The inputs stay as the record; later stages read the merged file.
3. In the merged file, or your only file, write a `NOTE:` by each recommendation: keep, change, or reject, and why.
4. Run `/notes docs/NN-research.md` until clean.
5. If it reads long, run `/concise docs/NN-research.md`.
6. Commit `NN-research`.

### Stage 3: Scope

1. Run `/scope`. Claude writes `NN-scope.md`: phases in build order, features under each, and a release line.
2. Tick each feature you approve; delete the rest.
3. Check the release line: everything above it ships, everything below waits.
4. Add notes and run `/notes docs/NN-scope.md` until clean.
5. Commit `NN-scope`.

### Stage 4: Plan

Once per feature in the scope file, in build order.

1. Create a branch: `git checkout -b <feature>`
2. Run `/plan <feature>`. For UI work, name the patterns to avoid: `no cream backgrounds, no pill buttons, no numbered section labels`.
3. In `NN-<feature>-plan.md`, add `NOTE:` lines that correct assumptions, reject approaches, add constraints, or supply domain knowledge.
4. Run `/notes docs/NN-<feature>-plan.md`. Decide on any note Claude disagreed with.
5. Repeat 3–4 until you have nothing left to say.
6. Check that the plan ends with a checklist and a verification section copied from Success State.
7. Commit `NN-<feature>-plan`.

### Stage 5: Build

1. Run `/build docs/NN-<feature>-plan.md`, adding `phase 2` to build one phase at a time.
2. When Claude finishes a response, the hook runs typecheck and lint and sends any errors back for Claude to fix. Claude ticks tasks as they pass and commits after each phase.
3. If it stops with a summary while tasks remain, paste: `Continue with the open items in the plan. If one is blocked, say what blocks it.` After two nudges on one task, find the blocker yourself.
4. Approve any CLAUDE.md line Claude proposes after a repeated mistake, if it's right.
5. With every box ticked, run `/diff-review <feature>` in a fresh session. Claude writes its findings to a new `NN-<feature>-review.md` and fixes nothing.

### Stage 6: Refine

1. Run `/refine @<folder>`, one folder at a time. Claude simplifies without changing behavior, tests after each file, and commits.
2. Read its list of what it merged and what it left alone.
3. Click through the affected screens.

### Stage 7: Review

1. Use the app as a user would. Add each problem as a numbered item under the "My review" heading in `NN-<feature>-review.md`.
2. Save screenshots of visual problems in `docs/screenshots/<feature>/` and name each in its item.
3. Run `/fix docs/NN-<feature>-review.md`. Claude turns the list into a checklist, writes a failing test before each bug fix, then fixes, checks, ticks, and commits each item.
4. Answer the questions it left under conflicting items, then run `/fix` again.
5. With every box ticked, re-test the screens yourself.
6. Commit and merge: `git add docs && git commit -m "NN-<feature>-review" && git checkout main && git merge <feature>`

Repeat stages 4–7 for each feature above the release line.

### Stage 8: Launch

1. Run `/security`. Claude writes `NN-security-review.md` and fixes nothing.
2. Delete findings you disagree with, then run `/fix docs/NN-security-review.md`.
3. In a fresh session, run `/launch <version>`, such as `/launch 0.1.0`. Claude writes `NN-launch-0-1-0.md`, does its own items, and lists yours with exact steps.
4. Work through your items in order, confirming each before the next.
5. Commit and tag: `git add docs && git commit -m "NN-launch-0-1-0" && git tag v0.1.0`

For the next release, write a new scope file and run stages 4–8 again.

## Shortcuts

Use the smallest path that still puts a gate before code changes.

| Situation | Steps |
| --- | --- |
| Small change (one or two files, under an hour) | 1. Branch. 2. Switch Claude Code to plan mode and describe the change. 3. Correct its plan in chat. 4. Approve, let it build, check the result. 5. Merge. |
| Bug with a known symptom | 1. Branch. 2. Run `/research-bug <symptom>` at effort high. 3. Delete any bug you doubt. 4. Run `/fix docs/NN-<bug>-research.md`; Claude writes a failing test before each fix. 5. Merge. |
| Independent features in the scope file | 1. Confirm they share no files or dependencies. 2. Ask Claude: `Create a git worktree and branch for each of <feature-a> and <feature-b>.` 3. Open a session in each worktree. 4. Run stages 4–7 in each. 5. Merge one at a time, running the tests after each. |
| New feature on a live project | Run `/scope` to write a new scope file with the feature, then stages 4–7. |

## When something goes wrong

| Symptom | Fix |
| --- | --- |
| Claude stops with a summary while tasks remain | Paste `Continue with the open items in the plan. If one is blocked, say what blocks it.` After two nudges on one task, find the blocker yourself. |
| Claude reports "done" without testing | Check that CLAUDE.md has its Verification section and the hook fires. Then: `Run the real check for <task> and show me the output.` |
| Claude adds features, files, or tests you didn't ask for | Add them to Non-Goals in 01-goal.md or approve a CLAUDE.md line against them. Revert with `git checkout -- <file>`. |
| Research reads like it came from memory | Rerun it with `Use web search and link every source.` Check the sources are recent. |
| The UI looks generic | Name the exact patterns to avoid, and add each new default to the list. |
| A stage runs slow or expensive | Lower the effort one level before changing the prompt. |
| Answers miss detail on a hard problem | Raise the effort one level, or switch from Sonnet to Opus. |
| Claude skipped part of the plan | Run `/build` on the missed tasks in a fresh session. Compaction may have pushed the plan out of view; the file still has it. |
| A phase broke something | `git revert` its commit, add a `NOTE:` to the plan saying what broke, and rerun `/build` for that phase. |
| A doc got the wrong number | Rename it to the next unused number before anything refers to it. |
| You lost your place | Run `ls docs`: the highest number is the last stage you started. `git log --oneline` shows the last commit within it. |
