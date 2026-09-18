#!/usr/bin/env bash
set -euo pipefail

if [[ "$(uname -s)" != "Linux" || "$(id -u)" -ne 0 ]]; then
  echo "run as root on Linux" >&2
  exit 64
fi
cd /

failed=0
pass() { echo "PASS $1"; }
fail() { echo "FAIL $1" >&2; failed=1; }

# shellcheck disable=SC1091
source /etc/soverain-build/versions.env

for command in bun codex git jq node podman runuser ss strings systemctl systemd-analyze; do
  command -v "$command" >/dev/null 2>&1 && pass "$command installed" || fail "$command missing"
done

for user in soverain-human soverain-agent soverain-builder soverain-runtime; do
  id "$user" >/dev/null 2>&1 && pass "$user exists" || fail "$user missing"
done

[[ "$(getent passwd soverain-agent | cut -d: -f7)" == /usr/sbin/nologin ]] \
  && pass "agent has no login shell" || fail "agent login shell is not disabled"
if id -nG soverain-agent | tr ' ' '\n' | grep -Eq '^(sudo|wheel|soverain-read|soverain-promote)$'; then
  fail "agent belongs to a privileged or authority group"
else
  pass "agent is excluded from privileged and authority groups"
fi

[[ "$(realpath -- /srv/soverain2)" == /srv/soverain2 ]] \
  && pass "canonical authority path" || fail "canonical authority path is wrong"
if GIT_OPTIONAL_LOCKS=0 git -C /srv/soverain2 status --porcelain=v1 --untracked-files=all | grep -q .; then
  fail "authority checkout is dirty"
else
  pass "authority checkout is clean"
fi
authority_head="$(git -C /srv/soverain2 rev-parse HEAD)"
remote_head="$(git -C /srv/soverain2 ls-remote --exit-code origin refs/heads/main 2>/dev/null | awk 'NR == 1 {print $1}')"
[[ "$authority_head" == "$remote_head" && "$remote_head" =~ ^[0-9a-f]{40}$ ]] \
  && pass "authority matches directly queried origin/main" || fail "authority is stale or origin/main could not be queried"

[[ "$(node --version)" == "v$NODE_VERSION" ]] && pass "Node version is pinned" || fail "Node version differs from $NODE_VERSION"
[[ "$(bun --version)" == "$BUN_VERSION" ]] && pass "Bun version is pinned" || fail "Bun version differs from $BUN_VERSION"
[[ "$(codex --version | awk '{print $NF}')" == "$CODEX_CLI_VERSION" ]] \
  && pass "Codex CLI version is pinned" || fail "Codex CLI version differs from $CODEX_CLI_VERSION"

for path in \
  /usr/local/libexec/soverain-build/launch-codex \
  /usr/local/libexec/soverain-build/check-agent-diff \
  /usr/local/libexec/soverain-build/verify-build \
  /usr/local/libexec/soverain-build/finalize-run \
  /usr/local/libexec/soverain-build/orchestrate \
  /usr/local/libexec/soverain-build/account-broker \
  /usr/local/libexec/soverain-build/boundary-canary \
  /usr/local/sbin/soverain-build-submit \
  /usr/local/sbin/soverain-host-audit \
  /etc/codex/requirements.toml \
  /var/lib/soverain-build/codex-home/auth.json \
  /var/lib/soverain-build/host-audit.json \
  /etc/systemd/system/soverain-codex-build@.service \
  /etc/systemd/system/soverain-build-verify@.service \
  /etc/systemd/system/soverain-build-job@.service \
  /etc/systemd/system/soverain-build-boundary-canary.service; do
  [[ -e "$path" && ! -L "$path" ]] && pass "$path is installed" || fail "$path is missing or a symlink"
done

grep -Fq '"--model", CODEX_MODEL' /srv/soverain2/bootstrap/linux/src/codex-launcher.c \
  && grep -Fq '#define CODEX_MODEL "gpt-6-astra"' /srv/soverain2/bootstrap/linux/src/codex-launcher.c \
  && [[ "$CODEX_MODEL" == gpt-6-astra ]] \
  && strings /usr/local/libexec/soverain-build/launch-codex | grep -Fxq "$CODEX_MODEL" \
  && pass "compiled launcher pins gpt-6-astra" || fail "launcher model pin is absent"
grep -Fq 'multi_agent = false' /etc/codex/requirements.toml \
  && grep -Fq 'allowed_web_search_modes = []' /etc/codex/requirements.toml \
  && grep -Fq 'allowed_sandbox_modes = ["read-only", "danger-full-access"]' /etc/codex/requirements.toml \
  && grep -Fq '[mcp_servers]' /etc/codex/requirements.toml \
  && pass "non-Codex agent surfaces are disabled" || fail "Codex requirements are incomplete"
grep -Fq '"--dangerously-bypass-approvals-and-sandbox"' /srv/soverain2/bootstrap/linux/src/codex-launcher.c \
  && grep -Fq 'approval_policy="never"' /srv/soverain2/bootstrap/linux/src/codex-launcher.c \
  && pass "Codex full access is explicit at the bounded launcher" || fail "bounded full-access launcher policy is absent"

auth_cache=/var/lib/soverain-build/codex-home/auth.json
read -r auth_uid auth_gid auth_mode < <(stat -Lc '%u %g %a' "$auth_cache")
[[ "$auth_uid" == "$(id -u soverain-agent)" && "$auth_gid" == "$(id -g soverain-agent)" && "$auth_mode" == 600 ]] \
  && pass "ChatGPT account cache ownership is constrained" || fail "ChatGPT account cache metadata is unsafe"
runuser -u soverain-agent -- env -i \
  CODEX_HOME=/var/lib/soverain-build/codex-home HOME=/var/lib/soverain-build/agent-home PATH=/usr/local/bin:/usr/bin:/bin \
  /usr/local/bin/codex login status 2>&1 | grep -Fq 'Logged in using ChatGPT' \
  && pass "pinned Codex is logged in through ChatGPT" || fail "pinned Codex account authentication failed"
[[ -f /root/.codex/auth.json && ! -L /root/.codex/auth.json && "$(stat -Lc '%u:%g:%a' /root/.codex/auth.json)" == 0:0:600 ]] \
  && pass "root ChatGPT login cache was preserved" || fail "root ChatGPT login cache was not preserved"
if [[ -f /root/.codex/config.toml ]] && grep -Eq 'sandbox_mode[[:space:]]*=[[:space:]]*"danger-full-access"|projects\."/"' /root/.codex/config.toml; then
  fail "root Codex still has an unbounded configuration"
else
  pass "root Codex unbounded configuration is quarantined"
fi

jq -e '.passed == true and .authentication.authMode == "chatgpt-account" and (.runtime.activeLegacyUnits | length == 0) and (.runtime.conflictingActiveUnits | length == 0)' \
  /var/lib/soverain-build/host-audit.json >/dev/null \
  && pass "latest secret-free host audit is green" || fail "latest host audit has blockers"
jq -e '.passed == true and .candidateWrite == true and .temporaryWrite == true and .nonRoot == true and .noCapabilities == true and .sudoDenied == true and (.escapedTargets | length == 0)' \
  /var/lib/soverain-build/boundary-canary/result.json >/dev/null \
  && pass "hostile write canary passed" || fail "hostile write canary failed"

sha256sum -c /etc/soverain-build/install-manifest.sha256 >/dev/null 2>&1 \
  && pass "installed control-plane files match the clone" || fail "installed control-plane file digest mismatch"
systemd-analyze verify \
  /etc/systemd/system/soverain-codex-build@.service \
  /etc/systemd/system/soverain-build-verify@.service \
  /etc/systemd/system/soverain-build-job@.service \
  /etc/systemd/system/soverain-build-boundary-canary.service >/dev/null \
  && pass "Codex, verifier, orchestrator, and canary units verify" || fail "a build unit is invalid"

legacy_mask_failure=0
while read -r unit _; do
  [[ "$unit" =~ ^soverain-(sol|fable|steward).*\.(service|timer)$ ]] || continue
  [[ "$(systemctl is-enabled "$unit" 2>/dev/null || true)" == masked ]] || legacy_mask_failure=1
done < <(systemctl list-unit-files --type=service,timer --no-legend --no-pager 2>/dev/null)
[[ "$legacy_mask_failure" == 0 ]] && pass "inactive legacy agent units remain masked" || fail "a legacy agent unit is not masked"

builder_uid="$(id -u soverain-builder)"
install -d -o soverain-builder -g soverain-builder -m 0700 "/run/user/$builder_uid"
runuser -u soverain-builder -- env -i \
  HOME=/home/soverain-builder XDG_RUNTIME_DIR="/run/user/$builder_uid" \
  DBUS_SESSION_BUS_ADDRESS="unix:path=/run/user/$builder_uid/bus" PATH=/usr/local/bin:/usr/bin:/bin \
  podman info >/dev/null 2>&1 \
  && pass "builder rootless Podman works" || fail "builder rootless Podman is unavailable"

if jq -e '.humanRatified == true' /srv/soverain2/fleet/config/protected-surface.manifest.json >/dev/null 2>&1; then
  pass "protected surface is human-ratified (activation may proceed to later gates)"
else
  echo "INFO build-ready only: protected surface remains unratified, so activation is still blocked"
fi

exit "$failed"
