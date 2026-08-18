#!/usr/bin/env bash
set -euo pipefail

if [[ "$(uname -s)" != "Linux" ]]; then
  echo "fleet verification is Linux-only" >&2
  exit 64
fi

if [[ $# -ne 3 ]]; then
  echo "usage: verify-project.sh PROJECT_ROOT SOVERAIN2_ROOT ACCEPTANCE_COMMAND" >&2
  exit 64
fi

project_root="$(realpath -- "$1")"
soverain_root="$(realpath -- "$2")"
acceptance_command="$3"
verify_image="${SOVERAIN_VERIFY_IMAGE:-}"

if [[ -z "$verify_image" ]]; then
  echo "SOVERAIN_VERIFY_IMAGE must name a locally available, digest-pinned verifier image" >&2
  exit 65
fi
if [[ "$verify_image" != sha256:* && "$verify_image" != *@sha256:* ]]; then
  echo "SOVERAIN_VERIFY_IMAGE must be an immutable sha256 image ID or digest reference" >&2
  exit 65
fi

if ! command -v podman >/dev/null 2>&1; then
  echo "podman is required" >&2
  exit 69
fi

case "$project_root" in
  /|/home|/srv|/var|/usr|/etc) echo "refusing broad project root: $project_root" >&2; exit 65 ;;
esac
case "$soverain_root" in
  /|/home|/srv|/var|/usr|/etc) echo "refusing broad authority root: $soverain_root" >&2; exit 65 ;;
esac

exec podman run --rm \
  --network=none \
  --read-only \
  --cap-drop=all \
  --security-opt=no-new-privileges \
  --userns=keep-id \
  --pids-limit=512 \
  --memory=8g \
  --cpus=4 \
  --tmpfs=/scratch:rw,nosuid,nodev,size=8589934592,mode=1777 \
  --tmpfs=/tmp:rw,nosuid,nodev,size=1073741824,mode=1777 \
  --volume="$project_root:/external-project:ro" \
  --volume="$soverain_root:/soverain2:ro" \
  --workdir=/scratch \
  --env=SOVERAIN2_ROOT=/soverain2 \
  "$verify_image" \
  /bin/sh -ceu 'mkdir -p /scratch/project && tar -C /external-project --exclude=.git --exclude=node_modules --exclude=.next --exclude=.nuxt --exclude=.output --exclude=.turbo --exclude=.cache --exclude=.venv --exclude=venv --exclude=dist --exclude=build --exclude=coverage --exclude=target --exclude=out --exclude=datasets --exclude=dataset --exclude=data --exclude=.worktrees --exclude=worktrees -cf - . | tar -C /scratch/project -xf - && cd /scratch/project && exec /bin/sh -ceu "$1"' verify "$acceptance_command"
