/**
 * `@soverain/renown-index` — `export`: the `renown-dataset/1` exporter
 * (extensions-proposal §3.1).
 *
 * Contract: specs/contracts/r1-interfaces.rn §2.5 — the FROZEN dataset schema
 * (four tables + `manifest.json`, JSONL rows with explicit nulls), `full_pairs`
 * ≡ the query engine's `full(v)` (repeats preserved as distinct provenance
 * rows), failed documents excluded from every table and listed sorted, pinned
 * deterministic orderings, byte-deterministic JSONL, the FROZEN
 * `renown-export/1` CLI envelope, and RX009/RX010. Normative:
 * specs/normative/renown-spec-1.0.md §10.2 G2/G3 (`full(v)` exactness), §9.8
 * (fail-closed — a failed document has no query semantics).
 *
 * Reads **only** the index database — never re-parses a document. `full(v)`
 * (renown-core's `graph.ts` `fullTags`, m1-interfaces §1.4) sums a sequence's
 * own writings with every descendant text sequence's; from a single level-0
 * occurrence's point of view that is exactly "contribute to your target
 * sequence and to every non-virtual ancestor of it", which is what the
 * `sequences.parent_id` chain below walks — one hop per ancestor, stopping the
 * instant a virtual (document-root) row is reached (I13: virtual sequences
 * answer nothing). Modifier canonical forms are read back from
 * `modifier_intervals`/`modifier_set_values` (the indexer's own canonicalized
 * output, §2.6.3 of m2-interfaces) rather than re-parsed from the stored
 * lexeme, which is what makes "never re-parses" literal rather than aspirational.
 */
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, realpathSync, rmSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { parseArgs } from "node:util";

import { compareDecimal, type CanonicalDecimal } from "@soverain/renown-core";
import { openDatabase, type SqliteDatabase, type SqliteRow, type SqliteValue } from "@soverain/soverain-sqlite";

import { RenownIndexError, type RxIssue } from "./errors.js";
import type { IndexHandle, OpenIndexOptions } from "./schema.js";
import { openIndex } from "./schema.js";

// ─── §2.5 public surface ──────────────────────────────────────────────────────

export interface ExportOptions {
  readonly out: string;
  readonly formats: readonly ("sqlite" | "jsonl")[];
}

export interface ExportCounts {
  readonly documents: number;
  readonly sequences: number;
  readonly occurrences: number;
  readonly fullPairs: number;
}

export interface ExportReport {
  readonly outDir: string;
  readonly formats: readonly ("sqlite" | "jsonl")[];
  readonly counts: ExportCounts;
  readonly failedDocuments: readonly string[];
}

export type ExportOutcome =
  | { readonly ok: true; readonly report: ExportReport }
  | { readonly ok: false; readonly errors: readonly RxIssue[] };

const DATASET_SCHEMA = "renown-dataset/1";
const PARSER_VERSION = "renown-index/m2";

function issue(code: RxIssue["code"], path: string, message: string): RxIssue {
  return { code, path, message };
}

function sha256(value: string): string {
  return createHash("sha256").update(value, "utf8").digest("hex");
}

function compareText(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

function text(row: SqliteRow, column: string): string {
  return String(row[column]);
}

function integer(row: SqliteRow, column: string): number {
  return Number(row[column]);
}

function nullableText(row: SqliteRow, column: string): string | null {
  return row[column] === null ? null : String(row[column]);
}

function nullableInteger(row: SqliteRow, column: string): number | null {
  return row[column] === null ? null : Number(row[column]);
}

// ─── Row shapes (internal) ────────────────────────────────────────────────────

interface DocumentRow {
  readonly docId: string;
  readonly profile: string;
  readonly contentHash: string;
}

interface SequenceRow {
  readonly seqId: string;
  readonly docId: string;
  readonly byteLo: number | null;
  readonly byteHi: number | null;
  readonly parentSeq: string | null;
  readonly textHash: string;
}

interface ModifierFields {
  readonly modifierKind: "scalar" | "interval" | "set" | null;
  readonly lo: string | null;
  readonly hi: string | null;
  readonly loOpen: 0 | 1 | null;
  readonly hiOpen: 0 | 1 | null;
  readonly setJson: string | null;
}

interface OccurrenceRow extends ModifierFields {
  readonly occId: string;
  readonly docId: string;
  readonly seqId: string | null;
  readonly carrierOcc: string | null;
  readonly name: string;
  readonly depth: number;
  readonly dimension: string | null;
  readonly scale: string | null;
  readonly sourceLo: number;
  readonly sourceHi: number;
}

interface FullPairRow extends ModifierFields {
  readonly seqId: string;
  readonly name: string;
  readonly provenanceOcc: string;
}

// ─── Corpus resolution (mirrors query.ts's openContext; deliberately duplicated) ──

interface CorpusContext {
  readonly db: SqliteDatabase;
  readonly corpusId: number;
  readonly root: string;
  readonly registryDigest: string;
}

type ContextOutcome =
  | { readonly ok: true; readonly context: CorpusContext }
  | { readonly ok: false; readonly errors: readonly RxIssue[] };

function openCorpusContext(handle: IndexHandle, corpusRoot: string): ContextOutcome {
  let root: string;
  try {
    root = realpathSync(corpusRoot);
  } catch (thrown) {
    return {
      ok: false,
      errors: [issue("RX003", corpusRoot, `corpus root is not resolvable: ${(thrown as Error).message}`)],
    };
  }

  const db = handle.db;
  const found = db.prepare("SELECT corpus_id, registry_digest FROM corpora WHERE root = ?").get(root);
  if (found === undefined) {
    return { ok: false, errors: [issue("RX003", root, "corpus root is not indexed")] };
  }

  return {
    ok: true,
    context: { db, corpusId: Number(found["corpus_id"]), root, registryDigest: text(found, "registry_digest") },
  };
}

// ─── Reads: documents, sequences, occurrences, declarations ─────────────────

interface LoadedDocuments {
  readonly ok: readonly DocumentRow[];
  readonly failed: readonly string[];
}

/** Pin 3: documents by `doc_id`. Failed documents never own rows in the other three tables (indexer §2.3.5). */
function loadDocuments(context: CorpusContext): LoadedDocuments {
  const okRows: DocumentRow[] = [];
  for (const row of context.db
    .prepare("SELECT path, profile, content_sha256 FROM documents WHERE corpus_id = ? AND status = 'ok' ORDER BY path")
    .all(context.corpusId)) {
    okRows.push({ docId: text(row, "path"), profile: text(row, "profile"), contentHash: text(row, "content_sha256") });
  }

  const failed: string[] = [];
  for (const row of context.db
    .prepare("SELECT path FROM documents WHERE corpus_id = ? AND status = 'failed' ORDER BY path")
    .all(context.corpusId)) {
    failed.push(text(row, "path"));
  }

  return { ok: okRows, failed };
}

/** Pin 3: sequences by `(doc_id, byte_lo NULLS FIRST, seq_id)` — SQLite sorts NULL first ascending, so this is literal. */
function loadSequences(context: CorpusContext): readonly SequenceRow[] {
  const rows: SequenceRow[] = [];
  for (const row of context.db
    .prepare(
      "SELECT sequence_id, document_path, start_byte, end_byte, parent_id, value " +
        "FROM sequences WHERE corpus_id = ? ORDER BY document_path, start_byte, sequence_id",
    )
    .all(context.corpusId)) {
    rows.push({
      seqId: text(row, "sequence_id"),
      docId: text(row, "document_path"),
      byteLo: nullableInteger(row, "start_byte"),
      byteHi: nullableInteger(row, "end_byte"),
      parentSeq: nullableText(row, "parent_id"),
      textHash: sha256(text(row, "value")),
    });
  }
  return rows;
}

interface RawOccurrence {
  readonly occId: string;
  readonly docId: string;
  readonly targetId: string;
  readonly targetKind: "sequence" | "rag";
  readonly name: string;
  readonly modifierKind: "scalar" | "interval" | "set" | null;
  readonly sourceLo: number;
  readonly sourceHi: number;
}

/** Pin 3: occurrences by `(doc_id, source_lo, occ_id)`. */
function loadRawOccurrences(context: CorpusContext): readonly RawOccurrence[] {
  const rows: RawOccurrence[] = [];
  for (const row of context.db
    .prepare(
      "SELECT rag_id, document_path, target_id, target_kind, name, modifier_kind, start_byte, end_byte " +
        "FROM occurrences WHERE corpus_id = ? ORDER BY document_path, start_byte, rag_id",
    )
    .all(context.corpusId)) {
    rows.push({
      occId: text(row, "rag_id"),
      docId: text(row, "document_path"),
      targetId: text(row, "target_id"),
      targetKind: text(row, "target_kind") === "rag" ? "rag" : "sequence",
      name: text(row, "name"),
      modifierKind: row["modifier_kind"] === null ? null : (text(row, "modifier_kind") as "scalar" | "interval" | "set"),
      sourceLo: integer(row, "start_byte"),
      sourceHi: integer(row, "end_byte"),
    });
  }
  return rows;
}

/**
 * The canonical modifier fields, read back from the indexer's own canonicalized
 * output — `modifier_intervals` (scalars stored as the closed `[v,v]` row) and
 * `modifier_set_values` — never by re-parsing the stored lexeme.
 */
function modifierFieldsFor(
  context: CorpusContext,
  ragId: string,
  modifierKind: "scalar" | "interval" | "set" | null,
): ModifierFields {
  if (modifierKind === null) {
    return { modifierKind: null, lo: null, hi: null, loOpen: null, hiOpen: null, setJson: null };
  }

  if (modifierKind === "set") {
    const values: CanonicalDecimal[] = [];
    for (const row of context.db
      .prepare("SELECT value FROM modifier_set_values WHERE corpus_id = ? AND rag_id = ?")
      .all(context.corpusId, ragId)) {
      values.push(text(row, "value") as CanonicalDecimal);
    }
    values.sort(compareDecimal);
    return { modifierKind: "set", lo: null, hi: null, loOpen: null, hiOpen: null, setJson: JSON.stringify(values) };
  }

  const row = context.db
    .prepare("SELECT lo, hi, lo_closed, hi_closed FROM modifier_intervals WHERE corpus_id = ? AND rag_id = ?")
    .get(context.corpusId, ragId);
  if (row === undefined) {
    return { modifierKind, lo: null, hi: null, loOpen: null, hiOpen: null, setJson: null };
  }
  return {
    modifierKind,
    lo: text(row, "lo"),
    hi: text(row, "hi"),
    loOpen: integer(row, "lo_closed") === 1 ? 0 : 1,
    hiOpen: integer(row, "hi_closed") === 1 ? 0 : 1,
    setJson: null,
  };
}

/** `depth = 0` level-0; else `1 + carrier depth`, walking the `target_kind='rag'` chain. */
function depthOf(byOccId: ReadonlyMap<string, RawOccurrence>, occId: string): number {
  let depth = 0;
  let currentId = occId;
  for (;;) {
    const current = byOccId.get(currentId);
    if (current === undefined || current.targetKind === "sequence") return depth;
    depth += 1;
    currentId = current.targetId;
  }
}

function loadDeclarationDimensions(context: CorpusContext): ReadonlyMap<string, string> {
  const map = new Map<string, string>();
  for (const row of context.db
    .prepare("SELECT tag_name, dimension FROM declarations WHERE corpus_id = ?")
    .all(context.corpusId)) {
    map.set(text(row, "tag_name"), text(row, "dimension"));
  }
  return map;
}

function loadDimensionScales(context: CorpusContext): ReadonlyMap<string, string> {
  const map = new Map<string, string>();
  for (const row of context.db.prepare("SELECT name, scale FROM dimensions WHERE corpus_id = ?").all(context.corpusId)) {
    map.set(text(row, "name"), text(row, "scale"));
  }
  return map;
}

function buildOccurrenceRows(context: CorpusContext, raw: readonly RawOccurrence[]): readonly OccurrenceRow[] {
  const byOccId = new Map(raw.map((row) => [row.occId, row] as const));
  const declaredDimension = loadDeclarationDimensions(context);
  const dimensionScale = loadDimensionScales(context);

  return raw.map((row) => {
    const modifier = modifierFieldsFor(context, row.occId, row.modifierKind);
    const dimension = declaredDimension.get(row.name) ?? null;
    const scale = dimension === null ? null : (dimensionScale.get(dimension) ?? null);
    return {
      occId: row.occId,
      docId: row.docId,
      seqId: row.targetKind === "sequence" ? row.targetId : null,
      carrierOcc: row.targetKind === "rag" ? row.targetId : null,
      name: row.name,
      depth: depthOf(byOccId, row.occId),
      dimension,
      scale,
      sourceLo: row.sourceLo,
      sourceHi: row.sourceHi,
      ...modifier,
    };
  });
}

interface SeqLink {
  readonly parentId: string | null;
  readonly virtual: boolean;
}

function loadSequenceLinks(context: CorpusContext): ReadonlyMap<string, SeqLink> {
  const map = new Map<string, SeqLink>();
  for (const row of context.db
    .prepare("SELECT sequence_id, parent_id, virtual_kind FROM sequences WHERE corpus_id = ?")
    .all(context.corpusId)) {
    map.set(text(row, "sequence_id"), { parentId: nullableText(row, "parent_id"), virtual: row["virtual_kind"] !== null });
  }
  return map;
}

/**
 * The occurrence's target sequence plus every non-virtual ancestor above it,
 * climbing `parent_id` and stopping the moment a virtual row (the document
 * root, I13) is reached — the target itself is always non-virtual (occurrence
 * rows only ever target real sequences at `target_kind='sequence'`).
 */
function nonVirtualAncestors(links: ReadonlyMap<string, SeqLink>, startId: string): readonly string[] {
  const chain: string[] = [];
  let current: string | null = startId;
  while (current !== null) {
    const link: SeqLink | undefined = links.get(current);
    if (link === undefined || link.virtual) break;
    chain.push(current);
    current = link.parentId;
  }
  return chain;
}

/**
 * `full_pairs` ≡ `full(v)` (renown-spec §10.2 G2/G3, m1-interfaces `fullTags`):
 * every level-0 occurrence contributes one row to its target sequence and to
 * every non-virtual ancestor of it. Repeats are preserved as distinct rows,
 * keyed apart by `provenance_occ`.
 */
function buildFullPairs(
  raw: readonly RawOccurrence[],
  occurrenceRows: readonly OccurrenceRow[],
  links: ReadonlyMap<string, SeqLink>,
): readonly FullPairRow[] {
  const byOccId = new Map(occurrenceRows.map((row) => [row.occId, row] as const));
  const pairs: FullPairRow[] = [];

  for (const row of raw) {
    if (row.targetKind !== "sequence") continue;
    const modifier = byOccId.get(row.occId);
    if (modifier === undefined) continue;
    for (const seqId of nonVirtualAncestors(links, row.targetId)) {
      pairs.push({
        seqId,
        name: row.name,
        modifierKind: modifier.modifierKind,
        lo: modifier.lo,
        hi: modifier.hi,
        loOpen: modifier.loOpen,
        hiOpen: modifier.hiOpen,
        setJson: modifier.setJson,
        provenanceOcc: row.occId,
      });
    }
  }

  // Pin 3: `(seq_id, name, provenance_occ)`, lexicographic.
  pairs.sort(
    (a, b) => compareText(a.seqId, b.seqId) || compareText(a.name, b.name) || compareText(a.provenanceOcc, b.provenanceOcc),
  );
  return pairs;
}

// ─── JSONL rendering: explicit nulls, never omitted keys ─────────────────────

function documentJson(row: DocumentRow): Record<string, unknown> {
  return { doc_id: row.docId, path: row.docId, profile: row.profile, content_hash: row.contentHash };
}

function sequenceJson(row: SequenceRow): Record<string, unknown> {
  return {
    seq_id: row.seqId,
    doc_id: row.docId,
    byte_lo: row.byteLo,
    byte_hi: row.byteHi,
    parent_seq: row.parentSeq,
    text_hash: row.textHash,
  };
}

function occurrenceJson(row: OccurrenceRow): Record<string, unknown> {
  return {
    occ_id: row.occId,
    doc_id: row.docId,
    seq_id: row.seqId,
    carrier_occ: row.carrierOcc,
    name: row.name,
    depth: row.depth,
    modifier_kind: row.modifierKind,
    lo: row.lo,
    hi: row.hi,
    lo_open: row.loOpen,
    hi_open: row.hiOpen,
    set_json: row.setJson,
    dimension: row.dimension,
    scale: row.scale,
    source_lo: row.sourceLo,
    source_hi: row.sourceHi,
  };
}

function fullPairJson(row: FullPairRow): Record<string, unknown> {
  return {
    seq_id: row.seqId,
    name: row.name,
    modifier_kind: row.modifierKind,
    lo: row.lo,
    hi: row.hi,
    lo_open: row.loOpen,
    hi_open: row.hiOpen,
    set_json: row.setJson,
    provenance_occ: row.provenanceOcc,
  };
}

function writeJsonl(path: string, rows: readonly Record<string, unknown>[]): void {
  const lines = rows.map((row) => JSON.stringify(row));
  writeFileSync(path, lines.length === 0 ? "" : `${lines.join("\n")}\n`);
}

// ─── sqlite rendering: `dataset.db`, the schema's DDL verbatim (§2.5) ────────

const DATASET_DDL: readonly string[] = [
  `CREATE TABLE documents (
  doc_id TEXT PRIMARY KEY,
  path TEXT NOT NULL,
  profile TEXT NOT NULL,
  content_hash TEXT NOT NULL
)`,
  `CREATE TABLE sequences (
  seq_id TEXT PRIMARY KEY,
  doc_id TEXT NOT NULL,
  byte_lo INTEGER, byte_hi INTEGER,
  parent_seq TEXT,
  text_hash TEXT NOT NULL
)`,
  `CREATE TABLE occurrences (
  occ_id TEXT PRIMARY KEY,
  doc_id TEXT NOT NULL,
  seq_id TEXT,
  carrier_occ TEXT,
  name TEXT NOT NULL,
  depth INTEGER NOT NULL,
  modifier_kind TEXT,
  lo TEXT, hi TEXT,
  lo_open INTEGER, hi_open INTEGER,
  set_json TEXT,
  dimension TEXT, scale TEXT,
  source_lo INTEGER NOT NULL, source_hi INTEGER NOT NULL
)`,
  `CREATE TABLE full_pairs (
  seq_id TEXT NOT NULL,
  name TEXT NOT NULL,
  modifier_kind TEXT, lo TEXT, hi TEXT, lo_open INTEGER, hi_open INTEGER, set_json TEXT,
  provenance_occ TEXT NOT NULL
)`,
];

function writeSqlite(
  path: string,
  documents: readonly DocumentRow[],
  sequences: readonly SequenceRow[],
  occurrences: readonly OccurrenceRow[],
  fullPairs: readonly FullPairRow[],
): void {
  if (existsSync(path)) rmSync(path);
  const db = openDatabase(path);
  try {
    for (const statement of DATASET_DDL) db.exec(statement);

    db.transaction(() => {
      const insertDocument = db.prepare(
        "INSERT INTO documents (doc_id, path, profile, content_hash) VALUES (?, ?, ?, ?)",
      );
      for (const row of documents) insertDocument.run(row.docId, row.docId, row.profile, row.contentHash);

      const insertSequence = db.prepare(
        "INSERT INTO sequences (seq_id, doc_id, byte_lo, byte_hi, parent_seq, text_hash) VALUES (?, ?, ?, ?, ?, ?)",
      );
      for (const row of sequences) {
        insertSequence.run(row.seqId, row.docId, row.byteLo, row.byteHi, row.parentSeq, row.textHash);
      }

      const insertOccurrence = db.prepare(
        "INSERT INTO occurrences (occ_id, doc_id, seq_id, carrier_occ, name, depth, modifier_kind, lo, hi, lo_open, hi_open, set_json, dimension, scale, source_lo, source_hi) " +
          "VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
      );
      for (const row of occurrences) {
        insertOccurrence.run(
          row.occId,
          row.docId,
          row.seqId,
          row.carrierOcc,
          row.name,
          row.depth,
          row.modifierKind,
          row.lo,
          row.hi,
          row.loOpen as SqliteValue,
          row.hiOpen as SqliteValue,
          row.setJson,
          row.dimension,
          row.scale,
          row.sourceLo,
          row.sourceHi,
        );
      }

      const insertFullPair = db.prepare(
        "INSERT INTO full_pairs (seq_id, name, modifier_kind, lo, hi, lo_open, hi_open, set_json, provenance_occ) " +
          "VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
      );
      for (const row of fullPairs) {
        insertFullPair.run(
          row.seqId,
          row.name,
          row.modifierKind,
          row.lo,
          row.hi,
          row.loOpen as SqliteValue,
          row.hiOpen as SqliteValue,
          row.setJson,
          row.provenanceOcc,
        );
      }
    });
  } finally {
    db.close();
  }
}

// ─── §2.5 `exportDataset` ─────────────────────────────────────────────────────

const KNOWN_FORMATS: ReadonlySet<string> = new Set(["sqlite", "jsonl"]);

function nowIsoUtc(): string {
  return new Date().toISOString();
}

/** `--out` unusable: exists as a non-directory, or cannot be created/used (RX009). */
function ensureOutDir(out: string): RxIssue | null {
  try {
    if (existsSync(out) && !statSync(out).isDirectory()) {
      return issue("RX009", out, `--out '${out}' exists and is not a directory`);
    }
    mkdirSync(out, { recursive: true });
    return null;
  } catch (error) {
    return issue("RX009", out, `--out '${out}' is not usable: ${error instanceof Error ? error.message : String(error)}`);
  }
}

function normalizeFormats(requested: readonly ("sqlite" | "jsonl")[]): readonly ("sqlite" | "jsonl")[] {
  const set = new Set(requested);
  const ordered: ("sqlite" | "jsonl")[] = [];
  if (set.has("sqlite")) ordered.push("sqlite");
  if (set.has("jsonl")) ordered.push("jsonl");
  return ordered;
}

/**
 * Exports the indexed corpus at `corpusRoot` to `options.out` in the requested
 * formats. Reads only the index database — never re-parses. `--out` and
 * `--format` validity are RX009/RX010 (§4.1); an unindexed corpus is RX003
 * (§2.4's `openContext`, deliberately duplicated here rather than shared).
 */
export function exportDataset(handle: IndexHandle, corpusRoot: string, options: ExportOptions): ExportOutcome {
  const requestedFormats = options.formats as readonly string[];
  const badFormat = requestedFormats.find((format) => !KNOWN_FORMATS.has(format));
  if (badFormat !== undefined) {
    return {
      ok: false,
      errors: [issue("RX010", badFormat, `unsupported export format '${badFormat}' (expected sqlite, jsonl)`)],
    };
  }

  const opened = openCorpusContext(handle, corpusRoot);
  if (!opened.ok) return { ok: false, errors: opened.errors };
  const context = opened.context;

  const outIssue = ensureOutDir(options.out);
  if (outIssue !== null) return { ok: false, errors: [outIssue] };

  const formats = normalizeFormats(options.formats);
  const { ok: documentRows, failed: failedDocuments } = loadDocuments(context);
  const sequenceRows = loadSequences(context);
  const rawOccurrences = loadRawOccurrences(context);
  const occurrenceRows = buildOccurrenceRows(context, rawOccurrences);
  const links = loadSequenceLinks(context);
  const fullPairRows = buildFullPairs(rawOccurrences, occurrenceRows, links);

  if (formats.includes("jsonl")) {
    writeJsonl(join(options.out, "documents.jsonl"), documentRows.map(documentJson));
    writeJsonl(join(options.out, "sequences.jsonl"), sequenceRows.map(sequenceJson));
    writeJsonl(join(options.out, "occurrences.jsonl"), occurrenceRows.map(occurrenceJson));
    writeJsonl(join(options.out, "full_pairs.jsonl"), fullPairRows.map(fullPairJson));
  }
  if (formats.includes("sqlite")) {
    writeSqlite(join(options.out, "dataset.db"), documentRows, sequenceRows, occurrenceRows, fullPairRows);
  }

  const counts: ExportCounts = {
    documents: documentRows.length,
    sequences: sequenceRows.length,
    occurrences: occurrenceRows.length,
    fullPairs: fullPairRows.length,
  };
  const sortedFailed = [...failedDocuments].sort(compareText);

  const manifest = {
    schema: DATASET_SCHEMA,
    corpusRoot: context.root,
    registryDigest: context.registryDigest,
    parserVersion: PARSER_VERSION,
    counts,
    failedDocuments: sortedFailed,
    generatedAt: nowIsoUtc(),
  };
  writeFileSync(join(options.out, "manifest.json"), JSON.stringify(manifest));

  return {
    ok: true,
    report: { outDir: options.out, formats, counts, failedDocuments: sortedFailed },
  };
}

// ─── §2.1.2/§2.5: the CLI seam ────────────────────────────────────────────────

const EXIT_OK = 0;
const EXIT_FAILED_DOCUMENTS = 1;
const EXIT_USAGE = 2;

const EXPORT_SCHEMA = "renown-export/1";
const FORMAT_FLAG_VALUES: ReadonlySet<string> = new Set(["sqlite", "jsonl", "all"]);

function fail(message: string): number {
  process.stderr.write(`renown export: ${message}\n`);
  return EXIT_USAGE;
}

function emitJsonLine(payload: unknown): void {
  process.stdout.write(`${JSON.stringify(payload)}\n`);
}

function reportIssues(errors: readonly RxIssue[], json: boolean): number {
  if (json) emitJsonLine({ ok: false, errors });
  else for (const item of errors) process.stderr.write(`renown export: ${item.code} ${item.path}: ${item.message}\n`);
  return EXIT_USAGE;
}

/** A thrown failure is the fail-closed environment path (§0): RX002 from `openIndex`, or an SQ-class error. */
function reportThrown(error: unknown): number {
  const code = error instanceof RenownIndexError ? `${error.code}: ` : "";
  const message = error instanceof Error ? error.message : "could not open the index";
  process.stderr.write(`renown export: ${code}${message}\n`);
  return EXIT_USAGE;
}

function indexOptions(db: string | undefined, env: Readonly<Record<string, string | undefined>>): OpenIndexOptions {
  return db === undefined ? { env } : { db, env };
}

function isIndexed(handle: IndexHandle, root: string): boolean {
  return handle.db.prepare("SELECT corpus_id FROM corpora WHERE root = ?").get(root) !== undefined;
}

function parentOf(directory: string): string {
  const cut = directory.lastIndexOf("/");
  if (cut < 0) return directory;
  if (cut === 0) return "/";
  return directory.slice(0, cut);
}

type RootOutcome = { readonly ok: true; readonly root: string } | { readonly ok: false; readonly errors: readonly RxIssue[] };

/** `--root` default (§2.5, as m2 `query`): walk up from cwd to the nearest indexed ancestor. An explicit `--root` is taken as given. */
function resolveRoot(handle: IndexHandle, requested: string | undefined): RootOutcome {
  const start = requested ?? process.cwd();
  let current: string;
  try {
    current = realpathSync(start);
  } catch (thrown) {
    return { ok: false, errors: [issue("RX003", start, `corpus root is not resolvable: ${(thrown as Error).message}`)] };
  }

  if (requested !== undefined) return { ok: true, root: current };

  for (;;) {
    if (isIndexed(handle, current)) return { ok: true, root: current };
    const parent = parentOf(current);
    if (parent === current) break;
    current = parent;
  }
  return { ok: false, errors: [issue("RX003", current, `no indexed corpus at or above '${start}'`)] };
}

interface ExportArgs {
  readonly out?: string;
  readonly root?: string;
  readonly db?: string;
  readonly format?: string;
  readonly json?: boolean;
}

/**
 * `renown export --out <dir> [--root <path>] [--db <path>] [--format sqlite|jsonl|all] [--json]`
 * (§2.5). `--out` required (else usage, exit 2); `--format` default `all`.
 * Exit `0` ok, `1` `failedDocuments` non-empty, `2` usage/RX003/RX009/RX010.
 */
export async function run(argv: readonly string[], env: Readonly<Record<string, string | undefined>>): Promise<number> {
  let values: ExportArgs;
  let positionals: string[];
  try {
    const parsed = parseArgs({
      args: argv as string[],
      options: {
        out: { type: "string" },
        root: { type: "string" },
        db: { type: "string" },
        format: { type: "string" },
        json: { type: "boolean" },
      },
      allowPositionals: true,
    });
    values = parsed.values;
    positionals = parsed.positionals;
  } catch (error) {
    return fail(error instanceof Error ? error.message : "could not parse arguments");
  }

  if (positionals.length > 0) return fail(`unexpected operand '${positionals[0]}'`);
  if (values.out === undefined) return fail("export needs --out <dir>");

  const formatFlag = values.format ?? "all";
  if (!FORMAT_FLAG_VALUES.has(formatFlag)) {
    return fail(`unknown --format value '${formatFlag}' (expected sqlite, jsonl, or all)`);
  }
  const formats: readonly ("sqlite" | "jsonl")[] =
    formatFlag === "all" ? ["sqlite", "jsonl"] : [formatFlag as "sqlite" | "jsonl"];

  const json = values.json === true;
  const out = values.out;

  let handle: IndexHandle;
  try {
    handle = openIndex(indexOptions(values.db, env));
  } catch (error) {
    return reportThrown(error);
  }

  try {
    const root = resolveRoot(handle, values.root);
    if (!root.ok) return reportIssues(root.errors, json);

    const outcome = exportDataset(handle, root.root, { out, formats });
    if (!outcome.ok) return reportIssues(outcome.errors, json);

    const report = outcome.report;
    if (json) {
      emitJsonLine({
        ok: true,
        schema: EXPORT_SCHEMA,
        outDir: report.outDir,
        formats: report.formats,
        counts: report.counts,
        failedDocuments: report.failedDocuments,
      });
    } else {
      process.stdout.write(
        `${report.outDir}  documents ${report.counts.documents}  sequences ${report.counts.sequences}  ` +
          `occurrences ${report.counts.occurrences}  fullPairs ${report.counts.fullPairs}\n`,
      );
      for (const path of report.failedDocuments) process.stderr.write(`renown export: failed document '${path}'\n`);
    }
    return report.failedDocuments.length === 0 ? EXIT_OK : EXIT_FAILED_DOCUMENTS;
  } finally {
    handle.close();
  }
}
