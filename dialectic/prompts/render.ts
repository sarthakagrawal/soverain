#!/usr/bin/env bun
/**
 * `bun run dialectic/prompts/render.ts --agent <id> --role <role> [--kind soul|rag] [--person <key>] [--target <rag>]
 *    --worktree <path> --branch <name> --base <sha> [--candidate <sha>] [--model "<name>"] [--stamp YYYY-MM-DD-HHMM]
 *    [--soul <person> --track <file>]   (role orchestrator | experimenter)`
 *
 * {<Renders the exact prompt an agent of this program receives and writes it
 * to dialectic/prompts/rendered/<agent-id>.md, so what every agent was told is
 * a versioned byte string and not a memory of the orchestrator's. The
 * preamble arm is read from dialectic/experiments/X1-assignments.rn, never
 * chosen here: the draw happened before dispatch and this script only obeys
 * it. An agent id with no assignment is an error, not a default to arm A.
 * ^decision ^why ^pre-registration-obeyed>}
 *
 * {<Two kinds of run share the role templates' scope block and differ in the
 * task: `soul` runs (a person brief, souls/<p>/) and `rag` runs (a target
 * brief under dialectic/prompts/rags/, a home under rags/ or packages/). The
 * orchestrator and experimenter roles take a soul and a track file instead.
 * ^decision ^kinds>}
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
const kind = flag("--kind", "soul");
const worktree = flag("--worktree");
const branch = flag("--branch");
const base = flag("--base");
const candidate = flag("--candidate", "");
const model = flag("--model", "Claude Opus 5");
const stamp = flag("--stamp", new Date().toISOString().slice(0, 16).replace("T", "-").replace(":", ""));
const round = Number(flag("--round", "1"));
const roundSuffix = round > 1 ? `-${round}` : "";

const PEOPLE: Record<string, { name: string; dir: string; rag: string }> = {
  gandhi: { name: "Mohandas K. Gandhi", dir: "gandhi", rag: "soul-gandhi" },
  dennett: { name: "Daniel Dennett", dir: "dennett", rag: "soul-dennett" },
  "berners-lee": { name: "Tim Berners-Lee", dir: "berners-lee", rag: "soul-berners-lee" },
  buterin: { name: "Vitalik Buterin", dir: "buterin", rag: "soul-buterin" },
  lincoln: { name: "Abraham Lincoln", dir: "lincoln", rag: "soul-lincoln" },
};

/** Rag/system runs: where the synthesizer lands and what the corpus check is. */
const TARGETS: Record<string, { run: string; homePaths: string; homeDir: string; homeRoot: string }> = {
  "hegelian-dialectic": { run: "rag-hegelian-dialectic", homePaths: "rags/hegelian-dialectic.rn and every sibling rag file your corpus coined under rags/", homeDir: "rags", homeRoot: "hegelian-dialectic" },
  "loyal-opposition": { run: "rag-loyal-opposition", homePaths: "rags/loyal-opposition.rn, its sibling rag files under rags/, and lexemes/loyal-opposition.rn", homeDir: "rags", homeRoot: "loyal-opposition" },
  "dialectical-development": { run: "rag-dialectical-development", homePaths: "rags/dialectical-development.rn and its sibling rag files under rags/", homeDir: "rags", homeRoot: "prompt-2026-09-08-1532-dialectical-development" },
  // {<The clean-main program's run (plans/PLAN_clean-main-agent-experience_20260912.rn, track R): the rag that defines all documentation, recursively, plus the application spec the docs spine is built from. ^decision ^clean-main>}
  documentation: { run: "rag-documentation", homePaths: "rags/documentation.rn and every sibling rag file your corpus coined under rags/, plus dialectic/synthesis/rag-documentation/apply.rn", homeDir: "rags", homeRoot: "documentation" },
  experiments: { run: "experiments", homePaths: "dialectic/experiments/, dialectic/receipts/, dialectic/engineering/, dialectic/review/", homeDir: "rags", homeRoot: "prompt-2026-09-08-1532-dialectical-development" },
  system: { run: "system-dialectic-core", homePaths: "packages/dialectic-core/src/*.ts, packages/dialectic-core/test/*.ts, and any changed scopes/dialectic/*.ts", homeDir: "rags", homeRoot: "prompt-2026-09-08-1532-dialectical-development" },
};

let run: string;
let person = { name: "", dir: "", rag: "" };
let target = { run: "", homePaths: "", homeDir: "", homeRoot: "" };
let targetRag = "";
let brief = "";
if (kind === "soul") {
  const key = flag("--person");
  const who = PEOPLE[key];
  if (who === undefined) {
    process.stderr.write(`render: unknown person ${key}\n`);
    process.exit(2);
  }
  person = who;
  run = `soul-${key}`;
  brief = readFileSync(`dialectic/prompts/persons/${key}.md`, "utf8");
} else if (kind === "rag") {
  targetRag = flag("--target");
  const spec = TARGETS[targetRag];
  if (spec === undefined) {
    process.stderr.write(`render: unknown target ${targetRag}\n`);
    process.exit(2);
  }
  target = spec;
  run = spec.run;
  brief = readFileSync(`dialectic/prompts/rags/${targetRag}.md`, "utf8");
} else {
  process.stderr.write(`render: unknown kind ${kind}\n`);
  process.exit(2);
}

const ROLES: Record<string, { template: string; writeSet: string; record: string; file: (k: string) => string }> = {
  "build-a": { template: "builder-a", writeSet: `dialectic/build-a/${run}/`, record: `dialectic/build-a/${run}/build-record.rn`, file: (k) => (k === "soul" ? "role-build-a.md" : "role-rag-build-a.md") },
  "build-b": { template: "builder-b", writeSet: `dialectic/build-b/${run}/`, record: `dialectic/build-b/${run}/build-record.rn`, file: (k) => (k === "soul" ? "role-build-b.md" : "role-rag-build-b.md") },
  synthesis: { template: "synthesizer", writeSet: `dialectic/synthesis/${run}/, dialectic/experiments/, and the home paths named in the task`, record: `dialectic/synthesis/${run}/synthesis.rn`, file: (k) => (k === "soul" ? "role-synthesis.md" : "role-rag-synthesis.md") },
  approval: { template: "loyal-opposition", writeSet: `dialectic/approval/${run}/`, record: `dialectic/approval/${run}/approval${roundSuffix}.rn`, file: (k) => (k === "soul" ? "role-approval.md" : "role-rag-approval.md") },
  orchestrator: { template: "orchestrator", writeSet: `dialectic/orchestration/${run}/, dialectic/experiments/ (ledger draws only), dialectic/prompts/rendered/, dialectic/receipts/${run}/, plans/ — never a build, synthesis or approval directory`, record: `dialectic/orchestration/${run}/orchestration.rn`, file: () => "role-orchestrator.md" },
  experimenter: { template: "experimenter", writeSet: `dialectic/experiments/, dialectic/receipts/, dialectic/engineering/, dialectic/review/, dialectic/orchestration/${run}/`, record: `dialectic/orchestration/${run}/orchestration.rn`, file: () => "role-experimenter.md" },
};
const spec = ROLES[role];
if (spec === undefined) {
  process.stderr.write(`render: unknown role ${role}\n`);
  process.exit(2);
}

// The arm, from the pre-registered ledger.
const ledger = readFileSync("dialectic/experiments/X1-assignments.rn", "utf8");
const needle = `agent: ${agent}\narm: `;
const at = ledger.indexOf(needle);
const arm = at === -1 ? null : ledger.slice(at + needle.length, at + needle.length + 1);
if (arm !== "A" && arm !== "B") {
  process.stderr.write(`render: no X1 assignment for ${agent}\n`);
  process.exit(2);
}
const preamble = readFileSync(arm === "A" ? "dialectic/prompts/preamble-full.txt" : "dialectic/prompts/preamble-compressed.txt", "utf8");
const common = readFileSync("dialectic/prompts/role-common.md", "utf8");
const task = readFileSync(`dialectic/prompts/${spec.file(kind)}`, "utf8");

let soulText = "";
let soulPath = "";
let track = "";
if (role === "orchestrator" || role === "experimenter") {
  const soulKey = flag("--soul");
  soulPath = `souls/${soulKey}/SOUL.rn`;
  soulText = readFileSync(soulPath, "utf8");
  track = readFileSync(flag("--track"), "utf8");
}

const vars: Record<string, string> = {
  AGENT_ID: agent,
  RUN: run,
  ROLE: role,
  // The rag token, caret included — unlike SOUL_RAG and TARGET_RAG below, which
  // hold bare rag names for a `--root` argument. A template writes {{ROLE_RAG}}
  // whole, because a caret before a placeholder is RN003 in the template itself.
  ROLE_RAG: `^${role}`,
  MODEL: model,
  MODEL_SLUG: model.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, ""),
  ARM: arm,
  WORKTREE: worktree,
  BRANCH: branch,
  BASE: base,
  TEMPLATE: spec.template,
  WRITE_SET: spec.writeSet,
  // The directory the agent must create first is the RECORD's directory, not the first write-set entry: the
  // experimenter's record lives under dialectic/orchestration/<run>/ while its write set begins with
  // dialectic/experiments/ (the first experiments round wrote its record in the wrong place because of this).
  WRITE_SET_DIR: spec.record.slice(0, spec.record.lastIndexOf("/")),
  RECORD_BASENAME: spec.record.split("/").pop()!,
  STAMP: stamp,
  RECORD_PATH: spec.record,
  PERSON_NAME: person.name,
  PERSON_DIR: person.dir,
  SOUL_RAG: person.rag,
  PERSON_BRIEF: brief.trim(),
  TARGET_BRIEF: brief.trim(),
  TARGET_RAG: targetRag,
  HOME_PATHS: target.homePaths,
  HOME_DIR: target.homeDir,
  HOME_ROOT: target.homeRoot,
  CANDIDATE: candidate,
  ROUND: String(round),
  APPROVAL_RECORD: `dialectic/approval/${run}/approval${roundSuffix}.rn`,
  SOUL_PATH: soulPath,
  SOUL_TEXT: soulText.trim(),
  TRACK: track.trim(),
};
const fill = (text: string) => text.replace(/\{\{([A-Z_]+)\}\}/g, (_, key: string) => vars[key] ?? `{{${key}}}`);
const rendered = `${preamble.trim()}\n\n---\n\n${fill(common).trim()}\n\n${fill(task).trim()}\n`;
const out = `dialectic/prompts/rendered/${agent}.md`;
writeFileSync(out, rendered, "utf8");
process.stdout.write(`${out}\t${arm}\t${Buffer.byteLength(rendered)}\n`);
