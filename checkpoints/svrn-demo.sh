#!/usr/bin/env bash
set -euo pipefail

repo_root="$(cd "$(dirname "$0")/.." && pwd)"
demo_root="$(mktemp -d "${TMPDIR:-/tmp}/svrn-demo.XXXXXX")"
workspace="$demo_root/SVRN-demo"
demo_home="$demo_root/home"
if [[ "${SVRN_DEMO_KEEP:-0}" == "1" ]]; then printf '%s\n' "$demo_root"; else trap 'rm -rf "$demo_root"' EXIT; fi
mkdir -p "$workspace" "$demo_home/.claude/agents" "$demo_home/.codex"
cd "$repo_root"

bun run svrn -- config init --workspace "$workspace"
printf '%s\n' '{"schemaVersion":"renown/registry@2","dimensions":{"salience":{"scale":"ordinal","encoding":"integer","integersOnly":true,"domain":{"lo":"0","hi":"100","loClosed":true,"hiClosed":true},"pool":"none"}},"tags":{"salience":{"dimension":"salience","modifierKinds":["scalar"]}},"entities":{},"propositions":{},"adapters":{},"poolPolicies":{}}' > "$workspace/renown-registry.json"

cat > "$workspace/guidance.rn" <<'RN'
{<Make every interface reversible. ^product-philosophy>}

{<Consider a semantic cache. ^principle ^confidence[0.6]>}
RN

cat > "$workspace/agent.rn" <<'RN'
{<record: agent
schema: svrn/agent@1
name: reviewer
description: Reviews candidates
tools: Read
model: fable
^agent-definition>}

{<Review the exact receipt. ^to(claude-agents(reviewer))>}
RN

cat > "$workspace/decision.rn" <<'RN'
{<record: design-question
schema: soverain/design-question@1
id: use-semantic-cache
kind: question
status: open
phase: demo
title: Use semantic cache
question: Should the cache be adopted?
whyFundamental: It sets the storage boundary.
options: yes — adopt || no — defer
recommendation: Adopt the reversible cache.
defaultIfUnanswered: defer
unblocks: demo
answer:
^design-question>}
RN

cat > "$workspace/inbox.rn" <<'RN'
{<Implement the verified stack improvement. ^to(soverain2)>}
RN

cat > "$demo_home/.claude/agents/reviewer.md" <<'MD'
---
name: reviewer
description: Hand-written frontmatter
tools: Read
model: fable
---

Hand-written body.
MD

git -C "$workspace" init -q
git -C "$workspace" config user.name "SVRN Demo"
git -C "$workspace" config user.email "svrn-demo@example.test"
git -C "$workspace" add .
git -C "$workspace" commit -qm baseline
bun -e 'import { createRnd } from "./packages/renown-rnd/src/index.ts"; const path = process.argv.at(-1); if (path === undefined) throw new Error("missing path"); const result = createRnd(path, "Projected guidance", ["{<Use projections for bounded context. ^principle>}\n"], () => "11111111-1111-4111-8111-111111111111"); if (!result.ok) throw new Error(result.message);' "$workspace/projected.rnd"

bun run svrn -- registry upgrade --workspace "$workspace" --json > "$demo_root/registry.json"
bun run svrn -- decisions --workspace "$workspace" --json > "$demo_root/decisions.json"
grep -q '"id": "use-semantic-cache"' "$demo_root/decisions.json"
bun run svrn -- decide use-semantic-cache yes --words "Adopt it." --workspace "$workspace" --date 2026-08-21 --json > "$demo_root/ruling.json"
grep -q '^status: answered$' "$workspace/decision.rn"
bun run svrn -- propagate --workspace "$workspace" --home "$demo_home" --dry-run --json > "$demo_root/dry-run.json"
test ! -e "$demo_home/.claude/CLAUDE.md"
bun run svrn -- propagate --workspace "$workspace" --home "$demo_home" --json > "$demo_root/applied.json"

claude="$demo_home/.claude/CLAUDE.md"
brief="$demo_home/.claude/CLAUDE.svrn.rn"
agent="$demo_home/.claude/agents/reviewer.md"
test -f "$claude"
test -f "$brief"
grep -q 'Make every interface reversible.' "$claude"
grep -q 'Use projections for bounded context.' "$claude"
if grep -Eq '\^|\{<' "$claude"; then exit 1; fi
grep -q '\^confidence\[0.6\]' "$brief"
grep -q '^description: Hand-written frontmatter$' "$agent"
grep -q 'Review the exact receipt.' "$agent"
test "$(find "$demo_home/dev/soverain2/svrn-inbox" -name '*.rn' -type f | wc -l | tr -d ' ')" -ge 1
bun -e 'const value = JSON.parse(await Bun.file(process.argv.at(-1)).text()); for (const name of ["confidence","salience","probability","enjoyment","excitement"]) if (value.dimensions[name]?.scale !== "probability") throw new Error(name); if (value.adapters.svrn3.manifest !== "svrn/config.rn") throw new Error("adapter");' "$workspace/renown-registry.json"
bun run svrn -- propagate --workspace "$workspace" --home "$demo_home" --json > "$demo_root/second.json"
grep -q '"written": \[\]' "$demo_root/second.json"
