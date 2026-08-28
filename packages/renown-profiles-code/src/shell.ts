/**
 * `@soverain/renown-profiles-code` — the shell (`.sh`) host scanner.
 *
 * Track M4 of plans/dogfooding-closure_20260828.rn: ADR-0030 names `.sh` in
 * scope for renown comments, and checkpoints/svrn-demo.sh alone carries 8 of
 * the 13 hand-authored sequences no profile could previously see. Shared
 * shapes are owned by `ts-js.ts` and imported here, exactly as `rust.ts`/
 * `python.ts` do; the §3.0 wrapper engine in `host.ts` is reused unchanged —
 * this module only classifies bytes.
 *
 * {<Prose is `#` comments (the `#!` shebang line excluded, matching every
 * sibling profile) PLUS two literal-text payload kinds bash itself treats as
 * non-expanding: single-quoted strings (`'…'`, no escapes, closed only by
 * the very next `'`) and heredoc bodies whose delimiter is quoted or
 * backslash-escaped (`<<'EOF'`, `<<"EOF"`, `<<\EOF` — bash disables ALL
 * expansion inside such a body). Double-quoted strings (`"…"`) and
 * bare-delimiter heredocs (`<<EOF`) stay opaque: both can carry
 * `$(...)`/backtick/variable expansion, so their content is composed at
 * runtime rather than authored as static text, and the conservative (H11)
 * choice already used by every sibling profile is to never expose composed
 * content as prose. This is why checkpoints/svrn-demo.sh's sequences are
 * visible at all — every one of its 8 lives inside a `<<'RN'`-style heredoc
 * body or a single-quoted argument, never behind a `#`. ^decision ^contract>}
 *
 * {<A `#` starts a comment only when the byte immediately before it is
 * absent (start of file) or a shell word-boundary (space, tab, CR, LF, or
 * one of `; & | ( )`) — otherwise it is left as an ordinary opaque byte.
 * This is load-bearing: `${var#pattern}`, `${var##pattern}`, and `$#` all
 * place a `#` directly after a word character, and none of them is a comment.
 * Comment and string scanning are also mutually quote-aware, so a `#`
 * inside a string never opens a comment and a `'`/`"` inside a real comment
 * is never mistaken for a string opener that would swallow the lines that
 * follow. A bare backslash outside any quote escapes the very next byte
 * (`\#`, `\'`, `\"` never open anything). ^hazard ^why>}
 *
 * {<Scope, honestly bounded, not hidden: heredocs are matched by a
 * simplified rule (optional `-`, then a quoted/escaped/bare delimiter word,
 * closed by a line that equals the delimiter exactly, with leading tabs
 * stripped from the CLOSING line only, and only when `-` was given) — it
 * does not strip leading tabs from BODY content under `<<-`, does not
 * handle a delimiter containing shell metacharacters, and a
 * backslash-newline line-continuation immediately before a heredoc's own
 * newline is not specially honored. Multiple heredocs queued on one line
 * are consumed in the order bash itself would use, but deeply nested or
 * heredoc-inside-command-substitution shapes are not exercised. A `<<<`
 * here-string is recognized and never mistaken for `<<`. Every one of these
 * is a false-negative (hide-as-opaque) risk only, never a code-as-prose
 * exposure — the H11 direction this package always chooses. ^decision
 * ^limitation>}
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

function isHorizontalSpace(code: number): boolean {
  return code === 0x20 || code === 0x09;
}

/** Shell word-boundary bytes: `#` opens a comment only just past one of these, or at file start (§ header, "why"). */
function isWordBoundaryByte(code: number): boolean {
  return (
    code === 0x20 ||
    code === 0x09 ||
    code === 0x0a ||
    code === 0x0d ||
    code === 0x3b /* ; */ ||
    code === 0x26 /* & */ ||
    code === 0x7c /* | */ ||
    code === 0x28 /* ( */ ||
    code === 0x29 /* ) */
  );
}

// ─── Raw prose atoms found during the modal scan ──────────────────────────────

type AtomKind = "comment" | "squote" | "heredoc";

interface ProseAtom {
  readonly kind: AtomKind;
  readonly start: number;
  readonly end: number;
}

interface PendingHeredoc {
  readonly delimiter: string;
  /** Quoted or backslash-escaped delimiter ⇒ no expansion ⇒ prose-eligible (§ header). */
  readonly literal: boolean;
  readonly allowLeadingTabs: boolean;
  readonly introducerStart: number;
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
  readonly atoms: ProseAtom[];
  readonly pendingHeredocs: PendingHeredoc[];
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

function scanComment(state: ScanState): void {
  const { source, length } = state;
  const start = state.pos;
  state.pos += 1;
  while (state.pos < length && source.charCodeAt(state.pos) !== 0x0a) state.pos += 1;
  state.atoms.push({ kind: "comment", start, end: state.pos });
}

/** Bash single quotes: no escapes at all — the very next `'` closes, full stop, no matter what precedes it. */
function scanSingleQuoted(state: ScanState): void {
  const { source, length } = state;
  const start = state.pos;
  state.pos += 1;
  while (state.pos < length) {
    if (source.charCodeAt(state.pos) === 0x27) {
      state.pos += 1;
      state.atoms.push({ kind: "squote", start, end: state.pos });
      return;
    }
    state.pos += 1;
  }
  fail(state, "RN102", "unterminated single-quoted string", start, 1);
}

/** Bash double quotes: `\` escapes the next byte (a safe over-approximation of the POSIX rule); opaque, never prose. */
function scanDoubleQuoted(state: ScanState): void {
  const { source, length } = state;
  const start = state.pos;
  state.pos += 1;
  while (state.pos < length) {
    const ch = source.charCodeAt(state.pos);
    if (ch === 0x5c) {
      state.pos += Math.min(2, length - state.pos);
      continue;
    }
    if (ch === 0x22) {
      state.pos += 1;
      return;
    }
    state.pos += 1;
  }
  fail(state, "RN102", "unterminated double-quoted string", start, 1);
}

// ─── Heredoc introducer + body ─────────────────────────────────────────────────

function readQuotedWord(state: ScanState, quote: number): string {
  const { source, length } = state;
  const quoteAt = state.pos;
  state.pos += 1;
  const start = state.pos;
  while (state.pos < length && source.charCodeAt(state.pos) !== quote) {
    if (quote === 0x22 && source.charCodeAt(state.pos) === 0x5c) state.pos += 1;
    state.pos += 1;
  }
  if (state.pos >= length) fail(state, "RN102", "unterminated heredoc delimiter quote", quoteAt, 1);
  const word = source.slice(start, state.pos);
  state.pos += 1;
  return word;
}

/** A bare word may itself carry backslash escapes (`<<\EOF`); any escape disables expansion just like quoting does. */
function readHeredocDelimiter(state: ScanState): { readonly delimiter: string; readonly literal: boolean } {
  const { source, length } = state;
  const ch = state.pos < length ? source.charCodeAt(state.pos) : -1;
  if (ch === 0x27) return { delimiter: readQuotedWord(state, 0x27), literal: true };
  if (ch === 0x22) return { delimiter: readQuotedWord(state, 0x22), literal: true };

  let word = "";
  let literal = false;
  while (state.pos < length) {
    const c = source.charCodeAt(state.pos);
    if (c === 0x5c && state.pos + 1 < length) {
      word += source[state.pos + 1];
      state.pos += 2;
      literal = true;
      continue;
    }
    if (isWordChar(c)) {
      word += source[state.pos];
      state.pos += 1;
      continue;
    }
    break;
  }
  return { delimiter: word, literal };
}

/** `<<` already consumed by the caller: parses an optional `-`, whitespace, and the delimiter word. */
function parseHeredocIntroducer(state: ScanState, introducerStart: number): void {
  const { source, length } = state;
  let allowLeadingTabs = false;
  if (state.pos < length && source.charCodeAt(state.pos) === 0x2d) {
    allowLeadingTabs = true;
    state.pos += 1;
  }
  while (state.pos < length && isHorizontalSpace(source.charCodeAt(state.pos))) state.pos += 1;
  const { delimiter, literal } = readHeredocDelimiter(state);
  state.pendingHeredocs.push({ delimiter, literal, allowLeadingTabs, introducerStart });
}

/**
 * Consumes every heredoc body queued on the line that just ended, in the
 * order their introducers were seen (bash's own order) — each body is the
 * span up to (excluding) the first following line that equals its delimiter
 * exactly (leading tabs stripped from that closing line first, only for a
 * `<<-` introducer). A literal-delimiter heredoc's body becomes one prose
 * atom; a bare-delimiter heredoc's body is left opaque (§ header). An
 * unmatched delimiter before EOF is RN102, pinned to the `<<` that opened it
 * (H9) — resyncing on a guess could emit program bytes as prose.
 */
function consumePendingHeredocs(state: ScanState): void {
  const { source, length } = state;
  const queue = state.pendingHeredocs.splice(0, state.pendingHeredocs.length);
  for (const heredoc of queue) {
    const bodyStart = state.pos;
    let cursor = state.pos;
    let matched = false;
    while (cursor <= length) {
      const newline = source.indexOf("\n", cursor);
      const lineEnd = newline === -1 ? length : newline;
      const rawLine = source.slice(cursor, lineEnd);
      const compareLine = heredoc.allowLeadingTabs ? rawLine.replace(/^\t+/, "") : rawLine;
      if (compareLine === heredoc.delimiter) {
        // `cursor` sits one byte past the last body line's own newline (the
        // convention every other atom kind avoids: a comment's span always
        // ends AT its terminating byte, never past it). Trimming that one
        // byte keeps the span's last byte real content, so `segmentsOf`
        // never manufactures a phantom trailing empty line.
        if (bodyStart < cursor && heredoc.literal) {
          state.atoms.push({ kind: "heredoc", start: bodyStart, end: cursor - 1 });
        }
        state.pos = lineEnd < length ? lineEnd + 1 : length;
        matched = true;
        break;
      }
      if (newline === -1) break;
      cursor = newline + 1;
    }
    if (!matched) fail(state, "RN102", "unterminated heredoc", heredoc.introducerStart, 2);
  }
}

// ─── Top-level modal scan ──────────────────────────────────────────────────────

function scanShellCode(state: ScanState): void {
  const { source, length } = state;

  while (state.pos < length) {
    const ch = source.charCodeAt(state.pos);

    if (ch === 0x0a) {
      state.pos += 1;
      if (state.pendingHeredocs.length > 0) consumePendingHeredocs(state);
      continue;
    }

    // A backslash outside any quote escapes the very next byte: `\#`, `\'`,
    // `\"`, and `\<` never open anything (§ header, "why").
    if (ch === 0x5c) {
      state.pos += Math.min(2, length - state.pos);
      continue;
    }

    if (ch === 0x23) {
      const before = state.pos > 0 ? source.charCodeAt(state.pos - 1) : 0x0a;
      if (isWordBoundaryByte(before)) {
        scanComment(state);
        continue;
      }
      state.pos += 1;
      continue;
    }

    if (ch === 0x27) {
      scanSingleQuoted(state);
      continue;
    }

    if (ch === 0x22) {
      scanDoubleQuoted(state);
      continue;
    }

    if (ch === 0x3c) {
      const next = state.pos + 1 < length ? source.charCodeAt(state.pos + 1) : -1;
      if (next === 0x3c) {
        const introducerStart = state.pos;
        const third = state.pos + 2 < length ? source.charCodeAt(state.pos + 2) : -1;
        state.pos += 2;
        if (third === 0x3c) {
          // `<<<` here-string: takes one following word inline, no body span.
          state.pos += 1;
          continue;
        }
        parseHeredocIntroducer(state, introducerStart);
        continue;
      }
      state.pos += 1;
      continue;
    }

    state.pos += 1;
  }

  // A heredoc introduced on a final, newline-less line has no body at all.
  if (state.pendingHeredocs.length > 0) consumePendingHeredocs(state);
}

// ─── Decoration (per-line invariant §3.1.3) ───────────────────────────────────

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

/** `#` plus one optional space, matching python.ts/rust.ts's line-comment decoration. */
function buildCommentLine(state: ScanState, atom: ProseAtom): ProseLine {
  const { source } = state;
  const text = source.slice(atom.start, atom.end);
  const prefixLen = text.charCodeAt(1) === 0x20 ? 2 : 1;
  return makeLine(state, atom.start, atom.end, text.slice(0, prefixLen), text.slice(prefixLen), "");
}

/**
 * Single-quoted strings: the opening/closing `'` are the only decoration.
 * Interior lines of a multi-line literal get none — string content is exact
 * data, not a comment gutter worth guessing at.
 */
function buildSquoteLines(state: ScanState, atom: ProseAtom): ProseLine[] {
  const { source } = state;
  const segments = segmentsOf(source, atom.start, atom.end);

  if (segments.length === 1) {
    const [s, e] = segments[0]!;
    const text = source.slice(s, e);
    return [makeLine(state, s, e, text.slice(0, 1), text.slice(1, text.length - 1), text.slice(-1))];
  }

  const lines: ProseLine[] = [];
  {
    const [s, e] = segments[0]!;
    const text = source.slice(s, e);
    lines.push(makeLine(state, s, e, text.slice(0, 1), text.slice(1), ""));
  }
  for (let i = 1; i < segments.length - 1; i++) {
    const [s, e] = segments[i]!;
    lines.push(makeLine(state, s, e, "", source.slice(s, e), ""));
  }
  {
    const [s, e] = segments[segments.length - 1]!;
    const text = source.slice(s, e);
    lines.push(makeLine(state, s, e, "", text.slice(0, text.length - 1), text.slice(-1)));
  }
  return lines;
}

/** Heredoc bodies carry no comment marker at all: every physical line is content, undecorated. */
function buildHeredocLines(state: ScanState, atom: ProseAtom): ProseLine[] {
  const { source } = state;
  return segmentsOf(source, atom.start, atom.end).map(([s, e]) => makeLine(state, s, e, "", source.slice(s, e), ""));
}

/**
 * H3: consecutive `#` comments separated only by whitespace form one block;
 * a single-quoted string or a heredoc body is always its own block,
 * regardless of the physical lines it spans or what sits next to it (same
 * law rust.ts applies to block comments).
 */
function buildBlocks(state: ScanState): ProseBlock[] {
  const { source } = state;
  const atoms = [...state.atoms].sort((a, b) => a.start - b.start);
  const blocks: ProseBlock[] = [];
  let pending: ProseAtom[] | null = null;

  const flushPending = (): void => {
    if (pending === null) return;
    blocks.push({ lines: pending.map((atom) => buildCommentLine(state, atom)) });
    pending = null;
  };

  for (const atom of atoms) {
    if (atom.kind !== "comment") {
      flushPending();
      blocks.push({ lines: atom.kind === "squote" ? buildSquoteLines(state, atom) : buildHeredocLines(state, atom) });
      continue;
    }
    if (pending === null) {
      pending = [atom];
      continue;
    }
    const prev = pending[pending.length - 1]!;
    const between = source.slice(prev.end, atom.start);
    if (/^\s*$/.test(between)) {
      pending.push(atom);
    } else {
      flushPending();
      pending = [atom];
    }
  }
  flushPending();

  return blocks;
}

// ─── Region assembly (H1 total partition) ─────────────────────────────────────

function buildRegions(state: ScanState): HostRegion[] {
  const atoms = [...state.atoms].sort((a, b) => a.start - b.start);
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

function scanShellSource(source: string, documentId: DocumentId): ScanOutcome {
  const state: ScanState = {
    source,
    length: source.length,
    documentId,
    toByte: byteMapper(source),
    pos: 0,
    atoms: [],
    pendingHeredocs: [],
  };

  try {
    // The leading `#!` line is a shebang (opaque), excluded from comment
    // classification exactly as every sibling profile excludes it.
    if (source.startsWith("#!")) {
      const newline = source.indexOf("\n");
      state.pos = newline === -1 ? state.length : newline;
    }
    scanShellCode(state);
  } catch (error) {
    if (error instanceof ScanFailure) return { ok: false, diagnostics: [error.diagnostic] };
    throw error;
  }

  return { ok: true, regions: buildRegions(state), blocks: buildBlocks(state) };
}

export const shellProfile: CodeProfile = {
  name: "shell",
  scan: scanShellSource,
};
