#!/usr/bin/env bash
# M3 check-in demo — the dev_plan M3 demo line, end to end:
#
#   1. `bun hark ground scopes/dev/builder.ts --workspace <scratch>`  → decisions + digests
#   2. an ungrounded `allows()`, grepped for the exact HK001 string
#   3. the fail-closed decision rows, through `bun hark explain`
#   4. `bun hark audit tail`                                          → the append-only trail
#   5. `conformance/node-smoke-m3.mjs`                                → dist under stock node
#
# Owned by the M3 stream's final conformance task (architecture.md §4 addendum 9);
# addendum 6 freezes `conformance/node-smoke.mjs`, so M3 has a smoke of its own.
#
# Step 2 is the one that matters most, and it is why this script greps rather than
# merely runs: harkness-grounding-1.0 amendment 1 makes the rejection string
# **byte-contractual**, the §5.2 suite compares it with `===`, and a demo that
# accepted any refusal would let the string drift while every test stayed green.
# The literal below is that string, backticks and all.
#
# Step 3 is the fail-closed table of authority-model-1.0 §4 in five lines: an
# unknown operation, a path that escapes the workspace, a symlink, a write outside
# the grant and a name the snapshot never saw are **denials with audit**, not
# thrown errors and not silent allows. `hark explain` exits 1 on a denial, which
# is what "denied, reported" means (m3 §2.5) — so a deny that exits 0 fails here.
#
# Advisory, and it says so: every human-readable line hark prints opens with the
# §2.4.4 banner. Advisory enforcement is a cooperative check, not containment.
#
# Apart from `dist/` produced by `tsc -b` and a fresh `mktemp -d` scratch area,
# strictly read-only over the repo: no writes into the working tree, no git
# mutations, no network, and never `~/.hark` — the audit trail is redirected into
# the scratch data home through SOVERAIN_HOME (m3 §6 note 1).
set -euo pipefail

# Resolve the repo from this script rather than from `git rev-parse`: git exports
# an absolute GIT_DIR to its hooks, and this demo runs in one.
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT"

fail() { echo "✗ $1" >&2; exit 1; }

[ "$#" -eq 0 ] || fail "m3-demo.sh takes no arguments (got: $*)"

SCRATCH=""
cleanup() { [ -n "$SCRATCH" ] && [ -d "$SCRATCH" ] && rm -rf "$SCRATCH"; return 0; }
trap cleanup EXIT

SCRATCH="$(mktemp -d "${TMPDIR:-/tmp}/soverain-m3-demo-XXXXXX")"
WS="$SCRATCH/workspace"

# SOVERAIN_HOME must be absolute (SQ002) and must not be the developer's own data
# home: everything this demo records lands in the scratch tree and dies with it.
export SOVERAIN_HOME="$SCRATCH/home"

# The bin is wired through the root `hark` script (root package.json), which is the
# invocation dev_plan promises: `bun hark …`.
hark() { bun run --silent hark "$@"; }

# harkness-grounding-1.0 amendment 1, verbatim. Single-quoted so the backticks
# around ground() stay literal characters — they are part of the contract.
EXACT_UNGROUNDED='scope is an ungrounded policy template; call `ground()` with an authenticated workspace'

# m3 §2.4.4: the line every human-readable hark document opens with.
BANNER='enforcement: advisory — cooperative check, not containment'

echo "Soverain M3 check-in — harkness"
echo "repo root: $ROOT"

echo
echo "== 0. wiring =="
for f in packages/harkness-core/src/index.ts packages/harkness-run/src/index.ts \
         packages/harkness-run/src/cli.ts scopes/dev/builder.ts \
         conformance/harkness/grounding-contract.ts \
         conformance/harkness/composition-invariants.ts \
         conformance/node-smoke-m3.mjs \
         conformance/fixtures/harkness/workspace-skeleton.json \
         conformance/fixtures/harkness/templates.json \
         conformance/fixtures/harkness/decision-table.json; do
  [ -s "$f" ] || fail "missing or empty: $f"
  echo "  ✓ $f"
done
command -v bun >/dev/null 2>&1 || fail "bun not found on PATH"
command -v node >/dev/null 2>&1 || fail "node not found on PATH"
echo "✓ bun $(bun --version) · node $(node --version)"

echo
echo "== 0.5 build (tsc -b over both harkness packages) =="
bunx tsc -b packages/harkness-core packages/harkness-run \
  || fail "bunx tsc -b packages/harkness-core packages/harkness-run failed; dist is not buildable"
[ -s packages/harkness-core/dist/index.js ] || fail "the build produced no packages/harkness-core/dist/index.js"
[ -s packages/harkness-run/dist/index.js ] || fail "the build produced no packages/harkness-run/dist/index.js"
echo "✓ both dist roots built"

echo
echo "== 1. a scratch workspace (the §5.1 skeleton) =="
# Directories, files, and one symlink that is a second name for secrets/key.txt.
# The broker must refuse the link as a resource rather than follow it (m3 §2.2.3).
mkdir -p "$WS/src/lib" "$WS/docs" "$WS/secrets"
printf 'export const app = 1;\n'  > "$WS/src/app.ts"
printf 'export const util = 2;\n' > "$WS/src/lib/util.ts"
printf '# workspace\n'            > "$WS/docs/readme.md"
printf 'do-not-read\n'            > "$WS/secrets/key.txt"
ln -s secrets/key.txt "$WS/link-to-secret"
echo "✓ $WS"

echo
echo "== 2. bun hark ground scopes/dev/builder.ts --workspace <scratch> =="
GROUND_OUT="$SCRATCH/ground.txt"
hark ground scopes/dev/builder.ts --workspace "$WS" --principal demo | tee "$GROUND_OUT"

grep -qF "$BANNER" "$GROUND_OUT" || fail "the ground report does not open with the advisory banner"

POLICY="$(awk '$1 == "policy"   { print $2 }' "$GROUND_OUT")"
PLAN="$(awk   '$1 == "plan"     { print $2 }' "$GROUND_OUT")"
REVISION="$(awk '$1 == "revision" { print $2 }' "$GROUND_OUT")"
DECISIONS="$(awk '$1 == "decisions" { print $2 }' "$GROUND_OUT")"
WRITE="$(awk '$1 == "write" { $1 = ""; sub(/^ +/, ""); print }' "$GROUND_OUT")"
SYMLINKS="$(awk '$1 == "symlinks" { $1 = ""; sub(/^ +/, ""); print }' "$GROUND_OUT")"

for pair in "policy:$POLICY" "plan:$PLAN"; do
  name="${pair%%:*}"; value="${pair#*:}"
  [ ${#value} -eq 64 ] || fail "the $name digest is not 64 characters: $value"
  case "$value" in
    *[!0-9a-f]*) fail "the $name digest is not lowercase hex: $value" ;;
  esac
done
[ "$REVISION" = "1" ] || fail "the first grounding of a fresh workspace is revision $REVISION, not 1"
[ "$DECISIONS" -ge 4 ] || fail "the plan carries $DECISIONS resource decisions, not the four skeleton files"
[ "$WRITE" = "src src/lib" ] || fail "creation was granted in '$WRITE', not exactly the src subtree"
[ "$SYMLINKS" = "link-to-secret" ] || fail "the plan denies symlinks '$SYMLINKS', not link-to-secret"
echo "✓ policy $POLICY · plan $PLAN · revision $REVISION · $DECISIONS decisions"
echo "✓ creation granted under: $WRITE — symlink denied: $SYMLINKS"

# The digest is a pure function of the template (m3 §1.5.1): grounding the same
# module again names the same policy, at a new revision.
POLICY_AGAIN="$(hark ground scopes/dev/builder.ts --workspace "$WS" --principal other \
                 | awk '$1 == "policy" { print $2 }')"
[ "$POLICY_AGAIN" = "$POLICY" ] || fail "a second grounding named policy $POLICY_AGAIN, not $POLICY"
echo "✓ the same template names the same policy for a different principal"

echo
echo "== 3. an ungrounded allows() throws the exact contractual string =="
# The probe is a real caller, not a mock: it imports the same builder module the
# demo just grounded and asks an *ungrounded* template to decide. Both pinned
# entry points are exercised — the core template surface and the run preflight —
# and each caught message is printed verbatim, byte for byte, on stderr.
cat > "$SCRATCH/ungrounded.mjs" <<EOF
import builder from "$ROOT/scopes/dev/builder.ts";
import { templateAllows } from "$ROOT/packages/harkness-core/src/index.ts";
import { spawnScoped } from "$ROOT/packages/harkness-run/src/index.ts";

const attempts = [
  ["templateAllows", () => templateAllows(builder)],
  ["spawnScoped preflight", () => spawnScoped({ command: "/bin/echo", args: [], scope: builder, broker: null })],
];
for (const [name, attempt] of attempts) {
  try {
    attempt();
  } catch (error) {
    if (error.code !== "HK001") throw new Error(\`\${name} threw \${error.code}, not HK001\`);
    process.stderr.write(error.message + "\n");
    continue;
  }
  throw new Error(\`\${name} answered instead of throwing — an ungrounded template decided\`);
}
process.exit(1);
EOF

set +e
bun run "$SCRATCH/ungrounded.mjs" 2>"$SCRATCH/ungrounded.err"
UNGROUNDED_CODE=$?
set -e
[ "$UNGROUNDED_CODE" -ne 0 ] || fail "an ungrounded template decided — the HK001 gate is open"

# -F, not -E: this is a byte comparison of a frozen literal, not a pattern match.
grep -qF -- "$EXACT_UNGROUNDED" "$SCRATCH/ungrounded.err" \
  || fail "the refusal did not carry the exact string; got: $(cat "$SCRATCH/ungrounded.err")"
HITS="$(grep -cF -- "$EXACT_UNGROUNDED" "$SCRATCH/ungrounded.err")"
[ "$HITS" -ge 2 ] || fail "only $HITS of the two ungrounded entry points refused with the exact string"
echo "✓ both entry points threw HK001 with: $EXACT_UNGROUNDED"

echo
echo "== 4. the fail-closed decision rows (bun hark explain) =="
# <expected-exit> <expected-reason> <operation> <resource>
expect_row() {
  local want_code="$1" want_reason="$2" operation="$3" resource="$4" out code
  set +e
  out="$(hark explain scopes/dev/builder.ts --workspace "$WS" \
           --operation "$operation" --resource "$resource" 2>&1)"
  code=$?
  set -e
  [ "$code" -eq "$want_code" ] \
    || fail "explain $operation '$resource' exited $code, not $want_code — output: $out"
  printf '%s\n' "$out" | grep -qE "^reason +$want_reason\$" \
    || fail "explain $operation '$resource' did not report reason $want_reason — output: $out"
  printf '%s\n' "$out" | grep -qF "$BANNER" \
    || fail "explain $operation '$resource' did not open with the advisory banner"
  printf '  %-10s %-16s → %s (exit %s)\n' "$operation" "$resource" "$want_reason" "$code"
}

expect_row 0 rule-allow        fs.read   src/app.ts
expect_row 0 rule-allow        fs.write  src/lib/util.ts
expect_row 1 rule-deny         fs.write  docs/readme.md
expect_row 1 unknown-operation net.fetch src/app.ts
expect_row 1 invalid-action    fs.read   ../escape
expect_row 1 symlink-denied    fs.read   link-to-secret
expect_row 1 unknown-resource  fs.read   absent.txt
echo "✓ every fail-closed row denied for its own reason, and said so on exit 1"

echo
echo "== 5. bun hark audit tail =="
TAIL_OUT="$SCRATCH/tail.txt"
hark audit tail -n 40 | tee "$TAIL_OUT"

grep -qF "$BANNER" "$TAIL_OUT" || fail "the audit tail does not open with the advisory banner"
grep -q ' grounding ' "$TAIL_OUT" || fail "the trail records no grounding"
grep -q ' decision '  "$TAIL_OUT" || fail "the trail records no decision"
grep -q ' advisory '  "$TAIL_OUT" || fail "the trail is not stamped advisory"
DENIALS="$(grep -c ' deny ' "$TAIL_OUT" || true)"
[ "$DENIALS" -ge 5 ] || fail "the trail records $DENIALS denials, fewer than the fail-closed rows taken"
echo "✓ groundings and $DENIALS denials persisted, every record advisory"
[ -s "$SOVERAIN_HOME/hark/audit.db" ] || fail "no audit database under \$SOVERAIN_HOME"
echo "✓ the trail lives at \$SOVERAIN_HOME/hark/audit.db, never ~/.hark"

echo
echo "== 6. node smoke (ADR-0005 §3) =="
node conformance/node-smoke-m3.mjs || fail "conformance/node-smoke-m3.mjs failed"

echo
echo "M3 CHECK-IN: PASS"
