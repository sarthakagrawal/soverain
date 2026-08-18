#!/usr/bin/env bash
set -euo pipefail

if [[ "$(uname -s)" != "Linux" || "$(id -u)" -ne 0 ]]; then
  echo "run as root on Linux" >&2
  exit 64
fi

credential_stdin=false
run_initial_build=true
initial_job=""
while [[ $# -gt 0 ]]; do
  case "$1" in
    --credential-stdin) credential_stdin=true; shift ;;
    --skip-initial-build) run_initial_build=false; shift ;;
    --job) [[ $# -ge 2 ]] || { echo "--job requires an identifier" >&2; exit 64; }; initial_job="$2"; shift 2 ;;
    *) echo "usage: bootstrap.sh [--credential-stdin] [--skip-initial-build] [--job ID]" >&2; exit 64 ;;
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

# shellcheck disable=SC1091
source "$script_root/versions.env"
[[ "$SOVERAIN_BOOTSTRAP_SCHEMA" == 1 ]] || { echo "unsupported bootstrap schema" >&2; exit 65; }
[[ "$CODEX_MODEL" == gpt-5.6-sol ]] || { echo "only the explicit gpt-5.6-sol model is allowed" >&2; exit 65; }

credential_path=/etc/credstore.encrypted/soverain-codex-api-key.cred
credential_plain=""
cleanup() {
  if [[ -n "$credential_plain" && -f "$credential_plain" ]]; then
    chmod 000 "$credential_plain" || true
    rm -f -- "$credential_plain"
  fi
}
trap cleanup EXIT

if $credential_stdin; then
  credential_plain="$(mktemp /run/soverain-codex-key.XXXXXX)"
  chmod 0600 "$credential_plain"
  dd of="$credential_plain" bs=16385 count=1 status=none
  credential_size="$(wc -c <"$credential_plain")"
  [[ "$credential_size" -ge 16 && "$credential_size" -le 16384 ]] || { echo "credential is empty, too short, or too large" >&2; exit 65; }
elif [[ ! -f "$credential_path" ]]; then
  echo "first bootstrap requires --credential-stdin with an OpenAI API key on standard input" >&2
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
apt-get update
apt-get install -y --no-install-recommends \
  build-essential ca-certificates curl git jq openssh-client podman \
  slirp4netns fuse-overlayfs uidmap util-linux xz-utils systemd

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

export PATH="$node_root/bin:/usr/local/bin:/usr/bin:/bin"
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
runuser -u soverain-builder -- env \
  HOME=/home/soverain-builder XDG_RUNTIME_DIR="/run/user/$builder_uid" \
  podman system migrate >/dev/null

install -d -o root -g root -m 0755 /usr/local/libexec/soverain-build
install -d -o root -g root -m 0755 /usr/local/share/soverain-build/prompts
install -d -o root -g root -m 0755 /etc/soverain-build /etc/codex /etc/credstore.encrypted
install -d -o root -g root -m 0755 /var/lib/soverain-build
install -d -o root -g root -m 0755 /var/lib/soverain-build/jobs
install -d -o root -g soverain-agent -m 0710 /var/lib/soverain-build/candidates
install -d -o soverain-agent -g soverain-agent -m 0700 \
  /var/lib/soverain-build/agent-home \
  /var/lib/soverain-build/codex-state
install -d -o root -g soverain-agent -m 0750 /var/lib/soverain-build/codex-home
install -d -o soverain-agent -g soverain-agent -m 0700 /var/log/soverain-build/codex

install -o root -g soverain-agent -m 0644 "$script_root/policy/config.toml" \
  /var/lib/soverain-build/codex-home/config.toml
install -o root -g root -m 0644 "$script_root/policy/requirements.toml" /etc/codex/requirements.toml
install -o root -g root -m 0644 "$script_root/versions.env" /etc/soverain-build/versions.env
install -o root -g root -m 0644 "$script_root/prompts/build.md" /usr/local/share/soverain-build/prompts/build.md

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
install -o root -g root -m 0755 "$script_root/bin/credential-broker.sh" /usr/local/libexec/soverain-build/credential-broker
install -o root -g root -m 0755 "$script_root/bin/submit-build.sh" /usr/local/sbin/soverain-build-submit
install -o root -g root -m 0755 "$script_root/bin/doctor.sh" /usr/local/sbin/soverain-build-doctor
install -o root -g root -m 0644 "$script_root/systemd/soverain-codex-build@.service" \
  /etc/systemd/system/soverain-codex-build@.service
install -o root -g root -m 0644 "$script_root/systemd/soverain-build-verify@.service" \
  /etc/systemd/system/soverain-build-verify@.service
install -o root -g root -m 0644 "$script_root/systemd/soverain-build-job@.service" \
  /etc/systemd/system/soverain-build-job@.service

if [[ -n "$credential_plain" ]]; then
  credential_tmp="$(mktemp /etc/credstore.encrypted/.soverain-codex.XXXXXX)"
  systemd-creds encrypt --with-key=host --name=codex-api-key "$credential_plain" "$credential_tmp"
  chown root:root "$credential_tmp"
  chmod 0600 "$credential_tmp"
  mv -f -- "$credential_tmp" "$credential_path"
  chmod 000 "$credential_plain"
  rm -f -- "$credential_plain"
  credential_plain=""
fi

if ! git config --system --get-all safe.directory 2>/dev/null | grep -Fxq /srv/soverain2; then
  git config --system --add safe.directory /srv/soverain2
fi
chown -R soverain-human:soverain-read "$repo_root"
chmod 2750 "$repo_root"

image_tag="localhost/soverain-verifier:${BUN_VERSION}"
runuser -u soverain-builder -- env \
  HOME=/home/soverain-builder XDG_RUNTIME_DIR="/run/user/$builder_uid" \
  podman build --pull=missing --tag "$image_tag" \
  --file "$repo_root/fleet/linux/podman/Containerfile" "$repo_root/fleet/linux/podman"
verify_image="$(runuser -u soverain-builder -- env HOME=/home/soverain-builder XDG_RUNTIME_DIR="/run/user/$builder_uid" podman image inspect --format '{{.Id}}' "$image_tag")"
[[ "$verify_image" == sha256:* ]] || { echo "verifier image did not produce an immutable image ID" >&2; exit 70; }
printf 'SOVERAIN_VERIFY_IMAGE=%s\n' "$verify_image" \
  | install -o root -g soverain-promote -m 0640 /dev/stdin /etc/soverain-fleet/environment

manifest=/etc/soverain-build/install-manifest.sha256
sha256sum \
  /usr/local/libexec/soverain-build/launch-codex \
  /usr/local/libexec/soverain-build/check-agent-diff \
  /usr/local/libexec/soverain-build/verify-build \
  /usr/local/libexec/soverain-build/finalize-run \
  /usr/local/libexec/soverain-build/orchestrate \
  /usr/local/libexec/soverain-build/credential-broker \
  /usr/local/sbin/soverain-build-submit \
  /usr/local/sbin/soverain-build-doctor \
  /usr/local/share/soverain-build/prompts/build.md \
  /etc/codex/requirements.toml \
  /etc/soverain-build/versions.env \
  /var/lib/soverain-build/codex-home/config.toml \
  /etc/systemd/system/soverain-codex-build@.service \
  /etc/systemd/system/soverain-build-verify@.service \
  /etc/systemd/system/soverain-build-job@.service \
  >"$manifest"
chown root:root "$manifest"
chmod 0644 "$manifest"
systemctl daemon-reload

/usr/local/sbin/soverain-build-doctor

if $run_initial_build; then
  submit_args=(--wait)
  [[ -n "$initial_job" ]] && submit_args+=(--job "$initial_job")
  /usr/local/sbin/soverain-build-submit "${submit_args[@]}"
fi

echo "Soverain build host is ready. Activation remains blocked until the human-only protected-surface and signing gates are completed."
