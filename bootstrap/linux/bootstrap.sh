#!/usr/bin/env bash
set -euo pipefail

if [[ "$(uname -s)" != "Linux" || "$(id -u)" -ne 0 ]]; then
  echo "run as root on Linux" >&2
  exit 64
fi

account_auth_source=""
run_initial_build=true
initial_job=""
sensitive_temp=""
cleanup() {
  if [[ -n "$sensitive_temp" && -f "$sensitive_temp" ]]; then
    chmod 000 "$sensitive_temp" 2>/dev/null || true
    rm -f -- "$sensitive_temp"
  fi
}
trap cleanup EXIT
while [[ $# -gt 0 ]]; do
  case "$1" in
    --account-auth-source) [[ $# -ge 2 ]] || { echo "--account-auth-source requires a file" >&2; exit 64; }; account_auth_source="$2"; shift 2 ;;
    --skip-initial-build) run_initial_build=false; shift ;;
    --job) [[ $# -ge 2 ]] || { echo "--job requires an identifier" >&2; exit 64; }; initial_job="$2"; shift 2 ;;
    *) echo "usage: bootstrap.sh [--account-auth-source FILE] [--skip-initial-build] [--job ID]" >&2; exit 64 ;;
  esac
done

script_root="$(CDPATH= cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd -P)"
repo_root="$(realpath -- "$script_root/../..")"
[[ "$repo_root" == /srv/soverain2 ]] || {
  echo "clone the one canonical repository directly at /srv/soverain2 before bootstrapping" >&2
  exit 65
}
[[ -d "$repo_root/.git" && -f "$repo_root/AGENTS.md" ]] || { echo "incomplete Soverain2 clone" >&2; exit 65; }
if GIT_OPTIONAL_LOCKS=0 git -C "$repo_root" status --porcelain=v1 --untracked-files=all | grep -q .; then
  echo "the cloned authority must be clean before bootstrap" >&2
  exit 65
fi
authority_head="$(git -C "$repo_root" rev-parse HEAD)"
remote_main="$(git -C "$repo_root" ls-remote --exit-code origin refs/heads/main 2>/dev/null | awk 'NR == 1 {print $1}')"
[[ "$remote_main" =~ ^[0-9a-f]{40}$ && "$authority_head" == "$remote_main" ]] || {
  echo "authority HEAD is stale or the direct origin/main query failed" >&2
  exit 65
}

[[ -d /tmp && ! -L /tmp ]] || { echo "/tmp must be a real directory" >&2; exit 65; }
read -r tmp_uid tmp_gid tmp_mode < <(stat -Lc '%u %g %a' /tmp)
if [[ "$tmp_uid" != 0 || "$tmp_gid" != 0 || "$tmp_mode" != 1777 ]]; then
  chown root:root /tmp
  chmod 1777 /tmp
fi
cd /

# shellcheck disable=SC1091
source "$script_root/versions.env"
[[ "$SOVERAIN_BOOTSTRAP_SCHEMA" == 1 ]] || { echo "unsupported bootstrap schema" >&2; exit 65; }
[[ "$CODEX_MODEL" == gpt-6-astra ]] || { echo "only the explicit gpt-6-astra model is allowed" >&2; exit 65; }

# Install the signed requirements before asking Codex to inspect an existing
# account cache. This makes reruns self-repairing if an older requirements file
# prevents the CLI from starting at all.
install -d -o root -g root -m 0755 /etc/codex
install -o root -g root -m 0644 "$script_root/policy/requirements.toml" /etc/codex/requirements.toml

canonical_auth=/var/lib/soverain-build/codex-home/auth.json
if [[ -z "$account_auth_source" ]]; then
  [[ -f "$canonical_auth" && ! -L "$canonical_auth" ]] || {
    echo "first bootstrap requires --account-auth-source /root/.codex/auth.json" >&2
    exit 65
  }
  account_auth_source="$canonical_auth"
fi
[[ -f "$account_auth_source" && ! -L "$account_auth_source" ]] || {
  echo "account authentication source must be a regular non-symlink file" >&2
  exit 65
}
auth_real="$(realpath -- "$account_auth_source")"
[[ "$auth_real" == "$account_auth_source" ]] || { echo "account authentication source must use its canonical path" >&2; exit 65; }
read -r auth_uid auth_gid auth_mode < <(stat -Lc '%u %g %a' "$account_auth_source")
if [[ "$account_auth_source" != "$canonical_auth" ]]; then
  [[ "$auth_uid" == 0 && "$auth_gid" == 0 && "$auth_mode" == 600 ]] || {
    echo "account authentication source must be root-owned mode 0600" >&2
    exit 65
  }
else
  id soverain-agent >/dev/null 2>&1 || { echo "installed account cache has no service identity" >&2; exit 65; }
  [[ "$auth_uid" == "$(id -u soverain-agent)" && "$auth_gid" == "$(id -g soverain-agent)" && "$auth_mode" == 600 ]] || {
    echo "installed account cache must be service-owned mode 0600" >&2
    exit 65
  }
fi
source_codex="$(command -v codex 2>/dev/null || true)"
[[ -n "$source_codex" ]] || { echo "an already authenticated Codex CLI is required to validate the account cache" >&2; exit 69; }
source_auth_status=false
if [[ "$account_auth_source" == "$canonical_auth" ]]; then
  if runuser -u soverain-agent -- env -i CODEX_HOME="$(dirname -- "$account_auth_source")" \
      HOME=/var/lib/soverain-build/agent-home PATH=/usr/local/bin:/usr/bin:/bin \
      "$source_codex" login status 2>&1 | grep -Fq 'Logged in using ChatGPT'; then
    source_auth_status=true
  fi
elif env -i CODEX_HOME="$(dirname -- "$account_auth_source")" HOME=/root PATH=/usr/local/bin:/usr/bin:/bin \
    "$source_codex" login status 2>&1 | grep -Fq 'Logged in using ChatGPT'; then
  source_auth_status=true
fi
if ! $source_auth_status; then
  echo "account authentication source is not logged in through ChatGPT" >&2
  exit 65
fi

if [[ ! -r /etc/os-release ]]; then
  echo "cannot identify Linux distribution" >&2
  exit 69
fi
# shellcheck disable=SC1091
source /etc/os-release
case "${ID:-}" in
  ubuntu|debian) ;;
  *) echo "supported distributions are Ubuntu and Debian; observed ${ID:-unknown}" >&2; exit 69 ;;
esac

export DEBIAN_FRONTEND=noninteractive
apt-get update --error-on=any
apt-get install -y --no-install-recommends \
  build-essential ca-certificates curl git iproute2 jq openssh-client podman procps \
  slirp4netns fuse-overlayfs uidmap util-linux xz-utils systemd

# This is the pre-install audit of Fleet state. Installing baseline inspection
# utilities above does not install or activate Fleet. Remediation only masks
# inactive legacy units, resets stale failed state, and quarantines the unsafe
# root Codex config while preserving its ChatGPT auth cache.
"$script_root/bin/host-audit.sh" \
  --authority "$repo_root" \
  --auth-source "$account_auth_source" \
  --phase pre-install \
  --remediate \
  --output /var/lib/soverain-host-audit/pre-install.json

case "$(uname -m)" in
  x86_64|amd64)
    node_platform=linux-x64
    node_sha256="$NODE_LINUX_X64_SHA256"
    codex_platform_spec="@openai/codex@$CODEX_CLI_VERSION-linux-x64"
    codex_platform_integrity="$CODEX_LINUX_X64_NPM_INTEGRITY"
    bun_platform_spec="@oven/bun-linux-x64@$BUN_VERSION"
    bun_platform_integrity="$BUN_LINUX_X64_NPM_INTEGRITY"
    ;;
  aarch64|arm64)
    node_platform=linux-arm64
    node_sha256="$NODE_LINUX_ARM64_SHA256"
    codex_platform_spec="@openai/codex@$CODEX_CLI_VERSION-linux-arm64"
    codex_platform_integrity="$CODEX_LINUX_ARM64_NPM_INTEGRITY"
    bun_platform_spec="@oven/bun-linux-aarch64@$BUN_VERSION"
    bun_platform_integrity="$BUN_LINUX_ARM64_NPM_INTEGRITY"
    ;;
  *) echo "supported CPU architectures are x86_64 and aarch64" >&2; exit 69 ;;
esac

toolchain_root=/opt/soverain-toolchain
node_root="$toolchain_root/node-v$NODE_VERSION-$node_platform"
npm_prefix="$toolchain_root/npm-global"
install -d -o root -g root -m 0755 "$toolchain_root"

if [[ ! -x "$node_root/bin/node" ]]; then
  download_root="$(mktemp -d /tmp/soverain-node.XXXXXX)"
  archive="node-v$NODE_VERSION-$node_platform.tar.xz"
  curl --proto '=https' --tlsv1.2 --fail --location --silent --show-error \
    "https://nodejs.org/dist/v$NODE_VERSION/$archive" -o "$download_root/$archive"
  printf '%s  %s\n' "$node_sha256" "$download_root/$archive" | sha256sum -c -
  tar -C "$download_root" -xJf "$download_root/$archive"
  mv -- "$download_root/node-v$NODE_VERSION-$node_platform" "$node_root"
  rm -rf -- "$download_root"
fi
[[ "$($node_root/bin/node --version)" == "v$NODE_VERSION" ]] || { echo "installed Node version mismatch" >&2; exit 70; }

export PATH="$node_root/bin:/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin"
npm_cli="$node_root/lib/node_modules/npm/bin/npm-cli.js"
registry_integrity() {
  "$node_root/bin/node" "$npm_cli" view "$1" dist.integrity --json | jq -er .
}
[[ "$(registry_integrity "@openai/codex@$CODEX_CLI_VERSION")" == "$CODEX_NPM_INTEGRITY" ]] \
  || { echo "Codex registry integrity metadata changed" >&2; exit 70; }
[[ "$(registry_integrity "$codex_platform_spec")" == "$codex_platform_integrity" ]] \
  || { echo "Codex platform artifact integrity metadata changed" >&2; exit 70; }
[[ "$(registry_integrity "bun@$BUN_VERSION")" == "$BUN_NPM_INTEGRITY" ]] \
  || { echo "Bun registry integrity metadata changed" >&2; exit 70; }
[[ "$(registry_integrity "$bun_platform_spec")" == "$bun_platform_integrity" ]] \
  || { echo "Bun platform artifact integrity metadata changed" >&2; exit 70; }

install -d -o root -g root -m 0755 "$npm_prefix"
"$node_root/bin/node" "$npm_cli" install --global --prefix "$npm_prefix" \
  --omit=dev --no-audit --no-fund \
  "@openai/codex@$CODEX_CLI_VERSION" "bun@$BUN_VERSION"

safe_link() {
  local target="$1" link="$2"
  if [[ -e "$link" && ! -L "$link" ]]; then
    echo "refusing to replace non-symlink tool at $link" >&2
    exit 65
  fi
  ln -sfn -- "$target" "$link"
}
safe_link "$node_root/bin/node" /usr/local/bin/node
safe_link "$node_root/bin/npm" /usr/local/bin/npm
safe_link "$node_root/bin/npx" /usr/local/bin/npx
safe_link "$node_root/bin/corepack" /usr/local/bin/corepack
safe_link "$npm_prefix/bin/bun" /usr/local/bin/bun
safe_link "$npm_prefix/bin/codex" /usr/local/bin/codex

[[ "$(/usr/local/bin/bun --version)" == "$BUN_VERSION" ]] || { echo "installed Bun version mismatch" >&2; exit 70; }
[[ "$(/usr/local/bin/codex --version | awk '{print $NF}')" == "$CODEX_CLI_VERSION" ]] \
  || { echo "installed Codex CLI version mismatch" >&2; exit 70; }

"$repo_root/fleet/linux/bin/provision.sh" "$repo_root"
usermod --shell /bin/bash soverain-human
for user in soverain-agent soverain-builder soverain-runtime; do
  usermod --shell /usr/sbin/nologin "$user"
  passwd --lock "$user" >/dev/null 2>&1 || true
done

if ! grep -q '^soverain-builder:' /etc/subuid; then
  usermod --add-subuids 300000-365535 soverain-builder
fi
if ! grep -q '^soverain-builder:' /etc/subgid; then
  usermod --add-subgids 300000-365535 soverain-builder
fi
loginctl enable-linger soverain-builder
builder_uid="$(id -u soverain-builder)"
install -d -o soverain-builder -g soverain-builder -m 0700 "/run/user/$builder_uid"
builder_env=(env -i \
  HOME=/home/soverain-builder XDG_RUNTIME_DIR="/run/user/$builder_uid" \
  DBUS_SESSION_BUS_ADDRESS="unix:path=/run/user/$builder_uid/bus" \
  PATH=/usr/local/bin:/usr/bin:/bin)
runuser -u soverain-builder -- "${builder_env[@]}" podman system migrate >/dev/null

install -d -o root -g root -m 0755 /usr/local/libexec/soverain-build
install -d -o root -g root -m 0755 /usr/local/share/soverain-build/prompts
install -d -o root -g root -m 0755 /etc/soverain-build
install -d -o root -g root -m 0755 /var/lib/soverain-build
install -d -o root -g root -m 0755 /var/lib/soverain-build/jobs
install -d -o root -g soverain-agent -m 0710 /var/lib/soverain-build/candidates
install -d -o soverain-agent -g soverain-agent -m 0700 \
  /var/lib/soverain-build/agent-home \
  /var/lib/soverain-build/codex-state \
  /var/lib/soverain-build/codex-home \
  /var/lib/soverain-build/boundary-canary \
  /var/lib/soverain-build/boundary-canary/candidate
install -d -o soverain-agent -g soverain-agent -m 0700 /var/log/soverain-build/codex

install -o root -g soverain-agent -m 0644 "$script_root/policy/config.toml" \
  /var/lib/soverain-build/codex-home/config.toml
if [[ "$account_auth_source" != "$canonical_auth" ]]; then
  sensitive_temp="$(mktemp /var/lib/soverain-build/codex-home/.auth.json.XXXXXX)"
  install -o soverain-agent -g soverain-agent -m 0600 "$account_auth_source" "$sensitive_temp"
  mv -f -- "$sensitive_temp" "$canonical_auth"
  sensitive_temp=""
fi
read -r installed_auth_uid installed_auth_gid installed_auth_mode < <(stat -Lc '%u %g %a' "$canonical_auth")
[[ "$installed_auth_uid" == "$(id -u soverain-agent)" \
  && "$installed_auth_gid" == "$(id -g soverain-agent)" \
  && "$installed_auth_mode" == 600 ]] || { echo "installed account cache ownership or mode is invalid" >&2; exit 70; }
if ! runuser -u soverain-agent -- env -i \
    CODEX_HOME=/var/lib/soverain-build/codex-home \
    HOME=/var/lib/soverain-build/agent-home \
    PATH=/usr/local/bin:/usr/bin:/bin \
    /usr/local/bin/codex login status 2>&1 | grep -Fq 'Logged in using ChatGPT'; then
  echo "pinned Codex did not accept the copied ChatGPT account cache" >&2
  exit 70
fi
install -o root -g root -m 0644 "$script_root/versions.env" /etc/soverain-build/versions.env
install -o root -g root -m 0644 "$script_root/prompts/build.rn" /usr/local/share/soverain-build/prompts/build.rn

launcher_tmp="$(mktemp /tmp/soverain-codex-launcher.XXXXXX)"
cc -O2 -pipe -std=c17 -Wall -Wextra -Werror \
  "-DCODEX_MODEL=\"$CODEX_MODEL\"" \
  "-DCODEX_REASONING_EFFORT=\"$CODEX_REASONING_EFFORT\"" \
  "$script_root/src/codex-launcher.c" -o "$launcher_tmp"
install -o root -g root -m 0755 "$launcher_tmp" /usr/local/libexec/soverain-build/launch-codex
rm -f -- "$launcher_tmp"

install -o root -g root -m 0755 "$script_root/bin/check-agent-diff.ts" /usr/local/libexec/soverain-build/check-agent-diff
install -o root -g root -m 0755 "$script_root/bin/verify-build.sh" /usr/local/libexec/soverain-build/verify-build
install -o root -g root -m 0755 "$script_root/bin/finalize-run.sh" /usr/local/libexec/soverain-build/finalize-run
install -o root -g root -m 0755 "$script_root/bin/orchestrate.sh" /usr/local/libexec/soverain-build/orchestrate
install -o root -g root -m 0755 "$script_root/bin/account-broker.sh" /usr/local/libexec/soverain-build/account-broker
install -o root -g root -m 0755 "$script_root/bin/boundary-canary.sh" /usr/local/libexec/soverain-build/boundary-canary
install -o root -g root -m 0755 "$script_root/bin/submit-build.sh" /usr/local/sbin/soverain-build-submit
install -o root -g root -m 0755 "$script_root/bin/doctor.sh" /usr/local/sbin/soverain-build-doctor
install -o root -g root -m 0755 "$script_root/bin/host-audit.sh" /usr/local/sbin/soverain-host-audit
install -o root -g root -m 0644 "$script_root/systemd/soverain-codex-build@.service" \
  /etc/systemd/system/soverain-codex-build@.service
install -o root -g root -m 0644 "$script_root/systemd/soverain-build-verify@.service" \
  /etc/systemd/system/soverain-build-verify@.service
install -o root -g root -m 0644 "$script_root/systemd/soverain-build-job@.service" \
  /etc/systemd/system/soverain-build-job@.service
install -o root -g root -m 0644 "$script_root/systemd/soverain-build-boundary-canary.service" \
  /etc/systemd/system/soverain-build-boundary-canary.service

if ! git config --system --get-all safe.directory 2>/dev/null | grep -Fxq /srv/soverain2; then
  git config --system --add safe.directory /srv/soverain2
fi
chown -R soverain-human:soverain-read "$repo_root"
chmod 2750 "$repo_root"

image_tag="localhost/soverain-verifier:${BUN_VERSION}"
runuser -u soverain-builder -- "${builder_env[@]}" \
  podman build --pull=missing --tag "$image_tag" \
  --file "$repo_root/fleet/linux/podman/Containerfile" "$repo_root/fleet/linux/podman"
verify_image="$(runuser -u soverain-builder -- "${builder_env[@]}" podman image inspect --format '{{.Id}}' "$image_tag")"
# Podman 5 prints a locally built image's identity as a bare 64-hex digest;
# podman 4 printed it sha256-prefixed. Every consumer of SOVERAIN_VERIFY_IMAGE
# (fleet/linux/podman/*.sh, fleet/linux/bin/doctor.sh, fleet/src/verify.ts)
# requires the prefixed form, so normalise here rather than loosening them.
if [[ "$verify_image" =~ ^[0-9a-f]{64}$ ]]; then verify_image="sha256:$verify_image"; fi
[[ "$verify_image" =~ ^sha256:[0-9a-f]{64}$ ]] || { echo "verifier image did not produce an immutable image ID: $verify_image" >&2; exit 70; }
printf 'SOVERAIN_VERIFY_IMAGE=%s\n' "$verify_image" \
  | install -o root -g soverain-promote -m 0640 /dev/stdin /etc/soverain-fleet/environment

manifest=/etc/soverain-build/install-manifest.sha256
sha256sum \
  /usr/local/libexec/soverain-build/launch-codex \
  /usr/local/libexec/soverain-build/check-agent-diff \
  /usr/local/libexec/soverain-build/verify-build \
  /usr/local/libexec/soverain-build/finalize-run \
  /usr/local/libexec/soverain-build/orchestrate \
  /usr/local/libexec/soverain-build/account-broker \
  /usr/local/libexec/soverain-build/boundary-canary \
  /usr/local/sbin/soverain-build-submit \
  /usr/local/sbin/soverain-build-doctor \
  /usr/local/sbin/soverain-host-audit \
  /usr/local/share/soverain-build/prompts/build.rn \
  /etc/codex/requirements.toml \
  /etc/soverain-build/versions.env \
  /var/lib/soverain-build/codex-home/config.toml \
  /etc/systemd/system/soverain-codex-build@.service \
  /etc/systemd/system/soverain-build-verify@.service \
  /etc/systemd/system/soverain-build-job@.service \
  /etc/systemd/system/soverain-build-boundary-canary.service \
  >"$manifest"
chown root:root "$manifest"
chmod 0644 "$manifest"
systemctl daemon-reload

/usr/bin/systemctl start soverain-build-boundary-canary.service
jq -e '.passed == true' /var/lib/soverain-build/boundary-canary/result.json >/dev/null

/usr/local/sbin/soverain-host-audit \
  --authority "$repo_root" \
  --auth-source "$canonical_auth" \
  --phase post-install \
  --remediate \
  --output /var/lib/soverain-build/host-audit.json

/usr/local/sbin/soverain-build-doctor

if $run_initial_build; then
  submit_args=(--wait)
  [[ -n "$initial_job" ]] && submit_args+=(--job "$initial_job")
  /usr/local/sbin/soverain-build-submit "${submit_args[@]}"
fi

echo "Soverain build host is ready. Activation remains blocked until the human-only protected-surface and signing gates are completed."
