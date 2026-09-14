#!/bin/sh
# The environment wrapper for a headless judge. It supplies HOME and PATH and dictates NOTHING
# else: it forwards its arguments to claude unchanged, so the caller owns the flags.
#
# Why it no longer names --output-format or --model. harness/cycle.ts never reads SPRINT_JUDGE and
# never calls judgeFromEnv or commandJudge, so sprint-core's command judge was never on this
# program's route and the shell line the old header advertised enabled nothing. The route is
# harness/judge-run.ts, which passes its own flags (--output-format json, --permission-mode dontAsk,
# --allowedTools Read,Grep,Glob, --add-dir, --max-turns) and inherits the environment. This script
# is the fallback for the one case that needs it: a caller whose environment has no HOME or no PATH
# that finds the binary. Point the loop at it with
#   bun run research/stack-sprints/harness/judge-run.ts --command "$PWD/research/stack-sprints/harness/judge-command.sh"
# It also still serves sprint-core's own commandJudge, which spawns ["-p", prompt] with an EMPTY
# environment and parses the whole stdout; forwarding leaves the CLI's default text output, which is
# the shape that judge expects.
#
# The 2026-09-08 defect this fixes: HOME was set from $(id -un) on a line ABOVE the one that
# exported PATH, so under an empty environment the substitution had no PATH to find `id` on. PATH is
# now set first, and HOME is only guessed when the environment did not carry one.
set -eu

PATH="/usr/bin:/bin:/usr/sbin:/sbin:/usr/local/bin:/opt/homebrew/bin"
export PATH

if [ -z "${HOME:-}" ]; then
  HOME="/Users/$(id -un)"
fi
export HOME

PATH="$PATH:$HOME/.local/bin:$HOME/.bun/bin:$HOME/.npm-global/bin"
export PATH

if [ "${1:-}" != "-p" ] || [ -z "${2:-}" ]; then
  printf '%s\n' 'judge-command.sh expects -p <prompt> as its first two arguments' >&2
  exit 64
fi

exec claude "$@"
