/**
 * `@soverain/dialectic-core` — `comprehend.ts`: the reading-comprehension test
 * as a spine with an injected judge (ADR-0050 §3; rags/README.rn "The
 * reading-comprehension test").
 *
 * {<The spine is deterministic and the judgment is not, and the two are kept
 * apart the way sprint-core keeps a step's gate apart from its tissue: this
 * module builds the packet (the chain rendered in the selected prose or
 * headed mode), asks the pre-registered question, scores the answer by
 * normalized word containment, and records the judge's identity and packet
 * digest; the judge is any command, given the prompt in a file named by
 * `DIALECTIC_PROMPT_FILE` and asked to write its answer to
 * `DIALECTIC_ANSWER_FILE`. Nothing here knows which model answered.
 * ^decision ^spine-and-tissue>}
 *
 * {<The blind pretest is athena's proctor rule kept as a rule: an item is
 * admitted only if the same judge, given the question with no passage,
 * does NOT produce the expected answer. An item a reader can answer without
 * reading is not a comprehension item, it is a fact the judge already
 * knew. ^decision ^blind-pretest ^athena>}
 */
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { chainFor, DEFAULT_PACKET_MODE, reachableFrom, renderPacket, type ChainHop, type ComprehensionItem, type Corpus, type PacketMode, type RagFile } from "./chain.js";
import type { UnitCount } from "./units.js";

export const PROMPT_FILE_ENV = "DIALECTIC_PROMPT_FILE";
export const ANSWER_FILE_ENV = "DIALECTIC_ANSWER_FILE";

export interface JudgeCommand {
  /** A shell command; it reads $DIALECTIC_PROMPT_FILE and writes $DIALECTIC_ANSWER_FILE. */
  readonly shell: string;
  readonly timeoutMs: number;
}

export interface ItemResult {
  readonly file: string;
  readonly line: number;
  readonly target: string;
  readonly question: string;
  readonly expected: string;
  readonly hops: number;
  readonly packetMode: PacketMode;
  readonly packetDigest: string;
  /** The exact packet the judge read — the chain rendered in the selected mode — so a miss can be explained. */
  readonly packet: string | null;
  readonly answer: string | null;
  readonly correct: boolean;
  readonly blindAnswer: string | null;
  /** True when the blind judge did NOT reach the expected answer — the item is admitted. */
  readonly admitted: boolean | null;
  readonly error: string | null;
}

export function normalizeWords(text: string): readonly string[] {
  return text.toLowerCase().replace(/[^\p{L}\p{N}\s]/gu, " ").split(/\s+/u).filter((word) => word.length > 0);
}

const STOP = new Set(["the", "a", "an", "of", "and", "or", "to", "in", "is", "are", "it", "its", "that", "this", "as", "by", "for", "on", "with"]);

export function answerMatches(expected: string, answer: string): boolean {
  const want = normalizeWords(expected).filter((word) => !STOP.has(word));
  if (want.length === 0) return false;
  const have = new Set(normalizeWords(answer));
  return want.every((word) => have.has(word));
}

export function findTarget(file: RagFile, target: string): UnitCount | undefined {
  const want = normalizeWords(target).join(" ");
  if (want.length === 0) return undefined;
  return file.counts.find((count) => !count.isRecord && normalizeWords(count.value).join(" ").startsWith(want));
}

export function readingPrompt(packet: string | null, question: string): string {
  const passage = packet === null
    ? "You have been given no passage."
    : `You have read the following passages, in order. They are all you know about their subject.\n\n---\n${packet}\n---\n`;
  return `${passage}\n\nAnswer the question below in at most twelve words, using only what the passages say. If the passages do not say, answer exactly: UNKNOWN.\n\nQuestion: ${question}\nAnswer:`;
}

export function runJudge(command: JudgeCommand, prompt: string): { readonly answer: string | null; readonly error: string | null } {
  const dir = mkdtempSync(join(tmpdir(), "dialectic-judge-"));
  const promptFile = join(dir, "prompt.txt");
  const answerFile = join(dir, "answer.txt");
  writeFileSync(promptFile, prompt, "utf8");
  try {
    const result = spawnSync("sh", ["-c", command.shell], {
      cwd: dir,
      encoding: "utf8",
      timeout: command.timeoutMs,
      env: { ...process.env, [PROMPT_FILE_ENV]: promptFile, [ANSWER_FILE_ENV]: answerFile },
      stdio: ["ignore", "pipe", "pipe"],
    });
    if (result.error !== undefined && result.error !== null) return { answer: null, error: result.error.message };
    let answer: string;
    try {
      answer = readFileSync(answerFile, "utf8");
    } catch {
      // A judge that writes to stdout instead of the answer file is accepted; the protocol names the file, the fallback is documented.
      answer = result.stdout ?? "";
    }
    if (result.status !== 0 && answer.trim().length === 0) return { answer: null, error: `judge exited ${String(result.status)}: ${(result.stderr ?? "").slice(-400)}` };
    return { answer: answer.trim(), error: null };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

export interface ComprehendOptions {
  readonly root: string;
  readonly judge: JudgeCommand;
  readonly blind: boolean;
  readonly packet?: PacketMode;
}

export function comprehendItem(corpus: Corpus, file: RagFile, item: ComprehensionItem, options: ComprehendOptions): ItemResult {
  const packetMode = options.packet ?? DEFAULT_PACKET_MODE;
  const base = { file: item.file, line: item.line, target: item.target, question: item.question, expected: item.answer, packetMode };
  const target = findTarget(file, item.target);
  if (target === undefined) return { ...base, hops: 0, packetDigest: "", packet: null, answer: null, correct: false, blindAnswer: null, admitted: null, error: `no sequence in ${file.path} opens with ${JSON.stringify(item.target)}` };
  const hops: readonly ChainHop[] | null = chainFor(corpus, options.root, file, target);
  if (hops === null) return { ...base, hops: 0, packetDigest: "", packet: null, answer: null, correct: false, blindAnswer: null, admitted: null, error: `${file.name} is not reachable from root ${options.root} by definition edges` };
  const packet = renderPacket(hops, packetMode);
  const packetDigest = createHash("sha256").update(packet, "utf8").digest("hex");
  const judged = runJudge(options.judge, readingPrompt(packet, item.question));
  const correct = judged.answer !== null && answerMatches(item.answer, judged.answer);
  let blindAnswer: string | null = null;
  let admitted: boolean | null = null;
  if (options.blind) {
    const blind = runJudge(options.judge, readingPrompt(null, item.question));
    blindAnswer = blind.answer;
    admitted = blind.answer !== null ? !answerMatches(item.answer, blind.answer) : null;
  }
  return { ...base, hops: hops.length, packetDigest, packet, answer: judged.answer, correct, blindAnswer, admitted, error: judged.error };
}

export function comprehendCorpus(corpus: Corpus, options: ComprehendOptions): readonly ItemResult[] {
  const results: ItemResult[] = [];
  const reachable = reachableFrom(corpus, options.root);
  for (const file of [...corpus.files.values()].sort((a, b) => a.name.localeCompare(b.name))) {
    if (!reachable.has(file.name)) continue; // a working file or an orphan: not in the reader's corpus (DD008)
    for (const item of file.items) results.push(comprehendItem(corpus, file, item, options));
  }
  return results;
}
