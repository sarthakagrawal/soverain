#!/bin/sh
# guarded-send.sh — read the five-minute load and dispatch in ONE act.
#
# orch-buterin-4 failed the same way twice by deciding on one load reading and
# sending at another, with its own thinking in between; its rule was that a
# guard outside the act it guards is advice and not a guard. This script is
# that rule made runnable, and it is committed so the next scope inherits the
# mechanism rather than the habit.
#
# usage: guarded-send.sh <threshold> <log-file> <prompt-file> <out-file> <cwd> <model> -- <codex args...>
set -eu
THRESHOLD="$1"; LOG="$2"; PROMPT="$3"; OUT="$4"; CWD="$5"; MODEL="$6"; shift 6
[ "${1:-}" = "--" ] && shift
while :; do
  FIVE=$(uptime | sed 's/.*load averages*: //' | tr -d ',' | awk '{print $2}')
  # Fail CLOSED. A parse that yields a non-number must hold, never dispatch:
  # orch-buterin-5 measured a liveness check of its own that turned a tool
  # failure into the value zero and called a working agent dead. The same
  # shape here would call a loaded machine idle. Absent evidence is not
  # evidence of a low load.
  case "$FIVE" in
    ''|*[!0-9.]*|*.*.*) printf '%s HOLDING %s: could not parse a load from uptime, read [%s]\n' "$(date -u +%FT%TZ)" "$PROMPT" "$FIVE" >> "$LOG"; sleep 60; continue ;;
  esac
  UNDER=$(awk -v a="$FIVE" -v b="$THRESHOLD" 'BEGIN{print (a+0<b+0)?1:0}')
  if [ "$UNDER" = "1" ]; then
    printf '%s dispatching %s at five-minute load %s, threshold %s\n' "$(date -u +%FT%TZ)" "$PROMPT" "$FIVE" "$THRESHOLD" >> "$LOG"
    exec codex exec -m "$MODEL" -c model_reasoning_effort=max --sandbox workspace-write -C "$CWD" --skip-git-repo-check -o "$OUT" - < "$PROMPT"
  fi
  printf '%s holding %s at five-minute load %s, threshold %s\n' "$(date -u +%FT%TZ)" "$PROMPT" "$FIVE" "$THRESHOLD" >> "$LOG"
  sleep 60
done
