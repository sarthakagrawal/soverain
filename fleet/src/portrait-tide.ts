/**
 * `fleet portrait-tide` — rank the portrait's §3 wants by will, not by hand
 * count (ADR-0047 Track E; portraits/sarthak-2026-09-02.rn §5, "Rank his
 * wants by will, not by counting").
 *
 * {<Reuses the will economy's ARITHMETIC AND VOCABULARY from
 * `fleet/src/will/rational.ts` (exact-rational, no floats) and
 * `fleet/src/will/decay.ts` (`weakestTouchWeight` = r³) exactly as the plan
 * instructs, but does NOT reuse `fleet/src/will/tide.ts` /
 * `fleet/src/will/attention.ts`'s literal event/store types
 * (`WillValueEvent`, `AttentionEvent`, `WillPolicy`, the SQLite `WillStore`).
 * Those are shaped for the goodwill ledger's `WorkRef` (workId/revision/
 * sha256 digest) and a signal-weighted evaluator policy; a "want" is neither
 * a work nor a ledger event, and forcing eleven hand-authored wants through
 * that machinery would be a large adapter for a one-shot deterministic
 * reading. This module re-derives the SAME identity tide.ts documents --
 * `Gₙ = max(0, r·Gₙ₋₁ + Mₙ)`, decay-never-mints, the attention pool that
 * vanishes unless a mint lands in its own tide -- directly against
 * `Rational` arithmetic, over a domain of wants instead of works.
 * ^decision ^why ^reuse-arithmetic-not-schema>}
 *
 * {<Tide = calendar day, by this track's own charter ("A tide is a day"),
 * which is NARROWER than the general engine's tide ("one r per tide RUN,
 * not per wall-clock interval" -- tide.ts's own module doc). That is a
 * deliberate divergence for this derived reading, not an error: a portrait
 * asks "what did he care about on date X", so the clock has to be the
 * calendar, not the run cadence. Every day from the earliest dated event
 * (prompt or ruling) through `--at`, inclusive, is its own turn, decayed by
 * `--rate` (default 1/2) whether or not anything happened that day.
 * ^decision ^why ^tide-is-a-day>}
 *
 * {<Attention events are `prompts/*.md` files (date from the filename, the
 * dataset's own convention); a prompt is an attention event on every want
 * whose lexicon (portraits/wants.rn) it contains, weighted `hits * r³`
 * (generalizing decay.ts's flat r³-per-event to a term-count-scaled version,
 * since a prompt that uses a want's vocabulary five times is a stronger
 * signal than one that uses it once -- still riding the one-parameter
 * clock, no second knob). Mints are `design-questions/*.rn` rulings (a
 * non-empty `answer:` line), weight 1 flat per the plan's own text, dated
 * from the first parenthetical in the answer that contains a decider and a
 * date (taking the LATEST date inside it, for the rare case of two
 * ratifying acts in one parenthetical -- see w1), falling back to the
 * `phase:` line's own trailing date when the answer carries no dated
 * parenthetical at all (w3, w4). A record with neither is excluded and
 * named in the closing note rather than silently defaulted.
 * ^decision ^why ^mint-dating>}
 *
 * {<Term matching is whole-word, case-insensitive, substring-free
 * (`\bterm\b`), over the FULL file text (prompt body including its header,
 * or the design-question record's full bytes) -- simplest deterministic
 * proxy, matching Track D's and Track F's own "deterministic proxy, no
 * model" framing. Bare "will" is deliberately never used as a lexicon term
 * anywhere in `portraits/wants.rn`: principles/will.rn itself documents
 * that the word "collides with the English auxiliary verb in essentially
 * every document in this repository", so it would fire on ordinary
 * future-tense prose rather than on the want it is meant to signal.
 * ^decision ^why ^no-bare-will>}
 *
 * {<Byte-identical replay, no wall clock: every date in this module comes
 * from a filename, a `received:`/`phase:`/answer line, or the `--at`
 * argument. `Date.now()` never appears here. ^invariant ^byte-identical>}
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { parseArgs } from "node:util";

import { add, compare, maximum, multiply, rational, type Rational, ZERO } from "./will/rational.ts";
import { weakestTouchWeight } from "./will/decay.ts";
import { isReadableDirectory, REPO_ROOT, sortedDirectoryEntries, stableJson } from "./util.ts";

// ─── wants registry ───────────────────────────────────────────────────────

export interface WantRecord {
  readonly id: string;
  readonly handRank: number;
  readonly want: string;
  readonly lexicon: readonly string[];
}

const WANT_RECORD_RE = /\{<record: want\r?\n([\s\S]*?)>\}/g;
const FIELD_LINE_RE = /^([a-z][a-z-]*):[ \t]*(.*)$/;

/** Parse `portraits/wants.rn` (or a scratch fixture in the same shape). */
export function loadWants(path: string): readonly WantRecord[] {
  const text = readFileSync(path, "utf8");
  const records: WantRecord[] = [];
  for (const match of text.matchAll(WANT_RECORD_RE)) {
    const body = match[1] ?? "";
    const fields = new Map<string, string>();
    for (const rawLine of body.split("\n")) {
      const line = rawLine.replace(/\r$/, "");
      if (line.startsWith("^") || line.trim().length === 0) continue;
      const fieldMatch = FIELD_LINE_RE.exec(line);
      if (fieldMatch) fields.set(fieldMatch[1] as string, fieldMatch[2] as string);
    }
    const id = fields.get("id");
    const handRankRaw = fields.get("hand-rank");
    const wantRaw = fields.get("want");
    const lexiconRaw = fields.get("lexicon");
    if (id === undefined || handRankRaw === undefined || wantRaw === undefined || lexiconRaw === undefined) {
      throw new Error(`malformed want record in ${path}: needs id, hand-rank, want, lexicon`);
    }
    const want = wantRaw.replace(/^"([\s\S]*)"$/, "$1");
    const lexicon = lexiconRaw.split("|").map((term) => term.trim()).filter((term) => term.length > 0);
    if (lexicon.length === 0) throw new Error(`want record ${id} in ${path} has an empty lexicon`);
    records.push({ id, handRank: Number(handRankRaw), want, lexicon: Object.freeze(lexicon) });
  }
  if (records.length === 0) throw new Error(`no want records found in ${path}`);
  return Object.freeze([...records].sort((a, b) => a.handRank - b.handRank));
}

// ─── attention source: prompts/*.md ───────────────────────────────────────

export interface PromptFile {
  readonly relPath: string;
  readonly date: string;
  readonly time: string;
  readonly text: string;
}

const PROMPT_FILENAME_RE = /^(\d{4}-\d{2}-\d{2})-(\d{2})(\d{2})-.+\.md$/;

/** Every `<dir>/*.md` matching the dataset's own `YYYY-MM-DD-HHMM-slug.md` shape; `README.md` never matches. */
export function loadPrompts(dir: string): readonly PromptFile[] {
  if (!isReadableDirectory(dir)) return Object.freeze([]);
  const files: PromptFile[] = [];
  for (const name of sortedDirectoryEntries(dir)) {
    const match = PROMPT_FILENAME_RE.exec(name);
    if (match === null) continue;
    const [, date, hh, mm] = match as unknown as [string, string, string, string];
    files.push({ relPath: `prompts/${name}`, date, time: `${hh}:${mm}`, text: readFileSync(join(dir, name), "utf8") });
  }
  return Object.freeze(files);
}

// ─── mint source: design-questions/*.rn rulings ───────────────────────────

export interface RulingEvent {
  readonly id: string;
  readonly relPath: string;
  readonly date: string;
  readonly dateSource: "answer" | "phase";
  readonly text: string;
}

const FIRST_DATED_PAREN_RE = /\(([^()]*\d{4}-\d{2}-\d{2}[^()]*)\)/;
const DATE_TOKEN_RE = /\d{4}-\d{2}-\d{2}/g;
const ANSWER_LINE_RE = /^answer:[ \t]*(.*)$/m;
const PHASE_LINE_RE = /^phase:[ \t]*(.*)$/m;

function latestDateIn(text: string): string | undefined {
  const dates = [...text.matchAll(DATE_TOKEN_RE)].map((m) => m[0]);
  return dates.length === 0 ? undefined : [...dates].sort().at(-1);
}

/**
 * Every `<dir>/*.rn` design-question record whose `answer:` line is
 * non-empty ("carries a ruling"). Records with a blank `answer:` (still
 * open) are not mints. Returns records sorted by (date, id) for determinism.
 */
export function loadRulings(dir: string): readonly RulingEvent[] {
  if (!isReadableDirectory(dir)) return Object.freeze([]);
  const rulings: RulingEvent[] = [];
  for (const name of sortedDirectoryEntries(dir)) {
    if (!name.endsWith(".rn")) continue;
    const text = readFileSync(join(dir, name), "utf8");
    const answerMatch = ANSWER_LINE_RE.exec(text);
    const answerText = (answerMatch?.[1] ?? "").trim();
    if (answerText.length === 0) continue;
    const id = name.slice(0, -".rn".length);
    let date: string | undefined;
    let dateSource: "answer" | "phase" = "answer";
    const parenMatch = FIRST_DATED_PAREN_RE.exec(answerText);
    if (parenMatch !== null) date = latestDateIn(parenMatch[1] as string);
    if (date === undefined) {
      const phaseMatch = PHASE_LINE_RE.exec(text);
      date = phaseMatch === null ? undefined : latestDateIn(phaseMatch[1] as string);
      dateSource = "phase";
    }
    if (date === undefined) continue; // no derivable date anywhere -- excluded, named in the closing note
    rulings.push({ id, relPath: `design-questions/${name}`, date, dateSource, text });
  }
  return Object.freeze([...rulings].sort((a, b) => (a.date === b.date ? a.id.localeCompare(b.id) : a.date.localeCompare(b.date))));
}

// ─── term matching (the analyst's one hand-tuned surface) ─────────────────

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** Whole-word, case-insensitive occurrence count of `term` in `text`. */
export function termHits(text: string, term: string): number {
  const pattern = new RegExp(`\\b${escapeRegExp(term)}\\b`, "gi");
  return [...text.matchAll(pattern)].length;
}

/** Total lexicon hits a text scores against one want (sum over its terms). */
export function wantTermHits(text: string, want: WantRecord): number {
  let total = 0;
  for (const term of want.lexicon) total += termHits(text, term);
  return total;
}

/** The want (if any) whose lexicon `text` matches most; ties go to the lower hand-rank. Null if it touches none. */
export function primaryWant(text: string, wants: readonly WantRecord[]): WantRecord | null {
  let best: WantRecord | null = null;
  let bestHits = 0;
  for (const want of wants) {
    const hits = wantTermHits(text, want);
    if (hits > 0 && (best === null || hits > bestHits || (hits === bestHits && want.handRank < best.handRank))) {
      best = want;
      bestHits = hits;
    }
  }
  return best;
}

// ─── the tide ──────────────────────────────────────────────────────────────

export interface WantTideRow {
  readonly want: WantRecord;
  readonly will: Rational;
  readonly lastMint: string | null;
  readonly lastAttention: string | null;
}

export interface TideComputation {
  readonly at: string;
  readonly rate: Rational;
  readonly firstDay: string | null;
  readonly rows: readonly WantTideRow[];
}

function isIsoDate(value: string): boolean {
  return /^\d{4}-\d{2}-\d{2}$/.test(value);
}

function nextDay(iso: string): string {
  const parts = iso.split("-").map(Number);
  const y = parts[0] as number, m = parts[1] as number, d = parts[2] as number;
  const date = new Date(Date.UTC(y, m - 1, d));
  date.setUTCDate(date.getUTCDate() + 1);
  return date.toISOString().slice(0, 10);
}

/**
 * Pure computation: given the wants registry, the attention source, the
 * mint source, a cutoff date and a decay rate, derive each want's will at
 * `at` by turning one tide per calendar day from the earliest dated event
 * through `at`. See the module header for the identity and its provenance.
 */
export function computeTide(input: {
  readonly wants: readonly WantRecord[];
  readonly prompts: readonly PromptFile[];
  readonly rulings: readonly RulingEvent[];
  readonly at: string;
  readonly rate: Rational;
}): TideComputation {
  const { wants, prompts, rulings, at, rate } = input;
  if (!isIsoDate(at)) throw new Error(`--at must be YYYY-MM-DD, got '${at}'`);
  if (compare(rate, ZERO) < 0 || compare(rate, rational(1)) > 0) throw new Error("--rate must be between 0 and 1");
  const weakest = weakestTouchWeight(rate);

  const eligiblePromptDates = prompts.map((p) => p.date).filter((date) => date <= at);
  const eligibleRulingDates = rulings.map((r) => r.date).filter((date) => date <= at);
  const allDates = [...eligiblePromptDates, ...eligibleRulingDates];
  if (allDates.length === 0) {
    return Object.freeze({
      at,
      rate,
      firstDay: null,
      rows: Object.freeze(wants.map((want) => ({ want, will: ZERO, lastMint: null, lastAttention: null }))),
    });
  }
  const firstDay = [...allDates].sort().at(0) as string;

  const promptsByDay = new Map<string, PromptFile[]>();
  for (const prompt of prompts) {
    if (prompt.date < firstDay || prompt.date > at) continue;
    const bucket = promptsByDay.get(prompt.date) ?? [];
    bucket.push(prompt);
    promptsByDay.set(prompt.date, bucket);
  }
  const rulingsByDay = new Map<string, RulingEvent[]>();
  for (const ruling of rulings) {
    if (ruling.date < firstDay || ruling.date > at) continue;
    const bucket = rulingsByDay.get(ruling.date) ?? [];
    bucket.push(ruling);
    rulingsByDay.set(ruling.date, bucket);
  }

  const rows: WantTideRow[] = [];
  for (const want of wants) {
    let will: Rational = ZERO;
    let lastMint: string | null = null;
    let lastAttention: string | null = null;
    let day = firstDay;
    for (;;) {
      const promptsToday = promptsByDay.get(day) ?? [];
      let attentionPool: Rational = ZERO;
      let anyAttention = false;
      for (const prompt of promptsToday) {
        const hits = wantTermHits(prompt.text, want);
        if (hits > 0) {
          attentionPool = add(attentionPool, multiply(rational(hits), weakest));
          anyAttention = true;
        }
      }
      if (anyAttention) lastAttention = day;

      const rulingsToday = (rulingsByDay.get(day) ?? []).filter((ruling) => wantTermHits(ruling.text, want) > 0);
      const mintThisTide = rulingsToday.length > 0 ? add(rational(rulingsToday.length), attentionPool) : ZERO;
      if (rulingsToday.length > 0) lastMint = day;

      will = maximum(ZERO, add(multiply(rate, will), mintThisTide));
      if (day === at) break;
      day = nextDay(day);
    }
    rows.push({ want, will, lastMint, lastAttention });
  }
  return Object.freeze({ at, rate, firstDay, rows: Object.freeze(rows) });
}

export interface RankedWantRow extends WantTideRow {
  readonly willRank: number;
}

/** Rank rows by will descending; ties go to the lower (better) hand-rank. */
export function rankByWill(rows: readonly WantTideRow[]): readonly RankedWantRow[] {
  const sorted = [...rows].sort((a, b) => {
    const byWill = compare(b.will, a.will);
    return byWill !== 0 ? byWill : a.want.handRank - b.want.handRank;
  });
  return Object.freeze(sorted.map((row, index) => ({ ...row, willRank: index + 1 })));
}

// ─── rendering ─────────────────────────────────────────────────────────────

export function formatRational(value: Rational): string {
  return `${value.numerator}/${value.denominator}`;
}

export function formatDecimal(value: Rational): string {
  const decimal = Number(value.numerator) / Number(value.denominator);
  return decimal.toFixed(6);
}

function renownEscape(value: string): string {
  return value.replace(/\|/g, "\\|");
}

function disagreementNarrative(ranked: readonly RankedWantRow[]): string {
  const moves = ranked
    .map((row) => ({ row, delta: row.want.handRank - row.willRank }))
    .filter((entry) => entry.delta !== 0)
    .sort((a, b) => Math.abs(b.delta) - Math.abs(a.delta) || a.row.want.handRank - b.row.want.handRank);
  if (moves.length === 0) return "The will-ranking and the portrait's §3 hand ranking agree exactly at this date.";
  const parts = moves.map(({ row, delta }) => {
    const verb = delta > 0 ? "rises" : "falls";
    return `${row.want.id} (hand rank ${row.want.handRank}) ${verb} to will rank ${row.willRank} (${delta > 0 ? "+" : ""}${delta})`;
  });
  return `The rankings disagree on ${moves.length} of ${ranked.length} wants: ${parts.join("; ")}.`;
}

export function renderWantsTideRn(input: { readonly computation: TideComputation; readonly wants: readonly WantRecord[]; readonly args: string }): string {
  const { computation, wants, args } = input;
  const ranked = rankByWill(computation.rows);
  const lines: string[] = [];
  lines.push("#!renown/1.1");
  lines.push(`# derived — wants ranked by will, at ${computation.at}`);
  lines.push("");
  lines.push("{<print: wants-tide-" + computation.at);
  lines.push("provenance: derived");
  lines.push("from: portraits/wants.rn, prompts/*.md, design-questions/*.rn");
  lines.push(`by: fleet portrait-tide ${args}`);
  lines.push("^print ^derived>}");
  lines.push("");
  lines.push(`## Ranked by will, at ${computation.at}`);
  lines.push("");
  lines.push("| will-rank | want | will (rational) | will (decimal) | last mint | last attention |");
  lines.push("|---|---|---|---|---|---|");
  for (const row of ranked) {
    lines.push(
      `| ${row.willRank} | ${renownEscape(row.want.want)} | ${formatRational(row.will)} | ${formatDecimal(row.will)} | ${row.lastMint ?? "none"} | ${row.lastAttention ?? "none"} |`,
    );
  }
  lines.push("");
  lines.push("## The portrait's hand ranking (§3), for comparison");
  lines.push("");
  lines.push("| hand-rank | want |");
  lines.push("|---|---|");
  for (const want of [...wants].sort((a, b) => a.handRank - b.handRank)) {
    lines.push(`| ${want.handRank} | ${renownEscape(want.want)} |`);
  }
  lines.push("");
  lines.push(
    `{<${disagreementNarrative(ranked)} This is a mechanical readout of exact-rational arithmetic over the events found; its only judgment call is the lexicon in portraits/wants.rn, stated there in the open. ^wants ^judgment ^confidence[0.6] ^tide-vs-hand>}`,
  );
  lines.push("");
  return lines.join("\n");
}

// ─── CLI ───────────────────────────────────────────────────────────────────

const USAGE = `usage: fleet portrait-tide --at <YYYY-MM-DD> [--rate <n>/<d>] [--out <path>] [--wants <path>] [--prompts <dir>] [--questions <dir>] [--json]`;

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
        at: { type: "string" },
        rate: { type: "string" },
        out: { type: "string" },
        wants: { type: "string" },
        prompts: { type: "string" },
        questions: { type: "string" },
        json: { type: "boolean", default: false },
        help: { type: "boolean", default: false },
      },
      allowPositionals: false,
    }));
  } catch (error) {
    process.stderr.write(`fleet portrait-tide: ${error instanceof Error ? error.message : String(error)}\n${USAGE}\n`);
    return 2;
  }
  if (values.help === true) {
    process.stdout.write(`${USAGE}\n`);
    return 0;
  }
  const at = values.at as string | undefined;
  if (at === undefined || !isIsoDate(at)) {
    process.stderr.write(`fleet portrait-tide: --at <YYYY-MM-DD> is required\n${USAGE}\n`);
    return 2;
  }
  let rate: Rational;
  try {
    rate = values.rate === undefined ? rational(1, 2) : parseRateArg(values.rate as string);
    if (compare(rate, ZERO) < 0 || compare(rate, rational(1)) > 0) throw new Error("--rate must be between 0 and 1");
  } catch (error) {
    process.stderr.write(`fleet portrait-tide: ${error instanceof Error ? error.message : String(error)}\n`);
    return 2;
  }

  const wantsPath = (values.wants as string | undefined) ?? join(REPO_ROOT, "portraits/wants.rn");
  const promptsDir = (values.prompts as string | undefined) ?? join(REPO_ROOT, "prompts");
  const questionsDir = (values.questions as string | undefined) ?? join(REPO_ROOT, "design-questions");
  const outPath = (values.out as string | undefined) ?? join(REPO_ROOT, "portraits/derived", `wants-tide-${at}.rn`);

  let wants: readonly WantRecord[];
  try {
    wants = loadWants(wantsPath);
  } catch (error) {
    process.stderr.write(`fleet portrait-tide: ${error instanceof Error ? error.message : String(error)}\n`);
    return 1;
  }
  const prompts = loadPrompts(promptsDir);
  const rulings = loadRulings(questionsDir);
  const computation = computeTide({ wants, prompts, rulings, at, rate });

  const argsForPrint = `--at ${at} --rate ${formatRational(rate)}`;
  const rendered = renderWantsTideRn({ computation, wants, args: argsForPrint });
  await Bun.write(outPath, rendered);

  if (values.json === true) {
    const ranked = rankByWill(computation.rows);
    process.stdout.write(
      stableJson({
        at: computation.at,
        rate: formatRational(rate),
        rows: ranked.map((row) => ({
          id: row.want.id,
          want: row.want.want,
          handRank: row.want.handRank,
          willRank: row.willRank,
          will: formatRational(row.will),
          willDecimal: formatDecimal(row.will),
          lastMint: row.lastMint,
          lastAttention: row.lastAttention,
        })),
      }),
    );
  } else {
    process.stdout.write(`fleet portrait-tide: wrote ${outPath}\n`);
  }
  return 0;
}
