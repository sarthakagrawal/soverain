/**
 * `@soverain/renown-profiles-code` — the Rust host scanner.
 *
 * Track M3 of plans/dogfooding-closure_20260828.rn: launch.rs's hand-authored
 * renown sequences become visible to the same machinery that counts TS.
 * Shared shapes are owned by `ts-js.ts` (r1 §3.3) and imported here, exactly
 * as `python.ts` does; the §3.0 wrapper engine in `host.ts` is reused
 * unchanged — this module only classifies bytes.
 *
 * {<Prose is `//`/`///`/`//!` line comments and `/* … *​/` block comments,
 * with Rust's block-comment NESTING honored — `/*` inside an open block
 * deepens it, and only the matching `*​/` at depth zero closes it. Everything
 * else is opaque: plain/byte/c strings (backslash escapes, legal newlines),
 * raw strings `r"…"`/`r#"…"#` with their hash fences and NO escapes, char
 * literals, and lifetimes — a `'` is a char literal only when provably so
 * (`'\…'` or `'x'`), otherwise it is a lifetime/label and exactly one byte is
 * consumed, so `&'static str` never swallows the rest of the file.
 * ^invariant ^contract>}
 *
 * {<A raw identifier `r#match` shares its first two bytes with a raw string
 * opener; the scanner decides by looking past the hash run for the `"` and
 * backtracks to plain identifier scanning when it is absent — guessing the
 * other way would turn real code into string interior and hide or expose the
 * wrong bytes. An unterminated string, raw string, or block comment fails the
 * whole scan with one RN102 pinned to the opener (H9): resyncing on a guess
 * could emit program bytes as prose. ^hazard ^why>}
 *
 * The leading `#!` line is a shebang (opaque) only when not followed by `[` —
 * `#![deny(unsafe_code)]` is an inner attribute and scans as code.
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

/** String-prefix words: the char after the word decides raw vs plain. */
const RAW_PREFIXES: ReadonlySet<string> = new Set(["r", "br", "cr", "rb", "rc"]);
const PLAIN_PREFIXES: ReadonlySet<string> = new Set(["b", "c"]);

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

// ─── Comment and string scanning ──────────────────────────────────────────────

function scanLineComment(state: ScanState): void {
  const { source, length } = state;
  const start = state.pos;
  state.pos += 2;
  while (state.pos < length && source.charCodeAt(state.pos) !== 0x0a) state.pos += 1;
  state.comments.push({ kind: "line", start, end: state.pos });
}

/** Rust block comments nest (Reference §comments) — depth-tracked to the matching closer. */
function scanBlockComment(state: ScanState): void {
  const { source, length } = state;
  const start = state.pos;
  state.pos += 2;
  let depth = 1;
  while (state.pos < length) {
    const ch = source.charCodeAt(state.pos);
    if (ch === 0x2f && state.pos + 1 < length && source.charCodeAt(state.pos + 1) === 0x2a) {
      depth += 1;
      state.pos += 2;
      continue;
    }
    if (ch === 0x2a && state.pos + 1 < length && source.charCodeAt(state.pos + 1) === 0x2f) {
      depth -= 1;
      state.pos += 2;
      if (depth === 0) {
        state.comments.push({ kind: "block", start, end: state.pos });
        return;
      }
      continue;
    }
    state.pos += 1;
  }
  fail(state, "RN102", "unterminated block comment", start, 2);
}

/** Plain/byte/c string: backslash escapes; a raw newline is legal in Rust. */
function scanString(state: ScanState, quoteStart: number): void {
  const { source, length } = state;
  let pos = quoteStart + 1;
  while (pos < length) {
    const ch = source.charCodeAt(pos);
    if (ch === 0x5c) {
      pos += Math.min(2, length - pos);
      continue;
    }
    if (ch === 0x22) {
      state.pos = pos + 1;
      return;
    }
    pos += 1;
  }
  fail(state, "RN102", "unterminated string literal", quoteStart, 1);
}

/** Raw string `r"…"` / `r#"…"#…`: no escapes; closes at `"` plus `hashes` `#`s. */
function scanRawString(state: ScanState, openIndex: number, quoteStart: number, hashes: number): void {
  const { source, length } = state;
  let pos = quoteStart + 1;
  while (pos < length) {
    if (source.charCodeAt(pos) === 0x22) {
      let matched = 0;
      while (matched < hashes && source.charCodeAt(pos + 1 + matched) === 0x23) matched += 1;
      if (matched === hashes) {
        state.pos = pos + 1 + hashes;
        return;
      }
    }
    pos += 1;
  }
  fail(state, "RN102", "unterminated raw string literal", openIndex, 1);
}

/**
 * A `'` is a char literal only when provably so: `'\…` (escape) or `'x'`
 * (single unit then the closing quote). Anything else — `'static`, `'a>`,
 * a loop label — is a lifetime: consume exactly the `'` and continue, so
 * no following comment is ever swallowed as string interior.
 */
function scanQuote(state: ScanState): void {
  const { source, length } = state;
  const start = state.pos;
  const next = start + 1 < length ? source.charCodeAt(start + 1) : -1;
  if (next === 0x5c) {
    let pos = start + 2;
    if (pos < length) pos += 1; // the escaped unit
    while (pos < length && source.charCodeAt(pos) !== 0x27 && source.charCodeAt(pos) !== 0x0a) pos += 1;
    state.pos = pos < length && source.charCodeAt(pos) === 0x27 ? pos + 1 : pos;
    return;
  }
  if (next !== -1 && start + 2 < length && source.charCodeAt(start + 2) === 0x27) {
    state.pos = start + 3;
    return;
  }
  state.pos = start + 1;
}

function scanRustCode(state: ScanState): void {
  const { source, length } = state;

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
      state.pos += 1;
      continue;
    }

    if (ch === 0x22) {
      scanString(state, state.pos);
      continue;
    }

    if (ch === 0x27) {
      scanQuote(state);
      continue;
    }

    if (isWordChar(ch)) {
      const start = state.pos;
      state.pos += 1;
      while (state.pos < length && isWordChar(source.charCodeAt(state.pos))) state.pos += 1;
      const word = source.slice(start, state.pos);
      const after = state.pos < length ? source.charCodeAt(state.pos) : -1;
      if (RAW_PREFIXES.has(word) && (after === 0x22 || after === 0x23)) {
        let hashes = 0;
        while (state.pos + hashes < length && source.charCodeAt(state.pos + hashes) === 0x23) hashes += 1;
        const quoteStart = state.pos + hashes;
        if (quoteStart < length && source.charCodeAt(quoteStart) === 0x22) {
          scanRawString(state, start, quoteStart, hashes);
        }
        // No `"` past the hash run: a raw identifier (`r#match`) — the `#`s
        // and the identifier are ordinary code, scanned on later iterations.
        continue;
      }
      if (PLAIN_PREFIXES.has(word) && after === 0x22) {
        scanString(state, state.pos);
      }
      continue;
    }

    state.pos += 1;
  }
}

// ─── Decoration (per-line invariant §3.1.3, mirrored from ts-js) ─────────────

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
  return { hostStartByte: state.toByte(start), hostEndByte: state.toByte(end), prefixBytes, contentText, suffixBytes };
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

/** `//` plus one optional doc marker (`/` or `!`) plus one optional space. */
function lineCommentPrefixLength(text: string): number {
  let len = 2;
  const marker = text.charCodeAt(2);
  if (marker === 0x2f || marker === 0x21) len = 3;
  if (text.charCodeAt(len) === 0x20) len += 1;
  return len;
}

function buildProseLines(state: ScanState, raw: RawComment): ProseLine[] {
  const { source } = state;
  const segments = segmentsOf(source, raw.start, raw.end);

  if (raw.kind === "line") {
    const [s, e] = segments[0]!;
    const text = source.slice(s, e);
    const prefixLen = lineCommentPrefixLength(text);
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
 * spans (same law as ts-js).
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

// ─── Region assembly (H1 total partition) ─────────────────────────────────────

function buildRegions(state: ScanState): HostRegion[] {
  const regions: { kind: RegionKind; startByte: number; endByte: number }[] = [];
  let cursor = 0;
  for (const comment of state.comments) {
    if (comment.start > cursor) {
      regions.push({ kind: "opaque", startByte: state.toByte(cursor), endByte: state.toByte(comment.start) });
    }
    regions.push({ kind: "prose", startByte: state.toByte(comment.start), endByte: state.toByte(comment.end) });
    cursor = comment.end;
  }
  if (cursor < state.length) {
    regions.push({ kind: "opaque", startByte: state.toByte(cursor), endByte: state.toByte(state.length) });
  }
  return regions;
}

// ─── Entry point ───────────────────────────────────────────────────────────────

function scanRustSource(source: string, documentId: DocumentId): ScanOutcome {
  const state: ScanState = {
    source,
    length: source.length,
    documentId,
    toByte: byteMapper(source),
    pos: 0,
    comments: [],
  };

  try {
    // A shebang is `#!` NOT followed by `[` (Reference §input-format):
    // `#![inner_attribute]` scans as code.
    if (source.startsWith("#!") && source.charCodeAt(2) !== 0x5b) {
      const newline = source.indexOf("\n");
      state.pos = newline === -1 ? state.length : newline;
    }
    scanRustCode(state);
  } catch (error) {
    if (error instanceof ScanFailure) return { ok: false, diagnostics: [error.diagnostic] };
    throw error;
  }

  return { ok: true, regions: buildRegions(state), blocks: buildBlocks(state) };
}

export const rustProfile: CodeProfile = {
  name: "rust",
  scan: scanRustSource,
};
