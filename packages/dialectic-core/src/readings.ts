/**
 * `@soverain/dialectic-core` — `readings.ts`: the pre-registered readings of
 * X1 and X2 (dialectic/experiments/), as functions over the tree.
 *
 * {<A reading is the experiment's `outcome-measurement` line made executable,
 * nothing more: X1 fills the arm-by-complied table from the assignment ledger
 * and the presence and validity of each agent's two standing files; X2 counts
 * violating prose sequences in first-draft files. Both return the exact
 * p-value and the decision at the alpha the caller passes, so a reading can be
 * re-run by anyone with the tree and gives the same rational. ^definition
 * ^re-derivable>}
 */
import { spawnSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { binomialUpperTail, decide, fisherExact, parseRational, toDecimal, type Decision, type Rational } from "./experiment.js";
import { countUnits } from "./units.js";

export interface Assignment {
  readonly agent: string;
  readonly arm: "A" | "B";
  readonly wave: string;
}

export interface UnreadRecord {
  readonly agentIds: readonly string[];
  readonly reason: string;
}

type ParsedAssignments = {
  readonly assignments: readonly Assignment[];
  readonly droppedDuplicateRows: number;
  readonly unreadRecords: readonly UnreadRecord[];
};

type AssignmentEvidence = {
  readonly arm: "A" | "B" | null;
  readonly wave: string | null;
};

function parseAssignmentsDetailed(ledger: string): ParsedAssignments {
  const voided = new Set<string>();
  const voidRe = /record: assignment-void\r?\n(?:[^\r\n]*\r?\n)*?agent: ([^\r\n]+)/gu;
  let v: RegExpExecArray | null;
  while ((v = voidRe.exec(ledger)) !== null) voided.add(v[1]!.trim());
  const out: Assignment[] = [];
  const seen = new Map<string, Assignment>();
  const evidence = new Map<string, AssignmentEvidence>();
  const unreadRecords: UnreadRecord[] = [];
  let droppedDuplicateRows = 0;
  const sequenceRe = /\{<record: assignment\r?\n[\s\S]*?\^assignment[^\r\n]*>\}/gu;
  let sequenceMatch: RegExpExecArray | null;
  while ((sequenceMatch = sequenceRe.exec(ledger)) !== null) {
    const sequence = sequenceMatch[0]!;
    const agentLines = [...sequence.matchAll(/^agent: ([^\r\n]*)$/gmu)];
    const agentIds = agentLines.map((line) => line[1]!.trim());
    const sequenceAssignments: Assignment[] = [];
    for (let index = 0; index < agentLines.length; index += 1) {
      const line = agentLines[index]!;
      const start = line.index ?? 0;
      const end = agentLines[index + 1]?.index ?? sequence.length;
      const segment = sequence.slice(start, end);
      const agent = line[1]!.trim();
      if (agent === "") continue;
      const fields = /^agent: ([^\r\n]+)\r?\narm: ([AB])\r?\nfirst-byte: \d+\r?\nwave: ([^\r\n]+)/u.exec(segment);
      const armField = /^arm: ([AB])\r?$/mu.exec(segment)?.[1] as "A" | "B" | undefined;
      const waveField = /^wave: ([^\r\n]*)$/mu.exec(segment)?.[1]?.trim();
      const currentEvidence: AssignmentEvidence = { arm: armField ?? null, wave: waveField === undefined || waveField === "" ? null : waveField };
      if (!voided.has(agent)) {
        const previousEvidence = evidence.get(agent);
        if (previousEvidence !== undefined) {
          if (previousEvidence.arm !== null && currentEvidence.arm !== null && previousEvidence.arm !== currentEvidence.arm) {
            throw new Error(`contradictory X1 assignment for ${agent}: ${previousEvidence.arm}/${previousEvidence.wave ?? "unknown"} versus ${currentEvidence.arm}/${currentEvidence.wave ?? "unknown"}`);
          }
          if (previousEvidence.wave !== null && currentEvidence.wave !== null && previousEvidence.wave !== currentEvidence.wave) {
            throw new Error(`contradictory X1 assignment for ${agent}: ${previousEvidence.arm ?? "unknown"}/${previousEvidence.wave} versus ${currentEvidence.arm ?? "unknown"}/${currentEvidence.wave}`);
          }
        }
        if (previousEvidence === undefined || previousEvidence.arm === null || previousEvidence.wave === null) {
          evidence.set(agent, {
            arm: previousEvidence?.arm ?? currentEvidence.arm,
            wave: previousEvidence?.wave ?? currentEvidence.wave,
          });
        }
      }
      if (fields === null) continue;
      sequenceAssignments.push({ agent, arm: fields[2] as "A" | "B", wave: fields[3]!.trim() });
    }
    if (sequenceAssignments.length < agentIds.length || sequenceAssignments.length === 0) {
      unreadRecords.push({
        agentIds,
        reason: agentIds.length === 0
          ? "assignment sequence contains no agent lines"
          : `assignment sequence yielded ${sequenceAssignments.length} of ${agentIds.length} agent lines as complete assignments`,
      });
    }
    for (const assignment of sequenceAssignments) {
      if (voided.has(assignment.agent)) continue;
      const previous = seen.get(assignment.agent);
      if (previous !== undefined) {
        if (previous.arm !== assignment.arm || previous.wave !== assignment.wave) {
          throw new Error(`contradictory X1 assignment for ${assignment.agent}: ${previous.arm}/${previous.wave} versus ${assignment.arm}/${assignment.wave}`);
        }
        droppedDuplicateRows += 1;
        continue;
      }
      seen.set(assignment.agent, assignment);
      out.push(assignment);
    }
  }
  return { assignments: out, droppedDuplicateRows, unreadRecords };
}

export function parseAssignments(ledger: string): readonly Assignment[] {
  return parseAssignmentsDetailed(ledger).assignments;
}

export interface Compliance {
  readonly agent: string;
  readonly arm: "A" | "B";
  readonly state: "complied" | "miss" | "in-flight" | "not-a-unit";
  readonly observation: string | null;
  readonly log: string | null;
  readonly observationValid: boolean;
  readonly logValid: boolean;
  readonly complied: boolean;
}

/** A standing file found for an agent: where it sits and what it says. */
export interface StandingFile {
  /** The worktree path, or `<ref>:<path>` when the file lives only on another branch. */
  readonly where: string;
  readonly source: string;
}

const GIT_MAX_BUFFER_BYTES = 1_048_576;
const CAT_FILE_BATCH_TARGET_BYTES = 512 * 1024;
const CAT_FILE_BATCH_MARGIN_BYTES = 64 * 1024;

function gitBytes(root: string, args: readonly string[], input?: string, maxBuffer = GIT_MAX_BUFFER_BYTES): Buffer {
  const p = spawnSync("git", ["-C", root, ...args], { input, maxBuffer });
  if (p.error !== undefined || p.status !== 0) {
    const stderr = Buffer.isBuffer(p.stderr) ? p.stderr.toString("utf8").trim() : "";
    const status = p.status === null ? `signal ${p.signal ?? "unknown"}` : `exit ${p.status}`;
    const cause = p.error instanceof Error ? p.error.message : status;
    throw new Error(`git ${args.join(" ")} failed: ${cause}${stderr === "" ? "" : `: ${stderr}`}`);
  }
  if (!Buffer.isBuffer(p.stdout)) throw new Error(`git ${args.join(" ")} returned no stdout`);
  return p.stdout;
}

function git(root: string, args: readonly string[]): string {
  return gitBytes(root, args).toString("utf8");
}

const ID_FIELDS = new Set([
  "session",
  "agent",
  "principal",
  "id",
  "agent-id",
  "reviewer",
  "approver",
  "orchestrator",
  "engineer",
  "author",
  "scope",
  "written-by",
]);

function headerIds(source: string): Set<string> {
  const ids = new Set<string>();
  const start = source.indexOf("{<record:");
  if (start < 0) return ids;
  const end = source.indexOf(">}", start);
  const block = source.slice(start, end < 0 ? undefined : end);
  for (const line of block.split(/\r?\n/u).slice(1)) {
    const field = /^([a-z][a-z0-9-]*): (.*)$/u.exec(line);
    if (field === null || !ID_FIELDS.has(field[1]!)) continue;
    for (const token of field[2]!.split(/[\s,|()[\]"'`]+/u)) if (token !== "") ids.add(token);
  }
  return ids;
}

function headerContainsAgent(source: string, agent: string): boolean {
  return [...headerIds(source)].some((token) => token === agent);
}

type StandingIndex = {
  readonly observations: readonly StandingFile[];
  readonly logs: readonly StandingFile[];
};

function blobSizes(root: string, shas: readonly string[]): Map<string, number> {
  const sizes = new Map<string, number>();
  if (shas.length === 0) return sizes;
  const listing = gitBytes(root, ["cat-file", "--batch-check"], `${shas.join("\n")}\n`).toString("utf8");
  for (const line of listing.split("\n")) {
    if (line === "") continue;
    const [sha, type, rawSize] = line.split(" ");
    if (sha === undefined || type === undefined || rawSize === undefined || !/^\d+$/u.test(rawSize)) {
      throw new Error(`git cat-file --batch-check returned an invalid object record: ${line}`);
    }
    if (type !== "blob") throw new Error(`git cat-file --batch-check returned ${type} for ${sha}`);
    const size = Number(rawSize);
    if (!Number.isSafeInteger(size)) throw new Error(`git cat-file --batch-check returned an unsafe size for ${sha}`);
    sizes.set(sha, size);
  }
  for (const sha of shas) if (!sizes.has(sha)) throw new Error(`git cat-file --batch-check returned no size for ${sha}`);
  return sizes;
}

function blobChunks(shas: readonly string[], sizes: ReadonlyMap<string, number>): readonly (readonly string[])[] {
  const chunks: string[][] = [];
  let current: string[] = [];
  let currentBytes = 0;
  for (const sha of shas) {
    const size = sizes.get(sha);
    if (size === undefined) throw new Error(`no size recorded for blob ${sha}`);
    const contribution = size + sha.length + 32;
    if (current.length > 0 && currentBytes + contribution > CAT_FILE_BATCH_TARGET_BYTES) {
      chunks.push(current);
      current = [];
      currentBytes = 0;
    }
    current.push(sha);
    currentBytes += contribution;
  }
  if (current.length > 0) chunks.push(current);
  return chunks;
}

function readBlobBatch(root: string, shas: readonly string[], sizes: ReadonlyMap<string, number>): Map<string, string> {
  const blobs = new Map<string, string>();
  const estimatedBytes = shas.reduce((total, sha) => total + (sizes.get(sha) ?? 0) + sha.length + 32, 0);
  const batch = gitBytes(
    root,
    ["cat-file", "--batch"],
    `${shas.join("\n")}\n`,
    Math.max(GIT_MAX_BUFFER_BYTES, estimatedBytes + CAT_FILE_BATCH_MARGIN_BYTES),
  );
  let offset = 0;
  for (const requestedSha of shas) {
    const newline = batch.indexOf(10, offset);
    if (newline < 0) throw new Error(`git cat-file --batch ended before ${requestedSha}`);
    const [sha, type, rawSize] = batch.subarray(offset, newline).toString("utf8").split(" ");
    if (sha !== requestedSha) throw new Error(`git cat-file --batch returned ${sha ?? "no object"} while reading ${requestedSha}`);
    if (type !== "blob" || rawSize === undefined || !/^\d+$/u.test(rawSize)) {
      throw new Error(`git cat-file --batch returned ${type ?? "no type"} for ${requestedSha}`);
    }
    const size = Number(rawSize);
    const start = newline + 1;
    const end = start + size;
    if (!Number.isSafeInteger(size) || end >= batch.length || batch[end] !== 10) {
      throw new Error(`git cat-file --batch returned an incomplete blob for ${requestedSha}`);
    }
    blobs.set(requestedSha, batch.subarray(start, end).toString("utf8"));
    offset = end + 1;
  }
  if (offset !== batch.length) throw new Error("git cat-file --batch returned trailing bytes");
  return blobs;
}

function standingIndex(root: string, refs: readonly string[]): StandingIndex {
  const observations: StandingFile[] = [];
  const logs: StandingFile[] = [];
  for (const [dir, target] of [["portraits/observations", observations], ["renown-agent-logs", logs]] as const) {
    const local = join(root, dir);
    if (!existsSync(local)) continue;
    for (const name of readdirSync(local).sort()) target.push({ where: join(local, name), source: readFileSync(join(local, name), "utf8") });
  }

  const entries: Array<{ readonly ref: string; readonly path: string; readonly sha: string }> = [];
  const seen = new Set<string>();
  for (const ref of refs) {
    const listing = git(root, ["ls-tree", "-r", ref, "--", "portraits/observations", "renown-agent-logs"]);
    for (const line of listing.split("\n")) {
      const match = /^(?:\d+) blob ([0-9a-f]+)\t(.+)$/u.exec(line);
      if (match === null || !match[2]!.endsWith(".rn")) continue;
      const key = `${match[1]}\t${match[2]}`;
      if (seen.has(key)) continue;
      seen.add(key);
      entries.push({ ref, path: match[2]!, sha: match[1]! });
    }
  }

  const shas = [...new Set(entries.map((entry) => entry.sha))];
  const sizes = blobSizes(root, shas);
  const blobs = new Map<string, string>();
  for (const chunk of blobChunks(shas, sizes)) for (const [sha, source] of readBlobBatch(root, chunk, sizes)) blobs.set(sha, source);
  for (const entry of entries) {
    const source = blobs.get(entry.sha);
    if (source === undefined) continue;
    const file = { where: `${entry.ref}:${entry.path}`, source };
    if (entry.path.startsWith("portraits/observations/")) observations.push(file);
    else if (entry.path.startsWith("renown-agent-logs/")) logs.push(file);
  }
  return { observations, logs };
}

function findStandingFile(files: readonly StandingFile[], agent: string): StandingFile | null {
  return files.find((file) => headerContainsAgent(file.source, agent))
    ?? files.find((file) => file.where.endsWith(`-${agent}.rn`))
    ?? null;
}

function renderedAgents(root: string, refs: readonly string[]): Set<string> {
  const rendered = new Set<string>();
  const dir = join(root, "dialectic/prompts/rendered");
  if (existsSync(dir)) {
    for (const name of readdirSync(dir)) if (name.endsWith(".md")) rendered.add(name.slice(0, -3));
  }
  for (const ref of refs) {
    const listed = git(root, ["ls-tree", "-r", "--name-only", ref, "--", "dialectic/prompts/rendered"])
      .split("\n")
      .map((line) => line.trim())
      .filter(Boolean);
    for (const path of listed) {
      const name = path.split("/").pop();
      if (name !== undefined && name.endsWith(".md")) rendered.add(name.slice(0, -3));
    }
  }
  return rendered;
}

function localRefs(root: string): string[] {
  return git(root, ["branch", "--format=%(refname:short)"]).split("\n").map((l) => l.trim()).filter(Boolean);
}

function validRenown(file: StandingFile | null): boolean {
  if (file === null) return false;
  const outcome = countUnits(file.source, file.where);
  return outcome.ok;
}

export interface X1Reading {
  readonly rows: readonly Compliance[];
  readonly table: readonly [number, number, number, number];
  readonly p: Rational;
  readonly pDecimal: string;
  readonly alpha: string;
  readonly decision: Decision;
  readonly perArm: { readonly A: number; readonly B: number };
  readonly droppedDuplicateRows: number;
  readonly unreadRecords: readonly UnreadRecord[];
  readonly inFlight: readonly string[];
  readonly counts: {
    readonly units: number;
    readonly complied: number;
    readonly misses: number;
    readonly inFlight: number;
    readonly notAUnit: number;
  };
}

export function readX1(
  root: string,
  alpha = "0.15",
  minPerArm = 8,
  waves?: ReadonlySet<string>,
  inFlight: ReadonlySet<string> = new Set<string>(),
): X1Reading {
  const ledger = readFileSync(join(root, "dialectic/experiments/X1-assignments.rn"), "utf8");
  const parsed = parseAssignmentsDetailed(ledger);
  const assignments = parsed.assignments.filter((a) => waves === undefined || waves.has(a.wave));
  const refs = localRefs(root);
  const rendered = renderedAgents(root, refs);
  const standing = standingIndex(root, refs);
  const inFlightIds = [...new Set([...inFlight].map((agent) => agent.trim()).filter((agent) => agent !== ""))].sort();
  const inFlightSet = new Set(inFlightIds);
  const rows: Compliance[] = assignments.map((a) => {
    if (!rendered.has(a.agent)) {
      return { agent: a.agent, arm: a.arm, state: "not-a-unit", observation: null, log: null, observationValid: false, logValid: false, complied: false };
    }
    if (inFlightSet.has(a.agent)) {
      return { agent: a.agent, arm: a.arm, state: "in-flight", observation: null, log: null, observationValid: false, logValid: false, complied: false };
    }
    const observation = findStandingFile(standing.observations, a.agent);
    const log = findStandingFile(standing.logs, a.agent);
    const observationValid = validRenown(observation);
    const logValid = validRenown(log);
    const complied = observationValid && logValid;
    return { agent: a.agent, arm: a.arm, state: complied ? "complied" : "miss", observation: observation?.where ?? null, log: log?.where ?? null, observationValid, logValid, complied };
  });
  const units = rows.filter((row) => row.state === "complied" || row.state === "miss");
  const aYes = units.filter((r) => r.arm === "A" && r.state === "complied").length;
  const aNo = units.filter((r) => r.arm === "A" && r.state === "miss").length;
  const bYes = units.filter((r) => r.arm === "B" && r.state === "complied").length;
  const bNo = units.filter((r) => r.arm === "B" && r.state === "miss").length;
  const fisher = fisherExact(aYes, aNo, bYes, bNo);
  const perArm = { A: aYes + aNo, B: bYes + bNo };
  const n = Math.min(perArm.A, perArm.B);
  return {
    rows,
    table: fisher.table,
    p: fisher.p,
    pDecimal: toDecimal(fisher.p, 6),
    alpha,
    decision: decide(fisher.p, parseRational(alpha), n, minPerArm),
    perArm,
    droppedDuplicateRows: parsed.droppedDuplicateRows,
    unreadRecords: parsed.unreadRecords,
    inFlight: inFlightIds,
    counts: {
      units: units.length,
      complied: units.filter((row) => row.state === "complied").length,
      misses: units.filter((row) => row.state === "miss").length,
      inFlight: rows.filter((row) => row.state === "in-flight").length,
      notAUnit: rows.filter((row) => row.state === "not-a-unit").length,
    },
  };
}

export interface X2Reading {
  readonly files: readonly { readonly path: string; readonly prose: number; readonly violating: number }[];
  readonly n: number;
  readonly k: number;
  readonly p0: string;
  readonly p: Rational;
  readonly pDecimal: string;
  readonly alpha: string;
  readonly decision: Decision;
}

/** First-draft files: count prose sequences and DD001 violations, pooled. */
export function readX2(files: readonly string[], alpha = "0.15", p0 = "0.05", minN = 40): X2Reading {
  const rows = files.map((path) => {
    const outcome = countUnits(readFileSync(path, "utf8"), path);
    if (!outcome.ok) return { path, prose: 0, violating: 0 };
    const prose = outcome.counts.filter((c) => !c.isRecord);
    return { path, prose: prose.length, violating: prose.filter((c) => c.total > 15).length };
  });
  const n = rows.reduce((s, r) => s + r.prose, 0);
  const k = rows.reduce((s, r) => s + r.violating, 0);
  const result = binomialUpperTail(k, n, parseRational(p0));
  return { files: rows, n, k, p0, p: result.p, pDecimal: toDecimal(result.p, 8), alpha, decision: decide(result.p, parseRational(alpha), n, minN) };
}
