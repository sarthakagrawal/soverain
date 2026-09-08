#!/usr/bin/env bash
# provision-agents.sh -- create the named agent roster: one Codex home and one
# systemd unit template per agent, each home invisible to every other agent.
#
# Rationale (reviews/hetzner-box-review-20260907.rn, plans/fleet-sizing-20260908.rn):
# soverain-codex-build@.service hardcodes ONE CODEX_HOME shared by every instance,
# holding five SQLite stores including the agent's memories and session state, and
# lists it under ReadWritePaths=. Two concurrent jobs would share that state and
# each would hold write access to the other's Codex memory and auth cache. A named
# home per agent is what makes concurrency safe AND what lets each agent carry its
# own persistent identity and memory.
#
# The agent name is therefore also the concurrency slot: one job per agent at a time.
#
# Usage: provision-agents.sh [--roster "a b c"] [--dry-run]
set -euo pipefail

ROSTER="${SOVERAIN_AGENT_ROSTER:-ariel raza taiga hue kavi}"
DRY=0
while [[ $# -gt 0 ]]; do
  case "$1" in
    --roster) ROSTER="$2"; shift 2 ;;
    --dry-run) DRY=1; shift ;;
    *) echo "usage: provision-agents.sh [--roster \"a b c\"] [--dry-run]" >&2; exit 64 ;;
  esac
done

[[ "$(id -u)" -eq 0 ]] || { echo "provision-agents: must run as root" >&2; exit 64; }

HOMES=/var/lib/soverain-build/codex-homes
SEED=/var/lib/soverain-build/codex-home
TEMPLATE="$(dirname "$0")/../systemd/soverain-codex-agent@.service.in"
[[ -f "$TEMPLATE" ]] || TEMPLATE=/usr/local/share/soverain-build/soverain-codex-agent@.service.in
[[ -f "$TEMPLATE" ]] || { echo "provision-agents: unit template not found" >&2; exit 65; }
[[ -f "$SEED/auth.json" ]] || { echo "provision-agents: seed auth cache missing at $SEED/auth.json" >&2; exit 65; }

for a in $ROSTER; do
  [[ "$a" =~ ^[a-z][a-z0-9-]{0,31}$ ]] || { echo "provision-agents: invalid agent name '$a'" >&2; exit 64; }
done

run() { if [[ "$DRY" -eq 1 ]]; then echo "  would: $*"; else "$@"; fi; }

install -d -o root -g soverain-agent -m 0710 "$HOMES"

for a in $ROSTER; do
  echo "agent $a"
  # The home itself, and a private HOME inside it so $HOME is per-agent too.
  run install -d -o soverain-agent -g soverain-agent -m 0700 "$HOMES/$a"
  run install -d -o soverain-agent -g soverain-agent -m 0700 "$HOMES/$a/home"
  # Identity and memory files the operator authors live here and are never
  # overwritten by this script.
  run install -d -o soverain-agent -g soverain-agent -m 0700 "$HOMES/$a/identity"

  # Seed the ChatGPT auth cache and Codex config only if absent -- never clobber.
  if [[ ! -f "$HOMES/$a/auth.json" ]]; then
    run install -o soverain-agent -g soverain-agent -m 0600 "$SEED/auth.json" "$HOMES/$a/auth.json"
  fi
  if [[ ! -f "$HOMES/$a/config.toml" && -f "$SEED/config.toml" ]]; then
    run install -o soverain-agent -g soverain-agent -m 0600 "$SEED/config.toml" "$HOMES/$a/config.toml"
  fi

  # Every peer home is denied to this agent, and so is the legacy shared home.
  peer_deny=""
  for peer in $ROSTER; do
    [[ "$peer" == "$a" ]] && continue
    peer_deny+="InaccessiblePaths=-$HOMES/$peer"$'\n'
  done
  peer_deny="${peer_deny%$'\n'}"

  title="$(printf '%s' "${a:0:1}" | tr '[:lower:]' '[:upper:]')${a:1}"
  unit="/etc/systemd/system/soverain-codex-$a@.service"
  rendered="$(mktemp)"
  awk -v agent="$a" -v title="$title" -v deny="$peer_deny" '
    { gsub(/@@AGENT_TITLE@@/, title); gsub(/@@AGENT@@/, agent)
      if ($0 == "@@PEER_DENY@@") { print deny } else { print } }
  ' "$TEMPLATE" > "$rendered"
  if [[ "$DRY" -eq 1 ]]; then
    echo "  would install $unit"; rm -f "$rendered"
  else
    install -o root -g root -m 0644 "$rendered" "$unit"; rm -f "$rendered"
  fi
done

if [[ "$DRY" -eq 0 ]]; then
  systemctl daemon-reload
  for a in $ROSTER; do
    systemd-analyze verify "/etc/systemd/system/soverain-codex-$a@.service" 2>&1 \
      | grep -vE "CPUAccounting|xfs_scrub" || true
  done
  echo "roster provisioned: $ROSTER"
fi
