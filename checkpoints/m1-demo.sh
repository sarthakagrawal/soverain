#!/usr/bin/env bash
# M1 check-in demo — exercises the three dev_plan §4 M1 demo lines end to end:
#
#   1. `renown check <fixture.rn>`                        → accepted, exit 0
#   2. `renown strip <fixture.rn> | diff - <fixture.md>`  → empty diff, exit 0
#   3. the published-divergence fixture                   → fails loudly (RN001)
#
# Plus the node-consumes-dist smoke of ADR-0005 §3. The demo BUILDS first and
# then asserts the real `dist/` artifact under stock node — there is no silent
# bun+source fallback (merge-gate observation 1). Pass `--source` to opt into
# the bun+TypeScript-source path instead; it is an escape hatch, not a default.
#
# Apart from `dist/` produced by `tsc -b`, strictly read-only over the repo: no
# file writes, no git mutations, no network.
set -euo pipefail

ROOT="$(git rev-parse --show-toplevel)"
cd "$ROOT"

fail() { echo "✗ $1" >&2; exit 1; }

SMOKE_ARGS=()
for arg in "$@"; do
  case "$arg" in
    --source) SMOKE_ARGS+=(--source) ;;
    *) fail "unknown argument: $arg (only --source is understood)" ;;
  esac
done

# The bin is wired two ways (packages/renown-core/package.json "bin" and the
# root "renown" script); the demo drives the root script, since that is the
# invocation dev_plan promises: `bun renown …`.
renown() { bun run --silent renown "$@"; }

FIXTURE_RN="conformance/fixtures/renown/rag-as-rule.rn"
FIXTURE_MD="conformance/fixtures/renown/rag-as-rule.md"
DIVERGENCE="conformance/fixtures/renown/indented-code-digraph.md"

echo "Soverain M1 check-in — renown-core"
echo "repo root: $ROOT"

echo
echo "== 0. wiring =="
for f in "$FIXTURE_RN" "$FIXTURE_MD" "$DIVERGENCE" \
         packages/renown-core/src/cli.ts packages/renown-core/src/index.ts \
         conformance/node-smoke.mjs; do
  [ -s "$f" ] || fail "missing or empty: $f"
  echo "  ✓ $f"
done
command -v bun >/dev/null 2>&1 || fail "bun not found on PATH"
echo "✓ bun $(bun --version)"

echo
echo "== 0.5 build (tsc -b over the project references) =="
if [ ${#SMOKE_ARGS[@]} -gt 0 ]; then
  echo "  (skipped — --source was requested)"
else
  bunx tsc -b || fail "bunx tsc -b failed; dist is not buildable"
  echo "✓ bunx tsc -b exited 0"
  for d in packages/renown-core/dist/index.js packages/soverain-kernel/dist/index.js \
           packages/soverain-ir/dist/index.js; do
    [ -s "$d" ] || fail "build did not produce $d"
    node -e "import('./$d').catch((e) => { console.error(e.message); process.exit(1); })" \
      || fail "$d does not import under node $(node --version)"
    echo "  ✓ $d imports under node $(node --version)"
  done
fi

echo
echo "== 1. renown check on fixture #1 =="
if renown check "$FIXTURE_RN"; then
  echo "✓ $FIXTURE_RN accepted (exit 0)"
else
  fail "renown check rejected $FIXTURE_RN (exit $?)"
fi

echo
echo "== 2. renown strip round-trips fixture #1 to its Markdown twin =="
DIFF_OUT="$(renown strip "$FIXTURE_RN" | diff - "$FIXTURE_MD")" || {
  echo "$DIFF_OUT" >&2
  fail "strip output diverges from $FIXTURE_MD"
}
[ -z "$DIFF_OUT" ] || { echo "$DIFF_OUT" >&2; fail "diff was not empty"; }
echo "✓ strip $FIXTURE_RN | diff - $FIXTURE_MD → empty"

echo
echo "== 3. the published divergence fixture fails loudly =="
set +e
DIVERGENCE_JSON="$(renown check "$DIVERGENCE" --json)"
DIVERGENCE_CODE=$?
set -e
[ "$DIVERGENCE_CODE" -eq 1 ] || fail "expected exit 1 on $DIVERGENCE, got $DIVERGENCE_CODE"
echo "  $DIVERGENCE_JSON" | head -c 400
echo
case "$DIVERGENCE_JSON" in
  *'"ok":false'*) : ;;
  *) fail "expected ok:false for $DIVERGENCE" ;;
esac
case "$DIVERGENCE_JSON" in
  *RN001*) : ;;
  *) fail "expected RN001 (D1 published divergence) for $DIVERGENCE" ;;
esac
echo "✓ $DIVERGENCE rejected with RN001 (exit 1)"

echo
echo "== 4. exit-code table (§1.7) =="
set +e
renown >/dev/null 2>&1;                       USAGE_CODE=$?
renown frobnicate "$FIXTURE_RN" >/dev/null 2>&1; VERB_CODE=$?
renown check "$ROOT/does-not-exist.rn" >/dev/null 2>&1; IO_CODE=$?
set -e
[ "$USAGE_CODE" -eq 2 ] || fail "no arguments should exit 2, got $USAGE_CODE"
[ "$VERB_CODE" -eq 2 ]  || fail "unknown verb should exit 2, got $VERB_CODE"
[ "$IO_CODE" -eq 2 ]    || fail "missing file should exit 2, got $IO_CODE"
echo "✓ 0 ok · 1 diagnostics · 2 usage/IO"

echo
echo "== 5. node smoke (ADR-0005 §3) =="
node conformance/node-smoke.mjs "${SMOKE_ARGS[@]+"${SMOKE_ARGS[@]}"}" \
  || fail "conformance/node-smoke.mjs failed"

echo
echo "M1 CHECK-IN: PASS"
