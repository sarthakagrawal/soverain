/**
 * `conformance/renown/fuzz-grammar.ts` — grammar fuzzing vs an independent
 * EBNF oracle.
 *
 * Contract: specs/contracts/r1-interfaces.rn §5.2.1. Normative:
 * specs/normative/renown-spec-1.0.md §3.1 (tokens), §3.2 (EBNF), §3.3 (rules
 * 1-12), §10.2 G9 (one pushdown, bounded lookahead, no backtracking).
 *
 * `oracleAccepts` below is written directly from the EBNF and rules text; it
 * imports nothing from `@soverain/renown-core` — not even its types — and
 * shares no code with `packages/renown-core/src/parse.ts`. It is a single
 * deterministic pushdown over the raw character stream: one `depth` counter
 * for open sequences, one `atBoundary` flag for token-boundary rule 4, and a
 * bounded-lookahead modal tag lexer for rule 5 (tree level vs modifier level).
 *
 * The oracle treats its whole input as one live prose stream with no host
 * exemptions. That is sound here because `generateCase` and every hand
 * vector below are constructed to avoid the host profile's own exempt
 * constructs (backtick code spans, fence markers, and indented-code lines
 * following a blank line) — so `textProfile.partition` always returns the
 * entire source as a single prose region, and the core sequence grammar is
 * the only variable under test.
 */
import {
  parseDocument,
  stripDocument,
  textProfile,
  type DocumentId,
} from "../../packages/renown-core/src/index.ts";

// ─────────────────────────────────────────────────────────────────────────
// §5.2.1 — the independent oracle (renown-spec-1.0 §3.2 EBNF + §3.3 rules)
// ─────────────────────────────────────────────────────────────────────────

function isLetter(ch: string | undefined): boolean {
  return ch !== undefined && ch >= "a" && ch <= "z";
}

function isDigitChar(ch: string | undefined): boolean {
  return ch !== undefined && ch >= "0" && ch <= "9";
}

function isSeparator(ch: string | undefined): boolean {
  return ch === "-" || ch === "_";
}

function isWhitespace(ch: string | undefined): boolean {
  return ch === " " || ch === "\t" || ch === "\n" || ch === "\r";
}

/** `real ::= "-"? integer ("." digit+)?`, anchored over the whole string. */
const REAL_PATTERN = /^-?(?:0|[1-9][0-9]*)(?:\.[0-9]+)?$/;

function isCanonicalReal(text: string): boolean {
  return REAL_PATTERN.test(text);
}

/**
 * Exact-decimal comparison of two grammar-`real` strings, trailing-zero and
 * sign-of-zero blind (mirrors the spec's "negative zero canonicalizes to
 * zero" and interval-endpoint equality, written independently against the
 * grammar rather than shared with `renown-core`'s canonicalizer).
 */
function compareReals(aText: string, bText: string): -1 | 0 | 1 {
  const norm = (text: string): { negative: boolean; intPart: string; frac: string } => {
    const negative = text.startsWith("-");
    const unsigned = negative ? text.slice(1) : text;
    const dot = unsigned.indexOf(".");
    const intPart = dot === -1 ? unsigned : unsigned.slice(0, dot);
    const frac = (dot === -1 ? "" : unsigned.slice(dot + 1)).replace(/0+$/, "");
    const isZero = intPart === "0" && frac.length === 0;
    return { negative: negative && !isZero, intPart, frac };
  };
  const a = norm(aText);
  const b = norm(bText);
  if (a.negative !== b.negative) return a.negative ? -1 : 1;

  let magnitude: -1 | 0 | 1;
  if (a.intPart.length !== b.intPart.length) {
    magnitude = a.intPart.length < b.intPart.length ? -1 : 1;
  } else if (a.intPart !== b.intPart) {
    magnitude = a.intPart < b.intPart ? -1 : 1;
  } else {
    const width = Math.max(a.frac.length, b.frac.length);
    const af = a.frac.padEnd(width, "0");
    const bf = b.frac.padEnd(width, "0");
    magnitude = af === bf ? 0 : af < bf ? -1 : 1;
  }
  if (magnitude === 0) return 0;
  return a.negative ? ((-magnitude) as -1 | 1) : magnitude;
}

/** `"0" | nonzero digit*`. */
const BARE_INTEGER_PATTERN = /^(?:0|[1-9][0-9]*)$/;

/**
 * Scans to the first occurrence of one of `closers`, staying inside one
 * modifier token: whitespace, end of input, or the `>}` sequence-close
 * digraph all end the scan without a match (a modifier cannot span a
 * sequence close or cross whitespace — modal tokenization, rule 5).
 */
function scanToCloser(s: string, start: number, closers: readonly string[]): number {
  let i = start;
  while (i < s.length) {
    const ch = s[i] as string;
    if (isWhitespace(ch)) return -1;
    if (closers.includes(ch)) return i;
    if (ch === ">" && s[i + 1] === "}") return -1;
    i++;
  }
  return -1;
}

/** `tag-name ::= letters name-part*` (rule 1). Returns end index or -1. */
function scanTagName(s: string, start: number): number {
  if (!isLetter(s[start])) return -1;
  let i = start;
  while (isLetter(s[i])) i++;
  for (;;) {
    if (!isSeparator(s[i])) return i;
    const after = i + 1;
    if (isLetter(s[after])) {
      i = after;
      while (isLetter(s[i])) i++;
      continue;
    }
    if (isDigitChar(s[after])) {
      i = after;
      while (isDigitChar(s[i])) i++;
      continue;
    }
    // A separator committed with no valid segment after it — a name-part
    // never backtracks into "no modifier here" (rule 1: `dead--pan` fails).
    return -1;
  }
}

/**
 * `modifier ::= integer | scalar | interval | set` (rule 3), plus the
 * one-character-of-lookahead split between a bracketed interval and a
 * meta-tree (§3.2). Returns the end index of the modifier, `start` itself
 * when no modifier is present, or -1 on a malformed modifier payload
 * (RN004/RN005 territory — any of these rejects the whole document).
 */
function scanModifier(s: string, start: number): number {
  const opener = s[start];
  if (opener === undefined) return start;

  if (isDigitChar(opener)) {
    let i = start;
    while (isDigitChar(s[i])) i++;
    return BARE_INTEGER_PATTERN.test(s.slice(start, i)) ? i : -1;
  }

  if (opener === "[" || opener === "(") {
    if (opener === "(") {
      // `(` opens an interval only when a digit or `-` follows; a lowercase
      // letter opens a meta-tree instead, and anything else means there is
      // no modifier here at all (the paren is left for the meta-tree check).
      const next = s[start + 1];
      if (!isDigitChar(next) && next !== "-") return start;
    }
    const close = scanToCloser(s, start + 1, ["]", ")"]);
    if (close === -1) return -1;
    const body = s.slice(start + 1, close);
    const lowerClosed = opener === "[";
    const upperClosed = s[close] === "]";
    const parts = body.split(",");
    if (parts.length === 1) {
      // One character of lookahead already committed to interval syntax for
      // a `(`-opener; a bare-paren scalar like `(0.4)` is a missing comma.
      if (!lowerClosed || !upperClosed) return -1;
      return isCanonicalReal(parts[0] as string) ? close + 1 : -1;
    }
    if (parts.length !== 2) return -1;
    const lower = parts[0] as string;
    const upper = parts[1] as string;
    if (!isCanonicalReal(lower) || !isCanonicalReal(upper)) return -1;
    const order = compareReals(lower, upper);
    if (order > 0) return -1; // reversed (RN005)
    // `[x,x]` is the scalar `[x]`; every other coincident pair is empty.
    if (order === 0 && !(lowerClosed && upperClosed)) return -1;
    return close + 1;
  }

  if (opener === "{") {
    const close = scanToCloser(s, start + 1, ["}"]);
    if (close === -1) return -1;
    const body = s.slice(start + 1, close);
    if (body.length === 0) return -1; // `{}` fails (rule 3)
    for (const part of body.split(",")) {
      if (!isCanonicalReal(part)) return -1;
    }
    return close + 1;
  }

  return start;
}

/**
 * `tag-node ::= tag-name modifier? meta-tree?`, `meta-tree ::= "(" tag-list
 * ")"` (rule 6). Returns the end index or -1.
 */
function scanTagNode(s: string, start: number): number {
  const nameEnd = scanTagName(s, start);
  if (nameEnd === -1) return -1;

  const afterModifier = scanModifier(s, nameEnd);
  if (afterModifier === -1) return -1;

  if (s[afterModifier] !== "(") return afterModifier;
  // A `(` reaching here was not consumed as an interval, so it is an
  // attempted meta-tree: it must open on a lowercase letter (rule 6).
  if (!isLetter(s[afterModifier + 1])) return -1;
  const innerEnd = scanTagList(s, afterModifier + 1);
  if (innerEnd === -1) return -1;
  if (s[innerEnd] !== ")") return -1;
  return innerEnd + 1;
}

/**
 * `tag-list ::= tag-node ( "," tag-node )*`. At tree level a comma
 * continues the list only when immediately followed by a valid name start
 * (rule 5); otherwise it is prose the token stops before (rule 4's
 * `^wry, friends` example).
 */
function scanTagList(s: string, start: number): number {
  let i = start;
  for (;;) {
    const nodeEnd = scanTagNode(s, i);
    if (nodeEnd === -1) return -1;
    i = nodeEnd;
    if (s[i] === "," && isLetter(s[i + 1])) {
      i += 1;
      continue;
    }
    return i;
  }
}

/**
 * The independent recognizer: one pushdown (a sequence-depth counter, one
 * typed lexer mode entered per tag token) over the raw character stream,
 * bounded lookahead, no backtracking — G9.
 *
 * Delimiters `{<` / `>}` are always active in the live stream (rule 8,
 * nesting is unconditional); a tag token is attempted only at a token
 * boundary and only inside an open sequence (rule 4 + rule 9 — a caret
 * outside any sequence, or mid-word, is plain prose, never inspected for
 * well-formedness). Escapes consume their digraph literally and are never
 * reinterpreted as active tokens (rule 11's "or be escaped").
 */
export function oracleAccepts(source: string): boolean {
  let i = 0;
  let depth = 0;
  let atBoundary = true;
  const n = source.length;

  while (i < n) {
    const ch = source[i] as string;

    if (ch === "\n") {
      i += 1;
      atBoundary = true;
      continue;
    }

    if (ch === "\\") {
      if (source.startsWith("\\{<", i)) {
        i += 3;
        atBoundary = false;
        continue;
      }
      if (source.startsWith("\\>}", i)) {
        i += 3;
        atBoundary = false;
        continue;
      }
      if (source.startsWith("\\^", i)) {
        i += 2;
        atBoundary = false;
        continue;
      }
      i += 1;
      atBoundary = false;
      continue;
    }

    if (ch === "{" && source[i + 1] === "<") {
      depth += 1;
      i += 2;
      atBoundary = true;
      continue;
    }

    if (ch === ">" && source[i + 1] === "}") {
      if (depth === 0) return false; // RN002 — closes no open sequence
      depth -= 1;
      i += 2;
      atBoundary = false;
      continue;
    }

    if (ch === "^" && atBoundary && depth > 0) {
      const end = scanTagList(source, i + 1);
      if (end === -1) return false; // malformed tag token, never repaired
      i = end;
      atBoundary = true;
      continue;
    }

    atBoundary = isWhitespace(ch);
    i += 1;
  }

  // An active `{<` must eventually close (RN001).
  return depth === 0;
}

// ─────────────────────────────────────────────────────────────────────────
// §5.1 seeded generator — mulberry32, own PRNG, no shared state with the SUT
// ─────────────────────────────────────────────────────────────────────────

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return (): number => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Deterministically mixes (seed, index) into one 32-bit PRNG seed. */
function combineSeed(seed: number, index: number): number {
  let h = (seed ^ index) >>> 0;
  h = Math.imul(h ^ (h >>> 16), 0x45d9f3b) >>> 0;
  h = Math.imul(h ^ (h >>> 16), 0x45d9f3b) >>> 0;
  h ^= h >>> 16;
  return h >>> 0;
}

function pick<T>(rng: () => number, items: readonly T[]): T {
  return items[Math.floor(rng() * items.length)] as T;
}

// Word/name pools deliberately exclude backticks, tildes, and tabs so the
// generated documents never touch the host profile's own exempt constructs
// (backtick code spans, fence markers, indented-code-after-blank) — the core
// sequence grammar stays the only variable under test.

const WORD_POOL: readonly string[] = [
  "the",
  "store",
  "today",
  "went",
  "forever",
  "fishing",
  "retreated",
  "shall",
  "retire",
  "writing",
  "life",
  "now",
  "bought",
  "car",
  "guess",
  "evidence",
  "content",
  "prose",
  "corpus",
  "and",
  "more",
  "nested",
];

const NAME_POOL: readonly string[] = [
  "wink",
  "happy",
  "curious",
  "kind",
  "friendly",
  "wry",
  "grateful",
  "posh",
  "deadpan",
  "vintage-1996",
  "buyers_regret",
  "poetic-rhythm",
  "salience",
  "score",
  "confidence",
  "evidence",
  "deep",
  "meta",
  "purchase",
  "wistful",
  "car",
  "vintage",
  "platonic",
  "flirtatious",
  "model_year",
  "north-west",
  "east_side",
  "a",
  "b",
  "x",
];

const BAD_NAME_POOL: readonly string[] = [
  "Bad",
  "_regret",
  "dead--pan",
  "name_",
  "trailing_",
  "1abc",
  "-lead",
  "A",
];

function randomReal(rng: () => number): string {
  const negative = rng() < 0.25;
  const intDigits =
    rng() < 0.5
      ? "0"
      : String(1 + Math.floor(rng() * 9)) + (rng() < 0.3 ? String(Math.floor(rng() * 100)) : "");
  let text = intDigits;
  if (rng() < 0.5) {
    const fracLen = 1 + Math.floor(rng() * 3);
    let frac = "";
    for (let k = 0; k < fracLen; k++) frac += String(Math.floor(rng() * 10));
    text += `.${frac}`;
  }
  return negative ? `-${text}` : text;
}

function randomModifierText(rng: () => number): string {
  const kind = pick(rng, ["int", "scalar", "interval-bracket", "interval-paren", "set"] as const);
  if (kind === "int") return String(Math.floor(rng() * 1000));
  if (kind === "scalar") return `[${randomReal(rng)}]`;
  if (kind === "set") {
    const count = 1 + Math.floor(rng() * 3);
    const parts: string[] = [];
    for (let k = 0; k < count; k++) parts.push(randomReal(rng));
    return `{${parts.join(",")}}`;
  }
  const lower = randomReal(rng);
  const upper = randomReal(rng);
  const openBracket = kind === "interval-paren" ? "(" : "[";
  const closeBracket = rng() < 0.5 ? "]" : ")";
  return `${openBracket}${lower},${upper}${closeBracket}`;
}

function genTagNode(rng: () => number, depth: number): string {
  const name = pick(rng, NAME_POOL);
  let text = name;
  if (rng() < 0.6) text += randomModifierText(rng);
  if (depth < 2 && rng() < 0.3) {
    const childCount = 1 + Math.floor(rng() * 2);
    const children: string[] = [];
    for (let k = 0; k < childCount; k++) children.push(genTagNode(rng, depth + 1));
    text += `(${children.join(",")})`;
  }
  return text;
}

function genTagList(rng: () => number): string {
  const count = 1 + Math.floor(rng() * 2);
  const nodes: string[] = [];
  for (let k = 0; k < count; k++) nodes.push(genTagNode(rng, 0));
  return nodes.join(",");
}

function genMutationPiece(rng: () => number): string {
  const kind = pick(
    rng,
    [
      "bad-name",
      "empty-set",
      "reversed",
      "degenerate-open",
      "unbalanced-tree",
      "nonnumeric",
      "caret-mid-word",
    ] as const,
  );
  switch (kind) {
    case "bad-name":
      return `^${pick(rng, BAD_NAME_POOL)} `;
    case "empty-set":
      return `^${pick(rng, NAME_POOL)}{} `;
    case "reversed":
      return `^${pick(rng, NAME_POOL)}[5,1] `;
    case "degenerate-open":
      return `^${pick(rng, NAME_POOL)}(3,3) `;
    case "unbalanced-tree":
      return `^${pick(rng, NAME_POOL)}(${pick(rng, NAME_POOL)} `;
    case "nonnumeric":
      return `^${pick(rng, NAME_POOL)}[abc] `;
    case "caret-mid-word":
      return `${pick(rng, WORD_POOL)}^${pick(rng, WORD_POOL)} `;
  }
}

function genEscapePiece(rng: () => number): string {
  return `${pick(rng, ["\\{<", "\\>}", "\\^", "\\q", "\\ "] as const)} `;
}

function genPiece(rng: () => number): string {
  const r = rng();
  if (r < 0.12) return "{<";
  if (r < 0.22) return ">}";
  if (r < 0.55) return `^${genTagList(rng)} `;
  if (r < 0.65) return genEscapePiece(rng);
  if (r < 0.75) return genMutationPiece(rng);
  if (r < 0.82) return "\n";
  return `${pick(rng, WORD_POOL)} `;
}

/**
 * A seeded deterministic document generator (§5.1): own `mulberry32` PRNG,
 * mixing valid grammar productions, deliberate mutations (bad names, empty
 * sets, reversed/degenerate intervals, non-numeric modifiers, unbalanced
 * meta-trees, mid-word carets), and digraph/escape noise. Deterministic per
 * `(seed, index)`; varies across seeds.
 */
export function generateCase(seed: number, index: number): string {
  const rng = mulberry32(combineSeed(seed, index));
  const pieceCount = 8 + Math.floor(rng() * 30);
  let out = "";
  for (let p = 0; p < pieceCount; p++) out += genPiece(rng);
  if (!out.endsWith("\n")) out += "\n";
  return out;
}

// ─────────────────────────────────────────────────────────────────────────
// Agreement checkers (SUT: `parseDocument` with the text profile, §5.2.1)
// ─────────────────────────────────────────────────────────────────────────

const DOCUMENT_ID = "fuzz-grammar.txt" as DocumentId;

function describeSource(source: string): string {
  return JSON.stringify(source).slice(0, 400);
}

/**
 * Per-case agreement: (a) `parseDocument` does not throw; (b) accept/reject
 * agreement with `oracleAccepts`; (c) on accept, `stripDocument` succeeds.
 * Returns `null` when all three hold, else a counterexample string.
 */
export function checkAgreement(source: string): string | null {
  const expected = oracleAccepts(source);

  let parsed: ReturnType<typeof parseDocument>;
  try {
    parsed = parseDocument(source, { documentId: DOCUMENT_ID, profile: textProfile });
  } catch (error) {
    return `parseDocument threw ${String(error)} on: ${describeSource(source)}`;
  }

  if (parsed.ok !== expected) {
    return (
      `accept/reject disagreement: oracle=${String(expected)} parseDocument.ok=${String(parsed.ok)}` +
      ` on: ${describeSource(source)}`
    );
  }

  if (!parsed.ok) return null;

  let stripped: ReturnType<typeof stripDocument>;
  try {
    stripped = stripDocument(source, { documentId: DOCUMENT_ID, profile: textProfile });
  } catch (error) {
    return `stripDocument threw ${String(error)} on accepted: ${describeSource(source)}`;
  }
  if (!stripped.ok) {
    return `stripDocument rejected a parseDocument-accepted source: ${describeSource(source)}`;
  }

  return null;
}

/** The first failing case in a seed's batch, or `null` if all `cases` agree. */
export function runSeedBatch(seed: number, cases: number): string | null {
  for (let index = 0; index < cases; index++) {
    const failure = checkAgreement(generateCase(seed, index));
    if (failure !== null) return `seed=${seed} index=${index}: ${failure}`;
  }
  return null;
}
