/**
 * `@soverain/renown-index` — `ast`: the canonical occurrence graph verb.
 *
 * Contract: specs/contracts/r1-interfaces.md §2.2 — the FROZEN `renown-ast/1`
 * envelope, `astDocument`'s library surface, and the `renown ast` CLI (§2.1.2
 * in-package seam, §2.1.3 profile-resolution rule). Normative:
 * specs/normative/renown-spec-1.0.md §13.1.4 (the verb's purpose), §6.7 (the
 * worked example).
 *
 * `astDocument` re-projects the same graph the indexer stores (`indexer.ts`'s
 * `projectGraph`), but as one document's JSON envelope rather than database
 * rows: node ids, spans, lexemes, and the `sequence`/`rag` tuple children are
 * never re-derived, only reshaped (§2.2 pins). The document root — stored by
 * `parseDocument` itself with `virtualKind: "document"` and a null parent — is
 * the envelope's first row; only the corpus root is excluded.
 */
import { readFileSync, realpathSync } from "node:fs";
import { relative, resolve as resolvePath, sep } from "node:path";
import { parseArgs } from "node:util";

import {
  canonicalizeModifier,
  markdownProfile,
  occurrenceLexeme,
  parseDocument,
  profileForPath,
  textProfile,
  type DocumentId,
  type HostProfile,
  type Modifier,
  type ParseOutcome,
  type RagId,
  type RagName,
  type RenownDiagnostic,
  type RenownGrammarVersion,
  type SequenceId,
  type SourceSpan,
} from "@soverain/renown-core";

import type { DocumentParser } from "./indexer.js";
import { loadRegistryEnvironment, type RegistryEnvironment } from "./registry.js";

// ─── §2.2 envelope surface ────────────────────────────────────────────────────

export interface AstSpan {
  readonly startByte: number;
  readonly endByte: number;
  readonly startLine: number;
  readonly endLine: number;
}

export interface AstSequenceRow {
  readonly id: string;
  readonly parentId: string | null;
  readonly virtualKind: "document" | null;
  readonly span: AstSpan | null;
  readonly value: string;
  readonly rags: readonly string[];
}

export interface AstOccurrenceRow {
  readonly id: string;
  readonly targetId: string;
  readonly targetKind: "sequence" | "rag";
  readonly name: string;
  readonly lexeme: string;
  readonly modifier: Modifier | null;
  readonly metaRags: readonly string[];
  readonly span: AstSpan;
}

export interface AstDeclarationsUsed {
  readonly tags: Record<string, { readonly dimension: string; readonly scale: string }>;
  readonly undeclaredNames: readonly string[];
}

export interface AstEnvelope {
  readonly ok: true;
  readonly schema: "renown-ast/1";
  readonly document: {
    readonly path: string;
    readonly profile: string;
    readonly grammarVersion?: RenownGrammarVersion;
  };
  readonly sequences: readonly AstSequenceRow[];
  readonly occurrences: readonly AstOccurrenceRow[];
  readonly declarationsUsed: AstDeclarationsUsed;
  readonly lints: readonly RenownDiagnostic[];
}

export type AstOutcome =
  | { readonly ok: true; readonly envelope: AstEnvelope }
  | { readonly ok: false; readonly diagnostics: readonly RenownDiagnostic[] };

function spanOut(span: SourceSpan): AstSpan {
  return { startByte: span.startByte, endByte: span.endByte, startLine: span.startLine, endLine: span.endLine };
}

/**
 * §2.2: the graph rows for one already-parsed document.
 *
 * Sequences: the corpus root is excluded; every other non-rag record is kept,
 * the document root (a stored record, not synthesized here) sorted first and
 * the rest by `(startByte, id)`. A real sequence's `sequence[2]` is exactly
 * the level-0 rag ids parsed onto it, already in document order (§9.2's
 * left-to-right scan pushes each tag list the instant its `^` is scanned) —
 * the same array the indexer stores as-is, reused rather than recomputed.
 *
 * Occurrences: every rag record, sorted by `(startByte, endByte)` — document
 * order, since a rag's span is never empty (a bare `^tag` still spans its
 * name). `sequence[2]` on a rag is its meta-rag children, same reuse.
 */
export function astDocument(
  source: string,
  path: string,
  parser: DocumentParser,
  environment: RegistryEnvironment,
): AstOutcome {
  const documentId = path as DocumentId;
  const outcome = parser.parse(source, documentId);
  if (!outcome.ok) return { ok: false, diagnostics: outcome.diagnostics };

  const graph = outcome.graph;
  const isRag = (id: SequenceId): boolean => graph.ragIds.has(id as RagId);

  let documentRow: AstSequenceRow | undefined;
  const realRows: AstSequenceRow[] = [];
  for (const [id, record] of graph.sequences) {
    if (id === graph.corpusRootId || record.virtualKind === "corpus") continue;
    if (isRag(id)) continue;

    const virtual = record.virtualKind !== null;
    const row: AstSequenceRow = {
      id,
      parentId: virtual ? null : (record.sequence[0] as string | null),
      virtualKind: record.virtualKind as "document" | null,
      span: record.span === null ? null : spanOut(record.span),
      value: record.sequence[1],
      rags: record.sequence[2] as readonly string[],
    };
    if (id === outcome.documentRootId) documentRow = row;
    else realRows.push(row);
  }
  realRows.sort((a, b) => {
    const bySpan = (a.span as AstSpan).startByte - (b.span as AstSpan).startByte;
    return bySpan !== 0 ? bySpan : a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
  });
  const sequences = documentRow === undefined ? realRows : [documentRow, ...realRows];

  const occPairs: { readonly row: AstOccurrenceRow; readonly startByte: number; readonly endByte: number }[] = [];
  for (const [id, record] of graph.sequences) {
    if (!isRag(id)) continue;
    const ragIdentity = id as RagId;
    const { name, modifier } = occurrenceLexeme(graph, ragIdentity);
    const canonical = modifier === null ? null : canonicalizeModifier(modifier);
    const target = record.sequence[0] as SequenceId;
    const span = record.span as SourceSpan;
    occPairs.push({
      row: {
        id,
        targetId: target,
        targetKind: isRag(target) ? "rag" : "sequence",
        name,
        lexeme: record.sequence[1],
        modifier: canonical,
        metaRags: record.sequence[2] as readonly string[],
        span: spanOut(span),
      },
      startByte: span.startByte,
      endByte: span.endByte,
    });
  }
  occPairs.sort((a, b) => a.startByte - b.startByte || a.endByte - b.endByte);
  const occurrences = occPairs.map((pair) => pair.row);

  const names = new Set<string>();
  for (const occurrence of occurrences) names.add(occurrence.name);

  const tags: Record<string, { readonly dimension: string; readonly scale: string }> = {};
  const undeclaredNames: string[] = [];
  for (const name of [...names].sort()) {
    const tag = environment.tags.get(name as RagName);
    if (tag === undefined) {
      undeclaredNames.push(name);
      continue;
    }
    const dimension = environment.dimensions.get(tag.dimension);
    tags[name] = { dimension: tag.dimension, scale: dimension === undefined ? "" : dimension.scale };
  }

  return {
    ok: true,
    envelope: {
      ok: true,
      schema: "renown-ast/1",
      document:
        outcome.grammarVersion === "renown/1.1"
          ? { path, profile: parser.profileName, grammarVersion: outcome.grammarVersion }
          : { path, profile: parser.profileName },
      sequences,
      occurrences,
      declarationsUsed: { tags, undeclaredNames },
      lints: outcome.lints,
    },
  };
}

// ─── §2.1.2/.3: the CLI seam ──────────────────────────────────────────────────

const EXIT_OK = 0;
const EXIT_DIAGNOSTICS = 1;
const EXIT_USAGE = 2;

const PKG_PROFILES_CODE = "@soverain/renown-profiles-code";
const SCHEMA = "renown-ast/1";

const PROFILES: { readonly markdown: HostProfile; readonly text: HostProfile } = {
  markdown: markdownProfile,
  text: textProfile,
};

function isProfileName(name: string): name is "markdown" | "text" | "ts-js" | "python" {
  return name === "markdown" || name === "text" || name === "ts-js" || name === "python";
}

function nativeDocumentParser(profile: HostProfile): DocumentParser {
  return {
    profileName: profile.name,
    parse: (source, documentId) => parseDocument(source, { documentId, profile }),
  };
}

/** The one `await import()`: `specifier` is always the literal package constant above. */
async function loadModule(specifier: string): Promise<Record<string, unknown> | undefined> {
  try {
    return (await import(specifier)) as Record<string, unknown>;
  } catch {
    return undefined;
  }
}

async function attemptProfilesCodeAuto(file: string): Promise<DocumentParser | undefined> {
  const mod = await loadModule(PKG_PROFILES_CODE);
  if (mod === undefined) return undefined;
  const hostParserFor = mod["hostParserFor"] as (path: string) => DocumentParser | null;
  const parser = hostParserFor(file);
  return parser === null ? undefined : parser;
}

async function attemptProfilesCodeExplicit(name: "ts-js" | "python"): Promise<DocumentParser | undefined> {
  const mod = await loadModule(PKG_PROFILES_CODE);
  if (mod === undefined) return undefined;
  const codeProfileByName = mod["codeProfileByName"] as (name: string) => unknown;
  const parseHostDocument = mod["parseHostDocument"] as (
    source: string,
    documentId: DocumentId,
    profile: unknown,
  ) => ParseOutcome;
  const codeProfile = codeProfileByName(name);
  return {
    profileName: name,
    parse: (source, documentId) => parseHostDocument(source, documentId, codeProfile),
  };
}

/** RN101: no profile for the path/extension and none supplied (m1 §4.1, H10). */
function unknownProfileDiagnostic(file: string): RenownDiagnostic {
  return {
    code: "RN101",
    severity: "error",
    message: `no host profile for '${file}'; pass --profile <markdown|text>`,
    span: null,
  };
}

type ParserResolution =
  | { readonly ok: true; readonly parser: DocumentParser }
  | { readonly ok: false; readonly reason: "diagnostics"; readonly diagnostics: readonly RenownDiagnostic[] }
  | { readonly ok: false; readonly reason: "not-installed"; readonly message: string };

/** §2.1.3, shared with `check`/`strip`/`compile`/`adopt`. */
async function resolveParser(file: string, requested: string | undefined): Promise<ParserResolution> {
  if (requested === "markdown" || requested === "text") {
    return { ok: true, parser: nativeDocumentParser(PROFILES[requested]) };
  }
  if (requested === "ts-js" || requested === "python") {
    const parser = await attemptProfilesCodeExplicit(requested);
    if (parser === undefined) {
      return {
        ok: false,
        reason: "not-installed",
        message: `renown: --profile ${requested} requires ${PKG_PROFILES_CODE} (not yet installed)`,
      };
    }
    return { ok: true, parser };
  }

  const native = profileForPath(file);
  if (native !== null) return { ok: true, parser: nativeDocumentParser(native) };

  const auto = await attemptProfilesCodeAuto(file);
  if (auto !== undefined) return { ok: true, parser: auto };

  return { ok: false, reason: "diagnostics", diagnostics: [unknownProfileDiagnostic(file)] };
}

function emitJsonLine(payload: unknown): void {
  process.stdout.write(`${JSON.stringify(payload)}\n`);
}

function fail(message: string): number {
  process.stderr.write(`renown ast: ${message}\n`);
  return EXIT_USAGE;
}

interface AstArgs {
  readonly profile?: string;
  readonly root?: string;
  readonly json?: boolean;
}

/**
 * `renown ast <file> [--profile <name>] [--root <path>] [--json]` (§2.2).
 * Always emits the single-line `renown-ast/1` envelope to stdout — `--json`
 * is accepted and changes nothing. `--root` (default cwd) locates the
 * registry *files* via `loadRegistryEnvironment`; no index database is ever
 * opened. `documentId` (and therefore every id in the envelope) is the given
 * file's path relative to `--root`.
 */
export async function run(argv: readonly string[], env: Readonly<Record<string, string | undefined>>): Promise<number> {
  let values: AstArgs;
  let positionals: string[];
  try {
    const parsed = parseArgs({
      args: argv as string[],
      options: {
        profile: { type: "string" },
        root: { type: "string" },
        json: { type: "boolean" },
      },
      allowPositionals: true,
    });
    values = parsed.values;
    positionals = parsed.positionals;
  } catch (error) {
    return fail(error instanceof Error ? error.message : "could not parse arguments");
  }

  const [file, ...extra] = positionals;
  if (file === undefined) return fail("ast needs a <file> operand");
  if (extra.length > 0) return fail(`unexpected operand '${extra[0]}'`);
  if (values.profile !== undefined && !isProfileName(values.profile)) {
    return fail(`unknown profile '${values.profile}' (expected markdown, text, ts-js, or python)`);
  }

  let root: string;
  try {
    root = realpathSync(values.root ?? process.cwd());
  } catch (error) {
    process.stderr.write(`renown ast: ${error instanceof Error ? error.message : "cannot resolve --root"}\n`);
    return EXIT_USAGE;
  }

  const environmentOutcome = loadRegistryEnvironment(root, env);
  if (!environmentOutcome.ok) {
    for (const item of environmentOutcome.errors) {
      process.stderr.write(`renown ast: ${item.code} ${item.path}: ${item.message}\n`);
    }
    return EXIT_USAGE;
  }

  const absoluteFile = resolvePath(file);
  let source: string;
  try {
    source = readFileSync(absoluteFile, "utf8");
  } catch (error) {
    process.stderr.write(`renown ast: ${error instanceof Error ? error.message : `cannot read '${file}'`}\n`);
    return EXIT_USAGE;
  }

  const resolution = await resolveParser(file, values.profile);
  if (!resolution.ok) {
    if (resolution.reason === "not-installed") {
      process.stderr.write(`${resolution.message}\n`);
      return EXIT_USAGE;
    }
    emitJsonLine({ ok: false, schema: SCHEMA, diagnostics: resolution.diagnostics });
    return EXIT_DIAGNOSTICS;
  }

  const documentId = relative(root, absoluteFile).split(sep).join("/");
  const outcome = astDocument(source, documentId, resolution.parser, environmentOutcome.environment);
  if (!outcome.ok) {
    emitJsonLine({ ok: false, schema: SCHEMA, diagnostics: outcome.diagnostics });
    return EXIT_DIAGNOSTICS;
  }

  emitJsonLine(outcome.envelope);
  return EXIT_OK;
}
