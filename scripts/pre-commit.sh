#!/bin/sh
# Checks exactly what is staged. Install: ln -sf ../../scripts/pre-commit.sh .git/hooks/pre-commit
before=$(git rev-parse -q --verify refs/stash)
git stash push --keep-index --include-untracked -q -m pre-commit-check
after=$(git rev-parse -q --verify refs/stash)
run() {
  npm run -s typecheck || return 1
  npm test --silent || return 1
  python3 -m unittest discover -s measure/tests || return 1
  # Container smoke test needs Docker, so it isn't run here: bash measure/tests/smoke.sh
}
run; status=$?
[ "$before" != "$after" ] && git stash pop -q
[ $status -ne 0 ] && echo "pre-commit: checks failed on the staged files; commit refused." >&2
exit $status
