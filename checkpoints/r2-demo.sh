#!/usr/bin/env bash
# R2 check-in demo — exercises the r2-interfaces §6.3 demo wave end to end
# across all four R2 streams, driven entirely through the FROZEN router
# (`renown-index/src/cli.ts`, ADR-0007) against temp corpora:
#
#   identity   — `entities scaffold` then `entities audit` (the honest
#                no-receipts note, §2.5/§2.7) over a temp copy of the
#                entity-corpus fixture; a `query --expand-same-as` (§2.6)
#                over that same corpus extended with one more same-as doc
#   algebra    — a `scope(...)` set expression through `renown algebra`
#                (§1.5) over the query-corpus fixture
#   calibrate  — `export` → `calibrate` → `renown pool` →
#                `report calibration --segments` (§3) over the
#                renown-calibrate synthetic fixture + its segments fixture
#   embed      — `similar --near-atoms` (§4.3.6) over the embed near-corpus
#                fixture (the planted separator-family pair)
#
# …then `conformance/node-smoke-r2.mjs`: builds all four packages, imports
# their `dist/` roots under stock Node, one pure op each.
#
# Several steps here have a *nonzero* exit as their correct, documented
# outcome — mirroring r1-demo.sh's pattern for the m1/m2 divergence
# fixtures: `entities audit` without receipts (frozen-handle-use +
# handle-without-card are error findings), `calibrate`/`report calibration`
# over a corpus with below-floor bins and a conflicted proposition, and
# `similar --near-atoms` at the default epsilon (the planted pair fires the
# lint). Each such step captures its exit code explicitly with `set +e` and
# asserts on the JSON payload rather than the shell-level exit.
#
# Strictly read-only over the repo except `dist/` (`tsc -b`) and the
# `mktemp -d` homes/corpora this script creates outside the repo tree: no
# source writes, no git mutations, no network. The calibrate stream indexes
# its fixture directory in place (`renown index`/`export` never write into
# the corpus root). The other three streams copy their fixture to a temp
# root first: identity because `entities scaffold`/`query --expand-same-as`
# write into the corpus (`.renown/lock.json`, and — for the expansion query
# — one extra planted document); algebra to leave out
# `query-corpus/violations.rn`, a deliberately-failing R1 fixture
# (m2-interfaces §6.5) out of scope for this demo's clean `scope(...)` run;
# embed because `similar` writes its adapter manifest + embedding cache
# under `<root>/.renown/` (§0.3).
set -euo pipefail

ROOT="$(git rev-parse --show-toplevel)"
cd "$ROOT"

fail() { echo "✗ $1" >&2; exit 1; }

command -v bun >/dev/null 2>&1 || fail "bun not found on PATH"
command -v node >/dev/null 2>&1 || fail "node not found on PATH"

echo "Soverain R2 check-in — renown-algebra + renown-identity + renown-calibrate + renown-embed"
echo "repo root: $ROOT"

ROUTER="$ROOT/packages/renown-index/src/cli.ts"
renown() { bun run --silent "$ROUTER" "$@"; }

echo
echo "== 0. wiring =="
for f in "$ROUTER" \
         packages/renown-algebra/src/cli.ts \
         packages/renown-identity/src/cli.ts \
         packages/renown-calibrate/src/index.ts \
         packages/renown-embed/src/similar.ts \
         conformance/node-smoke-r2.mjs \
         conformance/fixtures/renown-identity/entity-corpus/renown-registry.json \
         conformance/fixtures/renown/query-corpus/renown-registry.json \
         conformance/fixtures/renown-calibrate/synthetic/renown-registry.json \
         conformance/fixtures/renown-calibrate/segments-fixture.json; do
  [ -s "$f" ] || fail "missing or empty: $f"
  echo "  ✓ $f"
done
[ -d conformance/fixtures/renown-embed/near-corpus ] || fail "missing: conformance/fixtures/renown-embed/near-corpus"
echo "  ✓ conformance/fixtures/renown-embed/near-corpus"
echo "✓ bun $(bun --version) · node $(node --version)"

echo
echo "== 0.5 build (tsc -b over the four R2 packages) =="
bunx tsc -b packages/renown-algebra packages/renown-identity packages/renown-calibrate packages/renown-embed \
  || fail "bunx tsc -b failed; dist is not buildable"
echo "✓ bunx tsc -b packages/renown-{algebra,identity,calibrate,embed} exited 0"

# ───────────────────────────── identity stream ──────────────────────────────

echo
echo "== 1. identity: entities scaffold + entities audit (§2.5, §2.7) =="
ID_HOME="$(mktemp -d)"
ID_ROOT="$(mktemp -d)"
cp -r conformance/fixtures/renown-identity/entity-corpus/. "$ID_ROOT/"
ID_DB="$ID_HOME/identity.db"
export SOVERAIN_HOME="$ID_HOME"

renown index "$ID_ROOT" --db "$ID_DB" --json >/dev/null || fail "identity corpus failed to index"

SCAFFOLD_JSON="$(renown entities scaffold --root "$ID_ROOT" --json)"
case "$SCAFFOLD_JSON" in
  *'"schema":"renown-entities-scaffold/1"'*) : ;;
  *) fail "entities scaffold did not emit the renown-entities-scaffold/1 envelope" ;;
esac
echo "✓ entities scaffold → renown-entities-scaffold/1"

set +e
AUDIT_JSON="$(renown entities audit --root "$ID_ROOT" --db "$ID_DB" --json)"
AUDIT_CODE=$?
set -e
case "$AUDIT_JSON" in
  *'"schema":"renown-entities-audit/1"'*) : ;;
  *) fail "entities audit did not emit the renown-entities-audit/1 envelope" ;;
esac
case "$AUDIT_JSON" in
  *'"note":"no receipts recorded (write-time service not yet in use)"'*) : ;;
  *) fail "entities audit did not carry the honest no-receipts note" ;;
esac
[ "$AUDIT_CODE" -eq 1 ] || fail "expected exit 1 from entities audit (frozen-handle + handle-without-card findings), got $AUDIT_CODE"
echo "✓ entities audit → renown-entities-audit/1, the honest no-receipts note, exit 1 (findings present)"

echo
echo "== 2. identity: query --expand-same-as over the extended corpus (§2.6) =="
printf '{<The successor company update. ^e_acme-corp-us>}\n' > "$ID_ROOT/docs/extra-us.md"
renown index "$ID_ROOT" --db "$ID_DB" --json >/dev/null || fail "identity corpus failed to reindex after the expansion doc"

EXPAND_JSON="$(renown query --expand-same-as 0.8 --written '^e_acme-corp' --root "$ID_ROOT" --db "$ID_DB" --json)"
case "$EXPAND_JSON" in
  *'"schema":"renown-identity-query/1"'*) : ;;
  *) fail "query --expand-same-as did not emit the renown-identity-query/1 envelope" ;;
esac
case "$EXPAND_JSON" in
  *'"to":"e_acme-corp-us"'*) : ;;
  *) fail "query --expand-same-as did not expand to e_acme-corp-us" ;;
esac
echo "✓ query --expand-same-as 0.8 → renown-identity-query/1, expands to e_acme-corp-us"

# ───────────────────────────── algebra stream ───────────────────────────────

echo
echo "== 3. algebra: a scope(...) set expression through the router (§1.5) =="
ALG_HOME="$(mktemp -d)"
ALG_ROOT="$(mktemp -d)"
# Only the two clean documents — `query-corpus/violations.rn` is a
# deliberately-failing R1 fixture (m2-interfaces §6.5) out of scope here.
cp conformance/fixtures/renown/query-corpus/worked-example.rn "$ALG_ROOT/"
cp conformance/fixtures/renown/query-corpus/modifiers.rn "$ALG_ROOT/"
cp conformance/fixtures/renown/query-corpus/renown-registry.json "$ALG_ROOT/"
ALG_DB="$ALG_HOME/algebra.db"
export SOVERAIN_HOME="$ALG_HOME"

renown index "$ALG_ROOT" --db "$ALG_DB" --json >/dev/null || fail "algebra corpus failed to index"

ALGEBRA_JSON="$(renown algebra 'all() \ scope(deadpan)' --root "$ALG_ROOT" --db "$ALG_DB" --json)"
case "$ALGEBRA_JSON" in
  *'"schema":"renown-algebra-result/1"'*) : ;;
  *) fail "renown algebra did not emit the renown-algebra-result/1 envelope" ;;
esac
case "$ALGEBRA_JSON" in
  *'"fragment":"terminal"'*) : ;;
  *) fail "renown algebra did not report the terminal fragment for a difference expression (G7)" ;;
esac
echo "✓ renown algebra 'all() \\ scope(deadpan)' → renown-algebra-result/1, fragment terminal"

# ──────────────────────────── calibrate stream ──────────────────────────────

echo
echo "== 4. calibrate: export -> calibrate -> renown pool -> report calibration --segments (§3) =="
CAL_HOME="$(mktemp -d)"
CAL_ROOT="conformance/fixtures/renown-calibrate/synthetic"
CAL_DB="$CAL_HOME/calibrate.db"
CAL_OUT="$(mktemp -d)"
SEGMENTS="conformance/fixtures/renown-calibrate/segments-fixture.json"
export SOVERAIN_HOME="$CAL_HOME"

renown index "$CAL_ROOT" --db "$CAL_DB" --json >/dev/null || fail "calibrate corpus failed to index"
renown export --out "$CAL_OUT" --root "$CAL_ROOT" --db "$CAL_DB" --json >/dev/null || fail "renown export failed"

set +e
CALIBRATE_JSON="$(renown calibrate --dimension confidence --outcome outcome --dataset "$CAL_OUT" --root "$CAL_ROOT" --json)"
CALIBRATE_CODE=$?
set -e
case "$CALIBRATE_JSON" in
  *'"schema":"renown-calibrate/1"'*) : ;;
  *) fail "renown calibrate did not emit the renown-calibrate/1 envelope" ;;
esac
[ "$CALIBRATE_CODE" -eq 0 ] || [ "$CALIBRATE_CODE" -eq 1 ] || fail "renown calibrate exited $CALIBRATE_CODE"
echo "✓ renown calibrate → renown-calibrate/1"

POOL_JSON="$(renown pool --policy evidence-sum --dataset "$CAL_OUT" --root "$CAL_ROOT" --json)"
case "$POOL_JSON" in
  *'"schema":"renown-pool/1"'*) : ;;
  *) fail "renown pool did not emit the renown-pool/1 envelope" ;;
esac
echo "✓ renown pool --policy evidence-sum → renown-pool/1"

set +e
REPORT_JSON="$(renown report calibration --dimension confidence --outcome outcome --dataset "$CAL_OUT" --root "$CAL_ROOT" --segments "$SEGMENTS" --json)"
REPORT_CODE=$?
set -e
case "$REPORT_JSON" in
  *'"schema":"renown-report/1"'*) : ;;
  *) fail "renown report calibration did not emit the renown-report/1 envelope" ;;
esac
case "$REPORT_JSON" in
  *'"segmentation":"identity-class"'*) : ;;
  *) fail "renown report calibration --segments did not segment by identity class" ;;
esac
[ "$REPORT_CODE" -eq 0 ] || [ "$REPORT_CODE" -eq 1 ] || fail "renown report calibration exited $REPORT_CODE"
echo "✓ renown report calibration --segments → renown-report/1, segmentation identity-class"

# ────────────────────────────── embed stream ────────────────────────────────

echo
echo "== 5. embed: similar --near-atoms (§4.3.6) =="
EMB_HOME="$(mktemp -d)"
EMB_ROOT="$(mktemp -d)"
# `similar` writes its adapter manifest + embedding cache under
# `<root>/.renown/` (§0.3) — copy the fixture so the repo stays read-only.
cp -r conformance/fixtures/renown-embed/near-corpus/. "$EMB_ROOT/"
EMB_DB="$EMB_HOME/near.db"
export SOVERAIN_HOME="$EMB_HOME"

renown index "$EMB_ROOT" --db "$EMB_DB" --json >/dev/null || fail "embed corpus failed to index"

set +e
NEAR_JSON="$(renown similar --near-atoms --root "$EMB_ROOT" --db "$EMB_DB" --json)"
NEAR_CODE=$?
set -e
case "$NEAR_JSON" in
  *'"schema":"renown-near-atoms/1"'*) : ;;
  *) fail "similar --near-atoms did not emit the renown-near-atoms/1 envelope" ;;
esac
[ "$NEAR_CODE" -eq 1 ] || fail "expected exit 1 from similar --near-atoms (the planted pair fires the lint), got $NEAR_CODE"
echo "✓ similar --near-atoms → renown-near-atoms/1, the planted pair fires at epsilon 0.4, exit 1"

# ────────────────────────────────── node smoke ───────────────────────────────

echo
echo "== 6. node smoke (all four R2 packages under stock Node) =="
unset SOVERAIN_HOME
node conformance/node-smoke-r2.mjs || fail "conformance/node-smoke-r2.mjs failed"

echo
echo "R2 CHECK-IN: PASS"
