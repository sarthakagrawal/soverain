#!/usr/bin/env bash
set -euo pipefail

stage="${1:-}"
job_id="${2:-}"
if [[ "$stage" != agent && "$stage" != verification ]]; then
  echo "finalize-run: stage must be agent or verification" >&2
  exit 64
fi
if [[ ! "$job_id" =~ ^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$ ]]; then
  echo "finalize-run: invalid job identifier" >&2
  exit 64
fi
job_root="$(realpath -- "/var/lib/soverain-build/jobs/$job_id")"
[[ "$job_root" == /var/lib/soverain-build/jobs/* ]] || { echo "job escaped containment" >&2; exit 65; }

request="$job_root/request.json"
if [[ "$stage" == agent ]]; then
  result="$job_root/agent-result.json"
  result_tmp="$job_root/.agent-result.json.tmp"
else
  result="$job_root/result.json"
  result_tmp="$job_root/.result.json.tmp"
fi
completed_at="$(date -u +%Y-%m-%dT%H:%M:%SZ)"

jq \
  --arg completedAt "$completed_at" \
  --arg serviceResult "${SERVICE_RESULT:-unknown}" \
  --arg exitCode "${EXIT_CODE:-unknown}" \
  --arg exitStatus "${EXIT_STATUS:-unknown}" \
  --arg stage "$stage" \
  '. + {completedAt: $completedAt, stage: $stage, serviceResult: $serviceResult, exitCode: $exitCode, exitStatus: $exitStatus, passed: ($serviceResult == "success" and $exitStatus == "0")}' \
  "$request" >"$result_tmp"
chown root:soverain-agent "$result_tmp"
chmod 0640 "$result_tmp"
mv -f -- "$result_tmp" "$result"
