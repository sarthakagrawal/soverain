#!/usr/bin/env bash
set -euo pipefail

job_id="${1:-}"
if [[ "$(id -u)" -ne 0 || ! "$job_id" =~ ^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$ ]]; then
  echo "account-broker: root and one validated job identifier are required" >&2
  exit 64
fi

auth_cache=/var/lib/soverain-build/codex-home/auth.json
[[ -f "$auth_cache" && ! -L "$auth_cache" ]] || { echo "ChatGPT account cache is missing" >&2; exit 65; }
agent_uid="$(id -u soverain-agent)"
agent_gid="$(id -g soverain-agent)"
read -r auth_uid auth_gid auth_mode < <(stat -Lc '%u %g %a' "$auth_cache")
[[ "$auth_uid" == "$agent_uid" && "$auth_gid" == "$agent_gid" && "$auth_mode" == 600 ]] || {
  echo "ChatGPT account cache must be an agent-owned 0600 regular file" >&2
  exit 65
}

# The system service invokes this root-owned broker with the `+` executable
# prefix. setpriv then makes the identity boundary explicit and irreversible
# before the fixed-argument native launcher starts Codex.
exec setpriv \
  --reuid=soverain-agent \
  --regid=soverain-agent \
  --clear-groups \
  --bounding-set=-all \
  --inh-caps=-all \
  --ambient-caps=-all \
  --no-new-privs \
  /usr/local/libexec/soverain-build/launch-codex "$job_id"
