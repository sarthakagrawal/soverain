#!/usr/bin/env bun
/**
 * `bun run dialectic/prompts/render.ts --agent <id> --role <build-a|build-b|synthesis|approval> --person <key>
 *    --worktree <path> --branch <name> --base <sha> [--candidate <sha>] [--model "<name>"] [--stamp YYYY-MM-DD-HHMM]`
 *
 * {<Renders the exact prompt an agent of this program receives and writes it
 * to dialectic/prompts/rendered/<agent-id>.md, so what every agent was told is
 * a versioned byte string and not a memory of the orchestrator's. The
 * preamble arm is read from dialectic/experiments/X1-assignments.rn, never
 * chosen here: the draw happened before dispatch and this script only obeys
 * it. An agent id with no assignment is an error, not a default to arm A.
 * ^decision ^why ^pre-registration-obeyed>}
 */
import { readFileSync, writeFileSync } from "node:fs";

const argv = process.argv.slice(2);
function flag(name: string, fallback?: string): string {
  const i = argv.indexOf(name);
  if (i === -1 || argv[i + 1] === undefined) {
    if (fallback !== undefined) return fallback;
    process.stderr.write(`render: ${name} is required\n`);
    process.exit(2);
  }
  return argv[i + 1]!;
}

const agent = flag("--agent");
const role = flag("--role");
const person = flag("--person");
const worktree = flag("--worktree");
const branch = flag("--branch");
const base = flag("--base");
const candidate = flag("--candidate", "");
const model = flag("--model", "Claude Opus 5");
const stamp = flag("--stamp", new Date().toISOString().slice(0, 16).replace("T", "-").replace(":", ""));

const PEOPLE: Record<string, { name: string; dir: string; rag: string }> = {
  gandhi: { name: "Mohandas K. Gandhi", dir: "gandhi", rag: "soul-gandhi" },
  dennett: { name: "Daniel Dennett", dir: "dennett", rag: "soul-dennett" },
  "berners-lee": { name: "Tim Berners-Lee", dir: "berners-lee", rag: "soul-berners-lee" },
  buterin: { name: "Vitalik Buterin", dir: "buterin", rag: "soul-buterin" },
  lincoln: { name: "Abraham Lincoln", dir: "lincoln", rag: "soul-lincoln" },
};
const who = PEOPLE[person];
if (who === undefined) {
  process.stderr.write(`render: unknown person ${person}\n`);
  process.exit(2);
}
const run = `soul-${person}`;

const ROLES: Record<string, { template: string; writeSet: string; record: string; file: string }> = {
  "build-a": { template: "builder-a", writeSet: `dialectic/build-a/${run}/`, record: `dialectic/build-a/${run}/build-record.rn`, file: "role-build-a.md" },
  "build-b": { template: "builder-b", writeSet: `dialectic/build-b/${run}/`, record: `dialectic/build-b/${run}/build-record.rn`, file: "role-build-b.md" },
  synthesis: { template: "synthesizer", writeSet: `dialectic/synthesis/${run}/ and souls/${who.dir}/`, record: `dialectic/synthesis/${run}/synthesis.rn`, file: "role-synthesis.md" },
  approval: { template: "loyal-opposition", writeSet: `dialectic/approval/${run}/`, record: `dialectic/approval/${run}/approval.rn`, file: "role-approval.md" },
};
const spec = ROLES[role];
if (spec === undefined) {
  process.stderr.write(`render: unknown role ${role}\n`);
  process.exit(2);
}

// The arm, from the pre-registered ledger.
const ledger = readFileSync("dialectic/experiments/X1-assignments.rn", "utf8");
const at = ledger.indexOf(`agent: ${agent}\narm: `);
const match = at === -1 ? null : [null, ledger.slice(at + `agent: ${agent}\narm: `.length, at + `agent: ${agent}\narm: `.length + 1)];
if (match === null || (match[1] !== "A" && match[1] !== "B")) {
  process.stderr.write(`render: no X1 assignment for ${agent}\n`);
  process.exit(2);
}
const arm = match[1]!;
const preamble = readFileSync(arm === "A" ? "dialectic/prompts/preamble-full.txt" : "dialectic/prompts/preamble-compressed.txt", "utf8");
const brief = readFileSync(`dialectic/prompts/persons/${person}.md`, "utf8");
const common = readFileSync("dialectic/prompts/role-common.md", "utf8");
const task = readFileSync(`dialectic/prompts/${spec.file}`, "utf8");

const vars: Record<string, string> = {
  AGENT_ID: agent,
  RUN: run,
  ROLE: role,
  MODEL: model,
  MODEL_SLUG: model.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, ""),
  ARM: arm,
  WORKTREE: worktree,
  BRANCH: branch,
  BASE: base,
  TEMPLATE: spec.template,
  WRITE_SET: spec.writeSet,
  STAMP: stamp,
  RECORD_PATH: spec.record,
  PERSON_NAME: who.name,
  PERSON_DIR: who.dir,
  SOUL_RAG: who.rag,
  PERSON_BRIEF: brief.trim(),
  CANDIDATE: candidate,
};
const fill = (text: string) => text.replace(/\{\{([A-Z_]+)\}\}/g, (_, key: string) => vars[key] ?? `{{${key}}}`);
const rendered = `${preamble.trim()}\n\n---\n\n${fill(common).trim()}\n\n${fill(task).trim()}\n`;
const out = `dialectic/prompts/rendered/${agent}.md`;
writeFileSync(out, rendered, "utf8");
process.stdout.write(`${out}\t${arm}\t${Buffer.byteLength(rendered)}\n`);
