import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { isAbsolute, join } from "node:path";

import { runSpine, type SpineArgs, type SpineReport } from "../harness/evidence.ts";

/**
 * decisions-ledger — the spine for his third example. The 2026-09-08 census read
 * DECISIONS.rn at 336,638 bytes and 161 entries, grown from 156 KB on 2026-08-20, with
 * 104 reversal clauses (twenty of them `none`) that nothing re-reads once written. His
 * 13:45 prompt of the same day asks for the file to be far more nested, decisions
 * concise, detail under rags. This spine gives the proposal answering that ask a before
 * number: bytes, entries, how big an entry runs, how much of the ledger is already
 * `{<...>}` structure, how deep that structure nests today, and how the reversal
 * clauses break down — run again after the restructuring, it is the after number too.
 *
 * {<An entry starts at a line matching `^- \*\*20\d\d-\d\d-\d\d` or `^## 20\d\d-\d\d-\d\d`
 * and runs to the next such line or the end of the file — the same rule a reader uses
 * scanning the file top to bottom. Bytes are counted on the UTF-8 buffer, never the JS
 * string, so a multibyte character (the file's own em dashes and arrows) is never split
 * across an entry boundary and never counted as more than its true byte length. ^contract ^entry-boundary>}
 *
 * {<Nesting depth and the sequence count ignore fenced code blocks (the text between a
 * pair of lines starting with three backticks) AND single-backtick inline code spans:
 * a `{<` shown as a documentation example is not a decision-log sequence, and counting
 * it would let one quoted example desync the running depth for every sequence after it
 * in the file. This is not a hypothetical: DECISIONS.rn itself carries an entry
 * discussing a deliberately-broken renown test fixture, quoting "an unclosed `{<` open
 * digraph" inline — one un-fenced, single-backtick mention that, uncorrected, pushed
 * `finalDepth` to 2 for the rest of the file and inflated nested-share to 1.0 across
 * every real sequence after it. Masking inline code as well as fenced blocks restores
 * balance exactly (237 opens, 237 closes, `finalDepth` 0) and reads the file as it
 * actually is today: flat, `max-nesting-depth` 1, `nested-share` 0 — the number his
 * nesting ask will move. ^contract ^fenced-guard ^inline-code-guard ^found-on-first-run>}
 *
 * {<A ledger with zero dated entries throws rather than reporting `bytes-per-entry: 0`
 * or `n/a`: an empty or unreadable ledger is not a healthy reading of an empty ledger,
 * it is this spine failing to find the file it was pointed at, and the gate should see
 * a failed spine rather than a quiet, misleadingly clean zero. ^contract ^throw-on-empty>}
 */

const ENTRY_START = /^(?:- \*\*|## )(20\d\d-\d\d-\d\d)/gm;
const FENCE_LINE = /^```/;
const INLINE_CODE = /`[^`\n]*`/g;
const LONG_ENTRY_BYTES = 2000;
const DAY_MS = 86400000;

export interface LedgerEntry {
  /** The entry's own date, exactly as it appears (YYYY-MM-DD). */
  date: string;
  /** Exact UTF-8 byte length of the entry, from its start line to the next entry's start line or EOF. */
  bytes: number;
}

/** Every dated entry, in file order, with its exact byte span. Pure: takes the decoded text, not a path. */
export function splitEntries(text: string): LedgerEntry[] {
  const starts: Array<{ index: number; date: string }> = [];
  for (const m of text.matchAll(ENTRY_START)) starts.push({ index: m.index!, date: m[1]! });
  const entries: LedgerEntry[] = [];
  for (let i = 0; i < starts.length; i++) {
    const begin = starts[i]!.index;
    const end = i + 1 < starts.length ? starts[i + 1]!.index : text.length;
    entries.push({ date: starts[i]!.date, bytes: Buffer.byteLength(text.slice(begin, end), "utf8") });
  }
  return entries;
}

/** Replaces `{<` and `>}` inside fenced code blocks with blanks, so they cannot be mistaken for real sequences. */
export function maskFencedCode(text: string): string {
  const lines = text.split("\n");
  const token = /\{<|>}/g;
  let inFence = false;
  const out: string[] = [];
  for (const line of lines) {
    if (FENCE_LINE.test(line)) {
      inFence = !inFence;
      out.push(line);
      continue;
    }
    out.push(inFence ? line.replace(token, "  ") : line);
  }
  return out.join("\n");
}

/** Replaces `{<` and `>}` inside single-backtick inline code spans (same line only) with blanks, so a prose mention like "an unclosed `{<` open digraph" is not read as an opened sequence. */
export function maskInlineCode(text: string): string {
  return text.replace(INLINE_CODE, (span) => span.replace(/\{<|>}/g, "  "));
}

export interface SequenceScan {
  /** The nesting depth each `{<` opens at, in document order (fenced and inline-code ones excluded). */
  opens: number[];
  /** The deepest depth reached; 0 when the file has no sequences at all. */
  maxDepth: number;
}

/** Depth-tracks `{<` / `>}` over the file, fenced code blocks and inline code spans masked out first. A stray `>}` clamps at 0 rather than going negative. */
export function scanSequences(text: string): SequenceScan {
  const masked = maskInlineCode(maskFencedCode(text));
  const token = /\{<|>}/g;
  const opens: number[] = [];
  let depth = 0;
  let maxDepth = 0;
  let m: RegExpExecArray | null;
  while ((m = token.exec(masked)) !== null) {
    if (m[0] === "{<") {
      depth += 1;
      opens.push(depth);
      if (depth > maxDepth) maxDepth = depth;
    } else {
      depth = depth > 0 ? depth - 1 : 0;
    }
  }
  return { opens, maxDepth };
}

export interface ReversalCounts {
  /** Every `Reversal:` occurrence, case-insensitive. */
  clauses: number;
  /** The subset whose condition is exactly `none` (word-boundary matched, so "nonetheless" is not a hit). */
  none: number;
}

export function countReversals(text: string): ReversalCounts {
  const clauses = text.match(/Reversal:/gi)?.length ?? 0;
  const none = text.match(/Reversal:\s*none\b/gi)?.length ?? 0;
  return { clauses, none };
}

function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0 ? (sorted[mid - 1]! + sorted[mid]!) / 2 : sorted[mid]!;
}

function roundTo(x: number, decimals: number): number {
  const f = 10 ** decimals;
  return Math.round(x * f) / f;
}

/**
 * Pure report builder: exact numbers into `fields` (the ledger record), the same
 * numbers rounded per field into `summary` (the canonical, run-stable stdout the judge
 * keys on) — `bytes-kb`, `bytes-per-entry` and `median-entry-bytes` to a whole byte,
 * `long-entries-share` and `nested-share` to two decimals. `precision: 3` (the spine's
 * global stdout precision) then formats those already-rounded numbers: a whole number
 * prints with no decimals, a two-decimal fraction prints padded to three (e.g. `0.670`
 * for a value rounded to `0.67`) — the padding is display only, the value itself is
 * rounded to two places before it ever reaches `fmt`.
 */
export function report(buf: Buffer, text: string, entries: LedgerEntry[], nowMs: number): SpineReport {
  const bytes = buf.length;
  const entryBytes = entries.map((e) => e.bytes);
  const bytesPerEntry = bytes / entries.length;
  const med = median(entryBytes);
  const longCount = entryBytes.filter((b) => b >= LONG_ENTRY_BYTES).length;
  const longShare = longCount / entries.length;
  const { clauses, none } = countReversals(text);
  const { opens, maxDepth } = scanSequences(text);
  const nestedCount = opens.filter((d) => d >= 2).length;
  const nestedShare = opens.length > 0 ? nestedCount / opens.length : 0;
  const distinctDates = [...new Set(entries.map((e) => e.date))].sort();

  const inWindow = (days: number): number =>
    entries.filter((e) => {
      const age = nowMs - Date.parse(`${e.date}T00:00:00Z`);
      return age >= 0 && age < days * DAY_MS;
    }).length;
  const last7 = inWindow(7);
  const last30 = inWindow(30);

  const evidence = ["measured"];
  if (longShare > 0.5) evidence.push("long-entries-majority");
  if (maxDepth <= 1) evidence.push("nesting-flat");
  if (none > 0) evidence.push("reversal-none-present");

  const fields: Record<string, string | number> = {
    bytes,
    entries: entries.length,
    "bytes-per-entry": bytesPerEntry,
    "median-entry-bytes": med,
    "long-entries-share": longShare,
    "entries-last-7-days": last7,
    "entries-last-30-days": last30,
    "reversal-clauses": clauses,
    "reversal-none": none,
    sequences: opens.length,
    "max-nesting-depth": maxDepth,
    "nested-share": nestedShare,
    "dated-days": distinctDates.length,
    "first-date": distinctDates[0] ?? "n/a",
    "last-date": distinctDates[distinctDates.length - 1] ?? "n/a",
  };

  const summary: Record<string, string | number> = {
    entries: entries.length,
    "bytes-kb": Math.round(bytes / 1024),
    "bytes-per-entry": Math.round(bytesPerEntry),
    "median-entry-bytes": Math.round(med),
    "long-entries-share": roundTo(longShare, 2),
    "max-nesting-depth": maxDepth,
    "nested-share": roundTo(nestedShare, 2),
    "reversal-clauses": clauses,
    "reversal-none": none,
    "entries-last-30-days": last30,
  };

  return {
    sprint: "decisions-ledger",
    metric: "bytes-per-entry",
    value: bytesPerEntry,
    unit: "bytes",
    direction: "lower",
    fields,
    summary,
    evidence,
    // sha256 over the raw file bytes directly (createHash on the buffer itself), not the
    // bucketed [length, head] form the SDK also allows — the whole file is small enough
    // (hundreds of KB) that hashing all of it costs nothing and distinguishes any edit
    // anywhere in the ledger, not just one in its first 4 KB.
    inputsDigest: createHash("sha256").update(buf).digest("hex"),
    precision: 3,
  };
}

/** The spine's file default is `<root>/DECISIONS.rn`; `--file <name>` points it at another file (relative to root, or absolute) so a test can supply a fixture without touching the real ledger. */
export function measure(args: SpineArgs): SpineReport {
  const fileArg = args.rest["file"] ?? "DECISIONS.rn";
  const filePath = isAbsolute(fileArg) ? fileArg : join(args.root, fileArg);
  if (!existsSync(filePath)) throw new Error(`ledger file ${filePath} does not exist`);
  const buf = readFileSync(filePath);
  const text = buf.toString("utf8");
  const entries = splitEntries(text);
  if (entries.length === 0) {
    throw new Error(`${filePath} has no dated entries (a line starting "- **20YY-MM-DD" or "## 20YY-MM-DD") — a ledger with no entries is a spine failure, not a zero reading`);
  }
  return report(buf, text, entries, Date.parse(args.now));
}

if (import.meta.main) {
  process.exit(await runSpine(process.argv.slice(2), "research/stack-sprints/readings/decisions-ledger.rn", measure));
}
