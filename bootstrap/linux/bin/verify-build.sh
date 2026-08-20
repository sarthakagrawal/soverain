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
unset ANTHROPIC_API_KEY AWS_ACCESS_KEY_ID AWS_SECRET_ACCESS_KEY AZURE_OPENAI_API_KEY \
  CODEX_API_KEY GEMINI_API_KEY GOOGLE_API_KEY OPENAI_API_KEY OPENROUTER_API_KEY

/usr/local/libexec/soverain-build/check-agent-diff "$job_id" \
  >"$job_real/output/policy-verification.log" 2>&1

cd "$candidate_real"
timeout 3600 ./node_modules/.bin/tsc -b --force >"$job_real/output/typescript-build.log" 2>&1
timeout 7200 bun test --max-concurrency 1 --timeout 120000 >"$job_real/output/bun-test.log" 2>&1
: >"$job_real/output/node-smoke.log"
while IFS= read -r smoke_test; do
  timeout 600 node "$smoke_test" >>"$job_real/output/node-smoke.log" 2>&1
done < <(find conformance -maxdepth 1 -type f -name 'node-smoke*.mjs' -print | sort)

/usr/local/libexec/soverain-build/check-agent-diff "$job_id" \
  >>"$job_real/output/policy-verification.log" 2>&1

baseline="$(jq -er .candidateBaselineCommit "$job_real/request.json")"
git diff --binary --no-ext-diff "$baseline" -- >"$job_real/output/working-tree.patch"
git status --short --untracked-files=all >"$job_real/output/git-status.txt"
echo "PASS deterministic verifier: Bun suite, TypeScript composite build, and Node source-dist smoke tests" \
  >"$job_real/output/verification-summary.txt"
