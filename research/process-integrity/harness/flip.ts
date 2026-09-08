import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";

import { parseRecords, recordsInFile } from "./records.ts";
import { DEFAULT_MARGIN, DEFAULT_MIN_N, loadCorpus, positives, type Score, type Session, type Verdict } from "./score.ts";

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

const smoothed = (k: number, n: number): number => (k + 1) / (n + 2);
const EPS = 1e-9;
const nll = (y: number, pRaw: number): number => {
  const p = Math.min(1 - EPS, Math.max(EPS, pRaw));
  return y === 1 ? -Math.log(p) : -Math.log(1 - p);
};

/**
 * Leave-one-out log loss of the two-arm model against the base-rate null, on every trial session.
 * Each session is predicted from rates fitted on the others, so no split is needed and no session
 * is wasted — the mid-date split cost half the trial's power for no bias it could correct here.
 */
export function scoreTrial(slot: Slot, challenger: string, arms: Session[], positives: Set<string>): Score {
  const key = `variant-${slot.slot}`;
  const isChamp = (s: Session) => s.fields[key] === slot.active;
  const champ = arms.filter(isChamp);
  const chall = arms.filter((s) => !isChamp(s));
  const kChamp = champ.filter((s) => positives.has(s.id)).length;
  const kChall = chall.filter((s) => positives.has(s.id)).length;
  const kAll = kChamp + kChall;
  let model = 0;
  let nullLoss = 0;
  for (const s of arms) {
    const y = positives.has(s.id) ? 1 : 0;
    const armK = isChamp(s) ? kChamp - y : kChall - y;
    const armN = (isChamp(s) ? champ.length : chall.length) - 1;
    model += nll(y, smoothed(armK, armN));
    nullLoss += nll(y, smoothed(kAll - y, arms.length - 1));
  }
  const modelLogLoss = model / arms.length;
  const nullLogLoss = nullLoss / arms.length;
  const pRisk = smoothed(kChamp, champ.length);
  const pOther = smoothed(kChall, chall.length);
  const delta = nullLogLoss - modelLogLoss;
  const directionHolds = pRisk > pOther;
  const powered = champ.length >= slot.minN && chall.length >= slot.minN;
  const verdict: Verdict = !powered
    ? "UNDERPOWERED"
    : directionHolds && delta >= slot.margin
      ? "SUPPORTED"
      : !directionHolds && delta >= slot.margin
        ? "FALSIFIED"
        : "NULL";
  return {
    predictor: { theory: `flip:${slot.slot}`, feature: key, riskValue: slot.active, outcome: slot.targetOutcome, margin: slot.margin, minN: slot.minN, file: "registry" },
    nTrain: arms.length,
    nTest: arms.length,
    nRiskTest: champ.length,
    nOtherTest: chall.length,
    baseRateTrain: smoothed(kAll, arms.length),
    pRiskTrain: pRisk,
    pOtherTrain: pOther,
    nullLogLoss,
    modelLogLoss,
    delta,
    directionHolds,
    verdict,
  };
}

export function decide(
  slot: Slot,
  sessions: Session[],
  incidents: ReturnType<typeof loadCorpus>["incidents"],
  halted: boolean,
  totalSessions: number,
): FlipDecision[] {
  const pros = prospectiveFor(slot, sessions);
  const base = { slot: slot.slot, champion: slot.active, prospective: pros.length };
  if (slot.challengers.length === 0) {
    return [{ ...base, challenger: "none", score: null, decision: "NO-CHALLENGER", reason: "registry lists no challenger for this slot" }];
  }
  return slot.challengers.map((challenger) => {
    const arms = pros.filter((s) => {
      const v = s.fields[`variant-${slot.slot}`];
      return v === slot.active || v === challenger;
    });
    // The champion is the declared risk value; SUPPORTED means the challenger's arm has fewer incidents.
    const score = scoreTrial(slot, challenger, arms, positives(incidents, slot.targetOutcome));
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
    return { ...base, challenger, score, decision: "FLIP", reason: `challenger beats champion by ${score.delta.toFixed(3)} nats (leave-one-out) on ${score.nTest} trial sessions` };
  });
}

/** Rewrites the slot's `active:` line and appends a `record: flip` with the evidence. Returns the new source. */
export function applyFlip(registrySource: string, d: FlipDecision, totalSessions: number, when: string): string {
  const lines = registrySource.split("\n");
  let inSlot = false;
  for (let i = 0; i < lines.length; i++) {
    const t = lines[i]!.trim();
    if (t === "{<record: slot") inSlot = false;
    if (t === `slot: ${d.slot}`) inSlot = true;
    if (inSlot && t.startsWith("active:")) lines[i] = `active: ${d.challenger}`;
    if (inSlot && t.startsWith("last-flip-session:")) lines[i] = `last-flip-session: ${totalSessions}`;
    if (inSlot && t.startsWith("^")) inSlot = false;
  }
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
    `reversible: rewrite active back to ${d.champion}; every flip is one commit`,
    "^flip ^automatic ^evidence>}",
  );
  return lines.join("\n") + "\n";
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
  console.log(`corpus: ${source}; sessions: ${sessions.length}; halted: ${halted}; mode: ${apply ? "APPLY" : "dry-run"}`);
  for (const slot of slots) {
    for (const d of decide(slot, sessions, incidents, halted, sessions.length)) {
      console.log(`${d.decision.padEnd(13)} ${d.slot.padEnd(20)} ${d.champion} vs ${d.challenger}: ${d.reason}`);
      if (d.decision === "FLIP" && apply) {
        updated = applyFlip(updated, d, sessions.length, new Date().toISOString());
        flips++;
      }
    }
  }
  if (flips > 0) {
    writeFileSync(registryPath, updated);
    console.log(`applied ${flips} flip(s) to ${registryPath}; commit it as one change with the leaderboard`);
  }
}

export { recordsInFile };
