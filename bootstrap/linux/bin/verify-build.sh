#!/usr/bin/env bash
set -euo pipefail

job_id="${1:-}"
if [[ ! "$job_id" =~ ^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$ ]]; then
  echo "verify-build: invalid job identifier" >&2
  exit 64
fi

candidate="/var/lib/soverain-build/candidates/$job_id"
job_root="/var/lib/soverain-build/jobs/$job_id"
candidate_real="$(realpath -- "$candidate")"
job_real="$(realpath -- "$job_root")"
[[ "$candidate_real" == /var/lib/soverain-build/candidates/* ]] || { echo "candidate escaped containment" >&2; exit 65; }
[[ "$job_real" == /var/lib/soverain-build/jobs/* ]] || { echo "job escaped containment" >&2; exit 65; }

export HOME=/tmp/soverain-verifier-home
export SOVERAIN_HOME=/tmp/soverain-verifier-state
export PATH=/usr/local/bin:/usr/bin:/bin
export CARGO_HOME=/var/lib/soverain-build/cargo-home
export CARGO_TARGET_DIR=/tmp/soverain-cargo-target
unset ANTHROPIC_API_KEY AWS_ACCESS_KEY_ID AWS_SECRET_ACCESS_KEY AZURE_OPENAI_API_KEY \
  CODEX_API_KEY GEMINI_API_KEY GOOGLE_API_KEY OPENAI_API_KEY OPENROUTER_API_KEY

out="$job_real/output"

/usr/local/libexec/soverain-build/check-agent-diff "$job_id" \
  >"$out/policy-verification.log" 2>&1

cd "$candidate_real"

# ---------------------------------------------------------------- TypeScript
timeout 3600 ./node_modules/.bin/tsc -b --force >"$out/typescript-build.log" 2>&1

# --------------------------------------------------------------------- Rust
# The gate compiled no Rust until 2026-09-08, so the two wall jobs (W3 launcher,
# W4 harkd -- 11 and 15 changed files) were structurally unverifiable: a
# TypeScript suite is blind to them. Every crate here is dependency-free apart
# from libc, which is pre-seeded in CARGO_HOME, so --offline holds under the
# unit's PrivateNetwork=yes.
: >"$out/cargo.log"
cargo_status=0
while IFS= read -r manifest; do
  crate_dir="$(dirname "$manifest")"
  {
    echo "=== cargo build --offline --locked ($crate_dir) ==="
    timeout 1800 cargo build --offline --locked --manifest-path "$manifest" 2>&1 || echo "BUILD-FAILED $crate_dir"
    echo "=== cargo test --offline --locked ($crate_dir) ==="
    timeout 1800 cargo test --offline --locked --manifest-path "$manifest" 2>&1 || echo "TEST-FAILED $crate_dir"
  } >>"$out/cargo.log"
done < <(find packages -mindepth 3 -maxdepth 5 -name Cargo.toml -not -path '*/target/*' -not -path '*/node_modules/*' | sort)
if grep -qE '^(BUILD|TEST)-FAILED ' "$out/cargo.log"; then cargo_status=1; fi

# ------------------------------------------------------------------ Bun, SHARDED
# One `bun test` over the whole repository is not survivable in this sandbox.
# Measured 2026-09-08 in the real verifier: the combined run goes 229 MB / 6
# processes at t=15s to 5230 MB / 528 processes at t=30s -- eleven further tests
# executed -- then pins whatever memory ceiling exists with test progress frozen
# at 627 processes. That process explosion, not any working set, produced all
# twelve historical OOM kills and every censored 7.1 GB reading.
#
# It is an interaction of the whole-suite run only: three suites re-execute other
# suites as child `bun test` processes (conformance/renown-e2e/final-sweep.ts,
# .../vscode-doc-claims.test.ts, packages/harkness-native/test/staging-assembly.
# test.ts), and each of them runs clean on its own. Sharding by top-level group
# keeps every child spawn inside one small parent and never explodes; it also
# gives per-shard attribution, which one combined log never could.
: >"$out/bun-test.log"
bun_status=0
total_pass=0; total_fail=0
for shard in $(find . -maxdepth 1 -mindepth 1 -type d -not -name 'node_modules' -not -name '.*' -printf '%f\n' | sort); do
  find "$shard" -name '*.test.ts' -not -path '*/node_modules/*' -print -quit | grep -q . || continue
  shard_log="$out/bun-test-$shard.log"
  timeout 3600 bun test "$shard" --max-concurrency 1 --timeout 120000 >"$shard_log" 2>&1 || bun_status=1
  p=$( { grep -oE '^ [0-9]+ pass' "$shard_log" || true; } | tail -1 | tr -dc 0-9 ); p=${p:-0}
  f=$( { grep -oE '^ [0-9]+ fail' "$shard_log" || true; } | tail -1 | tr -dc 0-9 ); f=${f:-0}
  total_pass=$((total_pass + p)); total_fail=$((total_fail + f))
  { echo "########## shard: $shard  (pass=$p fail=$f)"; cat "$shard_log"; } >>"$out/bun-test.log"
done
printf '\n %d pass\n %d fail\n' "$total_pass" "$total_fail" >>"$out/bun-test.log"

# ---------------------------------------------------------------- Node smoke
: >"$out/node-smoke.log"
smoke_status=0
while IFS= read -r smoke_test; do
  timeout 600 node "$smoke_test" >>"$out/node-smoke.log" 2>&1 || { smoke_status=1; echo "SMOKE-FAILED $smoke_test" >>"$out/node-smoke.log"; }
done < <(find conformance -maxdepth 1 -type f -name 'node-smoke*.mjs' -print | sort)

policy_status=0
/usr/local/libexec/soverain-build/check-agent-diff "$job_id" \
  >>"$out/policy-verification.log" 2>&1 || policy_status=1

baseline="$(jq -er .candidateBaselineCommit "$job_real/request.json")"
git diff --binary --no-ext-diff "$baseline" -- >"$out/working-tree.patch" 2>/dev/null || true
git status --short --untracked-files=all >"$out/git-status.txt" 2>/dev/null || true

if (( bun_status != 0 || cargo_status != 0 || smoke_status != 0 || policy_status != 0 || total_fail > 0 )); then
  echo "FAIL deterministic verifier: bun ${total_pass} pass / ${total_fail} fail (sharded), cargo=${cargo_status}, smoke=${smoke_status}, policy=${policy_status}" \
    >"$out/verification-summary.txt"
  exit 1
fi
echo "PASS deterministic verifier: sharded Bun suite (${total_pass} pass), TypeScript composite build, Rust crates, and Node source-dist smoke tests" \
  >"$out/verification-summary.txt"
