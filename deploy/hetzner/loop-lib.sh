#!/usr/bin/env bash
# loop-lib.sh — shared state functions for the soverain/loop@1 handshake protocol.
# Sourced by checkpoint-push.sh, poll-for-review.sh, fable-review.sh.
# Protocol spec: plans/hetzner-sol-autonomous-loop.md §2.
#
# State is derived ONLY from the origin/main tree (git ls-tree after git fetch),
# never from local memory — that is what makes every operation idempotent and
# crash-safe. Requires: git (external dependency; installed by bootstrap.sh).

set -euo pipefail

LOOP_REMOTE="${LOOP_REMOTE:-origin}"
LOOP_BRANCH="${LOOP_BRANCH:-main}"
LOOP_REF="${LOOP_REMOTE}/${LOOP_BRANCH}"

# Fetch the bus. Network + SSH deploy key are external dependencies (SETUP_GUIDE §2).
loop_fetch() {
  git fetch --quiet "$LOOP_REMOTE" "$LOOP_BRANCH"
}

# Highest checkpoint id present on origin/main (0 if none). 10# guards octal.
loop_latest_checkpoint() {
  local max=0 name id
  while IFS= read -r name; do
    id="${name##*/}"
    if [[ "$id" =~ ^[0-9]{4}$ ]] && (( 10#$id > max )); then max=$((10#$id)); fi
  done < <(git ls-tree --name-only "$LOOP_REF" telemetry/checkpoints/ 2>/dev/null || true)
  echo "$max"
}

# Highest review id present on origin/main (0 if none).
loop_latest_review() {
  local max=0 name id
  while IFS= read -r name; do
    id="${name##*/}"; id="${id%.json}"
    if [[ "$id" =~ ^[0-9]{4}$ ]] && (( 10#$id > max )); then max=$((10#$id)); fi
  done < <(git ls-tree --name-only "$LOOP_REF" telemetry/reviews/ 2>/dev/null || true)
  echo "$max"
}

# Kill switch: deploy/hetzner/KILL present on origin/main → the loop is halted.
# Only a human push (or fable-review.sh acting on a `halt` verdict) creates it.
loop_kill_switch() {
  git cat-file -e "${LOOP_REF}:deploy/hetzner/KILL" 2>/dev/null
}

# Zero-pad a numeric id to 4 digits.
loop_pad() { printf '%04d' "$1"; }

# Validate the R <= C <= R+1 invariant; echoes state name; returns 1 on CORRUPT.
loop_state() {
  local c r
  c="$(loop_latest_checkpoint)"
  r="$(loop_latest_review)"
  if loop_kill_switch; then echo "HALTED"; return 0; fi
  if (( c == r )); then echo "BUILD"; return 0; fi
  if (( c == r + 1 )); then echo "REVIEW"; return 0; fi
  echo "CORRUPT (C=$c R=$r)"; return 1
}
