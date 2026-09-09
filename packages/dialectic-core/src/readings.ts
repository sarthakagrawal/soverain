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
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { binomialUpperTail, decide, fisherExact, parseRational, toDecimal, type Decision, type Rational } from "./experiment.js";
import { countUnits } from "./units.js";

export interface Assignment {
  readonly agent: string;
  readonly arm: "A" | "B";
  readonly wave: string;
}

/** Draws in the ledger, minus any agent a `record: assignment-void` names (a death by rate limit is not non-compliance). */
export function parseAssignments(ledger: string): readonly Assignment[] {
  const voided = new Set<string>();
  const voidRe = /record: assignment-void\n(?:[^\n]*\n)*?agent: ([^\n]+)/gu;
  let v: RegExpExecArray | null;
  while ((v = voidRe.exec(ledger)) !== null) voided.add(v[1]!.trim());
  const out: Assignment[] = [];
  const re = /agent: ([^\n]+)\narm: ([AB])\nfirst-byte: \d+\nwave: ([^\n]+)/gu;
  let m: RegExpExecArray | null;
  while ((m = re.exec(ledger)) !== null) {
    const agent = m[1]!.trim();
    if (voided.has(agent)) continue;
    out.push({ agent, arm: m[2] as "A" | "B", wave: m[3]!.trim() });
  }
  return out;
}

export interface Compliance {
  readonly agent: string;
  readonly arm: "A" | "B";
  readonly observation: string | null;
  readonly log: string | null;
  readonly observationValid: boolean;
  readonly logValid: boolean;
  readonly complied: boolean;
}

function findBySuffix(dir: string, agent: string): string | null {
  if (!existsSync(dir)) return null;
  const hit = readdirSync(dir).find((name) => name.endsWith(`-${agent}.rn`));
  return hit === undefined ? null : join(dir, hit);
}

function validRenown(path: string | null): boolean {
  if (path === null) return false;
  const outcome = countUnits(readFileSync(path, "utf8"), path);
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
}

export function readX1(root: string, alpha = "0.15", minPerArm = 8, waves?: ReadonlySet<string>): X1Reading {
  const ledger = readFileSync(join(root, "dialectic/experiments/X1-assignments.rn"), "utf8");
  const assignments = parseAssignments(ledger).filter((a) => waves === undefined || waves.has(a.wave));
  const rows: Compliance[] = assignments.map((a) => {
    const observation = findBySuffix(join(root, "portraits/observations"), a.agent);
    const log = findBySuffix(join(root, "renown-agent-logs"), a.agent);
    const observationValid = validRenown(observation);
    const logValid = validRenown(log);
    return { agent: a.agent, arm: a.arm, observation, log, observationValid, logValid, complied: observationValid && logValid };
  });
  const aYes = rows.filter((r) => r.arm === "A" && r.complied).length;
  const aNo = rows.filter((r) => r.arm === "A" && !r.complied).length;
  const bYes = rows.filter((r) => r.arm === "B" && r.complied).length;
  const bNo = rows.filter((r) => r.arm === "B" && !r.complied).length;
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
