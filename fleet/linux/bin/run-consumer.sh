#!/usr/bin/env bash
set -euo pipefail

if [[ "$(uname -s)" != "Linux" || -z "${INVOCATION_ID:-}" ]]; then
  echo "direct launch refused; use soverain-fleet-consumer@.service" >&2
  exit 77
fi
if [[ $# -ne 1 || ! "$1" =~ ^[a-z0-9][a-z0-9._-]*$ ]]; then
  echo "usage: run-consumer.sh consumer-id" >&2
  exit 64
fi

exec /usr/bin/env -i \
  PATH=/usr/local/bin:/usr/bin:/bin \
  INVOCATION_ID="$INVOCATION_ID" \
  SOVERAIN2_ROOT=/srv/soverain2 \
  /usr/bin/env bun /srv/soverain2/fleet/src/linux-runtime-entry.ts "$1"
