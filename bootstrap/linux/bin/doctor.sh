#!/usr/bin/env bash
set -euo pipefail

if [[ "$(uname -s)" != "Linux" || "$(id -u)" -ne 0 ]]; then
  echo "run as root on Linux" >&2
  exit 64
fi

failed=0
pass() { echo "PASS $1"; }
fail() { echo "FAIL $1" >&2; failed=1; }

# shellcheck disable=SC1091
source /etc/soverain-build/versions.env

for command in bun codex git jq node podman runuser strings systemctl systemd-analyze systemd-creds; do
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
  /usr/local/libexec/soverain-build/credential-broker \
  /usr/local/sbin/soverain-build-submit \
  /etc/codex/requirements.toml \
  /etc/credstore.encrypted/soverain-codex-api-key.cred \
  /etc/systemd/system/soverain-codex-build@.service \
  /etc/systemd/system/soverain-build-verify@.service \
  /etc/systemd/system/soverain-build-job@.service; do
  [[ -e "$path" && ! -L "$path" ]] && pass "$path is installed" || fail "$path is missing or a symlink"
done

grep -Fq '"--model", CODEX_MODEL' /srv/soverain2/bootstrap/linux/src/codex-launcher.c \
  && grep -Fq '#define CODEX_MODEL "gpt-5.6-sol"' /srv/soverain2/bootstrap/linux/src/codex-launcher.c \
  && [[ "$CODEX_MODEL" == gpt-5.6-sol ]] \
  && strings /usr/local/libexec/soverain-build/launch-codex | grep -Fxq "$CODEX_MODEL" \
  && pass "compiled launcher pins gpt-5.6-sol" || fail "launcher model pin is absent"
grep -Fq 'multi_agent = false' /etc/codex/requirements.toml \
  && grep -Fq 'allowed_web_search_modes = []' /etc/codex/requirements.toml \
  && grep -Fq '[mcp_servers]' /etc/codex/requirements.toml \
  && pass "non-Codex agent surfaces are disabled" || fail "Codex requirements are incomplete"

sha256sum -c /etc/soverain-build/install-manifest.sha256 >/dev/null 2>&1 \
  && pass "installed control-plane files match the clone" || fail "installed control-plane file digest mismatch"
systemd-analyze verify \
  /etc/systemd/system/soverain-codex-build@.service \
  /etc/systemd/system/soverain-build-verify@.service \
  /etc/systemd/system/soverain-build-job@.service >/dev/null \
  && pass "Codex, verifier, and orchestrator units verify" || fail "a build unit is invalid"

builder_uid="$(id -u soverain-builder)"
install -d -o soverain-builder -g soverain-builder -m 0700 "/run/user/$builder_uid"
runuser -u soverain-builder -- env \
  HOME=/home/soverain-builder XDG_RUNTIME_DIR="/run/user/$builder_uid" \
  podman info >/dev/null 2>&1 \
  && pass "builder rootless Podman works" || fail "builder rootless Podman is unavailable"

if jq -e '.humanRatified == true' /srv/soverain2/fleet/config/protected-surface.manifest.json >/dev/null 2>&1; then
  pass "protected surface is human-ratified (activation may proceed to later gates)"
else
  echo "INFO build-ready only: protected surface remains unratified, so activation is still blocked"
fi

exit "$failed"
