#!/usr/bin/env bash
# Soverain program check-in demo — R4 §3.4: the program's close-out demo,
# driving the whole renown surface (index/query/ast/compile/adopt/export,
# the two-layer algebra, versioned identity + the recorded judge, calibration/
# pooling/reporting, similarity + near-atoms, the two write-time channels)
# over ONE staged corpus, in the exact r4 §1.3 catalog order, entirely through
# the frozen router (`packages/renown-index/src/cli.ts`, ADR-0007) plus
# `conformance/renown-e2e/harness.ts` (r4 §1.5, task #1, merged) for staging
# and the receipt drive.
#
# Ends by re-proving the whole program: the deep sweep
# (conformance/renown-e2e/final-sweep.test.ts), the published-docs claims
# (conformance/renown-e2e/doc-claims.test.ts), and the plain-Node smoke
# (conformance/node-smoke-r4.mjs).
#
# Strictly read-only over the repo except `dist/` (`tsc -b`) and gitignored
# link paths; temp homes/corpora via `mktemp -d`; never `~/.renown`; never a
# `git status` assertion (r4 §0.2).
set -euo pipefail

ROOT="$(git rev-parse --show-toplevel)"
cd "$ROOT"

fail() { echo "✗ $1" >&2; exit 1; }
ok() { echo "  ✓ $1"; }

command -v bun >/dev/null 2>&1 || fail "bun not found on PATH"
command -v node >/dev/null 2>&1 || fail "node not found on PATH"

echo "Soverain program check-in — renown-demo (r4 §3.4)"
echo "repo root: $ROOT"

ROUTER="$ROOT/packages/renown-index/src/cli.ts"
HARNESS="$ROOT/conformance/renown-e2e/harness.ts"
renown() { bun run --silent "$ROUTER" "$@"; }

# ─── 1. wiring ────────────────────────────────────────────────────────────

echo
echo "== 1. wiring =="

LINK_RITUAL='mkdir -p packages/renown-index/node_modules/@soverain
for p in renown-profiles-code renown-algebra renown-identity renown-calibrate renown-embed renown-lsp renown-mcp; do
  ln -sfn ../../../$p "packages/renown-index/node_modules/@soverain/$p"
done'

for p in renown-profiles-code renown-algebra renown-identity renown-calibrate renown-embed renown-lsp renown-mcp; do
  link="$ROOT/packages/renown-index/node_modules/@soverain/$p"
  if [ ! -e "$link" ]; then
    echo "✗ delegation link missing: packages/renown-index/node_modules/@soverain/$p" >&2
    echo "  run this ritual from the repo root, then re-run the demo:" >&2
    echo "$LINK_RITUAL" >&2
    exit 1
  fi
  target="$(cd "$link" 2>/dev/null && pwd)" || {
    echo "✗ delegation link does not resolve: packages/renown-index/node_modules/@soverain/$p" >&2
    echo "  run this ritual from the repo root, then re-run the demo:" >&2
    echo "$LINK_RITUAL" >&2
    exit 1
  }
  [ -d "$target" ] || {
    echo "✗ delegation link target is not a directory: packages/renown-index/node_modules/@soverain/$p" >&2
    echo "  run this ritual from the repo root, then re-run the demo:" >&2
    echo "$LINK_RITUAL" >&2
    exit 1
  }
  ok "packages/renown-index/node_modules/@soverain/$p -> $target"
done

for f in "$ROUTER" \
         "$HARNESS" \
         conformance/fixtures/renown-e2e/corpus/stage-1/renown-registry.json \
         conformance/fixtures/renown-e2e/corpus/stage-2/entities/e_quay-crane.rn \
         conformance/fixtures/renown-e2e/adopt/collisions.md \
         conformance/fixtures/renown-e2e/judge/binds-contexts.json \
         conformance/fixtures/renown-e2e/demo-corpus-expected.json \
         renown/docs/identity-audit.json; do
  [ -s "$f" ] || fail "missing or empty: $f"
  ok "$f"
done
ok "bun $(bun --version)"

echo
echo "-- bunx tsc -b over the seven renown packages --"
bunx tsc -b \
  packages/renown-profiles-code \
  packages/renown-algebra \
  packages/renown-identity \
  packages/renown-calibrate \
  packages/renown-embed \
  packages/renown-lsp \
  packages/renown-mcp \
  || fail "bunx tsc -b over the seven renown packages failed"
ok "bunx tsc -b: the seven renown packages build clean"

# ─── 2. stage the corpus ──────────────────────────────────────────────────

echo
echo "== 2. stage the corpus (bun conformance/renown-e2e/harness.ts stage) =="

STAGE_JSON="$(bun "$HARNESS" stage)"
CORPUS_ROOT="$(node -e 'process.stdout.write(JSON.parse(process.argv[1]).root)' "$STAGE_JSON")"
CORPUS_HOME="$(node -e 'process.stdout.write(JSON.parse(process.argv[1]).home)' "$STAGE_JSON")"
[ -n "$CORPUS_ROOT" ] && [ -n "$CORPUS_HOME" ] || fail "harness.ts stage did not print a root/home pair"
export SOVERAIN_HOME="$CORPUS_HOME"

SCRATCH="$(mktemp -d)"
trap 'rm -rf "$CORPUS_ROOT" "$CORPUS_HOME" "$SCRATCH"' EXIT

STAGE2_SHA="$(git -C "$CORPUS_ROOT" rev-parse HEAD)"
STAGE1_SHA="$(git -C "$CORPUS_ROOT" rev-parse HEAD~1)"
echo "staged corpus root: $CORPUS_ROOT"
echo "staged corpus home: $CORPUS_HOME"
echo "stage-1 commit: $STAGE1_SHA"
echo "stage-2 commit: $STAGE2_SHA"

DATASET="$SCRATCH/dataset"
ADOPT_DIR="$SCRATCH/adopt"
mkdir -p "$ADOPT_DIR"
ADOPT_COPY="$ADOPT_DIR/collisions.md"
cp conformance/fixtures/renown-e2e/adopt/collisions.md "$ADOPT_COPY"
SEGMENTS_FILE="$SCRATCH/segments.json"
CODE_HOST="$CORPUS_ROOT/src/ship-estimate.ts"
JUDGE_FIXTURES="$ROOT/conformance/fixtures/renown-e2e/judge"

# ─── 3. drive the catalog — every §1.3 step, in order ─────────────────────

echo
echo "== 3. drive the §1.3 catalog =="

STEP_OUT="$SCRATCH/step-out"
mkdir -p "$STEP_OUT"

# run_step <id> <expected-exit> <argv...> — captures stdout to
# $STEP_OUT/<id>.json, asserts the pinned exit code exactly (r4 §4.2), echoes
# one ✓ line per step (r2-demo's `set +e` capture pattern for the
# expected-nonzero steps).
run_step() {
  local id="$1" expected="$2"
  shift 2
  set +e
  renown "$@" >"$STEP_OUT/$id.json" 2>"$STEP_OUT/$id.stderr"
  local actual=$?
  set -e
  if [ "$actual" -ne "$expected" ]; then
    echo "✗ step '$id' exited $actual, expected $expected" >&2
    tail -n 40 "$STEP_OUT/$id.stderr" >&2
    exit 1
  fi
  ok "$id (exit $actual)"
}

run_step index                 0 index "$CORPUS_ROOT" --profiles code --json
run_step query-written         0 query --written '^e_harbor-office' --root "$CORPUS_ROOT" --json
run_step ast-code              0 ast "$CODE_HOST" --json
run_step compile-map           0 compile "$CODE_HOST" --json
run_step adopt-scan            1 adopt "$ADOPT_COPY" --json
run_step export                0 export --out "$DATASET" --root "$CORPUS_ROOT" --json
run_step algebra-monotone      0 algebra 'scope(salience) & written(confidence)' --root "$CORPUS_ROOT" --json
run_step algebra-terminal      0 algebra 'all() \ scope(salience)' --root "$CORPUS_ROOT" --json
run_step entities-list         0 entities list --root "$CORPUS_ROOT" --json
run_step entities-refresh      0 entities refresh --root "$CORPUS_ROOT" --json
run_step entities-report       0 entities report --root "$CORPUS_ROOT" --json
run_step audit-preflight       1 entities audit --root "$CORPUS_ROOT" --json

PREFLIGHT_NOTE="$(node -e 'const j=JSON.parse(require("fs").readFileSync(process.argv[1],"utf8")); process.stdout.write(j.note ?? "")' "$STEP_OUT/audit-preflight.json")"
echo "  audit-preflight note: $PREFLIGHT_NOTE"

run_step judge-drift            0 judge e_quay-crane --kind edit-drift --provider recorded --fixtures "$JUDGE_FIXTURES" --root "$CORPUS_ROOT" --write --json
run_step reindex                0 index "$CORPUS_ROOT" --profiles code --json
run_step calibrate              1 calibrate --dimension confidence --outcome outcome --dataset "$DATASET" --root "$CORPUS_ROOT" --group-by judge --json

cp "$STEP_OUT/entities-report.json" "$SEGMENTS_FILE"
run_step report-segments        1 report calibration --dimension confidence --outcome outcome --dataset "$DATASET" --segments "$SEGMENTS_FILE" --root "$CORPUS_ROOT" --json
run_step pool                   0 pool --policy corroboration-sum --dataset "$DATASET" --root "$CORPUS_ROOT" --json
run_step review-queue           0 report review-queue --confidence-dimension confidence --salience-dimension salience --dataset "$DATASET" --root "$CORPUS_ROOT" --json

# Step 19 — the one REAL shell pipe in the program (r4-interfaces §2.7 step 19,
# amendment 10 D7 + amendment 14 A2). The suite form must write step 07's
# envelope to a file: `runRouter` spawns with stdin closed, so `--filter -`
# there reads EOF and reports `filtered: 0, results: []` at exit 0 — a step
# that proves nothing. A shell has real pipes, so the composition itself is
# driven here, once, where it can be: `algebra --json` writes straight into
# `similar --filter -`'s stdin — the pipeline r2-interfaces §4.3.4 pins and
# renown/docs/guide.md §5 describes in prose. `pipefail` is already set, so a
# failure on either side of the pipe surfaces as this step's exit code, and
# `filtered` is asserted NON-ZERO below: that assertion is what keeps the pipe
# non-vacuous, since an unread or empty stdin would also exit 0. Still one
# catalog step, still captured at $STEP_OUT/similar-hybrid.json.
set +e
renown algebra 'scope(salience) & written(confidence)' --root "$CORPUS_ROOT" --json \
    2>"$STEP_OUT/similar-hybrid.producer.stderr" \
  | renown similar --filter - 'dredging completes before the freeze' --root "$CORPUS_ROOT" --json \
    >"$STEP_OUT/similar-hybrid.json" 2>"$STEP_OUT/similar-hybrid.stderr"
SIMILAR_PIPE_STATUS=$?
set -e
if [ "$SIMILAR_PIPE_STATUS" -ne 0 ]; then
  echo "✗ step 'similar-hybrid' (algebra --json | similar --filter -) exited $SIMILAR_PIPE_STATUS, expected 0" >&2
  echo "  producer (algebra) stderr:" >&2
  tail -n 20 "$STEP_OUT/similar-hybrid.producer.stderr" >&2
  echo "  consumer (similar --filter -) stderr:" >&2
  tail -n 20 "$STEP_OUT/similar-hybrid.stderr" >&2
  exit 1
fi
ok "similar-hybrid (exit $SIMILAR_PIPE_STATUS, driven through a real shell pipe)"

FILTERED="$(node -e 'const j=JSON.parse(require("fs").readFileSync(process.argv[1],"utf8")); process.stdout.write(String(j.filtered))' "$STEP_OUT/similar-hybrid.json")"
RANKED="$(node -e 'const j=JSON.parse(require("fs").readFileSync(process.argv[1],"utf8")); process.stdout.write(String((j.results ?? []).length))' "$STEP_OUT/similar-hybrid.json")"
echo "  similar-hybrid: filtered=$FILTERED ranked=$RANKED"
case "$FILTERED" in
  ""|null|undefined|0) fail "the piped '--filter -' step reported filtered=$FILTERED — stdin carried no renown-algebra-result/1 envelope into similar, so the composition proved nothing" ;;
esac
[ "$RANKED" -ge 1 ] || fail "the piped '--filter -' step ranked no sequence — the prefilter admitted nothing"

run_step near-atoms             1 similar --near-atoms --root "$CORPUS_ROOT" --json
run_step expand                 0 query --written '^e_harbor-office' --expand-same-as 0.8 --root "$CORPUS_ROOT" --json

echo "✓ all 21 read-surface steps of the §1.3 catalog drove in order"

# ─── 4. write .renown/near-atoms.json into the staged corpus ──────────────

echo
echo "== 4. write .renown/near-atoms.json (the near-atoms step's own output) =="
mkdir -p "$CORPUS_ROOT/.renown"
cp "$STEP_OUT/near-atoms.json" "$CORPUS_ROOT/.renown/near-atoms.json"
ok ".renown/near-atoms.json staged"

# ─── 5. drive receipts (the two write-time channels) ───────────────────────

echo
echo "== 5. drive receipts (bun conformance/renown-e2e/harness.ts drive) =="
CHANNELS_JSON="$(bun "$HARNESS" drive "$CORPUS_ROOT" "$CORPUS_HOME")"
echo "$CHANNELS_JSON" > "$SCRATCH/channels.json"
LSP_COUNT="$(node -e 'process.stdout.write(String(JSON.parse(process.argv[1]).lsp))' "$CHANNELS_JSON")"
MCP_COUNT="$(node -e 'process.stdout.write(String(JSON.parse(process.argv[1]).mcp))' "$CHANNELS_JSON")"
echo "  lsp receipts: $LSP_COUNT"
echo "  mcp receipts: $MCP_COUNT"
[ "$LSP_COUNT" -ge 1 ] || fail "the lsp leg wrote no strict receipt lines"
[ "$MCP_COUNT" -ge 3 ] || fail "the mcp leg wrote fewer than 3 strict receipt lines"

# ─── 6. audit, informed — the claim condition, and the publication diff ────

echo
echo "== 6. entities audit --json (informed) =="
run_step audit-informed 1 entities audit --root "$CORPUS_ROOT" --json
RATE="$(node -e 'const j=JSON.parse(require("fs").readFileSync(process.argv[1],"utf8")); process.stdout.write(String(j.informedUseRate))' "$STEP_OUT/audit-informed.json")"
echo "  informed-use rate: $RATE"
case "$RATE" in
  ""|null) fail "audit-informed reported a null informedUseRate after both channels wrote receipts" ;;
esac

WRAP_SCRIPT="$SCRATCH/wrap-publication.ts"
cat > "$WRAP_SCRIPT" <<'TSEOF'
import { readFileSync, writeFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

const [rootArg, homeArg, auditFile, channelsFile, harnessPath, outFile] = process.argv.slice(2);
const { normalizeEnvelope } = await import(pathToFileURL(harnessPath).href);

const staged = { root: rootArg, home: homeArg, commits: { stage1: "", stage2: "" } };
const audit = JSON.parse(readFileSync(auditFile, "utf8"));
const channels = JSON.parse(readFileSync(channelsFile, "utf8"));
const normalizedAudit = normalizeEnvelope(audit, staged, []);

const CORPUS_LABEL = "conformance/fixtures/renown-e2e/corpus (staged per r4 §1.2)";
const GENERATOR_LABEL = "conformance/renown-e2e/final-sweep.test.ts";
const STRICT_WITHIN = "(handle, identity-class, informed use)";
const RESIDUALS = ["display-is-not-comprehension", "world-drift", "raw-uses", "measured-not-assumed"];
const REPO_CORPUS_REASON =
  "no receipts exist for the repository's own corpus; repo-level entities/ adoption is out of scope (D-gate decision pending) — the strong claim is NOT asserted for it";

function statementFor(rate) {
  return (
    `Versioned identity holds for this corpus as measured: strict within ${STRICT_WITHIN} at informed-use rate ${String(rate)}; ` +
    "graded, provenance-carrying, and never pooled across class boundaries; residuals per renown-implementation-plan §1.3."
  );
}

const rate = audit.informedUseRate;
const artifact = {
  schema: "renown-audit-publication/1",
  corpus: CORPUS_LABEL,
  generator: GENERATOR_LABEL,
  audit: normalizedAudit,
  channels,
  claim: {
    statement: statementFor(rate),
    scope: "demo-corpus",
    informedUseRate: rate,
    strictWithin: STRICT_WITHIN,
    residuals: RESIDUALS,
  },
  unsupported: [],
  repoCorpus: { informedUseRate: null, reason: REPO_CORPUS_REASON },
  review: { checkpoint: "C5", status: "queued" },
};

writeFileSync(outFile, `${JSON.stringify(artifact, null, 2)}\n`);
TSEOF

WRAPPED="$SCRATCH/identity-audit.regenerated.json"
bun run --silent "$WRAP_SCRIPT" "$CORPUS_ROOT" "$CORPUS_HOME" "$STEP_OUT/audit-informed.json" "$SCRATCH/channels.json" "$HARNESS" "$WRAPPED"

if ! diff -u "$ROOT/renown/docs/identity-audit.json" "$WRAPPED" >"$SCRATCH/publication.diff" 2>&1; then
  cat "$SCRATCH/publication.diff" >&2
  fail "the regenerated publication wrapper no longer byte-equals renown/docs/identity-audit.json"
fi
ok "the regenerated publication wrapper byte-equals renown/docs/identity-audit.json"

# ─── 7. the deep sweep ──────────────────────────────────────────────────────

echo
echo "== 7. the deep sweep =="
if [ "${RENOWN_DEMO_SHALLOW:-}" = "1" ]; then
  echo "  RENOWN_DEMO_SHALLOW=1 — skipping only the deep tier (never used at a gate)"
  bun test conformance/renown-e2e/final-sweep.test.ts
else
  RENOWN_SWEEP_DEEP=1 bun test conformance/renown-e2e/final-sweep.test.ts
fi
ok "final-sweep.test.ts green"

# ─── 8. docs claims ─────────────────────────────────────────────────────────

echo
echo "== 8. docs claims =="
bun test conformance/renown-e2e/doc-claims.test.ts
ok "doc-claims.test.ts green"

# ─── 9. node smoke ───────────────────────────────────────────────────────────

echo
echo "== 9. node smoke =="
node conformance/node-smoke-r4.mjs
ok "node-smoke-r4.mjs green"

# ─── 10. the pinned final line ───────────────────────────────────────────────

echo
echo "RENOWN CHECK-IN: PASS"
