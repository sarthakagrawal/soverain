#!/usr/bin/env bash
set -euo pipefail

request=/var/lib/soverain-fleet/promotion-request.json
if [[ ! -f "$request" ]]; then
  echo "missing $request" >&2
  exit 66
fi
owner="$(stat -c %U "$request")"
mode="$(stat -c %a "$request")"
if [[ "$owner" != "soverain-human" || "$mode" != "640" ]]; then
  echo "promotion request must be owned by soverain-human with mode 640" >&2
  exit 77
fi

exec /usr/bin/env -i \
  PATH=/usr/local/bin:/usr/bin:/bin \
  SOVERAIN2_ROOT=/srv/soverain2 \
  /usr/bin/env bun /srv/soverain2/fleet/src/linux-promotion-entry.ts "$request"
