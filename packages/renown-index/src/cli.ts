#!/usr/bin/env bun
/**
 * `@soverain/renown-index` — the unified `renown` front door (dev CLI).
 *
 * Contract: specs/contracts/m2-interfaces.md §2.5 — four verbs,
 *
 *   renown check <file> [--profile <name>] [--json]
 *   renown strip <file> [--profile <name>] [--json]
 *   renown index <root> [--db <path>] [--json]
 *   renown query (--written <sel> | --scope <sel-or-path/> | --inspect <ref>)
 *                [--reverse] [--under <prefix>] [--exact | --overlap | --field]
 *                [--dimension <name>] [--root <path>] [--db <path>] [--json]
 *
 * `node:util.parseArgs` + `node:fs` only. Exit codes: `0` ok · `1`
 * diagnostics/failed documents reported · `2` usage/environment/IO error.
 *
 * Four properties are worth stating outright, because each of them is a pin
 * rather than a preference:
 *
 * 1. **`check` and `strip` are byte-identical to the renown-core bin** (§2.5,
 *    m1-interfaces §1.7). They are re-implemented here against renown-core's
 *    *exported* surface — `parseDocument`, `stripDocument`, `validateGraph`,
 *    `profileForPath` — rather than shelled out to, and the conformance
 *    cross-check (§5.2) compares the two CLIs' bytes over the same fixtures.
 *    That is why the two verbs below read as a transcription of m1 §1.7: the
 *    diagnostic order, the `--json` shapes, the raw `strip` pipe, and the
 *    "unknown verb / missing file exits 2" verdicts are all pinned behavior,
 *    and `checkpoints/m1-demo.sh` runs against this front door.
 * 2. **`*` is a name-position wildcard, not a selector.** The dimension
 *    selector's denotation rides the lexeme (§2.5: `--written '*[0,0.2]'
 *    --dimension confidence`), so `*` is only meaningful with `--dimension` and
 *    is RX004 without it. A *named* lexeme with `--dimension` additionally
 *    restricts the answer to that name, which is applied here — after the
 *    query — because §2.4's `DimensionSelector` carries a dimension and a
 *    denotation and nothing else, and this CLI does not widen it.
 * 3. **`--scope` is overloaded on purpose, and the overload is decided by
 *    syntax alone** (§2.5): a value that neither starts with `^` nor omits a
 *    trailing `/` is a path filter — sugar for `--under` — and it then needs a
 *    real query kind (`--written` or `--inspect`) to filter. Everything else is
 *    a scope-search selector. This is what makes the dev_plan demo line
 *    `renown query --scope specs/ --written '^scope'` a written search.
 * 4. **A query with no `--root` walks up** (§2.5): the nearest ancestor of the
 *    cwd registered as a corpus root answers, and no registered ancestor is
 *    RX003 rather than an empty result — "nothing is written here" and "this
 *    corpus was never indexed" are different answers.
 *
 * This module is the only impure module in the package (argv, env, fs,
 * stdout/stderr, `process.exitCode`) and is deliberately NOT re-exported from
 * `index.ts` (§2.5).
 */
import { readFileSync, realpathSync } from "node:fs";
import { parseArgs } from "node:util";

import {
  markdownProfile,
  parseDocument,
  parseRagLexeme,
  profileForPath,
  stripDocument,
  textProfile,
  validateGraph,
  type DocumentId,
  type HostProfile,
  type Modifier,
  type RenownDiagnostic,
} from "@soverain/renown-core";

import { RenownIndexError, type RxIssue } from "./errors.js";
import { indexCorpus, type IndexReport } from "./indexer.js";
import {
  inspectOccurrence,
  inspectReverse,
  parseSelector,
  queryScope,
  queryWritten,
  type Coverage,
  type QueryOptions,
  type RagTreeOut,
  type ScopeContribution,
  type ScopeMatch,
  type Selector,
  type SelectorMode,
  type SpanOut,
  type WrittenMatch,
} from "./query.js";
import { openIndex, type IndexHandle, type OpenIndexOptions } from "./schema.js";

// ─── Exit codes (§2.5) ───────────────────────────────────────────────────────

const EXIT_OK = 0;
const EXIT_DIAGNOSTICS = 1;
const EXIT_USAGE = 2;

const USAGE = [
  "usage:",
  "  renown check <file> [--profile <markdown|text>] [--json]",
  "  renown strip <file> [--profile <markdown|text>] [--json]",
  "  renown index <root> [--db <path>] [--json]",
  "  renown query (--written <sel> | --scope <sel-or-path/> | --inspect <ref>) [--reverse]",
  "               [--under <prefix>] [--exact | --overlap] [--dimension <name>]",
  "               [--root <path>] [--db <path>] [--json]",
].join("\n");

/** The M1 profile registry (§1.2, m1 §1.7); `HostProfileName` is its key set. */
const PROFILES: { readonly markdown: HostProfile; readonly text: HostProfile } = {
  markdown: markdownProfile,
  text: textProfile,
};

function isProfileName(name: string): name is keyof typeof PROFILES {
  return name === "markdown" || name === "text";
}

// ─── Reporting ───────────────────────────────────────────────────────────────

function fail(message: string): number {
  process.stderr.write(`renown: ${message}\n${USAGE}\n`);
  return EXIT_USAGE;
}

function emitJsonLine(payload: unknown): void {
  process.stdout.write(`${JSON.stringify(payload)}\n`);
}

/**
 * RX-class problems are recorded outcomes, not usage mistakes, so they carry
 * their code out: `{"ok":false,"errors":[RxIssue…]}` under `--json`, one
 * `code path: message` line on stderr otherwise. Every one of them is an
 * environment or selector verdict, which §2.5 exits `2` for.
 */
function reportIssues(errors: readonly RxIssue[], json: boolean): number {
  if (json) emitJsonLine({ ok: false, errors });
  else for (const item of errors) process.stderr.write(`renown: ${item.code} ${item.path}: ${item.message}\n`);
  return EXIT_USAGE;
}

/**
 * A thrown failure is the fail-closed environment path (§0 error style): RX002
 * from `openIndex`, or an SQ-class `SqliteError` about a driver or a path. The
 * code is surfaced when there is one; the verdict is exit 2 either way.
 */
function reportThrown(error: unknown): number {
  const code = error instanceof RenownIndexError ? `${error.code}: ` : "";
  const message = error instanceof Error ? error.message : "could not open the index";
  process.stderr.write(`renown: ${code}${message}\n`);
  return EXIT_USAGE;
}

function issue(code: RxIssue["code"], path: string, message: string): RxIssue {
  return { code, path, message };
}

// ─── check | strip: m1-interfaces §1.7, byte for byte ────────────────────────

/** One human line per diagnostic; `null` spans (RN101) print without a line. */
function renderDiagnostic(file: string, diagnostic: RenownDiagnostic): string {
  const where = diagnostic.span === null ? file : `${file}:${diagnostic.span.startLine}`;
  return `${where}: ${diagnostic.severity} ${diagnostic.code}: ${diagnostic.message}\n`;
}

function reportDiagnostics(file: string, diagnostics: readonly RenownDiagnostic[]): void {
  for (const diagnostic of diagnostics) process.stderr.write(renderDiagnostic(file, diagnostic));
}

/** RN101: no profile for the path/extension and none supplied (H10, m1 §4.1). */
function unknownProfileDiagnostic(file: string): RenownDiagnostic {
  return {
    code: "RN101",
    severity: "error",
    message: `no host profile for '${file}'; pass --profile <markdown|text>`,
    span: null,
  };
}

type Resolution =
  | { readonly ok: true; readonly source: string; readonly profile: HostProfile }
  | { readonly ok: false; readonly diagnostics: readonly RenownDiagnostic[] };

/**
 * Read the file, then pick the profile. The order matters: an unreadable path
 * (missing file, directory) is an IO error the caller turns into exit 2, and
 * that verdict must not be pre-empted by the extension dispatch — a directory
 * has no extension either.
 */
function resolve(file: string, requested: string | undefined): Resolution {
  const source = readFileSync(file, "utf8");
  const profile = requested === undefined ? profileForPath(file) : PROFILES[requested as keyof typeof PROFILES];
  if (profile === null) return { ok: false, diagnostics: [unknownProfileDiagnostic(file)] };
  return { ok: true, source, profile };
}

function runCheck(file: string, resolution: Resolution, json: boolean): number {
  if (!resolution.ok) {
    if (json) emitJsonLine({ ok: false, diagnostics: resolution.diagnostics });
    else reportDiagnostics(file, resolution.diagnostics);
    return EXIT_DIAGNOSTICS;
  }

  const documentId = file as DocumentId;
  const outcome = parseDocument(resolution.source, { documentId, profile: resolution.profile });
  if (!outcome.ok) {
    if (json) emitJsonLine({ ok: false, diagnostics: outcome.diagnostics });
    else reportDiagnostics(file, outcome.diagnostics);
    return EXIT_DIAGNOSTICS;
  }

  // `check` = partition + parse + validateGraph (m1 §1.7). An accepted parse
  // always yields a valid graph (m1 §1.3, a conformance property), so a
  // violation here is an internal breach rather than an authoring error: it has
  // no RN-class code, so it is reported in full on stderr and only its verdict
  // reaches the pinned `--json` shape.
  const violations = validateGraph(outcome.graph);
  for (const violation of violations) {
    process.stderr.write(`${file}: error ${violation.invariant}: ${violation.message}\n`);
  }

  const ok = violations.length === 0;
  if (json) emitJsonLine({ ok, diagnostics: outcome.lints });
  else reportDiagnostics(file, outcome.lints);
  return ok ? EXIT_OK : EXIT_DIAGNOSTICS;
}

function runStrip(file: string, resolution: Resolution, json: boolean): number {
  if (!resolution.ok) {
    if (json) emitJsonLine({ ok: false, diagnostics: resolution.diagnostics });
    else reportDiagnostics(file, resolution.diagnostics);
    return EXIT_DIAGNOSTICS;
  }

  const documentId = file as DocumentId;
  const outcome = stripDocument(resolution.source, { documentId, profile: resolution.profile });
  if (!outcome.ok) {
    if (json) emitJsonLine({ ok: false, diagnostics: outcome.diagnostics });
    else reportDiagnostics(file, outcome.diagnostics);
    return EXIT_DIAGNOSTICS;
  }

  // Lints are `check`'s business: the pinned strip shape carries `output` and
  // nothing else (m1 §1.7), and the raw path has to stay pipe-clean for
  // `renown strip f.rn | diff - f.md`.
  if (json) emitJsonLine({ ok: true, output: outcome.output });
  else process.stdout.write(outcome.output);
  return EXIT_OK;
}

function runDocumentVerb(
  verb: "check" | "strip",
  operands: readonly string[],
  requested: string | undefined,
  json: boolean,
): number {
  const [file, ...extra] = operands;
  if (file === undefined) return fail(`${verb} needs a <file> operand`);
  if (extra.length > 0) return fail(`unexpected operand '${extra[0]}'`);
  if (requested !== undefined && !isProfileName(requested)) {
    return fail(`unknown profile '${requested}' (expected markdown or text)`);
  }

  let resolution: Resolution;
  try {
    resolution = resolve(file, requested);
  } catch (error) {
    process.stderr.write(`renown: ${error instanceof Error ? error.message : `cannot read '${file}'`}\n`);
    return EXIT_USAGE;
  }

  return verb === "check" ? runCheck(file, resolution, json) : runStrip(file, resolution, json);
}

// ─── The index database ──────────────────────────────────────────────────────

/** §1.4 resolution unless `--db` names a file outright. */
function indexOptions(db: string | undefined): OpenIndexOptions {
  return db === undefined ? { env: process.env } : { db, env: process.env };
}

/**
 * The failed documents of one corpus, read back from the table the indexer
 * wrote: `IndexReport` counts *this run's* failures, but a document that failed
 * earlier and has not changed since is skipped, and it is still failed. The
 * `--json` list and the exit code both answer "does this corpus hold a failed
 * document?", so both read the stored state (§2.5, renown-spec §9.8).
 */
interface FailedDocument {
  readonly path: string;
  readonly diagnostics: readonly RenownDiagnostic[];
}

function failedDocuments(handle: IndexHandle, corpusRoot: string): readonly FailedDocument[] {
  const rows = handle.db
    .prepare(
      "SELECT d.path AS path, d.diagnostics AS diagnostics FROM documents d " +
        "JOIN corpora c ON c.corpus_id = d.corpus_id " +
        "WHERE c.root = ? AND d.status = 'failed' ORDER BY d.path",
    )
    .all(corpusRoot);

  return rows.map((row) => {
    const stored = row["diagnostics"];
    const diagnostics =
      typeof stored === "string" ? (JSON.parse(stored) as readonly RenownDiagnostic[]) : [];
    return { path: String(row["path"]), diagnostics };
  });
}

/** The corpus line of the query envelope (§2.5): how much was answerable. */
interface CorpusCounts {
  readonly documents: number;
  readonly failed: number;
}

function corpusCounts(handle: IndexHandle, corpusRoot: string): CorpusCounts {
  const row = handle.db
    .prepare(
      "SELECT COUNT(*) AS documents, " +
        "COUNT(CASE WHEN d.status = 'failed' THEN 1 END) AS failed " +
        "FROM documents d JOIN corpora c ON c.corpus_id = d.corpus_id WHERE c.root = ?",
    )
    .get(corpusRoot);
  if (row === undefined) return { documents: 0, failed: 0 };
  return { documents: Number(row["documents"]), failed: Number(row["failed"]) };
}

// ─── renown index (§2.5) ─────────────────────────────────────────────────────

function runIndex(operands: readonly string[], db: string | undefined, json: boolean): number {
  const [root, ...extra] = operands;
  if (root === undefined) return fail("index needs a <root> operand");
  if (extra.length > 0) return fail(`unexpected operand '${extra[0]}'`);

  let handle: IndexHandle;
  try {
    handle = openIndex(indexOptions(db));
  } catch (error) {
    return reportThrown(error);
  }

  try {
    // RX006/RX008 (an invalid or malformed registry environment) and RX003 (an
    // unresolvable root) fail the whole operation — §0's fail-closed rule: no
    // layer is picked by precedence so that indexing can continue.
    const outcome = indexCorpus(handle, root, process.env);
    if (!outcome.ok) return reportIssues(outcome.errors, json);

    const report = outcome.report;
    const failures = failedDocuments(handle, report.corpusRoot);
    const ok = failures.length === 0;

    if (json) emitJsonLine({ ok, report, failedDocuments: failures });
    else {
      process.stdout.write(`${summarize(report)}\n`);
      for (const document of failures) {
        for (const diagnostic of document.diagnostics) {
          process.stderr.write(renderDiagnostic(document.path, diagnostic));
        }
      }
    }
    return ok ? EXIT_OK : EXIT_DIAGNOSTICS;
  } finally {
    handle.close();
  }
}

function summarize(report: IndexReport): string {
  return [
    report.corpusRoot,
    `scanned ${report.scanned}`,
    `parsed ${report.parsed}`,
    `skipped ${report.skipped}`,
    `failed ${report.failed}`,
    `removed ${report.removed}`,
  ].join("  ");
}

// ─── renown query: the selector (§2.5, §2.4) ─────────────────────────────────

/**
 * A stand-in name for the `*` position. `parseRagLexeme` owns the modifier
 * grammar (§2.4 note: it lives in exactly one place), and it parses a *lexeme*
 * — so the denotation of `*[0,0.2]` is read by handing it a name it will
 * accept and keeping only the modifier. The name never escapes this function.
 */
const NAME_PLACEHOLDER = "x";

function denotationOf(text: string): Modifier | null {
  if (text.length === 0) return null;
  const parsed = parseRagLexeme(`${NAME_PLACEHOLDER}${text}`);
  return parsed === null ? null : parsed.modifier;
}

/**
 * `name` is the §2.5 extra restriction a *named* lexeme adds to a dimension
 * selector; it is `null` whenever the selector already restricts the name
 * itself (every name selector) or restricts nothing (`*`).
 */
type SelectorBuild =
  | { readonly ok: true; readonly selector: Selector; readonly name: string | null }
  | { readonly ok: false; readonly errors: readonly RxIssue[] };

function buildSelector(
  lexeme: string,
  mode: SelectorMode,
  dimension: string | null,
): SelectorBuild {
  const body = lexeme.startsWith("^") ? lexeme.slice(1) : lexeme;

  if (body.startsWith("*")) {
    if (dimension === null) {
      return {
        ok: false,
        errors: [issue("RX004", lexeme, "`*` stands in for a name only with --dimension")],
      };
    }
    const denotation = denotationOf(body.slice(1));
    if (denotation === null) {
      return {
        ok: false,
        errors: [
          issue("RX004", lexeme, "a dimension selector needs a denotation, e.g. `*[0,0.2]`"),
        ],
      };
    }
    return { ok: true, selector: { kind: "dimension", dimension, denotation }, name: null };
  }

  const parsed = parseSelector(lexeme, { mode });
  if (!parsed.ok) return { ok: false, errors: parsed.errors };
  const selector = parsed.selector;
  if (dimension === null) return { ok: true, selector, name: null };

  // §2.5: "A named lexeme (`'wink[0,0.2]'`) with --dimension additionally
  // restricts to that name." The denotation still rides the lexeme, so a named
  // lexeme without a modifier has no denotation to search with.
  if (selector.kind !== "name" || selector.modifier === null) {
    return {
      ok: false,
      errors: [issue("RX004", lexeme, "a dimension selector needs a denotation, e.g. `*[0,0.2]`")],
    };
  }
  return {
    ok: true,
    selector: { kind: "dimension", dimension, denotation: selector.modifier },
    name: selector.name as string,
  };
}

// ─── The §2.5 name restriction, applied to §2.4's records ────────────────────

function restrictWritten(matches: readonly WrittenMatch[], name: string): readonly WrittenMatch[] {
  const kept: WrittenMatch[] = [];
  for (const match of matches) {
    const occurrences = match.occurrences.filter((hit) => hit.name === name);
    if (occurrences.length > 0) kept.push({ ...match, occurrences });
  }
  return kept;
}

function restrictScope(matches: readonly ScopeMatch[], name: string): readonly ScopeMatch[] {
  const kept: ScopeMatch[] = [];
  for (const match of matches) {
    const contributions = match.contributions.filter((made) => made.occurrence.name === name);
    if (contributions.length > 0) kept.push({ ...match, contributions });
  }
  return kept;
}

function restrictContributions(
  matches: readonly ScopeContribution[],
  name: string,
): readonly ScopeContribution[] {
  return matches.filter((made) => made.occurrence.name === name);
}

// ─── Human-readable rendering (unpinned, §2.5) ───────────────────────────────

function where(span: SpanOut): string {
  return `${span.path}:${span.startLine}`;
}

function writtenLines(matches: readonly WrittenMatch[]): readonly string[] {
  const lines: string[] = [];
  for (const match of matches) {
    lines.push(`${where(match.span)}  ${match.sequenceId}`);
    for (const hit of match.occurrences) lines.push(`    ^${hit.lexeme}  ${hit.ragId}`);
  }
  return lines;
}

function scopeLines(matches: readonly ScopeMatch[]): readonly string[] {
  const lines: string[] = [];
  for (const match of matches) {
    lines.push(`${where(match.span)}  ${match.sequenceId}`);
    for (const made of match.contributions) {
      lines.push(`    ^${made.occurrence.lexeme}  on ${made.source}`);
    }
  }
  return lines;
}

function contributionLines(matches: readonly ScopeContribution[]): readonly string[] {
  return matches.map(
    (made) =>
      `${where(made.occurrence.span)}  ^${made.occurrence.lexeme}  on ${made.source}`,
  );
}

function treeLines(matches: readonly RagTreeOut[], depth = 0): readonly string[] {
  const lines: string[] = [];
  for (const node of matches) {
    const indent = "  ".repeat(depth);
    lines.push(`${indent}${where(node.occurrence.span)}  ^${node.occurrence.lexeme}`);
    lines.push(...treeLines(node.children, depth + 1));
  }
  return lines;
}

// ─── renown query (§2.5) ─────────────────────────────────────────────────────

/**
 * The `--root` default (§2.5): the nearest ancestor of the cwd registered as a
 * corpus root. Ancestors are derived by trimming the realpath's last segment
 * rather than with `node:path`, because §2.5 budgets this module to
 * `node:util.parseArgs` and `node:fs`; a realpath is absolute and
 * forward-slashed, which is all the trimming needs.
 */
function parentOf(directory: string): string {
  const cut = directory.lastIndexOf("/");
  if (cut < 0) return directory;
  if (cut === 0) return "/";
  return directory.slice(0, cut);
}

function isIndexed(handle: IndexHandle, root: string): boolean {
  return handle.db.prepare("SELECT corpus_id FROM corpora WHERE root = ?").get(root) !== undefined;
}

type RootOutcome =
  | { readonly ok: true; readonly root: string }
  | { readonly ok: false; readonly errors: readonly RxIssue[] };

function resolveRoot(handle: IndexHandle, requested: string | undefined): RootOutcome {
  const start = requested ?? process.cwd();
  let current: string;
  try {
    current = realpathSync(start);
  } catch (thrown) {
    return {
      ok: false,
      errors: [issue("RX003", start, `corpus root is not resolvable: ${(thrown as Error).message}`)],
    };
  }

  // An explicit root is taken as given: whether this index knows it is the
  // query's verdict to report (§2.4's `openContext` answers RX003 for it), and
  // pre-empting that here would duplicate the check in two voices.
  if (requested !== undefined) return { ok: true, root: current };

  for (;;) {
    if (isIndexed(handle, current)) return { ok: true, root: current };
    const parent = parentOf(current);
    if (parent === current) break;
    current = parent;
  }
  return {
    ok: false,
    errors: [issue("RX003", current, `no indexed corpus at or above '${start}'`)],
  };
}

type QueryKind = "written" | "scope" | "inspect";

interface Answer {
  readonly kind: QueryKind;
  readonly matches: readonly unknown[];
  readonly coverage: Coverage | null;
  readonly lines: readonly string[];
}

type AnswerOutcome =
  | { readonly ok: true; readonly answer: Answer }
  | { readonly ok: false; readonly errors: readonly RxIssue[] };

interface QueryRequest {
  readonly kind: QueryKind;
  readonly value: string;
  readonly reverse: boolean;
  readonly mode: SelectorMode;
  readonly dimension: string | null;
  readonly under: string | null;
}

function answerQuery(handle: IndexHandle, root: string, request: QueryRequest): AnswerOutcome {
  const options: QueryOptions | undefined =
    request.under === null ? undefined : { under: request.under };

  // Forward inspection is the one kind whose operand is a node id rather than a
  // selector (§2.5), so it never reaches `buildSelector`.
  if (request.kind === "inspect" && !request.reverse) {
    const outcome = inspectOccurrence(handle, root, request.value);
    if (!outcome.ok) return { ok: false, errors: outcome.errors };
    return {
      ok: true,
      answer: {
        kind: "inspect",
        matches: outcome.matches,
        coverage: outcome.coverage,
        lines: treeLines(outcome.matches),
      },
    };
  }

  const built = buildSelector(request.value, request.mode, request.dimension);
  if (!built.ok) return { ok: false, errors: built.errors };
  const { selector, name } = built;

  if (request.kind === "written") {
    const outcome = queryWritten(handle, root, selector, options);
    if (!outcome.ok) return { ok: false, errors: outcome.errors };
    const matches = name === null ? outcome.matches : restrictWritten(outcome.matches, name);
    return {
      ok: true,
      answer: { kind: "written", matches, coverage: outcome.coverage, lines: writtenLines(matches) },
    };
  }

  if (request.kind === "scope") {
    const outcome = queryScope(handle, root, selector, options);
    if (!outcome.ok) return { ok: false, errors: outcome.errors };
    const matches = name === null ? outcome.matches : restrictScope(outcome.matches, name);
    return {
      ok: true,
      answer: { kind: "scope", matches, coverage: outcome.coverage, lines: scopeLines(matches) },
    };
  }

  const outcome = inspectReverse(handle, root, selector, options);
  if (!outcome.ok) return { ok: false, errors: outcome.errors };
  const matches = name === null ? outcome.matches : restrictContributions(outcome.matches, name);
  return {
    ok: true,
    answer: {
      kind: "inspect",
      matches,
      coverage: outcome.coverage,
      lines: contributionLines(matches),
    },
  };
}

interface QueryFlags {
  readonly written: string | undefined;
  readonly scope: string | undefined;
  readonly inspect: string | undefined;
  readonly reverse: boolean;
  readonly under: string | undefined;
  readonly exact: boolean;
  readonly overlap: boolean;
  readonly field: boolean;
  readonly dimension: string | undefined;
  readonly root: string | undefined;
  readonly db: string | undefined;
  readonly json: boolean;
}

function runQuery(operands: readonly string[], flags: QueryFlags): number {
  if (operands.length > 0) return fail(`unexpected operand '${operands[0]}'`);
  const json = flags.json;

  // §2.4.5, CONFLICTS #5: `overlap` is the normative name and `--field` is a
  // deprecated alias for it, nothing more.
  const overlap = flags.overlap || flags.field;
  if (flags.exact && overlap) return fail("--exact and --overlap are mutually exclusive");
  const mode: SelectorMode = overlap ? "overlap" : "exact";

  const dimension = flags.dimension ?? null;
  if (dimension !== null && flags.exact) {
    return fail("--dimension selects by declared dimension; --exact does not apply");
  }

  // §2.5: a `--scope` value that neither starts with `^` nor lacks a trailing
  // `/` is a path filter, and a path filter is not a query.
  const sugar = flags.scope !== undefined && !flags.scope.startsWith("^") && flags.scope.endsWith("/");
  let under = flags.under ?? null;
  if (sugar) {
    if (flags.written === undefined && flags.inspect === undefined) {
      return fail("--scope <path>/ is a path filter and needs --written or --inspect");
    }
    if (under !== null) return fail("--scope <path>/ is already --under; pass one of them");
    under = flags.scope ?? null;
  }

  const kinds: { readonly kind: QueryKind; readonly value: string }[] = [];
  if (flags.written !== undefined) kinds.push({ kind: "written", value: flags.written });
  if (!sugar && flags.scope !== undefined) kinds.push({ kind: "scope", value: flags.scope });
  if (flags.inspect !== undefined) kinds.push({ kind: "inspect", value: flags.inspect });

  const requested = kinds[0];
  if (requested === undefined) return fail("query needs one of --written, --scope, or --inspect");
  if (kinds.length > 1) return fail("query takes exactly one of --written, --scope, or --inspect");
  if (flags.reverse && requested.kind !== "inspect") return fail("--reverse applies to --inspect");

  let handle: IndexHandle;
  try {
    handle = openIndex(indexOptions(flags.db));
  } catch (error) {
    return reportThrown(error);
  }

  try {
    const root = resolveRoot(handle, flags.root);
    if (!root.ok) return reportIssues(root.errors, json);

    const answered = answerQuery(handle, root.root, {
      kind: requested.kind,
      value: requested.value,
      reverse: flags.reverse,
      mode,
      dimension,
      under,
    });
    if (!answered.ok) return reportIssues(answered.errors, json);
    const answer = answered.answer;
    const corpus = corpusCounts(handle, root.root);

    if (json) {
      emitJsonLine({
        ok: true,
        kind: answer.kind,
        matches: answer.matches,
        coverage: answer.coverage,
        corpus,
      });
    } else {
      for (const line of answer.lines) process.stdout.write(`${line}\n`);
      if (answer.coverage !== null) {
        process.stdout.write(
          `declared: ${answer.coverage.declaredNames.join(", ")}\n` +
            `undeclared seen: ${answer.coverage.undeclaredNamesSeen.join(", ")}\n`,
        );
      }
      process.stdout.write(
        `${answer.matches.length} match(es) over ${corpus.documents} document(s), ${corpus.failed} failed\n`,
      );
    }
    return EXIT_OK;
  } finally {
    handle.close();
  }
}

// ─── Entry point ─────────────────────────────────────────────────────────────

interface Values {
  readonly profile?: string | undefined;
  readonly json?: boolean | undefined;
  readonly db?: string | undefined;
  readonly root?: string | undefined;
  readonly written?: string | undefined;
  readonly scope?: string | undefined;
  readonly inspect?: string | undefined;
  readonly reverse?: boolean | undefined;
  readonly under?: string | undefined;
  readonly exact?: boolean | undefined;
  readonly overlap?: boolean | undefined;
  readonly field?: boolean | undefined;
  readonly dimension?: string | undefined;
}

function main(argv: readonly string[]): number {
  let values: Values;
  let positionals: readonly string[];
  try {
    const parsed = parseArgs({
      args: [...argv],
      options: {
        profile: { type: "string" },
        json: { type: "boolean" },
        db: { type: "string" },
        root: { type: "string" },
        written: { type: "string" },
        scope: { type: "string" },
        inspect: { type: "string" },
        reverse: { type: "boolean" },
        under: { type: "string" },
        exact: { type: "boolean" },
        overlap: { type: "boolean" },
        // §2.4.5: deprecated alias for --overlap.
        field: { type: "boolean" },
        dimension: { type: "string" },
      },
      allowPositionals: true,
      strict: true,
    });
    values = parsed.values;
    positionals = parsed.positionals;
  } catch (error) {
    return fail(error instanceof Error ? error.message : "could not parse arguments");
  }

  const [verb, ...operands] = positionals;
  if (verb === undefined) return fail("missing verb");
  const json = values.json === true;

  switch (verb) {
    case "check":
    case "strip":
      return runDocumentVerb(verb, operands, values.profile, json);

    case "index":
      return runIndex(operands, values.db, json);

    case "query":
      return runQuery(operands, {
        written: values.written,
        scope: values.scope,
        inspect: values.inspect,
        reverse: values.reverse === true,
        under: values.under,
        exact: values.exact === true,
        overlap: values.overlap === true,
        field: values.field === true,
        dimension: values.dimension,
        root: values.root,
        db: values.db,
        json,
      });

    default:
      return fail(`unknown verb '${verb}'`);
  }
}

process.exitCode = main(process.argv.slice(2));
