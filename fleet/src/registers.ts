/**
 * `fleet registers` — the compile-target version of `principles/b-and-w-thinking.rn`.
 *
 * Contract: PLAN_portrait-one-shot_20260902.rn, Track B. `fleet registers
 * <file.rn> --register literary|technical [--out <path>] [--json]` reads one
 * renown file and produces one of two prints from the SAME bytes: literary
 * (strays kept, rags hidden, blockquotes kept, prose unwrapped to one line
 * per paragraph) or technical (rags as trailing chips, facts before
 * confidence-sorted judgments within each heading, strays dimmed). Both
 * prints open with the `^print ^derived` provenance record (ADR-0047 §1) and
 * are byte-deterministic: no clock is read anywhere in this file.
 *
 * {<Literary needs no occurrence graph at all — `stripDocument` already does
 * exactly "rags hidden, everything else kept" (unlike
 * `scripts/rn-compile-excluding.py`, which additionally CUTS low-salience
 * spans; this verb never cuts, per the brief's "strays kept"). Only the
 * technical register needs `astDocument`'s sequence/occurrence graph, to
 * classify and reorder. ^decision ^why>}
 *
 * {<Registry environment: `EMPTY_ENVIRONMENT`, not `loadRegistryEnvironment`.
 * This verb reads `declarationsUsed` from nowhere — it only needs sequence
 * spans, parentage, and occurrence name/modifier, all of which `astDocument`
 * produces independent of any registry — so reaching into the filesystem for
 * a registry that this repository does not even have at its root (see
 * `fleet/src/will/influence-scan.ts`'s finding) would only add a failure mode
 * with no payoff. It also keeps every test hermetic with zero FS lookups
 * beyond the fixture itself. ^decision ^why>}
 *
 * {<Fact-or-judgment classification, once, here, reused by both registers'
 * ordering and by the "identical facts" invariant a caller can check: a
 * sequence is a FACT if it carries `^fact`, or carries `^verbatim`/`^recorded`
 * without `^judgment` (FORMAT.rn: "a quote... is a fact by construction");
 * JUDGMENT if it carries `^judgment`; STRAY if it carries `^stray`
 * (independent of, and dominant over, the fact/judgment split — a stray
 * judgment is still rendered as a stray); everything else (record headers,
 * a portrait's `^wants` preface, etc.) is STRUCTURAL and never reordered
 * relative to the fact/judgment groups it sits beside — it is emitted first.
 * ^decision ^why>}
 *
 * {<Technical reordering is SLOT-PRESERVING, not prose-moving: a heading
 * section is decomposed into an ordered list of segments (runs of plain prose
 * — headings, tables, blank lines — alternating with top-level sequence
 * spans); only the SEQUENCE segments are reclassified and resorted
 * (structural, then facts in original order, then judgments by confidence
 * descending, then strays), and the reordered content is written back into
 * the SAME slot positions the original sequences occupied. A table sitting
 * between two judgments therefore stays between whichever two sequences now
 * land in those two slots, rather than every table jumping to the top of the
 * section. This is the sub-L6 call the brief leaves to the implementer.
 * ^decision ^why>}
 *
 * {<A heading is any ATX line (`#` through `######`) at any nesting depth —
 * "within each heading" is read literally, so a `###` primitive subsection
 * (Renown, Typeset, Auteur, ...) reorders independently of its siblings under
 * the same `##`. ^decision ^why>}
 *
 * {<Chips render the CANONICALIZED name/modifier pair, not the raw lexeme
 * substring: `^confidence[0.85]` becomes the chip `^confidence 0.85` (space,
 * no brackets), matching the brief's own worked example
 * `[^judgment ^confidence 0.85]` — a raw-lexeme chip would have kept the
 * brackets and been wrong by that example. A meta-tree rag (`^quote(sarthak)`)
 * renders its children the same way, parenthesized. ^decision ^why>}
 *
 * {<Byte spans from `astDocument` are UTF-8 byte offsets; this source has
 * multi-byte characters (em dashes, curly quotes), so slicing the JS string by
 * raw span numbers would corrupt them. `buildByteOffsets`/`floorIndex` mirror
 * the identical, unexported helpers in `renown-core`'s own `parse.ts`/
 * `strip.ts` (there is no shared export of them to import). ^invariant
 * ^hazard>}
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { basename, dirname, resolve as resolvePath } from "node:path";
import { parseArgs } from "node:util";

import {
  compareDecimal,
  markdownProfile,
  parseDocument,
  stripDocument,
  type CanonicalDecimal,
  type DocumentId,
  type HostProfile,
  type ParseOutcome,
} from "../../packages/renown-core/src/index.ts";
import { astDocument, type AstEnvelope, type AstOccurrenceRow, type AstSequenceRow } from "../../packages/renown-index/src/ast.ts";
import type { DocumentParser } from "../../packages/renown-index/src/indexer.ts";
import { EMPTY_ENVIRONMENT } from "../../packages/renown-index/src/registry.ts";

export type RegisterKind = "literary" | "technical";

/**
 * {<A minimal STRUCTURAL diagnostic shape, deliberately not the imported
 * `RenownDiagnostic` type: this file's two diagnostic sources are
 * `stripDocument` (this file's own relative-import universe) and
 * `astDocument` (whose `AstOutcome` resolves `@soverain/renown-core` by bare
 * specifier internally, a nominally distinct universe — see `parseRn`'s
 * `nativeParser` comment). Both sources are structurally assignable to this
 * narrower shape without any cast, since neither branded field
 * (`DocumentId`-carrying `SourceSpan`) is read here — only `code`, `message`,
 * and `span.startLine`. ^decision ^why>}
 */
interface Diagnostic {
  readonly code: string;
  readonly message: string;
  readonly span: { readonly startLine: number } | null;
}

type RenderOutcome = { readonly ok: true; readonly text: string } | { readonly ok: false; readonly diagnostics: readonly Diagnostic[] };

/** The modifier shape as `astDocument` itself produces it (see `nativeParser`'s comment for why this is not the separately-imported `Modifier` type). */
type OccModifier = AstOccurrenceRow["modifier"];

const USAGE = `fleet registers <file.rn> --register literary|technical [--out <path>] [--json]

Compiles one renown file to a literary or technical print (ADR-0047 Track B).
  --register  literary | technical (required)
  --out       write the print here instead of stdout
  --json      emit {ok, register, file, output} instead of raw text
  --help      print this message
`;

// ─── shared: byte-offset <-> char-index (mirrors renown-core parse.ts/strip.ts) ─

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

// ─── shared: parsing ──────────────────────────────────────────────────────────

/**
 * {<`DocumentParser` (from `renown-index/src/indexer.ts`) types `parse`
 * against whatever `@soverain/renown-core` resolves to for THAT file —
 * which, because `ast.ts` imports the package by bare specifier, is a
 * different (structurally identical, nominally distinct) type instance than
 * this file's own relative import of the same source. Importing renown-core
 * by bare specifier here would "fix" the nominal mismatch but resolve, via
 * the shared/symlinked `node_modules`, to the MAIN checkout's copy of the
 * package rather than this worktree's own — exactly the cross-worktree
 * contamination the brief's isolation rule forbids. So: build `parse` fully
 * in this file's own (self-consistent) type universe, then cast the
 * finished object once at the boundary. The runtime shape is identical
 * either way; only the type-checker sees two universes. ^decision ^why>}
 */
function nativeParser(profile: HostProfile): DocumentParser {
  const parse = (source: string, documentId: DocumentId): ParseOutcome => parseDocument(source, { documentId, profile });
  return { profileName: profile.name, parse } as unknown as DocumentParser;
}

function parseRn(source: string, path: string) {
  const documentId = path as DocumentId;
  return astDocument(source, documentId, nativeParser(markdownProfile), EMPTY_ENVIRONMENT);
}

// ─── the provenance print header (ADR-0047 §1) ───────────────────────────────

function printHeader(name: string, from: readonly string[], by: string): string {
  return [`{<print: ${name}`, `provenance: derived`, `from: ${from.join(", ")}`, `by: ${by}`, `^print ^derived>}`].join("\n");
}

// ─── literary: strip + unwrap ────────────────────────────────────────────────

const HEADING_LINE = /^#{1,6}\s/;
const FENCE_LINE = /^ {0,3}(`{3,}|~{3,})/;

/** Joins each paragraph's wrapped lines into one, preserving headings, fences, and table rows verbatim. */
function unwrapProse(markdown: string): string {
  const lines = markdown.split("\n");
  const out: string[] = [];
  let inFence = false;
  let fenceMarker = "";
  let i = 0;
  while (i < lines.length) {
    const line = lines[i] as string;
    const fenceHit = FENCE_LINE.exec(line);
    if (inFence) {
      out.push(line);
      i++;
      if (line.trimStart().startsWith(fenceMarker)) inFence = false;
      continue;
    }
    if (fenceHit) {
      inFence = true;
      fenceMarker = (fenceHit[1] as string).slice(0, 1);
      out.push(line);
      i++;
      continue;
    }
    if (line.trim() === "" || HEADING_LINE.test(line) || line.includes("|")) {
      out.push(line);
      i++;
      continue;
    }
    const isQuote = line.startsWith(">");
    const buf: string[] = [];
    while (i < lines.length) {
      const cur = lines[i] as string;
      if (cur.trim() === "" || HEADING_LINE.test(cur) || FENCE_LINE.test(cur) || cur.includes("|")) break;
      if (cur.startsWith(">") !== isQuote) break;
      buf.push(isQuote ? cur.replace(/^>\s?/, "") : cur);
      i++;
    }
    const joined = buf
      .map((s) => s.trim())
      .filter((s) => s.length > 0)
      .join(" ");
    out.push(isQuote ? `> ${joined}` : joined);
  }
  return out.join("\n");
}

function renderLiterary(source: string, path: string): RenderOutcome {
  const stripped = stripDocument(source, { documentId: path as DocumentId, profile: markdownProfile });
  if (!stripped.ok) return { ok: false, diagnostics: stripped.diagnostics };
  return { ok: true, text: unwrapProse(stripped.output) };
}

// ─── technical: classify, reorder in place, chip ─────────────────────────────

interface Classified {
  readonly row: AstSequenceRow;
  readonly bucket: "structural" | "fact" | "judgment" | "stray";
  readonly confidence: string | null;
  readonly salience: string | null;
  readonly chips: string;
  readonly blockquoted: boolean;
}

/**
 * {<A `> ` blockquote marker is PROSE that precedes a sequence (`> {<...>}`),
 * not part of the sequence's own span — so slot-preserving reorder, which
 * only moves sequence content between fixed slots, would otherwise strand a
 * moved quote in a slot whose fixed prose has no `>`, silently unquoting it.
 * The fix: decide blockquote-ness once, per sequence, from its own line in
 * the source (independent of whatever slot it ends up in), fold that line's
 * `>` prefix into the sequence's OWN span (removing it from the prose
 * stream), and have `renderBlock` re-print `> ` wherever the sequence lands.
 * ^decision ^hazard ^why>}
 */
function blockquotePrefix(buf: Buffer, startByte: number): { readonly blockquoted: boolean; readonly effectiveStartByte: number } {
  let lineStart = startByte;
  while (lineStart > 0 && buf[lineStart - 1] !== 0x0a) lineStart--;
  const prefix = buf.subarray(lineStart, startByte).toString("utf8");
  if (/^[ \t]*>[ \t]?$/.test(prefix)) return { blockquoted: true, effectiveStartByte: lineStart };
  return { blockquoted: false, effectiveStartByte: startByte };
}

function formatNameModifier(name: string, modifier: OccModifier | null): string {
  if (modifier === null) return `^${name}`;
  if (modifier.kind === "scalar") return `^${name} ${modifier.value}`;
  if (modifier.kind === "interval") {
    const lo = modifier.lowerClosed ? "[" : "(";
    const hi = modifier.upperClosed ? "]" : ")";
    return `^${name} ${lo}${modifier.lower},${modifier.upper}${hi}`;
  }
  return `^${name} {${modifier.values.join(",")}}`;
}

function formatOccurrence(occurrence: AstOccurrenceRow, occById: ReadonlyMap<string, AstOccurrenceRow>): string {
  const base = formatNameModifier(occurrence.name, occurrence.modifier);
  if (occurrence.metaRags.length === 0) return base;
  const children = occurrence.metaRags
    .map((id) => occById.get(id))
    .filter((child): child is AstOccurrenceRow => child !== undefined)
    .map((child) => formatNameModifier(child.name, child.modifier).replace(/^\^/, ""));
  return `${base}(${children.join(",")})`;
}

function classify(row: AstSequenceRow, occById: ReadonlyMap<string, AstOccurrenceRow>, blockquoted: boolean): Classified {
  const ownRags = row.rags.map((id) => occById.get(id)).filter((o): o is AstOccurrenceRow => o !== undefined);
  const names = new Set(ownRags.map((o) => o.name));
  const confidenceOcc = ownRags.find((o) => o.name === "confidence" && o.modifier?.kind === "scalar");
  const salienceOcc = ownRags.find((o) => o.name === "salience" && o.modifier?.kind === "scalar");
  const isStray = names.has("stray");
  const isJudgment = names.has("judgment");
  const isFact = !isJudgment && (names.has("fact") || names.has("verbatim") || names.has("recorded"));
  const bucket: Classified["bucket"] = isStray ? "stray" : isJudgment ? "judgment" : isFact ? "fact" : "structural";
  const chips = `[${ownRags.map((o) => formatOccurrence(o, occById)).join(" ")}]`;
  return {
    row,
    bucket,
    confidence: confidenceOcc?.modifier?.kind === "scalar" ? confidenceOcc.modifier.value : null,
    salience: salienceOcc?.modifier?.kind === "scalar" ? salienceOcc.modifier.value : null,
    chips,
    blockquoted,
  };
}

function renderBlock(c: Classified): string {
  const line = `${c.blockquoted ? "> " : ""}${c.row.value.trim()} ${c.chips}`;
  if (c.bucket !== "stray") return line;
  return `<details><summary>stray · salience ${c.salience ?? "n/a"}</summary>\n\n${line}\n\n</details>`;
}

interface Segment {
  readonly kind: "prose" | "sequence";
  readonly startByte: number;
  readonly endByte: number;
  readonly seq?: AstSequenceRow;
  readonly blockquoted?: boolean;
}

function headingBoundaries(source: string): readonly number[] {
  const bounds: number[] = [];
  let cursor = 0;
  for (const line of source.split("\n")) {
    if (HEADING_LINE.test(line)) bounds.push(cursor);
    cursor += Buffer.byteLength(line, "utf8") + 1;
  }
  return bounds;
}

function sectionIndexFor(bounds: readonly number[], startByte: number): number {
  let count = 0;
  for (const bound of bounds) {
    if (bound <= startByte) count++;
    else break;
  }
  return count;
}

function buildSegments(source: string, topLevel: readonly AstSequenceRow[]): Segment[] {
  const buf = Buffer.from(source, "utf8");
  const segments: Segment[] = [];
  let cursor = 0;
  for (const seq of topLevel) {
    const span = seq.span as NonNullable<AstSequenceRow["span"]>;
    const { blockquoted, effectiveStartByte } = blockquotePrefix(buf, span.startByte);
    if (effectiveStartByte > cursor) segments.push({ kind: "prose", startByte: cursor, endByte: effectiveStartByte });
    segments.push({ kind: "sequence", startByte: effectiveStartByte, endByte: span.endByte, seq, blockquoted });
    cursor = span.endByte;
  }
  const totalBytes = Buffer.byteLength(source, "utf8");
  if (totalBytes > cursor) segments.push({ kind: "prose", startByte: cursor, endByte: totalBytes });
  return segments;
}

/** Every prose segment is cut at each heading boundary it straddles, so every segment ends up inside exactly one section. */
function splitAtBoundaries(segments: readonly Segment[], bounds: readonly number[]): Segment[] {
  const out: Segment[] = [];
  for (const seg of segments) {
    if (seg.kind !== "prose") {
      out.push(seg);
      continue;
    }
    const cuts = bounds.filter((b) => b > seg.startByte && b < seg.endByte).sort((a, b) => a - b);
    let start = seg.startByte;
    for (const cut of cuts) {
      out.push({ kind: "prose", startByte: start, endByte: cut });
      start = cut;
    }
    out.push({ kind: "prose", startByte: start, endByte: seg.endByte });
  }
  return out;
}

function renderSection(run: readonly Segment[], slice: (a: number, b: number) => string, occById: ReadonlyMap<string, AstOccurrenceRow>): string {
  const slots: number[] = [];
  const classified: Classified[] = [];
  run.forEach((seg, index) => {
    if (seg.kind === "sequence") {
      slots.push(index);
      classified.push(classify(seg.seq as AstSequenceRow, occById, seg.blockquoted ?? false));
    }
  });

  const structural = classified.filter((c) => c.bucket === "structural");
  const facts = classified.filter((c) => c.bucket === "fact");
  const judgments = classified
    .map((c, idx) => ({ c, idx }))
    .filter(({ c }) => c.bucket === "judgment")
    .sort((a, b) => {
      if (a.c.confidence === null && b.c.confidence === null) return a.idx - b.idx;
      if (a.c.confidence === null) return 1;
      if (b.c.confidence === null) return -1;
      // `confidence` is stored as plain `string` (widened on the way in from
      // astDocument's own CanonicalDecimal, which is a fine direction — a
      // branded string is always a valid plain string); `compareDecimal`
      // needs the brand back, and since the value was validated as canonical
      // when the parser accepted `^confidence[x]` in the first place, this
      // cast merely restores a fact the type system briefly forgot.
      const cmp = compareDecimal(b.c.confidence as CanonicalDecimal, a.c.confidence as CanonicalDecimal);
      return cmp !== 0 ? cmp : a.idx - b.idx;
    })
    .map(({ c }) => c);
  const strays = classified.filter((c) => c.bucket === "stray");
  const ordered = [...structural, ...facts, ...judgments, ...strays];

  const rendered = run.map((seg) => (seg.kind === "prose" ? slice(seg.startByte, seg.endByte) : ""));
  slots.forEach((slot, position) => {
    rendered[slot] = renderBlock(ordered[position] as Classified);
  });
  return rendered.join("");
}

function renderTechnicalBody(source: string, envelope: AstEnvelope): string {
  const rootRow = envelope.sequences.find((s) => s.virtualKind === "document");
  const rootId = rootRow ? rootRow.id : null;
  const occById = new Map(envelope.occurrences.map((o) => [o.id, o] as const));
  const topLevel = envelope.sequences.filter((s) => s.virtualKind === null && s.parentId === rootId);

  const byteOffsets = buildByteOffsets(source);
  const slice = (a: number, b: number): string => source.slice(floorIndex(byteOffsets, a), floorIndex(byteOffsets, b));

  const bounds = headingBoundaries(source);
  const segments = splitAtBoundaries(buildSegments(source, topLevel), bounds);

  const sectionOf = segments.map((s) => sectionIndexFor(bounds, s.startByte));
  const parts: string[] = [];
  let i = 0;
  while (i < segments.length) {
    const section = sectionOf[i];
    let j = i;
    while (j < segments.length && sectionOf[j] === section) j++;
    parts.push(renderSection(segments.slice(i, j), slice, occById));
    i = j;
  }
  // The grammar-version shebang, if present, is tooling metadata, not content
  // (`stripDocument` erases it for the literary register automatically).
  return parts.join("").replace(/^#!renown\/1\.1\r?\n/, "");
}

function renderTechnical(source: string, path: string): RenderOutcome {
  const outcome = parseRn(source, path);
  if (!outcome.ok) return { ok: false, diagnostics: outcome.diagnostics };
  return { ok: true, text: renderTechnicalBody(source, outcome.envelope) };
}

// ─── CLI ──────────────────────────────────────────────────────────────────────

export async function run(argv: readonly string[]): Promise<number> {
  let values: { register?: string; out?: string; json?: boolean; help?: boolean };
  let positionals: string[];
  try {
    const parsed = parseArgs({
      args: argv as string[],
      options: {
        register: { type: "string" },
        out: { type: "string" },
        json: { type: "boolean", default: false },
        help: { type: "boolean", default: false },
      },
      allowPositionals: true,
    });
    values = parsed.values;
    positionals = parsed.positionals;
  } catch (error) {
    process.stderr.write(`fleet registers: ${error instanceof Error ? error.message : "could not parse arguments"}\n`);
    return 2;
  }

  if (values.help) {
    process.stdout.write(USAGE);
    return 0;
  }

  const [file, ...extra] = positionals;
  if (file === undefined) {
    process.stderr.write("fleet registers: needs a <file.rn> operand\n");
    return 2;
  }
  if (extra.length > 0) {
    process.stderr.write(`fleet registers: unexpected operand '${extra[0]}'\n`);
    return 2;
  }
  if (values.register !== "literary" && values.register !== "technical") {
    process.stderr.write("fleet registers: --register must be 'literary' or 'technical'\n");
    return 2;
  }

  let source: string;
  try {
    source = readFileSync(file, "utf8");
  } catch (error) {
    process.stderr.write(`fleet registers: ${error instanceof Error ? error.message : `cannot read '${file}'`}\n`);
    return 2;
  }

  const outcome = values.register === "literary" ? renderLiterary(source, file) : renderTechnical(source, file);
  if (!outcome.ok) {
    for (const d of outcome.diagnostics) process.stderr.write(`${d.code} ${d.message}${d.span ? ` @${String(d.span.startLine)}` : ""}\n`);
    return 1;
  }

  const name = `${basename(file).replace(/\.rn$/, "")}-${values.register}`;
  const header = printHeader(name, [file], `fleet registers ${argv.join(" ")}`);
  const finalText = `${header}\n\n<!-- register: ${values.register} -->\n\n${outcome.text}`;

  if (values.json) {
    process.stdout.write(`${JSON.stringify({ ok: true, register: values.register, file, output: finalText })}\n`);
    return 0;
  }
  if (values.out) {
    mkdirSync(dirname(resolvePath(values.out)), { recursive: true });
    writeFileSync(values.out, finalText, "utf8");
    process.stdout.write(`wrote ${values.out}\n`);
    return 0;
  }
  process.stdout.write(finalText);
  return 0;
}
