import { createHash } from "node:crypto";

import {
  chainFor,
  DEFAULT_PACKET_MODE,
  reachableFrom,
  renderPacket,
  type ChainHop,
  type ComprehensionItem,
  type Corpus,
  type PacketMode,
  type RagFile,
} from "./chain.js";
import {
  answerMatches,
  findTarget,
  readingPrompt,
  runJudge,
  type JudgeCommand,
  type ItemResult,
} from "./comprehend.js";

export interface RunOutcome {
  readonly run: number;
  readonly answer: string | null;
  readonly correct: boolean;
  readonly error: string | null;
}

export interface RunItemOutcome {
  readonly file: string;
  readonly line: number;
  readonly target: string;
  readonly question: string;
  readonly expected: string;
  readonly hops: number;
  readonly packetMode: PacketMode;
  readonly packetDigest: string;
  readonly packet: string | null;
  readonly blindAnswer: string | null;
  readonly blindError: string | null;
  readonly admitted: boolean | null;
  readonly outcomes: readonly RunOutcome[];
}

export interface RunRange {
  readonly min: number;
  readonly max: number;
}

export interface FlipSummary {
  readonly pairs: number;
  readonly flipped: number;
  readonly rate: number;
}

export interface RunStatistics {
  readonly scores: readonly number[];
  readonly median: number;
  readonly range: RunRange;
  readonly flips: FlipSummary;
}

export interface ComprehendRunsOptions {
  readonly root: string;
  readonly judge: JudgeCommand;
  readonly blind: boolean;
  readonly packet?: PacketMode;
  readonly runs: number;
}

export interface ComprehensionRunRecord extends RunStatistics {
  readonly root: string;
  readonly judge: string;
  readonly packet: PacketMode;
  readonly blind: boolean;
  readonly runs: number;
  readonly correct: number;
  readonly items: number;
  readonly inadmissible: number;
  readonly errors: number;
  readonly durationsMs: readonly number[];
  readonly blindDurationMs: number;
  readonly admissibility: {
    readonly scope: "per-item";
    readonly reason: string;
  };
  readonly corpusDigest: string;
  readonly outcomes: readonly RunItemOutcome[];
  readonly results: readonly ItemResult[];
}

interface PlannedItem {
  readonly item: ComprehensionItem;
  readonly file: RagFile;
  readonly hops: readonly ChainHop[] | null;
  readonly packetMode: PacketMode;
  readonly packet: string | null;
  readonly packetDigest: string;
  readonly staticError: string | null;
  readonly blindAnswer: string | null;
  readonly blindError: string | null;
  readonly admitted: boolean | null;
}

interface MutableRunItemOutcome extends Omit<RunItemOutcome, "outcomes"> {
  readonly outcomes: RunOutcome[];
}

type Correctness = boolean | Readonly<{ readonly correct: boolean }>;

function digest(value: string): string {
  return createHash("sha256").update(value, "utf8").digest("hex");
}

function validRuns(runs: number): void {
  if (!Number.isSafeInteger(runs) || runs < 1) throw new RangeError("runs must be a positive integer");
}

function targetPlan(
  corpus: Corpus,
  root: string,
  file: RagFile,
  item: ComprehensionItem,
  packetMode: PacketMode,
  blind: boolean,
  judge: JudgeCommand,
): PlannedItem {
  const target = findTarget(file, item.target);
  if (target === undefined) {
    return {
      item,
      file,
      hops: null,
      packetMode,
      packet: null,
      packetDigest: "",
      staticError: `no sequence in ${file.path} opens with ${JSON.stringify(item.target)}`,
      blindAnswer: null,
      blindError: null,
      admitted: null,
    };
  }
  const hops = chainFor(corpus, root, file, target);
  if (hops === null) {
    return {
      item,
      file,
      hops: null,
      packetMode,
      packet: null,
      packetDigest: "",
      staticError: `${file.name} is not reachable from root ${root} by definition edges`,
      blindAnswer: null,
      blindError: null,
      admitted: null,
    };
  }
  const packet = renderPacket(hops, packetMode);
  const packetDigest = digest(packet);
  let blindAnswer: string | null = null;
  let blindError: string | null = null;
  let admitted: boolean | null = null;
  if (blind) {
    const pretest = runJudge(judge, readingPrompt(null, item.question));
    blindAnswer = pretest.answer;
    blindError = pretest.error;
    admitted = pretest.error === null && pretest.answer !== null
      ? !answerMatches(item.answer, pretest.answer)
      : null;
  }
  return {
    item,
    file,
    hops,
    packetMode,
    packet,
    packetDigest,
    staticError: null,
    blindAnswer,
    blindError,
    admitted,
  };
}

function planItems(corpus: Corpus, options: ComprehendRunsOptions): { readonly items: readonly PlannedItem[]; readonly blindDurationMs: number } {
  const reachable = reachableFrom(corpus, options.root);
  const packetMode = options.packet ?? DEFAULT_PACKET_MODE;
  const started = Date.now();
  const items: PlannedItem[] = [];
  for (const file of [...corpus.files.values()].sort((a, b) => a.name.localeCompare(b.name))) {
    if (!reachable.has(file.name)) continue;
    for (const item of file.items) items.push(targetPlan(corpus, options.root, file, item, packetMode, options.blind, options.judge));
  }
  return { items, blindDurationMs: options.blind ? Date.now() - started : 0 };
}

function corpusDigest(items: readonly PlannedItem[]): string {
  return digest(items.map((item) => JSON.stringify([
    item.item.file,
    item.item.line,
    item.item.target,
    item.item.question,
    item.item.answer,
    item.packetDigest,
  ])).join("\n"));
}

function correctness(value: Correctness): boolean {
  return typeof value === "boolean" ? value : value.correct;
}

export function summarizeCorrectness(runs: readonly (readonly Correctness[])[]): RunStatistics {
  if (runs.length === 0) throw new RangeError("at least one run is required");
  const itemCount = runs[0]!.length;
  if (runs.some((run) => run.length !== itemCount)) throw new RangeError("all runs must contain the same item count");
  const scores = runs.map((run) => run.reduce((score, item) => score + (correctness(item) ? 1 : 0), 0));
  const ordered = [...scores].sort((a, b) => a - b);
  const middle = Math.floor(ordered.length / 2);
  const median = ordered.length % 2 === 1 ? ordered[middle]! : (ordered[middle - 1]! + ordered[middle]!) / 2;
  let pairs = 0;
  let flipped = 0;
  for (let left = 0; left < runs.length; left += 1) {
    for (let right = left + 1; right < runs.length; right += 1) {
      for (let item = 0; item < itemCount; item += 1) {
        pairs += 1;
        if (correctness(runs[left]![item]!) !== correctness(runs[right]![item]!)) flipped += 1;
      }
    }
  }
  const range = ordered.length === 0
    ? { min: 0, max: 0 }
    : { min: ordered[0]!, max: ordered[ordered.length - 1]! };
  return {
    scores,
    median,
    range,
    flips: { pairs, flipped, rate: pairs === 0 ? 0 : flipped / pairs },
  };
}

export function comprehendCorpusRuns(corpus: Corpus, options: ComprehendRunsOptions): ComprehensionRunRecord {
  validRuns(options.runs);
  const planned = planItems(corpus, options);
  const outcomes: MutableRunItemOutcome[] = planned.items.map((item) => ({
    file: item.item.file,
    line: item.item.line,
    target: item.item.target,
    question: item.item.question,
    expected: item.item.answer,
    hops: item.hops?.length ?? 0,
    packetMode: item.packetMode,
    packetDigest: item.packetDigest,
    packet: item.packet,
    blindAnswer: item.blindAnswer,
    blindError: item.blindError,
    admitted: item.admitted,
    outcomes: [],
  }));
  const runCorrectness: boolean[][] = [];
  const durationsMs: number[] = [];
  for (let run = 1; run <= options.runs; run += 1) {
    const started = Date.now();
    const correctnessForRun: boolean[] = [];
    for (const [index, item] of planned.items.entries()) {
      const judged = item.staticError === null
        ? runJudge(options.judge, readingPrompt(item.packet, item.item.question))
        : { answer: null, error: item.staticError };
      const correct = judged.answer !== null && judged.error === null && answerMatches(item.item.answer, judged.answer);
      correctnessForRun.push(correct);
      outcomes[index]!.outcomes.push({ run, answer: judged.answer, correct, error: judged.error });
    }
    runCorrectness.push(correctnessForRun);
    durationsMs.push(Date.now() - started);
  }
  const statistics = summarizeCorrectness(runCorrectness);
  const results: ItemResult[] = outcomes.map((item) => {
    const first = item.outcomes[0]!;
    return {
      file: item.file,
      line: item.line,
      target: item.target,
      question: item.question,
      expected: item.expected,
      hops: item.hops,
      packetMode: item.packetMode,
      packetDigest: item.packetDigest,
      packet: item.packet,
      answer: first.answer,
      correct: first.correct,
      blindAnswer: item.blindAnswer,
      admitted: item.admitted,
      error: first.error,
    };
  });
  const errors = outcomes.reduce(
    (count, item) => count + (item.blindError === null ? 0 : 1) + item.outcomes.filter((outcome) => outcome.error !== null).length,
    0,
  );
  return {
    root: options.root,
    judge: options.judge.shell,
    packet: options.packet ?? DEFAULT_PACKET_MODE,
    blind: options.blind,
    runs: options.runs,
    correct: statistics.scores[0]!,
    items: outcomes.length,
    inadmissible: outcomes.filter((item) => item.admitted === false).length,
    errors,
    durationsMs,
    blindDurationMs: planned.blindDurationMs,
    admissibility: {
      scope: "per-item",
      reason: "the blind pretest runs once per item so correctness flips measure passage judgments only",
    },
    corpusDigest: corpusDigest(planned.items),
    outcomes,
    results,
    ...statistics,
  };
}
