#!/usr/bin/env bash
# M4 check-in demo — the dev_plan M4 demo line, end to end:
#
#   1. two scratch repos, seeded with identical content
#   2. `writ desk create readmes --pattern '**/README.md'`
#   3. ONE `writ commit` landing that desk in BOTH repos under the same writId
#   4. `bunx tsc` typechecks the generated `writ/desks.ts` module
#   5. the desk's snapshot digest printed from each repo, and equal
#
# Plus the node-consumes-dist smoke of ADR-0005 §3 (conformance/node-smoke-m4.mjs;
# architecture.rn §4 addendum 6 freezes the M1 smoke, so M4 has its own).
#
# Why the digests can be compared at all: `DeskSnapshot.digest` covers the
# schema, the desk, its definition digest, the tree and the members — and
# nothing about the commit, the clock or where the repo sits on disk (m4 §3.3).
# Two repos holding the same tree therefore hold the same desk, which is the M4
# acceptance criterion stated as one line of output.
#
# Why each repo starts with a *different* desk store: a cross-repo landing is
# refused if nothing changes in a repo, and it lands the union of the targets'
# stores (m4 §5.1). Seeding repo A with `readmes` and repo B with `sources`
# exercises that union and leaves both repos with genuinely new bytes to commit.
#
# Stock system git (≥ 2.39), no network. Apart from `dist/` produced by `tsc -b`
# and a fresh `mktemp -d` scratch area, strictly read-only over the repo: no
# writes into the working tree, no git mutations of the development repo (m4 §9.1).
set -euo pipefail

# Resolve the repo from this script rather than from `git rev-parse`: git
# exports an absolute GIT_DIR to its hooks, and everything below addresses
# scratch repositories by `-C`. The same reason the variables go next.
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
unset GIT_DIR GIT_WORK_TREE GIT_INDEX_FILE GIT_OBJECT_DIRECTORY \
      GIT_ALTERNATE_OBJECT_DIRECTORIES GIT_CEILING_DIRECTORIES \
      GIT_AUTHOR_NAME GIT_AUTHOR_EMAIL GIT_AUTHOR_DATE \
      GIT_COMMITTER_NAME GIT_COMMITTER_EMAIL GIT_COMMITTER_DATE || true
cd "$ROOT"

fail() { echo "✗ $1" >&2; exit 1; }

[ "$#" -eq 0 ] || fail "m4-demo.sh takes no arguments (got: $*)"

SCRATCH=""
cleanup() { [ -n "$SCRATCH" ] && [ -d "$SCRATCH" ] && rm -rf "$SCRATCH"; return 0; }
trap cleanup EXIT

# The bin is wired through the root `writ` script (root package.json), which is
# the invocation dev_plan promises: `bun writ …`.
writ() { bun run --silent writ "$@"; }

# Scratch repos are seeded with plain system git under a pinned identity — the
# demo proves writ works over ordinary repositories, not over ones writ made.
seed() {
  local repo="$1"
  mkdir -p "$repo/docs" "$repo/src"
  printf '# demo\n'              > "$repo/README.md"
  printf '# nested\n'            > "$repo/docs/README.md"
  printf 'export const a = 1;\n' > "$repo/src/code.ts"
  git -C "$repo" init -q -b main
  git -C "$repo" add -A
  git -C "$repo" -c user.name=demo -c user.email=demo@soverain.invalid \
      -c commit.gpgsign=false commit -q -m "seed"
}

# The writId out of a landed commit's Writ-Meta trailer (m4 §2.2).
writ_id_of() {
  git -C "$1" log -1 --format=%B | sed -n 's/.*"writId":"\([0-9a-f]*\)".*/\1/p'
}

# `writ desk snapshot` text output is `<desk> <digest> (tree …, N members)`.
digest_of() {
  writ desk snapshot "$2" --root "$1" | head -n 1 | awk '{ print $2 }'
}

echo "Soverain M4 check-in — writ-core"
echo "repo root: $ROOT"

echo
echo "== 0. wiring =="
for f in packages/writ-core/src/cli.ts packages/writ-core/src/index.ts \
         conformance/writ/desk-invariants.ts conformance/node-smoke-m4.mjs; do
  [ -s "$f" ] || fail "missing or empty: $f"
  echo "  ✓ $f"
done
command -v bun >/dev/null 2>&1 || fail "bun not found on PATH"
command -v git >/dev/null 2>&1 || fail "git not found on PATH"
echo "✓ bun $(bun --version) · $(git --version)"

echo
echo "== 0.5 build (tsc -b over packages/writ-core) =="
bunx tsc -b packages/writ-core || fail "bunx tsc -b packages/writ-core failed; dist is not buildable"
[ -s packages/writ-core/dist/index.js ] || fail "the build produced no packages/writ-core/dist/index.js"
echo "✓ bunx tsc -b packages/writ-core exited 0"

SCRATCH="$(mktemp -d "${TMPDIR:-/tmp}/soverain-m4-demo-XXXXXX")"
A="$SCRATCH/repo-a"
B="$SCRATCH/repo-b"

echo
echo "== 1. two scratch repos with identical content =="
seed "$A"
seed "$B"
echo "  ✓ $A"
echo "  ✓ $B"

echo
echo "== 2. writ desk create =="
writ desk create readmes --pattern '**/README.md' --root "$A" \
  || fail "writ desk create readmes failed in $A"
# The second repo starts from a different desk so the landing has union work to
# do and genuinely new bytes to commit in both repos (m4 §5.1, §5 pin 4).
writ desk create sources --pattern '**/*.ts' --root "$B" \
  || fail "writ desk create sources failed in $B"

echo
echo "== 3. one writ commit lands the desk in BOTH repos =="
writ commit --desk readmes --repos "$A,$B" -m "land the readmes desk" --root "$A" \
  || fail "writ commit did not land completely across both repos"

WRIT_ID_A="$(writ_id_of "$A")"
WRIT_ID_B="$(writ_id_of "$B")"
[ -n "$WRIT_ID_A" ] || fail "no writId in the landing commit of $A"
echo "  repo-a writId: $WRIT_ID_A"
echo "  repo-b writId: $WRIT_ID_B"
[ "$WRIT_ID_A" = "$WRIT_ID_B" ] || fail "the two repos carry different writIds"
echo "✓ one writId across both repos: $WRIT_ID_A"

for repo in "$A" "$B"; do
  LANDED="$(git -C "$repo" show --name-only --format= HEAD | sort | tr '\n' ' ')"
  [ "$LANDED" = "writ/desks.json writ/desks.ts " ] \
    || fail "$repo landed '$LANDED' rather than exactly the two writ paths"
done
echo "✓ each landing commit stages exactly writ/desks.json and writ/desks.ts"

diff "$A/writ/desks.json" "$B/writ/desks.json" >/dev/null \
  || fail "the landed desk stores are not byte-identical"
diff "$A/writ/desks.ts" "$B/writ/desks.ts" >/dev/null \
  || fail "the generated modules are not byte-identical"
echo "✓ the landed store and generated module are byte-identical in both repos"

echo
echo "== 4. bunx tsc typechecks the generated module =="
cat > "$SCRATCH/tsconfig.json" <<EOF
{
  "compilerOptions": {
    "target": "ES2023",
    "lib": ["ES2023"],
    "module": "ESNext",
    "moduleResolution": "bundler",
    "strict": true,
    "noEmit": true,
    "skipLibCheck": true,
    "types": [],
    "paths": {
      "@soverain/writ-core": ["$ROOT/packages/writ-core/dist/index.d.ts"]
    }
  },
  "files": ["$A/writ/desks.ts"]
}
EOF
bunx tsc -p "$SCRATCH/tsconfig.json" || fail "the generated writ/desks.ts does not typecheck"
echo "✓ bunx tsc -p … typechecks $A/writ/desks.ts against the built writ-core types"

echo
echo "== 5. the desk's snapshot digest is the same in both repos =="
DIGEST_A="$(digest_of "$A" readmes)"
DIGEST_B="$(digest_of "$B" readmes)"
echo "  repo-a readmes digest: $DIGEST_A"
echo "  repo-b readmes digest: $DIGEST_B"
case "$DIGEST_A" in
  [0-9a-f]*) : ;;
  *) fail "repo-a digest is not lowercase sha256 hex: $DIGEST_A" ;;
esac
[ ${#DIGEST_A} -eq 64 ] || fail "repo-a digest is not 64 hex characters: $DIGEST_A"
[ "$DIGEST_A" = "$DIGEST_B" ] || fail "the same tree produced different snapshot digests"
echo "✓ equal digests across repos — the snapshot is of the tree, not of the history"

writ desk snapshot readmes --root "$A"

echo
echo "== 6. node smoke (ADR-0005 §3) =="
node conformance/node-smoke-m4.mjs || fail "conformance/node-smoke-m4.mjs failed"

echo
echo "M4 CHECK-IN: PASS"
