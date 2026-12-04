#!/bin/bash
# Stop hook: run typecheck and lint; on failure, block the stop and send the errors to Claude.

# Already continuing because of this hook: let Claude stop so it can't loop.
if [ "$(jq -r '.stop_hook_active')" = "true" ]; then
  exit 0
fi

cd "$CLAUDE_PROJECT_DIR" || exit 0

# Nothing to check until the project is scaffolded.
[ -f package.json ] || exit 0

failed=0
for script in typecheck lint; do
  if ! output=$(npm run --silent --if-present "$script" 2>&1); then
    printf 'npm run %s failed:\n%s\n\n' "$script" "$output" >&2
    failed=1
  fi
done

[ "$failed" -eq 0 ] || exit 2
