#!/usr/bin/env bash
# M2 check-in demo — exercises the dev_plan §4 M2 demo lines end to end:
#
#   1. `SOVERAIN_HOME=$PWD/.soverain-dev bun renown index .`  → the repo corpus
#   2. `renown query --scope specs/ --written '^scope'`       → the path-filter sugar
#   3. `renown query --inspect <rag>`                         → the meta-tree
#   4. a second `renown index .`                              → a proven no-op
#   5. `conformance/node-smoke-m2.mjs`                        → dist under stock node
#
# The repo corpus **deliberately contains failing documents** (m2-interfaces
# §6.5): the two M1 published-divergence fixtures and M2's declaration-violating
# `violations.rn`, joined at R4 by the adopt input vector
# `renown-e2e/adopt/collisions.md`. Exit 1 from step 1, with exactly those four
# paths listed and nothing else, IS the green outcome — a corpus that indexed
# clean would mean the divergence fixtures had stopped diverging. Every query
# afterwards answers over the indexed remainder, which is the other half of the
# pin.
#
# `violations.rn` violates a *declaration*, so a declaration environment has to
# be in force for it to fail at all. The demo seeds the dev data home's user
# layer (m2 §2.2 pin 1: `$SOVERAIN_HOME/renown/registry.json`) from the corpus
# registry fixture, which is also what makes the demo a demonstration of
# registry-aware indexing rather than of parsing alone.
#
# Apart from `dist/` produced by `tsc -b` and the gitignored `.soverain-dev/`
# data home, strictly read-only over the repo: no source writes, no git
# mutations, no network.
set -euo pipefail

ROOT="$(git rev-parse --show-toplevel)"
cd "$ROOT"

fail() { echo "✗ $1" >&2; exit 1; }

# The dev-mode data home of ADR-0003 §2 / m2 §1.4. `.soverain-dev/` is
# gitignored; `$PWD` is absolute, which `SOVERAIN_HOME` requires (SQ002).
export SOVERAIN_HOME="$PWD/.soverain-dev"

# dev_plan promises `bun renown …`; the root script points at the unified front
# door (architecture.md §2.3 discrepancy 2), so this is the invocation under test.
renown() { bun run --silent renown "$@"; }

# The §6.5 expected failures, in the order `renown index --json` reports them
# (`ORDER BY d.path`, binary collation: `-` (0x2D) sorts before `/` (0x2F), so
# the `renown-e2e` tree precedes `renown/`). Compared unsorted below, so this
# order is load-bearing. The list is the assertion: not "at least these", not
# "at most these" — exactly these.
EXPECTED_FAILURES=(
  # The r4 §1.1 adopt input vector, deliberately carrying an unclosed `{<` open
  # digraph (RN001, "`{<` is never closed", line 12) because that is precisely
  # what r4 §1.3 step 05 `adopt-scan` consumes. It lives OUTSIDE `corpus/`, so
  # the e2e corpus itself still indexes clean.
  "conformance/fixtures/renown-e2e/adopt/collisions.md"
  "conformance/fixtures/renown/indented-code-digraph.md"
  "conformance/fixtures/renown/query-corpus/violations.rn"
  "conformance/fixtures/renown/sequence-over-indented-code.md"
)

echo "Soverain M2 check-in — renown-index"
echo "repo root: $ROOT"

echo
echo "== 0. wiring =="
for f in packages/soverain-sqlite/src/db.ts packages/renown-index/src/cli.ts \
         packages/renown-index/src/index.ts conformance/node-smoke-m2.mjs \
         conformance/renown-index/reindex.ts \
         conformance/fixtures/renown/query-corpus/renown-registry.json \
         "${EXPECTED_FAILURES[@]}"; do
  [ -s "$f" ] || fail "missing or empty: $f"
  echo "  ✓ $f"
done
command -v bun >/dev/null 2>&1 || fail "bun not found on PATH"
command -v node >/dev/null 2>&1 || fail "node not found on PATH"
echo "✓ bun $(bun --version) · node $(node --version)"

echo
echo "== 0.5 build (tsc -b over the two M2 packages) =="
# Scoped to the packages' own projects: the root tsconfig gains its references
# only at the Wave-B gate (architecture.md §2.3 discrepancy 6).
bunx tsc -b packages/soverain-sqlite packages/renown-index \
  || fail "bunx tsc -b failed; dist is not buildable"
echo "✓ bunx tsc -b packages/soverain-sqlite packages/renown-index exited 0"

echo
echo "== 0.75 the dev declaration environment =="
mkdir -p "$SOVERAIN_HOME/renown"
cp conformance/fixtures/renown/query-corpus/renown-registry.json \
   "$SOVERAIN_HOME/renown/registry.json"
echo "✓ user layer seeded at \$SOVERAIN_HOME/renown/registry.json"

echo
echo "== 1. renown index . over the repo corpus =="
set +e
INDEX_JSON="$(renown index . --json)"
INDEX_CODE=$?
set -e
[ -n "$INDEX_JSON" ] || fail "renown index . --json produced no output"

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
echo "== 2. exactly the expected documents fail (§6.5) =="
OBSERVED="$(printf '%s' "$INDEX_JSON" | bun -e '
  const r = JSON.parse(await Bun.stdin.text());
  console.log(r.failedDocuments.map((d) => d.path).join("\n"));
')"
EXPECTED="$(printf '%s\n' "${EXPECTED_FAILURES[@]}")"
if [ "$OBSERVED" != "$EXPECTED" ]; then
  echo "expected:" >&2; printf '  %s\n' "${EXPECTED_FAILURES[@]}" >&2
  echo "observed:" >&2; printf '%s\n' "$OBSERVED" | sed 's/^/  /' >&2
  fail "the repo corpus does not fail on exactly the four deliberate documents"
fi
printf '  ✓ %s\n' "${EXPECTED_FAILURES[@]}"
[ "$INDEX_CODE" -eq 1 ] || fail "expected exit 1 while failed documents exist, got $INDEX_CODE"
[ "$FAILED" -eq 4 ] || [ "$SKIPPED" -gt 0 ] \
  || fail "failed $FAILED with nothing skipped — the counters disagree with the failure list"
echo "✓ exit 1 with exactly the four deliberate failures — the green outcome"

echo
echo "== 3. the dev_plan query lines =="
echo "-- renown query --scope specs/ --written '^scope'"
renown query --scope specs/ --written '^scope' || fail "the --scope path filter did not answer"

echo "-- renown query --written '^deadpan'"
renown query --written '^deadpan' || fail "written '^deadpan' did not answer"

RAG_ID="$(renown query --written '^deadpan' --json | bun -e '
  const r = JSON.parse(await Bun.stdin.text());
  const hit = r.matches.flatMap((m) => m.occurrences)[0];
  if (hit === undefined) { process.exit(1); }
  console.log(hit.ragId);
')" || fail "written '^deadpan' returned no occurrence to inspect"
case "$RAG_ID" in
  conformance/fixtures/renown/query-corpus/worked-example.rn#*) : ;;
  *) fail "expected the worked example's occurrence, got $RAG_ID" ;;
esac

echo "-- renown query --inspect '$RAG_ID'"
INSPECT_OUT="$(renown query --inspect "$RAG_ID")" || fail "--inspect did not answer"
echo "$INSPECT_OUT" | sed 's/^/  /'
case "$INSPECT_OUT" in
  *'^confidence[0.7]'*) : ;;
  *) fail "the span tree of $RAG_ID does not carry its meta-tag ^confidence[0.7]" ;;
esac
echo "✓ --written, the --scope path filter, and the --inspect span tree all answer"

echo
echo "== 4. re-indexing an unchanged corpus is a no-op (§2.3.4) =="
set +e
REINDEX_JSON="$(renown index . --json)"
REINDEX_CODE=$?
set -e
read -r R_SCANNED R_PARSED R_SKIPPED R_FAILED R_REMOVED <<<"$(
  printf '%s' "$REINDEX_JSON" | bun -e '
    const r = JSON.parse(await Bun.stdin.text()).report;
    console.log([r.scanned, r.parsed, r.skipped, r.failed, r.removed].join(" "));
  '
)"
echo "  scanned $R_SCANNED  parsed $R_PARSED  skipped $R_SKIPPED  failed $R_FAILED  removed $R_REMOVED"
[ "$R_PARSED" -eq 0 ]  || fail "re-index parsed $R_PARSED documents"
[ "$R_FAILED" -eq 0 ]  || fail "re-index re-parsed $R_FAILED failed documents"
[ "$R_REMOVED" -eq 0 ] || fail "re-index removed $R_REMOVED documents"
[ "$R_SKIPPED" -eq "$R_SCANNED" ] || fail "re-index skipped $R_SKIPPED of $R_SCANNED"
[ "$REINDEX_CODE" -eq 1 ] || fail "the failed documents are still failed; expected exit 1, got $REINDEX_CODE"
echo "✓ parsed 0 · failed 0 · removed 0 · skipped $R_SKIPPED/$R_SCANNED — invalidation is hash-based"

echo
echo "== 5. node smoke (ADR-0005 §3, architecture.md §4 addendum 6) =="
node conformance/node-smoke-m2.mjs || fail "conformance/node-smoke-m2.mjs failed"

echo
echo "M2 CHECK-IN: PASS"
