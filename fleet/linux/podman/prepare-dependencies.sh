#!/usr/bin/env bash
set -euo pipefail

if [[ "$(uname -s)" != "Linux" ]]; then
  echo "dependency preparation is Linux-only" >&2
  exit 64
fi
if [[ "$(id -u)" -eq 0 ]]; then
  echo "dependency preparation requires a non-root verifier account" >&2
  exit 77
fi
if [[ $# -ne 6 ]]; then
  echo "usage: prepare-dependencies.sh PROJECT_ROOT SOVERAIN2_ROOT OUTPUT_ROOT CONSUMER_COMMIT PACKAGE_MANAGER AUTHORITY_PACKAGES_SHA256" >&2
  exit 64
fi

project_root="$(realpath -- "$1")"
soverain_root="$(realpath -- "$2")"
output_root="$(realpath -- "$3")"
consumer_commit="$4"
package_manager="$5"
authority_packages_sha256="$6"
verify_image="${SOVERAIN_VERIFY_IMAGE:-}"

if [[ ! "$verify_image" =~ ^(sha256:[0-9a-f]{64}|[^[:space:]@]+@sha256:[0-9a-f]{64})$ ]]; then
  echo "SOVERAIN_VERIFY_IMAGE must be an immutable sha256 image identity" >&2
  exit 65
fi
if [[ ! "$consumer_commit" =~ ^[0-9a-f]{40,64}$ || ! "$authority_packages_sha256" =~ ^[0-9a-f]{64}$ ]]; then
  echo "consumer or authority package identity is invalid" >&2
  exit 65
fi
if [[ "$package_manager" != "bun" && "$package_manager" != "npm" ]]; then
  echo "package manager must be bun or npm" >&2
  exit 65
fi
if ! command -v podman >/dev/null 2>&1; then
  echo "podman is required" >&2
  exit 69
fi
if [[ -n "$(find "$output_root" -mindepth 1 -maxdepth 1 -print -quit)" ]]; then
  echo "dependency output must be empty" >&2
  exit 73
fi

case "$project_root" in
  /|/home|/srv|/var|/usr|/etc) echo "refusing broad project root: $project_root" >&2; exit 65 ;;
esac
case "$soverain_root" in
  /|/home|/srv|/var|/usr|/etc) echo "refusing broad authority root: $soverain_root" >&2; exit 65 ;;
esac
case "$output_root" in
  /|/home|/srv|/var|/usr|/etc) echo "refusing broad output root: $output_root" >&2; exit 65 ;;
esac

# {<Preparation permits registry reads and disables lifecycle scripts. ^contract ^dependencies>}
# {<The archive excludes Soverain packages. ^invariant ^authority>}
exec podman run --rm \
  --read-only \
  --cap-drop=all \
  --security-opt=no-new-privileges \
  --userns=keep-id \
  --pids-limit=256 \
  --memory=4g \
  --cpus=2 \
  --tmpfs=/workspace:rw,nosuid,nodev,size=8589934592,mode=1777 \
  --tmpfs=/tmp:rw,nosuid,nodev,size=1073741824,mode=1777 \
  --volume="$project_root:/external-project:ro" \
  --volume="$soverain_root:/workspace/soverain2:ro" \
  --volume="$output_root:/dependency-output:rw" \
  --workdir=/workspace \
  "$verify_image" \
  /bin/sh -ceu '
    commit="$1"
    manager="$2"
    authority_packages_sha256="$3"
    actual="$(git -c safe.directory=/external-project -C /external-project rev-parse HEAD)"
    test "$actual" = "$commit"
    bun /workspace/soverain2/fleet/src/authority-packages.ts /workspace/soverain2 > /workspace/authority-packages.tsv
    test "$(sha256sum /workspace/authority-packages.tsv | cut -d" " -f1)" = "$authority_packages_sha256"
    mkdir -p /workspace/project
    git -c safe.directory=/external-project -C /external-project archive "$commit" > /workspace/project.tar
    tar -C /workspace/project -xf /workspace/project.tar
    cd /workspace/project
    if [ "$manager" = bun ]; then
      test -f bun.lock
      bun install --ignore-scripts --frozen-lockfile --cache-dir /workspace/bun-cache --backend=copyfile
    else
      test -f package-lock.json
      npm ci --ignore-scripts --no-audit --no-fund --cache /workspace/npm-cache
    fi
    find . -type d -path "*/node_modules/@soverain" -prune -exec rm -rf -- {} +
    find . -type d -path "*/node_modules/.bun/@soverain+*" -prune -exec rm -rf -- {} +
    find . -type l -path "*/node_modules/*" -lname "*@soverain*" -delete
    find . -type f -path "*/node_modules/*/package.json" -print > /workspace/dependency-package-json-paths
    while IFS= read -r package_json; do
      package_name="$(bun -e '\''const p=JSON.parse(await Bun.file(process.argv[1]).text()); process.stdout.write(typeof p.name === "string" ? p.name : "")'\'' "$package_json")"
      case "$package_name" in
        @soverain/*) echo "dependency tree contains a packaged Soverain authority: $package_json" >&2; exit 74 ;;
      esac
    done < /workspace/dependency-package-json-paths
    find . -type d -name node_modules -prune -print0 > /workspace/dependency-paths
    test -s /workspace/dependency-paths
    tar --null -cf /dependency-output/dependencies.tar -T /workspace/dependency-paths
    tar -tf /dependency-output/dependencies.tar > /workspace/dependency-archive-paths
    while IFS= read -r entry; do
      clean="${entry#./}"
      case "/$clean/" in
        *"/node_modules/@soverain/"*|*"/node_modules/.bun/@soverain+"*) echo "dependency archive contains Soverain package material: $entry" >&2; exit 74 ;;
      esac
    done < /workspace/dependency-archive-paths
  ' prepare "$consumer_commit" "$package_manager" "$authority_packages_sha256"
