#!/usr/bin/env bash
set -euo pipefail

if [[ "$(uname -s)" != Linux || "$(id -u)" -ne 0 ]]; then
  echo "soverain-host-audit must run as root on Linux" >&2
  exit 64
fi

authority=/srv/soverain2
auth_source=/root/.codex/auth.json
output=""
phase=manual
remediate=false
while [[ $# -gt 0 ]]; do
  case "$1" in
    --authority) [[ $# -ge 2 ]] || exit 64; authority="$2"; shift 2 ;;
    --auth-source) [[ $# -ge 2 ]] || exit 64; auth_source="$2"; shift 2 ;;
    --output) [[ $# -ge 2 ]] || exit 64; output="$2"; shift 2 ;;
    --phase) [[ $# -ge 2 ]] || exit 64; phase="$2"; shift 2 ;;
    --remediate) remediate=true; shift ;;
    *) echo "usage: soverain-host-audit [--authority PATH] [--auth-source FILE] [--output FILE] [--phase NAME] [--remediate]" >&2; exit 64 ;;
  esac
done

[[ "$phase" =~ ^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$ ]] || { echo "invalid audit phase" >&2; exit 64; }
for command in git getent jq runuser sha256sum stat ps ss systemctl find sort du; do
  command -v "$command" >/dev/null 2>&1 || { echo "missing audit dependency: $command" >&2; exit 69; }
done

audit_root=/var/lib/soverain-host-audit
quarantine_root="$audit_root/quarantine"
$remediate && install -d -o root -g root -m 0700 "$audit_root" "$quarantine_root"
if [[ -z "$output" ]]; then
  install -d -o root -g root -m 0700 "$audit_root/reports"
  output="$audit_root/reports/$(date -u +%Y%m%dT%H%M%SZ)-$phase.json"
fi
output_parent="$(dirname -- "$output")"
install -d -o root -g root -m 0700 "$output_parent"
[[ ! -L "$output" ]] || { echo "refusing symlink audit output" >&2; exit 65; }

declare -a blockers=()
declare -a warnings=()
declare -a remediations=()
add_blocker() { blockers+=("$1"); }
add_warning() { warnings+=("$1"); }
add_remediation() { remediations+=("$1"); }
json_args() { jq -cn --args '$ARGS.positional' -- "$@"; }
file_sha() { sha256sum -- "$1" | awk '{print $1}'; }
metadata_digest() {
  local path="$1"
  if [[ -e "$path" ]]; then
    find -P "$path" -xdev -maxdepth 2 -printf '%P|%y|%u|%g|%m|%s|%T@\n' 2>/dev/null \
      | LC_ALL=C sort | sha256sum | awk '{print $1}'
  else
    printf 'absent'
  fi
}
redact_remote() {
  printf '%s' "$1" | sed -E 's#(https?://)[^/@]+@#\1[redacted]@#; s#[?].*$##'
}

created_at="$(date -u +%Y-%m-%dT%H:%M:%SZ)"

# A contaminated temporary directory can silently break package signature
# verification and dropped-user commands. Inventory it explicitly and repair
# only its standard root ownership and sticky-world-writable mode.
tmp_directory=false
tmp_symlink=false
tmp_owner=""
tmp_group=""
tmp_mode=""
if [[ -L /tmp ]]; then
  tmp_symlink=true
  add_blocker "runtime temporary directory /tmp is a symlink"
elif [[ ! -d /tmp ]]; then
  add_blocker "runtime temporary directory /tmp is not a directory"
else
  tmp_directory=true
  read -r tmp_owner tmp_group tmp_mode < <(stat -Lc '%U %G %a' /tmp)
  if [[ "$tmp_owner" != root || "$tmp_group" != root || "$tmp_mode" != 1777 ]]; then
    if $remediate; then
      chown root:root /tmp
      chmod 1777 /tmp
      read -r tmp_owner tmp_group tmp_mode < <(stat -Lc '%U %G %a' /tmp)
      add_remediation "restored /tmp ownership and mode to root:root 1777"
    else
      add_blocker "runtime temporary directory /tmp is not root-owned mode 1777"
    fi
  fi
fi
cd /

# Authentication inspection is metadata-only except for Codex's own status
# command. The cache is never printed, parsed, copied into the report, or put
# into an environment variable.
auth_exists=false
auth_regular=false
auth_owner=""
auth_group=""
auth_mode=""
auth_digest=""
auth_status=invalid
auth_cli=""
if [[ -f "$auth_source" && ! -L "$auth_source" ]]; then
  auth_exists=true
  auth_regular=true
  read -r auth_uid auth_gid auth_mode < <(stat -Lc '%u %g %a' "$auth_source")
  auth_owner="$(stat -Lc '%U' "$auth_source")"
  auth_group="$(stat -Lc '%G' "$auth_source")"
  auth_digest="$(file_sha "$auth_source")"
  expected_uid=0
  expected_gid=0
  if [[ "$auth_source" == /var/lib/soverain-build/codex-home/auth.json ]] && id soverain-agent >/dev/null 2>&1; then
    expected_uid="$(id -u soverain-agent)"
    expected_gid="$(id -g soverain-agent)"
  fi
  if [[ "$auth_uid" != "$expected_uid" || "$auth_gid" != "$expected_gid" || "$auth_mode" != 600 ]]; then
    add_blocker "account authentication cache has the wrong owner or mode"
  else
    auth_cli="$(command -v codex 2>/dev/null || true)"
    if [[ -n "$auth_cli" ]]; then
      if [[ "$auth_source" == /var/lib/soverain-build/codex-home/auth.json ]]; then
        if runuser -u soverain-agent -- env -i CODEX_HOME="$(dirname -- "$auth_source")" \
            HOME=/var/lib/soverain-build/agent-home PATH=/usr/local/bin:/usr/bin:/bin \
            "$auth_cli" login status 2>&1 | grep -Fq 'Logged in using ChatGPT'; then
          auth_status=chatgpt-account
        fi
      elif env -i CODEX_HOME="$(dirname -- "$auth_source")" HOME=/root PATH=/usr/local/bin:/usr/bin:/bin \
          "$auth_cli" login status 2>&1 | grep -Fq 'Logged in using ChatGPT'; then
        auth_status=chatgpt-account
      fi
    fi
    [[ "$auth_status" == chatgpt-account ]] || add_blocker "codex login status did not confirm ChatGPT account authentication"
  fi
else
  add_blocker "account authentication cache is missing, non-regular, or a symlink"
fi

# The authority comparison always reaches the configured remote. Cached
# remote-tracking refs are deliberately absent from this decision.
authority_exists=false
authority_clean=false
authority_head=""
authority_tree=""
authority_branch=""
remote_name=origin
remote_url_redacted=""
remote_url_digest=""
remote_head=""
remote_query=failed
if [[ -d "$authority/.git" ]]; then
  authority_exists=true
  [[ -f "$authority/AGENTS.md" ]] || add_blocker "authority checkout is incomplete (AGENTS.md is missing)"
  authority_real="$(realpath -- "$authority")"
  if [[ "$authority_real" != "$authority" ]]; then
    add_blocker "authority path does not resolve to itself"
  fi
  authority_head="$(git -C "$authority" rev-parse HEAD 2>/dev/null || true)"
  authority_tree="$(git -C "$authority" rev-parse 'HEAD^{tree}' 2>/dev/null || true)"
  authority_branch="$(git -C "$authority" symbolic-ref --short -q HEAD 2>/dev/null || printf 'detached')"
  if [[ -z "$(GIT_OPTIONAL_LOCKS=0 git -C "$authority" status --porcelain=v1 --untracked-files=all 2>/dev/null)" ]]; then
    authority_clean=true
  else
    add_blocker "authority checkout is dirty"
  fi
  remote_url="$(git -C "$authority" remote get-url "$remote_name" 2>/dev/null || true)"
  if [[ -n "$remote_url" ]]; then
    remote_url_redacted="$(redact_remote "$remote_url")"
    remote_url_digest="$(printf '%s' "$remote_url" | sha256sum | awk '{print $1}')"
    remote_head="$(git -C "$authority" ls-remote --exit-code "$remote_name" refs/heads/main 2>/dev/null | awk 'NR == 1 {print $1}')"
    if [[ "$remote_head" =~ ^[0-9a-f]{40}$ ]]; then
      remote_query=ok
      [[ "$authority_head" == "$remote_head" ]] || add_blocker "authority HEAD differs from the directly queried remote main"
    else
      add_blocker "direct git ls-remote query failed"
    fi
  else
    add_blocker "authority origin remote is missing"
  fi
else
  add_blocker "authority Git checkout is missing"
fi

codex_binaries='[]'
while IFS= read -r binary; do
  [[ -n "$binary" ]] || continue
  resolved="$(realpath -- "$binary" 2>/dev/null || printf '%s' "$binary")"
  digest=""
  [[ -f "$resolved" ]] && digest="$(file_sha "$resolved")"
  version="$($binary --version 2>/dev/null | head -n 1 || true)"
  codex_binaries="$(jq -c --arg path "$binary" --arg resolved "$resolved" --arg digest "$digest" --arg version "$version" \
    '. + [{path: $path, resolvedPath: $resolved, sha256: $digest, version: $version}]' <<<"$codex_binaries")"
done < <({
  type -a -p codex 2>/dev/null || true
  find -L /usr/bin /usr/local/bin /opt /root/.local/bin /root/.npm \
    -maxdepth 8 -type f -name codex -perm /111 -print 2>/dev/null || true
} | LC_ALL=C sort -u)
codex_count="$(jq 'length' <<<"$codex_binaries")"
(( codex_count <= 1 )) || add_warning "multiple Codex command paths are installed"

declare -a legacy_processes=()
while read -r pid user comm; do
  [[ -n "${pid:-}" ]] || continue
  process_is_legacy=false
  if [[ "$user" == sov-* || "$comm" =~ ^(codex|claude|soverain-sol|soverain-fable|soverain-steward)$ ]]; then
    process_is_legacy=true
  elif [[ "$comm" =~ ^(node|bun|python|python3)$ && -r "/proc/$pid/cmdline" ]]; then
    # Inspect for legacy runtime markers, but never retain or emit arguments.
    command_line="$(tr '\0' ' ' <"/proc/$pid/cmdline" 2>/dev/null || true)"
    if [[ "$command_line" =~ (/srv/soverain|/root/soverain2).*(sol|fable|steward|agent|loop) ]]; then
      process_is_legacy=true
    fi
    unset command_line
  fi
  if $process_is_legacy; then
    legacy_processes+=("$pid|$user|$comm")
  fi
done < <(ps -eo pid=,user=,comm=)
(( ${#legacy_processes[@]} == 0 )) || add_blocker "a legacy or unbounded agent process is running"

declare -a legacy_units=()
declare -a active_legacy_units=()
declare -a reset_failed_units=()
while read -r unit _; do
  [[ "$unit" =~ ^soverain-(sol|fable|steward).*\.(service|timer)$ || "$unit" =~ ^soverain-verifier-runtime-fix-[A-Za-z0-9_.@-]+\.service$ ]] || continue
  load_state="$(systemctl show "$unit" -p LoadState --value 2>/dev/null || printf unknown)"
  active_state="$(systemctl is-active "$unit" 2>/dev/null || true)"
  enabled_state="$(systemctl is-enabled "$unit" 2>/dev/null || true)"
  legacy_units+=("$unit|$load_state|$active_state|$enabled_state")
  if [[ "$active_state" == active || "$active_state" == activating || "$active_state" == reloading ]]; then
    active_legacy_units+=("$unit")
    add_blocker "legacy unit is active: $unit"
    continue
  fi
  if [[ "$unit" =~ ^soverain-verifier-runtime-fix-.*\.service$ ]]; then
    if [[ "$active_state" == failed ]]; then
      reset_failed_units+=("$unit")
      if $remediate; then
        systemctl reset-failed "$unit"
        add_remediation "reset failed state for $unit"
      fi
    fi
    continue
  fi
  if $remediate; then
    systemctl disable --now "$unit" >/dev/null 2>&1 || true
    unit_path="/etc/systemd/system/$unit"
    install -d -o root -g root -m 0700 "$quarantine_root/systemd"
    if [[ -f "$unit_path" && ! -L "$unit_path" ]]; then
      unit_digest="$(file_sha "$unit_path")"
      backup="$quarantine_root/systemd/$unit.$unit_digest"
      mv -f -- "$unit_path" "$backup"
      chown root:root "$backup"
      chmod 0600 "$backup"
      ln -s /dev/null "$unit_path"
      add_remediation "quarantined and masked $unit ($unit_digest)"
    elif [[ "$(readlink "$unit_path" 2>/dev/null || true)" != /dev/null ]]; then
      systemctl mask "$unit" >/dev/null 2>&1 || true
      add_remediation "masked $unit"
    fi
    [[ "$(readlink "$unit_path" 2>/dev/null || true)" == /dev/null ]] || add_blocker "legacy unit could not be persistently masked: $unit"
  fi
done < <(systemctl list-unit-files --type=service,timer --no-legend --no-pager 2>/dev/null)
$remediate && systemctl daemon-reload

declare -a conflicting_active_units=()
while read -r unit _; do
  [[ "$unit" =~ ^soverain-.*\.(service|timer)$ ]] || continue
  conflicting_active_units+=("$unit")
  already_blocked=false
  for active_legacy_unit in "${active_legacy_units[@]}"; do
    [[ "$active_legacy_unit" == "$unit" ]] && already_blocked=true
  done
  if ! $already_blocked; then
    add_blocker "conflicting Soverain unit is active: $unit"
  fi
done < <(systemctl list-units --type=service,timer --state=active,activating,reloading --plain --no-legend --no-pager 2>/dev/null)

# Preserve the root ChatGPT cache, but neutralize the root-wide unrestricted
# configuration that could bypass the Fleet service boundary.
root_config=/root/.codex/config.toml
root_config_state=absent
root_config_digest=""
if [[ -L "$root_config" ]]; then
  root_config_state=unsafe-symlink
  add_blocker "root Codex configuration is a symlink"
elif [[ -f "$root_config" ]]; then
  root_config_digest="$(file_sha "$root_config")"
  root_config_state=present
  if grep -Eq 'sandbox_mode[[:space:]]*=[[:space:]]*"danger-full-access"|projects\."/"' "$root_config"; then
    root_config_state=unbounded
    if $remediate; then
      install -d -o root -g root -m 0700 "$quarantine_root/root-codex"
      backup="$quarantine_root/root-codex/config.toml.$root_config_digest"
      [[ -f "$backup" ]] || install -o root -g root -m 0600 "$root_config" "$backup"
      config_tmp="$(mktemp /root/.codex/.config.toml.XXXXXX)"
      printf '%s\n' \
        'approval_policy = "on-request"' \
        'sandbox_mode = "read-only"' \
        'check_for_update_on_startup = false' \
        >"$config_tmp"
      chown root:root "$config_tmp"
      chmod 0600 "$config_tmp"
      mv -f -- "$config_tmp" "$root_config"
      root_config_state=quarantined
      add_remediation "quarantined unbounded root Codex configuration ($root_config_digest); preserved auth.json"
    else
      add_blocker "root Codex configuration grants unbounded access outside Fleet"
    fi
  fi
fi

declare -a listeners=()
while IFS= read -r listener; do
  [[ -n "$listener" ]] && listeners+=("$listener")
done < <(ss -H -lntu 2>/dev/null | awk '{print $1 "|" $5}' | LC_ALL=C sort -u)

tmux_sessions=0
tmux_attached=0
if command -v tmux >/dev/null 2>&1; then
  tmux_inventory="$(tmux list-sessions -F '#{session_id}|#{session_attached}' 2>/dev/null || true)"
  tmux_sessions="$(awk 'NF {count += 1} END {print count + 0}' <<<"$tmux_inventory")"
  tmux_attached="$(awk -F'|' '$2 > 0 {count += 1} END {print count + 0}' <<<"$tmux_inventory")"
fi
mosh_processes="$(ps -eo comm= | awk '$1 ~ /^mosh/ {count += 1} END {print count + 0}')"

cron_digest="$(metadata_digest /etc/cron.d)"
cron_spool_digest="$(metadata_digest /var/spool/cron)"

legacy_identities='[]'
while IFS=: read -r name _ uid gid _ home shell; do
  if [[ "$name" == sov-* ]]; then
    legacy_identities="$(jq -c --arg name "$name" --argjson uid "$uid" --argjson gid "$gid" --arg home "$home" --arg shell "$shell" \
      '. + [{name: $name, uid: $uid, gid: $gid, home: $home, shell: $shell}]' <<<"$legacy_identities")"
  fi
done < <(getent passwd)

legacy_storage='[]'
for path in /root/soverain2 /srv/soverain /srv/soverain-remediation /srv/soverain-scratch /var/lib/soverain /etc/soverain /opt/soverain /opt/soverain-*; do
  [[ -e "$path" ]] || continue
  bytes="$(du -sb -- "$path" 2>/dev/null | awk '{print $1}' || printf 0)"
  digest="$(metadata_digest "$path")"
  legacy_storage="$(jq -c --arg path "$path" --argjson bytes "$bytes" --arg digest "$digest" \
    '. + [{path: $path, bytes: $bytes, metadataDepth: 2, metadataSha256: $digest}]' <<<"$legacy_storage")"
done
if [[ "$(jq 'length' <<<"$legacy_storage")" -gt 0 ]]; then
  add_warning "legacy storage remains intact as recovery evidence"
fi
(( tmux_sessions == 0 )) || add_warning "tmux sessions were observed and left untouched"
(( mosh_processes == 0 )) || add_warning "mosh processes were observed and left untouched"

failed_units='[]'
while read -r unit load active sub _; do
  [[ -n "${unit:-}" ]] || continue
  failed_units="$(jq -c --arg unit "$unit" --arg load "$load" --arg active "$active" --arg sub "$sub" \
    '. + [{unit: $unit, load: $load, active: $active, sub: $sub}]' <<<"$failed_units")"
done < <(systemctl --failed --plain --no-legend --no-pager 2>/dev/null)

blockers_json="$(json_args "${blockers[@]}")"
warnings_json="$(json_args "${warnings[@]}")"
remediations_json="$(json_args "${remediations[@]}")"
legacy_processes_json="$(json_args "${legacy_processes[@]}")"
legacy_units_json="$(json_args "${legacy_units[@]}")"
active_legacy_units_json="$(json_args "${active_legacy_units[@]}")"
conflicting_active_units_json="$(json_args "${conflicting_active_units[@]}")"
listeners_json="$(json_args "${listeners[@]}")"

output_tmp="$(mktemp "$output_parent/.host-audit.XXXXXX")"
jq -n \
  --arg createdAt "$created_at" --arg phase "$phase" \
  --arg authorityPath "$authority" --argjson authorityExists "$authority_exists" --argjson authorityClean "$authority_clean" \
  --arg authorityHead "$authority_head" --arg authorityTree "$authority_tree" --arg authorityBranch "$authority_branch" \
  --arg remoteName "$remote_name" --arg remoteUrl "$remote_url_redacted" --arg remoteUrlDigest "$remote_url_digest" \
  --arg remoteHead "$remote_head" --arg remoteQuery "$remote_query" \
  --arg authPath "$auth_source" --argjson authExists "$auth_exists" --argjson authRegular "$auth_regular" \
  --arg authOwner "$auth_owner" --arg authGroup "$auth_group" --arg authMode "$auth_mode" \
  --arg authDigest "$auth_digest" --arg authStatus "$auth_status" --arg authCli "$auth_cli" \
  --arg rootConfigState "$root_config_state" --arg rootConfigDigest "$root_config_digest" \
  --argjson codexBinaries "$codex_binaries" --argjson blockers "$blockers_json" --argjson warnings "$warnings_json" \
  --argjson remediations "$remediations_json" --argjson legacyProcesses "$legacy_processes_json" \
  --argjson legacyUnits "$legacy_units_json" --argjson activeLegacyUnits "$active_legacy_units_json" \
  --argjson conflictingActiveUnits "$conflicting_active_units_json" \
  --argjson listeners "$listeners_json" --argjson failedUnits "$failed_units" --argjson legacyIdentities "$legacy_identities" \
  --argjson legacyStorage "$legacy_storage" --argjson tmuxSessions "$tmux_sessions" --argjson tmuxAttached "$tmux_attached" \
  --argjson moshProcesses "$mosh_processes" --arg cronDigest "$cron_digest" --arg cronSpoolDigest "$cron_spool_digest" \
  --argjson temporaryDirectory "$tmp_directory" --argjson temporarySymlink "$tmp_symlink" \
  --arg temporaryOwner "$tmp_owner" --arg temporaryGroup "$tmp_group" --arg temporaryMode "$tmp_mode" \
  '{schemaVersion: 1, createdAt: $createdAt, phase: $phase, passed: ($blockers | length == 0), blockers: $blockers,
    warnings: $warnings, remediations: $remediations,
    authority: {path: $authorityPath, exists: $authorityExists, clean: $authorityClean, head: $authorityHead, tree: $authorityTree, branch: $authorityBranch,
      remote: {name: $remoteName, redactedUrl: $remoteUrl, urlSha256: $remoteUrlDigest, queriedDirectly: ($remoteQuery == "ok"), mainHead: $remoteHead}},
    authentication: {authMode: $authStatus, cachePath: $authPath, exists: $authExists, regularFile: $authRegular, owner: $authOwner,
      group: $authGroup, mode: $authMode, fileSha256: $authDigest, statusCli: $authCli},
    codex: {binaries: $codexBinaries, rootConfiguration: {state: $rootConfigState, originalSha256: $rootConfigDigest}},
    runtime: {temporaryDirectory: {path: "/tmp", directory: $temporaryDirectory, symlink: $temporarySymlink,
        owner: $temporaryOwner, group: $temporaryGroup, mode: $temporaryMode},
      legacyProcesses: $legacyProcesses, legacyUnits: $legacyUnits, activeLegacyUnits: $activeLegacyUnits,
      conflictingActiveUnits: $conflictingActiveUnits,
      listeners: $listeners, tmux: {sessions: $tmuxSessions, attachedSessions: $tmuxAttached}, moshProcessCount: $moshProcesses,
      failedUnits: $failedUnits, cron: {systemMetadataSha256: $cronDigest, spoolMetadataSha256: $cronSpoolDigest}},
    legacy: {classification: "inert-recovery-evidence", identities: $legacyIdentities, storage: $legacyStorage,
      preservation: "tmux, mosh, and legacy data are inventoried but never stopped, moved, or deleted"}}' >"$output_tmp"
chown root:root "$output_tmp"
chmod 0600 "$output_tmp"
mv -f -- "$output_tmp" "$output"

report_digest="$(file_sha "$output")"
printf 'host audit: %s\nsha256: %s\n' "$output" "$report_digest"
if (( ${#blockers[@]} > 0 )); then
  printf 'BLOCKER %s\n' "${blockers[@]}" >&2
  exit 65
fi
