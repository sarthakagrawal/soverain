/**
 * `@soverain/renown-index` — the corpus walk and the incremental reindex.
 *
 * Contract: specs/contracts/m2-interfaces.rn §2.3 — the six pins (walk rules,
 * DocumentId, hash-based invalidation, idempotence, failed documents, row
 * shapes), §2.6 (determinism: node ids and exact keys stored verbatim, float
 * mirrors pre-widened, `parser_version`), §4.2 (RX006 for an invalid registry
 * environment). Normative: renown-spec-1.0.md §9.8 — a document that fails
 * partition, parse, `validateGraph`, or declaration checking has **no query
 * semantics**, so it is recorded with its diagnostics and contributes no
 * sequence or occurrence rows at all; §4.6 — an incompatible registry
 * environment is never resolved by precedence, it fails the whole operation.
 *
 * Three properties are worth stating outright, because the code reads as
 * bookkeeping and they are the reason the bookkeeping is shaped this way:
 *
 * 1. **Nothing here re-derives an identity.** Node ids, occurrence lexemes, and
 *    exact keys are renown-core outputs, written to the database as they were
 *    returned (§2.6.1–.2). The one thing that makes them corpus-relative is the
 *    `documentId` handed to `parseDocument` — pin 2 — and it is computed once,
 *    in `walk`. There is no second place where a `#b…` string is assembled.
 * 2. **Invalidation is hash-based, never mtime-based** (pin 3). A touched file
 *    with unchanged bytes is skipped; a rewritten file with a preserved mtime is
 *    re-parsed. The three inputs are the content digest, the registry digest,
 *    and `PARSER_VERSION` — together, everything a document's rows depend on.
 * 3. **A document's rows are replaced, never merged** (pin 3). One transaction
 *    deletes every row the document owns and writes the new ones, so a re-parse
 *    can never leave an orphan behind and a failure mid-corpus cannot leave one
 *    document half-written.
 *
 * Parsing arrives exclusively from `@soverain/renown-core`'s root (§6 note 2):
 * this module never inspects `.rn` content itself.
 */
import { createHash } from "node:crypto";
import { readFileSync, readdirSync, realpathSync, type Dirent } from "node:fs";
import { join } from "node:path";
import {
  BASE_FAMILY_ALGORITHM,
  baseAsciiV1,
  canonicalizeModifier,
  exactKey,
  inspectRenownGrammarVersion,
  occurrenceLexeme,
  parseDocument,
  profileForPath,
  unsupportedRenownGrammarDiagnostic,
  validateGraph,
  type CanonicalDecimal,
  type BaseFamilyKey,
  type DocumentId,
  type HostProfile,
  type Modifier,
  type ParseOutcome,
  type RagId,
  type RenownDiagnostic,
  type RenownGraph,
  type RenownGrammarVersion,
  type SequenceId,
  type StripOutcome,
} from "@soverain/renown-core";
import type { SqliteDatabase } from "@soverain/soverain-sqlite";

import type { RxIssue } from "./errors.js";
import type { IndexHandle } from "./schema.js";
import { RenownIndexError } from "./errors.js";
import { checkDeclarations, loadRegistryEnvironment, type RegistryEnvironment } from "./registry.js";

// ─── §2.3 surface ────────────────────────────────────────────────────────────

export interface IndexReport {
  /** The realpath the walk started from — the corpus's canonical identity. */
  readonly corpusRoot: string;
  /** Profiled files found by the walk. */
  readonly scanned: number;
  /** Documents re-parsed into rows this run. */
  readonly parsed: number;
  /** Documents whose stored rows were still valid (pin 3). */
  readonly skipped: number;
  /** Documents re-parsed into a `failed` record this run. */
  readonly failed: number;
  /** Documents whose files are gone, and whose rows were dropped. */
  readonly removed: number;
  readonly registryDigest: string;
}

export type IndexOutcome =
  | { readonly ok: true; readonly report: IndexReport }
  | { readonly ok: false; readonly errors: readonly RxIssue[] };

// ─── §3.4 the resolver seam (amends this section under ADR-0007) ────────────

/**
 * A parser bound to one document. `profileName` is stored verbatim in
 * `documents.profile`; `parse` produces the same `ParseOutcome` shape
 * `parseDocument` does, so node ids and spans reaching this module are never
 * re-derived here regardless of which path produced them (§2.6.1).
 */
export interface DocumentParser {
  readonly profileName: string;
  parse(source: string, documentId: DocumentId): ParseOutcome;
  strip?(source: string, documentId: DocumentId): StripOutcome;
}

/**
 * §3.4.2: the resolver decides eligibility. A path the resolver maps to
 * `null` is not indexed, even one `profileForPath` would natively profile.
 */
export type DocumentParserResolver = (path: string) => DocumentParser | null;

/** §3.4.1: `resolver` absent (or `options` itself absent) is the unchanged m2 path. */
export interface IndexCorpusOptions {
  readonly resolver?: DocumentParserResolver;
}

/** §2.6.4. Bumping this is a contract change; it also invalidates every row. */
const PARSER_VERSION = "renown-index/m3-family-v1";

// ─── §2.3.1 the walk ─────────────────────────────────────────────────────────

/** Directory names the walk never descends into (pin 1). */
const SKIPPED_DIRECTORIES: ReadonlySet<string> = new Set(["node_modules", "dist"]);

/**
 * §2.3.1: depth-first from the realpath, lexicographic within each directory.
 * Skipped: any segment starting with `.`; `node_modules` and `dist`
 * directories; symlinks, which are never followed — `readdirSync` with
 * `withFileTypes` reports link-level types, so a symlink is neither a file nor
 * a directory here and falls through both branches.
 *
 * Indexed: without a resolver, exactly the paths `profileForPath` profiles —
 * the dispatch decision lives in renown-core (m1 §1.9, H10), so extension
 * lists never appear here. With a §3.4 resolver, exactly the paths the
 * resolver maps to a non-null `DocumentParser` (§3.4.2): the eligible set is
 * the resolver's alone, so a natively-profiled file the resolver declines is
 * not indexed either.
 *
 * The returned paths are forward-slash and corpus-relative: they *are* the
 * DocumentIds of pin 2, and the parser beside each one is the parser that
 * will be handed that same string as `documentId`.
 */
interface ScannedFile {
  readonly documentId: DocumentId;
  readonly absolute: string;
  readonly profileName: string;
  readonly parseSource: (source: string, documentId: DocumentId) => ParseOutcome;
}

/** The default (no-resolver) `DocumentParser`: `profileForPath` plus `parseDocument`. */
function nativeDocumentParser(profile: HostProfile): DocumentParser {
  return {
    profileName: profile.name,
    parse: (source, documentId) => parseDocument(source, { documentId, profile }),
  };
}

function walk(root: string, resolver?: DocumentParserResolver): readonly ScannedFile[] {
  const found: ScannedFile[] = [];

  const descend = (directory: string, prefix: string): void => {
    let entries: readonly Dirent[];
    try {
      entries = readdirSync(directory, { withFileTypes: true });
    } catch {
      // An unreadable directory contributes nothing rather than failing the
      // corpus: the walk's job is to find what is there, and a document that
      // cannot be reached is indistinguishable from one that was deleted.
      return;
    }

    const ordered = [...entries].sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
    for (const entry of ordered) {
      if (entry.name.startsWith(".")) continue;
      if (entry.isSymbolicLink()) continue;

      const relative = prefix === "" ? entry.name : `${prefix}/${entry.name}`;
      if (entry.isDirectory()) {
        if (SKIPPED_DIRECTORIES.has(entry.name)) continue;
        descend(join(directory, entry.name), relative);
        continue;
      }
      if (!entry.isFile()) continue;

      const parser =
        resolver === undefined
          ? (() => {
              const profile = profileForPath(relative);
              return profile === null ? null : nativeDocumentParser(profile);
            })()
          : resolver(relative);
      if (parser === null) continue;
      found.push({
        documentId: relative as DocumentId,
        absolute: join(directory, entry.name),
        profileName: parser.profileName,
        parseSource: parser.parse,
      });
    }
  };

  descend(root, "");
  return found;
}

// ─── §2.6.3 the pre-widened float mirrors ────────────────────────────────────

/**
 * §2.6.3, verbatim. The mirrors are **candidate-only** (CONFLICTS #2): they are
 * deliberately wider than the exact value on both sides so that a non-strict
 * SQL comparison over them can never exclude a row the exact recheck would have
 * accepted. The pinned property is `floatLo(v) < v < floatHi(v)` for every
 * canonical decimal `v` — hence the special case at zero, where a relative
 * widening would be no widening at all.
 */
function floatLo(value: number): number {
  return value === 0 ? -Number.MIN_VALUE : value - Math.abs(value) * Number.EPSILON * 4;
}

function floatHi(value: number): number {
  return value === 0 ? Number.MIN_VALUE : value + Math.abs(value) * Number.EPSILON * 4;
}

/** Canonical decimals are grammar-`real`, so `Number` never yields `NaN`. */
function asNumber(value: CanonicalDecimal): number {
  return Number(value);
}

// ─── The rows one document contributes ───────────────────────────────────────

interface SequenceRow {
  readonly sequenceId: string;
  readonly parentId: string | null;
  readonly topId: string | null;
  readonly virtualKind: string | null;
  readonly startByte: number | null;
  readonly endByte: number | null;
  readonly startLine: number | null;
  readonly endLine: number | null;
  readonly value: string;
}

interface IntervalRow {
  readonly lo: string;
  readonly hi: string;
  readonly loClosed: boolean;
  readonly hiClosed: boolean;
  readonly loF: number;
  readonly hiF: number;
}

interface OccurrenceRow {
  readonly ragId: string;
  readonly targetId: string;
  readonly targetKind: "sequence" | "rag";
  readonly level0Id: string;
  readonly name: string;
  readonly lexeme: string;
  readonly modifierKind: "scalar" | "interval" | "set" | null;
  readonly exactKey: string;
  readonly baseFamily: BaseFamilyKey;
  readonly familyAlgorithm: typeof BASE_FAMILY_ALGORITHM;
  readonly startByte: number;
  readonly endByte: number;
  readonly startLine: number;
  readonly endLine: number;
  readonly interval: IntervalRow | null;
  readonly setValues: readonly CanonicalDecimal[];
}

interface DocumentRows {
  readonly grammarVersion: RenownGrammarVersion;
  readonly sequences: readonly SequenceRow[];
  readonly occurrences: readonly OccurrenceRow[];
}

/**
 * §2.3.6. A canonicalized modifier decides both the stored `modifier_kind` and
 * the modifier rows, so the two always agree with `exact_key` — which
 * canonicalizes internally (§1.5). A closed degenerate interval and a singleton
 * set are scalars by the time they reach here, and a scalar is stored as the
 * closed `[v,v]` interval row pin 6 names, which is what lets one interval index
 * answer for scalars and ranges alike.
 */
function intervalRowFor(modifier: Modifier): IntervalRow | null {
  switch (modifier.kind) {
    case "scalar":
      return {
        lo: modifier.value,
        hi: modifier.value,
        loClosed: true,
        hiClosed: true,
        loF: floatLo(asNumber(modifier.value)),
        hiF: floatHi(asNumber(modifier.value)),
      };

    case "interval":
      return {
        lo: modifier.lower,
        hi: modifier.upper,
        loClosed: modifier.lowerClosed,
        hiClosed: modifier.upperClosed,
        loF: floatLo(asNumber(modifier.lower)),
        hiF: floatHi(asNumber(modifier.upper)),
      };

    case "set":
      // Sets are excluded from `modifier_intervals` by the schema comment: a
      // set is not an interval, and pretending it is one would make `{0,100}`
      // answer for `[0,100]`.
      return null;
  }
}

/**
 * Projects a parsed graph onto the schema's rows.
 *
 * The corpus root is not stored (§2.1): a graph produced for one document
 * carries a corpus root that means nothing outside that parse, and storing it
 * would put a node in the table that no query may ever answer with (I13).
 * The document root *is* stored, with a null `parent_id` — its real parent is
 * the corpus root — and a null `top_id`.
 */
function projectGraph(graph: RenownGraph): DocumentRows {
  const isRag = (id: SequenceId): boolean => graph.ragIds.has(id as RagId);

  /**
   * The depth-1 (maximal non-virtual) ancestor: climb while the parent is a
   * real sequence, stop at the one whose parent is virtual. A top-level
   * sequence therefore answers with itself, which is exactly the `top_id`
   * scope search groups by (§2.4.2).
   */
  const topOf = (id: SequenceId): SequenceId => {
    let current = id;
    for (;;) {
      const parent = graph.sequences.get(current)?.sequence[0] ?? null;
      if (parent === null) return current;
      const parentRecord = graph.sequences.get(parent);
      if (parentRecord === undefined || parentRecord.virtualKind !== null) return current;
      current = parent;
    }
  };

  /** The level-0 occurrence: climb the meta-tree until the target is a sequence. */
  const level0Of = (id: RagId): SequenceId => {
    let current: SequenceId = id;
    for (;;) {
      const target = graph.sequences.get(current)?.sequence[0] ?? null;
      if (target === null || !isRag(target)) return current;
      current = target;
    }
  };

  const sequences: SequenceRow[] = [];
  const occurrences: OccurrenceRow[] = [];

  for (const [id, record] of graph.sequences) {
    if (id === graph.corpusRootId || record.virtualKind === "corpus") continue;

    if (!isRag(id)) {
      const virtual = record.virtualKind !== null;
      sequences.push({
        sequenceId: id,
        parentId: virtual ? null : (record.sequence[0] as string | null),
        topId: virtual ? null : topOf(id),
        virtualKind: record.virtualKind,
        startByte: record.span?.startByte ?? null,
        endByte: record.span?.endByte ?? null,
        startLine: record.span?.startLine ?? null,
        endLine: record.span?.endLine ?? null,
        value: record.sequence[1],
      });
      continue;
    }

    const ragIdentity = id as RagId;
    const { name, modifier } = occurrenceLexeme(graph, ragIdentity);
    const canonical = modifier === null ? null : canonicalizeModifier(modifier);
    const target = record.sequence[0] as SequenceId;
    const span = record.span;
    occurrences.push({
      ragId: id,
      targetId: target,
      targetKind: isRag(target) ? "rag" : "sequence",
      level0Id: level0Of(ragIdentity),
      name,
      // §1.9.4: the tuple value is the as-written lexeme. Stored raw, so the
      // spelling a document actually used stays recoverable from the index.
      lexeme: record.sequence[1],
      modifierKind: canonical === null ? null : canonical.kind,
      exactKey: exactKey(name, modifier),
      baseFamily: baseAsciiV1(name),
      familyAlgorithm: BASE_FAMILY_ALGORITHM,
      startByte: span?.startByte ?? 0,
      endByte: span?.endByte ?? 0,
      startLine: span?.startLine ?? 1,
      endLine: span?.endLine ?? 1,
      interval: canonical === null ? null : intervalRowFor(canonical),
      setValues: canonical !== null && canonical.kind === "set" ? canonical.values : [],
    });
  }

  // `seq` is written order within the document (§2.1), assigned after the fact
  // because `graph.sequences` is keyed by identity, not by position.
  occurrences.sort((a, b) => a.startByte - b.startByte || a.endByte - b.endByte);
  return {
    grammarVersion: graph.grammarVersion ?? "renown/1.0",
    sequences,
    occurrences,
  };
}

// ─── Parsing one document (§2.3.5) ───────────────────────────────────────────

type DocumentOutcome =
  | { readonly ok: true; readonly grammarVersion: RenownGrammarVersion; readonly rows: DocumentRows }
  | {
      readonly ok: false;
      readonly grammarVersion: RenownGrammarVersion;
      readonly diagnostics: readonly RenownDiagnostic[];
    };

/**
 * §2.3.5 and renown-spec §9.8. The four ways a document loses its query
 * semantics — partition, parse, `validateGraph`, RN006 — all land in the same
 * `failed` shape carrying the full diagnostic list, and none of them produce a
 * single row. Lint-only outcomes (RNL01) index as `ok`; M2 does not store lints
 * at all, so they are read and dropped here deliberately rather than by
 * omission.
 */
function parseOne(
  source: string,
  documentId: DocumentId,
  parseSource: (source: string, documentId: DocumentId) => ParseOutcome,
  environment: RegistryEnvironment,
): DocumentOutcome {
  const grammarVersion = inspectRenownGrammarVersion(source).grammarVersion;
  const outcome = parseSource(source, documentId);
  if (!outcome.ok) return { ok: false, grammarVersion, diagnostics: outcome.diagnostics };

  // m1 §1.3 pins that every `ok` parse validates to `[]`, so this branch is a
  // guard against renown-core regressing, not a path documents travel. RN102
  // carries it: of the two pipeline-level codes it is the structural one, and
  // its span is `null` because an invariant break belongs to the graph rather
  // than to any one token.
  const violations = validateGraph(outcome.graph);
  if (violations.length > 0) {
    return {
      ok: false,
      grammarVersion,
      diagnostics: violations.map((violation) => ({
        code: "RN102" as const,
        severity: "error" as const,
        message: `${violation.invariant}: ${violation.message}`,
        span: null,
      })),
    };
  }

  const declarationViolations = checkDeclarations(outcome.graph, environment);
  if (declarationViolations.length > 0) {
    return { ok: false, grammarVersion, diagnostics: declarationViolations };
  }

  const rows = projectGraph(outcome.graph);
  return { ok: true, grammarVersion: rows.grammarVersion, rows };
}

// ─── The database side ───────────────────────────────────────────────────────

function boolean(value: boolean): number {
  return value ? 1 : 0;
}

/** ISO-8601 UTC at second resolution, as the `corpora.indexed_at` column pins. */
function nowIso(): string {
  return `${new Date().toISOString().slice(0, 19)}Z`;
}

/** Prepared once per `indexCorpus` call — every write below goes through these. */
function statements(db: SqliteDatabase) {
  return {
    deleteIntervals: db.prepare(
      "DELETE FROM modifier_intervals WHERE corpus_id = ? AND rag_id IN (SELECT rag_id FROM occurrences WHERE corpus_id = ? AND document_path = ?)",
    ),
    deleteSetValues: db.prepare(
      "DELETE FROM modifier_set_values WHERE corpus_id = ? AND rag_id IN (SELECT rag_id FROM occurrences WHERE corpus_id = ? AND document_path = ?)",
    ),
    deleteOccurrences: db.prepare(
      "DELETE FROM occurrences WHERE corpus_id = ? AND document_path = ?",
    ),
    deleteSequences: db.prepare("DELETE FROM sequences WHERE corpus_id = ? AND document_path = ?"),
    deleteDocument: db.prepare("DELETE FROM documents WHERE corpus_id = ? AND path = ?"),
    insertDocument: db.prepare(
      "INSERT INTO documents (corpus_id, path, profile, content_sha256, byte_length, status, diagnostics, grammar_version) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
    ),
    insertSequence: db.prepare(
      "INSERT INTO sequences (sequence_id, corpus_id, document_path, parent_id, top_id, virtual_kind, start_byte, end_byte, start_line, end_line, value) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
    ),
    insertOccurrence: db.prepare(
      "INSERT INTO occurrences (rag_id, corpus_id, document_path, target_id, target_kind, level0_id, name, lexeme, modifier_kind, exact_key, start_byte, end_byte, seq, base_family, family_algorithm, start_line, end_line) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
    ),
    insertInterval: db.prepare(
      "INSERT INTO modifier_intervals (corpus_id, rag_id, name, lo, hi, lo_closed, hi_closed, lo_f, hi_f) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
    ),
    insertSetValue: db.prepare(
      "INSERT INTO modifier_set_values (corpus_id, rag_id, name, value, value_f) VALUES (?, ?, ?, ?, ?)",
    ),
  };
}

type Statements = ReturnType<typeof statements>;

/** Every row this document owns, in foreign-key-safe order (§2.3.3). */
function clearDocument(sql: Statements, corpusId: number, path: string): void {
  sql.deleteIntervals.run(corpusId, corpusId, path);
  sql.deleteSetValues.run(corpusId, corpusId, path);
  sql.deleteOccurrences.run(corpusId, path);
  sql.deleteSequences.run(corpusId, path);
  sql.deleteDocument.run(corpusId, path);
}

function writeDocument(
  sql: Statements,
  corpusId: number,
  file: ScannedFile,
  digest: string,
  byteLength: number,
  outcome: DocumentOutcome,
): void {
  const path = file.documentId as string;
  clearDocument(sql, corpusId, path);
  sql.insertDocument.run(
    corpusId,
    path,
    file.profileName,
    digest,
    byteLength,
    outcome.ok ? "ok" : "failed",
    outcome.ok ? null : JSON.stringify(outcome.diagnostics),
    outcome.grammarVersion,
  );
  if (!outcome.ok) return;

  for (const row of outcome.rows.sequences) {
    sql.insertSequence.run(
      row.sequenceId,
      corpusId,
      path,
      row.parentId,
      row.topId,
      row.virtualKind,
      row.startByte,
      row.endByte,
      row.startLine,
      row.endLine,
      row.value,
    );
  }

  let seq = 0;
  for (const row of outcome.rows.occurrences) {
    sql.insertOccurrence.run(
      row.ragId,
      corpusId,
      path,
      row.targetId,
      row.targetKind,
      row.level0Id,
      row.name,
      row.lexeme,
      row.modifierKind,
      row.exactKey,
      row.startByte,
      row.endByte,
      seq,
      row.baseFamily,
      row.familyAlgorithm,
      row.startLine,
      row.endLine,
    );
    seq += 1;

    if (row.interval !== null) {
      sql.insertInterval.run(
        corpusId,
        row.ragId,
        row.name,
        row.interval.lo,
        row.interval.hi,
        boolean(row.interval.loClosed),
        boolean(row.interval.hiClosed),
        row.interval.loF,
        row.interval.hiF,
      );
    }
    for (const value of row.setValues) {
      sql.insertSetValue.run(corpusId, row.ragId, row.name, value, asNumber(value));
    }
  }
}

/**
 * The declaration environment as rows, so that a dimension query (§2.4.6) reads
 * the environment the corpus was *indexed under* rather than whatever is on
 * disk at query time. Replaced wholesale each run: the environment is a single
 * value, and merging it incrementally would let a removed declaration survive.
 */
function writeEnvironment(
  db: SqliteDatabase,
  corpusId: number,
  environment: RegistryEnvironment,
): void {
  db.prepare("DELETE FROM dimensions WHERE corpus_id = ?").run(corpusId);
  db.prepare("DELETE FROM declarations WHERE corpus_id = ?").run(corpusId);

  const insertDimension = db.prepare(
    "INSERT INTO dimensions (corpus_id, name, scale, encoding, integers_only, domain_lo, domain_hi, lo_closed, hi_closed, pool) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
  );
  for (const dimension of environment.dimensions.values()) {
    const domain = dimension.domain;
    insertDimension.run(
      corpusId,
      dimension.name,
      dimension.scale,
      dimension.encoding,
      boolean(dimension.integersOnly),
      domain?.lo ?? null,
      domain?.hi ?? null,
      domain === null ? null : boolean(domain.loClosed),
      domain === null ? null : boolean(domain.hiClosed),
      dimension.pool,
    );
  }

  const insertDeclaration = db.prepare(
    "INSERT INTO declarations (corpus_id, tag_name, dimension, required, modifier_kinds) VALUES (?, ?, ?, ?, ?)",
  );
  for (const tag of environment.tags.values()) {
    insertDeclaration.run(
      corpusId,
      tag.name,
      tag.dimension,
      boolean(tag.required),
      tag.modifierKinds === null ? null : JSON.stringify(tag.modifierKinds),
    );
  }
}

interface CorpusState {
  readonly corpusId: number;
  /** True when the stored digest or parser version no longer matches (pin 3). */
  readonly stale: boolean;
}

function ensureCorpus(db: SqliteDatabase, root: string, digest: string): CorpusState {
  const existing = db
    .prepare(
      "SELECT corpus_id, registry_digest, parser_version, family_algorithm FROM corpora WHERE root = ?",
    )
    .get(root);

  if (existing !== undefined) {
    if (existing["family_algorithm"] !== BASE_FAMILY_ALGORITHM) {
      throw new RenownIndexError(
        "RX002",
        `index family algorithm ${String(existing["family_algorithm"])} is unsupported (expected ${BASE_FAMILY_ALGORITHM})`,
      );
    }
    return {
      corpusId: Number(existing["corpus_id"]),
      stale:
        existing["registry_digest"] !== digest || existing["parser_version"] !== PARSER_VERSION,
    };
  }

  const inserted = db
    .prepare(
      "INSERT INTO corpora (root, registry_digest, parser_version, indexed_at, family_algorithm) VALUES (?, ?, ?, ?, ?)",
    )
    .run(root, digest, PARSER_VERSION, nowIso(), BASE_FAMILY_ALGORITHM);
  // A corpus that did not exist has no documents, so nothing is stale — every
  // document it holds is about to be parsed for the first time anyway.
  return { corpusId: Number(inserted.lastInsertRowid), stale: false };
}

// ─── §2.3 indexCorpus ────────────────────────────────────────────────────────

/**
 * Indexes `corpusRoot`, re-parsing exactly the documents whose rows are no
 * longer valid.
 *
 * The one whole-operation failure is RX006 (§0 fail-closed, renown-spec §4.6):
 * if the layers of the registry environment contradict each other there is no
 * environment to check declarations against, and picking one layer by
 * precedence would silently index a corpus under rules nobody declared. Every
 * *document*-level failure, by contrast, is recorded rather than thrown — one
 * malformed file must not cost the corpus its index.
 *
 * §2.3.4, conformance-pinned: re-indexing an unchanged corpus reports
 * `parsed: 0, failed: 0, removed: 0`. That falls out of pin 3 rather than being
 * special-cased — nothing invalidates, so nothing is written.
 */
export function indexCorpus(
  handle: IndexHandle,
  corpusRoot: string,
  env: Readonly<Record<string, string | undefined>>,
  options?: IndexCorpusOptions,
): IndexOutcome {
  let root: string;
  try {
    root = realpathSync(corpusRoot);
  } catch (thrown) {
    return {
      ok: false,
      errors: [
        {
          code: "RX003",
          path: corpusRoot,
          message: `corpus root is not resolvable: ${(thrown as Error).message}`,
        },
      ],
    };
  }

  const files = walk(root, options?.resolver);

  // ADR-0021 bridge: reject the whole corpus before the first database write.
  // A recognized 1.1 declaration must never leave a failed document row,
  // registry row, receipt, or partially refreshed corpus behind.
  const unsupported: RxIssue[] = [];
  for (const file of files) {
    let source: string;
    try {
      source = readFileSync(file.absolute, "utf8");
    } catch {
      continue;
    }
    const diagnostic = unsupportedRenownGrammarDiagnostic(source, file.documentId);
    if (diagnostic !== null) {
      unsupported.push({ code: "RN103", path: file.documentId, message: diagnostic.message });
    }
  }
  if (unsupported.length > 0) return { ok: false, errors: unsupported };

  const environment = loadRegistryEnvironment(root, env);
  if (!environment.ok) return { ok: false, errors: environment.errors };
  const digest = environment.environment.digest;

  const db = handle.db;
  const state = db.transaction(() => {
    const corpus = ensureCorpus(db, root, digest);
    writeEnvironment(db, corpus.corpusId, environment.environment);
    return corpus;
  });

  const sql = statements(db);
  const stored = new Map<string, string>();
  for (const row of db
    .prepare("SELECT path, content_sha256 FROM documents WHERE corpus_id = ?")
    .all(state.corpusId)) {
    stored.set(String(row["path"]), String(row["content_sha256"]));
  }

  const seen = new Set<string>();
  let parsed = 0;
  let skipped = 0;
  let failed = 0;

  for (const file of files) {
    const path = file.documentId as string;
    seen.add(path);

    let bytes: Buffer;
    try {
      bytes = readFileSync(file.absolute);
    } catch {
      // Vanished between the walk and the read: leave it to the removal sweep,
      // which is the one place a document's rows are dropped.
      seen.delete(path);
      continue;
    }

    const contentDigest = createHash("sha256").update(bytes).digest("hex");
    // Pin 3: bytes, registry, parser version — never mtime.
    if (!state.stale && stored.get(path) === contentDigest) {
      skipped += 1;
      continue;
    }

    const outcome = parseOne(
      bytes.toString("utf8"),
      file.documentId,
      file.parseSource,
      environment.environment,
    );
    db.transaction(() => {
      writeDocument(sql, state.corpusId, file, contentDigest, bytes.byteLength, outcome);
    });
    if (outcome.ok) parsed += 1;
    else failed += 1;
  }

  const gone = [...stored.keys()].filter((path) => !seen.has(path)).sort();
  if (gone.length > 0) {
    db.transaction(() => {
      for (const path of gone) clearDocument(sql, state.corpusId, path);
    });
  }

  db.prepare(
    "UPDATE corpora SET registry_digest = ?, parser_version = ?, indexed_at = ? WHERE corpus_id = ?",
  ).run(digest, PARSER_VERSION, nowIso(), state.corpusId);

  return {
    ok: true,
    report: {
      corpusRoot: root,
      scanned: files.length,
      parsed,
      skipped,
      failed,
      removed: gone.length,
      registryDigest: digest,
    },
  };
}

export interface DocumentIndexInput {
  readonly documentId: DocumentId;
  readonly source: string;
  readonly parser: DocumentParser;
}

/** {<{<Index a complete, explicitly authorized inventory without discovering files or resolving paths. The caller supplies >}{<the registry environment and stable corpus identity. Existing indexCorpus traversal is unchanged. Only supplied source >}{<bytes enter rows; a missing document is removed atomically.>} ^contract ^document-input-index>} */
export function indexDocumentInputs(handle: IndexHandle, corpusIdentity: string, inputs: readonly DocumentIndexInput[], environment: RegistryEnvironment): IndexOutcome {
  if (!corpusIdentity || new Set(inputs.map(input => input.documentId)).size !== inputs.length || inputs.some(input => !input.documentId || typeof input.source !== "string")) return { ok: false, errors: [{ code: "RX003", path: corpusIdentity, message: "The explicit document inventory requires unique nonempty identities and source strings." }] };
  const unsupported = inputs.flatMap(input => {
    const diagnostic = unsupportedRenownGrammarDiagnostic(input.source, input.documentId);
    return diagnostic ? [{ code: "RN103" as const, path: input.documentId, message: diagnostic.message }] : [];
  });
  if (unsupported.length) return { ok: false, errors: unsupported };
  return handle.db.transaction(() => {
    const db = handle.db, state = ensureCorpus(db, corpusIdentity, environment.digest), sql = statements(db);
    writeEnvironment(db, state.corpusId, environment);
    const stored = new Map(db.prepare("SELECT path, content_sha256 FROM documents WHERE corpus_id = ?").all(state.corpusId).map(row => [String(row["path"]), String(row["content_sha256"])]));
    const seen = new Set<string>();
    let parsed = 0, skipped = 0, failed = 0;
    for (const input of inputs) {
      seen.add(input.documentId);
      const bytes = Buffer.from(input.source), digest = createHash("sha256").update(bytes).digest("hex");
      // {<{<Caller-supplied parsers can change without a versioned identity. Reparse the explicit inventory so identical >}{<bytes cannot reuse another parser interpretation.>} ^invariant ^parser-identity>}
      const outcome = parseOne(input.source, input.documentId, input.parser.parse, environment);
      const file: ScannedFile = { documentId: input.documentId, absolute: "", profileName: input.parser.profileName, parseSource: input.parser.parse };
      writeDocument(sql, state.corpusId, file, digest, bytes.byteLength, outcome);
      if (outcome.ok) parsed++; else failed++;
    }
    const removed = [...stored.keys()].filter(path => !seen.has(path));
    for (const path of removed) clearDocument(sql, state.corpusId, path);
    db.prepare("UPDATE corpora SET registry_digest = ?, parser_version = ?, indexed_at = ? WHERE corpus_id = ?").run(environment.digest, PARSER_VERSION, nowIso(), state.corpusId);
    return { ok: true as const, report: { corpusRoot: corpusIdentity, scanned: inputs.length, parsed, skipped, failed, removed: removed.length, registryDigest: environment.digest } };
  });
}
