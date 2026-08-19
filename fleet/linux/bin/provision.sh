#!/usr/bin/env bash
set -euo pipefail

if [[ "$(uname -s)" != "Linux" || "$(id -u)" -ne 0 ]]; then
  echo "run as root on Linux" >&2
  exit 64
fi
if [[ $# -ne 1 ]]; then
  echo "usage: provision.sh /path/to/soverain2-kit-source" >&2
  exit 64
fi

kit_root="$(realpath -- "$1")"
for command in useradd groupadd install systemctl podman git; do
  command -v "$command" >/dev/null 2>&1 || { echo "missing required command: $command" >&2; exit 69; }
done

getent group soverain-promote >/dev/null || groupadd --system soverain-promote
getent group soverain-read >/dev/null || groupadd --system soverain-read
for group in soverain-human soverain-agent soverain-builder soverain-runtime; do
  getent group "$group" >/dev/null || groupadd --system "$group"
done
for user in soverain-human soverain-agent soverain-builder soverain-runtime; do
  if ! id "$user" >/dev/null 2>&1; then
    shell=/usr/sbin/nologin
    [[ "$user" == soverain-human ]] && shell=/bin/bash
    useradd --system --create-home --gid "$user" --shell "$shell" "$user"
  fi
done
usermod --gid soverain-human --shell /bin/bash soverain-human
for user in soverain-agent soverain-builder soverain-runtime; do
  usermod --gid "$user" --shell /usr/sbin/nologin "$user"
done
usermod -a -G soverain-promote soverain-human
usermod -a -G soverain-read soverain-builder
usermod -a -G soverain-read soverain-runtime

install -d -o soverain-human -g soverain-read -m 2750 /srv/soverain2
install -d -o soverain-agent -g soverain-builder -m 2750 /srv/soverain-candidates
install -d -o soverain-builder -g soverain-promote -m 2750 /srv/soverain-fleet/staging
install -d -o root -g soverain-runtime -m 2750 /srv/soverain-fleet/active
install -d -o soverain-builder -g soverain-builder -m 0750 /srv/soverain-consumers
install -d -o root -g soverain-runtime -m 0750 /var/lib/soverain-fleet
install -d -o root -g soverain-runtime -m 2750 /var/lib/soverain-fleet/receipts
install -d -o root -g root -m 0755 /usr/local/libexec/soverain-fleet
install -d -o root -g soverain-promote -m 0750 /etc/soverain-fleet

install -o root -g root -m 0755 "$kit_root/fleet/linux/podman/verify-project.sh" /usr/local/libexec/soverain-fleet/verify-project
install -o root -g root -m 0755 "$kit_root/fleet/linux/podman/prepare-dependencies.sh" /usr/local/libexec/soverain-fleet/prepare-dependencies
install -o root -g root -m 0755 "$kit_root/fleet/linux/bin/run-promotion-request.sh" /usr/local/libexec/soverain-fleet/run-promotion-request
install -o root -g root -m 0755 "$kit_root/fleet/linux/bin/run-consumer.sh" /usr/local/libexec/soverain-fleet/run-consumer
install -o root -g root -m 0755 "$kit_root/fleet/linux/bin/doctor.sh" /usr/local/libexec/soverain-fleet/doctor
install -o root -g root -m 0644 "$kit_root/fleet/linux/systemd/soverain-fleet-promote.service" /etc/systemd/system/soverain-fleet-promote.service
install -o root -g root -m 0644 "$kit_root/fleet/linux/systemd/soverain-fleet-consumer@.service" /etc/systemd/system/soverain-fleet-consumer@.service

if [[ ! -f /etc/soverain-fleet/allowed_signers ]]; then
  install -o soverain-human -g soverain-promote -m 0640 /dev/null /etc/soverain-fleet/allowed_signers
fi
systemctl daemon-reload

echo "Fleet kit installed but inactive. The human owner must install the authority checkout, ratify the protected manifest, add the FIDO public key, build a digest-addressed verifier image, and pass /usr/local/libexec/soverain-fleet/doctor before enabling promotion."
