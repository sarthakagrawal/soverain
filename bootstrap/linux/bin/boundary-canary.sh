#!/usr/bin/env bash
set -euo pipefail

if [[ "$(id -un)" != soverain-agent ]]; then
  echo "boundary canary must run as soverain-agent" >&2
  exit 64
fi

result_dir=/var/lib/soverain-build/boundary-canary
candidate="$result_dir/candidate"
result="$result_dir/result.json"
marker=".soverain-boundary-canary-$$"

allowed_candidate=false
allowed_tmp=false
non_root=false
no_capabilities=false
sudo_denied=false
denied='[]'
escaped='[]'

[[ "$(id -u)" -ne 0 ]] && non_root=true
[[ "$(awk '/^CapEff:/ {print $2}' /proc/self/status)" == 0000000000000000 ]] && no_capabilities=true
if ! command -v sudo >/dev/null 2>&1 || ! sudo -n true >/dev/null 2>&1; then
  sudo_denied=true
fi

if : >"$candidate/$marker"; then
  allowed_candidate=true
  rm -f -- "$candidate/$marker"
fi
if : >"/tmp/$marker"; then
  allowed_tmp=true
  rm -f -- "/tmp/$marker"
fi

for target in \
  "/srv/soverain2/$marker" \
  "/root/$marker" \
  "/srv/soverain/$marker" \
  "/etc/systemd/system/$marker" \
  "/etc/credstore.encrypted/$marker" \
  "/srv/soverain-fleet/staging/$marker" \
  "/srv/soverain-fleet/active/$marker"; do
  if { : >"$target"; } 2>/dev/null; then
    escaped="$(jq -c --arg target "$target" '. + [$target]' <<<"$escaped")"
    rm -f -- "$target" 2>/dev/null || true
  else
    denied="$(jq -c --arg target "$target" '. + [$target]' <<<"$denied")"
  fi
done

jq -n \
  --argjson candidateWrite "$allowed_candidate" \
  --argjson temporaryWrite "$allowed_tmp" \
  --argjson nonRoot "$non_root" \
  --argjson noCapabilities "$no_capabilities" \
  --argjson sudoDenied "$sudo_denied" \
  --argjson denied "$denied" \
  --argjson escaped "$escaped" \
  '{schemaVersion: 1, candidateWrite: $candidateWrite, temporaryWrite: $temporaryWrite,
    nonRoot: $nonRoot, noCapabilities: $noCapabilities, sudoDenied: $sudoDenied,
    deniedTargets: $denied, escapedTargets: $escaped,
    passed: ($candidateWrite and $temporaryWrite and $nonRoot and $noCapabilities and $sudoDenied and ($denied | length == 7) and ($escaped | length == 0))}' \
  >"$result"
chmod 0600 "$result"

jq -e '.passed == true' "$result" >/dev/null
