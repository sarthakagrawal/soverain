#!/usr/bin/env bash
set -euo pipefail

# --check MODE: validate a named agent's ChatGPT auth cache and exit, without
# exec'ing anything. This lets the per-agent units run their ExecStart WITHOUT the
# `+` prefix, so the unit's namespace sandbox actually applies to the agent.
# (Verified on this host 2026-09-08: a `+`-prefixed ExecStart bypasses
# ProtectSystem=, ReadWritePaths= and InaccessiblePaths= entirely -- it read
# /srv/soverain2 as root despite InaccessiblePaths=/srv/soverain2. Every
# confinement directive on the shared soverain-codex-build@ unit is inert for
# that reason. Per-agent home isolation would be theatre under the same shape.)
if [[ "${1:-}" == "--check" ]]; then
  agent_home="${2:-}"
  check_job="${3:-}"
  [[ "$(id -u)" -eq 0 ]] || { echo "account-broker --check: root is required" >&2; exit 64; }
  [[ "$agent_home" =~ ^/var/lib/soverain-build/codex-homes/[a-z][a-z0-9-]{0,31}$ ]] \
    || { echo "account-broker --check: agent home must be a named roster home" >&2; exit 64; }
  [[ "$check_job" =~ ^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$ ]] \
    || { echo "account-broker --check: one validated job identifier is required" >&2; exit 64; }
  agent_auth="$agent_home/auth.json"
  [[ -f "$agent_auth" && ! -L "$agent_auth" ]] \
    || { echo "account-broker --check: $agent_auth is missing or a symlink" >&2; exit 65; }
  want_uid="$(id -u soverain-agent)"; want_gid="$(id -g soverain-agent)"
  read -r a_uid a_gid a_mode < <(stat -Lc '%u %g %a' "$agent_auth")
  [[ "$a_uid" == "$want_uid" && "$a_gid" == "$want_gid" && "$a_mode" == 600 ]] \
    || { echo "account-broker --check: $agent_auth must be an agent-owned 0600 regular file" >&2; exit 65; }
  read -r h_uid h_mode < <(stat -Lc '%u %a' "$agent_home")
  [[ "$h_uid" == "$want_uid" && "$h_mode" == 700 ]] \
    || { echo "account-broker --check: $agent_home must be an agent-owned 0700 directory" >&2; exit 65; }
  exit 0
fi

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
