/**
 * `@soverain/renown-profiles-code` — the TypeScript/JavaScript host scanner.
 *
 * Contract: specs/contracts/r1-interfaces.md §3.1 (scanner pins), §3.3 (the
 * shared shapes defined here — this module owns their single definition;
 * `python.ts` and `resolve.ts` import them from here). Normative:
 * specs/normative/renown-spec-1.0.md §2 H1–H11, §2.3.
 *
 * Prose is line comments and block comments reached in unambiguous code
 * state — including comments inside `${…}` template interpolation, which
 * re-enters code state with nesting tracked via a brace-depth counter local
 * to each interpolation. Everything else (strings, template text, regexes,
 * program tokens, the shebang line) is opaque. At a `/` the scanner applies
 * the prev-significant-token rule: identifier/number/postfix ⇒ unambiguous
 * division, normal scanning continues; `)`/`]` ⇒ division too, but this is
 * the one genuinely parser-ambiguous context (r1 §3.1.2 table) — since ECMA
 * regex literals cannot contain a raw newline, the scanner classifies every
 * byte from that `/` through end-of-line as opaque (no comment, string,
 * template, or regex recognition) and resumes ordinary scanning on the next
 * line; anything else ⇒ regex start. `//` and `/*` are unambiguous and
 * always open comments regardless of context. An unterminated block
 * comment, string, template literal, or regex fails the whole scan with one
 * RN102 diagnostic pinned to the opening construct — conservative by
 * construction (H11): uncertainty may hide prose as opaque or fail loudly,
 * but a possible program byte is never exposed as prose.
 *
 * Pure module: no IO of any kind. Scans are pure functions of
 * (source, documentId) (§5.4.5).
 */
import type { DocumentId, HostRegion, RegionKind, RenownDiagnostic, RnCode, SourceSpan } from "@soverain/renown-core";

// ─── §3.3 shared shapes (owned here) ──────────────────────────────────────────

export type CodeProfileName = "ts-js" | "python";

export interface CodeProfile {
  readonly name: CodeProfileName;
  scan(source: string, documentId: DocumentId): ScanOutcome;
}

export type ScanOutcome =
  | { readonly ok: true; readonly regions: readonly HostRegion[]; readonly blocks: readonly ProseBlock[] }
  | { readonly ok: false; readonly diagnostics: readonly RenownDiagnostic[] };

export interface ProseBlock {
  readonly lines: readonly ProseLine[];
}

export interface ProseLine {
  readonly hostStartByte: number;
  readonly hostEndByte: number;
  readonly prefixBytes: string;
  readonly contentText: string;
  readonly suffixBytes: string;
}

// ─── UTF-8 byte offsets (mirrors renown-core/tokens.ts's private mapper) ──────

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

function lineNumberAt(source: string, index: number): number {
  let line = 1;
  const bound = Math.min(index, source.length);
  for (let i = 0; i < bound; i++) {
    if (source.charCodeAt(i) === 0x0a) line++;
  }
  return line;
}

// ─── Word / value classification (the prev-significant-token rule) ───────────

function isWordChar(code: number): boolean {
  return (
    (code >= 0x30 && code <= 0x39) ||
    (code >= 0x41 && code <= 0x5a) ||
    (code >= 0x61 && code <= 0x7a) ||
    code === 0x5f ||
    code === 0x24
  );
}

function isHorizontalWhitespace(code: number): boolean {
  return code === 0x20 || code === 0x09 || code === 0x0d || code === 0x0a || code === 0x0c || code === 0x0b;
}

/**
 * Words after which an expression (not a value) is expected — a `/` here
 * starts a regex, never a division. Anything not in this set defaults to the
 * "value" bucket (identifiers, numbers, and keywords not listed here), which
 * is the conservative direction for the H11 safety claim: misclassifying a
 * genuine regex-start as division only ever *hides* possible prose inside it
 * as opaque, never exposes program text as prose.
 */
const REGEX_CONTEXT_KEYWORDS: ReadonlySet<string> = new Set([
  "return",
  "typeof",
  "instanceof",
  "in",
  "of",
  "new",
  "delete",
  "void",
  "throw",
  "case",
  "yield",
  "await",
  "do",
  "else",
  "extends",
  "default",
]);

// ─── Raw comment spans found during the modal scan ────────────────────────────

interface RawComment {
  readonly kind: "line" | "block";
  readonly start: number;
  readonly end: number;
}

class ScanFailure {
  constructor(readonly diagnostic: RenownDiagnostic) {}
}

interface ScanState {
  readonly source: string;
  readonly length: number;
  readonly documentId: DocumentId;
  readonly toByte: (index: number) => number;
  pos: number;
  lastSignificant: "value" | "close" | "other";
  opaqueStart: number;
  readonly regions: { kind: RegionKind; startByte: number; endByte: number }[];
  readonly comments: RawComment[];
}

function fail(state: ScanState, code: RnCode, message: string, openIndex: number, openLength: number): never {
  const line = lineNumberAt(state.source, openIndex);
  const span: SourceSpan = {
    documentId: state.documentId,
    startByte: state.toByte(openIndex),
    endByte: state.toByte(Math.min(openIndex + openLength, state.length)),
    startLine: line,
    endLine: line,
  };
  throw new ScanFailure({ code, severity: "error", message, span });
}

function flushOpaque(state: ScanState, upto: number): void {
  if (upto > state.opaqueStart) {
    state.regions.push({ kind: "opaque", startByte: state.toByte(state.opaqueStart), endByte: state.toByte(upto) });
  }
  state.opaqueStart = upto;
}

function scanLineComment(state: ScanState): void {
  const { source, length } = state;
  const start = state.pos;
  flushOpaque(state, start);
  state.pos += 2;
  while (state.pos < length && source.charCodeAt(state.pos) !== 0x0a) state.pos += 1;
  const end = state.pos;
  state.comments.push({ kind: "line", start, end });
  state.regions.push({ kind: "prose", startByte: state.toByte(start), endByte: state.toByte(end) });
  state.opaqueStart = end;
  state.lastSignificant = "other";
}

function scanBlockComment(state: ScanState): void {
  const { source } = state;
  const start = state.pos;
  const closeIdx = source.indexOf("*/", start + 2);
  if (closeIdx === -1) fail(state, "RN102", "unterminated block comment", start, 2);
  const end = closeIdx + 2;
  flushOpaque(state, start);
  state.comments.push({ kind: "block", start, end });
  state.regions.push({ kind: "prose", startByte: state.toByte(start), endByte: state.toByte(end) });
  state.pos = end;
  state.opaqueStart = end;
  state.lastSignificant = "other";
}

function scanString(state: ScanState, quote: number): void {
  const { source, length } = state;
  const start = state.pos;
  state.pos += 1;
  while (state.pos < length) {
    const ch = source.charCodeAt(state.pos);
    if (ch === 0x5c) {
      state.pos += Math.min(2, length - state.pos);
      continue;
    }
    if (ch === quote) {
      state.pos += 1;
      state.lastSignificant = "value";
      return;
    }
    if (ch === 0x0a) break;
    state.pos += 1;
  }
  fail(state, "RN102", "unterminated string literal", start, 1);
}

function scanRegex(state: ScanState): void {
  const { source, length } = state;
  const start = state.pos;
  state.pos += 1;
  let inClass = false;
  while (state.pos < length) {
    const ch = source.charCodeAt(state.pos);
    if (ch === 0x5c) {
      state.pos += Math.min(2, length - state.pos);
      continue;
    }
    if (ch === 0x5b) {
      inClass = true;
      state.pos += 1;
      continue;
    }
    if (ch === 0x5d) {
      inClass = false;
      state.pos += 1;
      continue;
    }
    if (ch === 0x2f && !inClass) {
      state.pos += 1;
      while (state.pos < length && isWordChar(source.charCodeAt(state.pos))) state.pos += 1;
      state.lastSignificant = "value";
      return;
    }
    if (ch === 0x0a) break;
    state.pos += 1;
  }
  fail(state, "RN102", "unterminated regex literal", start, 1);
}

/**
 * F1 safety fix, iteration 3 (r1 §3.1.2, H11): a `/` resolved as division is
 * only genuinely ambiguous — a possible misread regex start — when the
 * prev-significant token is `)` or `]`; identifier/number/postfix contexts
 * are unambiguous division per the same table and must not reach this rule.
 * In the ambiguous case, no bracket-triggered heuristic can structurally
 * distinguish a misread regex from real division (any in-body shape —
 * space-before-class, a class opening mid-body, or an escaped slash with no
 * class at all — defeats a rule keyed on what immediately follows the `/`).
 * Instead the fix widens opacity to the only sound bound: ECMA regex
 * literals cannot contain a raw newline, so every possible regex reading of
 * this `/` ends by end-of-line. The scanner therefore classifies every byte
 * from the `/` through end-of-line as opaque — no comment, string, template,
 * or regex recognition — and resumes ordinary scanning on the next line.
 * This never exposes program text as prose (H11); its honest cost is that a
 * genuine trailing `// comment` on such a line is hidden as opaque too.
 */
function scanDivisionEolOpaque(state: ScanState): void {
  const { source, length } = state;
  while (state.pos < length && source.charCodeAt(state.pos) !== 0x0a) state.pos += 1;
  state.lastSignificant = "other";
}

function scanTemplate(state: ScanState): void {
  const { source, length } = state;
  const start = state.pos;
  state.pos += 1;
  while (state.pos < length) {
    const ch = source.charCodeAt(state.pos);
    if (ch === 0x5c) {
      state.pos += Math.min(2, length - state.pos);
      continue;
    }
    if (ch === 0x60) {
      state.pos += 1;
      state.lastSignificant = "value";
      return;
    }
    if (ch === 0x24 && state.pos + 1 < length && source.charCodeAt(state.pos + 1) === 0x7b) {
      state.pos += 2;
      scanCode(state, true);
      continue;
    }
    state.pos += 1;
  }
  fail(state, "RN102", "unterminated template literal", start, 1);
}

/**
 * `interp`: true when scanning `${…}` interpolation code — a local brace
 * depth counter decides when the matching `}` closes the interpolation
 * (returning to the enclosing template) versus opening/closing ordinary code
 * braces, so arbitrary nesting (objects, blocks, further templates) tracks
 * correctly (§3.1: "interpolation re-enters code state, nesting tracked").
 */
function scanCode(state: ScanState, interp: boolean): void {
  const { source, length } = state;
  let depth = 0;

  while (state.pos < length) {
    const ch = source.charCodeAt(state.pos);

    if (ch === 0x2f) {
      const next = state.pos + 1 < length ? source.charCodeAt(state.pos + 1) : -1;
      if (next === 0x2f) {
        scanLineComment(state);
        continue;
      }
      if (next === 0x2a) {
        scanBlockComment(state);
        continue;
      }
      if (state.lastSignificant === "close") {
        scanDivisionEolOpaque(state);
        continue;
      }
      if (state.lastSignificant === "value") {
        state.pos += 1;
        state.lastSignificant = "other";
        continue;
      }
      scanRegex(state);
      continue;
    }

    if (ch === 0x22 || ch === 0x27) {
      scanString(state, ch);
      continue;
    }

    if (ch === 0x60) {
      scanTemplate(state);
      continue;
    }

    if (ch === 0x7b) {
      if (interp) depth += 1;
      state.pos += 1;
      state.lastSignificant = "other";
      continue;
    }

    if (ch === 0x7d) {
      if (interp && depth === 0) {
        state.pos += 1;
        return;
      }
      if (interp) depth -= 1;
      state.pos += 1;
      state.lastSignificant = "other";
      continue;
    }

    if (ch === 0x29 || ch === 0x5d) {
      state.pos += 1;
      state.lastSignificant = "close";
      continue;
    }

    if (
      (ch === 0x2b && state.pos + 1 < length && source.charCodeAt(state.pos + 1) === 0x2b) ||
      (ch === 0x2d && state.pos + 1 < length && source.charCodeAt(state.pos + 1) === 0x2d)
    ) {
      state.pos += 2;
      state.lastSignificant = "value";
      continue;
    }

    if (isWordChar(ch)) {
      const start = state.pos;
      state.pos += 1;
      while (state.pos < length && isWordChar(source.charCodeAt(state.pos))) state.pos += 1;
      const word = source.slice(start, state.pos);
      state.lastSignificant = REGEX_CONTEXT_KEYWORDS.has(word) ? "other" : "value";
      continue;
    }

    if (isHorizontalWhitespace(ch)) {
      state.pos += 1;
      continue;
    }

    state.pos += 1;
    state.lastSignificant = "other";
  }
}

// ─── Decoration (per-line invariant §3.1.3) ───────────────────────────────────

const WS_PREFIX = /^[ \t]*/;
const GUTTER_PREFIX = /^([ \t]*)(\*)( ?)/;

function hasGutter(raw: string): boolean {
  return /^[ \t]*\*/.test(raw);
}

function makeLine(
  state: ScanState,
  start: number,
  end: number,
  prefixBytes: string,
  contentText: string,
  suffixBytes: string,
): ProseLine {
  return {
    hostStartByte: state.toByte(start),
    hostEndByte: state.toByte(end),
    prefixBytes,
    contentText,
    suffixBytes,
  };
}

function segmentsOf(source: string, start: number, end: number): (readonly [number, number])[] {
  const segments: (readonly [number, number])[] = [];
  let segStart = start;
  for (let i = start; i < end; i++) {
    if (source.charCodeAt(i) === 0x0a) {
      segments.push([segStart, i]);
      segStart = i + 1;
    }
  }
  segments.push([segStart, end]);
  return segments;
}

function buildProseLines(state: ScanState, raw: RawComment): ProseLine[] {
  const { source } = state;
  const segments = segmentsOf(source, raw.start, raw.end);

  if (raw.kind === "line") {
    const [s, e] = segments[0]!;
    const text = source.slice(s, e);
    const prefixLen = text.charCodeAt(2) === 0x20 ? 3 : 2;
    return [makeLine(state, s, e, text.slice(0, prefixLen), text.slice(prefixLen), "")];
  }

  if (segments.length === 1) {
    const [s, e] = segments[0]!;
    const text = source.slice(s, e);
    return [makeLine(state, s, e, text.slice(0, 2), text.slice(2, text.length - 2), text.slice(-2))];
  }

  const lines: ProseLine[] = [];

  {
    const [s, e] = segments[0]!;
    const text = source.slice(s, e);
    lines.push(makeLine(state, s, e, text.slice(0, 2), text.slice(2), ""));
  }

  const interiorTexts: string[] = [];
  for (let i = 1; i < segments.length - 1; i++) {
    const [s, e] = segments[i]!;
    interiorTexts.push(source.slice(s, e));
  }
  const gutterUniform = interiorTexts.length > 0 && interiorTexts.every(hasGutter);

  for (let i = 1; i < segments.length - 1; i++) {
    const [s, e] = segments[i]!;
    const text = source.slice(s, e);
    if (gutterUniform) {
      const match = GUTTER_PREFIX.exec(text)!;
      const prefix = match[0];
      lines.push(makeLine(state, s, e, prefix, text.slice(prefix.length), ""));
    } else {
      const ws = WS_PREFIX.exec(text)![0];
      lines.push(makeLine(state, s, e, ws, text.slice(ws.length), ""));
    }
  }

  {
    const [s, e] = segments[segments.length - 1]!;
    const text = source.slice(s, e);
    const suffix = text.slice(-2);
    const rest = text.slice(0, text.length - 2);
    const ws = WS_PREFIX.exec(rest)![0];
    lines.push(makeLine(state, s, e, ws, rest.slice(ws.length), suffix));
  }

  return lines;
}

/**
 * H3: consecutive line comments separated only by whitespace form one block;
 * each block comment is its own block regardless of the physical lines it
 * spans.
 */
function buildBlocks(state: ScanState): ProseBlock[] {
  const { source } = state;
  const blocks: ProseBlock[] = [];
  let pending: RawComment[] | null = null;

  const flushPending = (): void => {
    if (pending === null) return;
    const lines = pending.flatMap((c) => buildProseLines(state, c));
    blocks.push({ lines });
    pending = null;
  };

  for (const comment of state.comments) {
    if (comment.kind === "block") {
      flushPending();
      blocks.push({ lines: buildProseLines(state, comment) });
      continue;
    }
    if (pending === null) {
      pending = [comment];
      continue;
    }
    const prev = pending[pending.length - 1]!;
    const between = source.slice(prev.end, comment.start);
    if (/^\s*$/.test(between)) {
      pending.push(comment);
    } else {
      flushPending();
      pending = [comment];
    }
  }
  flushPending();

  return blocks;
}

// ─── Entry point ───────────────────────────────────────────────────────────────

function scanTsJsSource(source: string, documentId: DocumentId): ScanOutcome {
  const state: ScanState = {
    source,
    length: source.length,
    documentId,
    toByte: byteMapper(source),
    pos: 0,
    lastSignificant: "other",
    opaqueStart: 0,
    regions: [],
    comments: [],
  };

  try {
    if (source.startsWith("#!")) {
      const newline = source.indexOf("\n");
      state.pos = newline === -1 ? state.length : newline;
    }
    scanCode(state, false);
    flushOpaque(state, state.length);
  } catch (error) {
    if (error instanceof ScanFailure) return { ok: false, diagnostics: [error.diagnostic] };
    throw error;
  }

  return { ok: true, regions: state.regions, blocks: buildBlocks(state) };
}

export const tsJsProfile: CodeProfile = {
  name: "ts-js",
  scan: scanTsJsSource,
};
