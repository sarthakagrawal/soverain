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
check_path() {
  local path="$1" expected="$2" actual
  if [[ ! -e "$path" ]]; then fail "$path is missing"; return; fi
  actual="$(stat -c '%U:%G:%a' "$path")"
  [[ "$actual" == "$expected" ]] && pass "$path ownership/mode" || fail "$path expected $expected, observed $actual"
}

for command in bun git podman runuser systemd-analyze; do
  command -v "$command" >/dev/null 2>&1 && pass "$command installed" || fail "$command missing"
done
for user in soverain-human soverain-agent soverain-builder soverain-runtime; do
  id "$user" >/dev/null 2>&1 && pass "$user exists" || fail "$user missing"
done

check_path /srv/soverain2 soverain-human:soverain-read:2750
check_path /srv/soverain-candidates soverain-agent:soverain-builder:2750
check_path /srv/soverain-fleet/staging soverain-builder:soverain-promote:2750
check_path /srv/soverain-fleet/active root:soverain-runtime:2750
check_path /var/lib/soverain-fleet/receipts root:soverain-runtime:2750

if id -nG soverain-agent | tr ' ' '\n' | grep -Eq '^(soverain-read|soverain-promote)$'; then
  fail "agent has a prohibited authority-read or promotion group"
else
  pass "agent is excluded from authority-read and promotion groups"
fi
for user in soverain-builder soverain-runtime; do
  id -nG "$user" | tr ' ' '\n' | grep -qx soverain-read && pass "$user has read-only authority traversal" || fail "$user lacks soverain-read"
done

if grep -Eq '^soverain-human[[:space:]]+ssh-ed25519[[:space:]]+' /srv/soverain2/fleet/config/allowed_signers; then
  pass "repository-allowlisted human signer is configured"
else
  fail "allowlisted human signer is not configured"
fi

if /usr/bin/env bun -e 'const root="/srv/soverain2"; const p=JSON.parse(await Bun.file(root+"/fleet/config/protected-surface.manifest.json").text()); const s=JSON.parse(await Bun.file(root+"/fleet/config/signer-policy.json").text()); process.exit(p.humanRatified===true&&s.humanRatified===true?0:1)'; then
  pass "protected manifest and signer policy are human-ratified"
else
  fail "protected manifest or signer policy is not human-ratified"
fi

if [[ "${SOVERAIN_VERIFY_IMAGE:-}" == sha256:* || "${SOVERAIN_VERIFY_IMAGE:-}" == *@sha256:* ]]; then
  pass "verifier image is digest-addressed"
else
  fail "SOVERAIN_VERIFY_IMAGE is unset or not digest-addressed"
fi

if GIT_OPTIONAL_LOCKS=0 git -C /srv/soverain2 status --porcelain=v1 --untracked-files=all | grep -q .; then
  fail "authority checkout is dirty"
else
  pass "authority checkout is clean"
fi
systemd-analyze verify /etc/systemd/system/soverain-fleet-promote.service /etc/systemd/system/soverain-fleet-consumer@.service >/dev/null \
  && pass "systemd units verify" || fail "systemd unit verification failed"
builder_uid="$(id -u soverain-builder)"
runuser -u soverain-builder -- env -i \
  HOME=/home/soverain-builder XDG_RUNTIME_DIR="/run/user/$builder_uid" \
  DBUS_SESSION_BUS_ADDRESS="unix:path=/run/user/$builder_uid/bus" PATH=/usr/local/bin:/usr/bin:/bin \
  podman info >/dev/null 2>&1 \
  && pass "builder rootless Podman works" || fail "builder rootless Podman is unavailable"

exit "$failed"
