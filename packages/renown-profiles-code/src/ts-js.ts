/**
 * `@soverain/renown-profiles-code` — the TypeScript/JavaScript host scanner.
 *
 * Contract: specs/contracts/r1-interfaces.rn §3.1 (scanner pins), §3.3 (the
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
 * the one genuinely parser-ambiguous context (r1 §3.1.2 table). There the
 * scanner first PROVES it may come back: since ECMA regex literals cannot
 * contain a raw newline, every reading of that `/` resumes code somewhere on
 * the same line, and unless no such reading leaves a construct open at the
 * newline the scan fails loudly instead of resyncing on a guess
 * (`tailProvablyLineClosed`). Given the proof it opens a *division-ambiguity
 * window* to the end of that line: lexing continues in full — strings,
 * templates, regexes and comments are all tracked to their terminators — but
 * prose emission is suppressed, so every byte of the window, comments
 * included, is opaque and no misread regex interior can reach a comment
 * branch. Anything else ⇒ regex start. `//` and `/*` are unambiguous and
 * always open comments regardless of context, except inside an open window.
 * Comments are trivia and leave the prev-significant token alone; a line
 * terminator — including one inside a block comment — resets it, since ASI
 * may have ended the statement and the previous line's value context must not
 * decide this line's `/`, and a line terminator in code state also closes the
 * window opened on that line. An unterminated block comment, string, template
 * literal, or regex — and an ambiguous `/` whose tail cannot be proved
 * line-closed — fails the whole scan with one RN102 diagnostic pinned to the
 * opening construct.
 *
 * H11, stated with its actual conditions rather than universally. Uncertainty
 * may hide prose as opaque or fail loudly; a possible program byte is never
 * exposed as prose PROVIDED the input is a program the ECMA grammar accepts.
 * The guarantee rests on the prev-significant-token rule resolving each `/`
 * into a bucket the scanner then handles conservatively: `)`/`]` is the
 * ambiguous one and is covered by the window above, while every word-run not
 * in the small regex-context allow-list falls into the value bucket, where a
 * `/` is read as division outright. In a conforming program a regex literal
 * cannot follow such a word on the same line (the words that may precede one —
 * `return`, `case`, `typeof`, `of`, … — are allow-listed), so the value
 * bucket is safe there. On input the grammar rejects it is not: in
 * `debugger/m[i] return` followed by a `/*}*` + `/` comment, the misread `/`
 * leaves that later comment opener standing in what a conforming reading
 * calls regex interior, and those bytes are emitted as prose — a
 * `grammar-rejected-residue` divergence (ADR-0009), reachable only because no
 * conforming parse of that token sequence exists in the first place. That
 * residue is published in conformance/fixtures/renown-profiles/divergences-ts-js.json,
 * the law for what this scanner may diverge on (§3.1.6, three sanctioned
 * directions: prose-hidden-as-opaque, loud-failure, grammar-rejected-residue);
 * the differential oracle in conformance/renown-profiles/ holds the rest of
 * the claim to a `ts.createSourceFile` trivia reference.
 *
 * Pure module: no IO of any kind. Scans are pure functions of
 * (source, documentId) (§5.4.5).
 */
import type { DocumentId, HostRegion, RegionKind, RenownDiagnostic, RnCode, SourceSpan } from "@soverain/renown-core";

// ─── §3.3 shared shapes (owned here) ──────────────────────────────────────────

export type CodeProfileName = "ts-js" | "python" | "rust" | "shell";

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
 * ECMA-262 LineTerminator set (§12.3/§12.4): LF (0x0a), CR (0x0d), LS
 * (U+2028) and PS (U+2029) — line comments end here, ASI's prev-significant
 * reset fires here, and a division-ambiguity window closes here, exactly as
 * they do at LF today (iteration 5). LS/PS are single UTF-16 code units (3
 * UTF-8 bytes each), so `charCodeAt` compares them directly; `toByte` already
 * accounts for the width. Separate concern, untouched: `lineNumberAt` counts
 * `\n` only, per m1 §1.9's line-numbering law for diagnostics positions.
 */
function isLineTerminatorCode(code: number): boolean {
  return code === 0x0a || code === 0x0d || code === 0x2028 || code === 0x2029;
}

/** First line-terminator position at or after `from`, or -1 if none. */
function indexOfLineTerminator(source: string, from: number): number {
  for (let i = from; i < source.length; i++) {
    if (isLineTerminatorCode(source.charCodeAt(i))) return i;
  }
  return -1;
}

/** Whether [start, end) contains any line terminator (LF/CR/LS/PS). */
function containsLineTerminator(source: string, start: number, end: number): boolean {
  for (let i = start; i < end; i++) {
    if (isLineTerminatorCode(source.charCodeAt(i))) return true;
  }
  return false;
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
  /**
   * The `scanCode` level at which a division-ambiguity window is currently
   * open (0 = file body, +1 per `${…}` interpolation), or null when none is.
   * While a window is open every byte is opaque — comments reached inside it
   * are consumed and tracked but never emitted as prose (§3.1.2, H11).
   */
  ambiguityLevel: number | null;
  /** Index of the `/` that opened the current window (RN102 pin site). */
  ambiguityStart: number;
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

/** True while a division-ambiguity window holds prose emission back (§3.1.2). */
function proseSuppressed(state: ScanState): boolean {
  return state.ambiguityLevel !== null;
}

/** Longest scanned tail for the proof below; beyond it, unprovable ⇒ loud. */
const MAX_PROVABLE_TAIL = 4096;

/**
 * One candidate reading of a window tail: read [from, eol) as code and report
 * whether it opens a construct that is STILL open at the newline — the only
 * thing that makes resuming code state on the next line unsound.
 *
 * `level` seeds the frames the scanner already holds (each interpolation level
 * is a template plus its `${`), so a `}` or a backtick in the tail that closes
 * one of THOSE is a close, not an open, and only frames pushed inside the
 * suffix (those above the low-water mark) count as left open. Templates and
 * their interpolations are the only frames that matter: they are what may
 * legally contain a raw newline. An unclosed `{` is not danger, an unclosed
 * quote is not either (a string cannot span a line break — the line
 * continuation case is handled once, by the caller), while a `/*` whose
 * closer lies past the newline is danger outright. Comment openers are
 * deliberately NOT honored: under this candidate's reading the regex ended at
 * `from`, so `//` bytes are code, and a hidden opener must be reported.
 */
function suffixLeavesConstructOpen(source: string, from: number, eol: number, level: number): boolean {
  const frames: ("template" | "interp" | "brace")[] = [];
  for (let i = 0; i < level; i++) frames.push("template", "interp");
  let low = frames.length;
  let i = from;
  const sink = (): void => {
    frames.pop();
    low = Math.min(low, frames.length);
  };

  while (i < eol) {
    const ch = source.charCodeAt(i);
    if (ch === 0x5c) {
      i += 2;
      continue;
    }
    const top = frames[frames.length - 1];
    if (top === "template") {
      if (ch === 0x60) {
        sink();
        i += 1;
        continue;
      }
      if (ch === 0x24 && i + 1 < eol && source.charCodeAt(i + 1) === 0x7b) {
        frames.push("interp");
        i += 2;
        continue;
      }
      i += 1;
      continue;
    }
    if (ch === 0x60) {
      frames.push("template");
      i += 1;
      continue;
    }
    if (ch === 0x7b) {
      frames.push("brace");
      i += 1;
      continue;
    }
    if (ch === 0x7d) {
      if (top === "brace" || top === "interp") sink();
      i += 1;
      continue;
    }
    if (ch === 0x22 || ch === 0x27) {
      i += 1;
      while (i < eol) {
        const inner = source.charCodeAt(i);
        if (inner === 0x5c) {
          i += 2;
          continue;
        }
        i += 1;
        if (inner === ch) break;
      }
      continue;
    }
    if (ch === 0x2f && i + 1 < eol && source.charCodeAt(i + 1) === 0x2a) {
      const close = source.indexOf("*/", i + 2);
      if (close === -1 || close + 2 > eol) return true;
      i = close + 2;
      continue;
    }
    i += 1;
  }

  for (let f = low; f < frames.length; f++) if (frames[f] !== "brace") return true;
  return false;
}

/**
 * The precondition iteration 3's end-of-line rule never checked: may the
 * scanner resume code state on the next line at all?
 *
 * Every reading of an ambiguous `/` either takes it as division — code
 * resumes right after it — or as a regex, and since ECMA regex literals
 * cannot contain a raw newline that regex must close at some later `/` on
 * this line, with code resuming right after THAT (flags are word characters
 * and open nothing). So the candidate resume points are exactly the positions
 * after each `/` in the tail, and the tail is provably line-closed when no
 * candidate leaves a construct open at the newline. Plus one whole-tail test:
 * a trailing `\` is a line continuation, the one way a string can reach the
 * next line.
 *
 * The common tail — no backtick, no `/*` — cannot open anything that spans a
 * line and is accepted in one pass; that is what keeps trailing comments like
 * ``// division after `]` `` (matched quotes) and the frozen goldens still.
 * Anything unprovable (including a pathologically long line, which would make
 * the per-candidate scan quadratic) is refused loudly instead.
 */
function tailProvablyLineClosed(source: string, start: number, eol: number, level: number): boolean {
  let backslashes = 0;
  for (let i = eol - 1; i >= start && source.charCodeAt(i) === 0x5c; i--) backslashes += 1;
  if (backslashes % 2 === 1) return false;

  let risky = false;
  for (let i = start; i < eol && !risky; i++) {
    const ch = source.charCodeAt(i);
    risky = ch === 0x60 || (ch === 0x2f && i + 1 < eol && source.charCodeAt(i + 1) === 0x2a);
  }
  if (!risky) return true;
  if (eol - start > MAX_PROVABLE_TAIL) return false;

  for (let i = start; i < eol; i++) {
    if (source.charCodeAt(i) !== 0x2f) continue;
    if (suffixLeavesConstructOpen(source, i + 1, eol, level)) return false;
  }
  return true;
}

/** RN102 rather than resume code state after an unverifiable window tail. */
function failUnlexableTail(state: ScanState): never {
  return fail(
    state,
    "RN102",
    "ambiguous division tail hides a possible line-crossing construct",
    state.ambiguityStart,
    1,
  );
}

/**
 * A construct that OPENS inside an ambiguity window and carries the scan
 * across a line break is a bet on the division reading that cannot be
 * checked: under the competing regex reading these bytes are ordinary code
 * after a regex that ended at the newline, so a different construct may be
 * the one still open, and the two readings resume in different states. The
 * window's whole point is that it may not resync on a guess (r1 §3.1.2), so
 * the scan fails loudly instead — the sanctioned direction. Constructs that
 * opened before the window (an enclosing template around an interpolation
 * that contains the ambiguous `/`) are the scanner's own verified state and
 * are exempt.
 */
function guardWindowLineCrossing(state: ScanState, start: number, end: number): void {
  if (!proseSuppressed(state) || start < state.ambiguityStart) return;
  if (containsLineTerminator(state.source, start, end)) failUnlexableTail(state);
}

function scanLineComment(state: ScanState): void {
  const { source, length } = state;
  const start = state.pos;
  state.pos += 2;
  while (state.pos < length && !isLineTerminatorCode(source.charCodeAt(state.pos))) state.pos += 1;
  const end = state.pos;
  // A comment is trivia: it does not itself decide the next `/`. The newline
  // that ends this one resets `lastSignificant` for ASI (see scanCode).
  // Inside an ambiguity window the bytes are consumed but stay opaque: this
  // `//` may be regex interior, and program text must never become prose.
  // (Openers hidden in the skipped tail were already ruled out when the
  // window opened — `tailProvablyLineClosed` reads these bytes as code.)
  if (proseSuppressed(state)) return;
  flushOpaque(state, start);
  state.comments.push({ kind: "line", start, end });
  state.regions.push({ kind: "prose", startByte: state.toByte(start), endByte: state.toByte(end) });
  state.opaqueStart = end;
}

function scanBlockComment(state: ScanState): void {
  const { source } = state;
  const start = state.pos;
  const closeIdx = source.indexOf("*/", start + 2);
  if (closeIdx === -1) fail(state, "RN102", "unterminated block comment", start, 2);
  const end = closeIdx + 2;
  state.pos = end;
  // Trivia (see scanLineComment) — but a line terminator inside a block
  // comment still counts for ASI, so only a multi-line one resets the
  // prev-significant token. Keeping the context across a same-line comment is
  // what stops `arr[i] /* c */ / 2` from being misread as a regex start.
  if (containsLineTerminator(source, start, end)) state.lastSignificant = "other";
  // Same suppression as the line-comment branch; the construct is tracked to
  // its closer, never handing control back mid-comment.
  if (proseSuppressed(state)) {
    guardWindowLineCrossing(state, start, end);
    return;
  }
  flushOpaque(state, start);
  state.comments.push({ kind: "block", start, end });
  state.regions.push({ kind: "prose", startByte: state.toByte(start), endByte: state.toByte(end) });
  state.opaqueStart = end;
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
      guardWindowLineCrossing(state, start, state.pos);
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
 * F1 safety fix, iteration 4 (r1 §3.1.2, H11): a `/` resolved as division is
 * only genuinely ambiguous — a possible misread regex start — when the
 * prev-significant token is `)` or `]`; identifier/number/postfix contexts
 * are unambiguous division per the same table and must not reach this rule.
 * In the ambiguous case, no bracket-triggered heuristic can structurally
 * distinguish a misread regex from real division (any in-body shape —
 * space-before-class, a class opening mid-body, or an escaped slash with no
 * class at all — defeats a rule keyed on what immediately follows the `/`).
 * Iteration 3 therefore widened opacity to the only sound bound: ECMA regex
 * literals cannot contain a raw newline, so every possible regex reading of
 * this `/` ends by end-of-line.
 *
 * Iteration 3 implemented that bound by SKIPPING to end-of-line without
 * lexing, which dropped the lexer state at the newline: a construct that
 * opens inside the skipped tail and legally crosses the line break (a
 * template literal, a line-continued string, a `/*` whose `*` + `/` closer is
 * further down) was never seen, so the next line resumed in code state
 * INSIDE that construct and its comment-lookalikes became prose one line
 * down — the F1 direction, reopened. Coming back on the next line is only
 * sound if NO reading of the tail can still be inside a construct there, so
 * iteration 4 checks exactly that (`tailProvablyLineClosed`) and refuses
 * loudly when it does not hold — the sanctioned alternative to a
 * mid-construct resync. `if (a) /re/ + \`` and `(b) / 'x\` (line-continued)
 * are refusals; `foo() / 3; // c` and ``arr[0] / arr[1]; // after `]` `` are
 * proved and resume.
 *
 * Given the proof the window only suppresses prose. `state.ambiguityLevel`
 * marks it open; scanning proceeds normally (strings, templates, regexes and
 * comments are all recognized and tracked to their terminators, so control is
 * never handed back mid-construct) while every byte it covers is classified
 * opaque, and an unterminated construct still fails loudly with RN102. The
 * window closes at the first newline reached in code state at the level that
 * opened it. This never exposes program text as prose (H11); its honest cost
 * is that a genuine trailing `// comment` on such a line is hidden as opaque
 * too, and that unprovable tails cost a whole-scan refusal.
 */
function enterDivisionAmbiguity(state: ScanState, level: number): void {
  if (state.ambiguityLevel === null) {
    const newline = indexOfLineTerminator(state.source, state.pos);
    const eol = newline === -1 ? state.length : newline;
    state.ambiguityStart = state.pos;
    if (!tailProvablyLineClosed(state.source, state.pos, eol, level)) failUnlexableTail(state);
    state.ambiguityLevel = level;
  } else {
    state.ambiguityLevel = Math.min(state.ambiguityLevel, level);
  }
  state.pos += 1;
  state.lastSignificant = "other";
}

function scanTemplate(state: ScanState, level: number): void {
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
      guardWindowLineCrossing(state, start, state.pos);
      state.lastSignificant = "value";
      return;
    }
    if (ch === 0x24 && state.pos + 1 < length && source.charCodeAt(state.pos + 1) === 0x7b) {
      state.pos += 2;
      scanCode(state, true, level + 1);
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
 *
 * `level`: the interpolation nesting depth (0 = file body). A division
 * ambiguity window records the level that opened it so that a newline inside
 * a deeper interpolation cannot close a window belonging to an outer line.
 */
function scanCode(state: ScanState, interp: boolean, level: number): void {
  const { source, length } = state;
  let depth = 0;

  while (state.pos < length) {
    const ch = source.charCodeAt(state.pos);

    if (isLineTerminatorCode(ch)) {
      // A line terminator (LF, CR, LS, PS — ECMA §12.3/§12.4) ends the
      // division-ambiguity window (no regex reading of its `/` can reach past
      // it) and resets the prev-significant token: ASI may have ended the
      // statement here, so the previous line's value/close context must not
      // decide the next line's `/` (`debugger` ⏎ `/[//]x/.test(y)` is a
      // regex statement). CRLF resets twice — harmless, both idempotent.
      state.pos += 1;
      state.lastSignificant = "other";
      if (state.ambiguityLevel !== null && level <= state.ambiguityLevel) state.ambiguityLevel = null;
      continue;
    }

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
        enterDivisionAmbiguity(state, level);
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
      scanTemplate(state, level);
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
    ambiguityLevel: null,
    ambiguityStart: 0,
    opaqueStart: 0,
    regions: [],
    comments: [],
  };

  try {
    if (source.startsWith("#!")) {
      const newline = source.indexOf("\n");
      state.pos = newline === -1 ? state.length : newline;
    }
    scanCode(state, false, 0);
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
