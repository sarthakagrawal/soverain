#!/usr/bin/env bash
set -euo pipefail

if [[ "$(uname -s)" != "Linux" ]]; then
  echo "dependency preparation is Linux-only" >&2
  exit 64
fi
if [[ $# -ne 2 ]]; then
  echo "usage: prepare-dependencies.sh PROJECT_ROOT CACHE_ROOT" >&2
  exit 64
fi

project_root="$(realpath -- "$1")"
cache_root="$(realpath -- "$2")"
verify_image="${SOVERAIN_VERIFY_IMAGE:-}"
if [[ -z "$verify_image" ]]; then
  echo "SOVERAIN_VERIFY_IMAGE must be digest-pinned" >&2
  exit 65
fi
if [[ "$verify_image" != sha256:* && "$verify_image" != *@sha256:* ]]; then
  echo "SOVERAIN_VERIFY_IMAGE must be an immutable sha256 image ID or digest reference" >&2
  exit 65
fi

# This phase may reach package registries but cannot run lifecycle scripts or
# write the source tree. Its cache is non-authoritative and never a Soverain
# dependency provider. Projects requiring install scripts remain blocked until
# a project-specific sandbox profile receives human review.
exec podman run --rm \
  --read-only \
  --cap-drop=all \
  --security-opt=no-new-privileges \
  --userns=keep-id \
  --pids-limit=256 \
  --memory=4g \
  --cpus=2 \
  --tmpfs=/scratch:rw,nosuid,nodev,size=4294967296,mode=1777 \
  --volume="$project_root:/external-project:ro" \
  --volume="$cache_root:/dependency-cache:rw" \
  --workdir=/scratch \
  "$verify_image" \
  /bin/sh -ceu 'cp -a /external-project/. /scratch/project && cd /scratch/project && if [ -f bun.lock ]; then bun install --ignore-scripts --frozen-lockfile --cache-dir /dependency-cache/bun; elif [ -f package-lock.json ]; then npm ci --ignore-scripts --cache /dependency-cache/npm; else echo "no supported lockfile" >&2; exit 66; fi'
