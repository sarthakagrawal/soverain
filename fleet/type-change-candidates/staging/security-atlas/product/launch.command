#!/bin/zsh
set -euo pipefail
atlas_app_root="${0:A:h}"
: "${SOVERAIN2_ROOT:?Set SOVERAIN2_ROOT to the fleet-provided canonical checkout before launching.}"
export ATLAS_APP_ROOT="$atlas_app_root"
export ATLAS_BUN="${ATLAS_BUN:-$(command -v bun)}"
export ATLAS_DATA_ROOT="${ATLAS_DATA_ROOT:-$atlas_app_root/.local/vault}"
atlas_binary="$atlas_app_root/src-tauri/target/debug/bundle/macos/Security Atlas.app/Contents/MacOS/security-atlas"
[[ -x "$atlas_binary" ]] || { print 'Build the local Mac application first.'; exit 1; }
print "Security Atlas vault: $ATLAS_DATA_ROOT"
exec "$atlas_binary"
