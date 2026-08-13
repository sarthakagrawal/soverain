/**
 * `@soverain/renown-core` -- host profiles and the total source partition.
 *
 * Contract: specs/contracts/m1-interfaces.md S1.2 (signatures, dispatch) and
 * S1.9.7 (the published divergence set is NOT exempt). Normative:
 * specs/normative/renown-spec-1.0.md S2 (H1-H11) and S2.3 (markdown + text
 * profiles); CONFLICTS.md #4 (lexical fence detection retained, divergence
 * published rather than silently fixed).
 *
 * Pure module: no IO of any kind.
 */
import type { DocumentId, RegionKind, RenownDiagnostic } from "./types.js";

// --- Profile surface (m1-interfaces S1.2) ------------------------------------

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

// --- UTF-8 byte offsets ------------------------------------------------------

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

// --- Lines -------------------------------------------------------------------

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
