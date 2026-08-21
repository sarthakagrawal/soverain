/**
 * `@soverain/renown-embed` — `src/similar.ts`: `renown similar`, the hybrid
 * (bag/prose) retrieval verb, RRF-fused.
 *
 * Contract: specs/contracts/r2-interfaces.rn §4.3 (adapter resolution —
 * default when sole declared, RE002 at zero/several, RE003 when no provider
 * serves the manifest's model id; two channels — `bag` over `E#(bag(v))`
 * under ω, `prose` over the stored compiled sequence text; query-by-text or
 * `--like <sequenceId>` query-by-example; pinned RRF fusion, k₀ = 60, ties
 * `(score desc, path asc, startByte asc)`; `--channel bag|prose` skips
 * fusion; `--filter` as the outer pipeline — a newline id list or a
 * `renown-algebra-result/1` envelope auto-detected by a leading `{`,
 * restricting the candidate universe before ranking, RE005 on malformed
 * input; every result stamped with the adapter; the FROZEN `renown-similar/1`
 * envelope — similarities are never presentable as matches), §4.1–§4.2 (the
 * manifest/ω layer and the content-addressed cache this composes), §5
 * (RE002/RE003/RE005 — thrown `RenownEmbedError`, caught at the CLI
 * boundary), §0.5 (this task is `src/index.ts`'s single writer).
 *
 * `full(v)` (a sequence's full inherited written-pair multiset) is
 * recomputed here exactly as `@soverain/renown-index`'s `export.ts` computes
 * `full_pairs` (r1-interfaces §2.5 pin 1): every level-0 occurrence of an ok
 * document contributes to its target sequence and to every non-virtual
 * ancestor of it, climbing `sequences.parent_id` and stopping at a virtual
 * (document-root) row (I13). This module reads the m2 index schema's tables
 * directly (§0.1: "the index schema §2.1 is a read contract here") rather
 * than re-deriving it through `export`, which is a file-producing verb, not a
 * library call.
 *
 * This is the only impure module in the package (argv, env, fs, sqlite,
 * stdout/stderr) besides `cache.ts`'s IO, and is deliberately not re-exported
 * beyond `runCli` (extensions §2.2, §6: `similar` never enters algebra
 * semantics and is never itself an algebra-callable primitive).
 */
import { createHash } from "node:crypto";
import { readFileSync, realpathSync } from "node:fs";
import { join } from "node:path";
import { parseArgs } from "node:util";

import {
  canonicalizeModifier,
  exactKey,
  type CanonicalDecimal,
  type Modifier,
  type RagName,
} from "@soverain/renown-core";
import {
  loadRegistryEnvironment,
  openIndex,
  type DimensionDeclaration,
  type IndexHandle,
  type RegistryEnvironment,
  type SpanOut,
  type TagDeclaration,
} from "@soverain/renown-index";
import type { SqliteDatabase } from "@soverain/soverain-sqlite";

import { openEmbeddingCache, type EmbeddingCache, type EmbeddingChannel } from "./cache.js";
import {
  bagWeights,
  charNgramVector,
  cosine,
  providerFor,
  parseManifest,
  validateManifestAgainstEnvironment,
  RenownEmbedError,
  type EmbeddingProvider,
  type EmbedManifest,
  type InheritedPairRow,
  type REIssue,
  type WeightedAtom,
} from "./manifest.js";

// ─── Exit codes (m1 §0 style; §5's exit-code law) ────────────────────────────

const EXIT_OK = 0;
const EXIT_FINDINGS = 1;
const EXIT_USAGE = 2;

const SCHEMA_SIMILAR = "renown-similar/1";
const SCHEMA_NEAR_ATOMS = "renown-near-atoms/1";

// ─── Reporting ────────────────────────────────────────────────────────────

function emitJsonLine(payload: unknown): void {
  process.stdout.write(`${JSON.stringify(payload)}\n`);
}

function fail(message: string): number {
  process.stderr.write(`renown similar: ${message}\n`);
  return EXIT_USAGE;
}

function reportEmbedError(error: RenownEmbedError, json: boolean, schema: string): number {
  if (json) emitJsonLine({ ok: false, schema, errors: [{ code: error.code, message: error.message }] });
  else process.stderr.write(`renown: ${error.code}: ${error.message}\n`);
  return EXIT_USAGE;
}

function reportManifestIssues(errors: readonly REIssue[], json: boolean, schema: string): number {
  if (json) emitJsonLine({ ok: false, schema, errors });
  else for (const item of errors) process.stderr.write(`renown: ${item.code} ${item.path}: ${item.message}\n`);
  return EXIT_USAGE;
}

// ─── Corpus resolution ───────────────────────────────────────────────────

interface Corpus {
  readonly db: SqliteDatabase;
  readonly corpusId: number;
  readonly root: string;
}

function resolveCorpus(handle: IndexHandle, requestedRoot: string | undefined): Corpus {
  const root = realpathSync(requestedRoot ?? process.cwd());
  const row = handle.db.prepare("SELECT corpus_id FROM corpora WHERE root = ?").get(root);
  if (row === undefined) {
    throw new RenownEmbedError("RE006", `no indexed corpus at '${root}' (run \`renown index\` first)`);
  }
  return { db: handle.db, corpusId: Number(row["corpus_id"]), root };
}

// ─── §4.1 adapter resolution (RE002/RE003) ──────────────────────────────

interface ResolvedAdapter {
  readonly name: string;
  readonly manifest: EmbedManifest;
}

function resolveAdapter(
  corpusRoot: string,
  environment: RegistryEnvironment,
  requested: string | undefined,
): ResolvedAdapter {
  const declared = [...environment.adapters.values()];

  let chosenName: string;
  if (requested !== undefined) {
    if (!environment.adapters.has(requested)) {
      throw new RenownEmbedError(
        "RE002",
        `no adapter named '${requested}' is declared; declared adapters: ${declared.map((a) => a.name).join(", ") || "(none)"}`,
      );
    }
    chosenName = requested;
  } else if (declared.length === 0) {
    throw new RenownEmbedError(
      "RE002",
      "no adapter is declared; add an `adapters` entry to the registry (renown-registry.json) naming a renown-embed/1 manifest",
    );
  } else if (declared.length === 1) {
    chosenName = declared[0]!.name;
  } else {
    throw new RenownEmbedError(
      "RE002",
      `several adapters are declared (${declared.map((a) => a.name).join(", ")}); pass --adapter <name>`,
    );
  }

  const adapterDeclaration = environment.adapters.get(chosenName)!;
  const manifestPath = join(corpusRoot, adapterDeclaration.manifest);
  let text: string;
  try {
    text = readFileSync(manifestPath, "utf8");
  } catch (thrown) {
    throw new RenownEmbedError("RE001", `adapter manifest unreadable at '${manifestPath}': ${(thrown as Error).message}`);
  }

  const parsed = parseManifest(text);
  if (!parsed.ok) throw new ManifestIssuesError(parsed.errors);

  const validated = validateManifestAgainstEnvironment(parsed.manifest, environment);
  if (!validated.ok) throw new ManifestIssuesError(validated.errors);

  return { name: chosenName, manifest: validated.manifest };
}

/** Carries RE001 findings from manifest parsing/licensing out to the CLI boundary. */
class ManifestIssuesError extends Error {
  readonly issues: readonly REIssue[];
  constructor(issues: readonly REIssue[]) {
    super(issues.map((i) => i.message).join("; "));
    this.issues = issues;
  }
}

// ─── `full(v)` — the sequence universe and its inherited pair multisets ────

interface SeqLink {
  readonly parentId: string | null;
  readonly virtual: boolean;
}

function loadSequenceLinks(db: SqliteDatabase, corpusId: number): ReadonlyMap<string, SeqLink> {
  const map = new Map<string, SeqLink>();
  for (const row of db
    .prepare("SELECT sequence_id, parent_id, virtual_kind FROM sequences WHERE corpus_id = ?")
    .all(corpusId)) {
    map.set(String(row["sequence_id"]), {
      parentId: row["parent_id"] === null ? null : String(row["parent_id"]),
      virtual: row["virtual_kind"] !== null,
    });
  }
  return map;
}

/** r1-interfaces §2.5 pin 1: the occurrence's target plus every non-virtual ancestor, stopping at a virtual row. */
function nonVirtualAncestors(links: ReadonlyMap<string, SeqLink>, startId: string): readonly string[] {
  const chain: string[] = [];
  let current: string | null = startId;
  while (current !== null) {
    const link = links.get(current);
    if (link === undefined || link.virtual) break;
    chain.push(current);
    current = link.parentId;
  }
  return chain;
}

interface RawLevel0Occurrence {
  readonly occId: string;
  readonly targetId: string;
  readonly name: string;
  readonly modifierKind: "scalar" | "interval" | "set" | null;
}

function loadLevel0Occurrences(db: SqliteDatabase, corpusId: number): readonly RawLevel0Occurrence[] {
  const rows: RawLevel0Occurrence[] = [];
  for (const row of db
    .prepare(
      "SELECT o.rag_id, o.target_id, o.name, o.modifier_kind FROM occurrences o " +
        "JOIN documents d ON d.corpus_id = o.corpus_id AND d.path = o.document_path AND d.status = 'ok' " +
        "WHERE o.corpus_id = ? AND o.target_kind = 'sequence'",
    )
    .all(corpusId)) {
    rows.push({
      occId: String(row["rag_id"]),
      targetId: String(row["target_id"]),
      name: String(row["name"]),
      modifierKind: row["modifier_kind"] === null ? null : (String(row["modifier_kind"]) as "scalar" | "interval" | "set"),
    });
  }
  return rows;
}

interface ModifierFields {
  readonly modifierKind: "scalar" | "interval" | "set" | null;
  readonly lo: string | null;
  readonly hi: string | null;
  readonly loOpen: 0 | 1 | null;
  readonly hiOpen: 0 | 1 | null;
  readonly setJson: string | null;
}

/** Mirrors renown-index's `export.ts` `modifierFieldsFor`: canonical fields, never a re-parsed lexeme. */
function modifierFieldsFor(
  db: SqliteDatabase,
  corpusId: number,
  ragId: string,
  modifierKind: "scalar" | "interval" | "set" | null,
): ModifierFields {
  if (modifierKind === null) {
    return { modifierKind: null, lo: null, hi: null, loOpen: null, hiOpen: null, setJson: null };
  }
  if (modifierKind === "set") {
    const values: string[] = [];
    for (const row of db
      .prepare("SELECT value FROM modifier_set_values WHERE corpus_id = ? AND rag_id = ? ORDER BY value")
      .all(corpusId, ragId)) {
      values.push(String(row["value"]));
    }
    return { modifierKind: "set", lo: null, hi: null, loOpen: null, hiOpen: null, setJson: JSON.stringify(values) };
  }
  const row = db
    .prepare("SELECT lo, hi, lo_closed, hi_closed FROM modifier_intervals WHERE corpus_id = ? AND rag_id = ?")
    .get(corpusId, ragId);
  if (row === undefined) return { modifierKind, lo: null, hi: null, loOpen: null, hiOpen: null, setJson: null };
  return {
    modifierKind,
    lo: String(row["lo"]),
    hi: String(row["hi"]),
    loOpen: Number(row["lo_closed"]) === 1 ? 0 : 1,
    hiOpen: Number(row["hi_closed"]) === 1 ? 0 : 1,
    setJson: null,
  };
}

/** `full(v)` for every non-virtual sequence, grouped by `seq_id` — the `InheritedPairRow` shape `bagWeights` consumes. */
function buildFullPairsBySequence(db: SqliteDatabase, corpusId: number): ReadonlyMap<string, readonly InheritedPairRow[]> {
  const links = loadSequenceLinks(db, corpusId);
  const raw = loadLevel0Occurrences(db, corpusId);
  const bySeq = new Map<string, InheritedPairRow[]>();
  for (const occurrence of raw) {
    const modifier = modifierFieldsFor(db, corpusId, occurrence.occId, occurrence.modifierKind);
    for (const seqId of nonVirtualAncestors(links, occurrence.targetId)) {
      const row: InheritedPairRow = {
        seq_id: seqId,
        name: occurrence.name,
        modifier_kind: modifier.modifierKind,
        lo: modifier.lo,
        hi: modifier.hi,
        lo_open: modifier.loOpen,
        hi_open: modifier.hiOpen,
        set_json: modifier.setJson,
        provenance_occ: occurrence.occId,
      };
      const held = bySeq.get(seqId);
      if (held === undefined) bySeq.set(seqId, [row]);
      else held.push(row);
    }
  }
  return bySeq;
}

interface CandidateRow {
  readonly sequenceId: string;
  readonly span: SpanOut;
  readonly value: string;
  readonly pairs: readonly InheritedPairRow[];
}

/** §4.3.2: non-virtual sequences of ok documents (I13). */
function loadCandidateUniverse(db: SqliteDatabase, corpusId: number): readonly CandidateRow[] {
  const pairsBySeq = buildFullPairsBySequence(db, corpusId);
  const rows: CandidateRow[] = [];
  for (const row of db
    .prepare(
      "SELECT s.sequence_id, s.document_path, s.start_byte, s.end_byte, s.start_line, s.end_line, s.value " +
        "FROM sequences s JOIN documents d ON d.corpus_id = s.corpus_id AND d.path = s.document_path AND d.status = 'ok' " +
        "WHERE s.corpus_id = ? AND s.virtual_kind IS NULL",
    )
    .all(corpusId)) {
    const sequenceId = String(row["sequence_id"]);
    rows.push({
      sequenceId,
      span: {
        path: String(row["document_path"]),
        startByte: Number(row["start_byte"]),
        endByte: Number(row["end_byte"]),
        startLine: Number(row["start_line"]),
        endLine: Number(row["end_line"]),
      },
      value: String(row["value"]),
      pairs: pairsBySeq.get(sequenceId) ?? [],
    });
  }
  return rows;
}

// ─── §4.2 cache keys ─────────────────────────────────────────────────────

function sha256Hex(text: string): string {
  return createHash("sha256").update(text, "utf8").digest("hex");
}

function modifierFromPair(row: InheritedPairRow): Modifier | null {
  if (row.modifier_kind === null) return null;
  if (row.modifier_kind === "scalar") return { kind: "scalar", value: row.lo as CanonicalDecimal };
  if (row.modifier_kind === "interval") {
    return {
      kind: "interval",
      lower: row.lo as CanonicalDecimal,
      upper: row.hi as CanonicalDecimal,
      lowerClosed: row.lo_open === 0,
      upperClosed: row.hi_open === 0,
    };
  }
  const values = JSON.parse(row.set_json ?? "[]") as readonly CanonicalDecimal[];
  return { kind: "set", values };
}

/** §4.2.3: sha256 of the sorted `exactKey` array for the bag channel. */
function bagSeqHash(pairs: readonly InheritedPairRow[]): string {
  const keys = pairs
    .map((row) => {
      const modifier = modifierFromPair(row);
      return exactKey(row.name as RagName, modifier === null ? null : canonicalizeModifier(modifier));
    })
    .sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
  return sha256Hex(JSON.stringify(keys));
}

function proseSeqHash(value: string): string {
  return sha256Hex(value);
}

/** Sorted-key canonical JSON — internal cache-key stability only, not a pinned wire format. */
function canonicalJson(value: unknown): string {
  if (value === null || typeof value !== "object") return JSON.stringify(value) as string;
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(",")}]`;
  const entries = Object.entries(value as Record<string, unknown>).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  return `{${entries.map(([key, held]) => `${JSON.stringify(key)}:${canonicalJson(held)}`).join(",")}}`;
}

/** §4.2.3: sha256 of `{weights,intervals,sets}` plus the sorted declared-tag fingerprint touched by this sequence. */
function declHash(pairs: readonly InheritedPairRow[], manifest: EmbedManifest, environment: RegistryEnvironment): string {
  const names = new Set(pairs.map((row) => row.name));
  const fingerprints: { tagName: string; dimension: string; scale: string; encoding: string | null }[] = [];
  for (const name of names) {
    const tag: TagDeclaration | undefined = environment.tags.get(name as RagName);
    if (tag === undefined) continue;
    const dimension: DimensionDeclaration | undefined = environment.dimensions.get(tag.dimension);
    if (dimension === undefined) continue;
    fingerprints.push({ tagName: name, dimension: tag.dimension, scale: dimension.scale, encoding: dimension.encoding });
  }
  fingerprints.sort((a, b) => (a.tagName < b.tagName ? -1 : a.tagName > b.tagName ? 1 : 0));
  return sha256Hex(
    canonicalJson({
      weights: manifest.weights,
      intervals: manifest.intervals,
      sets: manifest.sets,
      tags: fingerprints,
    }),
  );
}

// ─── Vector computation ──────────────────────────────────────────────────

function sumWeighted(weighted: readonly WeightedAtom[], dim: number, adapterVersion: string, cache: EmbeddingCache): Float64Array {
  const vec = new Float64Array(dim);
  for (const w of weighted) {
    const atomVec = cache.atomVector(adapterVersion, w.atom, () => charNgramVector(w.atom, dim));
    for (let i = 0; i < dim; i += 1) vec[i] = vec[i]! + w.weight * atomVec[i]!;
  }
  return vec;
}

interface CandidateVectors {
  readonly bag: Float64Array;
  readonly prose: Float64Array;
}

function vectorsFor(
  candidate: CandidateRow,
  manifest: EmbedManifest,
  environment: RegistryEnvironment,
  adapterVersion: string,
  cache: EmbeddingCache,
): CandidateVectors {
  const dim = manifest.model.dim;
  const decl = declHash(candidate.pairs, manifest, environment);

  const bag = cache.sequenceVector(
    {
      adapterVersion,
      seqHash: bagSeqHash(candidate.pairs),
      declHash: decl,
      channel: "bag",
      sequenceId: candidate.sequenceId,
    },
    () => sumWeighted(bagWeights(candidate.pairs, manifest, environment), dim, adapterVersion, cache),
  );

  const prose = cache.sequenceVector(
    {
      adapterVersion,
      seqHash: proseSeqHash(candidate.value),
      declHash: decl,
      channel: "prose",
      sequenceId: candidate.sequenceId,
    },
    () => charNgramVector(candidate.value, dim),
  );

  return { bag, prose };
}

// ─── §4.3.3 ranking + RRF fusion ─────────────────────────────────────────

function byPosition(a: { readonly span: SpanOut }, b: { readonly span: SpanOut }): number {
  return a.span.path < b.span.path ? -1 : a.span.path > b.span.path ? 1 : a.span.startByte - b.span.startByte;
}

interface RankedCandidate {
  readonly candidate: CandidateRow;
  readonly cosine: number;
}

/**
 * One channel's ranking: cosine desc, `(path asc, startByte asc)` only orders
 * same-cosine entries for a stable walk. Ranks are 1-based and *dense*: equal
 * cosines share one rank rather than consuming distinct positions, so a tie
 * in one channel costs every tied candidate the same rank contribution.
 */
function rankChannel(candidates: readonly CandidateRow[], queryVector: Float64Array, pick: (v: CandidateVectors) => Float64Array, vectors: ReadonlyMap<string, CandidateVectors>): ReadonlyMap<string, { readonly rank: number; readonly cosine: number }> {
  const scored: RankedCandidate[] = candidates.map((candidate) => ({
    candidate,
    cosine: cosine(queryVector, pick(vectors.get(candidate.sequenceId)!)),
  }));
  scored.sort((a, b) => b.cosine - a.cosine || byPosition(a.candidate, b.candidate));
  const out = new Map<string, { readonly rank: number; readonly cosine: number }>();
  let rank = 0;
  let previousCosine: number | null = null;
  for (const entry of scored) {
    if (previousCosine === null || entry.cosine !== previousCosine) {
      rank += 1;
      previousCosine = entry.cosine;
    }
    out.set(entry.candidate.sequenceId, { rank, cosine: entry.cosine });
  }
  return out;
}

const RRF_K0 = 60;

// ─── §4.3.4 the `--filter` prefilter (RE005) ────────────────────────────

function readStdin(): string {
  return readFileSync(0, "utf8");
}

function readFilterSource(spec: string): string {
  return spec === "-" ? readStdin() : readFileSync(spec, "utf8");
}

/** Auto-detects a `renown-algebra-result/1` envelope by its leading `{`; else a newline id list. RE005 on malformed input. */
function parseFilterIds(raw: string): readonly string[] {
  const trimmed = raw.trim();
  if (trimmed.length === 0) return [];

  if (trimmed.startsWith("{")) {
    let parsed: unknown;
    try {
      parsed = JSON.parse(trimmed);
    } catch (thrown) {
      throw new RenownEmbedError("RE005", `--filter input is not valid JSON: ${(thrown as Error).message}`);
    }
    const matches = (parsed as { matches?: unknown }).matches;
    if (!Array.isArray(matches)) {
      throw new RenownEmbedError("RE005", "--filter input is not a renown-algebra-result/1 envelope (no `matches` array)");
    }
    const ids: string[] = [];
    for (const match of matches) {
      const sequenceId = (match as { sequenceId?: unknown }).sequenceId;
      if (typeof sequenceId !== "string") {
        throw new RenownEmbedError("RE005", "--filter input has a match with no string `sequenceId`");
      }
      ids.push(sequenceId);
    }
    return ids;
  }

  return trimmed
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0);
}

// ─── Query source resolution ─────────────────────────────────────────────

type QueryKind = "text" | "example";

interface QuerySource {
  readonly kind: QueryKind;
  readonly value: string;
}

// ─── §4.3.5 the frozen `renown-similar/1` envelope ──────────────────────

interface SimilarResultOut {
  readonly sequenceId: string;
  readonly span: SpanOut;
  readonly score: number;
  readonly ranks: Record<string, number>;
  readonly cosine: Record<string, number>;
}

// ─── CLI flags ────────────────────────────────────────────────────────────

interface SimilarFlags {
  readonly like?: string | undefined;
  readonly adapter?: string | undefined;
  readonly k?: string | undefined;
  readonly channel?: string | undefined;
  readonly filter?: string | undefined;
  readonly "near-atoms"?: boolean | undefined;
  readonly epsilon?: string | undefined;
  readonly root?: string | undefined;
  readonly db?: string | undefined;
  readonly json?: boolean | undefined;
}

function parseChannelFlag(value: string | undefined): readonly EmbeddingChannel[] {
  if (value === undefined || value === "both") return ["bag", "prose"];
  if (value === "bag" || value === "prose") return [value];
  throw new RenownEmbedError("RE006", `--channel must be one of bag, prose, both (got '${value}')`);
}

interface AdapterContext {
  readonly corpus: Corpus;
  readonly environment: RegistryEnvironment;
  readonly adapter: ResolvedAdapter;
  readonly provider: EmbeddingProvider;
  readonly adapterVersion: string;
  readonly cache: EmbeddingCache;
}

/** Shared by `similar` and `--near-atoms`: corpus → environment → adapter → provider → cache, all-or-throw. */
function openAdapterContext(handle: IndexHandle, root: string | undefined, adapterFlag: string | undefined, env: NodeJS.ProcessEnv): AdapterContext {
  const corpus = resolveCorpus(handle, root);
  const environment = loadRegistryEnvironment(corpus.root, env);
  if (!environment.ok) {
    throw new ManifestIssuesError(environment.errors.map((e) => ({ code: "RE006", path: e.path, message: e.message }) as REIssue));
  }

  const adapter = resolveAdapter(corpus.root, environment.environment, adapterFlag);
  const provider = providerFor(adapter.manifest);
  if (provider === null) {
    throw new RenownEmbedError("RE003", `no provider for model id '${adapter.manifest.model.id}'`);
  }

  const adapterVersion = `${adapter.manifest.model.id}/${adapter.manifest.model.version}/${adapter.manifest.model.dim}`;
  const cache = openEmbeddingCache(corpus.root, adapter.name);

  return { corpus, environment: environment.environment, adapter, provider, adapterVersion, cache };
}

function adapterStamp(context: AdapterContext): { readonly name: string; readonly model: { readonly id: string; readonly version: string; readonly dim: number } } {
  return {
    name: context.adapter.name,
    model: {
      id: context.adapter.manifest.model.id,
      version: context.adapter.manifest.model.version,
      dim: context.adapter.manifest.model.dim,
    },
  };
}

async function runSimilarQuery(
  operand: string | undefined,
  flags: SimilarFlags,
  handle: IndexHandle,
  json: boolean,
  env: NodeJS.ProcessEnv,
): Promise<number> {
  const context = openAdapterContext(handle, flags.root, flags.adapter, env);
  const { corpus, environment, adapter, provider, adapterVersion, cache } = context;

  try {
    const universe = loadCandidateUniverse(corpus.db, corpus.corpusId);
    const vectors = new Map<string, CandidateVectors>();
    for (const candidate of universe) {
      vectors.set(candidate.sequenceId, vectorsFor(candidate, adapter.manifest, environment, adapterVersion, cache));
    }

    let source: QuerySource;
    let queryBag: Float64Array;
    let queryProse: Float64Array;
    if (flags.like !== undefined) {
      const found = universe.find((c) => c.sequenceId === flags.like);
      if (found === undefined) {
        throw new RenownEmbedError("RE006", `--like names an unknown sequence '${flags.like}'`);
      }
      source = { kind: "example", value: flags.like };
      const own = vectors.get(found.sequenceId)!;
      queryBag = own.bag;
      queryProse = own.prose;
    } else {
      if (operand === undefined) return fail("similar needs a <text | -> operand or --like <sequenceId>");
      const text = operand === "-" ? readStdin() : operand;
      source = { kind: "text", value: text };
      const [embedded] = await provider.embed([text]);
      queryBag = embedded!;
      queryProse = embedded!;
    }

    let candidates = universe;
    let filteredCount: number | null = null;
    if (flags.filter !== undefined) {
      const ids = new Set(parseFilterIds(readFilterSource(flags.filter)));
      candidates = universe.filter((c) => ids.has(c.sequenceId));
      filteredCount = candidates.length;
    }

    const channels = parseChannelFlag(flags.channel);
    const rankings = new Map<EmbeddingChannel, ReadonlyMap<string, { readonly rank: number; readonly cosine: number }>>();
    for (const channel of channels) {
      rankings.set(
        channel,
        rankChannel(candidates, channel === "bag" ? queryBag : queryProse, (v) => (channel === "bag" ? v.bag : v.prose), vectors),
      );
    }

    const results: SimilarResultOut[] = candidates.map((candidate) => {
      const ranks: Record<string, number> = {};
      const cosines: Record<string, number> = {};
      let score = 0;
      for (const channel of channels) {
        const entry = rankings.get(channel)!.get(candidate.sequenceId)!;
        ranks[channel] = entry.rank;
        cosines[channel] = entry.cosine;
        score += 1 / (RRF_K0 + entry.rank);
      }
      return { sequenceId: candidate.sequenceId, span: candidate.span, score, ranks, cosine: cosines };
    });

    results.sort(
      (a, b) =>
        b.score - a.score ||
        (a.span.path < b.span.path ? -1 : a.span.path > b.span.path ? 1 : a.span.startByte - b.span.startByte),
    );

    const k = flags.k === undefined ? 10 : Number(flags.k);
    const limited = results.slice(0, k);

    const envelope = {
      ok: true,
      schema: SCHEMA_SIMILAR,
      adapter: adapterStamp(context),
      query: source,
      channels,
      filtered: filteredCount,
      results: limited,
    };

    if (json) emitJsonLine(envelope);
    else {
      for (const result of limited) {
        process.stdout.write(`${result.span.path}:${result.span.startLine}  ${result.sequenceId}  ${result.score.toFixed(6)}\n`);
      }
    }
    return EXIT_OK;
  } finally {
    cache.close();
  }
}

// ─── §4.3.6 the near-atom report (the anti-fragmentation lint) ─────────────

interface NearAtomPair {
  readonly a: string;
  readonly b: string;
  readonly cosineDistance: number;
}

/** Every distinct occurrence name written in the corpus's ok documents, any target kind. */
function loadDistinctOccurrenceNames(db: SqliteDatabase, corpusId: number): readonly string[] {
  const names = new Set<string>();
  for (const row of db
    .prepare(
      "SELECT DISTINCT o.name FROM occurrences o " +
        "JOIN documents d ON d.corpus_id = o.corpus_id AND d.path = o.document_path AND d.status = 'ok' " +
        "WHERE o.corpus_id = ?",
    )
    .all(corpusId)) {
    names.add(String(row["name"]));
  }
  return [...names].sort((x, y) => (x < y ? -1 : x > y ? 1 : 0));
}

async function runNearAtoms(flags: SimilarFlags, handle: IndexHandle, json: boolean, env: NodeJS.ProcessEnv): Promise<number> {
  const context = openAdapterContext(handle, flags.root, flags.adapter, env);
  const { corpus, adapter, adapterVersion, cache } = context;

  try {
    const dim = adapter.manifest.model.dim;
    const names = loadDistinctOccurrenceNames(corpus.db, corpus.corpusId);
    const vectors = new Map(names.map((name) => [name, cache.atomVector(adapterVersion, name, () => charNgramVector(name, dim))]));
    const epsilon = flags.epsilon === undefined ? 0.4 : Number(flags.epsilon);

    const pairs: NearAtomPair[] = [];
    for (let i = 0; i < names.length; i += 1) {
      for (let j = i + 1; j < names.length; j += 1) {
        const a = names[i]!;
        const b = names[j]!;
        const distance = 1 - cosine(vectors.get(a)!, vectors.get(b)!);
        if (distance <= epsilon) pairs.push({ a, b, cosineDistance: distance });
      }
    }
    // §7.7 pin: `(distance, a)`, `a < b` already holds — `names` is sorted before pairing.
    pairs.sort((x, y) => x.cosineDistance - y.cosineDistance || (x.a < y.a ? -1 : x.a > y.a ? 1 : 0));

    const envelope = { ok: true, schema: SCHEMA_NEAR_ATOMS, adapter: adapterStamp(context), epsilon, pairs };
    if (json) emitJsonLine(envelope);
    else for (const pair of pairs) process.stdout.write(`${pair.cosineDistance.toFixed(6)}  ${pair.a}  ${pair.b}\n`);
    return pairs.length > 0 ? EXIT_FINDINGS : EXIT_OK;
  } finally {
    cache.close();
  }
}

// ─── Entry point ──────────────────────────────────────────────────────────

/**
 * The r1 §2.1.2 future-package seam, `[verb, ...rest]`: the router hands this
 * the `similar` verb token followed by everything after it. This package owns
 * exactly one verb, so the leading token is dropped when present rather than
 * dispatched on.
 */
export async function runCli(argv: readonly string[], env: NodeJS.ProcessEnv): Promise<number> {
  const args = argv[0] === "similar" ? argv.slice(1) : argv;
  let values: SimilarFlags;
  let positionals: readonly string[];
  try {
    const parsed = parseArgs({
      args: [...args],
      options: {
        like: { type: "string" },
        adapter: { type: "string" },
        k: { type: "string" },
        channel: { type: "string" },
        filter: { type: "string" },
        "near-atoms": { type: "boolean" },
        epsilon: { type: "string" },
        root: { type: "string" },
        db: { type: "string" },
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
  const [operand, ...extra] = positionals;
  if (extra.length > 0) return fail(`unexpected operand '${extra[0]}'`);

  const nearAtoms = values["near-atoms"] === true;
  const schema = nearAtoms ? SCHEMA_NEAR_ATOMS : SCHEMA_SIMILAR;

  let handle: IndexHandle;
  try {
    handle = openIndex(values.db === undefined ? { env } : { db: values.db, env });
  } catch (error) {
    if (error instanceof RenownEmbedError) return reportEmbedError(error, json, schema);
    process.stderr.write(`renown: ${error instanceof Error ? error.message : "could not open the index"}\n`);
    return EXIT_USAGE;
  }

  try {
    return nearAtoms
      ? await runNearAtoms(values, handle, json, env)
      : await runSimilarQuery(operand, values, handle, json, env);
  } catch (error) {
    if (error instanceof ManifestIssuesError) return reportManifestIssues(error.issues, json, schema);
    if (error instanceof RenownEmbedError) return reportEmbedError(error, json, schema);
    throw error;
  } finally {
    handle.close();
  }
}
