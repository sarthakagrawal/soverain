#!/usr/bin/env bash
set -euo pipefail

job_id="${1:-}"
if [[ ! "$job_id" =~ ^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$ ]]; then
  echo "orchestrate: invalid job identifier" >&2
  exit 64
fi
job_root="$(realpath -- "/var/lib/soverain-build/jobs/$job_id")"
[[ "$job_root" == /var/lib/soverain-build/jobs/* ]] || { echo "job escaped containment" >&2; exit 65; }

if ! systemctl start "soverain-codex-build@$job_id.service"; then
  if [[ -f "$job_root/agent-result.json" ]]; then
    jq '. + {stage: "agent", passed: false}' "$job_root/agent-result.json" >"$job_root/.result.json.tmp"
    chmod 0640 "$job_root/.result.json.tmp"
    chown root:soverain-agent "$job_root/.result.json.tmp"
    mv -f -- "$job_root/.result.json.tmp" "$job_root/result.json"
  fi
  exit 1
fi

systemctl start "soverain-build-verify@$job_id.service"
