import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";

import { parseRecords, recordsInFile, rnFilesUnder, type RenownRecord } from "./records.ts";

export interface Session {
  id: string;
  date: string;
  fields: Record<string, string>;
}

export interface Incident {
  id: string;
  session: string;
  class: string;
  fields: Record<string, string>;
}

export interface Predictor {
  theory: string;
  feature: string;
  riskValue: string;
  outcome: string;
  margin: number;
  minN: number;
  file: string;
  /** The feature and the outcome are labeled from the same evidence; scored, but never a flip input and ranked below honest rows. */
  leak: boolean;
}

export type Verdict = "SUPPORTED" | "UNDERPOWERED" | "FALSIFIED" | "NULL";

export interface Score {
  predictor: Predictor;
  nTrain: number;
  nTest: number;
  nRiskTest: number;
  nOtherTest: number;
  baseRateTrain: number;
  pRiskTrain: number;
  pOtherTrain: number;
  nullLogLoss: number;
  modelLogLoss: number;
  delta: number;
  directionHolds: boolean;
  verdict: Verdict;
  /** Exploratory: leave-one-out over every eligible session, no split. Hypothesis-ranking only; never a flip input. */
  loo: LooScore;
}

export interface LooScore {
  n: number;
  nRisk: number;
  nOther: number;
  nullLogLoss: number;
  modelLogLoss: number;
  delta: number;
  directionHolds: boolean;
  verdict: Verdict;
}

const EPS_LOO = 1e-9;
const nllOf = (y: number, pRaw: number): number => {
  const p = Math.min(1 - EPS_LOO, Math.max(EPS_LOO, pRaw));
  return y === 1 ? -Math.log(p) : -Math.log(1 - p);
};

/** Each session predicted from rates fitted on all the others; the null likewise from the base rate of the others. */
export function leaveOneOut(rows: Session[], isRisk: (s: Session) => boolean, pos: Set<string>, margin: number, minN: number): LooScore {
  const risk = rows.filter(isRisk);
  const other = rows.filter((s) => !isRisk(s));
  const kRisk = risk.filter((s) => pos.has(s.id)).length;
  const kOther = other.filter((s) => pos.has(s.id)).length;
  const kAll = kRisk + kOther;
  let model = 0;
  let nul = 0;
  for (const s of rows) {
    const y = pos.has(s.id) ? 1 : 0;
    const r = isRisk(s);
    model += nllOf(y, ((r ? kRisk : kOther) - y + 1) / ((r ? risk.length : other.length) - 1 + 2));
    nul += nllOf(y, (kAll - y + 1) / (rows.length - 1 + 2));
  }
  const n = rows.length;
  const modelLogLoss = n > 0 ? model / n : NaN;
  const nullLogLoss = n > 0 ? nul / n : NaN;
  const delta = nullLogLoss - modelLogLoss;
  const pRisk = (kRisk + 1) / (risk.length + 2);
  const pOther = (kOther + 1) / (other.length + 2);
  const directionHolds = pRisk > pOther;
  const powered = risk.length >= minN && other.length >= minN;
  const verdict: Verdict = !powered ? "UNDERPOWERED" : directionHolds && delta >= margin ? "SUPPORTED" : !directionHolds && delta >= margin ? "FALSIFIED" : "NULL";
  return { n, nRisk: risk.length, nOther: other.length, nullLogLoss, modelLogLoss, delta, directionHolds, verdict };
}

export const DEFAULT_SPLIT = "2026-09-05T00:00:00-04:00";
export const DEFAULT_MARGIN = 0.05;
export const DEFAULT_MIN_N = 15;

const EPS = 1e-9;

export function sessionsFromRecords(records: RenownRecord[]): Session[] {
  return records
    .filter((r) => r.kind === "session" && r.fields.id)
    .map((r) => ({ id: r.fields.id!, date: r.fields.date ?? "", fields: r.fields }));
}

export function incidentsFromRecords(records: RenownRecord[]): Incident[] {
  return records
    .filter((r) => r.kind === "incident" && r.fields.session)
    .map((r) => ({
      id: r.fields.id ?? "",
      session: r.fields.session!,
      class: r.fields.class ?? "other",
      fields: r.fields,
    }));
}

export function predictorsFromRecords(records: RenownRecord[]): Predictor[] {
  return records
    .filter((r) => r.kind === "predictor" && r.fields.feature && r.fields["risk-value"])
    .map((r) => ({
      theory: r.fields.theory ?? "?",
      feature: r.fields.feature!,
      riskValue: r.fields["risk-value"]!,
      outcome: r.fields.outcome ?? "any",
      margin: Number(r.fields.margin ?? DEFAULT_MARGIN),
      minN: Number(r.fields["min-n"] ?? DEFAULT_MIN_N),
      file: r.file,
      leak: (r.fields.leak ?? "no") === "yes",
    }));
}

/** Sessions that ran this program itself (raters, generators, designers) are exposure to nothing it measures; they dilute every base rate. */
export const isProgramSession = (s: Session): boolean => s.fields["program-session"] === "yes";

/** Sessions labeled positive for an outcome class (or any class). */
export function positives(incidents: Incident[], outcome: string): Set<string> {
  const set = new Set<string>();
  for (const inc of incidents) if (outcome === "any" || inc.class === outcome) set.add(inc.session);
  return set;
}

export function logLoss(pairs: Array<[number, number]>): number {
  if (pairs.length === 0) return NaN;
  let sum = 0;
  for (const [y, pRaw] of pairs) {
    const p = Math.min(1 - EPS, Math.max(EPS, pRaw));
    sum += y === 1 ? -Math.log(p) : -Math.log(1 - p);
  }
  return sum / pairs.length;
}

const smoothed = (k: number, n: number): number => (k + 1) / (n + 2);

export function scorePredictor(
  pred: Predictor,
  sessions: Session[],
  incidents: Incident[],
  splitDate: string = DEFAULT_SPLIT,
): Score {
  const split = Date.parse(splitDate);
  const pos = positives(incidents, pred.outcome);
  const known = sessions.filter((s) => {
    if (isProgramSession(s)) return false;
    const v = s.fields[pred.feature];
    return v !== undefined && v !== "unknown" && v !== "";
  });
  const train = known.filter((s) => Date.parse(s.date) < split);
  const test = known.filter((s) => Date.parse(s.date) >= split);

  const count = (rows: Session[], risk: boolean) =>
    rows.filter((s) => (s.fields[pred.feature] === pred.riskValue) === risk);

  const trainRisk = count(train, true);
  const trainOther = count(train, false);
  const kRisk = trainRisk.filter((s) => pos.has(s.id)).length;
  const kOther = trainOther.filter((s) => pos.has(s.id)).length;
  const kAll = train.filter((s) => pos.has(s.id)).length;

  const pRisk = smoothed(kRisk, trainRisk.length);
  const pOther = smoothed(kOther, trainOther.length);
  const base = smoothed(kAll, train.length);

  const testRisk = count(test, true);
  const testOther = count(test, false);
  const modelPairs: Array<[number, number]> = test.map((s) => [
    pos.has(s.id) ? 1 : 0,
    s.fields[pred.feature] === pred.riskValue ? pRisk : pOther,
  ]);
  const nullPairs: Array<[number, number]> = test.map((s) => [pos.has(s.id) ? 1 : 0, base]);

  const modelLogLoss = logLoss(modelPairs);
  const nullLogLoss = logLoss(nullPairs);
  const delta = nullLogLoss - modelLogLoss;
  const directionHolds = pRisk > pOther;

  let verdict: Verdict;
  const powered = testRisk.length >= pred.minN && testOther.length >= pred.minN;
  if (!powered) verdict = "UNDERPOWERED";
  else if (directionHolds && delta >= pred.margin) verdict = "SUPPORTED";
  else if (!directionHolds && delta >= pred.margin) verdict = "FALSIFIED";
  else verdict = "NULL";

  return {
    predictor: pred,
    nTrain: train.length,
    nTest: test.length,
    nRiskTest: testRisk.length,
    nOtherTest: testOther.length,
    baseRateTrain: base,
    pRiskTrain: pRisk,
    pOtherTrain: pOther,
    nullLogLoss,
    modelLogLoss,
    delta,
    directionHolds,
    verdict,
    loo: leaveOneOut(known, (s) => s.fields[pred.feature] === pred.riskValue, pos, pred.margin, pred.minN),
  };
}

export interface CorpusPaths {
  corpusDir: string;
  theoriesDir: string;
}

/** The adjudicated files win; rater A is the fallback so the scorer runs before adjudication. */
export function loadCorpus(corpusDir: string): { sessions: Session[]; incidents: Incident[]; source: string } {
  const pick = (canonical: string, fallback: string) => {
    const c = join(corpusDir, canonical);
    const f = join(corpusDir, fallback);
    if (existsSync(c)) return { path: c, canonical: true };
    if (existsSync(f)) return { path: f, canonical: false };
    return null;
  };
  const s = pick("sessions.rn", "sessions-rater-A.rn");
  const i = pick("incidents.rn", "incidents-rater-A.rn");
  if (!s || !i) return { sessions: [], incidents: [], source: "none" };
  const sessions = sessionsFromRecords(recordsInFile(s.path));
  // Derived fields (harness/derive.ts) are functions of the listing; they never override a rater's label.
  const derivedPath = join(corpusDir, "derived.rn");
  if (existsSync(derivedPath)) {
    const derived = new Map<string, Record<string, string>>();
    for (const r of recordsInFile(derivedPath)) if (r.kind === "derived" && r.fields.id) derived.set(r.fields.id, r.fields);
    for (const sess of sessions) {
      const d = derived.get(sess.id);
      if (!d) continue;
      // Derived wins. These fields are computed from bytes; where a rater also wrote one by
      // hand the two disagreed (one session in the shipped corpus), and the hand value used
      // to win a field the harness advertises as kappa 1.
      for (const [k, v] of Object.entries(d)) sess.fields[k] = v;
      if (!sess.date && d.date) sess.date = d.date;
    }
  }
  return {
    sessions,
    incidents: incidentsFromRecords(recordsInFile(i.path)),
    source: s.canonical && i.canonical ? "adjudicated" : "rater-A (unadjudicated)",
  };
}

export function loadPredictors(theoriesDir: string): Predictor[] {
  const preds: Predictor[] = [];
  for (const file of rnFilesUnder(theoriesDir)) preds.push(...predictorsFromRecords(recordsInFile(file)));
  return preds;
}

const f3 = (x: number) => (Number.isFinite(x) ? x.toFixed(3) : "n/a");

export function renderLeaderboard(scores: Score[], meta: { source: string; split: string; when: string }): string {
  const rank = (s: Score) => (s.verdict === "UNDERPOWERED" ? s.loo.delta : s.delta) || -Infinity;
  const ranked = [...scores].sort((a, b) => {
    if (a.predictor.leak !== b.predictor.leak) return a.predictor.leak ? 1 : -1;
    return rank(b) - rank(a);
  });
  const lines: string[] = [
    "#!renown/1.1",
    "# Leaderboard — generated by harness/score.ts, do not edit",
    "",
    "{<record: leaderboard",
    "schema: soverain/process-integrity-leaderboard@1",
    `generated: ${meta.when}`,
    `corpus: ${meta.source}`,
    `split: ${meta.split}`,
    `predictors: ${scores.length}`,
    `supported: ${scores.filter((s) => s.verdict === "SUPPORTED").length}`,
    `falsified: ${scores.filter((s) => s.verdict === "FALSIFIED").length}`,
    `underpowered: ${scores.filter((s) => s.verdict === "UNDERPOWERED").length}`,
    `loo-supported: ${scores.filter((s) => s.loo.verdict === "SUPPORTED").length} (exploratory, all sessions leave-one-out; ranks hypotheses, never flips)`,
    `loo-falsified: ${scores.filter((s) => s.loo.verdict === "FALSIFIED").length}`,
    "^leaderboard ^generated>}",
    "",
  ];
  for (const s of ranked) {
    const p = s.predictor;
    lines.push(
      `{<record: score`,
      `theory: ${p.theory}`,
      `feature: ${p.feature}`,
      `risk-value: ${p.riskValue}`,
      `outcome: ${p.outcome}`,
      `verdict: ${s.verdict}`,
      `delta-nats: ${f3(s.delta)}`,
      `null-log-loss: ${f3(s.nullLogLoss)}`,
      `model-log-loss: ${f3(s.modelLogLoss)}`,
      `p-risk-train: ${f3(s.pRiskTrain)}`,
      `p-other-train: ${f3(s.pOtherTrain)}`,
      `base-rate-train: ${f3(s.baseRateTrain)}`,
      `n-train: ${s.nTrain}`,
      `n-test: ${s.nTest} (risk ${s.nRiskTest}, other ${s.nOtherTest}, min-n ${p.minN})`,
      `margin: ${p.margin}`,
      `direction-holds: ${s.directionHolds ? "yes" : "no"}`,
      `loo-verdict: ${s.loo.verdict} (exploratory)`,
      `loo-delta-nats: ${f3(s.loo.delta)}`,
      `loo-n: ${s.loo.n} (risk ${s.loo.nRisk}, other ${s.loo.nOther})`,
      `leak: ${p.leak ? "yes — feature and outcome share evidence; not a flip input" : "no"}`,
      `declared-in: ${p.file}`,
      `^score ^verdict-${s.verdict.toLowerCase()} ^loo-${s.loo.verdict.toLowerCase()}${p.leak ? " ^leak" : ""}>}`,
      "",
    );
  }
  return lines.join("\n");
}

export function runScore(paths: CorpusPaths, outDir: string, splitDate = DEFAULT_SPLIT): Score[] {
  const { sessions, incidents, source } = loadCorpus(paths.corpusDir);
  const preds = loadPredictors(paths.theoriesDir);
  const scores = preds.map((p) => scorePredictor(p, sessions, incidents, splitDate));
  mkdirSync(outDir, { recursive: true });
  const when = new Date().toISOString();
  writeFileSync(join(outDir, "leaderboard.rn"), renderLeaderboard(scores, { source, split: splitDate, when }));
  writeFileSync(join(outDir, "leaderboard.json"), JSON.stringify({ when, source, split: splitDate, scores }, null, 2));
  return scores;
}

if (import.meta.main) {
  const args = process.argv.slice(2);
  const opt = (name: string, dflt: string) => {
    const i = args.indexOf(`--${name}`);
    return i >= 0 && args[i + 1] ? args[i + 1]! : dflt;
  };
  const here = resolve(import.meta.dir, "..");
  const scores = runScore(
    { corpusDir: opt("corpus", join(here, "corpus")), theoriesDir: opt("theories", join(here, "theories")) },
    opt("out", join(here, "harness")),
    opt("split", DEFAULT_SPLIT),
  );
  for (const s of scores) {
    console.log(
      `${s.verdict.padEnd(12)} loo:${s.loo.verdict.padEnd(12)} ${s.predictor.theory.padEnd(34)} ${s.predictor.feature}=${s.predictor.riskValue} -> ${s.predictor.outcome}  delta=${f3(s.delta)} loo-delta=${f3(s.loo.delta)} loo-n=${s.loo.n} (${s.loo.nRisk}/${s.loo.nOther})${s.predictor.leak ? "  LEAK" : ""}`,
    );
  }
  if (scores.length === 0) console.log("no predictors found — theories declare `record: predictor` sequences; see corpus/schema.rn");
}

export { parseRecords };
