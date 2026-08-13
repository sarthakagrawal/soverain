/**
 * `@soverain/renown-algebra` — `src/parse.ts`: the infix front end (sugar;
 * never the API — the JSON `renown-algebra/1` AST from `./ast.ts` is).
 *
 * Contract: specs/contracts/r2-interfaces.md §1.2 (the EBNF grammar, pins
 * 1-4), §1.1 (the AST this front end produces), §5 (RA002). Normative:
 * renown-extensions-proposal.md §4.2 (concrete syntax).
 *
 * `selectorLexeme` is exactly the m2 `parseSelector` body (optional `^`
 * prefix, name plus at most one modifier via renown-core `parseRagLexeme`):
 * this module never re-implements that grammar, it only finds where a
 * lexeme's characters end in the surrounding infix text and hands the
 * substring to `parseSelector`. A bare `~modifierLexeme` reuses the same
 * `parseRagLexeme` primitive under a placeholder name (the `renown-index`
 * `cli.ts` `denotationOf` precedent), since a modifier alone is not a lexeme.
 *
 * Recursive descent, one exception type (`ParseFailure`, offset + reason)
 * caught once at the `parseInfix` boundary and turned into the RA002
 * `AstOutcome` — never thrown across the public boundary. Pure module: no IO.
 */
import { parseRagLexeme, type Modifier } from "@soverain/renown-core";
import { parseSelector } from "@soverain/renown-index";

import type { AlgebraAst, AlgebraPred, AlgebraSetExpr, AstOutcome, RaIssue } from "./ast.js";

// ─── lexeme-boundary scanning (shared by selectorLexeme and modifierLexeme) ──

/** `[a-z]+` name-segment grammar, matched as a *prefix* (unanchored at the end). */
const IDENT_PREFIX = /^[a-z]+(?:[-_](?:[a-z]+|[0-9]+))*/;

function identifierAt(text: string, pos: number): string | null {
  const match = IDENT_PREFIX.exec(text.slice(pos));
  return match === null ? null : match[0];
}

/**
 * Finds the end of a modifier suffix starting immediately at `pos` (no
 * intervening whitespace — a lexeme is one contiguous token). Numerals never
 * contain `,[](){}` (renown-core's `numeralSource`), so a `[`/`(` opener
 * closes at the *first* `]` or `)` and `{` closes at the first `}` — no
 * nesting is possible. Returns `pos` unchanged when no modifier follows.
 */
function modifierSuffixEnd(text: string, pos: number): number {
  const ch = text[pos];
  if (ch === undefined) return pos;

  if (ch >= "0" && ch <= "9") {
    let i = pos;
    while (i < text.length) {
      const c = text[i];
      if (c === undefined || c < "0" || c > "9") break;
      i++;
    }
    return i;
  }

  if (ch === "[" || ch === "(") {
    let i = pos + 1;
    while (i < text.length && text[i] !== "]" && text[i] !== ")") i++;
    return i < text.length ? i + 1 : i;
  }

  if (ch === "{") {
    let i = pos + 1;
    while (i < text.length && text[i] !== "}") i++;
    return i < text.length ? i + 1 : i;
  }

  return pos;
}

// ─── the recursive-descent parser ────────────────────────────────────────────

class ParseFailure extends Error {
  readonly offset: number;

  constructor(offset: number, reason: string) {
    super(reason);
    this.offset = offset;
  }
}

class Parser {
  pos = 0;

  constructor(private readonly text: string) {}

  private peek(): string | undefined {
    return this.text[this.pos];
  }

  atEnd(): boolean {
    return this.pos >= this.text.length;
  }

  skipWs(): void {
    while (!this.atEnd()) {
      const ch = this.text[this.pos];
      if (ch === undefined || !/\s/.test(ch)) break;
      this.pos++;
    }
  }

  private expectChar(ch: string): void {
    this.skipWs();
    if (this.peek() !== ch) {
      throw new ParseFailure(this.pos, `expected \`${ch}\``);
    }
    this.pos++;
  }

  private isFollowedByOpenParen(fromPos: number): boolean {
    let i = fromPos;
    while (i < this.text.length) {
      const c = this.text[i];
      if (c === undefined || !/\s/.test(c)) break;
      i++;
    }
    return this.text[i] === "(";
  }

  private scanIdentifier(): string {
    this.skipWs();
    const id = identifierAt(this.text, this.pos);
    if (id === null) {
      throw new ParseFailure(this.pos, "expected an identifier");
    }
    this.pos += id.length;
    return id;
  }

  /** A modifier alone, after `~` — no name prefix (the `denotationOf` precedent). */
  private parseModifierLexeme(): Modifier {
    this.skipWs();
    const start = this.pos;
    const end = modifierSuffixEnd(this.text, start);
    if (end === start) {
      throw new ParseFailure(start, "expected a modifier (`[..]`, `(..)`, `{..}`, or a bare integer)");
    }
    const modifierText = this.text.slice(start, end);
    this.pos = end;
    const parsed = parseRagLexeme(`x${modifierText}`);
    if (parsed === null || parsed.modifier === null) {
      throw new ParseFailure(start, `\`${modifierText}\` is not a valid modifier`);
    }
    return parsed.modifier;
  }

  // ─── setExpr := setUnion ; setUnion := setDiff ("|" setDiff)* ; ───────────

  parseSetExpr(): AlgebraSetExpr {
    const args: AlgebraSetExpr[] = [this.parseSetDiff()];
    for (;;) {
      this.skipWs();
      if (this.peek() !== "|") break;
      this.pos++;
      args.push(this.parseSetDiff());
    }
    return args.length === 1 ? (args[0] as AlgebraSetExpr) : { op: "union", args };
  }

  // ─── setDiff := setInter ("\" setInter)* ; (left-assoc) ───────────────────

  private parseSetDiff(): AlgebraSetExpr {
    let left = this.parseSetInter();
    for (;;) {
      this.skipWs();
      if (this.peek() !== "\\") break;
      this.pos++;
      const right = this.parseSetInter();
      left = { op: "difference", left, right };
    }
    return left;
  }

  // ─── setInter := setAtom ("&" setAtom)* ; ──────────────────────────────────

  private parseSetInter(): AlgebraSetExpr {
    const args: AlgebraSetExpr[] = [this.parseSetAtom()];
    for (;;) {
      this.skipWs();
      if (this.peek() !== "&") break;
      this.pos++;
      args.push(this.parseSetAtom());
    }
    return args.length === 1 ? (args[0] as AlgebraSetExpr) : { op: "intersect", args };
  }

  // ─── setAtom := written(pred) | scope(pred) | carrier(pred) | all() | "(" setExpr ")" ─

  private parseSetAtom(): AlgebraSetExpr {
    this.skipWs();
    const start = this.pos;

    if (this.peek() === "(") {
      this.pos++;
      const inner = this.parseSetExpr();
      this.expectChar(")");
      return inner;
    }

    const name = identifierAt(this.text, this.pos);
    if (name === null) {
      throw new ParseFailure(start, "expected a set expression (`written(`, `scope(`, `carrier(`, `all(`, or `(`)");
    }
    const nameEnd = this.pos + name.length;

    if (name === "written" || name === "scope" || name === "carrier") {
      if (!this.isFollowedByOpenParen(nameEnd)) {
        throw new ParseFailure(start, `\`${name}\` must be followed by \`(\``);
      }
      this.pos = nameEnd;
      this.expectChar("(");
      const pred = this.parsePred();
      this.expectChar(")");
      return { op: name, pred };
    }

    if (name === "all") {
      if (!this.isFollowedByOpenParen(nameEnd)) {
        throw new ParseFailure(start, "`all` must be followed by `()`");
      }
      this.pos = nameEnd;
      this.expectChar("(");
      this.skipWs();
      if (this.peek() !== ")") {
        throw new ParseFailure(this.pos, "`all()` takes no arguments");
      }
      this.pos++;
      return { op: "all" };
    }

    throw new ParseFailure(start, `expected \`written\`, \`scope\`, \`carrier\`, or \`all\`, found \`${name}\``);
  }

  // ─── pred := orPred ; orPred := andPred ("|" andPred)* ; ──────────────────

  private parsePred(): AlgebraPred {
    return this.parseOrPred();
  }

  private parseOrPred(): AlgebraPred {
    const args: AlgebraPred[] = [this.parseAndPred()];
    for (;;) {
      this.skipWs();
      if (this.peek() !== "|") break;
      this.pos++;
      args.push(this.parseAndPred());
    }
    return args.length === 1 ? (args[0] as AlgebraPred) : { op: "or", args };
  }

  // ─── andPred := notPred ("&" notPred)* ; ───────────────────────────────────

  private parseAndPred(): AlgebraPred {
    const args: AlgebraPred[] = [this.parseNotPred()];
    for (;;) {
      this.skipWs();
      if (this.peek() !== "&") break;
      this.pos++;
      args.push(this.parseNotPred());
    }
    return args.length === 1 ? (args[0] as AlgebraPred) : { op: "and", args };
  }

  // ─── notPred := "!" notPred | predAtom ; ───────────────────────────────────

  private parseNotPred(): AlgebraPred {
    this.skipWs();
    if (this.peek() === "!") {
      this.pos++;
      const arg = this.parseNotPred();
      return { op: "not", arg };
    }
    return this.parsePredAtom();
  }

  // ─── predAtom := meta(pred) | dim(ident (,name)?)~modifierLexeme ──────────
  //              | selectorLexeme ("~" modifierLexeme)? | "(" pred ")" ;

  private parsePredAtom(): AlgebraPred {
    this.skipWs();
    const start = this.pos;

    if (this.peek() === "(") {
      this.pos++;
      const inner = this.parsePred();
      this.expectChar(")");
      return inner;
    }

    const hasCaret = this.text[this.pos] === "^";
    const scanFrom = hasCaret ? this.pos + 1 : this.pos;
    const name = identifierAt(this.text, scanFrom);
    if (name === null) {
      throw new ParseFailure(start, "expected a predicate (a selector, `meta(`, `dim(`, or `(`)");
    }
    const nameEnd = scanFrom + name.length;

    if (!hasCaret && name === "meta" && this.isFollowedByOpenParen(nameEnd)) {
      this.pos = nameEnd;
      this.expectChar("(");
      const arg = this.parsePred();
      this.expectChar(")");
      return { op: "meta", arg };
    }

    if (!hasCaret && name === "dim" && this.isFollowedByOpenParen(nameEnd)) {
      this.pos = nameEnd;
      this.expectChar("(");
      const dimension = this.scanIdentifier();
      let restrict: string | null = null;
      this.skipWs();
      if (this.peek() === ",") {
        this.pos++;
        restrict = this.scanIdentifier();
      }
      this.expectChar(")");
      this.expectChar("~");
      const denotation = this.parseModifierLexeme();
      return { op: "dimension", dimension, denotation, name: restrict };
    }

    return this.finishSelectorPred(start, nameEnd);
  }

  private finishSelectorPred(start: number, nameEnd: number): AlgebraPred {
    const modifierEnd = modifierSuffixEnd(this.text, nameEnd);
    this.pos = modifierEnd;
    const lexemeText = this.text.slice(start, modifierEnd);

    const outcome = parseSelector(lexemeText);
    if (!outcome.ok) {
      throw new ParseFailure(start, `\`${lexemeText}\` is not a valid selector`);
    }
    const selector = outcome.selector;
    if (selector.kind !== "name") {
      throw new ParseFailure(start, `\`${lexemeText}\` is not a name selector`);
    }

    this.skipWs();
    if (this.peek() === "~") {
      const tildeOffset = this.pos;
      if (selector.modifier !== null) {
        throw new ParseFailure(tildeOffset, "`~` cannot follow a selector that already carries a modifier");
      }
      this.pos++;
      const modifier = this.parseModifierLexeme();
      return { op: "overlap", name: selector.name, modifier };
    }
    return { op: "exact", name: selector.name, modifier: selector.modifier };
  }
}

// ─── §1.2.4 parseInfix ────────────────────────────────────────────────────────

function caretExcerpt(text: string, offset: number): string {
  const clamped = Math.max(0, Math.min(offset, text.length));
  return `${text}\n${" ".repeat(clamped)}^`;
}

function toRaIssue(text: string, failure: ParseFailure): RaIssue {
  const offset = Math.max(0, Math.min(failure.offset, text.length));
  return {
    code: "RA002",
    message: `${failure.message} at offset ${offset}:\n${caretExcerpt(text, offset)}`,
    offset,
  };
}

/**
 * The infix front end's entry point (§1.2.4): recursive descent per the pinned
 * EBNF, offsets tracked throughout as 0-based char positions into `text`.
 * Never throws — every `ParseFailure` raised while descending is caught here
 * and reported as a single RA002 issue with its offset and a caret excerpt.
 */
export function parseInfix(text: string): AstOutcome {
  const parser = new Parser(text);
  try {
    const expr = parser.parseSetExpr();
    parser.skipWs();
    if (!parser.atEnd()) {
      throw new ParseFailure(parser.pos, "unexpected trailing input after a complete expression");
    }
    return { ok: true, ast: { schema: "renown-algebra/1", expr } };
  } catch (thrown) {
    if (thrown instanceof ParseFailure) {
      return { ok: false, errors: [toRaIssue(text, thrown)] };
    }
    throw thrown;
  }
}

// ─── §1.2.4 formatInfix — canonical infix rendering ──────────────────────────

const SET_PREC: Record<AlgebraSetExpr["op"], number> = {
  written: 4,
  scope: 4,
  carrier: 4,
  all: 4,
  union: 1,
  difference: 2,
  intersect: 3,
};

const PRED_PREC: Record<AlgebraPred["op"], number> = {
  exact: 4,
  overlap: 4,
  dimension: 4,
  meta: 4,
  not: 3,
  and: 2,
  or: 1,
};

function renderModifier(modifier: Modifier): string {
  switch (modifier.kind) {
    case "scalar":
      return `[${modifier.value}]`;
    case "interval":
      return `${modifier.lowerClosed ? "[" : "("}${modifier.lower},${modifier.upper}${modifier.upperClosed ? "]" : ")"}`;
    case "set":
      return `{${modifier.values.join(",")}}`;
  }
}

/** The full predicate grammar, safe unwrapped inside a call's own `(` `)`. */
function renderPred(pred: AlgebraPred): string {
  switch (pred.op) {
    case "exact":
      return pred.modifier === null ? pred.name : `${pred.name}${renderModifier(pred.modifier)}`;
    case "overlap":
      return `${pred.name}~${renderModifier(pred.modifier)}`;
    case "dimension": {
      const restrict = pred.name === null ? "" : `,${pred.name}`;
      return `dim(${pred.dimension}${restrict})~${renderModifier(pred.denotation)}`;
    }
    case "and":
      return pred.args.map((arg) => renderPredOperand(arg, 2, true)).join(" & ");
    case "or":
      return pred.args.map((arg) => renderPredOperand(arg, 1, true)).join(" | ");
    case "not":
      return `!${renderPredOperand(pred.arg, 3, false)}`;
    case "meta":
      return `meta(${renderPred(pred.arg)})`;
  }
}

/**
 * Wraps `pred` in parens when omitting them would change the tree on
 * re-parse: lower precedence always needs it; equal precedence needs it too
 * for `and`/`or` (both flatten same-op chains during parsing — an
 * un-parenthesized nested `and` under `and` would merge into one wider arg
 * list) but not for `not` (prefix, so `!!a` re-parses unambiguously).
 */
function renderPredOperand(pred: AlgebraPred, parentPrec: number, forceParenOnEqual: boolean): string {
  const childPrec = PRED_PREC[pred.op];
  const needsParens = childPrec < parentPrec || (childPrec === parentPrec && forceParenOnEqual);
  const rendered = renderPred(pred);
  return needsParens ? `(${rendered})` : rendered;
}

/** The full set-expression grammar, safe unwrapped at the very top / inside a call's `(` `)`. */
function renderSetExpr(expr: AlgebraSetExpr): string {
  switch (expr.op) {
    case "written":
      return `written(${renderPred(expr.pred)})`;
    case "scope":
      return `scope(${renderPred(expr.pred)})`;
    case "carrier":
      return `carrier(${renderPred(expr.pred)})`;
    case "all":
      return "all()";
    case "union":
      return expr.args.map((arg) => renderSetOperand(arg, 1, true)).join(" | ");
    case "intersect":
      return expr.args.map((arg) => renderSetOperand(arg, 3, true)).join(" & ");
    case "difference":
      // `\` left-associates: a same-precedence *left* child nests without
      // parens (the natural left-assoc shape); the *right* child always
      // needs them if it is itself a `difference` (else re-parsing would
      // re-associate it), which is exactly the equal-precedence case.
      return `${renderSetOperand(expr.left, 2, false)} \\ ${renderSetOperand(expr.right, 2, true)}`;
  }
}

function renderSetOperand(expr: AlgebraSetExpr, parentPrec: number, forceParenOnEqual: boolean): string {
  const childPrec = SET_PREC[expr.op];
  const needsParens = childPrec < parentPrec || (childPrec === parentPrec && forceParenOnEqual);
  const rendered = renderSetExpr(expr);
  return needsParens ? `(${rendered})` : rendered;
}

/**
 * Canonical infix rendering (§1.2.4): `parseInfix(formatInfix(a))` is
 * structurally `a` for every valid AST — the round-trip property is a
 * consequence of `render*Operand` adding parens at exactly the spots where
 * omitting them would change what re-parsing produces (see its doc comment).
 */
export function formatInfix(ast: AlgebraAst): string {
  return renderSetExpr(ast.expr);
}
