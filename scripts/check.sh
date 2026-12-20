#!/usr/bin/env bash
# Pass/fail gate: typecheck + lint (+ build with --full).
# Exit codes (for use as a Claude Code Stop hook):
#   0 = all checks passed (or gave up after 3 consecutive failures, see below)
#   2 = a check failed (Claude keeps working; details on stderr)
#   1 = script itself is broken (e.g. npx missing)
set -euo pipefail

FULL=0
for arg in "$@"; do
  case "$arg" in
    --full) FULL=1 ;;
    *) echo "check.sh: unknown argument: $arg" >&2; exit 1 ;;
  esac
done

cd "$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"

command -v npx >/dev/null 2>&1 || { echo "check.sh: npx not found" >&2; exit 1; }
[ -d node_modules ] || { echo "check.sh: node_modules missing; run npm ci" >&2; exit 1; }

# Consecutive-failure counter so a Stop hook cannot loop forever.
COUNTER=".claude/.check-failures"
FAILED=0
LOG="$(mktemp)"
trap 'rm -f "$LOG"' EXIT

run_step() {
  local name="$1"; shift
  if "$@" >"$LOG" 2>&1; then
    echo "PASS  $name"
  else
    echo "FAIL  $name" >&2
    cat "$LOG" >&2
    FAILED=1
  fi
}

run_step "tsc --noEmit" npx tsc --noEmit
run_step "eslint" npx eslint .
if [ "$FULL" -eq 1 ]; then
  run_step "next build" npm run build
fi

if [ "$FAILED" -eq 0 ]; then
  rm -f "$COUNTER"
  echo "ALL CHECKS PASSED"
  exit 0
fi

N=0
[ -f "$COUNTER" ] && N="$(cat "$COUNTER" 2>/dev/null || echo 0)"
N=$((N + 1))
echo "$N" > "$COUNTER" 2>/dev/null || true
if [ "$N" -ge 3 ]; then
  rm -f "$COUNTER"
  echo "check.sh: failed $N times in a row. Stop and report the failures to the owner instead of retrying." >&2
  exit 0
fi
echo "CHECKS FAILED (attempt $N of 3)" >&2
exit 2
