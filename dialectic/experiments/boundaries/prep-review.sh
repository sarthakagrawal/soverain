#!/bin/bash
# usage: prep-review.sh <id> <experiment-file>
set -e
R=/Users/atlantic-01/dev/soverain2/.worktrees/dd-orch-buterin
S=/private/tmp/claude-501/-Users-atlantic-01-dev-soverain2/7876a3c7-d54b-42ff-bc9a-0bfff017a2c8/scratchpad/orch-buterin-2
id="$1"; exp="$2"
W=/Users/atlantic-01/dev/soverain2/.worktrees/dd-eng-$id
agent="eng-$id-sol"
cd "$R"
arm=$(bun -e "const h=new Bun.CryptoHasher('sha256');h.update('X1'+'$agent');const b=h.digest()[0];console.log((b%2===0?'A':'B')+' '+b)")
A=${arm%% *}; B=${arm##* }
armlc=$(echo "$A" | tr 'A-Z' 'a-z')
if ! grep -q "agent: $agent" dialectic/experiments/X1-assignments.rn; then
cat >> dialectic/experiments/X1-assignments.rn <<LEDGER

{<record: assignment
experiment: X1-preamble-compression
agent: $agent
arm: $A
first-byte: $B
wave: 2
^assignment ^arm-$armlc>}
LEDGER
bun run packages/renown-index/src/cli.ts check dialectic/experiments/X1-assignments.rn --profile markdown
git add dialectic/experiments/X1-assignments.rn
git commit -q -m "docs(dialectic): experiments — the $agent draw, written before dispatch"
fi
mkdir -p "$W/dialectic/review/$id"
BASE=$(git rev-parse HEAD)
bun run dialectic/prompts/render-codex.ts --id "$id" --role reviewer --experiment "dialectic/experiments/$exp" --worktree "$W" --branch "dd/eng-$id" --base "$BASE" --agent "$agent" --model gpt-5.6-sol --stamp 2026-09-09-0600
cat "$S/reviewer-boundary.txt" >> "dialectic/prompts/rendered/$agent.md"
git add dialectic/prompts/rendered/$agent.md && git commit -q -m "docs(dialectic): experiments — the $agent reviewer prompt"
echo "READY dialectic/prompts/rendered/$agent.md arm=$A"
