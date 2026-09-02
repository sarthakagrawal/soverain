/**
 * `fleet biographer` — the memore memoir of the root house, as a renown
 * file (ADR-0047 Track E; READMEv2's own ruling, transcribed onto
 * design-questions/w3-memore-representation.rn, that memoir objects are
 * renown files; portraits/sarthak-2026-09-02.rn "Across the stack" /
 * "The biographer's first subject").
 *
 * {<Two halves, mem and moir, per the portrait format's own dyad
 * (portraits/FORMAT.rn: "A portrait is a moir on a mem"). A MEM is one
 * `prompts/*.md` file dated on or before `--at`, carrying its path, its
 * receipt line and its title line. A MOIR is one `^judgment` sequence in
 * the portrait whose EVIDENCE is dated on or before `--at`, carrying its
 * original confidence. Both are reused verbatim from their sources -- never
 * regenerated, never paraphrased. ^decision ^why ^mem-moir>}
 *
 * {<Reads the portrait with `astDocument`
 * (../../packages/renown-index/src/ast.ts), per the plan's own instruction,
 * rather than hand-rolled regex over `{<...>}` spans: the real renown
 * grammar is the only thing that reliably tells a sequence's own rags apart
 * from the word "^judgment" merely MENTIONED in someone else's prose (the
 * portrait's own method section and its closing record both say the word
 * `^judgment` inside backticks -- 40 raw substring hits, 38 real
 * judgment-bearing sequences; astDocument gets this right, a grep would
 * not). `AstSpan` offsets are BYTES, not UTF-16 code units -- this
 * document's em dashes and curly quotes make the two diverge partway
 * through the file -- so any byte offset used to index back into the
 * decoded string is first converted with `byteToStringIndex` below.
 * `sequence.value` (the parser's own reconstructed inner text) is used
 * as-is for a judgment's prose: for this document's single-line judgment
 * paragraphs it is exactly the source bytes, and it is the authoritative
 * parse rather than a second, fragile hand-rolled extraction.
 * ^decision ^why ^ast-not-regex ^byte-vs-utf16>}
 *
 * {<A judgment's EVIDENCE DATE is the latest YYYY-MM-DD found in the text
 * strictly between it and the nearer of (a) the closest preceding markdown
 * heading, or (b) the end of the immediately preceding judgment sequence --
 * i.e. "since whatever last closed off a claim in this movement". This is
 * a deterministic proxy for "the latest prompt or ruling date it cites": it
 * is exact wherever a judgment's own supporting quote or fact sits
 * immediately above it (verified by hand against every judgment whose
 * evidence predates 2026-08-21), and it never lets a judgment borrow the
 * header record's `2026-09-02` merely by being early in the file, because
 * the first heading (`## 0 — Method`) already bounds it. A judgment with no
 * dated evidence in its own span falls back to the portrait's own date
 * (from its `id:` line) -- which is why, run `--at` the portrait's own
 * date, every judgment counts as grounded: the fallback IS the cutoff.
 * ^decision ^why ^evidence-dating>}
 *
 * {<Ordering ("roots first"): mems and moirs are grouped by their PRIMARY
 * want -- the `portraits/wants.rn` want whose lexicon they score the most
 * hits against (reusing `primaryWant` from ./portrait-tide.ts), ties to the
 * lower hand-rank, no match sorts into a trailing "unmapped" group -- and
 * the groups are ordered by that want's will at `--at` (the SAME tide
 * computation portrait-tide.ts performs), highest first: the want the
 * ledger currently cares most about is the root the memoir grows from.
 * Within one group, entries run oldest-evidence-first, mem before moir at
 * an exact tie. ^decision ^why ^ordering>}
 *
 * {<No wall clock anywhere in this module; every date is a filename, a
 * `received:` line, an evidence date derived from the portrait's own bytes,
 * or `--at`. ^invariant ^byte-identical>}
 */
import { readFileSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { parseArgs } from "node:util";

import { parseDocument, markdownProfile, type DocumentId } from "../../packages/renown-core/src/index.ts";
import { astDocument } from "../../packages/renown-index/src/ast.ts";
import { loadRegistryEnvironment } from "../../packages/renown-index/src/registry.ts";
import type { DocumentParser } from "../../packages/renown-index/src/indexer.ts";

import {
  computeTide,
  formatDecimal,
  formatRational,
  loadPrompts,
  loadRulings,
  loadWants,
  primaryWant,
  rankByWill,
  type PromptFile,
  type WantRecord,
} from "./portrait-tide.ts";
import { rational, type Rational } from "./will/rational.ts";
import { REPO_ROOT, stableJson } from "./util.ts";

// ─── the portrait's judgments, via astDocument ─────────────────────────────

const MOVEMENT_RAGS: ReadonlySet<string> = new Set(["method", "who", "thinks", "wants", "idea", "better", "falsifier", "stray"]);
const HEADING_RE = /^#{1,6}[ \t].*$/gm;
const DATE_TOKEN_RE = /\d{4}-\d{2}-\d{2}/g;

export interface PortraitJudgment {
  readonly movement: string;
  readonly confidence: string;
  readonly text: string;
  readonly evidenceDate: string;
  readonly sourceRef: string; // "portraits/<file>:<line>"
}

/** Byte offset (as produced by astDocument) -> UTF-16 string index into the same buffer's decoded text. */
function byteToStringIndex(buffer: Buffer, byteOffset: number): number {
  return buffer.subarray(0, byteOffset).toString("utf8").length;
}

function extractPortraitDate(source: string): string {
  const idLine = /^id:[ \t]*(.+)$/m.exec(source);
  const dateMatch = idLine === null ? null : /(\d{4}-\d{2}-\d{2})\s*$/.exec(idLine[1] as string);
  if (dateMatch === null) throw new Error("biographer: cannot find a dated 'id:' line in the portrait's record header");
  return dateMatch[1] as string;
}

/**
 * `@soverain/renown-core`'s package.json resolves the bare specifier to
 * `dist/` for `tsc` (the "types" export condition) but to `src/` for `bun
 * run` (the "bun" condition) -- both point at the same code, but
 * `DocumentId`/`ParseOutcome` are branded types, so the two conditions
 * produce two NOMINALLY distinct brands purely as an artifact of which
 * path a given import used to reach them. `astDocument`'s own
 * `DocumentParser` parameter type (via renown-index's bare-specifier
 * import of renown-core) carries the dist-flavored brand; this file's
 * `parseDocument`/`DocumentId` (via the plan's own relative-src-path rule)
 * carry the src-flavored brand. The cast below is the one seam where that
 * crossing happens; everything either side of it is the one real
 * implementation running under `bun run`. ^decision ^why ^brand-seam>}
 */
function nativeParser(): DocumentParser {
  const parser = {
    profileName: markdownProfile.name,
    parse: (source: string, documentId: DocumentId) => parseDocument(source, { documentId, profile: markdownProfile }),
  };
  return parser as unknown as DocumentParser;
}

export function loadPortrait(portraitPath: string, registryRoot: string): { readonly portraitDate: string; readonly judgments: readonly PortraitJudgment[] } {
  const buffer = readFileSync(portraitPath);
  const source = buffer.toString("utf8");
  const portraitDate = extractPortraitDate(source);

  const envOutcome = loadRegistryEnvironment(registryRoot, process.env);
  if (!envOutcome.ok) {
    throw new Error(`biographer: registry environment: ${envOutcome.errors.map((e) => `${e.code} ${e.path}: ${e.message}`).join("; ")}`);
  }
  const documentId = relative(registryRoot, portraitPath).split(sep).join("/");
  const outcome = astDocument(source, documentId === "" ? "portrait.rn" : documentId, nativeParser(), envOutcome.environment);
  if (!outcome.ok) {
    throw new Error(`biographer: portrait does not parse as renown: ${outcome.diagnostics.map((d) => `${d.code} ${d.message}`).join("; ")}`);
  }

  const { sequences, occurrences } = outcome.envelope;
  const occById = new Map(occurrences.map((occurrence) => [occurrence.id, occurrence] as const));
  const headingIndices: number[] = [];
  for (const match of source.matchAll(HEADING_RE)) headingIndices.push(match.index);
  const nearestHeadingAtOrBefore = (index: number): number => {
    let last = 0;
    for (const heading of headingIndices) {
      if (heading > index) break;
      last = heading;
    }
    return last;
  };

  const judgments: PortraitJudgment[] = [];
  let previousEndIndex = 0;
  for (const seq of sequences) {
    if (seq.span === null) continue; // the document root row
    const ragOccurrences = seq.rags.map((ragId) => occById.get(ragId)).filter((o) => o !== undefined);
    const ragNames = ragOccurrences.map((o) => o.name);
    if (!ragNames.includes("judgment")) continue;

    const movement = ragNames.find((name) => MOVEMENT_RAGS.has(name)) ?? "unknown";
    const confidenceOccurrence = ragOccurrences.find((o) => o.name === "confidence");
    const confidence =
      confidenceOccurrence?.modifier !== null && confidenceOccurrence?.modifier !== undefined && confidenceOccurrence.modifier.kind === "scalar"
        ? confidenceOccurrence.modifier.value
        : "unknown";

    const startIndex = byteToStringIndex(buffer, seq.span.startByte);
    const endIndex = byteToStringIndex(buffer, seq.span.endByte);
    const boundary = Math.max(nearestHeadingAtOrBefore(startIndex), previousEndIndex);
    const precedingText = source.slice(boundary, startIndex);
    const dates = [...precedingText.matchAll(DATE_TOKEN_RE)].map((m) => m[0]);
    const evidenceDate = dates.length > 0 ? ([...dates].sort().at(-1) as string) : portraitDate;

    judgments.push({
      movement,
      confidence,
      text: seq.value,
      evidenceDate,
      sourceRef: `${documentId}:${String(seq.span.startLine)}`,
    });
    previousEndIndex = endIndex;
  }
  return { portraitDate, judgments: Object.freeze(judgments) };
}

// ─── prompt receipt/title lines ────────────────────────────────────────────

const SEPARATOR_LINE_RE = /^-{3,}[ \t]*$/;
const RECEIPT_LINE_RE = /^received:/;
const HEADER_SCAN_LIMIT = 15;

export function analyzePrompt(text: string): { readonly receiptLine: string | null; readonly titleLine: string } {
  const lines = text.split("\n").map((line) => line.replace(/\r$/, ""));
  const receiptLine = RECEIPT_LINE_RE.test(lines[0] ?? "") ? (lines[0] as string) : null;
  let separatorAt = -1;
  for (let i = 0; i < Math.min(lines.length, HEADER_SCAN_LIMIT); i++) {
    if (SEPARATOR_LINE_RE.test(lines[i] as string)) {
      separatorAt = i;
      break;
    }
  }
  const bodyLines = separatorAt === -1 ? lines : lines.slice(separatorAt + 1);
  const titleLine = bodyLines.find((line) => line.trim().length > 0) ?? "";
  return { receiptLine, titleLine };
}

// ─── assembling the memoir ─────────────────────────────────────────────────

interface MemoirEntry {
  readonly kind: "mem" | "moir";
  readonly date: string;
  readonly primary: WantRecord | null;
  readonly sortId: string;
  readonly block: string;
}

function renderMemBlock(prompt: PromptFile): string {
  const { receiptLine, titleLine } = analyzePrompt(prompt.text);
  const receipt = receiptLine ?? `<none in file -- the filename encodes ${prompt.date} ${prompt.time}>`;
  return `{<path: ${prompt.relPath}\nreceipt: ${receipt}\ntitle: ${titleLine}\n^mem>}`;
}

function renderMoirBlock(judgment: PortraitJudgment): string {
  return `{<source: ${judgment.sourceRef}\nevidence-dated: ${judgment.evidenceDate}\ntext: ${judgment.text}\n^${judgment.movement} ^moir ^confidence[${judgment.confidence}]>}`;
}

function excerptOf(text: string, max = 80): string {
  return text.length <= max ? text : `${text.slice(0, max)}…`;
}

export interface BiographerRun {
  readonly subject: string;
  readonly at: string;
  readonly portraitDate: string;
  readonly rendered: string;
  readonly mems: number;
  readonly moirsGrounded: number;
  readonly moirsUngrounded: number;
}

export function buildMemoir(input: {
  readonly subject: string;
  readonly at: string;
  readonly rate: Rational;
  readonly portraitPath: string;
  readonly registryRoot: string;
  readonly wantsPath: string;
  readonly promptsDir: string;
  readonly questionsDir: string;
  readonly args: string;
}): BiographerRun {
  const { subject, at, rate, portraitPath, registryRoot, wantsPath, promptsDir, questionsDir, args } = input;
  const { portraitDate, judgments } = loadPortrait(portraitPath, registryRoot);
  const wants = loadWants(wantsPath);
  const prompts = loadPrompts(promptsDir);
  const rulings = loadRulings(questionsDir);

  const tide = computeTide({ wants, prompts, rulings, at, rate });
  const ranked = rankByWill(tide.rows);
  const willRankById = new Map(ranked.map((row) => [row.want.id, row] as const));

  const eligiblePrompts = prompts.filter((p) => p.date <= at);
  const groundedJudgments = judgments.filter((j) => j.evidenceDate <= at);
  const ungroundedJudgments = judgments.filter((j) => j.evidenceDate > at);

  const entries: MemoirEntry[] = [];
  for (const prompt of eligiblePrompts) {
    entries.push({ kind: "mem", date: prompt.date, primary: primaryWant(prompt.text, wants), sortId: prompt.relPath, block: renderMemBlock(prompt) });
  }
  for (const judgment of groundedJudgments) {
    entries.push({
      kind: "moir",
      date: judgment.evidenceDate,
      primary: primaryWant(judgment.text, wants),
      sortId: judgment.sourceRef,
      block: renderMoirBlock(judgment),
    });
  }

  const groupKey = (entry: MemoirEntry): string => entry.primary?.id ?? "￿-unmapped";
  const groups = new Map<string, MemoirEntry[]>();
  for (const entry of entries) {
    const key = groupKey(entry);
    const bucket = groups.get(key) ?? [];
    bucket.push(entry);
    groups.set(key, bucket);
  }
  for (const bucket of groups.values()) {
    bucket.sort((a, b) => (a.date !== b.date ? a.date.localeCompare(b.date) : a.kind !== b.kind ? (a.kind === "mem" ? -1 : 1) : a.sortId.localeCompare(b.sortId)));
  }

  const orderedWantIds = [...ranked].map((row) => row.want.id);
  const lines: string[] = [];
  lines.push("#!renown/1.1");
  lines.push(`# derived — the memoir of ${subject}'s root house, at ${at}`);
  lines.push("");
  lines.push(`{<print: memoir-${at}`);
  lines.push("provenance: derived");
  lines.push(`from: ${relative(REPO_ROOT, portraitPath).split(sep).join("/")}, prompts/*.md, portraits/wants.rn, design-questions/*.rn`);
  lines.push(`by: fleet biographer ${args}`);
  lines.push("^print ^derived>}");
  lines.push("");
  lines.push("## The memoir");
  lines.push("");
  lines.push(
    "Grouped by the want each mem or moir most touches (portraits/wants.rn's lexicon), groups ordered by that want's will at this date -- roots (highest will) first. An entry touching no want's lexicon at all falls into Unmapped, last.",
  );

  let anyGroupEmitted = false;
  for (const wantId of orderedWantIds) {
    const bucket = groups.get(wantId);
    if (bucket === undefined || bucket.length === 0) continue;
    const row = willRankById.get(wantId);
    if (row === undefined) continue;
    anyGroupEmitted = true;
    lines.push("");
    lines.push(`### ${row.willRank}. ${row.want.want} (will ${formatRational(row.will)} = ${formatDecimal(row.will)})`);
    lines.push("");
    for (const entry of bucket) lines.push(entry.block, "");
  }
  const unmapped = groups.get("￿-unmapped");
  if (unmapped !== undefined && unmapped.length > 0) {
    anyGroupEmitted = true;
    lines.push("");
    lines.push("### Unmapped");
    lines.push("");
    for (const entry of unmapped) lines.push(entry.block, "");
  }
  if (!anyGroupEmitted) {
    lines.push("");
    lines.push("(no mem or moir is dated on or before this date)");
  }

  lines.push("");
  lines.push(`## Ungrounded, at ${at}`);
  lines.push("");
  if (ungroundedJudgments.length === 0) {
    lines.push(
      `{<Every judgment in the portrait is grounded at ${at}: none has evidence dated after this cutoff. At the portrait's own date this is true by construction -- a judgment with no dated evidence in its own span falls back to the portrait's date, which equals the cutoff here. ^judgment ^confidence[1.0] ^ungrounded>}`,
    );
  } else {
    lines.push(
      `{<${String(ungroundedJudgments.length)} of ${String(judgments.length)} judgments are not yet grounded at ${at} -- their nearest dated evidence (or, absent that, the portrait's own date) falls after this cutoff. Listed below by movement, confidence, and the date they would ground on. ^judgment ^confidence[1.0] ^ungrounded>}`,
    );
    lines.push("");
    lines.push("| movement | confidence | would ground on | excerpt |");
    lines.push("|---|---|---|---|");
    for (const judgment of ungroundedJudgments) {
      lines.push(`| ${judgment.movement} | ${judgment.confidence} | ${judgment.evidenceDate} | ${excerptOf(judgment.text).replace(/\|/g, "\\|")} |`);
    }
  }
  lines.push("");

  return {
    subject,
    at,
    portraitDate,
    rendered: lines.join("\n"),
    mems: eligiblePrompts.length,
    moirsGrounded: groundedJudgments.length,
    moirsUngrounded: ungroundedJudgments.length,
  };
}

// ─── CLI ───────────────────────────────────────────────────────────────────

const USAGE =
  "usage: fleet biographer --subject <name> --at <YYYY-MM-DD> [--rate <n>/<d>] [--out <path>] [--portrait <path>] [--wants <path>] [--prompts <dir>] [--questions <dir>] [--json]";

function isIsoDate(value: string): boolean {
  return /^\d{4}-\d{2}-\d{2}$/.test(value);
}

function parseRateArg(value: string): Rational {
  const match = /^(\d+)(?:\/(\d+))?$/.exec(value.trim());
  if (match === null) throw new Error(`--rate must look like '1/2', got '${value}'`);
  return rational(BigInt(match[1] as string), match[2] === undefined ? 1n : BigInt(match[2]));
}

export async function run(argv: readonly string[]): Promise<number> {
  let values: Record<string, string | boolean | undefined>;
  try {
    ({ values } = parseArgs({
      args: argv as string[],
      options: {
        subject: { type: "string" },
        at: { type: "string" },
        rate: { type: "string" },
        out: { type: "string" },
        portrait: { type: "string" },
        wants: { type: "string" },
        prompts: { type: "string" },
        questions: { type: "string" },
        json: { type: "boolean", default: false },
        help: { type: "boolean", default: false },
      },
      allowPositionals: false,
    }));
  } catch (error) {
    process.stderr.write(`fleet biographer: ${error instanceof Error ? error.message : String(error)}\n${USAGE}\n`);
    return 2;
  }
  if (values.help === true) {
    process.stdout.write(`${USAGE}\n`);
    return 0;
  }
  const subject = values.subject as string | undefined;
  const at = values.at as string | undefined;
  if (subject === undefined || subject.trim().length === 0) {
    process.stderr.write(`fleet biographer: --subject is required\n${USAGE}\n`);
    return 2;
  }
  if (at === undefined || !isIsoDate(at)) {
    process.stderr.write(`fleet biographer: --at <YYYY-MM-DD> is required\n${USAGE}\n`);
    return 2;
  }
  let rate: Rational;
  try {
    rate = values.rate === undefined ? rational(1, 2) : parseRateArg(values.rate as string);
  } catch (error) {
    process.stderr.write(`fleet biographer: ${error instanceof Error ? error.message : String(error)}\n`);
    return 2;
  }

  const portraitPath = (values.portrait as string | undefined) ?? join(REPO_ROOT, "portraits/sarthak-2026-09-02.rn");
  const wantsPath = (values.wants as string | undefined) ?? join(REPO_ROOT, "portraits/wants.rn");
  const promptsDir = (values.prompts as string | undefined) ?? join(REPO_ROOT, "prompts");
  const questionsDir = (values.questions as string | undefined) ?? join(REPO_ROOT, "design-questions");
  const outPath = (values.out as string | undefined) ?? join(REPO_ROOT, "portraits/derived", `memoir-${at}.rn`);
  // loadRegistryEnvironment degrades to an empty layer whenever
  // `<root>/renown-registry.json` is missing (ENOENT/ENOTDIR are both
  // swallowed by registry.ts's own readLayer), so REPO_ROOT is always a
  // safe registry root regardless of where --portrait actually points.
  const registryRoot = REPO_ROOT;

  let result: BiographerRun;
  try {
    result = buildMemoir({
      subject,
      at,
      rate,
      portraitPath,
      registryRoot,
      wantsPath,
      promptsDir,
      questionsDir,
      args: `--subject ${subject} --at ${at} --rate ${formatRational(rate)}`,
    });
  } catch (error) {
    process.stderr.write(`fleet biographer: ${error instanceof Error ? error.message : String(error)}\n`);
    return 1;
  }

  await Bun.write(outPath, result.rendered);
  if (values.json === true) {
    process.stdout.write(
      stableJson({ subject: result.subject, at: result.at, portraitDate: result.portraitDate, mems: result.mems, moirsGrounded: result.moirsGrounded, moirsUngrounded: result.moirsUngrounded }),
    );
  } else {
    process.stdout.write(`fleet biographer: wrote ${outPath} (${String(result.mems)} mems, ${String(result.moirsGrounded)} moirs grounded, ${String(result.moirsUngrounded)} not yet)\n`);
  }
  return 0;
}
