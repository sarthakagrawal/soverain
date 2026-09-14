#!/usr/bin/env bun
/**
 * `@soverain/renown-index` — the unified `renown` front door (dev CLI).
 *
 * Contract: specs/contracts/r1-interfaces.rn §2.1 — the frozen seventeen-verb
 * base table and its additive optional-verb seam. Every later capability
 * arrives through the seams pinned here:
 *
 *   - `check`, `strip`, `index`, `query` are native (this file), byte-pinned
 *     to m1/m2 for every invocation that uses no R1-new flag, no new
 *     `--profile` value, and no previously-RN101 input (§2.1.1).
 *   - `compile`, `ast`, `adopt`, `export` dispatch to in-package modules
 *     (`./compile.js`, `./ast.js`, `./adopt.js`, `./export.js`) via
 *     `run(argv, env)` (§2.1.2).
 *   - `algebra`, `entities`, `judge`, `calibrate`, `pool`, `report`,
 *     `similar`, `lsp`, `mcp` dispatch to future `@soverain/renown-*`
 *     packages via `runCli([verb, ...rest], env)` (§2.1.2).
 *
 * Every module/package load is `await import(specifier)` with `specifier` a
 * *value read from the dispatch table* — never a string literal inside the
 * `import()` call — so `tsc -b` never has to resolve a package that does not
 * exist yet, and a failed load prints the sanctioned dangling line to stderr
 * (exit 2, nothing on stdout) rather than crashing.
 *
 * `check`/`strip` additionally carry the §2.1.3 profile-resolution rule: M1
 * `profileForPath` first; on a miss, a lazy, best-effort attempt at
 * `@soverain/renown-profiles-code` (auto-detect or explicit `--profile
 * ts-js|python`); still nothing → the pre-existing RN101 diagnostic path,
 * byte-identical to before. `index --profiles code` and `query
 * --expand-same-as|--identity-class` are the other two lazy seams this file
 * pins (§2.1.5, §2.1.6).
 *
 * `node:util.parseArgs` + `node:fs` only, for the native verbs. Exit codes:
 * `0` ok · `1` diagnostics/failed documents reported · `2`
 * usage/environment/IO/not-yet-installed error.
 *
 * This module is the only impure module in the package (argv, env, fs,
 * stdout/stderr, `process.exitCode`) and is deliberately NOT re-exported from
 * `index.ts` (§2.5, m2-interfaces).
 */
import { existsSync, readFileSync, realpathSync } from "node:fs";
import { parseArgs } from "node:util";

import {
  BASE_FAMILY_ALGORITHM,
  RENOWN_SUPPORTED_GRAMMAR_VERSIONS,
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
  type ParseOutcome,
  type RenownDiagnostic,
  type StripOutcome,
} from "@soverain/renown-core";

import { RenownIndexError, type RxIssue } from "./errors.js";
import { indexCorpus, type IndexCorpusOptions, type IndexReport } from "./indexer.js";
import {
  inspectOccurrence,
  inspectReverse,
  parseSelector,
  queryFamily,
  queryScope,
  queryWritten,
  type Coverage,
  type FamilyQueryEnvelope,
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

// ─── Exit codes (§2.5, m2-interfaces; unchanged by §2.1) ────────────────────

const EXIT_OK = 0;
const EXIT_DIAGNOSTICS = 1;
const EXIT_USAGE = 2;

// ─── §2.1: the frozen verb table ─────────────────────────────────────────────

const PKG_ALGEBRA = "@soverain/renown-algebra";
const PKG_IDENTITY = "@soverain/renown-identity";
const PKG_CALIBRATE = "@soverain/renown-calibrate";
const PKG_EMBED = "@soverain/renown-embed";
const PKG_LSP = "@soverain/renown-lsp";
const PKG_MCP = "@soverain/renown-mcp";
const PKG_PROFILES_CODE = "@soverain/renown-profiles-code";
const PKG_RECALL = "@soverain/renown-recall";
const PKG_SELF = "@soverain/renown-index";
const SOURCE_RECALL = new URL("../../renown-recall/src/cli.ts", import.meta.url).href;

type VerbEntry =
  | { readonly dispatch: "native" }
  | { readonly dispatch: "in-package"; readonly specifier: string }
  | { readonly dispatch: "future"; readonly pkg: string }
  | { readonly dispatch: "optional"; readonly pkg: string; readonly source: string };

/** §2.1's table, complete at birth: renown-spec §13.1 verbs + m1/m2 legacy. */
const VERB_TABLE: Readonly<Record<string, VerbEntry>> = {
  capabilities: { dispatch: "native" },
  check: { dispatch: "native" },
  strip: { dispatch: "native" },
  index: { dispatch: "native" },
  query: { dispatch: "native" },
  compile: { dispatch: "in-package", specifier: "./compile.js" },
  ast: { dispatch: "in-package", specifier: "./ast.js" },
  adopt: { dispatch: "in-package", specifier: "./adopt.js" },
  export: { dispatch: "in-package", specifier: "./export.js" },
  recall: { dispatch: "optional", pkg: PKG_RECALL, source: SOURCE_RECALL },
  algebra: { dispatch: "future", pkg: PKG_ALGEBRA },
  entities: { dispatch: "future", pkg: PKG_IDENTITY },
  judge: { dispatch: "future", pkg: PKG_IDENTITY },
  calibrate: { dispatch: "future", pkg: PKG_CALIBRATE },
  pool: { dispatch: "future", pkg: PKG_CALIBRATE },
  report: { dispatch: "future", pkg: PKG_CALIBRATE },
  similar: { dispatch: "future", pkg: PKG_EMBED },
  lsp: { dispatch: "future", pkg: PKG_LSP },
  mcp: { dispatch: "future", pkg: PKG_MCP },
};

const NATIVE_USAGE = [
  "usage:",
  "  renown capabilities [--json]",
  "  renown check <file> [--profile <markdown|text|ts-js|python|rust|shell>] [--json] [--summary]",
  "  renown strip <file> [--profile <markdown|text|ts-js|python|rust|shell>] [--json]",
  "  renown index <root> [--db <path>] [--profiles code] [--json]",
  "  renown query (--written <sel> | --scope <sel-or-path/> | --inspect <ref>) [--reverse]",
  "  renown query --family <name> [--under <prefix>]",
  "               [--under <prefix>] [--exact | --overlap] [--dimension <name>]",
  "               [--expand-same-as <path>] [--identity-class <name>]",
  "               [--root <path>] [--db <path>] [--json]",
].join("\n");

/** §2.1.7: usage naming all seventeen verbs; prose is unpinned, the list is not. */
const OTHER_VERBS = Object.keys(VERB_TABLE).filter((verb) => VERB_TABLE[verb]?.dispatch !== "native");
const USAGE = `${NATIVE_USAGE}\n  other verbs: ${OTHER_VERBS.join(", ")}`;

/** The M1 profile registry (§1.2, m1 §1.7); markdown/text stay native forever. */
const PROFILES: { readonly markdown: HostProfile; readonly text: HostProfile } = {
  markdown: markdownProfile,
  text: textProfile,
};

/**
 * §2.1.3: the accepted `--profile` values (markdown/text native, ts-js/
 * python/rust/shell lazy). Track M3/M4 of plans/dogfooding-closure_20260828.rn
 * widen this list from four to six — rust and shell dispatch lazily through
 * `@soverain/renown-profiles-code` exactly like ts-js/python, below.
 */
function isProfileName(name: string): name is "markdown" | "text" | "ts-js" | "python" | "rust" | "shell" {
  return (
    name === "markdown" ||
    name === "text" ||
    name === "ts-js" ||
    name === "python" ||
    name === "rust" ||
    name === "shell"
  );
}

// ─── Reporting ───────────────────────────────────────────────────────────────

function fail(message: string): number {
  process.stderr.write(`renown: ${message}\n${USAGE}\n`);
  return EXIT_USAGE;
}

/**
 * §2.1.2/.5/.6's sanctioned dangling pattern: one exact line to stderr,
 * nothing on stdout, exit 2. Every not-yet-installed message in this file
 * goes through here so none of them accidentally grow a `USAGE` tail.
 */
function reportNotInstalled(message: string): number {
  process.stderr.write(`${message}\n`);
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

// ─── Lazy module loading (§2.1.2): computed specifiers only ────────────────

/**
 * The one place `await import()` is written. `specifier` is always a value
 * read from `VERB_TABLE` or one of the `PKG_*` constants above — never a
 * string literal at the call site — so `tsc -b` never resolves a package that
 * is not installed yet, and a missing module surfaces as `undefined` rather
 * than an uncaught rejection.
 */
async function loadModule(specifier: string): Promise<Record<string, unknown> | undefined> {
  try {
    return (await import(specifier)) as Record<string, unknown>;
  } catch {
    return undefined;
  }
}

async function dispatchInPackage(verb: string, specifier: string, argv: readonly string[]): Promise<number> {
  const mod = await loadModule(specifier);
  if (mod === undefined) {
    return reportNotInstalled(`renown ${verb}: not yet installed (provided by ${PKG_SELF})`);
  }
  const run = mod["run"] as (argv: readonly string[], env: NodeJS.ProcessEnv) => Promise<number>;
  return run(argv, process.env);
}

/**
 * §2.1.2's future-package seam: `runCli([verb, ...rest], env)`. The verb rides
 * the argv — a multi-verb package (`entities`/`judge`/`query` in
 * `@soverain/renown-identity`, `calibrate`/`pool`/`report` in
 * `@soverain/renown-calibrate`) cannot tell which of its verbs was invoked
 * from `rest` alone, which is exactly why the seam is specified with the verb
 * present rather than stripped. Single-verb packages ignore the leading token.
 */
async function dispatchFuture(verb: string, pkg: string, rest: readonly string[]): Promise<number> {
  const mod = await loadModule(pkg);
  if (mod === undefined) {
    return reportNotInstalled(`renown ${verb}: not yet installed (provided by ${pkg})`);
  }
  const runCli = mod["runCli"] as (argv: readonly string[], env: NodeJS.ProcessEnv) => Promise<number>;
  return runCli([verb, ...rest], process.env);
}

/**
 * {<An optional workspace verb first resolves its bare package name through
 * the hoisted linker, then falls back to its source-checkout entry. The
 * fallback keeps a fresh source worktree runnable before the optional package
 * has its own publishable manifest; both paths expose the same `runCli` seam.
 * ^decision ^optional-verb ^dynamic-import ^source-fallback>}
 */
async function dispatchOptional(
  verb: string,
  pkg: string,
  source: string,
  rest: readonly string[],
): Promise<number> {
  const mod = (await loadModule(pkg)) ?? (await loadModule(source));
  if (mod === undefined) {
    return reportNotInstalled(`renown ${verb}: not yet installed (provided by ${pkg})`);
  }
  const runCli = mod["runCli"] as (argv: readonly string[], env: NodeJS.ProcessEnv) => Promise<number>;
  return runCli([verb, ...optionalVerbArguments(verb, rest)], process.env);
}

/**
 * {<The new unified recall route owns its implicit database inside the Git
 * repository containing the corpus. An explicit `--db` remains authoritative,
 * and the pre-existing standalone recall entry remains unchanged. ^decision
 * ^repository-local-index ^compatibility>}
 */
function optionalVerbArguments(verb: string, rest: readonly string[]): readonly string[] {
  if (verb !== "recall" || rest[0] === "analyze") return rest;
  if (rest.some((arg) => arg === "--db" || arg.startsWith("--db="))) return rest;
  const corpusFlag = rest.findIndex((arg) => arg === "--corpus");
  const corpusEquals = rest.find((arg) => arg.startsWith("--corpus="));
  const corpus = corpusFlag === -1 ? corpusEquals?.slice("--corpus=".length) : rest[corpusFlag + 1];
  const localRoot = repositoryRoot(corpus ?? process.cwd());
  if (localRoot === null) return rest;
  return [...rest, "--db", `${localRoot}/.soverain-dev/renown/index.db`];
}

// ─── check | strip: m1-interfaces §1.7, byte for byte, plus §2.1.3 ─────────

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

/**
 * A parser+stripper pair bound to one document (§2.1.3): the native path
 * wraps `parseDocument`/`stripDocument` with a `HostProfile`, exactly as
 * before; the lazy code path wraps `@soverain/renown-profiles-code`'s
 * `hostParserFor`/`parseHostDocument`/`stripHostDocument`. `check`/`strip`
 * never see the difference.
 */
interface DocParser {
  readonly profileName: string;
  readonly parse: (source: string, documentId: DocumentId) => ParseOutcome;
  readonly strip: (source: string, documentId: DocumentId) => StripOutcome;
}

function nativeParser(profile: HostProfile): DocParser {
  return {
    profileName: profile.name,
    parse: (source, documentId) => parseDocument(source, { documentId, profile }),
    strip: (source, documentId) => stripDocument(source, { documentId, profile }),
  };
}

/** §2.1.3 auto-detect fallback: installed-but-no-match and not-installed both fall through to RN101. */
async function attemptProfilesCodeAuto(file: string): Promise<DocParser | undefined> {
  const mod = await loadModule(PKG_PROFILES_CODE);
  if (mod === undefined) return undefined;
  const hostParserFor = mod["hostParserFor"] as (path: string) => { profileName: string; parse: DocParser["parse"] } | null;
  const parser = hostParserFor(file);
  if (parser === null) return undefined;
  const codeProfileByName = mod["codeProfileByName"] as (name: string) => unknown;
  const stripHostDocument = mod["stripHostDocument"] as (
    source: string,
    documentId: DocumentId,
    profile: unknown,
  ) => StripOutcome;
  return {
    profileName: parser.profileName,
    parse: (source, documentId) => parser.parse(source, documentId),
    strip: (source, documentId) => stripHostDocument(source, documentId, codeProfileByName(parser.profileName)),
  };
}

/** §2.1.3 explicit `--profile ts-js|python|rust|shell`: not-installed is the only failure mode. */
async function attemptProfilesCodeExplicit(name: "ts-js" | "python" | "rust" | "shell"): Promise<DocParser | undefined> {
  const mod = await loadModule(PKG_PROFILES_CODE);
  if (mod === undefined) return undefined;
  const codeProfileByName = mod["codeProfileByName"] as (name: string) => unknown;
  const parseHostDocument = mod["parseHostDocument"] as (
    source: string,
    documentId: DocumentId,
    profile: unknown,
  ) => ParseOutcome;
  const stripHostDocument = mod["stripHostDocument"] as (
    source: string,
    documentId: DocumentId,
    profile: unknown,
  ) => StripOutcome;
  const codeProfile = codeProfileByName(name);
  return {
    profileName: name,
    parse: (source, documentId) => parseHostDocument(source, documentId, codeProfile),
    strip: (source, documentId) => stripHostDocument(source, documentId, codeProfile),
  };
}

type Resolution =
  | { readonly ok: true; readonly source: string; readonly parser: DocParser }
  | { readonly ok: false; readonly reason: "diagnostics"; readonly diagnostics: readonly RenownDiagnostic[] }
  | { readonly ok: false; readonly reason: "not-installed"; readonly message: string };

/**
 * Read the file, then pick the parser. The order matters: an unreadable path
 * (missing file, directory) is an IO error the caller turns into exit 2, and
 * that verdict must not be pre-empted by profile dispatch — a directory has
 * no extension either.
 */
async function resolve(file: string, requested: string | undefined): Promise<Resolution> {
  const source = readFileSync(file, "utf8");

  if (requested === "markdown" || requested === "text") {
    return { ok: true, source, parser: nativeParser(PROFILES[requested]) };
  }

  if (requested === "ts-js" || requested === "python" || requested === "rust" || requested === "shell") {
    const parser = await attemptProfilesCodeExplicit(requested);
    if (parser === undefined) {
      return {
        ok: false,
        reason: "not-installed",
        message: `renown: --profile ${requested} requires ${PKG_PROFILES_CODE} (not yet installed)`,
      };
    }
    return { ok: true, source, parser };
  }

  const native = profileForPath(file);
  if (native !== null) return { ok: true, source, parser: nativeParser(native) };

  const auto = await attemptProfilesCodeAuto(file);
  if (auto !== undefined) return { ok: true, source, parser: auto };

  return { ok: false, reason: "diagnostics", diagnostics: [unknownProfileDiagnostic(file)] };
}

function runCheck(file: string, resolution: Resolution, json: boolean, summary: boolean): number {
  if (!resolution.ok) {
    if (resolution.reason === "not-installed") return reportNotInstalled(resolution.message);
    if (json) emitJsonLine({ ok: false, diagnostics: resolution.diagnostics });
    else reportDiagnostics(file, resolution.diagnostics);
    return EXIT_DIAGNOSTICS;
  }

  const documentId = file as DocumentId;
  const outcome = resolution.parser.parse(resolution.source, documentId);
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
  reportDiagnostics(file, outcome.warnings ?? []);
  const proseSequenceIds = new Set(outcome.graph.sequences.keys());
  for (const ragId of outcome.graph.ragIds) proseSequenceIds.delete(ragId);
  for (const [id, record] of outcome.graph.sequences) {
    if (record.virtualKind !== null) proseSequenceIds.delete(id);
  }
  const sequenceCount = proseSequenceIds.size;
  const summaryRecord = { file, sequences: sequenceCount, profile: resolution.parser.profileName };
  if (json) {
    emitJsonLine(summary ? { ok, diagnostics: outcome.lints, summary: summaryRecord } : { ok, diagnostics: outcome.lints });
  } else {
    reportDiagnostics(file, outcome.lints);
    if (summary && ok) {
      process.stdout.write(`${file}: ok; ${sequenceCount} sequences; profile ${resolution.parser.profileName}\n`);
    }
  }
  return ok ? EXIT_OK : EXIT_DIAGNOSTICS;
}

function runStrip(file: string, resolution: Resolution, json: boolean): number {
  if (!resolution.ok) {
    if (resolution.reason === "not-installed") return reportNotInstalled(resolution.message);
    if (json) emitJsonLine({ ok: false, diagnostics: resolution.diagnostics });
    else reportDiagnostics(file, resolution.diagnostics);
    return EXIT_DIAGNOSTICS;
  }

  const documentId = file as DocumentId;
  const outcome = resolution.parser.strip(resolution.source, documentId);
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

async function runDocumentVerb(
  verb: "check" | "strip",
  operands: readonly string[],
  requested: string | undefined,
  json: boolean,
  summary: boolean,
): Promise<number> {
  const [file, ...extra] = operands;
  if (file === undefined) return fail(`${verb} needs a <file> operand`);
  if (extra.length > 0) return fail(`unexpected operand '${extra[0]}'`);
  if (requested !== undefined && !isProfileName(requested)) {
    return fail(`unknown profile '${requested}' (expected markdown, text, ts-js, python, rust, or shell)`);
  }

  let resolution: Resolution;
  try {
    resolution = await resolve(file, requested);
  } catch (error) {
    process.stderr.write(`renown: ${error instanceof Error ? error.message : `cannot read '${file}'`}\n`);
    return EXIT_USAGE;
  }

  return verb === "check" ? runCheck(file, resolution, json, summary) : runStrip(file, resolution, json);
}

// ─── The index database ──────────────────────────────────────────────────────

/** §1.4 resolution unless `--db` names a file outright. */
function indexOptions(db: string | undefined): OpenIndexOptions {
  return db === undefined ? { env: process.env } : { db, env: process.env };
}

/**
 * {<A default query owns state only when its starting path belongs to a Git
 * worktree. The nearest `.git` file or directory names that repository; a
 * non-repository invocation retains the pre-existing data-home resolution.
 * ^decision ^repository-local-index ^compatibility>}
 */
function repositoryRoot(start: string): string | null {
  let current: string;
  try {
    current = realpathSync(start);
  } catch {
    return null;
  }
  for (;;) {
    if (existsSync(`${current}/.git`)) return current;
    const parent = parentOf(current);
    if (parent === current) return null;
    current = parent;
  }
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

// ─── renown index (§2.5, m2-interfaces; + §2.1.5 --profiles code) ──────────

async function runIndex(
  operands: readonly string[],
  db: string | undefined,
  json: boolean,
  profilesFlag: string | undefined,
): Promise<number> {
  const [root, ...extra] = operands;
  if (root === undefined) return fail("index needs a <root> operand");
  if (extra.length > 0) return fail(`unexpected operand '${extra[0]}'`);
  if (profilesFlag !== undefined && profilesFlag !== "code") {
    return fail(`unknown --profiles value '${profilesFlag}' (expected code)`);
  }

  // §2.1.5: only with the literal `code` flag do we lazily reach for the
  // resolver seam; otherwise `indexCorpus` is called exactly as m2, with no
  // options argument at all, so the m2 byte cross-check keeps passing.
  let options: IndexCorpusOptions | undefined;
  if (profilesFlag === "code") {
    const mod = await loadModule(PKG_PROFILES_CODE);
    if (mod === undefined) {
      return reportNotInstalled(`renown index: --profiles code requires ${PKG_PROFILES_CODE} (not yet installed)`);
    }
    options = { resolver: mod["hostParserFor"] as NonNullable<IndexCorpusOptions["resolver"]> };
  }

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
    const outcome =
      options === undefined ? indexCorpus(handle, root, process.env) : indexCorpus(handle, root, process.env, options);
    if (!outcome.ok) return reportIssues(outcome.errors, json);

    const report = outcome.report;
    const identity = await loadModule(PKG_IDENTITY);
    const materialize = identity?.["materializeIndexedFamilies"] as
      | ((index: IndexHandle, corpusRoot: string) => {
          readonly failures: readonly { readonly family: string; readonly message: string; readonly retryRecord: string | null }[];
        })
      | undefined;
    if (materialize !== undefined) {
      const families = materialize(handle, report.corpusRoot);
      for (const failure of families.failures) {
        const retry = failure.retryRecord === null ? "" : `; retry ${failure.retryRecord}`;
        process.stderr.write(`renown index: family '${failure.family}' was not materialized: ${failure.message}${retry}\n`);
      }
    }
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

function familyLines(family: FamilyQueryEnvelope): readonly string[] {
  return family.occurrences.map(
    (occurrence) =>
      `${where(occurrence.span)}  ^${occurrence.exactLexeme}  ${occurrence.ragId}  on ${occurrence.targetId}`,
  );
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

type QueryKind = "written" | "scope" | "inspect" | "family";

interface Answer {
  readonly kind: QueryKind;
  readonly matches: readonly unknown[];
  readonly coverage: Coverage | null;
  readonly lines: readonly string[];
  readonly family?: FamilyQueryEnvelope;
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

  if (request.kind === "family") {
    const outcome = queryFamily(handle, root, request.value, options);
    if (!outcome.ok) return { ok: false, errors: outcome.errors };
    return {
      ok: true,
      answer: {
        kind: "family",
        matches: outcome.family.occurrences,
        coverage: null,
        lines: familyLines(outcome.family),
        family: outcome.family,
      },
    };
  }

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
  readonly family: string | undefined;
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
  if (flags.family !== undefined && (dimension !== null || flags.exact || overlap || flags.reverse)) {
    return fail("--family is separate from --dimension, --exact, --overlap, and --reverse");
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
  if (flags.family !== undefined) kinds.push({ kind: "family", value: flags.family });

  const requested = kinds[0];
  if (requested === undefined) return fail("query needs one of --written, --scope, --inspect, or --family");
  if (kinds.length > 1) return fail("query takes exactly one of --written, --scope, --inspect, or --family");
  if (flags.reverse && requested.kind !== "inspect") return fail("--reverse applies to --inspect");

  // {<Only an implicit root opts into repository-local bootstrap. An explicit
  // `--root` remains a selector against the established database and keeps its
  // pre-bootstrap stdout, exit code, and file effects. ^invariant ^compatibility ^why>}
  const localRoot =
    flags.db === undefined && flags.root === undefined ? repositoryRoot(process.cwd()) : null;
  const localDb = localRoot === null ? undefined : `${localRoot}/.soverain-dev/renown/index.db`;
  const database = flags.db ?? localDb;
  const databaseExisted = database === undefined || existsSync(database);

  let handle: IndexHandle;
  try {
    handle = openIndex(indexOptions(database));
  } catch (error) {
    return reportThrown(error);
  }

  try {
    if (localRoot !== null) {
      const indexed = indexCorpus(handle, flags.root ?? localRoot, process.env);
      if (!indexed.ok) return reportIssues(indexed.errors, json);
      const report = indexed.report;
      const changed = report.parsed > 0 || report.failed > 0 || report.removed > 0;
      if (!databaseExisted || changed) {
        const action = databaseExisted ? "refreshed" : "built";
        process.stderr.write(`renown query: ${action} repository index at ${database}\n`);
      }
    }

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

    if (json && answer.kind === "family" && answer.family !== undefined) {
      emitJsonLine({ ok: true, ...answer.family, corpus });
    } else if (json) {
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

/** §2.1.6: the identity-flags delegation, with its own pinned dangling line. */
async function delegateQueryIdentity(argvAfterVerb: readonly string[]): Promise<number> {
  const mod = await loadModule(PKG_IDENTITY);
  if (mod === undefined) {
    return reportNotInstalled(`renown query: identity expansion requires ${PKG_IDENTITY} (not yet installed)`);
  }
  const runCli = mod["runCli"] as (argv: readonly string[], env: NodeJS.ProcessEnv) => Promise<number>;
  return runCli(["query", ...argvAfterVerb], process.env);
}

// ─── Entry point ─────────────────────────────────────────────────────────────

interface Values {
  readonly profile?: string | undefined;
  readonly json?: boolean | undefined;
  readonly summary?: boolean | undefined;
  readonly db?: string | undefined;
  readonly root?: string | undefined;
  readonly written?: string | undefined;
  readonly scope?: string | undefined;
  readonly inspect?: string | undefined;
  readonly family?: string | undefined;
  readonly reverse?: boolean | undefined;
  readonly under?: string | undefined;
  readonly exact?: boolean | undefined;
  readonly overlap?: boolean | undefined;
  readonly field?: boolean | undefined;
  readonly dimension?: string | undefined;
  readonly profiles?: string | undefined;
  readonly "expand-same-as"?: string | undefined;
  readonly "identity-class"?: string | undefined;
}

/** `check|strip|index|query`: parsed and dispatched here, byte-pinned (§2.1.1). */
async function runNative(
  verb: "capabilities" | "check" | "strip" | "index" | "query",
  rest: readonly string[],
): Promise<number> {
  let values: Values;
  let positionals: readonly string[];
  try {
    const parsed = parseArgs({
      args: [...rest],
      options: {
        profile: { type: "string" },
        json: { type: "boolean" },
        summary: { type: "boolean" },
        db: { type: "string" },
        root: { type: "string" },
        written: { type: "string" },
        scope: { type: "string" },
        inspect: { type: "string" },
        family: { type: "string" },
        reverse: { type: "boolean" },
        under: { type: "string" },
        exact: { type: "boolean" },
        overlap: { type: "boolean" },
        // §2.4.5: deprecated alias for --overlap.
        field: { type: "boolean" },
        dimension: { type: "string" },
        // §2.1.5.
        profiles: { type: "string" },
        // §2.1.6.
        "expand-same-as": { type: "string" },
        "identity-class": { type: "string" },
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
  const summary = values.summary === true;
  if (summary && verb !== "check") return fail("--summary is only valid with check");

  switch (verb) {
    case "capabilities": {
      if (positionals.length > 0) return fail(`unexpected operand '${positionals[0]}'`);
      const capabilities = {
        schema: "renown-capabilities/1",
        grammarVersions: RENOWN_SUPPORTED_GRAMMAR_VERSIONS,
        familyAlgorithm: BASE_FAMILY_ALGORITHM,
        familyQuery: true,
      };
      if (json) emitJsonLine({ ok: true, ...capabilities });
      else process.stdout.write(`${JSON.stringify(capabilities, null, 2)}\n`);
      return EXIT_OK;
    }

    case "check":
    case "strip":
      return runDocumentVerb(verb, positionals, values.profile, json, summary);

    case "index":
      return runIndex(positionals, values.db, json, values.profiles);

    case "query": {
      // §2.1.6: either identity flag delegates the whole invocation, verbatim,
      // before any native query logic (index open, root resolution) runs.
      if (values["expand-same-as"] !== undefined || values["identity-class"] !== undefined) {
        return delegateQueryIdentity(rest);
      }
      return runQuery(positionals, {
        family: values.family,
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
    }
  }
}

/** §2.1: the verb router. No verb / `--help` / an unknown verb: usage, exit 2 (§2.1.7). */
async function main(argv: readonly string[]): Promise<number> {
  const [verb, ...rest] = argv;
  if (verb === undefined) return fail("missing verb");

  const entry = VERB_TABLE[verb];
  if (entry === undefined) return fail(`unknown verb '${verb}'`);

  switch (entry.dispatch) {
    case "native":
      return runNative(verb as "capabilities" | "check" | "strip" | "index" | "query", rest);
    case "in-package":
      return dispatchInPackage(verb, entry.specifier, rest);
    case "future":
      return dispatchFuture(verb, entry.pkg, rest);
    case "optional":
      return dispatchOptional(verb, entry.pkg, entry.source, rest);
  }
}

main(process.argv.slice(2)).then(
  (code) => {
    process.exitCode = code;
  },
  (error: unknown) => {
    process.stderr.write(`renown: ${error instanceof Error ? error.message : String(error)}\n`);
    process.exitCode = EXIT_USAGE;
  },
);
