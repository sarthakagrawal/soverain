#!/usr/bin/env bash
set -euo pipefail

if [[ "$(uname -s)" != "Linux" || "$(id -u)" -ne 0 ]]; then
  echo "run as root on Linux" >&2
  exit 64
fi

wait_for_result=false
prompt_source="/usr/local/share/soverain-build/prompts/build.md"
requested_job=""
while [[ $# -gt 0 ]]; do
  case "$1" in
    --wait) wait_for_result=true; shift ;;
    --prompt) [[ $# -ge 2 ]] || { echo "--prompt requires a file" >&2; exit 64; }; prompt_source="$2"; shift 2 ;;
    --job) [[ $# -ge 2 ]] || { echo "--job requires an identifier" >&2; exit 64; }; requested_job="$2"; shift 2 ;;
    *) echo "usage: soverain-build-submit [--wait] [--prompt FILE] [--job ID]" >&2; exit 64 ;;
  esac
done
cd /

# shellcheck disable=SC1091
source /etc/soverain-build/versions.env
[[ "$CODEX_MODEL" == gpt-5.6-sol ]] || { echo "installed model policy is not Codex 5.6 Sol" >&2; exit 65; }

authority="$(realpath -- /srv/soverain2)"
[[ "$authority" == /srv/soverain2 ]] || { echo "authority must resolve to /srv/soverain2" >&2; exit 65; }
[[ -f "$authority/AGENTS.md" && -d "$authority/.git" ]] || { echo "authority is not a complete Git checkout" >&2; exit 65; }
if GIT_OPTIONAL_LOCKS=0 git -C "$authority" status --porcelain=v1 --untracked-files=all | grep -q .; then
  echo "active authority is dirty; refusing to create a candidate" >&2
  exit 65
fi

host_audit=/var/lib/soverain-build/host-audit.json
/usr/local/sbin/soverain-host-audit \
  --authority "$authority" \
  --auth-source /var/lib/soverain-build/codex-home/auth.json \
  --phase pre-build \
  --output "$host_audit"
host_audit_digest="$(sha256sum "$host_audit" | awk '{print $1}')"

prompt_real="$(realpath -- "$prompt_source")"
[[ -f "$prompt_real" && ! -L "$prompt_source" ]] || { echo "prompt must be a regular non-symlink file" >&2; exit 65; }

authority_commit="$(git -C "$authority" rev-parse HEAD)"
authority_tree="$(git -C "$authority" rev-parse 'HEAD^{tree}')"
if [[ -n "$requested_job" ]]; then
  job_id="$requested_job"
else
  job_id="build-$(date -u +%Y%m%dT%H%M%SZ)-${authority_commit:0:12}"
fi
[[ "$job_id" =~ ^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$ ]] || { echo "invalid job identifier" >&2; exit 64; }

candidate="/var/lib/soverain-build/candidates/$job_id"
job_root="/var/lib/soverain-build/jobs/$job_id"
[[ ! -e "$candidate" && ! -e "$job_root" ]] || { echo "job already exists: $job_id" >&2; exit 65; }

candidate_tmp="/var/lib/soverain-build/candidates/.new-$job_id"
job_tmp="/var/lib/soverain-build/jobs/.new-$job_id"
[[ ! -e "$candidate_tmp" && ! -e "$job_tmp" ]] || { echo "temporary job path already exists" >&2; exit 65; }
cleanup() {
  if [[ -d "$candidate_tmp" ]]; then rm -rf -- "$candidate_tmp"; fi
  if [[ -d "$job_tmp" ]]; then rm -rf -- "$job_tmp"; fi
}
trap cleanup EXIT

install -d -o soverain-agent -g soverain-agent -m 0700 "$candidate_tmp"
git -C "$authority" archive --format=tar HEAD | tar -C "$candidate_tmp" -xf -
chown -R soverain-agent:soverain-agent "$candidate_tmp"

agent_env=(env -i HOME=/var/lib/soverain-build/agent-home PATH=/usr/local/bin:/usr/bin:/bin)
runuser -u soverain-agent -- "${agent_env[@]}" git -C "$candidate_tmp" init --quiet
runuser -u soverain-agent -- "${agent_env[@]}" git -C "$candidate_tmp" config user.name "Soverain candidate snapshot"
runuser -u soverain-agent -- "${agent_env[@]}" git -C "$candidate_tmp" config user.email "candidate@localhost.invalid"
runuser -u soverain-agent -- "${agent_env[@]}" git -C "$candidate_tmp" add -A
runuser -u soverain-agent -- "${agent_env[@]}" \
  GIT_AUTHOR_DATE=2000-01-01T00:00:00Z GIT_COMMITTER_DATE=2000-01-01T00:00:00Z \
  git -C "$candidate_tmp" commit --quiet -m "ephemeral authority snapshot $authority_commit"
candidate_baseline="$(runuser -u soverain-agent -- "${agent_env[@]}" git -C "$candidate_tmp" rev-parse HEAD)"
if [[ -n "$(runuser -u soverain-agent -- "${agent_env[@]}" git -C "$candidate_tmp" remote)" ]]; then
  echo "candidate unexpectedly contains a Git remote" >&2
  exit 65
fi

# Dependency resolution is a deterministic setup process, not an AI process.
# Lifecycle scripts are forbidden. The explicit hoisted linker is required
# because the repository's conformance router discovers all canonical workspace
# packages from the root installation; Bun 1.3 otherwise isolates undeclared
# optional verb providers inside their direct consumers.
runuser -u soverain-agent -- "${agent_env[@]}" \
  bun install --cwd "$candidate_tmp" --frozen-lockfile --ignore-scripts --linker hoisted

install -d -o root -g soverain-agent -m 0750 "$job_tmp"
install -d -o soverain-agent -g soverain-agent -m 0700 "$job_tmp/output"
install -o root -g soverain-agent -m 0640 "$prompt_real" "$job_tmp/prompt.md"

codex_version="$(/usr/local/bin/codex --version | awk '{print $NF}')"
[[ "$codex_version" == "$CODEX_CLI_VERSION" ]] || { echo "Codex CLI version drift" >&2; exit 70; }
codex_tree_digest="$(find /opt/soverain-toolchain/npm-global/lib/node_modules/@openai/codex -type f -print0 | sort -z | xargs -0 sha256sum | sha256sum | awk '{print $1}')"
prompt_digest="$(sha256sum "$job_tmp/prompt.md" | awk '{print $1}')"
created_at="$(date -u +%Y-%m-%dT%H:%M:%SZ)"

jq -n \
  --arg jobId "$job_id" \
  --arg authorityCommit "$authority_commit" \
  --arg authorityTree "$authority_tree" \
  --arg candidateBaselineCommit "$candidate_baseline" \
  --arg model "$CODEX_MODEL" \
  --arg reasoningEffort "$CODEX_REASONING_EFFORT" \
  --arg codexCliVersion "$codex_version" \
  --arg codexTreeDigest "$codex_tree_digest" \
  --arg promptDigest "$prompt_digest" \
  --arg authMode "chatgpt-account" \
  --arg hostAuditDigest "$host_audit_digest" \
  --arg createdAt "$created_at" \
  '{schemaVersion: 1, jobId: $jobId, authorityCommit: $authorityCommit, authorityTree: $authorityTree, candidateBaselineCommit: $candidateBaselineCommit,
    model: $model, reasoningEffort: $reasoningEffort, codexCliVersion: $codexCliVersion, codexTreeDigest: $codexTreeDigest,
    promptDigest: $promptDigest, authMode: $authMode, hostAuditDigest: $hostAuditDigest, createdAt: $createdAt}' \
  >"$job_tmp/request.json"
chmod 0640 "$job_tmp/request.json"
chown root:soverain-agent "$job_tmp/request.json"

mv -- "$candidate_tmp" "$candidate"
mv -- "$job_tmp" "$job_root"
trap - EXIT

if $wait_for_result; then
  if ! systemctl start "soverain-build-job@$job_id.service"; then
    echo "Codex build job failed: $job_id" >&2
    [[ -f "$job_root/result.json" ]] && jq . "$job_root/result.json" >&2
    [[ ! -f "$job_root/result.json" && -f "$job_root/agent-result.json" ]] && jq . "$job_root/agent-result.json" >&2
    exit 1
  fi
  jq . "$job_root/result.json"
else
  systemctl start --no-block "soverain-build-job@$job_id.service"
  echo "$job_id"
fi
