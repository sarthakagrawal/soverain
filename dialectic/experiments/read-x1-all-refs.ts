#!/usr/bin/env bun
/**
 * `bun run dialectic/experiments/read-x1-all-refs.ts [--alpha 0.15] [--waves 1,2] [--json]`
 *
 * {<X1's outcome-measurement says an agent complied when its observation and
 * its renown log both exist and both pass renown check. It does not say which
 * tree. `dialectic experiment X1` looks in the caller's worktree only, and the
 * agents of this program commit on twenty-odd separate branches, so a worktree
 * read scores every unlanded agent as a miss — a false negative produced by
 * merge order and not by the agent. This reader keeps the outcome definition
 * exactly and fixes only where it looks: every local ref is searched for the
 * agent's two files, and the blob is validated out of the object store.
 * ^decision ^why ^same-outcome-different-domain>}
 *
 * {<Nothing here is a widening of the registration. An agent whose files are
 * on no ref at all still counts as a miss, and the void list still removes
 * the five agents the rate limit killed. ^invariant ^narrow>}
 */
import { fisherExact, decide, parseRational, toDecimal } from "../../packages/dialectic-core/src/experiment.js";
import { countUnits } from "../../packages/dialectic-core/src/units.js";
import { parseAssignments } from "../../packages/dialectic-core/src/readings.js";
import { readFileSync } from "node:fs";

const argv = process.argv.slice(2);
function flag(name: string, fallback: string): string {
  const i = argv.indexOf(name);
  return i === -1 ? fallback : argv[i + 1]!;
}
const alpha = flag("--alpha", "0.15");
const minPerArm = Number(flag("--min-per-arm", "8"));
const waves = new Set(flag("--waves", "1,2").split(","));
const json = argv.includes("--json");
const repo = flag("--repo", ".");

function git(args: string[]): string {
  const p = Bun.spawnSync(["git", "-C", repo, ...args], { stdout: "pipe", stderr: "pipe" });
  return p.exitCode === 0 ? new TextDecoder().decode(p.stdout) : "";
}

const ledgerPath = `${repo}/dialectic/experiments/X1-assignments.rn`;
const ledger = readFileSync(ledgerPath, "utf8");
const declared = (ledger.match(/record: assignment\n/gu) ?? []).length;
const voids = (ledger.match(/record: assignment-void\n/gu) ?? []).length;
const all = parseAssignments(ledger);
const assignments = all.filter((a) => waves.has(a.wave));

/** Every local ref, plus HEAD, mapped from a standing-file path to the first ref that carries it. */
const refs = ["HEAD", ...git(["branch", "--format=%(refname:short)"]).split("\n").map((s) => s.trim()).filter(Boolean)];
const where = new Map<string, string>();
for (const ref of refs) {
  for (const path of git(["ls-tree", "-r", "--name-only", ref, "--", "portraits/observations", "renown-agent-logs"]).split("\n")) {
    const p = path.trim();
    if (p.endsWith(".rn") && !where.has(p)) where.set(p, ref);
  }
}

/** The dispatch witness: the orchestrator saves every prompt it sends under dialectic/prompts/rendered/. */
const dispatched = new Set<string>();
for (const ref of refs) {
  for (const path of git(["ls-tree", "-r", "--name-only", ref, "--", "dialectic/prompts/rendered"]).split("\n")) {
    const m = /dialectic\/prompts\/rendered\/(.+)\.md$/u.exec(path.trim());
    if (m !== null) dispatched.add(m[1]!);
  }
}

function find(dir: string, agent: string): { path: string; ref: string } | null {
  for (const [path, ref] of where) {
    if (path.startsWith(`${dir}/`) && path.endsWith(`-${agent}.rn`)) return { path, ref };
  }
  return null;
}
function valid(hit: { path: string; ref: string } | null): boolean {
  if (hit === null) return false;
  const source = git(["show", `${hit.ref}:${hit.path}`]);
  if (source === "") return false;
  return countUnits(source, hit.path).ok;
}

const rows = assignments.map((a) => {
  const observation = find("portraits/observations", a.agent);
  const log = find("renown-agent-logs", a.agent);
  const observationValid = valid(observation);
  const logValid = valid(log);
  const isDispatched = dispatched.has(a.agent);
  const complied = observationValid && logValid;
  return {
    agent: a.agent,
    arm: a.arm,
    wave: a.wave,
    state: !isDispatched ? "undispatched" : complied ? "resolved-complied" : "pending",
    observation: observation?.path ?? null,
    observationRef: observation?.ref ?? null,
    log: log?.path ?? null,
    logRef: log?.ref ?? null,
    observationValid,
    logValid,
    complied,
  };
});

const resolved = rows.filter((r) => r.state === "resolved-complied");
const pending = rows.filter((r) => r.state === "pending");
const undispatched = rows.filter((r) => r.state === "undispatched");
function table(sample: typeof rows) {
  const aYes = sample.filter((r) => r.arm === "A" && r.complied).length;
  const aNo = sample.filter((r) => r.arm === "A" && !r.complied).length;
  const bYes = sample.filter((r) => r.arm === "B" && r.complied).length;
  const bNo = sample.filter((r) => r.arm === "B" && !r.complied).length;
  const f = fisherExact(aYes, aNo, bYes, bNo);
  const n = Math.min(aYes + aNo, bYes + bNo);
  return { table: f.table, p: `${f.p.num}/${f.p.den}`, pDecimal: toDecimal(f.p, 6), perArm: { A: aYes + aNo, B: bYes + bNo }, decision: decide(f.p, parseRational(alpha), n, minPerArm) };
}
const readOfResolved = table(resolved);
const worstCase = table([...resolved, ...pending]);
const aYes = rows.filter((r) => r.arm === "A" && r.complied).length;
const aNo = rows.filter((r) => r.arm === "A" && !r.complied).length;
const bYes = rows.filter((r) => r.arm === "B" && r.complied).length;
const bNo = rows.filter((r) => r.arm === "B" && !r.complied).length;
const fisher = fisherExact(aYes, aNo, bYes, bNo);
const perArm = { A: aYes + aNo, B: bYes + bNo };
const n = Math.min(perArm.A, perArm.B);
/**
 * {<The top-level reading is the registration's unit: one DISPATCHED agent,
 * with every agent still in flight counted against its own arm. The all-rows
 * number, which scores twenty draws nobody ever dispatched, is kept under
 * `naiveAllLedgerRows` and is not a reading of X1 — its p slid from 0.100679
 * to 0.039769 to 0.073819 over four hours as unrelated runs landed. A reader
 * that must know which field to trust is not a cheap check, so the field a
 * fresh scope reads first is the one the pre-registration names.
 * ^decision ^why ^registration-first>}
 */
const out = {
  unit: "one dispatched agent of this program (X1-preamble-compression, outcome-measurement)",
  ledger: { declaredAssignmentRecords: declared, voidRecords: voids, parsed: all.length, inWaves: assignments.length },
  counts: { resolved: resolved.length, pending: pending.length, undispatched: undispatched.length },
  pending: pending.map((r) => `${r.arm} ${r.agent}`),
  undispatched: undispatched.map((r) => `${r.arm} ${r.agent}`),
  readOfResolved,
  worstCaseEveryPendingFails: worstCase,
  naiveAllLedgerRows: {
    note: "NOT a reading of X1: it scores draws for agents this program never dispatched",
    table: fisher.table,
    p: `${fisher.p.num}/${fisher.p.den}`,
    pDecimal: toDecimal(fisher.p, 6),
    perArm,
    decision: decide(fisher.p, parseRational(alpha), n, minPerArm),
  },
  rows,
  table: worstCase.table,
  p: worstCase.p,
  pDecimal: worstCase.pDecimal,
  alpha,
  perArm: worstCase.perArm,
  decision: worstCase.decision,
};
if (json) process.stdout.write(`${JSON.stringify(out, null, 2)}\n`);
else {
  process.stdout.write(`ledger: ${declared} assignment records, ${voids} voids, ${all.length} live, ${assignments.length} in waves ${[...waves].join(",")}\n`);
  process.stdout.write(`resolved ${resolved.length}  pending ${pending.length}  undispatched ${undispatched.length}\n`);
  for (const r of rows) process.stdout.write(`${r.complied ? "yes" : "NO "} ${r.arm} ${r.agent.padEnd(38)} obs=${r.observationValid ? "ok" : "--"}@${r.observationRef ?? "none"} log=${r.logValid ? "ok" : "--"}@${r.logRef ?? "none"}\n`);
  process.stdout.write(`X1 READING        table ${JSON.stringify(out.table)}  p = ${out.p} = ${out.pDecimal}  n/arm ${out.perArm.A}/${out.perArm.B}  ${out.decision}   <- the registration's unit\n`);
  process.stdout.write(`naive all rows    table ${JSON.stringify(fisher.table)}  p = ${fisher.p.num}/${fisher.p.den} = ${toDecimal(fisher.p, 6)}  n/arm ${perArm.A}/${perArm.B}  ${decide(fisher.p, parseRational(alpha), n, minPerArm)}   <- NOT a reading: 20 undispatched draws\n`);
  process.stdout.write(`RESOLVED ONLY     table ${JSON.stringify(readOfResolved.table)}  p = ${readOfResolved.p} = ${readOfResolved.pDecimal}  n/arm ${readOfResolved.perArm.A}/${readOfResolved.perArm.B}  ${readOfResolved.decision}\n`);
  process.stdout.write(`WORST CASE        table ${JSON.stringify(worstCase.table)}  p = ${worstCase.p} = ${worstCase.pDecimal}  n/arm ${worstCase.perArm.A}/${worstCase.perArm.B}  ${worstCase.decision}\n`);
  process.stdout.write(`pending: ${out.pending.join(", ")}\n`);
}
