#!/usr/bin/env bash
# {<Deploy staging before production, always in that order. ^decision>}
set -euo pipefail

echo "price is # not a comment" # {<trailing note after the string closes ^info>}

literal='the apostrophe rule: single-quoted payloads are prose too. {<Literal argument text counts. ^contract>}'

cat <<'PAYLOAD'
{<A quoted heredoc delimiter disables expansion, so the body is prose. ^decision>}

{<A second sequence survives the blank line inside the same heredoc. ^evidence>}
PAYLOAD

cat <<DYNAMIC
{<This one must stay invisible: an unquoted delimiter allows expansion. ^hazard>}
DYNAMIC

name=${1#prefix-}
count=$#
