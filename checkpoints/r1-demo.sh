#!/usr/bin/env bash
# R1 check-in demo — exercises the r1-interfaces §5.2.3 demo wave end to end:
#
#   1. `SOVERAIN_HOME=$PWD/.soverain-dev bun renown index . --profiles code`
#      → the repo corpus, natively *and* through the code-host resolver
#   2. `renown ast`   → the canonical occurrence graph of one code document
#   3. `renown export` → the renown-dataset/1 exporter over the same index
#   4. `conformance/node-smoke-r1.mjs` → renown-profiles-code's dist/ under
#      stock Node
#
# The repo corpus **deliberately contains failing documents** (m2-interfaces
# §6.5, extended here with the R1 code corpus's own H11 vectors): the two M1
# published-divergence fixtures, M2's declaration-violating
# `violations.rn`, the two R1 RN102 vectors
# (`renown-profiles/ts/unterminated.ts`, `renown-profiles/py/unterminated.py`),
# and — joined at R4 — the adopt input vector `renown-e2e/adopt/collisions.md`.
# Exit 1 from step 1, with exactly those six paths listed and nothing else,
# IS the green outcome — a corpus that indexed clean would mean the
# divergence fixtures had stopped diverging.
#
# `violations.rn` violates a *declaration*, so a declaration environment has
# to be in force for it to fail at all. The demo seeds the dev data home's
# user layer (m2 §2.2 pin 1: `$SOVERAIN_HOME/renown/registry.json`) from the
# corpus registry fixture, exactly as `m2-demo.sh` does.
#
# Apart from `dist/` produced by `tsc -b`, the `.soverain-dev/` data home, and
# the export scratch directory (both gitignored), strictly read-only over the
# repo: no source writes, no git mutations, no network.
set -euo pipefail

ROOT="$(git rev-parse --show-toplevel)"
cd "$ROOT"

fail() { echo "✗ $1" >&2; exit 1; }

# The dev-mode data home of ADR-0003 §2 / m2 §1.4. `.soverain-dev/` is
# gitignored; `$PWD` is absolute, which `SOVERAIN_HOME` requires (SQ002).
export SOVERAIN_HOME="$PWD/.soverain-dev"

# dev_plan promises `bun renown …`; the root script points at the unified
# front door (architecture.md §2.3 discrepancy 2), so this is the invocation
# under test.
renown() { bun run --silent renown "$@"; }

# The expected failures, in the order `renown index --json` reports them
# (`ORDER BY d.path`, binary collation: `-` (0x2D) sorts before `/` (0x2F), so
# the `renown-e2e` tree precedes `renown-profiles/`, which precedes `renown/`).
# Both sides are `sort`ed before comparison below, so this order is for
# readability and for the diff printed on failure. The list is the assertion:
# not "at least these", not "at most these" — exactly these.
EXPECTED_FAILURES=(
  # The r4 §1.1 adopt input vector, deliberately carrying an unclosed `{<` open
  # digraph (RN001, "`{<` is never closed", line 12) because that is precisely
  # what r4 §1.3 step 05 `adopt-scan` consumes. It lives OUTSIDE `corpus/`, so
  # the e2e corpus itself still indexes clean.
  "conformance/fixtures/renown-e2e/adopt/collisions.md"
  "conformance/fixtures/renown-profiles/py/unterminated.py"
  "conformance/fixtures/renown-profiles/ts/unterminated.ts"
  "conformance/fixtures/renown/indented-code-digraph.md"
  "conformance/fixtures/renown/query-corpus/violations.rn"
  "conformance/fixtures/renown/sequence-over-indented-code.md"
)

echo "Soverain R1 check-in — renown-index + renown-profiles-code"
echo "repo root: $ROOT"

echo
echo "== 0. wiring =="
for f in packages/renown-index/src/cli.ts packages/renown-index/src/ast.ts \
         packages/renown-index/src/export.ts packages/renown-profiles-code/src/index.ts \
         conformance/node-smoke-r1.mjs conformance/renown-index/dataset-and-verbs.ts \
         conformance/fixtures/renown/query-corpus/renown-registry.json \
         "${EXPECTED_FAILURES[@]}"; do
  [ -s "$f" ] || fail "missing or empty: $f"
  echo "  ✓ $f"
done
command -v bun >/dev/null 2>&1 || fail "bun not found on PATH"
command -v node >/dev/null 2>&1 || fail "node not found on PATH"
echo "✓ bun $(bun --version) · node $(node --version)"

echo
echo "== 0.5 build (tsc -b over the R1 packages) =="
bunx tsc -b packages/renown-index packages/renown-profiles-code \
  || fail "bunx tsc -b failed; dist is not buildable"
echo "✓ bunx tsc -b packages/renown-index packages/renown-profiles-code exited 0"

echo
echo "== 0.75 the dev declaration environment =="
mkdir -p "$SOVERAIN_HOME/renown"
cp conformance/fixtures/renown/query-corpus/renown-registry.json \
   "$SOVERAIN_HOME/renown/registry.json"
echo "✓ user layer seeded at \$SOVERAIN_HOME/renown/registry.json"

echo
echo "== 1. renown index . --profiles code over the repo corpus =="
set +e
INDEX_JSON="$(renown index . --profiles code --json)"
INDEX_CODE=$?
set -e
[ -n "$INDEX_JSON" ] || fail "renown index . --profiles code --json produced no output"

read -r SCANNED PARSED SKIPPED FAILED REMOVED <<<"$(
  printf '%s' "$INDEX_JSON" | bun -e '
    const r = JSON.parse(await Bun.stdin.text()).report;
    console.log([r.scanned, r.parsed, r.skipped, r.failed, r.removed].join(" "));
  '
)"
echo "  scanned $SCANNED  parsed $PARSED  skipped $SKIPPED  failed $FAILED  removed $REMOVED"
[ "$((PARSED + SKIPPED + FAILED))" -eq "$SCANNED" ] \
  || fail "the report does not account for every scanned document"
[ "$SCANNED" -gt 50 ] || fail "only $SCANNED documents were scanned; this is not the repo corpus"

echo
echo "== 2. exactly the expected documents fail (§5.2.3 green outcome) =="
OBSERVED="$(printf '%s' "$INDEX_JSON" | bun -e '
  const r = JSON.parse(await Bun.stdin.text());
  console.log(r.failedDocuments.map((d) => d.path).join("\n"));
')"
EXPECTED="$(printf '%s\n' "${EXPECTED_FAILURES[@]}" | sort)"
OBSERVED_SORTED="$(printf '%s\n' "$OBSERVED" | sort)"
if [ "$OBSERVED_SORTED" != "$EXPECTED" ]; then
  echo "expected:" >&2; printf '  %s\n' "${EXPECTED_FAILURES[@]}" >&2
  echo "observed:" >&2; printf '%s\n' "$OBSERVED" | sed 's/^/  /' >&2
  fail "the repo corpus does not fail on exactly the six deliberate documents"
fi
printf '  ✓ %s\n' "${EXPECTED_FAILURES[@]}"
[ "$INDEX_CODE" -eq 1 ] || fail "expected exit 1 while failed documents exist, got $INDEX_CODE"
echo "✓ exit 1 with exactly the six deliberate failures — the green outcome"

echo
echo "== 3. renown ast over one code document =="
AST_JSON="$(renown ast conformance/fixtures/renown-profiles/ts/basic.ts --root . --json)" \
  || fail "renown ast did not answer"
case "$AST_JSON" in
  *'"schema":"renown-ast/1"'*) : ;;
  *) fail "renown ast did not emit the renown-ast/1 envelope" ;;
esac
case "$AST_JSON" in
  *'"profile":"ts-js"'*) : ;;
  *) fail "renown ast did not resolve profiles/ts/basic.ts to the ts-js profile" ;;
esac
echo "✓ renown ast profiles/ts/basic.ts → renown-ast/1, profile ts-js"

echo
echo "== 4. renown export over the indexed corpus =="
EXPORT_OUT="$SOVERAIN_HOME/r1-export"
rm -rf "$EXPORT_OUT"
set +e
EXPORT_JSON="$(renown export --out "$EXPORT_OUT" --json)"
EXPORT_CODE=$?
set -e
case "$EXPORT_JSON" in
  *'"schema":"renown-export/1"'*) : ;;
  *) fail "renown export did not emit the renown-export/1 envelope" ;;
esac
[ "$EXPORT_CODE" -eq 1 ] || fail "expected exit 1 (failed documents exist), got $EXPORT_CODE"
[ -s "$EXPORT_OUT/manifest.json" ] || fail "renown export did not write manifest.json"
[ -s "$EXPORT_OUT/dataset.db" ] || fail "renown export did not write dataset.db"
[ -s "$EXPORT_OUT/full_pairs.jsonl" ] || fail "renown export did not write full_pairs.jsonl"
echo "✓ renown export → renown-export/1, manifest.json + dataset.db + full_pairs.jsonl"

echo
echo "== 5. node smoke (renown-profiles-code under stock Node) =="
node conformance/node-smoke-r1.mjs || fail "conformance/node-smoke-r1.mjs failed"

echo
echo "R1 CHECK-IN: PASS"
