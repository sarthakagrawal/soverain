/**
 * `@soverain/renown-core` — the parser: host partition → 3-tuple forest.
 *
 * Contract: specs/contracts/m1-interfaces.rn §1.3 (`parseDocument`,
 * `ParseOutcome`), §1.9 pins 2–7 (node identities, span extents, raw rag tuple
 * values, sequence value, scar repair, divergence adjudication) and §4.1
 * (RN001–RN008 with their pinned spans). Normative:
 * specs/normative/renown-spec-1.0.md §3.2–§3.4 (grammar, rules, worked
 * examples), §7.1 (core strip shares the scar repair), §9 (parsing);
 * specs/normative/renown-types-1.0.md §1, §6, §7; CONFLICTS.md #4 (the
 * published Markdown divergence is retained, not silently fixed).
 *
 * The parse is one deterministic pushdown over the prose stream (§9.2): a
 * stack of open sequences, a modal tag lexer with one character of lookahead,
 * and no backtracking. Malformed input yields no graph (§9.8) — `ok: false`
 * carries every diagnostic found up to the failure plus the failure itself.
 *
 * Pure module: no IO of any kind.
 */
import {
  canonicalDecimal,
  compareDecimal,
  type DocumentId,
  type RagId,
  type RagLexeme,
  type RenownDiagnostic,
  type RenownGraph,
  type RnCode,
  type Sequence,
  type SequenceId,
  type SequenceRecord,
  type SourceSpan,
} from "./types.js";
import type { HostProfile } from "./tokens.js";
import { isRagNameLetterCode, scanRagName } from "./name.js";
import { inspectRenownGrammarVersion, unsupportedRenownGrammarDiagnostic, type RenownGrammarVersion } from "./version.js";

// ─── Public surface (m1-interfaces §1.3) ─────────────────────────────────────

export interface ParseOptions {
  readonly documentId: DocumentId;
  readonly profile: HostProfile;
  /** Host wrappers use this after removing decoration from a declared source. */
  readonly grammarVersion?: RenownGrammarVersion;
}

export type ParseOutcome =
  | {
      readonly ok: true;
      readonly graph: RenownGraph;
      readonly grammarVersion: RenownGrammarVersion;
      readonly documentRootId: SequenceId;
      /** RNL01 only (§4.1). */
      readonly lints: readonly RenownDiagnostic[];
      /** {<Additive warnings consumed by `renown check`; absent when empty so prior result shapes stay byte-identical. ^contract ^warnings ^compatibility>} */
      readonly warnings?: readonly RenownDiagnostic[];
    }
  | { readonly ok: false; readonly diagnostics: readonly RenownDiagnostic[] };

// ─── Character classes ───────────────────────────────────────────────────────

const CH_TAB = 0x09;
const CH_LF = 0x0a;
const CH_CR = 0x0d;
const CH_SPACE = 0x20;
const CH_COMMA = 0x2c;
const CH_HYPHEN = 0x2d;
const CH_LT = 0x3c;
const CH_GT = 0x3e;
const CH_CARET = 0x5e;
const CH_BACKSLASH = 0x5c;
const CH_LBRACKET = 0x5b;
const CH_RBRACKET = 0x5d;
const CH_LPAREN = 0x28;
const CH_RPAREN = 0x29;
const CH_LBRACE = 0x7b;
const CH_RBRACE = 0x7d;

const NONE = -1;

function isDigit(code: number): boolean {
  return code >= 0x30 && code <= 0x39;
}

function isHorizontal(code: number): boolean {
  return code === CH_SPACE || code === CH_TAB;
}

function isSpace(code: number): boolean {
  return code === CH_SPACE || code === CH_TAB || code === CH_LF || code === CH_CR;
}

/** `integer ::= "0" | nonzero digit*` — the bare, unsigned modifier form. */
const BARE_INTEGER = /^(?:0|[1-9][0-9]*)$/;

const TRAILING_HORIZONTAL = /[ \t]+$/;
const AT_LINE_START = /(?:^|\n)[ \t]*$/;

// ─── Region kinds, flattened per character ───────────────────────────────────

const PROSE = 0;
const EXEMPT = 1;
const OPAQUE = 2;

// ─── UTF-8 byte offsets (spans are byte-addressed, §1.9.3) ───────────────────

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

// ─── Divergence scan (§1.9.7, CONFLICTS #4) ──────────────────────────────────

/** An indented code line: four spaces or a tab of leading indentation. */
const INDENTED_CODE = /^(?: {4}|\t)/;

/** §1.9.7(b), verbatim — such a line is not a fence opener, it stays prose. */
const CONTAINER_PREFIXED_FENCE =
  /^ {0,3}(?:(?:>|[-*+]|\d{1,9}[.)]) +)+ *(?:```|~~~)/;

const BACKTICK_FENCE_OPEN = /^ {0,3}(`{3,})[^`]*$/;
const TILDE_FENCE_OPEN = /^ {0,3}(~{3,})/;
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

/**
 * The 1-based line numbers of the published divergence set: indented code
 * blocks (a maximal run of lines indented by four spaces or a tab, immediately
 * preceded by a blank line) and container-prefixed fence lines. The host
 * profiles do NOT exempt these lines, so they reach the parser as live prose;
 * §1.9.7 makes reaching one with an open sequence an RN008 rejection, while a
 * digraph activated there with no open sequence takes ordinary strictness.
 *
 * The line machine mirrors the profile's own scan so the two agree on which
 * lines sit inside a plain fence (those are exempt, never divergence).
 */
function divergenceLines(lineTexts: readonly string[]): ReadonlySet<number> {
  const lines = new Set<number>();
  let fence: OpenFence | null = null;
  let indentedCode = false;
  // A document start behaves like a block boundary for indented code.
  let afterBlank = true;

  for (let index = 0; index < lineTexts.length; index++) {
    const text = lineTexts[index] as string;
    const number = index + 1;

    if (fence !== null) {
      if (closesFence(text, fence)) fence = null;
      afterBlank = false;
      continue;
    }

    if (text.trim().length === 0) {
      indentedCode = false;
      afterBlank = true;
      continue;
    }

    if (indentedCode) {
      if (INDENTED_CODE.test(text)) {
        lines.add(number);
        afterBlank = false;
        continue;
      }
      indentedCode = false;
    }

    if (afterBlank && INDENTED_CODE.test(text)) {
      indentedCode = true;
      lines.add(number);
      afterBlank = false;
      continue;
    }

    if (CONTAINER_PREFIXED_FENCE.test(text)) {
      lines.add(number);
      afterBlank = false;
      continue;
    }

    const opener = fenceOpener(text);
    if (opener !== null) fence = opener;
    afterBlank = false;
  }

  return lines;
}

const TABLE_DELIMITER = /^ {0,3}\|? *:?-+:? *(?:\| *:?-+:? *)+\|? *$/;

function hasTableCells(text: string): boolean {
  const first = text.indexOf("|");
  return first >= 0 && text.indexOf("|", first + 1) >= 0;
}

/**
 * {<RNL01 prices a transition between prose paragraphs, not the whitespace
 * required to attach a Markdown fence or table to its surrounding claim. A
 * structural blank is inside a plain fence or has a nearest nonblank neighbor
 * in a recognized fence or GFM-style table; ordinary paragraph blanks remain
 * visible to the lint unchanged. ^decision ^rnl01 ^markdown-boundary>}
 */
function structuralBoundaryLines(lineTexts: readonly string[]): ReadonlySet<number> {
  const fenced = new Set<number>();
  let fence: OpenFence | null = null;
  for (let index = 0; index < lineTexts.length; index++) {
    const text = lineTexts[index] as string;
    const number = index + 1;
    if (fence !== null) {
      fenced.add(number);
      if (closesFence(text, fence)) fence = null;
      continue;
    }
    const opener = fenceOpener(text);
    if (opener !== null) {
      fenced.add(number);
      fence = opener;
    }
  }

  const table = new Set<number>();
  for (let index = 1; index < lineTexts.length; index++) {
    const delimiter = lineTexts[index] as string;
    const header = lineTexts[index - 1] as string;
    if (!TABLE_DELIMITER.test(delimiter) || !hasTableCells(header)) continue;
    table.add(index);
    table.add(index + 1);
    for (let body = index + 1; body < lineTexts.length; body++) {
      if (!hasTableCells(lineTexts[body] as string)) break;
      table.add(body + 1);
    }
  }

  const boundaries = new Set<number>();
  for (let index = 0; index < lineTexts.length; index++) {
    if ((lineTexts[index] as string).trim().length !== 0) continue;
    const number = index + 1;
    if (fenced.has(number)) {
      boundaries.add(number);
      continue;
    }
    let before = index - 1;
    while (before >= 0 && (lineTexts[before] as string).trim().length === 0) before--;
    let after = index + 1;
    while (after < lineTexts.length && (lineTexts[after] as string).trim().length === 0) after++;
    if (fenced.has(before + 1) || fenced.has(after + 1) || table.has(before + 1) || table.has(after + 1)) {
      boundaries.add(number);
    }
  }
  return boundaries;
}

// ─── Parse-time node builders ────────────────────────────────────────────────

interface PendingSequence {
  readonly openChar: number;
  readonly openLine: number;
  readonly parent: number | null;
  closeEnd: number;
  closeLine: number;
  value: string;
  readonly rags: number[];
}

type RagTarget =
  | { readonly kind: "sequence"; readonly index: number }
  | { readonly kind: "rag"; readonly index: number };

interface PendingRag {
  readonly lexemeStart: number;
  readonly nameEnd: number;
  readonly lexemeEnd: number;
  readonly bareScalar: boolean;
  readonly metaRags: number[];
  target: RagTarget | null;
}

/** A tag token that could not be parsed as a complete token (§3.3 rule 11). */
interface TagFailure {
  readonly code: RnCode;
  readonly end: number;
}

interface TagNode {
  readonly index: number;
  readonly end: number;
}

interface TagList {
  readonly indices: readonly number[];
  readonly end: number;
}

function isFailure(value: TagFailure | { readonly end: number }): value is TagFailure {
  return "code" in value;
}

type ModifierScan =
  | { readonly kind: "none" }
  | { readonly kind: "some"; readonly end: number }
  | { readonly kind: "error"; readonly failure: TagFailure };

// ─── The parser ──────────────────────────────────────────────────────────────

export function parseDocument(source: string, options: ParseOptions): ParseOutcome {
  const { documentId, profile } = options;
  const grammarVersion = options.grammarVersion ?? inspectRenownGrammarVersion(source).grammarVersion;

  const unsupported = unsupportedRenownGrammarDiagnostic(source, documentId);
  if (unsupported !== null) return { ok: false, diagnostics: [unsupported] };

  // 1. Host partition first (§9.1).
  const partition = profile.partition(source, documentId);
  if (!partition.ok) return { ok: false, diagnostics: partition.diagnostics };

  const byteOffsets = buildByteOffsets(source);
  const charForByte = (byte: number): number => floorIndex(byteOffsets, byte);

  const regionAt = new Uint8Array(source.length);
  for (const region of partition.regions) {
    const code = region.kind === "exempt" ? EXEMPT : region.kind === "opaque" ? OPAQUE : PROSE;
    if (code === PROSE) continue;
    regionAt.fill(code, charForByte(region.startByte), charForByte(region.endByte));
  }

  const lineStarts: number[] = [0];
  for (let k = 0; k < source.length; k++) {
    if (source.charCodeAt(k) === CH_LF) lineStarts.push(k + 1);
  }
  const lineAt = (index: number): number => floorIndex(lineStarts, index) + 1;

  const lineTexts: string[] = [];
  for (let k = 0; k < lineStarts.length; k++) {
    const start = lineStarts[k] as number;
    if (start >= source.length && k > 0) break;
    const next = k + 1 < lineStarts.length ? (lineStarts[k + 1] as number) : source.length;
    let end = next;
    if (end > start && source.charCodeAt(end - 1) === CH_LF) end--;
    if (end > start && source.charCodeAt(end - 1) === CH_CR) end--;
    lineTexts.push(source.slice(start, end));
  }
  const divergence = divergenceLines(lineTexts);
  const structuralBoundaries = profile.name === "markdown" ? structuralBoundaryLines(lineTexts) : new Set<number>();
  const isBlankLine = (number: number): boolean => {
    const text = lineTexts[number - 1];
    return text !== undefined && text.trim().length === 0;
  };

  const spanOf = (startChar: number, endChar: number): SourceSpan => ({
    documentId,
    startByte: byteOffsets[startChar] as number,
    endByte: byteOffsets[endChar] as number,
    startLine: lineAt(startChar),
    endLine: lineAt(endChar > startChar ? endChar - 1 : startChar),
  });

  const diagnose = (code: RnCode, message: string, span: SourceSpan | null): RenownDiagnostic => ({
    code,
    severity: code === "RNL01" ? "lint" : code === "RNW01" ? "warning" : "error",
    message,
    span,
  });

  const diagnostics: RenownDiagnostic[] = [];
  const sequences: PendingSequence[] = [];
  const rags: PendingRag[] = [];
  const stack: number[] = [];

  /** The code point at `index`, or `NONE` outside the live prose stream. */
  const at = (index: number): number => {
    if (index < 0 || index >= source.length) return NONE;
    if (regionAt[index] !== PROSE) return NONE;
    return source.charCodeAt(index);
  };

  // ── Modal tag lexer (§3.2 grammar, §3.3 rules 1–6; D6) ────────────────────

  /**
   * Maximal-munch name lexing. A separator commits: `^a--b` fails as a
   * malformed name rather than ending the token at `a` (§3.3 rule 1, D4's
   * lookahead-commitment principle applied to name parts).
   */
  const scanName = (start: number): number | TagFailure => {
    const scanned = scanRagName(at, start, grammarVersion);
    return scanned.ok ? scanned.end : { code: "RN003", end: scanned.end };
  };

  /**
   * The D4 split: a syntactically unparseable payload is RN004, a well-formed
   * payload denoting the empty set is RN005 (§4.1).
   */
  const judgeBracketed = (
    lowerClosed: boolean,
    body: string,
    upperClosed: boolean,
  ): RnCode | null => {
    const parts = body.split(",");
    if (parts.length === 1) {
      // One character of lookahead already committed this to interval syntax;
      // the bare-paren scalar `(0.4)` is therefore a missing comma, not a scalar.
      if (!lowerClosed || !upperClosed) return "RN004";
      return canonicalDecimal(parts[0] as string) === null ? "RN004" : null;
    }
    if (parts.length !== 2) return "RN004";
    const lower = canonicalDecimal(parts[0] as string);
    const upper = canonicalDecimal(parts[1] as string);
    if (lower === null || upper === null) return "RN004";
    const order = compareDecimal(lower, upper);
    if (order > 0) return "RN005";
    // `[x,x]` is the scalar `[x]` (§3.3 rule 3); every other coincident pair
    // denotes the empty set.
    if (order === 0 && !(lowerClosed && upperClosed)) return "RN005";
    return null;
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

  const scanModifier = (start: number): ModifierScan => {
    const opener = at(start);

    if (isDigit(opener)) {
      let i = start;
      while (isDigit(at(i))) i++;
      if (!BARE_INTEGER.test(source.slice(start, i))) {
        return { kind: "error", failure: { code: "RN004", end: i } };
      }
      return { kind: "some", end: i };
    }

    if (opener === CH_LBRACKET || opener === CH_LPAREN) {
      if (opener === CH_LPAREN) {
        // One character of lookahead separates a meta-tree from an exclusive
        // interval (§3.2): a letter opens a tree, a digit or `-` an interval.
        const next = at(start + 1);
        if (!isDigit(next) && next !== CH_HYPHEN) return { kind: "none" };
      }
      const close = scanDelimited(start + 1, [CH_RBRACKET, CH_RPAREN]);
      if (close === NONE) return { kind: "error", failure: { code: "RN004", end: start + 1 } };
      const verdict = judgeBracketed(
        opener === CH_LBRACKET,
        source.slice(start + 1, close),
        at(close) === CH_RBRACKET,
      );
      if (verdict !== null) return { kind: "error", failure: { code: verdict, end: close + 1 } };
      return { kind: "some", end: close + 1 };
    }

    if (opener === CH_LBRACE) {
      const close = scanDelimited(start + 1, [CH_RBRACE]);
      if (close === NONE) return { kind: "error", failure: { code: "RN004", end: start + 1 } };
      const body = source.slice(start + 1, close);
      // `set ::= "{" real ( "," real )* "}"` — `{}` is outside the grammar.
      if (body.length === 0) return { kind: "error", failure: { code: "RN004", end: close + 1 } };
      for (const part of body.split(",")) {
        if (canonicalDecimal(part) === null) {
          return { kind: "error", failure: { code: "RN004", end: close + 1 } };
        }
      }
      return { kind: "some", end: close + 1 };
    }

    return { kind: "none" };
  };

  const scanTagList = (start: number): TagList | TagFailure => {
    const indices: number[] = [];
    let i = start;
    for (;;) {
      const node = scanTagNode(i);
      if (isFailure(node)) return node;
      indices.push(node.index);
      i = node.end;
      // At tree level a comma continues only when a valid name start follows
      // (§3.3 rules 4–5); otherwise it is prose the token stops before.
      if (at(i) === CH_COMMA && isRagNameLetterCode(at(i + 1), grammarVersion)) {
        i += 1;
        continue;
      }
      return { indices, end: i };
    }
  };

  const scanTagNode = (start: number): TagNode | TagFailure => {
    const nameEnd = scanName(start);
    if (typeof nameEnd !== "number") return nameEnd;

    const modifier = scanModifier(nameEnd);
    if (modifier.kind === "error") return modifier.failure;
    // §1.9.4: the tuple value is the as-written name+modifier lexeme, and
    // §1.9.3 gives it a span excluding `^`, commas, and meta-tree parentheses.
    const lexemeEnd = modifier.kind === "some" ? modifier.end : nameEnd;

    const metaRags: number[] = [];
    const index = rags.length;
    rags.push({
      lexemeStart: start,
      nameEnd,
      lexemeEnd,
      bareScalar: modifier.kind === "some" && isDigit(at(nameEnd)),
      metaRags,
      target: null,
    });

    let i = lexemeEnd;
    if (at(i) === CH_LPAREN) {
      if (!isRagNameLetterCode(at(i + 1), grammarVersion)) return { code: "RN007", end: i + 1 };
      const inner = scanTagList(i + 1);
      if (isFailure(inner)) return inner;
      if (at(inner.end) !== CH_RPAREN) return { code: "RN007", end: inner.end };
      for (const child of inner.indices) {
        metaRags.push(child);
        (rags[child] as PendingRag).target = { kind: "rag", index };
      }
      i = inner.end + 1;
    }

    return { index, end: i };
  };

  // ── Scar repair (§1.9.6; shared with `strip.ts`) ──────────────────────────

  /**
   * Removes the whitespace scar a tag token leaves behind and returns the
   * source position the scan resumes at. Runs are horizontal so author line
   * structure survives (§4.1).
   */
  const repairScar = (frame: PendingSequence, tokenEnd: number): number => {
    const value = frame.value;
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
      frame.value = value.replace(TRAILING_HORIZONTAL, "");
      return tokenEnd;
    }
    if (atStart) {
      let j = tokenEnd;
      while (j < source.length && isHorizontal(source.charCodeAt(j))) j++;
      return j;
    }
    if (followedByEnd) {
      frame.value = value.replace(TRAILING_HORIZONTAL, "");
      return tokenEnd;
    }
    return tokenEnd;
  };

  // ── One deterministic pushdown over the prose stream (§9.2) ───────────────

  const top = (): PendingSequence | null =>
    stack.length === 0 ? null : (sequences[stack[stack.length - 1] as number] as PendingSequence);

  const emit = (text: string): void => {
    const frame = top();
    if (frame !== null) frame.value += text;
  };

  const divergenceFailure = (line: number): ParseOutcome => {
    const start = lineStarts[line - 1] as number;
    const end = line < lineStarts.length ? (lineStarts[line] as number) : source.length;
    return {
      ok: false,
      diagnostics: [
        ...diagnostics,
        diagnose(
          "RN008",
          "an open sequence reaches a published-divergence code region",
          spanOf(start, end),
        ),
      ],
    };
  };

  let i = 0;
  let line = 1;
  // A tag token begins only at a prose-block start, after whitespace, or after
  // a sequence open (§3.3 rule 4).
  let atTokenBoundary = true;

  while (i < source.length) {
    const region = regionAt[i];
    const code = source.charCodeAt(i);

    if (code === CH_LF) {
      if (region !== OPAQUE) emit("\n");
      i++;
      line++;
      atTokenBoundary = true;
      // §1.9.7 / D2: an open span may not reach a divergence-region line.
      if (stack.length > 0 && divergence.has(line)) return divergenceFailure(line);
      continue;
    }

    if (region === OPAQUE) {
      i++;
      atTokenBoundary = false;
      continue;
    }

    if (region === EXEMPT) {
      // Exempt text is in-stream and inert: it joins the value literally and
      // creates no renown tokens (§3.3 rule 10).
      emit(source[i] as string);
      i++;
      atTokenBoundary = isSpace(code);
      continue;
    }

    if (code === CH_BACKSLASH) {
      if (source.startsWith("\\{<", i)) {
        emit("{<");
        i += 3;
        atTokenBoundary = false;
        continue;
      }
      if (source.startsWith("\\>}", i)) {
        emit(">}");
        i += 3;
        atTokenBoundary = false;
        continue;
      }
      if (source.startsWith("\\^", i)) {
        emit("^");
        i += 2;
        atTokenBoundary = false;
        continue;
      }
      emit("\\");
      i++;
      atTokenBoundary = false;
      continue;
    }

    if (code === CH_LBRACE && at(i + 1) === CH_LT) {
      sequences.push({
        openChar: i,
        openLine: line,
        parent: stack.length === 0 ? null : (stack[stack.length - 1] as number),
        closeEnd: NONE,
        closeLine: NONE,
        value: "",
        rags: [],
      });
      stack.push(sequences.length - 1);
      i += 2;
      atTokenBoundary = true;
      continue;
    }

    if (code === CH_GT && at(i + 1) === CH_RBRACE) {
      if (stack.length === 0) {
        diagnostics.push(diagnose("RN002", "`>}` closes no open sequence", spanOf(i, i + 2)));
        i += 2;
        atTokenBoundary = false;
        continue;
      }
      const frame = sequences[stack.pop() as number] as PendingSequence;
      frame.closeEnd = i + 2;
      frame.closeLine = line;
      // Nested text joins the containing sequence's value (§1.9.5).
      emit(frame.value);
      i += 2;
      atTokenBoundary = false;
      continue;
    }

    if (code === CH_CARET && atTokenBoundary && stack.length > 0) {
      const mark = rags.length;
      const parsed = scanTagList(i + 1);
      if (isFailure(parsed)) {
        rags.length = mark;
        diagnostics.push(
          diagnose(parsed.code, "malformed tag token", spanOf(i, Math.max(parsed.end, i + 1))),
        );
        // Renown never repairs a malformed annotation into a different valid
        // one (§3.3 rule 11); the scan resumes as prose past the caret.
        i += 1;
        atTokenBoundary = false;
        continue;
      }
      const frame = top() as PendingSequence;
      const frameIndex = stack[stack.length - 1] as number;
      for (const child of parsed.indices) {
        (rags[child] as PendingRag).target = { kind: "sequence", index: frameIndex };
        frame.rags.push(child);
      }
      i = repairScar(frame, parsed.end);
      atTokenBoundary = true;
      continue;
    }

    emit(source[i] as string);
    i++;
    atTokenBoundary = isSpace(code);
  }

  // An active `{<` must eventually close; report at end of prose stream with
  // the open stack, spanned at the open delimiter (§4.1 RN001).
  for (const index of stack) {
    const frame = sequences[index] as PendingSequence;
    diagnostics.push(
      diagnose("RN001", "`{<` is never closed", spanOf(frame.openChar, frame.openChar + 2)),
    );
  }

  if (diagnostics.length > 0) return { ok: false, diagnostics };

  // ── Graph assembly (§1.9.2, renown-types-1.0 §6) ──────────────────────────

  const corpusRootId = "#corpus" as SequenceId;
  const documentRootId = `${documentId}#doc` as SequenceId;

  const sequenceSpans = sequences.map((node) => spanOf(node.openChar, node.closeEnd));
  const ragSpans = rags.map((node) => spanOf(node.lexemeStart, node.lexemeEnd));
  const identify = (span: SourceSpan): SequenceId =>
    `${documentId}#b${span.startByte}-${span.endByte}` as SequenceId;
  const sequenceIds = sequenceSpans.map(identify);
  const ragIdList = ragSpans.map((span) => identify(span) as RagId);

  const records = new Map<SequenceId, SequenceRecord>();
  const ragIds = new Set<RagId>(ragIdList);

  records.set(corpusRootId, {
    id: corpusRootId,
    sequence: [null, "", []] as Sequence,
    span: null,
    virtualKind: "corpus",
  });
  records.set(documentRootId, {
    id: documentRootId,
    sequence: [corpusRootId, "", []] as Sequence,
    span: null,
    virtualKind: "document",
  });

  for (let index = 0; index < sequences.length; index++) {
    const node = sequences[index] as PendingSequence;
    const id = sequenceIds[index] as SequenceId;
    const parent = node.parent === null ? documentRootId : (sequenceIds[node.parent] as SequenceId);
    records.set(id, {
      id,
      sequence: [parent, node.value, node.rags.map((r) => ragIdList[r] as RagId)] as Sequence,
      span: sequenceSpans[index] as SourceSpan,
      virtualKind: null,
    });
  }

  for (let index = 0; index < rags.length; index++) {
    const node = rags[index] as PendingRag;
    const id = ragIdList[index] as RagId;
    const target = node.target;
    const targetId =
      target === null
        ? documentRootId
        : target.kind === "sequence"
          ? (sequenceIds[target.index] as SequenceId)
          : (ragIdList[target.index] as SequenceId);
    const span = ragSpans[index] as SourceSpan;
    records.set(id, {
      id,
      sequence: [
        targetId,
        source.slice(node.lexemeStart, node.lexemeEnd) as RagLexeme,
        node.metaRags.map((r) => ragIdList[r] as RagId),
      ] as Sequence,
      span,
      virtualKind: null,
    });
  }

  const warnings: RenownDiagnostic[] = [];
  for (const node of rags) {
    if (!node.bareScalar) continue;
    const lexeme = source.slice(node.lexemeStart, node.lexemeEnd);
    const name = source.slice(node.lexemeStart, node.nameEnd);
    const scalar = source.slice(node.nameEnd, node.lexemeEnd);
    warnings.push(
      diagnose(
        "RNW01",
        `^${lexeme} parses as ^${name}[${scalar}]; bracket the scalar or separate a trailing digit name segment`,
        spanOf(node.lexemeStart - 1, node.lexemeEnd),
      ),
    );
  }

  // H7: a sequence spanning a prose-block boundary is legal but noteworthy.
  const lints: RenownDiagnostic[] = [];
  for (let index = 0; index < sequences.length; index++) {
    const node = sequences[index] as PendingSequence;
    for (let l = node.openLine + 1; l < node.closeLine; l++) {
      if (isBlankLine(l) && !structuralBoundaries.has(l)) {
        lints.push(
          diagnose(
            "RNL01",
            "sequence crosses a prose-block boundary",
            spanOf(node.openChar, node.openChar + 2),
          ),
        );
        break;
      }
    }
  }

  const graph: RenownGraph = { grammarVersion, corpusRootId, sequences: records, ragIds };
  return warnings.length === 0
    ? { ok: true, graph, grammarVersion, documentRootId, lints }
    : { ok: true, graph, grammarVersion, documentRootId, lints, warnings };
}
