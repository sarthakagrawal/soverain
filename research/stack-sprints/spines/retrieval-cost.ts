import { mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { bucket, runSpine, sha256, type SpineArgs, type SpineReport } from "../harness/evidence.ts";
import { openIndex, type IndexHandle } from "../../../packages/renown-index/src/schema.ts";
import { openDatabase, resolveDatabasePath } from "../../../packages/soverain-sqlite/src/index.ts";
import { recall } from "../../../packages/renown-recall/src/recall.ts";

/**
 * retrieval-cost — the spine for his fifth example, Recall's Miss-Path Tax
 * (2026-09-08): a query whose term resolves to nothing cost 16,656 ms because
 * `sequences` carries no index naming `(corpus_id, document_path, …)`; the
 * hit path paid 1,518 ms for the same reason. Three generated files carried
 * 58 percent of every scan, and the corpus's telemetry ledger never sampled
 * the failing path. This spine is read-only against the index database: it
 * opens the handle the way every renown tool does and never calls
 * `indexCorpus` against it — the fix is another session's, this instrument
 * is what will show it landed.
 *
 * {<Corpus choice, three tiers, recorded under `corpus-root` and
 * `corpus-choice`. An explicit `--corpus-root` wins outright, and a root
 * that names no indexed corpus is a spine failure, never a silent
 * substitution — a caller who asked for a specific corpus and got a
 * different one would be misled worse than by a crash. `--root` wins next,
 * when it happens to BE an indexed corpus root — the primary checkout run
 * from itself. Otherwise the corpus with the most documents, because a
 * worktree — this one included — is never indexed while the primary
 * checkout is. ^contract ^corpus-choice>}
 *
 * {<Concentration is the Herfindahl-Hirschman index over every document's
 * share of the corpus's sequences: hhi = 10000 × Σ(share²), and
 * effective-documents = 10000 / hhi is its numbers-equivalent — the count of
 * equal-sized documents that would produce the same hhi. N equal documents
 * give hhi = 10000/N and effective-documents = N exactly, which is the
 * constant-mutant pin in the test. ^contract ^hhi>}
 *
 * {<Latency honesty, the same clause as renown-recall's sprint.ts: both
 * timed calls below are warm — the index this spine opens is never
 * (re)built here — so hit-ms and miss-ms are exactly the price an agent
 * pays per query against a home already indexed, the number the report
 * priced. Everything else this spine computes (counts, concentration, the
 * index probe) is read but not timed; only the two `recall()` calls are.
 * ^contract ^latency-honesty>}
 *
 * {<The canonical summary's `value` — the metric itself, miss-ms — is
 * rounded to the nearest 10 ms before it reaches `SpineReport`, per
 * evidence.ts's own contract: "a millisecond timing... belongs in the
 * reading, or in the summary only after the spine has bucketed it." A tiny
 * fixture corpus completes a lookup in a fraction of a millisecond, so this
 * rounding is what keeps two runs over the same state byte-identical on
 * stdout; the exact number is never lost — it is still `fields["miss-ms"]`
 * in the ledger. Evidence tags (over-5-seconds and the rest) are computed
 * from the UNROUNDED timing, so rounding for display never blunts the gate.
 * ^contract ^value-rounding ^canonical-stdout>}
 */

export type Db = IndexHandle["db"];

export type CorpusChoiceKind = "explicit" | "root" | "largest";

export interface CorpusChoice {
  readonly corpusId: number;
  readonly root: string;
  readonly choice: CorpusChoiceKind;
}

/** The three-tier corpus choice. Pure given a db handle already open. */
export function chooseCorpus(db: Db, corpusRootArg: string | undefined, rootArg: string): CorpusChoice {
  const byRoot = (root: string): number | undefined => {
    const row = db.prepare("SELECT corpus_id FROM corpora WHERE root = ?").get(root);
    return row === undefined ? undefined : Number(row["corpus_id"]);
  };

  if (corpusRootArg !== undefined) {
    // realpathSync throws for a path that does not exist on disk — a spine
    // failure, never a silent fallback to another tier.
    const root = realpathSync(corpusRootArg);
    const corpusId = byRoot(root);
    if (corpusId === undefined) throw new Error(`--corpus-root names no indexed corpus: ${root}`);
    return { corpusId, root, choice: "explicit" };
  }

  const root = realpathSync(rootArg);
  const direct = byRoot(root);
  if (direct !== undefined) return { corpusId: direct, root, choice: "root" };

  const largest = db
    .prepare(
      "SELECT c.corpus_id AS corpus_id, c.root AS root, COUNT(d.document_id) AS n " +
        "FROM corpora c LEFT JOIN documents d ON d.corpus_id = c.corpus_id " +
        "GROUP BY c.corpus_id ORDER BY n DESC, c.root ASC LIMIT 1",
    )
    .get();
  if (largest === undefined) throw new Error("no corpora indexed: the corpora table is empty");
  return { corpusId: Number(largest["corpus_id"]), root: String(largest["root"]), choice: "largest" };
}

/** Read the schema rather than guess: does `table` currently declare `column`? */
export function hasColumn(db: Db, table: string, column: string): boolean {
  const rows = db.prepare(`PRAGMA table_info(${table})`).all();
  return rows.some((r) => r["name"] === column);
}

export function documentCounts(db: Db, corpusId: number, hasStatus: boolean): { documents: number; documentsOk: number } {
  const total = Number(db.prepare("SELECT COUNT(*) AS n FROM documents WHERE corpus_id = ?").get(corpusId)?.["n"] ?? 0);
  if (!hasStatus) return { documents: total, documentsOk: total };
  const ok = Number(db.prepare("SELECT COUNT(*) AS n FROM documents WHERE corpus_id = ? AND status = 'ok'").get(corpusId)?.["n"] ?? 0);
  return { documents: total, documentsOk: ok };
}

export function sequenceCount(db: Db, corpusId: number): number {
  return Number(db.prepare("SELECT COUNT(*) AS n FROM sequences WHERE corpus_id = ?").get(corpusId)?.["n"] ?? 0);
}

export function corpusIndexedAt(db: Db, corpusId: number): string {
  const row = db.prepare("SELECT indexed_at FROM corpora WHERE corpus_id = ?").get(corpusId);
  if (row === undefined) throw new Error(`corpus ${corpusId} is not in the corpora table`);
  return String(row["indexed_at"]);
}

export interface DocumentSequenceCount {
  readonly path: string;
  readonly sequences: number;
}

/** Every document in the corpus with a sequence, heaviest first, ties broken by path. */
export function documentSequenceCounts(db: Db, corpusId: number): DocumentSequenceCount[] {
  const rows = db
    .prepare(
      "SELECT document_path AS path, COUNT(*) AS n FROM sequences WHERE corpus_id = ? " +
        "GROUP BY document_path ORDER BY n DESC, document_path ASC",
    )
    .all(corpusId);
  return rows.map((r) => ({ path: String(r["path"]), sequences: Number(r["n"]) }));
}

export interface Concentration {
  readonly top3Share: number;
  readonly hhi: number;
  readonly effectiveDocuments: number;
}

/** The Herfindahl-Hirschman index over sequence counts, and its numbers-equivalent. */
export function concentration(counts: readonly number[]): Concentration {
  const total = counts.reduce((a, b) => a + b, 0);
  if (total === 0) return { top3Share: 0, hhi: 0, effectiveDocuments: 0 };
  const sorted = [...counts].sort((a, b) => b - a);
  const top3 = sorted.slice(0, 3).reduce((a, b) => a + b, 0);
  const hhi = sorted.reduce((acc, n) => acc + (n / total) ** 2 * 10000, 0);
  return { top3Share: top3 / total, hhi, effectiveDocuments: hhi > 0 ? 10000 / hhi : 0 };
}

/** sqlite_master, not a hardcoded guess: does any index on `sequences` name `document_path`? */
export function hasDocPathIndex(db: Db): boolean {
  const rows = db.prepare("SELECT sql FROM sqlite_master WHERE type = 'index' AND tbl_name = 'sequences'").all();
  return rows.some((r) => typeof r["sql"] === "string" && (r["sql"] as string).includes("document_path"));
}

export function indexAgeHours(indexedAtIso: string, nowIso: string): number {
  return (Date.parse(nowIso) - Date.parse(indexedAtIso)) / 3_600_000;
}

export function roundToNearest(value: number, nearest: number): number {
  return Math.round(value / nearest) * nearest;
}

export function indexAgeBucket(hours: number): string {
  return bucket(hours, [1, 24, 24 * 7], ["under-an-hour", "under-a-day", "under-a-week", "over-a-week"]);
}

export function hitPathBucket(ms: number): string {
  return bucket(ms, [200, 1000, 5000], ["under-200-ms", "under-1-second", "under-5-seconds", "over-5-seconds"]);
}

export function missPathBucket(ms: number): string {
  return bucket(ms, [200, 1000, 5000, 20000], ["under-200-ms", "under-1-second", "under-5-seconds", "over-5-seconds", "over-20-seconds"]);
}

/** The value rounds to the nearest 10 ms so canonical stdout survives fixture-scale jitter (see header). */
const VALUE_ROUND_MS = 10;

export interface RetrievalMeasurement {
  readonly choice: CorpusChoice;
  readonly documents: number;
  readonly documentsOk: number;
  readonly sequences: number;
  readonly counts: readonly DocumentSequenceCount[];
  readonly concentration: Concentration;
  readonly docPathIndex: boolean;
  readonly indexedAt: string;
  readonly ageHours: number;
  readonly hitMs: number;
  readonly missMs: number;
  readonly hitCount: number;
  readonly missResolved: boolean;
}

export function buildReport(m: RetrievalMeasurement): SpineReport {
  const heaviest = m.counts.slice(0, 3);
  const fields: Record<string, string | number> = {
    "corpus-root": m.choice.root,
    "corpus-choice": m.choice.choice,
    documents: m.documents,
    "documents-ok": m.documentsOk,
    sequences: m.sequences,
    "top-3-share": Number(m.concentration.top3Share.toFixed(3)),
    hhi: Number(m.concentration.hhi.toFixed(3)),
    "effective-documents": Number(m.concentration.effectiveDocuments.toFixed(3)),
    "index-age-hours": Number(m.ageHours.toFixed(3)),
    "doc-path-index": m.docPathIndex ? "yes" : "no",
    "hit-ms": Number(m.hitMs.toFixed(3)),
    "miss-ms": Number(m.missMs.toFixed(3)),
    "hit-count": m.hitCount,
    "miss-resolved": m.missResolved ? "yes" : "no",
  };
  for (let i = 0; i < 3; i++) {
    const h = heaviest[i];
    fields[`heaviest-${i + 1}-path`] = h ? h.path : "none";
    fields[`heaviest-${i + 1}-sequences`] = h ? h.sequences : 0;
  }

  const evidence = ["measured"];
  if (m.missMs > 5000) evidence.push("miss-path-over-5-seconds");
  if (m.hitMs > 1000) evidence.push("hit-path-over-1-second");
  if (!m.docPathIndex) evidence.push("doc-path-index-absent");
  if (m.ageHours > 24) evidence.push("index-stale-over-a-day");
  if (m.concentration.top3Share > 0.5) evidence.push("sequence-mass-concentrated");

  const summary: Record<string, string | number> = {
    "corpus-choice": m.choice.choice,
    documents: roundToNearest(m.documents, 100),
    sequences: roundToNearest(m.sequences, 1000),
    "top-3-share": Number(m.concentration.top3Share.toFixed(2)),
    "effective-documents": Math.round(m.concentration.effectiveDocuments),
    "doc-path-index": m.docPathIndex ? "yes" : "no",
    "index-age": indexAgeBucket(m.ageHours),
    "hit-path": hitPathBucket(m.hitMs),
    "miss-path": missPathBucket(m.missMs),
    "miss-resolved": m.missResolved ? "yes" : "no",
  };

  return {
    sprint: "retrieval-cost",
    metric: "miss-path-ms",
    value: roundToNearest(m.missMs, VALUE_ROUND_MS),
    // The metric is a timing: printed as its bucket so two runs over one state share a judge key
    // (harness/evidence.ts summaryValue); the exact milliseconds stay in the reading's fields.
    summaryValue: missPathBucket(m.missMs),
    unit: "ms",
    direction: "lower",
    fields,
    summary,
    evidence,
    inputsDigest: sha256([m.choice.root, m.indexedAt, m.documents, m.sequences, m.docPathIndex ? "yes" : "no"]),
    precision: 3,
  };
}

const HIT_QUERY = "decision hazard";
const MISS_QUERY = "zzqqxx";

/**
 * {<The spine reads a COPY. openIndex runs the schema migration on whatever it opens, so
 * pointing it at the live index is read-only only while the file's user_version happens to
 * equal this build's — the merge gate's N-3. The copy is a consistent snapshot taken with
 * VACUUM INTO through the raw opener, which never migrates; the live file is opened for
 * reading and nothing else. ^contract ^reads-a-copy>}
 */
export function snapshotIndex(source: string): { copy: string; dispose: () => void } {
  const dir = mkdtempSync(join(tmpdir(), "retrieval-cost-index-"));
  const copy = join(dir, "index.db");
  const src = openDatabase(source);
  try {
    src.exec(`VACUUM INTO '${copy.replace(/'/g, "''")}'`);
  } finally {
    src.close();
  }
  return { copy, dispose: () => rmSync(dir, { recursive: true, force: true }) };
}

export function measure(args: SpineArgs): SpineReport {
  const source = args.rest["db"] ?? resolveDatabasePath("renown", "index.db", process.env);
  const snapshot = snapshotIndex(source);
  const handle: IndexHandle = openIndex({ env: process.env, db: snapshot.copy });
  try {
    const totalCorpora = Number(handle.db.prepare("SELECT COUNT(*) AS n FROM corpora").get()?.["n"] ?? 0);
    if (totalCorpora === 0) throw new Error("no corpora indexed: the corpora table is empty");

    const choice = chooseCorpus(handle.db, args.rest["corpus-root"], args.root);
    const hasStatus = hasColumn(handle.db, "documents", "status");
    const { documents, documentsOk } = documentCounts(handle.db, choice.corpusId, hasStatus);
    const sequences = sequenceCount(handle.db, choice.corpusId);
    const counts = documentSequenceCounts(handle.db, choice.corpusId);
    const conc = concentration(counts.map((c) => c.sequences));
    const docPathIndex = hasDocPathIndex(handle.db);
    const indexedAt = corpusIndexedAt(handle.db, choice.corpusId);
    const ageHours = indexAgeHours(indexedAt, args.now);

    const hitStart = performance.now();
    const hitEnvelope = recall(handle, choice.root, HIT_QUERY);
    const hitMs = performance.now() - hitStart;

    const missStart = performance.now();
    const missEnvelope = recall(handle, choice.root, MISS_QUERY);
    const missMs = performance.now() - missStart;

    return buildReport({
      choice,
      documents,
      documentsOk,
      sequences,
      counts,
      concentration: conc,
      docPathIndex,
      indexedAt,
      ageHours,
      hitMs,
      missMs,
      hitCount: hitEnvelope.hits.length,
      missResolved: missEnvelope.hits.length > 0,
    });
  } finally {
    handle.close();
    snapshot.dispose();
  }
}

if (import.meta.main) {
  process.exit(await runSpine(process.argv.slice(2), "research/stack-sprints/readings/retrieval-cost.rn", measure));
}
