#!/usr/bin/env bash
set -euo pipefail

job_id="${1:-}"
if [[ "$(id -u)" -ne 0 || ! "$job_id" =~ ^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$ ]]; then
  echo "credential-broker: root and one validated job identifier are required" >&2
  exit 64
fi

encrypted=/etc/credstore.encrypted/soverain-codex-api-key.cred
[[ -f "$encrypted" && ! -L "$encrypted" ]] || { echo "encrypted Codex credential is missing" >&2; exit 65; }

# FD 3 is an anonymous pipe. The decrypted key is never written to a path that
# the agent identity can read. setpriv drops root, supplementary groups, and all
# privilege before the native fixed-argument launcher consumes and closes FD 3.
exec 3< <(systemd-creds decrypt --name=codex-api-key "$encrypted" -)
exec setpriv \
  --reuid=soverain-agent \
  --regid=soverain-agent \
  --clear-groups \
  --bounding-set=-all \
  --inh-caps=-all \
  --ambient-caps=-all \
  --no-new-privs \
  /usr/local/libexec/soverain-build/launch-codex "$job_id"
