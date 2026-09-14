import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";

import { parseRecords, recordsInFile } from "./records.ts";
import { DEFAULT_MARGIN, DEFAULT_MIN_N, leaveOneOut, loadCorpus, positives, type Score, type Session } from "./score.ts";

export interface Slot {
  slot: string;
  active: string;
  challengers: string[];
  targetOutcome: string;
  cooldownSessions: number;
  lastFlipSession: number;
  margin: number;
  minN: number;
}

export interface FlipDecision {
  slot: string;
  champion: string;
  challenger: string;
  prospective: number;
  score: Score | null;
  decision: "FLIP" | "HOLD" | "UNDERPOWERED" | "COOLDOWN" | "HALTED" | "NO-CHALLENGER";
  reason: string;
}

export function slotsFromRegistry(source: string, file = "<registry>"): Slot[] {
  return parseRecords(source, file)
    .filter((r) => r.kind === "slot" && r.fields.slot)
    .map((r) => ({
      slot: r.fields.slot!,
      active: r.fields.active ?? "champion",
      challengers: (r.fields.challengers ?? "")
        .split("|")
        .map((s) => s.trim())
        .filter((s) => s.length > 0 && s !== "none"),
      targetOutcome: r.fields["target-outcome"] ?? "any",
      cooldownSessions: Number(r.fields["cooldown-sessions"] ?? 30),
      lastFlipSession: Number(r.fields["last-flip-session"] ?? 0),
      margin: Number(r.fields.margin ?? DEFAULT_MARGIN),
      minN: Number(r.fields["min-n"] ?? DEFAULT_MIN_N),
    }));
}

const isSet = (v: string | undefined): v is string => v !== undefined && v !== "" && v !== "unknown" && v !== "none";

/**
 * Prospective sessions for a slot: dispatched inside a trial (a `trial` field the dispatcher wrote)
 * AND carrying a variant assignment for the slot. Historical sessions carry `champion` in every
 * variant field and no trial, so they never count.
 */
export function prospectiveFor(slot: Slot, sessions: Session[]): Session[] {
  const key = `variant-${slot.slot}`;
  return sessions
    .filter((s) => isSet(s.fields.trial) && isSet(s.fields[key]))
    .sort((a, b) => a.date.localeCompare(b.date));
}

/**
 * Leave-one-out log loss of the two-arm model against the base-rate null, on every trial session.
 * Each session is predicted from rates fitted on the others, so no split is needed and no session
 * is wasted — the mid-date split cost half the trial's power for no bias it could correct here.
 *
 * The arithmetic is score.ts's `leaveOneOut` and nothing else. It was duplicated here once; the
 * merge gate of 2026-09-08 mutated both copies (dropping the `- y` and the `- 1`) and no test
 * failed, which is what two implementations of one guard buys you.
 *
 * `familyMargin` is the required margin AFTER correcting for how many champion-vs-challenger
 * comparisons this run evaluates: four slots tested at once is four chances to clear a bar by
 * noise, so the bar rises with the number of chances (Bonferroni, the conservative choice).
 */
export function scoreTrial(slot: Slot, challenger: string, arms: Session[], pos: Set<string>, comparisons = 1): Score {
  const key = `variant-${slot.slot}`;
  const familyMargin = slot.margin * Math.max(1, comparisons);
  const loo = leaveOneOut(arms, (s) => s.fields[key] === slot.active, pos, familyMargin, slot.minN);
  return {
    predictor: {
      theory: `flip:${slot.slot}`,
      feature: key,
      riskValue: slot.active,
      outcome: slot.targetOutcome,
      margin: familyMargin,
      minN: slot.minN,
      file: "registry",
      leak: false,
    },
    nTrain: loo.n,
    nTest: loo.n,
    nRiskTest: loo.nRisk,
    nOtherTest: loo.nOther,
    baseRateTrain: NaN, // a trial has no training split; the arm rates below are the whole model
    pRiskTrain: loo.nRisk === 0 ? NaN : (arms.filter((s) => s.fields[key] === slot.active && pos.has(s.id)).length + 1) / (loo.nRisk + 2),
    pOtherTrain: loo.nOther === 0 ? NaN : (arms.filter((s) => s.fields[key] !== slot.active && pos.has(s.id)).length + 1) / (loo.nOther + 2),
    nullLogLoss: loo.nullLogLoss,
    modelLogLoss: loo.modelLogLoss,
    delta: loo.delta,
    directionHolds: loo.directionHolds,
    verdict: loo.verdict,
    loo,
  };
}

export function decide(
  slot: Slot,
  sessions: Session[],
  incidents: ReturnType<typeof loadCorpus>["incidents"],
  halted: boolean,
  totalSessions: number,
  comparisons = 1,
): FlipDecision[] {
  const pros = prospectiveFor(slot, sessions);
  const base = { slot: slot.slot, champion: slot.active, prospective: pros.length };
  if (slot.challengers.length === 0) {
    return [{ ...base, challenger: "none", score: null, decision: "NO-CHALLENGER", reason: "registry lists no challenger for this slot" }];
  }
  const decisions: FlipDecision[] = slot.challengers.map((challenger): FlipDecision => {
    const arms = pros.filter((s) => {
      const v = s.fields[`variant-${slot.slot}`];
      return v === slot.active || v === challenger;
    });
    // The champion is the declared risk value; SUPPORTED means the challenger's arm has fewer incidents.
    const score = scoreTrial(slot, challenger, arms, positives(incidents, slot.targetOutcome), comparisons);
    if (score.verdict === "UNDERPOWERED") {
      return {
        ...base,
        challenger,
        score,
        decision: "UNDERPOWERED",
        reason: `${score.nRiskTest} champion / ${score.nOtherTest} challenger trial sessions; need ${slot.minN} each`,
      };
    }
    if (score.verdict !== "SUPPORTED") {
      return { ...base, challenger, score, decision: "HOLD", reason: `scorer verdict ${score.verdict}, delta ${score.delta.toFixed(3)} nats` };
    }
    if (halted) return { ...base, challenger, score, decision: "HALTED", reason: "harness/HALT exists" };
    if (totalSessions - slot.lastFlipSession < slot.cooldownSessions) {
      return { ...base, challenger, score, decision: "COOLDOWN", reason: `last flip ${totalSessions - slot.lastFlipSession} sessions ago; cooldown ${slot.cooldownSessions}` };
    }
    return {
      ...base,
      challenger,
      score,
      decision: "FLIP",
      reason: `challenger beats champion by ${score.delta.toFixed(3)} nats (leave-one-out) on ${score.nTest} trial sessions, against a family-corrected margin of ${score.predictor.margin.toFixed(3)}`,
    };
  });
  // A slot holds ONE variant, so a run may flip it at most once. Two winning challengers
  // otherwise appended two flip records both claiming `from: champion` while `active:` took
  // whichever the pipe list happened to end on. The strongest challenger wins; the rest hold.
  const winners = decisions.filter((d) => d.decision === "FLIP").sort((a, b) => (b.score?.delta ?? 0) - (a.score?.delta ?? 0));
  return decisions.map((d) =>
    d.decision === "FLIP" && d !== winners[0]
      ? { ...d, decision: "HOLD" as const, reason: `a stronger challenger (${winners[0]!.challenger}) won this slot in the same run; one slot flips at most once` }
      : d,
  );
}

export interface FlipEdit {
  next: string;
  rewrote: boolean;
  problem?: string;
}

/** The line ranges of each `record: slot` sequence, so a rewrite targets one record and not a prefix match. */
function slotRecordRanges(lines: string[]): Array<{ start: number; end: number; slot: string | null }> {
  const out: Array<{ start: number; end: number; slot: string | null }> = [];
  for (let i = 0; i < lines.length; i++) {
    if (lines[i]!.trim() !== "{<record: slot") continue;
    let slot: string | null = null;
    let end = lines.length - 1;
    for (let j = i + 1; j < lines.length; j++) {
      const t = lines[j]!.trim();
      const m = /^slot:\s*(.+)$/.exec(t);
      if (m && slot === null) slot = m[1]!.trim();
      if (t.includes(">}")) {
        end = j;
        break;
      }
    }
    out.push({ start: i, end, slot });
  }
  return out;
}

/**
 * Rewrites exactly one slot's `active:` line and appends a `record: flip` carrying the evidence.
 *
 * Refuses rather than half-applies. The merge gate of 2026-09-08 found three ways the previous
 * line-scanner went wrong: it appended a flip record even when it had rewritten nothing (a slot
 * with no `active:` line, or one whose `active:` preceded its `slot:`), and with two slot records
 * of the same name it repointed BOTH. A registry the actuator edits must be parsed as records.
 */
export function applyFlip(registrySource: string, d: FlipDecision, totalSessions: number, when: string): FlipEdit {
  const lines = registrySource.split("\n");
  const matches = slotRecordRanges(lines).filter((r) => r.slot === d.slot);
  if (matches.length === 0) return { next: registrySource, rewrote: false, problem: `no \`record: slot\` with slot: ${d.slot}` };
  if (matches.length > 1) {
    return { next: registrySource, rewrote: false, problem: `${matches.length} slot records named ${d.slot}; a slot must be unique before it can be flipped` };
  }
  const { start, end } = matches[0]!;
  let rewroteActive = false;
  for (let i = start; i <= end; i++) {
    const t = lines[i]!.trim();
    if (t.startsWith("active:")) {
      lines[i] = `active: ${d.challenger}`;
      rewroteActive = true;
    }
    if (t.startsWith("last-flip-session:")) lines[i] = `last-flip-session: ${totalSessions}`;
  }
  if (!rewroteActive) return { next: registrySource, rewrote: false, problem: `slot ${d.slot} has no \`active:\` line to rewrite` };
  const s = d.score!;
  lines.push(
    "",
    "{<record: flip",
    `slot: ${d.slot}`,
    `from: ${d.champion}`,
    `to: ${d.challenger}`,
    `when: ${when}`,
    `outcome: ${s.predictor.outcome}`,
    `delta-nats: ${s.delta.toFixed(3)}`,
    `p-champion-train: ${s.pRiskTrain.toFixed(3)}`,
    `p-challenger-train: ${s.pOtherTrain.toFixed(3)}`,
    `trial-sessions: ${s.nTest} (leave-one-out)`,
    `family-corrected-margin: ${s.predictor.margin.toFixed(3)}`,
    `reversible: rewrite active back to ${d.champion}; every flip is one commit`,
    "^flip ^automatic ^evidence>}",
  );
  return { next: lines.join("\n") + "\n", rewrote: true };
}

if (import.meta.main) {
  const args = process.argv.slice(2);
  const apply = args.includes("--apply");
  const here = resolve(import.meta.dir, "..");
  const registryPath = join(here, "registry", "active-processes.rn");
  const haltPath = join(here, "harness", "HALT");
  const registrySource = readFileSync(registryPath, "utf8");
  const slots = slotsFromRegistry(registrySource, registryPath);
  const { sessions, incidents, source } = loadCorpus(join(here, "corpus"));
  const halted = existsSync(haltPath);
  let updated = registrySource;
  let flips = 0;
  let refused = 0;
  // Every champion-vs-challenger comparison this run evaluates raises the bar for all of them.
  const comparisons = slots.reduce((n, s) => n + s.challengers.length, 0);
  console.log(
    `corpus: ${source}; sessions: ${sessions.length}; halted: ${halted}; comparisons: ${comparisons}; mode: ${apply ? "APPLY" : "dry-run"}`,
  );
  for (const slot of slots) {
    for (const d of decide(slot, sessions, incidents, halted, sessions.length, comparisons)) {
      console.log(`${d.decision.padEnd(13)} ${d.slot.padEnd(20)} ${d.champion} vs ${d.challenger}: ${d.reason}`);
      if (d.decision !== "FLIP" || !apply) continue;
      const edit = applyFlip(updated, d, sessions.length, new Date().toISOString());
      if (!edit.rewrote) {
        console.error(`REFUSED  ${d.slot}: ${edit.problem}. Nothing written; fix the registry and re-run.`);
        refused++;
        continue;
      }
      updated = edit.next;
      flips++;
    }
  }
  if (flips > 0) {
    writeFileSync(registryPath, updated);
    console.log(`applied ${flips} flip(s) to ${registryPath}; commit it as one change with the leaderboard`);
  }
  if (refused > 0) process.exit(1);
}

export { recordsInFile };
