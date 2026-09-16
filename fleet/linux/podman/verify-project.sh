#!/usr/bin/env bash
set -euo pipefail

if [[ "$(uname -s)" != "Linux" ]]; then
  echo "fleet verification is Linux-only" >&2
  exit 64
fi
if [[ "$(id -u)" -eq 0 ]]; then
  echo "fleet verification requires a non-root verifier account" >&2
  exit 77
fi
if [[ $# -ne 8 ]]; then
  echo "usage: verify-project.sh PROJECT_ROOT SOVERAIN2_ROOT ACCEPTANCE_COMMAND BUNDLE_ROOT ARCHIVE_SHA256 CONSUMER_COMMIT AUTHORITY_PACKAGES_SHA256 EXECUTION_NONCE" >&2
  exit 64
fi

project_root="$(realpath -- "$1")"
soverain_root="$(realpath -- "$2")"
acceptance_command="$3"
bundle_root="$(realpath -- "$4")"
archive_sha256="$5"
consumer_commit="$6"
authority_packages_sha256="$7"
execution_nonce="$8"
# {<Read-only Git metadata lets the archived consumer and canonical worktree inspect their exact existing histories. ^contract ^authority>}
consumer_git_common="$(realpath -- "$(git -C "$project_root" rev-parse --path-format=absolute --git-common-dir)")"
authority_git_common="$(realpath -- "$(git -C "$soverain_root" rev-parse --path-format=absolute --git-common-dir)")"
verify_image="${SOVERAIN_VERIFY_IMAGE:-}"

if [[ ! "$verify_image" =~ ^(sha256:[0-9a-f]{64}|[^[:space:]@]+@sha256:[0-9a-f]{64})$ ]]; then
  echo "SOVERAIN_VERIFY_IMAGE must be an immutable sha256 image identity" >&2
  exit 65
fi
if [[ ! "$archive_sha256" =~ ^[0-9a-f]{64}$ || ! "$consumer_commit" =~ ^[0-9a-f]{40,64}$ || ! "$authority_packages_sha256" =~ ^[0-9a-f]{64}$ || ! "$execution_nonce" =~ ^[0-9a-f]{32}$ ]]; then
  echo "bundle or consumer identity is invalid" >&2
  exit 65
fi
if ! command -v podman >/dev/null 2>&1; then
  echo "podman is required" >&2
  exit 69
fi
if [[ "$(sha256sum "$bundle_root/dependencies.tar" | cut -d' ' -f1)" != "$archive_sha256" ]]; then
  echo "dependency archive digest differs" >&2
  exit 74
fi

case "$project_root" in
  /|/home|/srv|/var|/usr|/etc) echo "refusing broad project root: $project_root" >&2; exit 65 ;;
esac
case "$soverain_root" in
  /|/home|/srv|/var|/usr|/etc) echo "refusing broad authority root: $soverain_root" >&2; exit 65 ;;
esac
case "$bundle_root" in
  /|/home|/srv|/var|/usr|/etc) echo "refusing broad bundle root: $bundle_root" >&2; exit 65 ;;
esac
for git_common in "$consumer_git_common" "$authority_git_common"; do
  case "$git_common" in
    /|/home|/srv|/var|/usr|/etc) echo "refusing broad Git metadata root: $git_common" >&2; exit 65 ;;
  esac
done

# {<Verification archives one clean consumer commit. ^contract ^consumer-identity>}
# {<Source trees and the dependency archive are read-only inputs. Extracted consumer and dependency copies occupy disposable writable scratch; execution stays networkless. ^contract ^dependencies ^sandbox-mount>}
# {<Soverain exports resolve through canonical read-only links. ^invariant ^authority>}
exec podman run --rm \
  --network=none \
  --read-only \
  --cap-drop=all \
  --security-opt=no-new-privileges \
  --userns=keep-id \
  --pids-limit=512 \
  --memory=8g \
  --cpus=4 \
  --tmpfs=/workspace:rw,nosuid,nodev,size=8589934592,mode=1777 \
  --tmpfs=/tmp:rw,nosuid,nodev,size=1073741824,mode=1777 \
  --volume="$project_root:/external-project:ro" \
  --volume="$soverain_root:/workspace/soverain2:ro" \
  --volume="$bundle_root:/dependency-bundle:ro" \
  --volume="$consumer_git_common:$consumer_git_common:ro" \
  --volume="$authority_git_common:$authority_git_common:ro" \
  --workdir=/workspace \
  --env=SOVERAIN2_ROOT=/workspace/soverain2 \
  --env=CI=1 \
  "$verify_image" \
  /bin/sh -ceu '
    command="$1"
    archive_sha="$2"
    commit="$3"
    authority_packages_sha256="$4"
    execution_nonce="$5"
    actual="$(git -c safe.directory=/external-project -C /external-project rev-parse HEAD)"
    test "$actual" = "$commit"
    test "$(sha256sum /dependency-bundle/dependencies.tar | cut -d" " -f1)" = "$archive_sha"
    mkdir -p /workspace/project /workspace/home
    git -c safe.directory=/external-project -C /external-project archive "$commit" > /workspace/project.tar
    tar -C /workspace/project -xf /workspace/project.tar
    test ! -e /workspace/project/.git && test ! -L /workspace/project/.git
    ln -s /external-project/.git /workspace/project/.git
    test "$(git -C /workspace/project rev-parse HEAD)" = "$commit"
    git -C /workspace/soverain2 rev-parse --verify HEAD^{commit} > /dev/null
    tar -tf /dependency-bundle/dependencies.tar > /workspace/dependency-paths
    while IFS= read -r entry; do
      clean="${entry#./}"
      # {<Tar appends one slash to directory names; remove that marker before path validation. ^why>}
      clean="${clean%/}"
      case "$clean" in
        node_modules|node_modules/*|*/node_modules|*/node_modules/*) ;;
        *) echo "dependency archive contains a non-node_modules path: $entry" >&2; exit 74 ;;
      esac
      case "/$clean/" in
        */../*|*//* ) echo "dependency archive contains an unsafe path: $entry" >&2; exit 74 ;;
      esac
      case "/$clean/" in
        *"/node_modules/@soverain/"*|*"/node_modules/.bun/@soverain+"*) echo "dependency archive contains Soverain package material: $entry" >&2; exit 74 ;;
      esac
    done < /workspace/dependency-paths
    tar --no-same-owner --no-same-permissions -C /workspace/project -xf /dependency-bundle/dependencies.tar
    cd /workspace/project
    find . -type f -path "*/node_modules/*/package.json" -print > /workspace/dependency-package-json-paths
    while IFS= read -r package_json; do
      package_name="$(bun -e '\''const p=JSON.parse(await Bun.file(process.argv[1]).text()); process.stdout.write(typeof p.name === "string" ? p.name : "")'\'' "$package_json")"
      case "$package_name" in
        @soverain/*) echo "dependency tree contains a packaged Soverain authority: $package_json" >&2; exit 74 ;;
      esac
    done < /workspace/dependency-package-json-paths
    bun /workspace/soverain2/fleet/src/authority-packages.ts /workspace/soverain2 > /workspace/authority-packages.tsv
    test "$(sha256sum /workspace/authority-packages.tsv | cut -d" " -f1)" = "$authority_packages_sha256"
    mkdir -p node_modules/@soverain
    while IFS="$(printf "\t")" read -r name package_path package_digest; do
      short="${name#@soverain/}"
      test "$name" = "@soverain/$short"
      test "$(sha256sum "/workspace/soverain2/$package_path/package.json" | cut -d" " -f1)" = "$package_digest"
      test ! -e "node_modules/@soverain/$short" && test ! -L "node_modules/@soverain/$short"
      ln -s "/workspace/soverain2/$package_path" "node_modules/@soverain/$short"
    done < /workspace/authority-packages.tsv
    check_authority_links() {
      test "$SOVERAIN2_ROOT" = /workspace/soverain2
      test "$(sha256sum /workspace/authority-packages.tsv | cut -d" " -f1)" = "$authority_packages_sha256"
      find /workspace/project -type d -path "*/node_modules/@soverain" -print > /workspace/authority-scope-paths
      while IFS= read -r scope; do
        for link in "$scope"/*; do
          test -L "$link"
          target="$(realpath -- "$link")"
          case "$target" in /workspace/soverain2/packages/*) ;; *) echo "noncanonical Soverain package link: $link" >&2; exit 74 ;; esac
          package_name="$(bun -e '\''const p=JSON.parse(await Bun.file(process.argv[1]).text()); process.stdout.write(p.name ?? "")'\'' "$target/package.json")"
          test "$package_name" = "@soverain/${link##*/}"
        done
      done < /workspace/authority-scope-paths
    }
    export HOME=/workspace/home
    export NODE_OPTIONS="${NODE_OPTIONS:+$NODE_OPTIONS }--preserve-symlinks"
    check_authority_links
    printf "FLEET_EXECUTION_METADATA\t%s\tlinux\t%s\t%s\t%s\n" "$execution_nonce" "$(uname -m)" "$(bun --version)" "$(node --version)"
    set +e
    /bin/sh -ceu "$command"
    status="$?"
    set -e
    check_authority_links
    exit "$status"
  ' verify "$acceptance_command" "$archive_sha256" "$consumer_commit" "$authority_packages_sha256" "$execution_nonce"
