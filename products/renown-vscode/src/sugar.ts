/**
 * `src/sugar.ts` — write-time typing sugar for `.rn` documents.
 *
 * This module changes NOTHING about the renown language. It is a keyboard
 * affordance only: every edit it makes leaves canonical renown in the buffer,
 * so the file on disk stays exactly what `renown check` / `index` / `audit`
 * and the conformance corpora already accept.
 *
 * Three scopes, chosen by what precedes the keystroke:
 *
 *   [              explicit span   `Notes. [`            → `Notes. {<|>}`
 *   word^          word scope      `The buyer^`          → `The {<buyer ^|>}`
 *   prose,^        line scope      `Acme signed.,^`      → `{<Acme signed. ^|>}`
 *   ]              close           at `…^e_acme-corp|>}` → steps over `>}`
 *
 * Inside an existing `{< … >}` nothing is rewritten — `^name`,
 * `,confidence[0.8]` and every other canonical form passes through untouched.
 *
 * Every VS Code API this module touches is feature-detected. Under a partial
 * test host (the extension suite mocks `vscode` narrowly) `installSugar`
 * degrades to a no-op instead of throwing during activation.
 */
import * as vscode from "vscode";
import {
  RENOWN_1_1_DIRECTIVE,
  inspectRenownGrammarVersion,
  isRagNameForVersion,
  markdownProfile,
  type RenownGrammarVersion,
} from "../../../packages/renown-core/src/index.ts";

export const SEQ_OPEN = "{<";
export const SEQ_CLOSE = ">}";

/** The sugar is scoped to `.rn` documents (language id `renown`) only. */
export const SUGAR_LANGUAGE = "renown";

const WORD_CHAR = /[A-Za-z0-9_'’-]/;

export interface SugarEdit {
  /** Replace `[start, end)` in the post-keystroke text with `newText`. */
  readonly start: number;
  readonly end: number;
  readonly newText: string;
  /** Where the cursor lands once the replacement is applied. */
  readonly cursor: number;
}

/** True when `offset` sits between a `{<` and its matching `>}`. */
export function insideSequence(text: string, offset: number): boolean {
  const open = text.lastIndexOf(SEQ_OPEN, offset - 1);
  if (open === -1) return false;
  const close = text.lastIndexOf(SEQ_CLOSE, offset - 1);
  return open > close;
}

/** An unmatched `[` between `from` and `to` means a scalar modifier is open. */
function hasOpenModifier(text: string, from: number, to: number): boolean {
  let depth = 0;
  for (let i = from; i < to; i++) {
    const ch = text[i];
    if (ch === "[") depth++;
    else if (ch === "]" && depth > 0) depth--;
  }
  return depth > 0;
}

function lineStartOf(text: string, offset: number): number {
  const nl = text.lastIndexOf("\n", offset - 1);
  return nl === -1 ? 0 : nl + 1;
}

/**
 * `text` is the document AFTER the single character landed at `typedOffset`.
 * Returns the replacement to apply, or `null` to leave the keystroke alone.
 * Pure: this is the whole decision, and the unit suite drives it directly.
 */
export function sugarEditFor(text: string, typedOffset: number, typed: string): SugarEdit | null {
  if (typed !== "[" && typed !== "^" && typed !== "]") return null;
  const inside = insideSequence(text, typedOffset);

  if (typed === "]") {
    if (!inside) return null;
    if (text.slice(typedOffset + 1, typedOffset + 3) !== SEQ_CLOSE) return null;
    const open = text.lastIndexOf(SEQ_OPEN, typedOffset - 1);
    if (hasOpenModifier(text, open, typedOffset)) return null;
    return { start: typedOffset, end: typedOffset + 1, newText: "", cursor: typedOffset + 2 };
  }

  if (inside) return null;

  if (typed === "[") {
    return {
      start: typedOffset,
      end: typedOffset + 1,
      newText: SEQ_OPEN + SEQ_CLOSE,
      cursor: typedOffset + SEQ_OPEN.length,
    };
  }

  const prev = typedOffset > 0 ? text[typedOffset - 1] : "";

  // `,^` at the end of a line scopes the rag to the whole line.
  if (prev === ",") {
    const lineStart = lineStartOf(text, typedOffset);
    let proseStart = lineStart;
    while (proseStart < typedOffset - 1 && /\s/.test(text[proseStart] ?? "")) proseStart++;
    const prose = text.slice(proseStart, typedOffset - 1).replace(/\s+$/, "");
    if (prose.length === 0) return null;
    return {
      start: proseStart,
      end: typedOffset + 1,
      newText: `${SEQ_OPEN}${prose} ^${SEQ_CLOSE}`,
      cursor: proseStart + SEQ_OPEN.length + prose.length + 2,
    };
  }

  // `word^` scopes the rag to that one word.
  let wordStart = typedOffset;
  while (wordStart > 0 && WORD_CHAR.test(text[wordStart - 1] ?? "")) wordStart--;
  if (wordStart === typedOffset) return null;
  const word = text.slice(wordStart, typedOffset);
  return {
    start: wordStart,
    end: typedOffset + 1,
    newText: `${SEQ_OPEN}${word} ^${SEQ_CLOSE}`,
    cursor: wordStart + SEQ_OPEN.length + word.length + 2,
  };
}

// ─── The end-of-line rag list ────────────────────────────────────────────────
//
// `Haven't you seen the movie?; christian, comedy, clever` becomes
// `{<Haven't you seen the movie? ^christian ^comedy ^clever>}`.
//
// A sequence ends at its own punctuation. A semicolon straight after that
// punctuation opens a comma-separated list of rags that modify the sequence.
// Each list item is either a rag name already, or a phrase — a run of words
// that stands in for a rag not yet defined. A phrase is coined into a rag name
// so the buffer stays canonical; `coined` names the ones that need a
// definition, which is what the resolution panel consumes.
//
// The rags are emitted SPACE-separated on purpose: `^a,^b` parses as one rag
// with a tag tree, `^a ^b` parses as two rags on the sequence.

const LIST_LINE = /^(?<indent>\s*)(?<prose>.*[.?!,;])\s*;\s*(?<list>[^;]+?)\s*$/;
const isRagName = (value: string, grammarVersion: RenownGrammarVersion): boolean =>
  isRagNameForVersion(value, grammarVersion);

export interface ListLineDesugar {
  readonly text: string;
  /** Coined rag names with no definition yet, in list order. */
  readonly coined: readonly string[];
}

function coinRagName(phrase: string): string {
  return phrase.trim().toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
}

/** Desugars one finished line, or `null` when the line carries no rag list. */
export function desugarListLine(
  line: string,
  grammarVersion: RenownGrammarVersion = "renown/1.0",
): ListLineDesugar | null {
  const match = LIST_LINE.exec(line);
  if (match?.groups === undefined) return null;
  const indent = match.groups["indent"] ?? "";
  const prose = match.groups["prose"] ?? "";
  const list = match.groups["list"] ?? "";
  if (line.includes(SEQ_OPEN) || line.includes(SEQ_CLOSE)) return null; // already canonical

  const coined: string[] = [];
  const names: string[] = [];
  for (const raw of list.split(",")) {
    const item = raw.trim();
    if (item.length === 0) continue;
    if (isRagName(item, grammarVersion)) {
      names.push(item);
      continue;
    }
    const coinedName = coinRagName(item);
    if (coinedName.length === 0) continue;
    coined.push(coinedName);
    names.push(coinedName);
  }
  if (names.length === 0) return null;
  return {
    text: `${indent}${SEQ_OPEN}${prose} ${names.map((name) => `^${name}`).join(" ")}${SEQ_CLOSE}`,
    coined,
  };
}

/** Every `{<` / `>}` run in `text`, for the dimming decoration. */
export function delimiterRanges(text: string): readonly { readonly start: number; readonly end: number }[] {
  const out: { start: number; end: number }[] = [];
  for (const token of [SEQ_OPEN, SEQ_CLOSE]) {
    let at = text.indexOf(token);
    while (at !== -1) {
      out.push({ start: at, end: at + token.length });
      at = text.indexOf(token, at + token.length);
    }
  }
  return out;
}

/** Generated direct definition-pin lexemes, for the same low-chrome treatment as delimiters. */
export function generatedPinRanges(text: string): readonly { readonly start: number; readonly end: number }[] {
  const ranges: { start: number; end: number }[] = [];
  for (const match of text.matchAll(/def-v[1-9][0-9]*/g)) {
    const start = match.index;
    const before = text[start - 1];
    const after = text[start + match[0].length];
    if ((before === "(" || before === ",") && (after === ")" || after === ",")) ranges.push({ start, end: start + match[0].length });
  }
  return ranges;
}


// ─── Grammar v2: every line is a sequence (design_questions/20260818_rn-authoring-sugar-and-resolution-panel.md) ─
//
// Decided grammar (measured against the real parser, not assumed --
// products/renown-vscode/docs/_work/v2_step_1_grammar.json records the
// measurements):
//
//   - A sequence ends at a newline, or at two adjacent punctuation marks
//     whose second is `;` (`?;` `.;` `!;` `,;` `;;`).
//   - The comma-separated rag list that follows a `;` terminator runs until
//     a period or the end of the line, and attaches to the ONE sentence
//     immediately before the terminator. Earlier complete sentences in the
//     same prose window -- and everything after the list's closing period
//     -- become their OWN untagged sequences: several sequences can share
//     one line.
//   - A leading `^` on a list item is tolerated and stripped before the
//     item is tested against RAG_NAME.
//   - A multi-word item is coined into one hyphenated rag name. Unlike
//     RAG_NAME (which only needs to look like a rag lexeme to the parser),
//     a coined name is a NEW registry entity, so it is normalized to
//     renown-core's stricter `ragNamePattern`
//     (`/^[a-z]+(?:[-_](?:[a-z]+|[0-9]+))*$/`): each hyphen-joined segment
//     is pure letters or pure digits, never mixed (`b2b` -> `b-2-b`).
//   - Every rag list is emitted SPACE-separated: `^a,^b` parses as one rag
//     with a tag tree, `^a ^b` as two (measured, VSC-SUGAR-4 already pins
//     this for tier 4; v2 carries it forward).
//   - Untagged prose wraps too -- `{<Just prose, nothing tagged.>}` is
//     valid (measured) -- so a plain sentence with no list still becomes
//     its own sequence.
//
// `desugarLine` is the whole-line decision, pure and exported like every
// other tier. `desugarListLine` above is UNCHANGED: it is tier 4's own
// narrower contract (a rag list ending at end-of-line; a plain untagged
// line is left alone), pinned by VSC-SUGAR-4 and test/sugar.test.ts's "a
// line with no list ... is left alone" case. `desugarLine` is the new tier
// the v2 keystroke and save-sweep hooks call; it supersedes
// `desugarListLine` in the wiring without changing what `desugarListLine`
// itself returns.

const LIST_OPENER = /[.?!,;];/g;
const SENTENCE = /[^.?!]*[.?!]|[^.?!]+$/g;

/** Splits a prose window into sentences; the final leftover with no ending punctuation still counts. */
function splitSentences(text: string): string[] {
  const out: string[] = [];
  for (const match of text.matchAll(SENTENCE)) {
    const sentence = match[0].trim();
    if (sentence.length > 0) out.push(sentence);
  }
  return out;
}

/**
 * Normalizes a coined phrase to renown-core's `ragNamePattern`
 * (`/^[a-z]+(?:[-_](?:[a-z]+|[0-9]+))*$/`): every hyphen-joined segment is
 * pure letters or pure digits. `coinRagName` above (tier 4) does not do
 * this -- a phrase like "b2b synergy" would coin to `b2b-synergy`, whose
 * `b2b` segment is neither pure-letter nor pure-digit and so the registry
 * write in registry-write.ts would reject it. v2 fixes this at the coining
 * site so a coined name is always a name the registry can actually hold.
 */
function coinRagNameV2(phrase: string): string {
  const slug = phrase
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  if (slug.length === 0) return "";
  const normalized: string[] = [];
  for (const segment of slug.split("-")) {
    if (segment.length === 0) continue;
    const runs = segment.match(/[a-z]+|[0-9]+/g);
    if (runs !== null) normalized.push(...runs);
  }
  return normalized.join("-");
}

function parseRagListV2(
  list: string,
  grammarVersion: RenownGrammarVersion,
): { readonly names: readonly string[]; readonly coined: readonly string[] } {
  const names: string[] = [];
  const coined: string[] = [];
  for (const raw of list.split(",")) {
    let item = raw.trim();
    if (item.length === 0) continue;
    // "A leading `^` is tolerated and stripped" -- decided grammar.
    if (item.startsWith("^")) item = item.slice(1).trim();
    if (item.length === 0) continue;
    if (isRagName(item, grammarVersion)) {
      names.push(item);
      continue;
    }
    const coinedName = coinRagNameV2(item);
    if (coinedName.length === 0) continue;
    coined.push(coinedName);
    names.push(coinedName);
  }
  return { names, coined };
}

export interface LineWrapResult {
  readonly text: string;
  /** Coined rag names with no definition yet, in list order, deduplicated per line. */
  readonly coined: readonly string[];
}

/**
 * Grammar v2's whole-line decision. `null` means "leave this line exactly
 * as it is": it is blank, or it already carries `{<`/`>}` -- which makes a
 * second pass over an already-wrapped document a no-op by construction,
 * the idempotence the build requires. Every other line becomes one or more
 * `{<…>}` sequences, joined by a single space when more than one shares
 * the line.
 */
export function desugarLine(
  line: string,
  grammarVersion: RenownGrammarVersion = "renown/1.0",
): LineWrapResult | null {
  if (line.trim().length === 0) return null;
  if (line === RENOWN_1_1_DIRECTIVE) return null;
  if (line.includes(SEQ_OPEN) || line.includes(SEQ_CLOSE)) return null;

  const indentMatch = /^\s*/.exec(line);
  const indent = indentMatch === null ? "" : indentMatch[0];
  let cursor = indent.length;
  const segments: string[] = [];
  const coined: string[] = [];

  LIST_OPENER.lastIndex = cursor;
  let match: RegExpExecArray | null;
  while ((match = LIST_OPENER.exec(line)) !== null) {
    const openerEnd = match.index + match[0].length;
    const windowText = line.slice(cursor, match.index + 1); // through the trigger punctuation
    const sentences = splitSentences(windowText);
    if (sentences.length === 0) {
      cursor = openerEnd;
      LIST_OPENER.lastIndex = cursor;
      continue;
    }
    const proseSeg = sentences[sentences.length - 1]!;
    const leading = sentences.slice(0, -1);

    const rest = line.slice(openerEnd);
    const periodIndex = rest.indexOf(".");
    const listRaw = periodIndex === -1 ? rest : rest.slice(0, periodIndex);
    const list = listRaw.trim();
    const { names, coined: coinedNames } = list.length === 0
      ? { names: [], coined: [] }
      : parseRagListV2(list, grammarVersion);
    if (names.length === 0) {
      // Not a real list after all -- leave the punctuation as ordinary
      // prose and keep scanning; it will be swept up by a later sentence.
      cursor = openerEnd;
      LIST_OPENER.lastIndex = cursor;
      continue;
    }
    for (const sentence of leading) segments.push(`${SEQ_OPEN}${sentence}${SEQ_CLOSE}`);
    segments.push(`${SEQ_OPEN}${proseSeg} ${names.map((name) => `^${name}`).join(" ")}${SEQ_CLOSE}`);
    coined.push(...coinedNames);
    cursor = openerEnd + (periodIndex === -1 ? rest.length : periodIndex + 1);
    LIST_OPENER.lastIndex = cursor;
  }

  for (const sentence of splitSentences(line.slice(cursor))) {
    segments.push(`${SEQ_OPEN}${sentence}${SEQ_CLOSE}`);
  }

  if (segments.length === 0) return null;
  return { text: `${indent}${segments.join(" ")}`, coined };
}

// ─── The exclusion set (load-bearing: getting this wrong corrupts a corpus
// during ordinary typing) ──────────────────────────────────────────────────

const MARKDOWN_HEADING = /^\s{0,3}#{1,6}(?:\s|$)/;
const MARKDOWN_LIST_MARKER = /^\s*(?:[-*+]|\d{1,9}[.)])(?:\s|$)/;

/** A markdown heading or list-marker line: whole-line wrap must never touch these. */
export function isStructuralLine(line: string): boolean {
  return MARKDOWN_HEADING.test(line) || MARKDOWN_LIST_MARKER.test(line);
}

const CARD_TITLE = /^#[ \t]+\S/;
const CARD_DEFINITION_HEADER = /^Current definition:\s*$/m;

/**
 * A structural read of the entity-card template
 * (`# handle\n\nCurrent definition:\n\n{<… ^def-vN(active)>}\n`,
 * `@soverain/renown-identity`'s `scaffoldCardSource`): whole-line wrap
 * never runs over a card at all, because a card's heading and "Current
 * definition:" / "History:" prose are the record, not ordinary text a
 * keystroke should reshape.
 */
export function isEntityCardSource(fullText: string): boolean {
  const inspected = inspectRenownGrammarVersion(fullText);
  const directiveBoundary = inspected.declared
    ? fullText.startsWith(`${RENOWN_1_1_DIRECTIVE}\r\n`)
      ? RENOWN_1_1_DIRECTIVE.length + 2
      : fullText.startsWith(`${RENOWN_1_1_DIRECTIVE}\n`)
        ? RENOWN_1_1_DIRECTIVE.length + 1
        : RENOWN_1_1_DIRECTIVE.length
    : 0;
  const content = fullText.slice(directiveBoundary);
  const firstNewline = content.indexOf("\n");
  const firstLine = firstNewline === -1 ? content : content.slice(0, firstNewline);
  if (!CARD_TITLE.test(firstLine)) return false;
  return CARD_DEFINITION_HEADER.test(content);
}

/**
 * Line numbers (0-based) fully or partially covered by a host-profile
 * EXEMPT region -- fenced-code CONTENT only -- straight from
 * `markdownProfile.partition`, the same partition `parseDocument` itself
 * runs. This is "work it out from the host profile" for the part the
 * profile actually decides.
 *
 * It is NOT the whole story, and assuming it was is exactly the kind of
 * mistake this build was briefed to avoid: `tokens.ts`'s own docstring
 * states plainly that "fence delimiter lines are host decoration and stay
 * prose" and that "indented code blocks ... are the published divergence
 * set (CONFLICTS #4): they are neither exempt nor scanned" -- confirmed by
 * driving `markdownProfile.partition` directly during this build. A fence's
 * opening/closing \`\`\` line and an indented-code block are BOTH reported as
 * "prose" by the real partition, never "exempt". `codeLikeLineNumbers`
 * below re-derives just enough of the same state machine `tokens.ts`'s
 * `exemptSpans` runs internally (fence-open/close, and the
 * blank-line-or-doc-start-gated indented-code rule) to give whole-line-wrap
 * the exclusion the design doc actually asks for -- "never wrap ... fenced
 * OR indented code" -- which is a stronger requirement than "never wrap
 * what the profile calls exempt".
 */
export function exemptLineNumbers(text: string, documentId: string): ReadonlySet<number> {
  const exempt = new Set<number>();
  const outcome = markdownProfile.partition(text, documentId as never);
  if (!outcome.ok) return exempt; // fail open: partition failure blocks parsing anyway
  const lineStarts: number[] = [0];
  for (let i = 0; i < text.length; i++) if (text[i] === "\n") lineStarts.push(i + 1);
  const lineOf = (byteOffset: number): number => {
    let lo = 0;
    let hi = lineStarts.length - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (lineStarts[mid]! <= byteOffset) lo = mid;
      else hi = mid - 1;
    }
    return lo;
  };
  for (const region of outcome.regions) {
    if (region.kind !== "exempt") continue;
    const startLine = lineOf(region.startByte);
    const endLine = lineOf(Math.max(region.startByte, region.endByte - 1));
    for (let line = startLine; line <= endLine; line++) exempt.add(line);
  }
  return exempt;
}

const FENCE_OPEN = /^ {0,3}(`{3,}|~{3,})/;
const INDENTED_CODE_LINE = /^(?: {4}|\t)/;

/**
 * Fence delimiter lines, fence bodies (belt-and-suspenders with
 * `exemptLineNumbers`, which already covers fence bodies), and
 * blank-line-or-doc-start-gated indented-code lines -- the two forms
 * `markdownProfile.partition` deliberately does not call "exempt" (see
 * `exemptLineNumbers`'s own note) but the design doc's exclusion set names
 * explicitly.
 */
export function codeLikeLineNumbers(text: string): ReadonlySet<number> {
  const excluded = new Set<number>();
  const lines = text.split("\n");
  let inFence = false;
  let fenceMarker: string | null = null;
  let afterBlank = true;
  let inIndentedCode = false;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!;
    if (inFence) {
      excluded.add(i);
      if (fenceMarker !== null && new RegExp(`^ {0,3}${fenceMarker}{3,}\\s*$`).test(line)) {
        inFence = false;
        fenceMarker = null;
      }
      afterBlank = false;
      continue;
    }
    if (line.trim().length === 0) {
      afterBlank = true;
      inIndentedCode = false;
      continue;
    }
    const fenceOpen = FENCE_OPEN.exec(line);
    if (fenceOpen !== null) {
      excluded.add(i);
      inFence = true;
      fenceMarker = (fenceOpen[1] ?? "`").slice(0, 1);
      afterBlank = false;
      continue;
    }
    if (inIndentedCode && INDENTED_CODE_LINE.test(line)) {
      excluded.add(i);
      afterBlank = false;
      continue;
    }
    inIndentedCode = false;
    if (afterBlank && INDENTED_CODE_LINE.test(line)) {
      excluded.add(i);
      inIndentedCode = true;
      afterBlank = false;
      continue;
    }
    afterBlank = false;
  }
  return excluded;
}

export interface DocumentWrapResult {
  readonly text: string;
  readonly changed: boolean;
  /** Coined rag names with no definition yet, document order, may repeat. */
  readonly coined: readonly string[];
}

/**
 * Grammar v2 over a whole document: every eligible line becomes one or
 * more canonical sequences. A line is left byte-identical when it is
 * blank, already canonical, a markdown heading or list marker, inside a
 * fenced or indented code region, or the document itself is an entity
 * card. Idempotent: a document with nothing left to wrap comes back with
 * `changed: false` and byte-identical `text`.
 */
export function wrapDocument(text: string, documentId: string): DocumentWrapResult {
  if (isEntityCardSource(text)) return { text, changed: false, coined: [] };
  const inspected = inspectRenownGrammarVersion(text);
  const exempt = exemptLineNumbers(text, documentId);
  const codeLike = codeLikeLineNumbers(text);
  const lines = text.split("\n");
  const coined: string[] = [];
  let changed = false;
  const out = lines.map((line, index) => {
    if (index === 0 && inspected.declared) return line;
    if (exempt.has(index) || codeLike.has(index)) return line;
    if (isStructuralLine(line)) return line;
    const wrapped = desugarLine(line, inspected.grammarVersion);
    if (wrapped === null) return line;
    changed = true;
    coined.push(...wrapped.coined);
    return wrapped.text;
  });
  return { text: changed ? out.join("\n") : text, changed, coined };
}

// ─── VS Code host layer ──────────────────────────────────────────────────────

function isFunction(value: unknown): value is (...args: never[]) => unknown {
  return typeof value === "function";
}

export interface SugarOptions {
  /** Resolves the active corpus root; `null` disables coining and the save sweep (no corpus to write into). */
  readonly getCorpusRoot?: () => string | null;
  /** `false` disables grammar-v2 whole-line wrapping and coining; tiers 1-3 keep working. Default: `true`. */
  readonly isAuthoringEnabled?: () => boolean;
}

/** The exclusion set, decided by the host profile and the card format -- never a hand-written line list. */
function eligibleForWrap(fullText: string, documentId: string, lineNumber: number, lineText: string): boolean {
  if (isEntityCardSource(fullText)) return false;
  if (lineNumber === 0 && inspectRenownGrammarVersion(fullText).declared) return false;
  if (isStructuralLine(lineText)) return false;
  if (exemptLineNumbers(fullText, documentId).has(lineNumber)) return false;
  if (codeLikeLineNumbers(fullText).has(lineNumber)) return false;
  return true;
}

/**
 * Wires the sugar into the running editor. Safe to call under a partial host:
 * a missing API means the corresponding behavior is simply not installed.
 */
export function installSugar(context: vscode.ExtensionContext, options: SugarOptions = {}): void {
  const workspace = vscode.workspace as unknown as Record<string, unknown>;
  const window = vscode.window as unknown as Record<string, unknown>;
  const getCorpusRoot = options.getCorpusRoot ?? ((): string | null => null);
  const isAuthoringEnabled = options.isAuthoringEnabled ?? ((): boolean => true);

  // Registration is deliberately not derived from sugar's phrase list. The
  // parser-recognized authoring hook owns that decision after the canonical
  // edit lands, which prevents partial-prefix registration and covers direct
  // canonical typing and projections as well.
  const maybeCoin = (_names: readonly string[]): void => undefined;

  // 1. The keystroke rewrites.
  if (isFunction(workspace["onDidChangeTextDocument"])) {
    let applying = false;
    const listener = vscode.workspace.onDidChangeTextDocument((event) => {
      if (applying) return;
      if (event.document.languageId !== SUGAR_LANGUAGE) return;
      if (event.contentChanges.length !== 1) return;
      const change = event.contentChanges[0];
      if (change === undefined || change.rangeLength !== 0) return;

      // Grammar v2: a finished line becomes one or more sequences. A plain
      // Enter finishes exactly one line; a paste can finish several at
      // once -- both are the same case, driven by how many newlines
      // `change.text` carries. The paste's own final, still-unterminated
      // line is left alone here (it has not "finished" yet).
      if (change.text.includes("\n")) {
        const editor = vscode.window.activeTextEditor;
        if (editor === undefined || editor.document !== event.document) return;
        if (!isAuthoringEnabled()) return;
        const document = event.document;
        const documentId = document.uri.toString();
        const fullText = document.getText();
        const grammarVersion = inspectRenownGrammarVersion(fullText).grammarVersion;
        const startLine = change.range.start.line;
        const completeLineCount = change.text.split(/\r\n|\n/).length - 1;
        if (completeLineCount <= 0) return;

        const coined: string[] = [];
        let anyChange = false;
        const rewritten: string[] = [];
        for (let offset = 0; offset < completeLineCount; offset++) {
          const lineNumber = startLine + offset;
          const line = document.lineAt(lineNumber);
          if (!eligibleForWrap(fullText, documentId, lineNumber, line.text)) {
            rewritten.push(line.text);
            continue;
          }
          const wrapped = desugarLine(line.text, grammarVersion);
          if (wrapped === null) {
            rewritten.push(line.text);
            continue;
          }
          anyChange = true;
          coined.push(...wrapped.coined);
          rewritten.push(wrapped.text);
        }

        if (!anyChange) {
          maybeCoin(coined);
          return;
        }
        const endLine = startLine + completeLineCount - 1;
        const replaceRange = new vscode.Range(new vscode.Position(startLine, 0), new vscode.Position(endLine, document.lineAt(endLine).text.length));
        applying = true;
        void editor
          .edit((builder) => builder.replace(replaceRange, rewritten.join("\n")), { undoStopBefore: false, undoStopAfter: false })
          .then(
            () => {
              applying = false;
              maybeCoin(coined);
            },
            () => {
              applying = false;
            },
          );
        return;
      }

      if (change.text !== "[" && change.text !== "^" && change.text !== "]") return;

      const editor = vscode.window.activeTextEditor;
      if (editor === undefined || editor.document !== event.document) return;

      const document = event.document;
      const typedOffset = document.offsetAt(change.range.start);
      const edit = sugarEditFor(document.getText(), typedOffset, change.text);
      if (edit === null) return;

      applying = true;
      void editor
        .edit(
          (builder) => {
            builder.replace(
              new vscode.Range(document.positionAt(edit.start), document.positionAt(edit.end)),
              edit.newText,
            );
          },
          { undoStopBefore: false, undoStopAfter: false },
        )
        .then(
          (applied) => {
            if (applied) {
              const at = editor.document.positionAt(edit.cursor);
              editor.selection = new vscode.Selection(at, at);
            }
            applying = false;
          },
          () => {
            applying = false;
          },
        );
    });
    context.subscriptions.push(listener);
  }

  // 2. The dimmed delimiters.
  if (isFunction(window["createTextEditorDecorationType"])) {
    const dimmed = vscode.window.createTextEditorDecorationType({ opacity: "0.35" });
    context.subscriptions.push(dimmed);

    const paint = (editor: vscode.TextEditor | undefined): void => {
      if (editor === undefined) return;
      if (editor.document.languageId !== SUGAR_LANGUAGE) {
        editor.setDecorations(dimmed, []);
        return;
      }
      const text = editor.document.getText();
      editor.setDecorations(
        dimmed,
        [...delimiterRanges(text), ...generatedPinRanges(text)].map(
          (range) => new vscode.Range(editor.document.positionAt(range.start), editor.document.positionAt(range.end)),
        ),
      );
    };

    paint(vscode.window.activeTextEditor);
    if (isFunction(window["onDidChangeActiveTextEditor"])) {
      context.subscriptions.push(vscode.window.onDidChangeActiveTextEditor((editor) => paint(editor)));
    }
    if (isFunction(workspace["onDidChangeTextDocument"])) {
      context.subscriptions.push(
        vscode.workspace.onDidChangeTextDocument((event) => {
          const editor = vscode.window.activeTextEditor;
          if (editor !== undefined && editor.document === event.document) paint(editor);
        }),
      );
    }
  }

  // 3. The save-time sweep: catches a paste's own final unterminated line, a
  // document's last line when it has no trailing newline, and any line a
  // faster edit outran the keystroke hook for. `wrapDocument` is
  // idempotent, so re-running it over lines the keystroke hook already
  // wrapped changes nothing (requirement: a second pass changes nothing).
  if (isFunction(workspace["onWillSaveTextDocument"])) {
    context.subscriptions.push(
      vscode.workspace.onWillSaveTextDocument((event) => {
        if (event.document.languageId !== SUGAR_LANGUAGE) return;
        if (!isAuthoringEnabled()) return;
        const documentId = event.document.uri.toString();
        const text = event.document.getText();
        const result = wrapDocument(text, documentId);
        if (result.changed) {
          const fullRange = new vscode.Range(event.document.positionAt(0), event.document.positionAt(text.length));
          event.waitUntil(Promise.resolve([vscode.TextEdit.replace(fullRange, result.text)]));
        }
        if (result.coined.length > 0) maybeCoin(result.coined);
      }),
    );
  }
}
