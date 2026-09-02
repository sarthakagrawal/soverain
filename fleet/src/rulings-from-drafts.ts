#!/usr/bin/env bun
/**
 * `fleet rulings-from-drafts` — read candidate rulings out of prose he is
 * already writing, so an answer that already exists (unquoted) inside a
 * draft does not sit unread while a `design-questions/*.rn` record's
 * `answer:` line stays empty (ADR-0047 Track D;
 * plans/PLAN_portrait-one-shot_20260902.rn §71).
 *
 * {<A design-question record's `answer:` line can sit empty for weeks while
 * the same ruling already sits, unquoted, inside a draft he is writing for
 * an unrelated reason. This verb is the bridge: it never writes an
 * `answer:` line itself — that would forge a ruling — it only files a
 * candidate beside the record for a human to adopt with one paste, via the
 * viewer's copy button (design-questions/build-viewer.ts). ^decision
 * ^purpose>}
 *
 * {<Scoring is TF-IDF over the union corpus of every eligible record's
 * (title + question + options + recommendation) text and every sentence
 * pulled from the given drafts — deterministic, no model, no network, no
 * curated stopword list (idf already discounts common terms by
 * construction), matching the plan's §0 "no model call" rule. The
 * similarity itself is a geometric mean of plain cosine and a
 * sentence-focused variant, not bare cosine — see `matchScore`'s own
 * comment for the measured reason (bare cosine fails the spec's own
 * acceptance case against the real corpus). ^decision ^tfidf>}
 *
 * {<Eligible records are `status: open` or `status: answered` ONLY, never
 * `done`. The spec's relation rule is a two-way switch — answers when open,
 * corroborates when answered — and a `done` record has already been folded
 * and acted on; a candidate against it has nowhere honest to point.
 * ^decision ^eligibility>}
 *
 * {<The plan's sketch writes the bears-on rag as `^bears-on(<qid>)`, a
 * parenthetical non-numeric modifier. `@soverain/renown-core`'s modifier
 * grammar (`types.ts` `Modifier`) is scalar/interval/set decimals only —
 * there is no named-modifier form that can hold a qid. `^bears-on` therefore
 * ships bare and the qid lives on the `question:` key line the schema
 * already carries; no information is lost and the file stays parseable by
 * the real checker. ^decision ^renown-grammar ^deviation>}
 *
 * {<A sentence is delimited by `. ! ?` followed by whitespace-or-EOF (any
 * immediately trailing closing quote/paren is absorbed first); text inside
 * fenced ```code``` blocks is never split into candidate sentences. When a
 * qualifying sentence wraps across a source line break, the internal
 * `\n`-plus-indent run folds to one space — the same "attested after
 * unwrap" move Track A's `attest` spec licenses for exactly this situation —
 * and no other whitespace is touched, so a sentence that never crosses a
 * line is embedded byte-for-byte. ^decision ^verbatim ^sentence-split>}
 *
 * {<`design-questions/candidates/<qid>.rn` is append-only: bytes already on
 * disk are never rewritten, and a (draft path, line) pair already on file is
 * skipped on every later run, run after run. The file's first sequence is a
 * `^print ^derived` provenance header (plan §1), written once at creation
 * and never touched again — an append-only file cannot honestly carry one
 * `from:`/`by:` line describing every run that will ever append to it, so
 * the header names the mechanism, not a single invocation. ^decision
 * ^provenance ^append-only>}
 *
 * {<This verb never edits a `design-questions/*.rn` question record — a
 * candidate is not a ruling (ADR-0047 Track D's ownership rule, restated
 * because it is the one hazard this file could not recover from).
 * ^invariant ^hazard ^never-edit-records>}
 *
 * {<Exit codes: 0 whenever the scan completes, including zero candidates
 * found (finding nothing is not a failure for a miner, unlike
 * `questions-lint`, which really does gate on a violation); 2 on usage/IO
 * errors (missing draft, unreadable --questions dir, bad flag value).
 * ^decision ^exit-codes>}
 */
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { basename, dirname, extname, join, resolve } from "node:path";
import { slug } from "./util.ts";

const EXIT_OK = 0;
const EXIT_USAGE = 2;

type QuestionStatus = "open" | "answered" | "done";
type QuestionKind = "question" | "physical-ask" | "sign-off";

interface QuestionRecord {
  readonly path: string;
  readonly id: string;
  readonly kind: QuestionKind;
  readonly status: QuestionStatus;
  readonly title: string;
  readonly question: string;
  readonly options: string;
  readonly recommendation: string;
}

interface Sentence {
  readonly text: string;
  readonly line: number;
}

interface CandidateHit {
  readonly qid: string;
  readonly questionStatus: "open" | "answered";
  readonly relation: "answers" | "corroborates";
  readonly draftPath: string;
  readonly line: number;
  readonly quote: string;
  readonly score: number;
}

// ─── design-question record loading (mirrors viewer.html's own parser; see
// design-questions/FORMAT.rn — a record file's id equals its filename, and
// kind/status are literal enum tokens, which is exactly what lets a strict
// parse skip FORMAT.rn's own template block and drift-log.rn's empty shell
// without special-casing either filename). ────────────────────────────────

const RECORD_RE = /\{<record: design-question([\s\S]*?)\^design-question[^>]*>\}/;
const KNOWN_KINDS: ReadonlySet<string> = new Set(["question", "physical-ask", "sign-off"]);
const KNOWN_STATUSES: ReadonlySet<string> = new Set(["open", "answered", "done"]);

export function parseQuestionRecord(path: string, text: string): QuestionRecord | null {
  const match = RECORD_RE.exec(text);
  if (!match) return null;
  const body = match[1] ?? "";
  const fields = new Map<string, string>();
  for (const line of body.split("\n")) {
    const idx = line.indexOf(":");
    if (idx < 1) continue;
    const key = line.slice(0, idx).trim();
    if (key.length === 0 || fields.has(key)) continue;
    fields.set(key, line.slice(idx + 1).trim());
  }
  const id = fields.get("id") ?? "";
  const kind = fields.get("kind") ?? "";
  const status = fields.get("status") ?? "";
  const expectedId = basename(path, ".rn");
  if (id !== expectedId) return null;
  if (!KNOWN_KINDS.has(kind)) return null;
  if (!KNOWN_STATUSES.has(status)) return null;
  return {
    path,
    id,
    kind: kind as QuestionKind,
    status: status as QuestionStatus,
    title: fields.get("title") ?? "",
    question: fields.get("question") ?? "",
    options: fields.get("options") ?? "",
    recommendation: fields.get("recommendation") ?? "",
  };
}

export function loadQuestionRecords(dir: string): QuestionRecord[] {
  const entries = readdirSync(dir)
    .filter((name) => name.endsWith(".rn"))
    .sort((a, b) => a.localeCompare(b));
  const records: QuestionRecord[] = [];
  for (const entry of entries) {
    const path = join(dir, entry);
    const text = readFileSync(path, "utf8");
    const record = parseQuestionRecord(path, text);
    if (record) records.push(record);
  }
  return records;
}

// ─── sentence extraction ───────────────────────────────────────────────────

/**
 * Blank every fenced ```code``` block (marker lines included) in place,
 * preserving the total line count so line numbers computed later still
 * index the original file. ^decision ^code-fences>}
 */
function maskFencedLines(text: string): string {
  const lines = text.split("\n");
  let inFence = false;
  for (let i = 0; i < lines.length; i++) {
    const trimmed = (lines[i] ?? "").trimStart();
    if (trimmed.startsWith("```")) {
      inFence = !inFence;
      lines[i] = "";
      continue;
    }
    if (inFence) lines[i] = "";
  }
  return lines.join("\n");
}

interface Paragraph {
  readonly text: string;
  /** 1-based line number of the paragraph's first (non-blank) line. */
  readonly startLine: number;
}

/**
 * Split masked text on blank lines. A blank line is a hard boundary: a
 * sentence never crosses one, which is what keeps a fenced-code neighbour
 * (now blank) from ever being glued onto real prose, and also keeps two
 * paragraphs from being read as one sentence when neither ends in `.!?`.
 */
function paragraphs(maskedText: string): Paragraph[] {
  const lines = maskedText.split("\n");
  const result: Paragraph[] = [];
  let buffer: string[] = [];
  let startLine = 1;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i] ?? "";
    if (line.trim() === "") {
      if (buffer.length > 0) {
        result.push({ text: buffer.join("\n"), startLine });
        buffer = [];
      }
      continue;
    }
    if (buffer.length === 0) startLine = i + 1;
    buffer.push(line);
  }
  if (buffer.length > 0) result.push({ text: buffer.join("\n"), startLine });
  return result;
}

const CLOSERS = new Set(['"', "'", ")", "]", "”", "’"]);

/**
 * Split `text` into sentences terminated by `. ! ?` (optionally followed by
 * a closing quote/paren) and whitespace-or-EOF, never crossing a paragraph
 * boundary (see `paragraphs`) or entering a fenced code block (see
 * `maskFencedLines`). A trailing fragment with no terminator is dropped. A
 * sentence's internal whitespace is untouched UNLESS it contains a literal
 * newline (a source line-wrap), in which case that run — and only that run —
 * folds to a single space; see the module header's ^sentence-split decision.
 */
export function splitSentences(text: string): Sentence[] {
  const sentences: Sentence[] = [];
  for (const para of paragraphs(maskFencedLines(text))) {
    const paraText = para.text;
    const len = paraText.length;
    let start = 0;
    let i = 0;
    while (i < len) {
      const ch = paraText.charAt(i);
      if (ch === "." || ch === "!" || ch === "?") {
        let j = i + 1;
        while (j < len && CLOSERS.has(paraText.charAt(j))) j++;
        const after = paraText.charAt(j);
        if (after === "" || /\s/.test(after)) {
          const raw = paraText.slice(start, j);
          const trimmed = raw.trim();
          if (trimmed.length > 0) {
            const leading = raw.length - raw.trimStart().length;
            const linesBefore = paraText.slice(0, start + leading).split("\n").length;
            const startLine = para.startLine + linesBefore - 1;
            const folded = trimmed.replace(/[ \t]*\n[ \t]*/g, " ");
            sentences.push({ text: folded, line: startLine });
          }
          start = j;
        }
      }
      i++;
    }
  }
  return sentences;
}

// ─── TF-IDF ─────────────────────────────────────────────────────────────────

export function tokenize(text: string): string[] {
  return text.toLowerCase().match(/[a-z0-9]+/g) ?? [];
}

export function termFrequency(tokens: readonly string[]): Map<string, number> {
  const tf = new Map<string, number>();
  for (const token of tokens) tf.set(token, (tf.get(token) ?? 0) + 1);
  return tf;
}

/**
 * {<Smoothed idf — `ln((1+N)/(1+df)) + 1`, the scikit-learn `smooth_idf`
 * formula — rather than the textbook `ln(N/df)`. A term shared by exactly
 * the two documents being compared, in a small corpus where N is close to
 * df, still carries positive weight under smoothing; under the unsmoothed
 * formula it hits `ln(1) = 0` and the very terms that signal a match vanish
 * first, which is backwards for a pairwise match score. The two formulas
 * agree in the limit of a large, varied corpus. ^decision
 * ^tfidf-smoothing>}
 */
export function buildIdf(docs: readonly ReadonlyMap<string, number>[]): Map<string, number> {
  const df = new Map<string, number>();
  for (const doc of docs) {
    for (const term of doc.keys()) df.set(term, (df.get(term) ?? 0) + 1);
  }
  const idf = new Map<string, number>();
  const n = docs.length;
  for (const [term, count] of df) idf.set(term, Math.log((1 + n) / (1 + count)) + 1);
  return idf;
}

export function weightedVector(tf: ReadonlyMap<string, number>, idf: ReadonlyMap<string, number>): Map<string, number> {
  const vector = new Map<string, number>();
  for (const [term, count] of tf) {
    const weight = count * (idf.get(term) ?? 0);
    if (weight !== 0) vector.set(term, weight);
  }
  return vector;
}

export function cosine(a: ReadonlyMap<string, number>, b: ReadonlyMap<string, number>): number {
  const [small, large] = a.size <= b.size ? [a, b] : [b, a];
  let dot = 0;
  for (const [term, weight] of small) {
    const other = large.get(term);
    if (other !== undefined) dot += weight * other;
  }
  let normA = 0;
  for (const weight of a.values()) normA += weight * weight;
  let normB = 0;
  for (const weight of b.values()) normB += weight * weight;
  if (normA === 0 || normB === 0) return 0;
  return dot / (Math.sqrt(normA) * Math.sqrt(normB));
}

/**
 * Cosine of `record` against `sentence`, but the sentence side is normalized
 * by its norm restricted to `record`'s own vocabulary rather than its full
 * norm — so a sentence carrying a lot of its own topic-specific language the
 * record never uses is not penalized for that language, only rewarded or
 * not for how it aligns on the vocabulary the two texts actually share.
 * Bounded in [0, 1] by Cauchy–Schwarz (the restricted dot product cannot
 * exceed record's norm times the restricted sub-vector's own norm).
 */
export function focusedCosine(record: ReadonlyMap<string, number>, sentence: ReadonlyMap<string, number>): number {
  let dot = 0;
  let restrictedNormSquared = 0;
  for (const [term, weight] of record) {
    const other = sentence.get(term);
    if (other !== undefined) {
      dot += weight * other;
      restrictedNormSquared += other * other;
    }
  }
  let recordNormSquared = 0;
  for (const weight of record.values()) recordNormSquared += weight * weight;
  if (recordNormSquared === 0 || restrictedNormSquared === 0) return 0;
  return dot / (Math.sqrt(recordNormSquared) * Math.sqrt(restrictedNormSquared));
}

/**
 * {<The match score is `sqrt(cosine * focusedCosine)`, not plain cosine.
 * Measured against the real corpus (23 records, READMEv2.md's 239
 * sentences): plain cosine tops out around 0.31 for the best genuine
 * w3-memore-representation match (the Overview's "Memore … objects are
 * implemented as renown files" sentence carries 24 tokens of its own
 * mem/moir vocabulary the record never uses, which inflates the sentence's
 * norm and taxes the cosine denominator for content that was never going to
 * match anything) — under the plan's own default `--threshold 0.35` that
 * match is invisible, which fails the spec's own acceptance case. Plain
 * `focusedCosine` alone over-corrects the other way (73 of 5497 record ×
 * sentence pairs clear 0.35, several on a single incidental shared word).
 * The geometric mean asks for both signals at once — real topical closeness
 * AND concentrated overlap — and against the same real corpus clears the
 * acceptance case (0.36) while keeping the flagged set small (7 pairs) and,
 * by inspection, all plausible. `score:` in a filed record is this value,
 * not bare cosine. ^decision ^tfidf-match-score ^load-bearing>}
 */
export function matchScore(record: ReadonlyMap<string, number>, sentence: ReadonlyMap<string, number>): number {
  return Math.sqrt(cosine(record, sentence) * focusedCosine(record, sentence));
}

// ─── candidate-answer record rendering ─────────────────────────────────────

function candidateFileHeader(qid: string): string {
  return [
    `# Candidate answers — ${qid}`,
    "",
    "{<print: candidate-answers",
    "provenance: derived",
    `from: design-questions/${qid}.rn and the draft named on each record's draft: line below`,
    "by: fleet rulings-from-drafts (see each record's own draft: line for the exact invocation)",
    "^print ^derived>}",
    "",
    "",
  ].join("\n");
}

function renderCandidate(hit: CandidateHit, draftSlug: string): string {
  const id = `${hit.qid}--${draftSlug}--${String(hit.line)}`;
  return [
    "{<record: candidate-answer",
    "schema: soverain/candidate-answer@1",
    `id: ${id}`,
    `question: ${hit.qid}`,
    `question-status: ${hit.questionStatus}`,
    `relation: ${hit.relation}`,
    `draft: ${hit.draftPath}:${String(hit.line)}`,
    `quote: ${hit.quote}`,
    `score: ${hit.score.toFixed(2)}`,
    "^candidate-answer ^bears-on>}",
    "",
  ].join("\n");
}

function candidatesPath(questionsDir: string, qid: string): string {
  return join(questionsDir, "candidates", `${qid}.rn`);
}

function existingDraftLineKeys(text: string): Set<string> {
  const keys = new Set<string>();
  for (const match of text.matchAll(/^draft:\s*(.+)$/gm)) {
    const value = (match[1] ?? "").trim();
    const at = value.lastIndexOf(":");
    if (at > -1) keys.add(`${value.slice(0, at)}\u0000${value.slice(at + 1)}`);
  }
  return keys;
}

interface AppendOutcome {
  readonly path: string;
  readonly written: readonly CandidateHit[];
  readonly duplicates: readonly CandidateHit[];
}

function appendCandidates(questionsDir: string, qid: string, hits: readonly CandidateHit[]): AppendOutcome {
  const path = candidatesPath(questionsDir, qid);
  const existing = existsSync(path) ? readFileSync(path, "utf8") : "";
  const seen = existingDraftLineKeys(existing);
  const written: CandidateHit[] = [];
  const duplicates: CandidateHit[] = [];
  const blocks: string[] = [];
  for (const hit of hits) {
    const key = `${hit.draftPath}\u0000${String(hit.line)}`;
    if (seen.has(key)) {
      duplicates.push(hit);
      continue;
    }
    seen.add(key);
    const draftSlug = slug(basename(hit.draftPath, extname(hit.draftPath)));
    blocks.push(renderCandidate(hit, draftSlug));
    written.push(hit);
  }
  if (blocks.length === 0) return { path, written, duplicates };
  mkdirSync(dirname(path), { recursive: true });
  const header = existing.length === 0 ? candidateFileHeader(qid) : "";
  const body = existing + header + blocks.join("\n");
  writeFileSync(path, body, "utf8");
  return { path, written, duplicates };
}

// ─── CLI ────────────────────────────────────────────────────────────────────

interface Options {
  readonly drafts: readonly string[];
  readonly questionsDir: string;
  readonly threshold: number;
  readonly top: number;
  readonly write: boolean;
  readonly json: boolean;
}

function printUsage(stream: { write: (s: string) => void }): void {
  stream.write(
    "usage: fleet rulings-from-drafts <draft...> [--questions design-questions] [--threshold 0.35] [--top 3] [--write] [--json]\n" +
      "  Scores every sentence of each <draft> against every open/answered design-question record\n" +
      "  (TF-IDF cosine, deterministic) and files candidates scoring at or above --threshold, top\n" +
      "  --top per record, under design-questions/candidates/<qid>.rn. --write persists them (default:\n" +
      "  print only). Never edits a design-questions/*.rn record.\n",
  );
}

function parseArgs(argv: readonly string[]): { ok: true; options: Options } | { ok: false; code: number } {
  let questionsDir = "design-questions";
  let threshold = 0.35;
  let top = 3;
  let write = false;
  let json = false;
  const drafts: string[] = [];
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i] as string;
    if (arg === "--help" || arg === "-h") {
      printUsage(process.stdout);
      return { ok: false, code: EXIT_OK };
    } else if (arg === "--questions") {
      const value = argv[++i];
      if (value === undefined) {
        process.stderr.write("rulings-from-drafts: --questions requires a directory\n");
        return { ok: false, code: EXIT_USAGE };
      }
      questionsDir = value;
    } else if (arg === "--threshold") {
      const value = Number(argv[++i]);
      if (!Number.isFinite(value) || value < 0 || value > 1) {
        process.stderr.write("rulings-from-drafts: --threshold must be a number in [0, 1]\n");
        return { ok: false, code: EXIT_USAGE };
      }
      threshold = value;
    } else if (arg === "--top") {
      const value = Number(argv[++i]);
      if (!Number.isInteger(value) || value < 1) {
        process.stderr.write("rulings-from-drafts: --top must be a positive integer\n");
        return { ok: false, code: EXIT_USAGE };
      }
      top = value;
    } else if (arg === "--write") {
      write = true;
    } else if (arg === "--json") {
      json = true;
    } else if (arg.startsWith("--")) {
      process.stderr.write(`rulings-from-drafts: unknown flag ${arg}\n`);
      return { ok: false, code: EXIT_USAGE };
    } else {
      drafts.push(arg);
    }
  }
  if (drafts.length === 0) {
    printUsage(process.stderr);
    return { ok: false, code: EXIT_USAGE };
  }
  return { ok: true, options: { drafts, questionsDir, threshold, top, write, json } };
}

interface CandidateReport extends CandidateHit {
  readonly written: boolean;
  readonly duplicate: boolean;
}

export async function run(argv: readonly string[]): Promise<number> {
  const parsed = parseArgs(argv);
  if (!parsed.ok) return parsed.code;
  const { drafts, questionsDir, threshold, top, write, json } = parsed.options;

  const questionsPath = resolve(questionsDir);
  if (!existsSync(questionsPath)) {
    process.stderr.write(`rulings-from-drafts: --questions directory not found: ${questionsDir}\n`);
    return EXIT_USAGE;
  }

  const draftTexts = new Map<string, string>();
  for (const draft of drafts) {
    const path = resolve(draft);
    if (!existsSync(path)) {
      process.stderr.write(`rulings-from-drafts: draft not found: ${draft}\n`);
      return EXIT_USAGE;
    }
    draftTexts.set(draft, readFileSync(path, "utf8"));
  }

  const records = loadQuestionRecords(questionsPath).filter((r) => r.status === "open" || r.status === "answered");

  const sentencesByDraft = new Map<string, Sentence[]>();
  for (const [draftArg, text] of draftTexts) sentencesByDraft.set(draftArg, splitSentences(text));

  const recordDocs = records.map((r) => tokenize([r.title, r.question, r.options, r.recommendation].join(" ")));
  const recordTfs = recordDocs.map((tokens) => termFrequency(tokens));

  const sentenceEntries: { draftPath: string; sentence: Sentence }[] = [];
  for (const [draftArg, sentences] of sentencesByDraft) {
    for (const sentence of sentences) sentenceEntries.push({ draftPath: draftArg, sentence });
  }
  const sentenceTfs = sentenceEntries.map((entry) => termFrequency(tokenize(entry.sentence.text)));

  const idf = buildIdf([...recordTfs, ...sentenceTfs]);
  const recordVectors = recordTfs.map((tf) => weightedVector(tf, idf));
  const sentenceVectors = sentenceTfs.map((tf) => weightedVector(tf, idf));

  const reports: CandidateReport[] = [];

  for (let ri = 0; ri < records.length; ri++) {
    const record = records[ri] as QuestionRecord;
    const recordVector = recordVectors[ri] as Map<string, number>;
    const scored: { entry: (typeof sentenceEntries)[number]; score: number }[] = [];
    for (let si = 0; si < sentenceEntries.length; si++) {
      const score = matchScore(recordVector, sentenceVectors[si] as Map<string, number>);
      if (score >= threshold) scored.push({ entry: sentenceEntries[si] as (typeof sentenceEntries)[number], score });
    }
    scored.sort((a, b) => {
      if (b.score !== a.score) return b.score - a.score;
      if (a.entry.draftPath !== b.entry.draftPath) return a.entry.draftPath.localeCompare(b.entry.draftPath);
      return a.entry.sentence.line - b.entry.sentence.line;
    });
    const kept = scored.slice(0, top);
    const questionStatus = record.status === "open" ? "open" : "answered";
    const relation = questionStatus === "open" ? "answers" : "corroborates";
    const hits: CandidateHit[] = kept.map(({ entry, score }) => ({
      qid: record.id,
      questionStatus,
      relation,
      draftPath: entry.draftPath,
      line: entry.sentence.line,
      quote: entry.sentence.text,
      score,
    }));
    if (hits.length === 0) continue;
    if (write) {
      const outcome = appendCandidates(questionsPath, record.id, hits);
      const writtenKeys = new Set(outcome.written.map((h) => `${h.draftPath}\u0000${String(h.line)}`));
      for (const hit of hits) {
        const key = `${hit.draftPath}\u0000${String(hit.line)}`;
        reports.push({ ...hit, written: writtenKeys.has(key), duplicate: !writtenKeys.has(key) });
      }
    } else {
      for (const hit of hits) reports.push({ ...hit, written: false, duplicate: false });
    }
  }

  if (json) {
    process.stdout.write(
      `${JSON.stringify(
        {
          ok: true,
          threshold,
          top,
          write,
          questionsDir,
          drafts,
          recordsConsidered: records.length,
          candidates: reports,
        },
        null,
        2,
      )}\n`,
    );
    return EXIT_OK;
  }

  if (reports.length === 0) {
    process.stdout.write(`rulings-from-drafts: 0 candidates at or above threshold ${threshold.toFixed(2)} across ${String(records.length)} eligible records.\n`);
    return EXIT_OK;
  }

  const byQid = new Map<string, CandidateReport[]>();
  for (const report of reports) {
    const list = byQid.get(report.qid) ?? [];
    list.push(report);
    byQid.set(report.qid, list);
  }
  for (const [qid, hits] of [...byQid].sort((a, b) => a[0].localeCompare(b[0]))) {
    process.stdout.write(`\n${qid}\n`);
    for (const hit of hits) {
      const flag = write ? (hit.duplicate ? " [duplicate, skipped]" : " [written]") : "";
      process.stdout.write(`  ${hit.relation.padEnd(12)} score ${hit.score.toFixed(2)}  ${hit.draftPath}:${String(hit.line)}${flag}\n`);
      process.stdout.write(`    "${hit.quote}"\n`);
    }
  }
  const writtenCount = reports.filter((r) => r.written).length;
  const duplicateCount = reports.filter((r) => r.duplicate).length;
  process.stdout.write(
    `\n${String(reports.length)} candidate(s) across ${String(byQid.size)} record(s)` +
      (write ? ` — ${String(writtenCount)} written, ${String(duplicateCount)} already on file.\n` : " (dry run; pass --write to file them).\n"),
  );
  return EXIT_OK;
}

if (import.meta.main) process.exit(await run(process.argv.slice(2)));
