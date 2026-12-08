#!/bin/sh
# Checks exactly what is staged. Install: ln -sf ../../scripts/pre-commit.sh .git/hooks/pre-commit
before=$(git rev-parse -q --verify refs/stash)
git stash push --keep-index --include-untracked -q -m pre-commit-check
after=$(git rev-parse -q --verify refs/stash)
run() {
  # EDIT PER PROJECT: only scripts that exist in package.json
  pnpm -s typecheck || return 1
  pnpm -s test || return 1
  # EDIT PER PROJECT: compile native code when native files change, e.g.
  # if git diff --cached --name-only | grep -q '^apps/mobile/ios/'; then
  #   xcodebuild ... build > /dev/null 2>&1 || return 1
  # fi
}
run; status=$?
[ "$before" != "$after" ] && git stash pop -q
[ $status -ne 0 ] && echo "pre-commit: checks failed on the staged files; commit refused." >&2
exit $status
