#!/usr/bin/env bash
# M0 check-in demo — verifies and prints the bootstrap state of the Soverain repo.
# Strictly read-only: no file writes, no git mutations, no network. Safe to re-run.
set -euo pipefail

ROOT="$(git rev-parse --show-toplevel)"
cd "$ROOT"

fail() { echo "✗ $1" >&2; exit 1; }

check_file() {
  [ -f "$1" ] || fail "missing: $1"
  echo "  ✓ $1"
}

check_nonempty() {
  [ -s "$1" ] || fail "missing or empty: $1"
  echo "  ✓ $1 ($(wc -l < "$1" | tr -d ' ') lines)"
}

echo "Soverain M0 check-in"
echo "repo root: $ROOT"

echo
echo "== 1. recent history =="
git --no-pager log --oneline -8
echo "✓ git history readable"

echo
echo "== 2. frozen normative contract (specs/normative) =="
[ -d specs/normative ] || fail "missing directory: specs/normative"
ls specs/normative
for f in renown-spec-1.0.md renown-types-1.0.md kernel-1.0.md \
         harkness-grounding-1.0.md authority-model-1.0.md \
         definition-protocol-1.0.md products-1.0.md CONFLICTS.md; do
  check_file "specs/normative/$f"
done
echo "✓ all 8 frozen normative spec files present"

echo
echo "== 3. harness state =="
HOOKS="$(git config core.hooksPath || true)"
echo "core.hooksPath: ${HOOKS:-<unset>}"
case "$HOOKS" in
  *subagent/hooks) : ;;
  *) fail "core.hooksPath must end in subagent/hooks (got: '${HOOKS:-<unset>}')" ;;
esac
echo "✓ git hooks routed to subagent/hooks"
check_file subagent/orchestrator-commands/dispatch-task.ts
check_file dependency-registry.json
echo "✓ subagent harness and dependency-registry.json in place"

echo
echo "== 4. conformance fixture #1 (renown / rag-as-rule) =="
check_nonempty conformance/fixtures/renown/rag-as-rule.rn
check_nonempty conformance/fixtures/renown/rag-as-rule.md
echo "✓ conformance fixture #1 present and non-empty"

echo
echo "== 5. toolchain =="
command -v bun >/dev/null 2>&1 || fail "bun not found on PATH"
echo "bun $(bun --version)"
echo "✓ bun available"

echo
echo "M0 CHECK-IN: PASS"
