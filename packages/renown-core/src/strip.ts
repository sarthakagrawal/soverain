/**
 * `@soverain/renown-core` — compilation: annotated source → plain host bytes.
 *
 * Contract: specs/contracts/m1-interfaces.md §1.6 (`stripDocument`,
 * `StripOutcome`, the pinned guarantees) and §1.9.6 (scar repair, shared with
 * the sequence value). Normative: specs/normative/renown-spec-1.0.md §7.1
 * (core strip), §7.2 (host reassembly), §7.3 (what compilation guarantees),
 * §10.2 G10–G12.
 *
 * The strip is the parser's pass run for bytes instead of for a graph: one
 * deterministic walk with a stack of open sequences that
 *
 *   1. drops active `{<` and `>}` delimiters,
 *   2. drops complete tag tokens,
 *   3. repairs only the whitespace scars those removals create (§1.9.6),
 *   4. rewrites `\{<`, `\>}` and `\^` to their literal forms, and
 *   5. copies exempt and opaque bytes through unchanged (G11),
 *
 * then applies the Markdown profile's historical collapse of a line left empty
 * by removal. Unrelated prose is never normalized.
 *
 * Strictness comes from the parser: `parseDocument` runs first and its
 * diagnostics are returned verbatim, so malformed input produces no output at
 * all (§7.1, §9.8). The walk below therefore only ever sees input the parser
 * has already accepted.
 *
 * Pure module: no IO of any kind.
 */
import { parseDocument, type ParseOptions } from "./parse.js";
import type { RenownDiagnostic } from "./types.js";

// ─── Public surface (m1-interfaces §1.6) ─────────────────────────────────────

export type StripOutcome =
  | {
      readonly ok: true;
      readonly output: string;
      /** RNL01 only, exactly as `parseDocument` reports it (§4.1). */
      readonly lints: readonly RenownDiagnostic[];
    }
  | { readonly ok: false; readonly diagnostics: readonly RenownDiagnostic[] };

// ─── Character classes (mirroring `parse.ts`, deliberately) ──────────────────

const CH_TAB = 0x09;
const CH_LF = 0x0a;
const CH_CR = 0x0d;
const CH_SPACE = 0x20;
const CH_COMMA = 0x2c;
const CH_HYPHEN = 0x2d;
const CH_LT = 0x3c;
const CH_GT = 0x3e;
const CH_CARET = 0x5e;
const CH_UNDERSCORE = 0x5f;
const CH_BACKSLASH = 0x5c;
const CH_LBRACKET = 0x5b;
const CH_RBRACKET = 0x5d;
const CH_LPAREN = 0x28;
const CH_RPAREN = 0x29;
const CH_LBRACE = 0x7b;
const CH_RBRACE = 0x7d;

const NONE = -1;

function isLower(code: number): boolean {
  return code >= 0x61 && code <= 0x7a;
}

function isDigit(code: number): boolean {
  return code >= 0x30 && code <= 0x39;
}

function isHorizontal(code: number): boolean {
  return code === CH_SPACE || code === CH_TAB;
}

function isSpace(code: number): boolean {
  return code === CH_SPACE || code === CH_TAB || code === CH_LF || code === CH_CR;
}

const TRAILING_HORIZONTAL = /[ \t]+$/;
const AT_LINE_START = /(?:^|\n)[ \t]*$/;

// ─── Region kinds, flattened per character ───────────────────────────────────

const PROSE = 0;
const EXEMPT = 1;
const OPAQUE = 2;

// ─── UTF-8 byte offsets (partition regions are byte-addressed, §1.9.3) ───────

/**
 * Bytes contributed by one UTF-16 code unit under UTF-8; a surrogate pair
 * spends four bytes across its two units and a lone surrogate becomes the
 * three-byte replacement character.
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

/** Largest index whose entry is `<= value`, over an ascending array. */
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

// ─── The compiler ────────────────────────────────────────────────────────────

export function stripDocument(source: string, options: ParseOptions): StripOutcome {
  // Strictness is the parser's (§7.1): identical diagnostics, and a rejected
  // document compiles to nothing at all rather than to partial output.
  const parsed = parseDocument(source, options);
  if (!parsed.ok) return { ok: false, diagnostics: parsed.diagnostics };

  const { documentId, profile } = options;
  const partition = profile.partition(source, documentId);
  if (!partition.ok) return { ok: false, diagnostics: partition.diagnostics };

  const byteOffsets = buildByteOffsets(source);
  const regionAt = new Uint8Array(source.length);
  for (const region of partition.regions) {
    const kind = region.kind === "exempt" ? EXEMPT : region.kind === "opaque" ? OPAQUE : PROSE;
    if (kind === PROSE) continue;
    regionAt.fill(
      kind,
      floorIndex(byteOffsets, region.startByte),
      floorIndex(byteOffsets, region.endByte),
    );
  }

  /** The code point at `index`, or `NONE` outside the live prose stream. */
  const at = (index: number): number => {
    if (index < 0 || index >= source.length) return NONE;
    if (regionAt[index] !== PROSE) return NONE;
    return source.charCodeAt(index);
  };

  // ── Tag-token extent (§3.2 grammar, §3.3 rules 1–6; D6) ───────────────────
  //
  // The parser has already ruled on well-formedness, so these scans only need
  // to agree with it about where a complete token *ends*. `null` marks a shape
  // the parser would have rejected and therefore cannot reach us.

  const scanName = (start: number): number | null => {
    if (!isLower(at(start))) return null;
    let i = start;
    while (isLower(at(i))) i++;
    for (;;) {
      const separator = at(i);
      if (separator !== CH_HYPHEN && separator !== CH_UNDERSCORE) break;
      const next = at(i + 1);
      if (isLower(next)) {
        i += 2;
        while (isLower(at(i))) i++;
      } else if (isDigit(next)) {
        i += 2;
        while (isDigit(at(i))) i++;
      } else {
        return null;
      }
    }
    return i;
  };

  /** Scans to a modifier's closing delimiter, staying inside the token. */
  const scanDelimited = (start: number, closers: readonly number[]): number => {
    let i = start;
    while (i < source.length) {
      const code = at(i);
      if (code === NONE || isSpace(code)) return NONE;
      if (closers.includes(code)) return i;
      if (code === CH_GT && at(i + 1) === CH_RBRACE) return NONE;
      i++;
    }
    return NONE;
  };

  /** End of the modifier at `start`, or `start` itself when there is none. */
  const scanModifier = (start: number): number | null => {
    const opener = at(start);

    if (isDigit(opener)) {
      let i = start;
      while (isDigit(at(i))) i++;
      return i;
    }

    if (opener === CH_LBRACKET || opener === CH_LPAREN) {
      if (opener === CH_LPAREN) {
        // One character of lookahead separates a meta-tree from an exclusive
        // interval (§3.2): a letter opens a tree, a digit or `-` an interval.
        const next = at(start + 1);
        if (!isDigit(next) && next !== CH_HYPHEN) return start;
      }
      const close = scanDelimited(start + 1, [CH_RBRACKET, CH_RPAREN]);
      return close === NONE ? null : close + 1;
    }

    if (opener === CH_LBRACE) {
      const close = scanDelimited(start + 1, [CH_RBRACE]);
      return close === NONE ? null : close + 1;
    }

    return start;
  };

  const scanTagList = (start: number): number | null => {
    let i = start;
    for (;;) {
      const node = scanTagNode(i);
      if (node === null) return null;
      i = node;
      // At tree level a comma continues only when a valid name start follows
      // (§3.3 rules 4–5); otherwise it is prose the token stops before.
      if (at(i) === CH_COMMA && isLower(at(i + 1))) {
        i += 1;
        continue;
      }
      return i;
    }
  };

  const scanTagNode = (start: number): number | null => {
    const nameEnd = scanName(start);
    if (nameEnd === null) return null;

    const lexemeEnd = scanModifier(nameEnd);
    if (lexemeEnd === null) return null;

    let i = lexemeEnd;
    if (at(i) === CH_LPAREN) {
      if (!isLower(at(i + 1))) return null;
      const inner = scanTagList(i + 1);
      if (inner === null || at(inner) !== CH_RPAREN) return null;
      i = inner + 1;
    }
    return i;
  };

  // ── The output stream, with per-line removal bookkeeping ──────────────────

  let out = "";
  /** Index of the output line being written; only `push` advances it. */
  let outLine = 0;
  /** Output lines that lost a delimiter or a tag token (§7.1 collapse). */
  const emptied = new Set<number>();

  const push = (text: string): void => {
    out += text;
    for (let k = 0; k < text.length; k++) {
      if (text.charCodeAt(k) === CH_LF) outLine++;
    }
  };

  /** Output length at each open `{<`, standing in for the parser's frame. */
  const frameStarts: number[] = [];

  // ── Scar repair (§1.9.6; the parser's rule, applied to the byte stream) ────

  /**
   * Removes the whitespace scar a tag token leaves behind and returns the
   * source position the scan resumes at. Runs are horizontal so author line
   * structure survives. The parser weighs "preceded by" against the enclosing
   * sequence's value; the equivalent here is the output written since that
   * sequence opened, which is why `frameStarts` is tracked at all.
   */
  const repairScar = (frameStart: number, tokenEnd: number): number => {
    const value = out.slice(frameStart);
    const precededByWhitespace = TRAILING_HORIZONTAL.test(value);
    const atStart = value.length === 0 || AT_LINE_START.test(value);
    const next = tokenEnd < source.length ? source.charCodeAt(tokenEnd) : NONE;
    const followedByWhitespace = isHorizontal(next);
    const followedByEnd =
      next === NONE ||
      next === CH_LF ||
      next === CH_CR ||
      (next === CH_GT && source.charCodeAt(tokenEnd + 1) === CH_RBRACE);

    if (precededByWhitespace && followedByWhitespace) {
      out = out.replace(TRAILING_HORIZONTAL, "");
      return tokenEnd;
    }
    if (atStart) {
      let j = tokenEnd;
      while (j < source.length && isHorizontal(source.charCodeAt(j))) j++;
      return j;
    }
    if (followedByEnd) {
      out = out.replace(TRAILING_HORIZONTAL, "");
      return tokenEnd;
    }
    return tokenEnd;
  };

  // ── One deterministic walk over the source (§7.1) ─────────────────────────

  let i = 0;
  // A tag token begins only at a prose-block start, after whitespace, or after
  // a sequence open (§3.3 rule 4).
  let atTokenBoundary = true;

  while (i < source.length) {
    const region = regionAt[i];
    const code = source.charCodeAt(i);

    if (code === CH_LF) {
      push("\n");
      i++;
      atTokenBoundary = true;
      continue;
    }

    // Opaque and exempt bytes are copied from the original slice, never
    // regenerated, and create no renown tokens (§7.2, G11; §3.3 rule 10).
    if (region !== PROSE) {
      push(source[i] as string);
      i++;
      atTokenBoundary = region === EXEMPT ? isSpace(code) : false;
      continue;
    }

    if (code === CH_BACKSLASH) {
      // §7.1 step 4: escapes become the literal digraph they protect.
      if (source.startsWith("\\{<", i)) {
        push("{<");
        i += 3;
        atTokenBoundary = false;
        continue;
      }
      if (source.startsWith("\\>}", i)) {
        push(">}");
        i += 3;
        atTokenBoundary = false;
        continue;
      }
      if (source.startsWith("\\^", i)) {
        push("^");
        i += 2;
        atTokenBoundary = false;
        continue;
      }
      push("\\");
      i++;
      atTokenBoundary = false;
      continue;
    }

    if (code === CH_LBRACE && at(i + 1) === CH_LT) {
      frameStarts.push(out.length);
      emptied.add(outLine);
      i += 2;
      atTokenBoundary = true;
      continue;
    }

    if (code === CH_GT && at(i + 1) === CH_RBRACE && frameStarts.length > 0) {
      frameStarts.pop();
      emptied.add(outLine);
      i += 2;
      atTokenBoundary = false;
      continue;
    }

    if (code === CH_CARET && atTokenBoundary && frameStarts.length > 0) {
      const tokenEnd = scanTagList(i + 1);
      if (tokenEnd === null) {
        // Unreachable: the parser rejects every token shape this scan refuses,
        // and a rejected document never reaches the walk. Copying the caret
        // through keeps the fallback byte-preserving rather than lossy.
        push("^");
        i++;
        atTokenBoundary = false;
        continue;
      }
      emptied.add(outLine);
      i = repairScar(frameStarts[frameStarts.length - 1] as number, tokenEnd);
      atTokenBoundary = true;
      continue;
    }

    push(source[i] as string);
    i++;
    atTokenBoundary = isSpace(code);
  }

  // ── The Markdown empty-annotation-line collapse (§7.1, H8) ────────────────
  //
  // Only a line that renown emptied disappears; an authored blank line is
  // author data. Non-Markdown profiles retain every physical line, so a line
  // emptied there stays as an empty decorated line.
  if (profile.name === "markdown" && emptied.size > 0) {
    const lines = out.split("\n");
    const kept = lines.filter(
      (text, index) => !(emptied.has(index) && text.trim().length === 0),
    );
    if (kept.length !== lines.length) out = kept.join("\n");
  }

  return { ok: true, output: out, lints: parsed.lints };
}
