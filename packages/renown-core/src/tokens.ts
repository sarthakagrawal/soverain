/**
 * `@soverain/renown-core` — host profiles and the total source partition.
 *
 * Contract: specs/contracts/m1-interfaces.rn §1.2 (signatures, dispatch) and
 * §1.9.7 (the published divergence set is NOT exempt). Normative:
 * specs/normative/renown-spec-1.0.md §2 (H1–H11) and §2.3 (markdown + text
 * profiles); CONFLICTS.md #4 (lexical fence detection retained, divergence
 * published rather than silently fixed).
 *
 * Pure module: no IO of any kind.
 */
import type { DocumentId, RegionKind, RenownDiagnostic } from "./types.js";

// ─── Profile surface (m1-interfaces §1.2) ────────────────────────────────────

/** Extended by later ADRs under the H11 conformance gate. */
export type HostProfileName = "markdown" | "text";

export interface HostRegion {
  readonly kind: RegionKind;
  /** UTF-8 byte offsets, `[startByte, endByte)`. */
  readonly startByte: number;
  readonly endByte: number;
}

export type PartitionOutcome =
  /** Ordered, exhaustive, non-overlapping over `[0, byteLength)` (H1). */
  | { readonly ok: true; readonly regions: readonly HostRegion[] }
  | { readonly ok: false; readonly diagnostics: readonly RenownDiagnostic[] };

export interface HostProfile {
  readonly name: HostProfileName;
  partition(source: string, documentId: DocumentId): PartitionOutcome;
}

// ─── UTF-8 byte offsets ──────────────────────────────────────────────────────

/**
 * Bytes contributed by one UTF-16 code unit under UTF-8. A surrogate pair
 * spends four bytes across its two units; a lone surrogate becomes the
 * three-byte replacement character, matching `Buffer.byteLength`.
 */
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

/**
 * Maps UTF-16 code-unit indices to UTF-8 byte offsets. The scan is done over
 * code units, so the identity mapping serves the common all-ASCII document.
 */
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

// ─── Lines ───────────────────────────────────────────────────────────────────

interface Line {
  /** Code-unit index of the first character of the line. */
  readonly start: number;
  /** Code-unit index just past the line terminator (or end of source). */
  readonly end: number;
  /** The line without its terminator. */
  readonly text: string;
}

function splitLines(source: string): readonly Line[] {
  const lines: Line[] = [];
  let cursor = 0;
  while (cursor < source.length) {
    const newline = source.indexOf("\n", cursor);
    const end = newline === -1 ? source.length : newline + 1;
    let contentEnd = newline === -1 ? source.length : newline;
    if (contentEnd > cursor && source.charCodeAt(contentEnd - 1) === 0x0d) contentEnd--;
    lines.push({ start: cursor, end, text: source.slice(cursor, contentEnd) });
    cursor = end;
  }
  return lines;
}

// ─── Line classification (H5 scan and its published divergence, §1.9.7) ──────

/** An indented code line: four spaces or a tab of leading indentation. */
const INDENTED_CODE = /^(?: {4}|\t)/;

/**
 * The container-prefixed fence line of §1.9.7(b), verbatim. Such a line is
 * *not* a fence opener here: its bytes stay prose and the parser handles them
 * lexically (D2 / RN008).
 */
const CONTAINER_PREFIXED_FENCE =
  /^ {0,3}(?:(?:>|[-*+]|\d{1,9}[.)]) +)+ *(?:```|~~~)/;

/** A backtick fence opener; its info string may not itself contain a backtick. */
const BACKTICK_FENCE_OPEN = /^ {0,3}(`{3,})[^`]*$/;

/** A tilde fence opener; its info string is unrestricted. */
const TILDE_FENCE_OPEN = /^ {0,3}(~{3,})/;

/** A closing fence line: delimiter run alone, up to three spaces of indent. */
const FENCE_CLOSE = /^ {0,3}(`+|~+)[ \t]*$/;

interface OpenFence {
  readonly marker: "`" | "~";
  readonly length: number;
}

function fenceOpener(text: string): OpenFence | null {
  const backticks = BACKTICK_FENCE_OPEN.exec(text);
  if (backticks !== null && backticks[1] !== undefined) {
    return { marker: "`", length: backticks[1].length };
  }
  const tildes = TILDE_FENCE_OPEN.exec(text);
  if (tildes !== null && tildes[1] !== undefined) {
    return { marker: "~", length: tildes[1].length };
  }
  return null;
}

function closesFence(text: string, fence: OpenFence): boolean {
  const match = FENCE_CLOSE.exec(text);
  const run = match?.[1];
  if (run === undefined) return false;
  return run.startsWith(fence.marker) && run.length >= fence.length;
}

function isBlank(text: string): boolean {
  return text.trim().length === 0;
}

// ─── Inline code spans ───────────────────────────────────────────────────────

const BACKTICK = 0x60;

interface CharSpan {
  readonly start: number;
  readonly end: number;
}

/**
 * Marks the contents of matched inline code spans within one prose block.
 * A backtick run opens a span only when a run of exactly the same length
 * follows it inside the block; an unmatched run is ordinary prose. The
 * delimiters themselves stay prose — only the contents are exempt (H5).
 */
function scanCodeSpans(source: string, from: number, to: number, into: CharSpan[]): void {
  let cursor = from;
  while (cursor < to) {
    if (source.charCodeAt(cursor) !== BACKTICK) {
      cursor++;
      continue;
    }

    let openEnd = cursor;
    while (openEnd < to && source.charCodeAt(openEnd) === BACKTICK) openEnd++;
    const width = openEnd - cursor;

    let probe = openEnd;
    let close = -1;
    while (probe < to) {
      if (source.charCodeAt(probe) !== BACKTICK) {
        probe++;
        continue;
      }
      let runEnd = probe;
      while (runEnd < to && source.charCodeAt(runEnd) === BACKTICK) runEnd++;
      if (runEnd - probe === width) {
        close = probe;
        break;
      }
      probe = runEnd;
    }

    if (close === -1) {
      cursor = openEnd;
      continue;
    }
    if (close > openEnd) into.push({ start: openEnd, end: close });
    cursor = close + width;
  }
}

// ─── Partition ───────────────────────────────────────────────────────────────

/**
 * Collects the exempt code-unit spans of a document.
 *
 * The line machine decides which lines the H5 scan may look at. Fence bodies
 * are exempt wholesale; fence delimiter lines are host decoration and stay
 * prose. Indented code blocks and container-prefixed fence lines are the
 * published divergence set (§1.9.7, CONFLICTS #4): they are neither exempt nor
 * scanned, so a digraph written there remains live prose and fails loudly
 * downstream. The inline scan resets at every prose-block boundary — blank
 * lines, fence lines, and divergence lines all end a block (H5).
 */
function exemptSpans(source: string): readonly CharSpan[] {
  const spans: CharSpan[] = [];
  const lines = splitLines(source);

  let fence: OpenFence | null = null;
  let fenceBody: { start: number; end: number } | null = null;
  let block: { start: number; end: number } | null = null;
  let indentedCode = false;
  // A document start behaves like a block boundary for indented code.
  let afterBlank = true;

  const flushBlock = (): void => {
    if (block === null) return;
    scanCodeSpans(source, block.start, block.end, spans);
    block = null;
  };
  const flushFenceBody = (): void => {
    if (fenceBody === null) return;
    spans.push({ start: fenceBody.start, end: fenceBody.end });
    fenceBody = null;
  };

  for (const line of lines) {
    if (fence !== null) {
      if (closesFence(line.text, fence)) {
        flushFenceBody();
        fence = null;
      } else if (fenceBody === null) {
        fenceBody = { start: line.start, end: line.end };
      } else {
        fenceBody.end = line.end;
      }
      afterBlank = false;
      continue;
    }

    if (isBlank(line.text)) {
      flushBlock();
      indentedCode = false;
      afterBlank = true;
      continue;
    }

    if (indentedCode) {
      if (INDENTED_CODE.test(line.text)) {
        afterBlank = false;
        continue;
      }
      indentedCode = false;
    }

    if (afterBlank && INDENTED_CODE.test(line.text)) {
      flushBlock();
      indentedCode = true;
      afterBlank = false;
      continue;
    }

    if (CONTAINER_PREFIXED_FENCE.test(line.text)) {
      flushBlock();
      afterBlank = false;
      continue;
    }

    const opener = fenceOpener(line.text);
    if (opener !== null) {
      flushBlock();
      fence = opener;
      afterBlank = false;
      continue;
    }

    if (block === null) block = { start: line.start, end: line.end };
    else block.end = line.end;
    afterBlank = false;
  }

  // An unclosed fence exempts to end of file; it cannot leak further (H5).
  flushFenceBody();
  flushBlock();

  return spans;
}

/**
 * The H1 partition shared by both M1 profiles: the whole file is one prose
 * region carrying exempt islands, and neither profile emits opaque regions
 * (renown-spec-1.0 §2.3). Regions are contiguous and cover every byte.
 */
function partitionProse(source: string): readonly HostRegion[] {
  const toByte = byteMapper(source);
  const regions: HostRegion[] = [];
  let cursor = 0;

  for (const span of exemptSpans(source)) {
    if (span.end <= span.start) continue;
    if (span.start > cursor) {
      regions.push({
        kind: "prose",
        startByte: toByte(cursor),
        endByte: toByte(span.start),
      });
    }
    const previous = regions[regions.length - 1];
    const startByte = toByte(span.start);
    const endByte = toByte(span.end);
    if (previous !== undefined && previous.kind === "exempt" && previous.endByte === startByte) {
      regions[regions.length - 1] = { kind: "exempt", startByte: previous.startByte, endByte };
    } else {
      regions.push({ kind: "exempt", startByte, endByte });
    }
    cursor = span.end;
  }

  if (cursor < source.length) {
    regions.push({
      kind: "prose",
      startByte: toByte(cursor),
      endByte: toByte(source.length),
    });
  }

  return regions;
}

function proseOnlyProfile(name: HostProfileName): HostProfile {
  return {
    name,
    // Partitioning depends only on host syntax (H2) and never on the document
    // identity, so these profiles cannot fail (no RN102 shape is reachable).
    partition(source: string, _documentId: DocumentId): PartitionOutcome {
      return { ok: true, regions: partitionProse(source) };
    },
  };
}

/** `.md` `.markdown` `.rn` — prose + exempt (H5), no opaque. */
export const markdownProfile: HostProfile = proseOnlyProfile("markdown");

/** `.txt` — the same exemption scan, no opaque. */
export const textProfile: HostProfile = proseOnlyProfile("text");

// ─── Dispatch (H10) ──────────────────────────────────────────────────────────

/**
 * Selects a profile from the final filename extension. `null` means no profile
 * is registered for this path and the caller emits RN101.
 *
 * M1 registers exactly `.md`/`.markdown`/`.rn` → markdown and `.txt` → text.
 * Compound source forms such as `.ts.rn` and `.py.rn` name their host in the
 * penultimate extension; those profiles enter the dispatch table only with the
 * H11 conformance artifacts and a new ADR, so they are `null` here.
 */
export function profileForPath(path: string): HostProfile | null {
  const separator = Math.max(path.lastIndexOf("/"), path.lastIndexOf("\\"));
  const basename = path.slice(separator + 1);
  const dot = basename.lastIndexOf(".");
  if (dot <= 0) return null;

  switch (basename.slice(dot + 1)) {
    case "md":
    case "markdown":
      return markdownProfile;
    case "txt":
      return textProfile;
    case "rn":
      return basename.slice(0, dot).includes(".") ? null : markdownProfile;
    default:
      return null;
  }
}
