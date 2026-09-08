#!/bin/sh
# The command-judge adapter for sprint-core.
#
# sprint-core's commandJudge spawns SPRINT_JUDGE_COMMAND with an EMPTY environment and the
# arguments ["-p", "<rendered tissue prompt>"], and reads one JSON object {verdict, rationale}
# from stdout. With no environment there is no HOME and no PATH, so this script supplies both
# and execs claude headless with text output, so the JSON object is the whole stdout.
#
# Enable, from the repository root, before running cycle.ts:
#   SPRINT_JUDGE=command SPRINT_JUDGE_COMMAND="$PWD/research/stack-sprints/harness/judge-command.sh" \
#     bun run research/stack-sprints/harness/cycle.ts --label <cycle>
#
# Unverified from inside an agent session: the permission layer of 2026-09-08 denied a nested
# claude invocation. Verifying it is one run on the owner's shell; program.rn §6 records it as his act.
set -eu
HOME="${HOME:-/Users/$(id -un)}"
export HOME
PATH="/usr/bin:/bin:/usr/local/bin:$HOME/.local/bin:$HOME/.bun/bin"
export PATH
if [ "${1:-}" != "-p" ] || [ -z "${2:-}" ]; then
  printf '%s\n' '{"verdict":"abstain","rationale":"judge-command.sh expects -p <prompt>"}'
  exit 0
fi
exec claude -p "$2" --output-format text --model opus
