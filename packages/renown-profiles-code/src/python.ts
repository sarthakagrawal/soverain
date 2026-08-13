/**
 * `@soverain/renown-profiles-code` — the Python host scanner.
 *
 * Contract: specs/contracts/r1-interfaces.md §3.2 (scanner pins), §3.3 (the
 * shared shapes, owned by `ts-js.ts` and imported here). Normative:
 * specs/normative/renown-spec-1.0.md §2 H1–H11, §2.3.
 *
 * Prose is `#` comments found by a string-aware tokenizer, plus module/class/
 * function docstrings — a string-literal expression statement in
 * first-statement position of its suite. Docstring recognition is a lexical
 * approximation (the spec-sanctioned one, §3.2.1): the scanner tracks
 * bracket depth and backslash continuation to find logical-line boundaries,
 * accumulates each logical line's code skeleton (comments dropped, string
 * literals collapsed to a single sentinel character keyed by string kind —
 * plain/raw/`u`-prefixed strings sentinel `S`, f-strings `F`, byte strings
 * `B`), and checks two conditions against the *previous* logical line: was it
 * a `def`/`async def`/`class` header (or the virtual module-start header),
 * and is the current line strictly more indented and exactly one bare `S`
 * sentinel? Any string the classifier does not affirmatively recognize this
 * way is left opaque — the divergence set is false-negative-only (§3.2.1):
 * implicit string-literal concatenation, one-liner suite bodies, and
 * indentation measured by raw leading-whitespace character count (not true
 * tab expansion) can all hide a genuine docstring as opaque, but nothing is
 * ever promoted to prose that isn't a plain string in the checked position.
 * All other string literals (every f-string included), all code, the
 * shebang, and the encoding-declaration line (line 1–2, PEP 263) are opaque.
 * An unterminated string fails the whole scan with one RN102 diagnostic
 * pinned to the opening quote (H9).
 *
 * Pure module: no IO of any kind. Scans are pure functions of
 * (source, documentId) (§5.4.5).
 */
import type { DocumentId, HostRegion, RegionKind, RenownDiagnostic, RnCode, SourceSpan } from "@soverain/renown-core";
import type { CodeProfile, ProseBlock, ProseLine, ScanOutcome } from "./ts-js.js";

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

// ─── Character classification ─────────────────────────────────────────────────

function isWordChar(code: number): boolean {
  return (
    (code >= 0x30 && code <= 0x39) ||
    (code >= 0x41 && code <= 0x5a) ||
    (code >= 0x61 && code <= 0x7a) ||
    code === 0x5f
  );
}

const STRING_PREFIX_RE = /^[rRbBuUfF]{1,2}$/;
const HEADER_RE = /^(?:async\s+def|def|class)\b[\s\S]*:$/;
const CODING_RE = /^#.*coding[:=]\s*[-\w.]+/;

// ─── Raw atoms found during the modal scan ────────────────────────────────────

interface RawComment {
  readonly start: number;
  readonly end: number;
}

interface RawString {
  readonly start: number;
  readonly end: number;
  readonly contentStart: number;
  readonly contentEnd: number;
  readonly isFString: boolean;
  readonly isBytes: boolean;
  isDocstring: boolean;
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
  bracketDepth: number;
  codeText: string;
  lineIndent: number;
  indentLocked: boolean;
  /** Indentation of the most recent unconsumed suite header; `-1` is the virtual module-start header. */
  pendingHeaderIndent: number | null;
  lastStringIndex: number | null;
  readonly comments: RawComment[];
  readonly strings: RawString[];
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

// ─── §3.2.2 shebang / encoding-declaration pre-scan ───────────────────────────

function lineEnd(source: string, start: number): number {
  const newline = source.indexOf("\n", start);
  return newline === -1 ? source.length : newline;
}

/** Returns the position to resume scanning from — either 0 or the index of a newline already consumed as opaque. */
function skipShebangAndEncoding(source: string): number {
  const line1End = lineEnd(source, 0);
  const line1 = source.slice(0, line1End);

  if (!line1.startsWith("#!")) {
    return CODING_RE.test(line1) ? line1End : 0;
  }

  if (line1End >= source.length) return line1End;
  const line2Start = line1End + 1;
  const line2End = lineEnd(source, line2Start);
  const line2 = source.slice(line2Start, line2End);
  return CODING_RE.test(line2) ? line2End : line1End;
}

// ─── Comment and string scanning ──────────────────────────────────────────────

function scanComment(state: ScanState): void {
  const { source, length } = state;
  const start = state.pos;
  state.pos += 1;
  while (state.pos < length && source.charCodeAt(state.pos) !== 0x0a) state.pos += 1;
  state.comments.push({ start, end: state.pos });
}

function scanPyString(state: ScanState, prefixStart: number, quoteStart: number, isF: boolean, isB: boolean): void {
  const { source, length } = state;
  const quoteChar = source.charCodeAt(quoteStart);
  const isTriple =
    quoteStart + 2 < length &&
    source.charCodeAt(quoteStart + 1) === quoteChar &&
    source.charCodeAt(quoteStart + 2) === quoteChar;
  const quoteLen = isTriple ? 3 : 1;
  const contentStart = quoteStart + quoteLen;
  let pos = contentStart;

  const finish = (contentEnd: number, end: number): void => {
    state.pos = end;
    state.lastStringIndex = state.strings.length;
    state.strings.push({
      start: prefixStart,
      end,
      contentStart,
      contentEnd,
      isFString: isF,
      isBytes: isB,
      isDocstring: false,
    });
    state.codeText += isF ? "F" : isB ? "B" : "S";
  };

  while (pos < length) {
    const ch = source.charCodeAt(pos);
    if (ch === 0x5c) {
      pos += Math.min(2, length - pos);
      continue;
    }
    if (isTriple) {
      if (ch === quoteChar && source.charCodeAt(pos + 1) === quoteChar && source.charCodeAt(pos + 2) === quoteChar) {
        finish(pos, pos + 3);
        return;
      }
    } else {
      if (ch === quoteChar) {
        finish(pos, pos + 1);
        return;
      }
      if (ch === 0x0a) break;
    }
    pos += 1;
  }
  fail(state, "RN102", "unterminated string literal", quoteStart, quoteLen);
}

// ─── Statement classification (§3.2.1's sanctioned lexical approximation) ────

function finalizeLogicalLine(state: ScanState): void {
  const trimmed = state.codeText.trim();
  if (trimmed.length > 0) {
    const isBareString = trimmed === "S";
    const isHeader = HEADER_RE.test(trimmed);
    if (
      state.pendingHeaderIndent !== null &&
      state.lineIndent > state.pendingHeaderIndent &&
      isBareString &&
      state.lastStringIndex !== null
    ) {
      state.strings[state.lastStringIndex]!.isDocstring = true;
    }
    state.pendingHeaderIndent = isHeader ? state.lineIndent : null;
  }
  state.codeText = "";
  state.lineIndent = 0;
  state.indentLocked = false;
  state.lastStringIndex = null;
}

function scanPythonCode(state: ScanState): void {
  const { source, length } = state;

  while (state.pos < length) {
    const ch = source.charCodeAt(state.pos);

    if (!state.indentLocked) {
      if (ch === 0x20 || ch === 0x09) {
        state.lineIndent += 1;
        state.pos += 1;
        continue;
      }
      state.indentLocked = true;
    }

    if (ch === 0x5c && state.pos + 1 < length && source.charCodeAt(state.pos + 1) === 0x0a) {
      state.codeText += " ";
      state.pos += 2;
      continue;
    }

    if (ch === 0x0a) {
      if (state.bracketDepth > 0) {
        state.codeText += " ";
        state.pos += 1;
        continue;
      }
      finalizeLogicalLine(state);
      state.pos += 1;
      continue;
    }

    if (ch === 0x28 || ch === 0x5b || ch === 0x7b) {
      state.bracketDepth += 1;
      state.codeText += source[state.pos];
      state.pos += 1;
      continue;
    }

    if (ch === 0x29 || ch === 0x5d || ch === 0x7d) {
      state.bracketDepth = Math.max(0, state.bracketDepth - 1);
      state.codeText += source[state.pos];
      state.pos += 1;
      continue;
    }

    if (ch === 0x23) {
      scanComment(state);
      continue;
    }

    if (ch === 0x22 || ch === 0x27) {
      scanPyString(state, state.pos, state.pos, false, false);
      continue;
    }

    if (isWordChar(ch)) {
      const start = state.pos;
      state.pos += 1;
      while (state.pos < length && isWordChar(source.charCodeAt(state.pos))) state.pos += 1;
      const word = source.slice(start, state.pos);
      const next = state.pos < length ? source.charCodeAt(state.pos) : -1;
      if (word.length <= 2 && STRING_PREFIX_RE.test(word) && (next === 0x22 || next === 0x27)) {
        scanPyString(state, start, state.pos, /f/i.test(word), /b/i.test(word));
        continue;
      }
      state.codeText += word;
      continue;
    }

    state.codeText += source[state.pos];
    state.pos += 1;
  }

  finalizeLogicalLine(state);
}

// ─── Decoration (per-line invariant §3.1.3, applied per §3.2.3) ──────────────

const WS_PREFIX = /^[ \t]*/;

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

function makeLine(
  state: ScanState,
  start: number,
  end: number,
  prefixBytes: string,
  contentText: string,
  suffixBytes: string,
): ProseLine {
  return { hostStartByte: state.toByte(start), hostEndByte: state.toByte(end), prefixBytes, contentText, suffixBytes };
}

function buildCommentLine(state: ScanState, comment: RawComment): ProseLine {
  const { source } = state;
  const text = source.slice(comment.start, comment.end);
  const prefixLen = text.charCodeAt(1) === 0x20 ? 2 : 1;
  return makeLine(state, comment.start, comment.end, text.slice(0, prefixLen), text.slice(prefixLen), "");
}

/**
 * The declared indentation (the whitespace already verified, by the bare-
 * string check, to precede the string on its first physical line) plus the
 * quote delimiters are prefix/suffix bytes (§3.2.3).
 */
function buildDocstringLines(state: ScanState, str: RawString): ProseLine[] {
  const { source } = state;
  const lineStart = source.lastIndexOf("\n", str.start - 1) + 1;
  const segments = segmentsOf(source, lineStart, str.end);

  if (segments.length === 1) {
    const [s, e] = segments[0]!;
    const prefix = source.slice(s, str.contentStart);
    const content = source.slice(str.contentStart, str.contentEnd);
    const suffix = source.slice(str.contentEnd, e);
    return [makeLine(state, s, e, prefix, content, suffix)];
  }

  const lines: ProseLine[] = [];

  {
    const [s, e] = segments[0]!;
    const prefix = source.slice(s, str.contentStart);
    lines.push(makeLine(state, s, e, prefix, source.slice(str.contentStart, e), ""));
  }

  for (let i = 1; i < segments.length - 1; i++) {
    const [s, e] = segments[i]!;
    const text = source.slice(s, e);
    const ws = WS_PREFIX.exec(text)![0];
    lines.push(makeLine(state, s, e, ws, text.slice(ws.length), ""));
  }

  {
    const [s, e] = segments[segments.length - 1]!;
    const content = source.slice(s, str.contentEnd);
    const ws = WS_PREFIX.exec(content)![0];
    lines.push(makeLine(state, s, e, ws, content.slice(ws.length), source.slice(str.contentEnd, e)));
  }

  return lines;
}

type ProseEvent = { readonly start: number; readonly comment: RawComment | null; readonly str: RawString | null };

/** H3: consecutive `#` comments separated only by whitespace form one block; each docstring is its own block. */
function buildBlocks(state: ScanState): ProseBlock[] {
  const { source } = state;
  const events: ProseEvent[] = [
    ...state.comments.map((comment) => ({ start: comment.start, comment, str: null })),
    ...state.strings.filter((str) => str.isDocstring).map((str) => ({ start: str.start, comment: null, str })),
  ].sort((a, b) => a.start - b.start);

  const blocks: ProseBlock[] = [];
  let pending: RawComment[] | null = null;

  const flushPending = (): void => {
    if (pending === null) return;
    blocks.push({ lines: pending.map((comment) => buildCommentLine(state, comment)) });
    pending = null;
  };

  for (const event of events) {
    if (event.str !== null) {
      flushPending();
      blocks.push({ lines: buildDocstringLines(state, event.str) });
      continue;
    }
    const comment = event.comment!;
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

// ─── Region assembly (H1 total partition) ─────────────────────────────────────

function buildRegions(state: ScanState): HostRegion[] {
  const atoms: { readonly start: number; readonly end: number }[] = [
    ...state.comments,
    ...state.strings.filter((str) => str.isDocstring),
  ].sort((a, b) => a.start - b.start);

  const regions: { kind: RegionKind; startByte: number; endByte: number }[] = [];
  let cursor = 0;
  for (const atom of atoms) {
    if (atom.start > cursor) {
      regions.push({ kind: "opaque", startByte: state.toByte(cursor), endByte: state.toByte(atom.start) });
    }
    regions.push({ kind: "prose", startByte: state.toByte(atom.start), endByte: state.toByte(atom.end) });
    cursor = atom.end;
  }
  if (cursor < state.length) {
    regions.push({ kind: "opaque", startByte: state.toByte(cursor), endByte: state.toByte(state.length) });
  }
  return regions;
}

// ─── Entry point ───────────────────────────────────────────────────────────────

function scanPythonSource(source: string, documentId: DocumentId): ScanOutcome {
  const state: ScanState = {
    source,
    length: source.length,
    documentId,
    toByte: byteMapper(source),
    pos: 0,
    bracketDepth: 0,
    codeText: "",
    lineIndent: 0,
    indentLocked: false,
    pendingHeaderIndent: -1,
    lastStringIndex: null,
    comments: [],
    strings: [],
  };

  try {
    state.pos = skipShebangAndEncoding(source);
    scanPythonCode(state);
  } catch (error) {
    if (error instanceof ScanFailure) return { ok: false, diagnostics: [error.diagnostic] };
    throw error;
  }

  return { ok: true, regions: buildRegions(state), blocks: buildBlocks(state) };
}

export const pythonProfile: CodeProfile = {
  name: "python",
  scan: scanPythonSource,
};
