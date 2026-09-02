/**
 * `fleet daring` — the daring meter (ADR-0047 Track F; portrait §5 "Show him
 * the distance, not the draft").
 *
 * {<The user's own framing (prompts/2026-09-02-0157-…, "Show him the
 * distance"): "He asked for edit distance from his plan as an objective. The
 * cheapest honouring of it is a line on every proposal: how far this departs
 * from what you asked, and where." This module is that line. It is
 * deliberately NOT a quality judgment — a high-departure proposal is not a
 * bad one, and a fully-hugging one is not automatically good; the meter only
 * reports distance so a human (or a later, smarter judge) can decide what to
 * do with it. ^decision ^scope ^why>}
 *
 * {<Method: sentence-level Jaccard term overlap, chosen over TF-IDF cosine
 * (which `rulings-from-drafts`, Track D, uses) because daring compares two
 * whole DOCUMENTS with no shared corpus to build IDF weights from ahead of
 * time — Jaccard needs nothing but the two documents in front of it, is
 * symmetric, and is trivially deterministic. A fixed, embedded stopword list
 * removes common English function words before the set operation so that
 * "the/a/is/of" agreement does not manufacture false hugging; every other
 * token survives, including his coinages. ^decision ^method>}
 *
 * {<Both documents run through the SAME cleaning pipeline
 * (`extractSentences`): renown sequence delimiters (`{<`/`>}`) and rag tokens
 * (`^name`, `^name(meta)`, `^name[x]`, `^name0.85`) are stripped before terms
 * are drawn, fenced code blocks are skipped entirely, and a short metadata
 * header (a `---` line within the first 15 lines, the `prompts/` dataset's
 * own convention) is dropped so `received:`/`session:`/`context:` bookkeeping
 * never counts as something he "asked". A sentence's TEXT is therefore never
 * byte-identical to the source line — that is only a constraint on
 * `fidelity`'s verbatim title line, never on this module, which only ever
 * measures term overlap and never re-emits his prose as a quotation.
 * ^decision ^method ^hazard>}
 *
 * {<Exit codes follow `fleet/src/cli.ts`'s convention loosely: 2 for a usage
 * error (missing `--asked`/`--proposed`, `--record` without `--run-id`), 1
 * when a named file cannot be read, 0 otherwise — including when departure is
 * high. There is no "too much departure" failure threshold in the brief;
 * daring REPORTS distance, it does not gate on it. ^decision ^exit-codes>}
 *
 * {<`extractSentences`/`jaccardSimilarity`/`stripLeadingHeader` are exported
 * for `fidelity.ts` (same track, same file-cleaning hazard) to reuse rather
 * than re-implement — the two modules must agree on what counts as a
 * "content word" or their two proxies would silently diverge. ^decision
 * ^reuse>}
 */
import { existsSync, mkdirSync, readFileSync } from "node:fs";
import { basename, dirname, extname, resolve } from "node:path";
import { AgentLedger } from "./agent-ledger.ts";
import { sha256, slug } from "./util.ts";

// ─── Shared text pipeline (also used by fidelity.ts) ────────────────────────

/**
 * {<A small, fixed, embedded English stopword list — no dependency, no
 * locale data file, byte-identical on every run. It exists only to keep
 * function-word agreement from inflating Jaccard scores; it is not a claim
 * about English generally. ^decision ^stopwords>}
 */
const STOPWORDS: ReadonlySet<string> = new Set([
  "a", "an", "and", "are", "as", "at", "be", "been", "being", "but", "by",
  "can", "could", "did", "do", "does", "don", "for", "from", "further",
  "had", "has", "have", "he", "her", "here", "hers", "him", "his", "how",
  "i", "if", "in", "into", "is", "it", "its", "just", "may", "might", "more",
  "most", "must", "my", "no", "nor", "not", "now", "of", "on", "once",
  "only", "or", "other", "our", "over", "own", "s", "same", "shall",
  "she", "should", "so", "some", "such", "t", "than", "that", "the",
  "their", "them", "then", "there", "these", "they", "this", "those",
  "to", "too", "under", "very", "was", "we", "were", "what", "when",
  "where", "which", "who", "whom", "why", "will", "with", "would",
  "you", "your", "yours",
]);

export interface Sentence {
  readonly line: number;
  readonly text: string;
  readonly terms: ReadonlySet<string>;
}

/** {<Only used to keep the header-stripping heuristic bounded: a document's
 * OWN `---` used as a mid-document horizontal rule must never be mistaken
 * for the `prompts/` dataset's header separator. 15 lines comfortably covers
 * every header this dataset actually writes (`received`/`session`/`context`
 * plus one blank line) with room to spare. ^decision ^bound>}
 */
const HEADER_SEARCH_BOUND = 15;

export function stripLeadingHeader(text: string, bound = HEADER_SEARCH_BOUND): string {
  const lines = text.split("\n");
  const limit = Math.min(bound, lines.length);
  for (let i = 0; i < limit; i += 1) {
    if (lines[i]!.trim() === "---") return lines.slice(i + 1).join("\n");
  }
  return text;
}

/** The first non-empty line of `text`, byte for byte — no trimming beyond
 * dropping the line's own trailing `\r`. `null` when the text has no
 * non-empty line at all. */
export function firstNonEmptyLine(text: string): string | null {
  for (const rawLine of text.split("\n")) {
    const line = rawLine.endsWith("\r") ? rawLine.slice(0, -1) : rawLine;
    if (line.trim().length > 0) return line;
  }
  return null;
}

const RAG_TOKEN = /\^[A-Za-z][\w.-]*(?:\([^()]*\)|\[[^[\]]*\])?/g;
const FENCE_LINE = /^(```|~~~)/;
const HEADING_MARKER = /^#{1,6}\s+/;
const BULLET_MARKER = /^[-*]\s+/;
const BLOCKQUOTE_MARKER = /^>\s?/;
const EMPHASIS_CHARS = /[`*_]/g;
const SENTENCE_BOUNDARY = /(?<=[.!?])\s+/;
const WORD = /[a-z0-9]+/g;

function cleanLine(rawLine: string): string {
  let text = rawLine.replaceAll("{<", " ").replaceAll(">}", " ");
  text = text.replace(RAG_TOKEN, " ");
  text = text.replace(HEADING_MARKER, "");
  text = text.replace(BULLET_MARKER, "");
  text = text.replace(BLOCKQUOTE_MARKER, "");
  text = text.replace(EMPHASIS_CHARS, "");
  return text.replace(/\s+/g, " ").trim();
}

function splitSentences(cleaned: string): readonly string[] {
  if (cleaned === "") return [];
  return cleaned
    .split(SENTENCE_BOUNDARY)
    .map((part) => part.trim())
    .filter((part) => part.length > 0);
}

export function tokenize(text: string): ReadonlySet<string> {
  const terms = new Set<string>();
  for (const match of text.toLowerCase().matchAll(WORD)) {
    if (!STOPWORDS.has(match[0])) terms.add(match[0]);
  }
  return terms;
}

/** {<Splits a filesystem path into terms the same way a prose sentence is
 * tokenized, so a commit's touched paths can be compared against a prompt's
 * content words on equal footing (`fleet/src/daring.ts` contributes `fleet`,
 * `src`, `daring`, `ts`). Reused by `fidelity.ts`. ^decision ^reuse>}
 */
export function tokenizePath(path: string): ReadonlySet<string> {
  return tokenize(path.replace(/[/._-]/g, " "));
}

/**
 * {<Line-preserving, not paragraph-preserving: a renown sequence MAY span
 * several physical lines (this file's own header does), but attributing each
 * extracted sentence to the physical line it starts on gives `daring`'s
 * "where" citation and `fidelity`'s misses strictly MORE precise locations
 * than a multi-line span would, at the cost of occasionally splitting one
 * logical sequence's prose across several "sentences" that happen to share a
 * line. Sentence-level is a proxy, not a parse — this trade favors the
 * citation the brief actually asks for. ^decision ^method>}
 */
export function extractSentences(rawText: string): readonly Sentence[] {
  const sentences: Sentence[] = [];
  let inFence = false;
  const lines = rawText.split("\n");
  for (let i = 0; i < lines.length; i += 1) {
    const rawLine = lines[i]!;
    if (FENCE_LINE.test(rawLine.trim())) {
      inFence = !inFence;
      continue;
    }
    if (inFence) continue;
    const cleaned = cleanLine(rawLine);
    for (const text of splitSentences(cleaned)) {
      const terms = tokenize(text);
      // {<A "sentence" with no content terms at all — a bare label like "S"
      // or a lone stopword, common in the commission prompt's pasted table
      // cells (portrait viewer tab fragments: "cost", "S", confidence
      // numbers) — carries nothing a Jaccard set operation can compare. Left
      // in, it can only ever score 0 against everything and always reads as
      // "not hugged", inflating departure/deflating hugging on noise rather
      // than content. Dropping it is the same anti-vacuity move the ledger
      // already makes elsewhere: a unit with nothing to compare is not
      // evidence of a mismatch. ^decision ^anti-vacuity ^hazard>}
      if (terms.size === 0) continue;
      sentences.push({ line: i + 1, text, terms });
    }
  }
  return sentences;
}

export function jaccardSimilarity(a: ReadonlySet<string>, b: ReadonlySet<string>): number {
  if (a.size === 0 || b.size === 0) return 0;
  let intersection = 0;
  for (const term of a) if (b.has(term)) intersection += 1;
  const union = a.size + b.size - intersection;
  return union === 0 ? 0 : intersection / union;
}

// ─── Daring computation ──────────────────────────────────────────────────────

export interface SentenceVerdict {
  readonly sentence: Sentence;
  readonly bestScore: number;
  readonly bestMatchLine: number | null;
}

export interface DaringComputation {
  readonly askPath: string;
  readonly proposedPath: string;
  readonly threshold: number;
  readonly askVerdicts: readonly SentenceVerdict[];
  readonly proposedVerdicts: readonly SentenceVerdict[];
  readonly hugging: number;
  readonly departure: number;
  readonly topDeparting: readonly SentenceVerdict[];
  readonly askDigest: string;
  readonly proposalDigest: string;
}

const DEFAULT_THRESHOLD = 0.2;
const DEFAULT_TOP = 5;

function bestMatch(sentence: Sentence, against: readonly Sentence[]): SentenceVerdict {
  let bestScore = 0;
  let bestMatchLine: number | null = null;
  for (const candidate of against) {
    const score = jaccardSimilarity(sentence.terms, candidate.terms);
    if (score > bestScore) {
      bestScore = score;
      bestMatchLine = candidate.line;
    }
  }
  return { sentence, bestScore, bestMatchLine };
}

export function computeDaring(
  askText: string,
  proposedText: string,
  askPath: string,
  proposedPath: string,
  threshold: number = DEFAULT_THRESHOLD,
  top: number = DEFAULT_TOP,
): DaringComputation {
  const askSentences = extractSentences(stripLeadingHeader(askText));
  const proposedSentences = extractSentences(stripLeadingHeader(proposedText));

  const askVerdicts = askSentences.map((s) => bestMatch(s, proposedSentences));
  const proposedVerdicts = proposedSentences.map((s) => bestMatch(s, askSentences));

  const huggedCount = askVerdicts.filter((v) => v.bestScore >= threshold).length;
  const departingVerdicts = proposedVerdicts.filter((v) => v.bestScore < threshold);

  const hugging = askVerdicts.length === 0 ? 0 : huggedCount / askVerdicts.length;
  const departure = proposedVerdicts.length === 0 ? 0 : departingVerdicts.length / proposedVerdicts.length;

  const topDeparting = [...departingVerdicts]
    .sort((a, b) => (a.bestScore !== b.bestScore ? a.bestScore - b.bestScore : a.sentence.line - b.sentence.line))
    .slice(0, top);

  return {
    askPath,
    proposedPath,
    threshold,
    askVerdicts,
    proposedVerdicts,
    hugging,
    departure,
    topDeparting,
    askDigest: sha256(askText),
    proposalDigest: sha256(proposedText),
  };
}

// ─── Rendering ───────────────────────────────────────────────────────────────

function pct(fraction: number): number {
  return Math.round(fraction * 100);
}

function excerpt(text: string, max = 140): string {
  return text.length <= max ? text : `${text.slice(0, max - 1)}…`;
}

function whereClause(result: DaringComputation): string {
  if (result.topDeparting.length === 0) return "(no departing sentences)";
  const seen = new Set<string>();
  const locations: string[] = [];
  for (const verdict of result.topDeparting) {
    const location = `${result.proposedPath}:${String(verdict.sentence.line)}`;
    if (seen.has(location)) continue;
    seen.add(location);
    locations.push(location);
  }
  return locations.join(", ");
}

function headline(result: DaringComputation): string {
  return `departs ${String(pct(result.departure))}% from what you asked; hugs ${String(pct(result.hugging))}% of it; where: ${whereClause(result)}`;
}

function printName(askPath: string, proposedPath: string): string {
  const askSlug = slug(basename(askPath, extname(askPath)));
  const proposedSlug = slug(basename(proposedPath, extname(proposedPath)));
  return `daring-${proposedSlug}-vs-${askSlug}`;
}

function renderRn(result: DaringComputation, invocation: string): string {
  const lines: string[] = [];
  lines.push("#!renown/1.1");
  lines.push(`# The daring meter — ${result.proposedPath} against ${result.askPath}`);
  lines.push("");
  lines.push("{<print: " + printName(result.askPath, result.proposedPath));
  lines.push("provenance: derived");
  lines.push(`from: ${result.askPath}, ${result.proposedPath}`);
  lines.push(`by: ${invocation}`);
  lines.push("^print ^derived>}");
  lines.push("");
  lines.push(`{<${headline(result)} ^fact ^headline>}`);
  lines.push("");
  lines.push("## Method");
  lines.push("");
  lines.push(
    `{<Hugging is the share of the ask's ${String(result.askVerdicts.length)} sentences with a` +
      ` proposal sentence at or above Jaccard term overlap ${result.threshold.toFixed(2)}; departure is the` +
      ` share of the proposal's ${String(result.proposedVerdicts.length)} sentences with no ask sentence` +
      ` reaching it. Both documents are cleaned of renown decoration and a leading metadata header before` +
      ` sentences are drawn; terms drop a fixed English stopword list. Deterministic — no model call.` +
      ` ^fact ^method>}`,
  );
  lines.push("");
  lines.push("## Ask sentences");
  lines.push("");
  lines.push("| line | hugged | best score | best match (proposed line) | text |");
  lines.push("| --- | --- | --- | --- | --- |");
  for (const v of result.askVerdicts) {
    const hugged = v.bestScore >= result.threshold ? "yes" : "no";
    lines.push(
      `| ${String(v.sentence.line)} | ${hugged} | ${v.bestScore.toFixed(2)} | ${v.bestMatchLine === null ? "—" : String(v.bestMatchLine)} | ${excerpt(v.sentence.text)} |`,
    );
  }
  lines.push("");
  const departingAll = result.proposedVerdicts.filter((v) => v.bestScore < result.threshold);
  lines.push(`## Proposal — departing sentences (${String(departingAll.length)} of ${String(result.proposedVerdicts.length)})`);
  lines.push("");
  lines.push("| line | best score | best match (ask line) | text |");
  lines.push("| --- | --- | --- | --- |");
  for (const v of departingAll) {
    lines.push(`| ${String(v.sentence.line)} | ${v.bestScore.toFixed(2)} | ${v.bestMatchLine === null ? "—" : String(v.bestMatchLine)} | ${excerpt(v.sentence.text)} |`);
  }
  lines.push("");
  lines.push(
    `{<${String(result.askVerdicts.length)} ask sentences, ${String(result.proposedVerdicts.length)} proposal` +
      ` sentences, ${String(departingAll.length)} departing, threshold ${result.threshold.toFixed(2)}, top ${String(result.topDeparting.length)} shown in the headline. ^fact ^summary>}`,
  );
  lines.push("");
  return lines.join("\n");
}

// ─── CLI ─────────────────────────────────────────────────────────────────────

const USAGE = [
  "usage: fleet daring --asked <file> --proposed <file> [--threshold <0..1>] [--top <n>]",
  "                     [--record --run-id <id> [--db <path>]] [--json] [--help]",
].join("\n");

interface Flags {
  asked?: string;
  proposed?: string;
  threshold: number;
  top: number;
  record: boolean;
  runId?: string;
  db?: string;
  json: boolean;
  help: boolean;
}

function parseArgv(argv: readonly string[]): Flags | null {
  const flags: Flags = { threshold: DEFAULT_THRESHOLD, top: DEFAULT_TOP, record: false, json: false, help: false };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i]!;
    const next = (): string | null => { i += 1; return i < argv.length ? argv[i]! : null; };
    switch (arg) {
      case "--asked": { const value = next(); if (value === null) return null; flags.asked = value; break; }
      case "--proposed": { const value = next(); if (value === null) return null; flags.proposed = value; break; }
      case "--threshold": {
        const raw = next();
        const value = raw === null ? NaN : Number(raw);
        if (!Number.isFinite(value) || value < 0 || value > 1) return null;
        flags.threshold = value;
        break;
      }
      case "--top": {
        const raw = next();
        const value = raw === null ? NaN : Number(raw);
        if (!Number.isInteger(value) || value < 1) return null;
        flags.top = value;
        break;
      }
      case "--record": flags.record = true; break;
      case "--run-id": { const value = next(); if (value === null) return null; flags.runId = value; break; }
      case "--db": { const value = next(); if (value === null) return null; flags.db = value; break; }
      case "--json": flags.json = true; break;
      case "--help": flags.help = true; break;
      default: return null;
    }
  }
  return flags;
}

const DEFAULT_LEDGER_PATH = "fleet/.local/agent-ledger.sqlite3";

export async function run(argv: readonly string[]): Promise<number> {
  const flags = parseArgv(argv);
  if (flags === null) {
    process.stderr.write(`${USAGE}\n`);
    return 2;
  }
  if (flags.help) {
    process.stdout.write(`${USAGE}\n`);
    return 0;
  }
  if (!flags.asked || !flags.proposed) {
    process.stderr.write(`fleet daring requires --asked <file> and --proposed <file>.\n${USAGE}\n`);
    return 2;
  }
  if (flags.record && !flags.runId) {
    process.stderr.write(`fleet daring --record requires --run-id <id>.\n${USAGE}\n`);
    return 2;
  }

  const askPath = resolve(process.cwd(), flags.asked);
  const proposedPath = resolve(process.cwd(), flags.proposed);
  if (!existsSync(askPath)) {
    process.stderr.write(`fleet daring: cannot read --asked file: ${flags.asked}\n`);
    return 1;
  }
  if (!existsSync(proposedPath)) {
    process.stderr.write(`fleet daring: cannot read --proposed file: ${flags.proposed}\n`);
    return 1;
  }

  const askText = readFileSync(askPath, "utf8");
  const proposedText = readFileSync(proposedPath, "utf8");
  const result = computeDaring(askText, proposedText, flags.asked, flags.proposed, flags.threshold, flags.top);

  if (flags.record) {
    const dbPath = flags.db ?? DEFAULT_LEDGER_PATH;
    if (dbPath !== ":memory:") mkdirSync(dirname(resolve(process.cwd(), dbPath)), { recursive: true, mode: 0o700 });
    const ledger = new AgentLedger(dbPath === ":memory:" ? dbPath : resolve(process.cwd(), dbPath));
    ledger.recordDaring({
      runId: flags.runId!,
      askDigest: result.askDigest,
      proposalDigest: result.proposalDigest,
      hugging: result.hugging,
      departure: result.departure,
    });
  }

  if (flags.json) {
    process.stdout.write(
      `${JSON.stringify(
        {
          askPath: flags.asked,
          proposedPath: flags.proposed,
          threshold: result.threshold,
          hugging: result.hugging,
          departure: result.departure,
          headline: headline(result),
          where: result.topDeparting.map((v) => ({ line: v.sentence.line, text: v.sentence.text, bestScore: v.bestScore })),
          askDigest: result.askDigest,
          proposalDigest: result.proposalDigest,
          recorded: flags.record ? { runId: flags.runId } : null,
        },
        null,
        2,
      )}\n`,
    );
    return 0;
  }

  const invocation = argv.length === 0 ? "fleet daring" : `fleet daring ${argv.join(" ")}`;
  process.stdout.write(renderRn(result, invocation));
  return 0;
}
