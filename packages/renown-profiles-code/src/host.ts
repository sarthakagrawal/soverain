/**
 * `@soverain/renown-profiles-code` — the §3.0 wrapper engine.
 *
 * Contract: specs/contracts/r1-interfaces.md §3.0 (steps 2–5: content
 * assembly, one core parse, remap to host coordinates, host-shaped strip),
 * §3.3 (surface), §3.4.4 (the `hostParserFor` seam), §4.2 (RP001/RP002).
 * Normative: specs/normative/renown-spec-1.0.md §2.2 H1–H10, §7.1–§7.2,
 * §10.2 G10–G12.
 *
 * renown-core stays byte-frozen: it never learns about host decoration. This
 * module supplies the H1 content/render seam *around* it —
 *
 *   1. (§3.1/§3.2, in `ts-js.ts`/`python.ts`) partition the host file into
 *      prose/exempt/opaque regions with per-line decoration records.
 *   2. `contentStream`: assemble the decoration-stripped content stream (H3)
 *      — a block's lines join by `\n`, consecutive blocks join by one blank
 *      line (`\n\n`). Every join byte is synthetic (maps to no host byte);
 *      every other content byte maps to exactly one host byte.
 *   3. One unmodified core parse over the content stream with `textProfile`
 *      — H4 ("one core") holds, and the core's own divergence-line rule
 *      (blank line then indented content inside an open sequence ⇒ RN008)
 *      is inherited over the content stream for free.
 *   4. `remapGraph`: rebuild the graph in host coordinates — every span
 *      translated through the byte map, every id recomputed from its
 *      remapped span (ids are pure functions of spans), every
 *      parent/target/rag reference translated. `validateGraph` plus an
 *      id-collision check guard the rebuild; a violation is RP001 — an
 *      internal bug, never a user outcome.
 *   5. `stripHostDocument`: strip the content stream with the core,
 *      redistribute the stripped lines 1:1 back onto the recorded prose
 *      lines (dropping the synthetic inter-block blank), and re-render only
 *      the lines that changed. Unchanged lines and all exempt/opaque bytes
 *      are copied verbatim from the original source (G11).
 *
 * Pure module: no IO of any kind.
 */
import {
  parseDocument,
  stripDocument,
  textProfile,
  validateGraph,
  unsupportedRenownGrammarDiagnostic,
  eraseRenownGrammarDirective,
  inspectRenownGrammarVersion,
  type DocumentId,
  type ParseOutcome,
  type RagId,
  type RenownGraph,
  type Sequence,
  type SequenceId,
  type SequenceRecord,
  type SourceSpan,
  type StripOutcome,
} from "@soverain/renown-core";
import type { CodeProfile, ProseBlock, ProseLine } from "./ts-js.js";

// ─── RP-class errors (§4.2) — owned here; `resolve.ts` re-exports them ───────

export type RpCode = "RP001" | "RP002";

/** Internal invariant violations only (§4.2) — never thrown for hostile input. */
export class RenownProfilesError extends Error {
  readonly code: RpCode;

  constructor(code: RpCode, message: string) {
    super(message);
    this.name = "RenownProfilesError";
    this.code = code;
  }
}

// ─── UTF-8 byte offsets (mirrors renown-core's private mapper) ───────────────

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
    return high >= 0xd800 && high <= 0xdbff ? 2 : 3;
  }
  return 3;
}

function byteMapper(source: string): (index: number) => number {
  let ascii = true;
  for (let i = 0; i < source.length; i++) {
    if (source.charCodeAt(i) > 0x7f) {
      ascii = false;
      break;
    }
  }
  if (ascii) return (index) => index;

  const prefix: number[] = new Array<number>(source.length + 1);
  let bytes = 0;
  for (let i = 0; i < source.length; i++) {
    prefix[i] = bytes;
    bytes += unitWidth(source, i);
  }
  prefix[source.length] = bytes;

  return (index) => {
    const offset = prefix[index];
    return offset === undefined ? bytes : offset;
  };
}

/** Host-byte line lookup: 1-based, matching `SourceSpan.startLine`/`endLine`. */
function hostLineIndex(source: string): (byteOffset: number) => number {
  const toByte = byteMapper(source);
  const lineStartBytes: number[] = [0];
  for (let i = 0; i < source.length; i++) {
    if (source.charCodeAt(i) === 0x0a) lineStartBytes.push(toByte(i + 1));
  }
  return (byteOffset: number): number => {
    let low = 0;
    let high = lineStartBytes.length - 1;
    while (low < high) {
      const mid = (low + high + 1) >> 1;
      if ((lineStartBytes[mid] as number) <= byteOffset) low = mid;
      else high = mid - 1;
    }
    return low + 1;
  };
}

// ─── §3.0 step 2 — content assembly (H3) ─────────────────────────────────────

/**
 * One content-stream run of real bytes: `[contentStart, contentEnd)` in the
 * content stream's own byte space maps linearly onto `[hostStart, hostEnd)`
 * in the host source's byte space. The gaps between segments (single `\n`
 * within-block joins, `\n\n` between-block joins) are synthetic — they exist
 * in the content stream but claim no host bytes.
 */
export interface ByteSegment {
  readonly contentStart: number;
  readonly contentEnd: number;
  readonly hostStart: number;
  readonly hostEnd: number;
}

export interface ContentStream {
  readonly content: string;
  /** Ascending, non-overlapping, one per prose line (H3). */
  readonly segments: readonly ByteSegment[];
  /**
   * One entry per physical content-stream line, in order: the `ProseLine`
   * it came from, or `null` for a synthetic inter-block blank line.
   */
  readonly lineSlots: readonly (ProseLine | null)[];
}

/**
 * §3.0 step 2: decoration-stripped prose lines, a block's lines joined by
 * `\n`, consecutive blocks joined by one blank line (`\n\n`) — H3 exactly.
 */
export function contentStream(blocks: readonly ProseBlock[]): ContentStream {
  let content = "";
  let byteCursor = 0;
  const segments: ByteSegment[] = [];
  const lineSlots: (ProseLine | null)[] = [];

  blocks.forEach((block, blockIndex) => {
    if (blockIndex > 0) {
      content += "\n\n";
      byteCursor += 2;
      lineSlots.push(null);
    }
    block.lines.forEach((line, lineIndex) => {
      if (lineIndex > 0) {
        content += "\n";
        byteCursor += 1;
      }
      // The decoration markers this package emits are always plain ASCII, so
      // their char length is exactly their byte length — the content run's
      // own byte length is therefore just the enclosing line's host byte
      // span with the prefix/suffix byte counts removed.
      const hostContentStart = line.hostStartByte + line.prefixBytes.length;
      const hostContentEnd = line.hostEndByte - line.suffixBytes.length;
      const byteLength = hostContentEnd - hostContentStart;
      content += line.contentText;
      segments.push({
        contentStart: byteCursor,
        contentEnd: byteCursor + byteLength,
        hostStart: hostContentStart,
        hostEnd: hostContentEnd,
      });
      byteCursor += byteLength;
      lineSlots.push(line);
    });
  });

  return { content, segments, lineSlots };
}

// ─── §3.0 step 4 — the content ↔ host byte map ───────────────────────────────

/** The host byte of the first non-synthetic content byte at or after `offset`. */
function mapContentStart(segments: readonly ByteSegment[], offset: number): number {
  for (const seg of segments) {
    if (offset < seg.contentStart) return seg.hostStart;
    if (offset < seg.contentEnd) return seg.hostStart + (offset - seg.contentStart);
  }
  const last = segments[segments.length - 1];
  return last === undefined ? 0 : last.hostEnd;
}

/** The host byte just after the last non-synthetic content byte before `offset`. */
function mapContentEnd(segments: readonly ByteSegment[], offset: number): number {
  let result = segments.length > 0 ? (segments[0] as ByteSegment).hostStart : 0;
  for (const seg of segments) {
    if (seg.contentStart >= offset) break;
    const clippedEnd = Math.min(seg.contentEnd, offset);
    result = seg.hostStart + (clippedEnd - seg.contentStart);
  }
  return result;
}

function hostSpan(
  segments: readonly ByteSegment[],
  lineAt: (byteOffset: number) => number,
  documentId: DocumentId,
  span: SourceSpan,
): SourceSpan {
  const startByte = mapContentStart(segments, span.startByte);
  const endByte = Math.max(mapContentEnd(segments, span.endByte), startByte);
  return {
    documentId,
    startByte,
    endByte,
    startLine: lineAt(startByte),
    endLine: lineAt(endByte > startByte ? endByte - 1 : startByte),
  };
}

// ─── §3.0 step 4 — remap to host coordinates ─────────────────────────────────

/**
 * Rebuilds the graph with every span translated through `stream`'s byte map
 * and every id recomputed from its remapped span (ids are pure functions of
 * spans, m1 §1.9.2). `validateGraph` and an id-collision check guard the
 * rebuild — either failing is RP001, an internal bug never surfaced as a
 * user outcome.
 */
export function remapGraph(
  parsed: Extract<ParseOutcome, { readonly ok: true }>,
  stream: ContentStream,
  source: string,
  documentId: DocumentId,
): ParseOutcome {
  const lineAt = hostLineIndex(source);
  const toHostSpan = (span: SourceSpan): SourceSpan => hostSpan(stream.segments, lineAt, documentId, span);

  const newSpanById = new Map<SequenceId, SourceSpan>();
  const idFor = new Map<SequenceId, SequenceId>();
  const seenNewIds = new Set<SequenceId>();

  for (const [oldId, record] of parsed.graph.sequences) {
    if (record.virtualKind !== null || record.span === null) continue;
    const newSpan = toHostSpan(record.span);
    const newId = `${documentId}#b${newSpan.startByte}-${newSpan.endByte}` as SequenceId;
    if (seenNewIds.has(newId)) {
      throw new RenownProfilesError("RP001", `remapped id \`${newId}\` collides with another occurrence`);
    }
    seenNewIds.add(newId);
    newSpanById.set(oldId, newSpan);
    idFor.set(oldId, newId);
  }

  const remapId = (id: SequenceId): SequenceId => idFor.get(id) ?? id;

  const records = new Map<SequenceId, SequenceRecord>();
  for (const [oldId, record] of parsed.graph.sequences) {
    if (record.virtualKind !== null) {
      records.set(oldId, record);
      continue;
    }
    const newId = idFor.get(oldId) as SequenceId;
    const newSpan = newSpanById.get(oldId) as SourceSpan;
    const [parent, value, refs] = record.sequence;
    const newSequence = [
      parent === null ? null : remapId(parent),
      value,
      refs.map((ref) => remapId(ref) as RagId),
    ] as Sequence;
    records.set(newId, { id: newId, sequence: newSequence, span: newSpan, virtualKind: null });
  }

  const newRagIds = new Set<RagId>([...parsed.graph.ragIds].map((id) => remapId(id) as RagId));
  const newGraph: RenownGraph = {
    grammarVersion: parsed.grammarVersion,
    corpusRootId: parsed.graph.corpusRootId,
    sequences: records,
    ragIds: newRagIds,
  };

  if (validateGraph(newGraph).length > 0) {
    throw new RenownProfilesError("RP001", "the remapped graph fails validateGraph");
  }

  return {
    ok: true,
    graph: newGraph,
    grammarVersion: parsed.grammarVersion,
    documentRootId: remapId(parsed.documentRootId),
    lints: parsed.lints.map((lint) => ({
      ...lint,
      span: lint.span === null ? null : toHostSpan(lint.span),
    })),
  };
}

// ─── §3.0 steps 2–4 — parseHostDocument ──────────────────────────────────────

export function parseHostDocument(source: string, documentId: DocumentId, profile: CodeProfile): ParseOutcome {
  const unsupported = unsupportedRenownGrammarDiagnostic(source, documentId);
  if (unsupported !== null) return { ok: false, diagnostics: [unsupported] };
  const scan = profile.scan(source, documentId);
  if (!scan.ok) return { ok: false, diagnostics: scan.diagnostics };

  const stream = contentStream(scan.blocks);
  const grammarVersion = inspectRenownGrammarVersion(source).grammarVersion;
  const parsed = parseDocument(stream.content, { documentId, profile: textProfile, grammarVersion });
  if (!parsed.ok) {
    const lineAt = hostLineIndex(source);
    return {
      ok: false,
      diagnostics: parsed.diagnostics.map((diagnostic) => ({
        ...diagnostic,
        span: diagnostic.span === null ? null : hostSpan(stream.segments, lineAt, documentId, diagnostic.span),
      })),
    };
  }

  return remapGraph(parsed, stream, source, documentId);
}

// ─── §3.0 step 5 — host-shaped strip ─────────────────────────────────────────

export function stripHostDocument(source: string, documentId: DocumentId, profile: CodeProfile): StripOutcome {
  const unsupported = unsupportedRenownGrammarDiagnostic(source, documentId);
  if (unsupported !== null) return { ok: false, diagnostics: [unsupported] };
  const scan = profile.scan(source, documentId);
  if (!scan.ok) return { ok: false, diagnostics: scan.diagnostics };

  const stream = contentStream(scan.blocks);
  const grammarVersion = inspectRenownGrammarVersion(source).grammarVersion;
  const stripped = stripDocument(stream.content, { documentId, profile: textProfile, grammarVersion });
  if (!stripped.ok) {
    const lineAt = hostLineIndex(source);
    return {
      ok: false,
      diagnostics: stripped.diagnostics.map((diagnostic) => ({
        ...diagnostic,
        span: diagnostic.span === null ? null : hostSpan(stream.segments, lineAt, documentId, diagnostic.span),
      })),
    };
  }

  // A valid code document may contain no prose regions at all. There is then
  // nothing to redistribute; 1.1 still requires its directive characters to
  // be erased while every opaque program byte remains untouched.
  if (stream.lineSlots.length === 0) {
    return { ok: true, output: eraseRenownGrammarDirective(source), lints: [] };
  }

  const strippedLines = stripped.output.split("\n");
  if (strippedLines.length !== stream.lineSlots.length) {
    throw new RenownProfilesError("RP001", "content-stream line redistribution mismatch");
  }

  let out = "";
  let cursor = 0;
  for (let index = 0; index < strippedLines.length; index++) {
    const slot = stream.lineSlots[index] as ProseLine | null;
    // The synthetic inter-block blank line is dropped during redistribution
    // — it names no host prose line to render onto.
    if (slot === null) continue;
    const newContent = strippedLines[index] as string;
    out += source.slice(cursor, slot.hostStartByte);
    if (newContent === slot.contentText) {
      // Unchanged lines are copied from the original byte slice (G11).
      out += source.slice(slot.hostStartByte, slot.hostEndByte);
    } else if (newContent.length === 0) {
      // §7.2's `# {<…>}` → `#` rule.
      out += slot.prefixBytes.trimEnd() + slot.suffixBytes.trimStart();
    } else {
      out += slot.prefixBytes + newContent + slot.suffixBytes;
    }
    cursor = slot.hostEndByte;
  }
  out += source.slice(cursor);

  const lineAt = hostLineIndex(source);
  return {
    ok: true,
    output: eraseRenownGrammarDirective(out),
    lints: stripped.lints.map((lint) => ({
      ...lint,
      span: lint.span === null ? null : hostSpan(stream.segments, lineAt, documentId, lint.span),
    })),
  };
}
