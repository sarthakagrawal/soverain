#!/usr/bin/env bun
/**
 * `@soverain/renown-algebra` — `src/cli.ts`: `renown algebra`.
 *
 * Contract: specs/contracts/r2-interfaces.rn §1.5 (flags, the FROZEN
 * `renown-algebra-result/1` envelope, exit codes, the mandatory non-json
 * `fragment:` header, the I15 hard separation law — enforced upstream by
 * `./ast.ts` never declaring a similarity/embedding/judge node, so no CLI
 * branch here has to special-case it), r1 §2.1.2 (the future-package seam:
 * the frozen `renown-index` router dispatches here via a computed
 * `await import("@soverain/renown-algebra")`, calling this module's
 * `runCli` with the arguments *after* the `algebra` verb — this file never
 * sees the verb token itself), m2 §2.5 (the `--root` walk-up default,
 * reimplemented here against the `corpora` table rather than imported,
 * mirroring `renown-index/src/cli.ts`'s own `resolveRoot` — a different
 * package's CLI internals are not a dependency surface, per the duplication
 * discipline `eval.ts` and `sql-oracle.ts` already state for themselves).
 *
 * `node:util.parseArgs` + `node:fs` for argv/stdin/root-resolution; the rest
 * (`./ast.js`, `./parse.js`, `./eval.js`) supplies the actual algebra. This
 * is the package's one impure module.
 */
import { readFileSync, realpathSync } from "node:fs";
import { parseArgs } from "node:util";

import { openIndex, type IndexHandle, type OpenIndexOptions } from "@soverain/renown-index";

import {
  RenownAlgebraError,
  astLeaves,
  parseAstJson,
  type AlgebraAst,
  type AlgebraPred,
  type AstOutcome,
  type RaIssue,
} from "./ast.js";
import { parseInfix } from "./parse.js";
import { evaluate, type AlgebraResult, type EvalOutcome } from "./eval.js";

// ─── Exit codes (§1.5: 0 evaluated · 1 never · 2 usage/parse/environment) ───

const EXIT_OK = 0;
const EXIT_USAGE = 2;

const SCHEMA = "renown-algebra-result/1";

// ─── Reporting ───────────────────────────────────────────────────────────────

function fail(message: string): number {
  process.stderr.write(`renown algebra: ${message}\n`);
  return EXIT_USAGE;
}

function emitJsonLine(payload: unknown): void {
  process.stdout.write(`${JSON.stringify(payload)}\n`);
}

function reportFailure(errors: readonly RaIssue[], json: boolean): number {
  if (json) emitJsonLine({ ok: false, schema: SCHEMA, errors });
  else for (const item of errors) process.stderr.write(`renown algebra: ${item.code}: ${item.message}\n`);
  return EXIT_USAGE;
}

interface LeafOut {
  readonly index: number;
  readonly op: string;
  readonly lexeme: string;
}

function reportSuccess(result: AlgebraResult, ast: AlgebraAst, leaves: readonly LeafOut[], json: boolean): number {
  if (json) {
    emitJsonLine({
      ok: true,
      schema: SCHEMA,
      plan: { fragment: result.fragment, ast, leaves },
      matches: result.matches,
      coverage: result.coverage,
      corpus: result.corpus,
    });
  } else {
    // Unpinned except for the mandatory `fragment:` header (§1.5, G7).
    process.stdout.write(`fragment: ${result.fragment}\n`);
    for (const match of result.matches) {
      process.stdout.write(`${match.span.path}:${match.span.startLine}  ${match.sequenceId}\n`);
    }
    process.stdout.write(
      `${result.matches.length} match(es) over ${result.corpus.documents} document(s), ${result.corpus.failed} failed\n`,
    );
  }
  return EXIT_OK;
}

// ─── §1.1 leaf lexeme rendering (the `plan.leaves[].lexeme` projection) ─────
// Deliberately duplicated from `parse.ts`'s (unexported) `renderPred`
// machinery rather than shared: `parse.ts` renders a full predicate tree for
// round-trip infix, this renders exactly one selector-bearing leaf for
// provenance display — different job, same modifier grammar.

function renderModifierLexeme(modifier: {
  readonly kind: "scalar" | "interval" | "set";
  readonly value?: string;
  readonly lower?: string;
  readonly upper?: string;
  readonly lowerClosed?: boolean;
  readonly upperClosed?: boolean;
  readonly values?: readonly string[];
}): string {
  switch (modifier.kind) {
    case "scalar":
      return `[${modifier.value}]`;
    case "interval":
      return `${modifier.lowerClosed ? "[" : "("}${modifier.lower},${modifier.upper}${modifier.upperClosed ? "]" : ")"}`;
    case "set":
      return `{${(modifier.values ?? []).join(",")}}`;
  }
}

function leafOpLexeme(pred: AlgebraPred): { readonly op: string; readonly lexeme: string } {
  switch (pred.op) {
    case "exact":
      return {
        op: "exact",
        lexeme: pred.modifier === null ? pred.name : `${pred.name}${renderModifierLexeme(pred.modifier)}`,
      };
    case "overlap":
      return { op: "overlap", lexeme: `${pred.name}~${renderModifierLexeme(pred.modifier)}` };
    case "dimension": {
      const restrict = pred.name === null ? "" : `,${pred.name}`;
      return {
        op: "dimension",
        lexeme: `dim(${pred.dimension}${restrict})~${renderModifierLexeme(pred.denotation)}`,
      };
    }
    default:
      // `astLeaves` (§1.1) only ever yields exact/overlap/dimension leaves.
      throw new RenownAlgebraError("RA005", `unexpected non-leaf predicate op '${pred.op}' from astLeaves`);
  }
}

// ─── §2.5 (m2) `--root` walk-up default, reimplemented against `corpora` ────

function parentOf(directory: string): string {
  const cut = directory.lastIndexOf("/");
  if (cut < 0) return directory;
  if (cut === 0) return "/";
  return directory.slice(0, cut);
}

function isIndexed(handle: IndexHandle, root: string): boolean {
  return handle.db.prepare("SELECT corpus_id FROM corpora WHERE root = ?").get(root) !== undefined;
}

type RootOutcome = { readonly ok: true; readonly root: string } | { readonly ok: false; readonly issue: RaIssue };

/**
 * `--root` walk-up default (m2 §2.5): the nearest ancestor of cwd registered
 * as a corpus root; none → the RX003 verdict, wrapped here as RA005 (§1.5).
 * An explicit `--root` is taken as given — whether it is indexed is
 * `evaluate`'s own verdict to throw (its `openContext`, already RA005),
 * exactly as `renown-index/src/cli.ts`'s `resolveRoot` defers to `query`'s.
 */
function resolveRoot(handle: IndexHandle, requested: string | undefined): RootOutcome {
  const start = requested ?? process.cwd();
  let current: string;
  try {
    current = realpathSync(start);
  } catch (thrown) {
    return {
      ok: false,
      issue: { code: "RA005", message: `corpus root is not resolvable: ${(thrown as Error).message}` },
    };
  }

  if (requested !== undefined) return { ok: true, root: current };

  for (;;) {
    if (isIndexed(handle, current)) return { ok: true, root: current };
    const parent = parentOf(current);
    if (parent === current) break;
    current = parent;
  }
  return { ok: false, issue: { code: "RA005", message: `no indexed corpus at or above '${start}'` } };
}

// ─── The index database ──────────────────────────────────────────────────────

function indexOptions(db: string | undefined, env: Readonly<Record<string, string | undefined>>): OpenIndexOptions {
  return db === undefined ? { env } : { db, env };
}

// ─── Entry point ─────────────────────────────────────────────────────────────

interface Values {
  readonly ast?: boolean | undefined;
  readonly root?: string | undefined;
  readonly db?: string | undefined;
  readonly under?: string | undefined;
  readonly json?: boolean | undefined;
}

/**
 * `renown algebra <expr | -> [--ast] [--root <path>] [--db <path>]
 * [--under <prefix>] [--json]` (§1.5). `argv` is the r1 §2.1.2 future-package
 * seam, `[verb, ...rest]`: the router hands this the `algebra` verb token
 * followed by everything after it. This package owns exactly one verb, so the
 * leading token is dropped when present rather than dispatched on; a caller
 * that hands over the bare `rest` (this package's own pre-seam callers) still
 * works, since no expression operand is spelled `algebra`.
 */
export async function runCli(argv: readonly string[], env: Readonly<Record<string, string | undefined>>): Promise<number> {
  const args = argv[0] === "algebra" ? argv.slice(1) : argv;
  let values: Values;
  let positionals: string[];
  try {
    const parsed = parseArgs({
      args: args as string[],
      options: {
        ast: { type: "boolean" },
        root: { type: "string" },
        db: { type: "string" },
        under: { type: "string" },
        json: { type: "boolean" },
      },
      allowPositionals: true,
      strict: true,
    });
    values = parsed.values;
    positionals = parsed.positionals;
  } catch (error) {
    return fail(error instanceof Error ? error.message : "could not parse arguments");
  }

  const json = values.json === true;
  const [source, ...extra] = positionals;
  if (source === undefined) return fail("algebra needs an <expr> operand (or `-` to read stdin)");
  if (extra.length > 0) return fail(`unexpected operand '${extra[0]}'`);

  let sourceText: string;
  try {
    sourceText = source === "-" ? readFileSync(0, "utf8") : source;
  } catch (error) {
    return fail(error instanceof Error ? error.message : "could not read stdin");
  }

  const parsedAst: AstOutcome = values.ast === true ? parseAstJson(sourceText) : parseInfix(sourceText);
  if (!parsedAst.ok) return reportFailure(parsedAst.errors, json);

  const ast = parsedAst.ast;
  const leaves: readonly LeafOut[] = astLeaves(ast).map(({ index, pred }) => ({ index, ...leafOpLexeme(pred) }));

  let handle: IndexHandle;
  try {
    handle = openIndex(indexOptions(values.db, env));
  } catch (error) {
    return reportFailure(
      [{ code: "RA005", message: error instanceof Error ? error.message : "could not open the index" }],
      json,
    );
  }

  try {
    const root = resolveRoot(handle, values.root);
    if (!root.ok) return reportFailure([root.issue], json);

    let outcome: EvalOutcome;
    try {
      outcome = evaluate(handle, root.root, ast, values.under === undefined ? undefined : { under: values.under });
    } catch (error) {
      if (error instanceof RenownAlgebraError) {
        return reportFailure([{ code: error.code, message: error.message }], json);
      }
      throw error;
    }
    if (!outcome.ok) return reportFailure(outcome.errors, json);

    return reportSuccess(outcome.result, ast, leaves, json);
  } finally {
    handle.close();
  }
}
