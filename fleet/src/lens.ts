/**
 * `fleet lens` — a projection over a library, no lens privileged (ADR-0047
 * Track J).
 *
 * Contract: PLAN_portrait-one-shot_20260902.rn, Track J; `personas-as-
 * lenses.rn` is the design (sarthak.one plus persona sites as one library
 * seen through lenses) and `lenses/example.rn` is the worked example over
 * `fleet/fixtures/lens/`. `fleet lens --library <dir> --lenses <file> --out
 * <dir>` reads every `soverain/lens@1` record in `<file>`, and for every
 * `.rn` in `<library>` keeps the sequences whose own rags match a lens's
 * `include` (all, when empty) minus its `exclude`, dropping empty documents,
 * one output subdirectory per lens.
 *
 * {<Built on `parseDocument`/`writtenTags` alone (renown-core, one import
 * path), never `astDocument` (renown-index): a `DocumentParser` built from
 * the SRC-relative `parseDocument` and handed to `astDocument` fails to
 * typecheck here — the package's own `dist/` declarations and its `src/`
 * ones mint separate `unique symbol` brands for `SequenceId` et al, so a
 * `ParseOutcome` built from one is not assignable to a `DocumentParser`
 * whose interface (in `renown-index/src/indexer.ts`) references the other.
 * `cascade.ts` already established the renown-core-only path for exactly
 * this reason; this file follows it rather than fighting the brand
 * mismatch. ^decision ^why>}
 *
 * {<Candidate granularity is TOP-LEVEL sequences only — direct children of
 * the document root (`record.sequence[0] === documentRootId`, excluding
 * rags themselves via `graph.ragIds`). Headings, tables and any other bare
 * markdown outside a `{<...>}` block are never sequences at all (the parser
 * only accumulates text between `{<` and `>}` into a REAL sequence's value),
 * so they are never drop candidates; they survive in whatever slot they sit
 * in, verbatim. ^decision ^why>}
 *
 * {<`include:`/`exclude:` are read by LINE NUMBER, not byte offset: every
 * rag in the brief's own shape (`include: ^rag ^rag`) is a REAL rag on the
 * lens record's sequence — the parser has no idea "include:" is a label —
 * so `writtenTags` already returns them in document order and each one's
 * own span (looked up as a sequence in its own right, since every `RagId`
 * is also a `SequenceId`) is compared against the line the literal text
 * "exclude:" sits on within the record (or +Infinity when absent); the
 * comparison is `>=` because a lens's exclude rags typically share
 * exclude:'s own line (`exclude: ^a ^b`). The record's own type rag
 * (matching the word after `record:`, e.g. "lens") is dropped from
 * consideration by NAME before this split runs — the same convention every
 * other `record: X ... ^X` shape in this codebase already relies on.
 * ^decision ^why>}
 *
 * {<Byte-precise cutting (`buildByteOffsets`/`floorIndex`) mirrors
 * `registers.ts` — renown-core does not export them, and this corpus has
 * multi-byte characters (em dashes, curly quotes), so slicing by raw span
 * numbers would corrupt them. ^invariant ^hazard>}
 *
 * {<No model, no clock, no network: a projection is a pure function of the
 * library file's bytes and the lenses file's bytes, so it is byte-identical
 * on replay (the plan's provenance rule, §1) — the only two inputs that can
 * ever change the output are those two files' own content. ^contract
 * ^byte-identical>}
 *
 * {<`--library`/`--lenses`/`--out` are never resolved to an absolute form:
 * every print header's `from:` is exactly the string the caller passed, so
 * the same relative invocation reproduces the same header on any checkout,
 * not only the one it was first run on. ^invariant ^why>}
 */
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";
import { parseArgs } from "node:util";

import {
  markdownProfile,
  parseDocument,
  writtenTags,
  type DocumentId,
  type RagId,
  type RenownGraph,
  type SequenceId,
  type SourceSpan,
} from "../../packages/renown-core/src/index.ts";
import { stableJson } from "./util.ts";

const USAGE = `fleet lens --library <dir> --lenses <lenses.rn> --out <dir> [--json]

Projects a library of renown files through one or more soverain/lens@1
records — no lens privileged (READMEv2's own definition of Hue). One output
subdirectory per lens; a file with nothing left after the projection is
dropped rather than written empty.

  --library <dir>   directory of .rn files to project (top level, non-recursive)
  --lenses <file>   a file of soverain/lens@1 records
  --out <dir>       parent directory; one subdirectory per lens is created
  --json            machine-readable output
  --help            print this message
`;

// ─── byte <-> char (mirrors registers.ts; renown-core does not export these) ─

function unitWidth(source: string, index: number): number {
  const code = source.charCodeAt(index);
  if (code < 0x80) return 1;
  if (code < 0x800) return 2;
  if (code >= 0xd800 && code <= 0xdbff) {
    const low = source.charCodeAt(index + 1);
    return low >= 0xdc00 && low <= 0xdfff ? 2 : 3;
  }
  if (code >= 0xdc00 && code <= 0xdfff) {
    const high = source.charCodeAt(index - 1);
    return high >= 0xd800 && high <= 0xdfff ? 2 : 3;
  }
  return 3;
}

function buildByteOffsets(source: string): readonly number[] {
  const offsets: number[] = new Array<number>(source.length + 1);
  let bytes = 0;
  for (let i = 0; i < source.length; i++) {
    offsets[i] = bytes;
    bytes += unitWidth(source, i);
  }
  offsets[source.length] = bytes;
  return offsets;
}

function floorIndex(ascending: readonly number[], value: number): number {
  let low = 0;
  let high = ascending.length - 1;
  while (low < high) {
    const mid = (low + high + 1) >> 1;
    if ((ascending[mid] as number) <= value) low = mid;
    else high = mid - 1;
  }
  return low;
}

// ─── top-level content candidates (renown-core only; see header) ────────────

interface ContentRow {
  readonly span: SourceSpan;
  readonly names: readonly string[];
}

type ParseRnOutcome = { readonly ok: true; readonly graph: RenownGraph; readonly documentRootId: SequenceId } | { readonly ok: false; readonly errors: readonly string[] };

function parseRn(source: string, path: string): ParseRnOutcome {
  const outcome = parseDocument(source, { documentId: path as DocumentId, profile: markdownProfile });
  if (!outcome.ok) return { ok: false, errors: outcome.diagnostics.map((d) => `${path}: ${d.code} ${d.message}`) };
  return { ok: true, graph: outcome.graph, documentRootId: outcome.documentRootId };
}

/** Direct, non-rag children of the document root, in document order. */
function topLevelContent(graph: RenownGraph, documentRootId: SequenceId): readonly ContentRow[] {
  const rows: ContentRow[] = [];
  for (const [id, record] of graph.sequences) {
    if (record.virtualKind !== null) continue;
    if (graph.ragIds.has(id as RagId)) continue;
    if (record.sequence[0] !== documentRootId) continue;
    if (record.span === null) continue;
    const names = writtenTags(graph, id).map((pair) => pair.name as string);
    rows.push({ span: record.span, names });
  }
  rows.sort((a, b) => a.span.startByte - b.span.startByte);
  return rows;
}

// ─── lens records ──────────────────────────────────────────────────────────

export interface Lens {
  readonly id: string;
  readonly include: readonly string[];
  readonly exclude: readonly string[];
}

/** `key: value` lines inside a sequence's (already rag-stripped) prose value. */
function fieldsFromValue(value: string): ReadonlyMap<string, string> {
  const fields = new Map<string, string>();
  for (const rawLine of value.split("\n")) {
    const line = rawLine.trim();
    const colon = line.indexOf(":");
    if (colon <= 0) continue;
    const key = line.slice(0, colon).trim();
    if (key.length === 0 || !/^[a-z][a-z-]*$/.test(key)) continue;
    fields.set(key, line.slice(colon + 1).trim());
  }
  return fields;
}

type LensesOutcome = { readonly ok: true; readonly lenses: readonly Lens[] } | { readonly ok: false; readonly errors: readonly string[] };

export function parseLenses(source: string, path: string): LensesOutcome {
  const outcome = parseRn(source, path);
  if (!outcome.ok) return { ok: false, errors: outcome.errors };

  const { graph, documentRootId } = outcome;
  const lines = source.split("\n");
  const errors: string[] = [];
  const lenses: Lens[] = [];

  for (const [id, record] of graph.sequences) {
    if (record.virtualKind !== null) continue;
    if (graph.ragIds.has(id as RagId)) continue;
    if (record.sequence[0] !== documentRootId) continue;
    const span = record.span;
    if (span === null) continue;

    const tags = writtenTags(graph, id);
    if (!tags.some((t) => t.name === "lens")) continue;

    const fields = fieldsFromValue(record.sequence[1]);
    const lensId = fields.get("id");
    if (lensId === undefined || lensId.length === 0) {
      errors.push(`${path}:${String(span.startLine)}: lens record has no "id:" field`);
      continue;
    }

    // The literal text "exclude:" line, searched only within this record's own lines.
    let excludeLine = Number.POSITIVE_INFINITY;
    for (let n = span.startLine; n <= span.endLine; n++) {
      if ((lines[n - 1] ?? "").trim().startsWith("exclude:")) {
        excludeLine = n;
        break;
      }
    }

    const include: string[] = [];
    const exclude: string[] = [];
    for (const tag of tags) {
      if (tag.name === "lens") continue;
      const ragSpan = graph.sequences.get(tag.occurrence)?.span;
      const startLine = ragSpan?.startLine ?? span.startLine;
      if (startLine >= excludeLine) exclude.push(tag.name);
      else include.push(tag.name);
    }
    lenses.push({ id: lensId, include, exclude });
  }

  if (lenses.length === 0) errors.push(`${path}: no soverain/lens@1 records found`);
  return errors.length > 0 ? { ok: false, errors } : { ok: true, lenses };
}

function matches(names: readonly string[], lens: Lens): boolean {
  if (lens.exclude.some((name) => names.includes(name))) return false;
  if (lens.include.length === 0) return true;
  return lens.include.some((name) => names.includes(name));
}

// ─── the provenance print header (ADR-0047 §1; matches registers.ts) ────────

function printHeader(name: string, from: readonly string[], by: string): string {
  return [`{<print: ${name}`, `provenance: derived`, `from: ${from.join(", ")}`, `by: ${by}`, `^print ^derived>}`].join("\n");
}

// ─── projection ────────────────────────────────────────────────────────────

export type ProjectionOutcome =
  | { readonly ok: true; readonly kept: false }
  | { readonly ok: true; readonly kept: true; readonly text: string; readonly keptCount: number; readonly droppedCount: number }
  | { readonly ok: false; readonly errors: readonly string[] };

export function project(source: string, path: string, lens: Lens, libraryPath: string, lensesPath: string, by: string): ProjectionOutcome {
  const outcome = parseRn(source, path);
  if (!outcome.ok) return { ok: false, errors: outcome.errors };

  const topLevel = topLevelContent(outcome.graph, outcome.documentRootId);

  const dropSpans: { readonly startByte: number; readonly endByte: number }[] = [];
  let keptCount = 0;
  for (const row of topLevel) {
    if (matches(row.names, lens)) keptCount++;
    else dropSpans.push({ startByte: row.span.startByte, endByte: row.span.endByte });
  }

  if (keptCount === 0) return { ok: true, kept: false };

  const byteOffsets = buildByteOffsets(source);
  const slice = (a: number, b: number): string => source.slice(floorIndex(byteOffsets, a), floorIndex(byteOffsets, b));
  const totalBytes = Buffer.byteLength(source, "utf8");

  const parts: string[] = [];
  let cursor = 0;
  for (const drop of dropSpans) {
    if (drop.startByte > cursor) parts.push(slice(cursor, drop.startByte));
    cursor = Math.max(cursor, drop.endByte);
  }
  if (totalBytes > cursor) parts.push(slice(cursor, totalBytes));

  const cutBody = parts
    .join("")
    .replace(/^#!renown\/1\.1\r?\n/, "")
    .replace(/\n{3,}/g, "\n\n")
    .replace(/^\n+/, "");

  const name = `${basename(path).replace(/\.rn$/, "")}--${lens.id}`;
  const header = printHeader(name, [libraryPath, lensesPath], by);
  const text = ["#!renown/1.1", "", header, "", cutBody].join("\n");

  return { ok: true, kept: true, text, keptCount, droppedCount: dropSpans.length };
}

// ─── CLI ──────────────────────────────────────────────────────────────────────

export async function run(argv: readonly string[]): Promise<number> {
  let values: { library?: string; lenses?: string; out?: string; json?: boolean; help?: boolean };
  let positionals: string[];
  try {
    const parsed = parseArgs({
      args: argv as string[],
      options: {
        library: { type: "string" },
        lenses: { type: "string" },
        out: { type: "string" },
        json: { type: "boolean", default: false },
        help: { type: "boolean", default: false },
      },
      allowPositionals: true,
    });
    values = parsed.values;
    positionals = parsed.positionals;
  } catch (error) {
    process.stderr.write(`fleet lens: ${error instanceof Error ? error.message : "could not parse arguments"}\n`);
    return 2;
  }

  if (values.help === true) {
    process.stdout.write(USAGE);
    return 0;
  }
  if (positionals.length > 0) {
    process.stderr.write(`fleet lens: unexpected operand '${positionals[0]}'\n`);
    return 2;
  }
  if (values.library === undefined || values.lenses === undefined || values.out === undefined) {
    process.stderr.write(`fleet lens: --library, --lenses and --out are all required\n${USAGE}`);
    return 2;
  }

  const libraryDir = values.library;
  const outDir = values.out;

  let lensesSource: string;
  try {
    lensesSource = readFileSync(values.lenses, "utf8");
  } catch (error) {
    process.stderr.write(`fleet lens: cannot read ${values.lenses}: ${error instanceof Error ? error.message : String(error)}\n`);
    return 2;
  }
  const lensesOutcome = parseLenses(lensesSource, values.lenses);
  if (!lensesOutcome.ok) {
    process.stderr.write(`fleet lens: ${lensesOutcome.errors.join("\n")}\n`);
    return 2;
  }

  let libraryFiles: readonly string[];
  try {
    libraryFiles = readdirSync(libraryDir, { withFileTypes: true })
      .filter((entry) => entry.isFile() && entry.name.endsWith(".rn"))
      .map((entry) => entry.name)
      .sort();
  } catch (error) {
    process.stderr.write(`fleet lens: cannot read library ${values.library}: ${error instanceof Error ? error.message : String(error)}\n`);
    return 2;
  }

  const by = `fleet lens ${argv.join(" ")}`;
  const written: { readonly lens: string; readonly file: string; readonly path: string }[] = [];
  const skipped: { readonly lens: string; readonly file: string }[] = [];
  const errors: string[] = [];

  for (const lens of lensesOutcome.lenses) {
    const lensDir = join(outDir, lens.id);
    let dirMade = false;
    for (const fileName of libraryFiles) {
      const filePath = join(libraryDir, fileName);
      const source = readFileSync(filePath, "utf8");
      const outcome = project(source, filePath, lens, values.library, values.lenses, by);
      if (!outcome.ok) {
        errors.push(...outcome.errors);
        continue;
      }
      if (!outcome.kept) {
        skipped.push({ lens: lens.id, file: fileName });
        continue;
      }
      if (!dirMade) {
        mkdirSync(lensDir, { recursive: true });
        dirMade = true;
      }
      const outPath = join(lensDir, fileName);
      writeFileSync(outPath, outcome.text, "utf8");
      written.push({ lens: lens.id, file: fileName, path: outPath });
    }
  }

  const result = { ok: errors.length === 0, lenses: lensesOutcome.lenses.map((l) => l.id), written, skipped, errors };
  if (values.json === true) {
    process.stdout.write(stableJson(result));
  } else {
    process.stdout.write(`fleet lens: ${String(lensesOutcome.lenses.length)} lens(es), ${String(written.length)} file(s) written, ${String(skipped.length)} dropped as empty.\n`);
    for (const w of written) process.stdout.write(`  ${w.lens}/${w.file} <- ${w.path}\n`);
    for (const s of skipped) process.stdout.write(`  ${s.lens}/${s.file}: dropped (empty projection)\n`);
    for (const e of errors) process.stderr.write(`  ${e}\n`);
  }
  return errors.length > 0 ? 1 : 0;
}
