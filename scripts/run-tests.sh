#!/usr/bin/env bash
# run-tests.sh — run the full zync wallet test suite + the host allow-list check.
# Usage: bash scripts/run-tests.sh   (from anywhere; paths are resolved relative to this script)
set -euo pipefail
cd "$(dirname "$0")/.."
fail=0
for t in tests/test-*.cjs; do
  echo "== $t =="
  node "$t" || fail=1
done
echo "== scripts/check-hosts.cjs =="
node scripts/check-hosts.cjs || fail=1
if [ "$fail" -eq 0 ]; then
  echo "run-tests: ALL GREEN (test suites + host check)"
else
  echo "run-tests: FAILURES — see above"
  exit 1
fi
