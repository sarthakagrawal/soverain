#!/usr/bin/env bash
# poll-for-review.sh — Sol-side: block until Fable's review of the outstanding
# checkpoint appears on origin/main (or timeout / kill switch).
# Protocol: plans/hetzner-sol-autonomous-loop.md §2, §5.
#
# Usage:
#   deploy/hetzner/poll-for-review.sh [--checkpoint NNNN] [--timeout-hours 24]
#   (default checkpoint = the latest one on origin/main)
#
# Exit codes the Sol agent branches on:
#   0 = review received, verdict proceed / proceed-with-changes; local main is
#       fast-forwarded to include Fable's plan edits — clear context and resume
#   3 = timeout: no review within the window; do NOT proceed, do NOT self-review
#   5 = kill switch present — stop entirely
#   7 = review received with verdict `halt` — stop entirely
#   6 = protocol state corrupt / non-FF pull — human inspection
#   2 = infrastructure error
#
# External dependencies: git + SSH deploy key (bootstrap.sh); network to GitHub.
set -euo pipefail

cd "$(git rev-parse --show-toplevel)"
# shellcheck source=loop-lib.sh
source deploy/hetzner/loop-lib.sh

TARGET="" TIMEOUT_HOURS=24
while [[ $# -gt 0 ]]; do
  case "$1" in
    --checkpoint)    TARGET="$2"; shift 2 ;;
    --timeout-hours) TIMEOUT_HOURS="$2"; shift 2 ;;
    *) echo "unknown arg: $1" >&2; exit 2 ;;
  esac
done

loop_fetch
C="$(loop_latest_checkpoint)"
if [[ -z "$TARGET" ]]; then TARGET="$(loop_pad "$C")"; fi
if (( 10#$TARGET == 0 )); then echo "no checkpoint exists on $LOOP_REF" >&2; exit 2; fi

DEADLINE=$(( $(date +%s) + TIMEOUT_HOURS * 3600 ))
SLEEP=30   # backoff: 30s doubling to a 300s cap — polite to GitHub, prompt enough
echo "polling $LOOP_REF for telemetry/reviews/${TARGET}.json (timeout ${TIMEOUT_HOURS}h)" >&2

while true; do
  loop_fetch
  loop_kill_switch && { echo "KILL switch present — halting" >&2; exit 5; }

  R="$(loop_latest_review)"
  if (( R >= 10#$TARGET )); then
    # Review is out. Take Fable's edits; a non-FF pull means protocol corruption.
    git pull --ff-only "$LOOP_REMOTE" "$LOOP_BRANCH" || {
      echo "non-fast-forward pull — protocol corrupt; human inspection required" >&2
      exit 6
    }
    MARKER="telemetry/reviews/${TARGET}.json"
    VERDICT="$(M="$MARKER" bun -e '
      const j = JSON.parse(await Bun.file(process.env.M).text());
      console.log(j.verdict ?? "missing");' 2>/dev/null || echo "unreadable")"
    echo "review $TARGET received: verdict=$VERDICT (log: $(M="$MARKER" bun -e '
      const j = JSON.parse(await Bun.file(process.env.M).text());
      console.log(j.reviewLog ?? "?");' 2>/dev/null || echo '?'))" >&2
    case "$VERDICT" in
      proceed|proceed-with-changes) exit 0 ;;
      halt) exit 7 ;;
      *) echo "unrecognized verdict '$VERDICT' — treating as corrupt" >&2; exit 6 ;;
    esac
  fi

  if (( $(date +%s) >= DEADLINE )); then
    echo "timeout: no review for checkpoint $TARGET within ${TIMEOUT_HOURS}h" >&2
    exit 3
  fi
  sleep "$SLEEP"
  (( SLEEP = SLEEP * 2 > 300 ? 300 : SLEEP * 2 ))
done
