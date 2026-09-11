import { describe, expect, test } from "bun:test";
import { existsSync, mkdtempSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join, resolve } from "node:path";

import { parseSpineArgs, readReadings } from "../harness/evidence.ts";
import { indexCorpus } from "../../../packages/renown-index/src/indexer.ts";
import { openIndex, type IndexHandle } from "../../../packages/renown-index/src/schema.ts";
import { buildReport, chooseCorpus, concentration, hasColumn, hasDocPathIndex, hitPathBucket, indexAgeBucket, measure, missPathBucket, roundToNearest, snapshotIndex, type CorpusChoice, type RetrievalMeasurement } from "./retrieval-cost.ts";

const NOW = "2026-09-08T18:00:00Z";
const SPINE = resolve(import.meta.dir, "retrieval-cost.ts");

// ─── fixture builders ────────────────────────────────────────────────────────

function freshDb(): string {
  return join(mkdtempSync(join(tmpdir(), "ss-rc-db-")), "index.db");
}

function freshHome(): string {
  return mkdtempSync(join(tmpdir(), "ss-rc-home-"));
}

function indexInto(dbPath: string, corpusRoot: string): void {
  const handle: IndexHandle = openIndex({ env: process.env, db: dbPath });
  try {
    const outcome = indexCorpus(handle, corpusRoot, { SOVERAIN_HOME: freshHome() });
    if (!outcome.ok) throw new Error(`fixture failed to index: ${JSON.stringify(outcome.errors)}`);
  } finally {
    handle.close();
  }
}

/** Three documents: one carrying far more blocks (sequences) than the other two. */
function threeFileCorpus(): { corpusRoot: string; dbPath: string } {
  const corpusRoot = mkdtempSync(join(tmpdir(), "ss-rc-corpus-"));
  writeFileSync(
    join(corpusRoot, "heavy.rn"),
    ["{<block one ^taga>}", "{<block two ^tagb>}", "{<block three ^tagc>}", "{<block four ^tagd>}", "{<block five ^tage>}", "{<block six ^tagf>}"].join(
      "\n\n",
    ) + "\n",
  );
  writeFileSync(join(corpusRoot, "light-a.rn"), "{<a single block ^tagg>}\n");
  writeFileSync(join(corpusRoot, "light-b.rn"), "{<another single block ^tagh>}\n");
  const dbPath = freshDb();
  indexInto(dbPath, corpusRoot);
  return { corpusRoot, dbPath };
}

/** Ten documents, each with exactly one block, so every document's sequence count is equal. */
function tenEqualCorpus(): { corpusRoot: string; dbPath: string } {
  const corpusRoot = mkdtempSync(join(tmpdir(), "ss-rc-ten-"));
  for (let i = 0; i < 10; i++) writeFileSync(join(corpusRoot, `doc-${i}.rn`), `{<block for doc ${i} ^doc${i}>}\n`);
  const dbPath = freshDb();
  indexInto(dbPath, corpusRoot);
  return { corpusRoot, dbPath };
}

// ─── the measurement, end to end against a tiny real index ──────────────────

describe("retrieval-cost", () => {
  test("measures a tiny three-document corpus: exact counts, full concentration, a real doc-path-index probe, finite non-negative timings", () => {
    const { corpusRoot, dbPath } = threeFileCorpus();

    const probe: IndexHandle = openIndex({ env: process.env, db: dbPath });
    const directSequences = Number(probe.db.prepare("SELECT COUNT(*) AS n FROM sequences").get()?.["n"] ?? 0);
    expect(directSequences).toBeGreaterThan(0);
    // As of INDEX_MIGRATIONS in packages/renown-index/src/schema.ts (migrations 1
    // and 2, the current schema), `sequences` carries no index naming
    // `document_path` — only `occurrences`, `modifier_intervals` and
    // `modifier_set_values` do. A fresh index built by this worktree's own
    // indexer therefore reads "no" here today; hasDocPathIndex reads
    // sqlite_master directly rather than assuming this, so it will read "yes"
    // the day a migration adds one without this test changing at all.
    expect(hasDocPathIndex(probe.db)).toBe(false);
    expect(hasColumn(probe.db, "documents", "status")).toBe(true);
    expect(hasColumn(probe.db, "documents", "no-such-column")).toBe(false);
    probe.db.close();

    const report = measure({ root: corpusRoot, ledger: null, now: NOW, json: false, rest: { db: dbPath } });
    expect(report.sprint).toBe("retrieval-cost");
    expect(report.metric).toBe("miss-path-ms");
    expect(report.unit).toBe("ms");
    expect(report.direction).toBe("lower");
    expect(report.fields["corpus-choice"]).toBe("root"); // --root itself names the only indexed corpus
    expect(report.fields["documents"]).toBe(3);
    expect(report.fields["documents-ok"]).toBe(3);
    expect(report.fields["sequences"]).toBe(directSequences);
    expect(report.fields["top-3-share"]).toBe(1); // only three documents exist: top three is everything
    expect(report.fields["doc-path-index"]).toBe("no");
    expect(report.fields["miss-resolved"]).toBe("no");
    const hitMs = Number(report.fields["hit-ms"]);
    const missMs = Number(report.fields["miss-ms"]);
    expect(Number.isFinite(hitMs)).toBe(true);
    expect(hitMs).toBeGreaterThanOrEqual(0);
    expect(Number.isFinite(missMs)).toBe(true);
    expect(missMs).toBeGreaterThanOrEqual(0);
    expect(Number(report.fields["hit-count"])).toBeGreaterThanOrEqual(0);
    expect(report.evidence).toContain("measured");
    expect(report.evidence).toContain("doc-path-index-absent");
    expect(report.evidence).toContain("sequence-mass-concentrated");
  });

  test("ten equal-weight documents give effective-documents 10 and no concentration evidence — a constant-mutant kill", () => {
    const { corpusRoot, dbPath } = tenEqualCorpus();
    const report = measure({ root: corpusRoot, ledger: null, now: NOW, json: false, rest: { db: dbPath } });
    expect(report.fields["documents"]).toBe(10);
    expect(report.summary["effective-documents"]).toBe(10);
    expect(report.evidence).not.toContain("sequence-mass-concentrated");
  });

  test("an empty database throws", () => {
    const dbPath = freshDb();
    const handle = openIndex({ env: process.env, db: dbPath }); // migrates the schema; no corpora rows
    handle.close();
    expect(() => measure({ root: tmpdir(), ledger: null, now: NOW, json: false, rest: { db: dbPath } })).toThrow(/corpora/i);
  });
});

// ─── corpus choice ────────────────────────────────────────────────────────────

describe("corpus choice", () => {
  test("explicit root wins over a larger corpus; a nonexistent explicit root throws; with no match the largest corpus is chosen", () => {
    const dbDir = mkdtempSync(join(tmpdir(), "ss-rc-choice-db-"));
    const dbPath = join(dbDir, "index.db");
    const smallRoot = mkdtempSync(join(tmpdir(), "ss-rc-choice-small-"));
    const bigRoot = mkdtempSync(join(tmpdir(), "ss-rc-choice-big-"));
    writeFileSync(join(smallRoot, "one.rn"), "{<only block ^solo>}\n");
    writeFileSync(join(bigRoot, "a.rn"), "{<a ^tagi>}\n");
    writeFileSync(join(bigRoot, "b.rn"), "{<b ^tagj>}\n");
    writeFileSync(join(bigRoot, "c.rn"), "{<c ^tagk>}\n");

    const handle: IndexHandle = openIndex({ env: process.env, db: dbPath });
    const home = freshHome();
    const outA = indexCorpus(handle, smallRoot, { SOVERAIN_HOME: home });
    const outB = indexCorpus(handle, bigRoot, { SOVERAIN_HOME: home });
    if (!outA.ok || !outB.ok) throw new Error("fixture failed to index");
    handle.close();

    const smallReal = realpathSync(smallRoot);
    const bigReal = realpathSync(bigRoot);

    // explicit wins, even though --root points at the larger corpus
    const explicit = measure({ root: bigReal, ledger: null, now: NOW, json: false, rest: { db: dbPath, "corpus-root": smallReal } });
    expect(explicit.fields["corpus-choice"]).toBe("explicit");
    expect(explicit.fields["documents"]).toBe(1);

    // a nonexistent explicit root throws (realpathSync fails on a path that is not on disk)
    expect(() =>
      measure({ root: bigReal, ledger: null, now: NOW, json: false, rest: { db: dbPath, "corpus-root": join(dbDir, "does-not-exist") } }),
    ).toThrow();

    // no explicit root, and --root does not itself name an indexed corpus: the largest wins
    const elsewhere = mkdtempSync(join(tmpdir(), "ss-rc-choice-elsewhere-"));
    const largest = measure({ root: elsewhere, ledger: null, now: NOW, json: false, rest: { db: dbPath } });
    expect(largest.fields["corpus-choice"]).toBe("largest");
    expect(largest.fields["documents"]).toBe(3);
  });

  test("chooseCorpus itself refuses an empty corpora table when neither an explicit nor a matching root exists", () => {
    const dbPath = freshDb();
    const handle: IndexHandle = openIndex({ env: process.env, db: dbPath });
    try {
      expect(() => chooseCorpus(handle.db, undefined, tmpdir())).toThrow(/no corpora indexed/);
    } finally {
      handle.close();
    }
  });
});

// ─── the CLI: canonical stdout, buckets not ms, and --no-ledger ─────────────

describe("the CLI", () => {
  test("prints byte-identical stdout on two runs over one state (buckets, not ms) and appends one reading per run; --no-ledger appends nothing", () => {
    const { corpusRoot, dbPath } = threeFileCorpus();
    const ledger = join(mkdtempSync(join(tmpdir(), "ss-rc-cli-")), "readings", "retrieval-cost.rn");
    const run = () =>
      Bun.spawnSync(["bun", "run", SPINE, "--root", corpusRoot, "--corpus-root", corpusRoot, "--db", dbPath, "--ledger", ledger, "--now", NOW]);
    const a = run();
    const b = run();
    expect(a.exitCode).toBe(0);
    expect(b.exitCode).toBe(0);
    const outA = new TextDecoder().decode(a.stdout);
    const outB = new TextDecoder().decode(b.stdout);
    expect(outA).toBe(outB);
    expect(outA).toContain("SPRINT-EVIDENCE: measured\n");
    expect(outA).toContain("SPRINT-EVIDENCE: doc-path-index-absent\n");
    expect(outA).not.toContain(NOW); // no timestamp in the canonical summary

    const readings = readReadings(ledger);
    expect(readings).toHaveLength(2);
    expect(readings[0]!.at).toBe(NOW);
    expect(readings[0]!.inputsDigest).toBe(readings[1]!.inputsDigest);

    const dry = Bun.spawnSync(["bun", "run", SPINE, "--root", corpusRoot, "--corpus-root", corpusRoot, "--db", dbPath, "--no-ledger", "--now", NOW]);
    expect(dry.exitCode).toBe(0);
    expect(readReadings(ledger)).toHaveLength(2); // unchanged by the dry run
  });
});

// ─── pure helpers: concentration, buildReport thresholds, buckets ───────────

describe("concentration", () => {
  test("ten equal documents give hhi 1000 and effective-documents 10 exactly; an empty corpus is all zero; a three-document corpus is always fully concentrated", () => {
    const ten = concentration(Array(10).fill(5));
    expect(ten.hhi).toBeCloseTo(1000, 6);
    expect(ten.effectiveDocuments).toBeCloseTo(10, 6);
    expect(ten.top3Share).toBeCloseTo(0.3, 6);
    expect(concentration([])).toEqual({ top3Share: 0, hhi: 0, effectiveDocuments: 0 });
    const skewed = concentration([100, 1, 1]);
    expect(skewed.top3Share).toBe(1);
    expect(skewed.effectiveDocuments).toBeLessThan(2); // almost all mass in one document
  });
});

describe("roundToNearest", () => {
  test("rounds to the given granularity, half up", () => {
    expect(roundToNearest(4, 10)).toBe(0);
    expect(roundToNearest(5, 10)).toBe(10);
    expect(roundToNearest(16656.4, 10)).toBe(16660);
  });
});

describe("bucket edges", () => {
  test("an age or a latency exactly on an edge falls into the upper bucket, per evidence.ts's bucket()", () => {
    expect(indexAgeBucket(0.5)).toBe("under-an-hour");
    expect(indexAgeBucket(1)).toBe("under-a-day");
    expect(indexAgeBucket(200)).toBe("over-a-week");
    expect(hitPathBucket(199)).toBe("under-200-ms");
    expect(hitPathBucket(200)).toBe("under-1-second");
    expect(missPathBucket(19999)).toBe("over-5-seconds");
    expect(missPathBucket(20000)).toBe("over-20-seconds");
  });
});

describe("buildReport", () => {
  test("evidence tags fire strictly above their threshold, never at it, and heaviest fields pad with none/0 under three documents", () => {
    const choice: CorpusChoice = { corpusId: 1, root: "/x", choice: "root" };
    const base: RetrievalMeasurement = {
      choice,
      documents: 2,
      documentsOk: 2,
      sequences: 5,
      counts: [
        { path: "a.rn", sequences: 3 },
        { path: "b.rn", sequences: 2 },
      ],
      concentration: concentration([3, 2]),
      docPathIndex: true,
      indexedAt: "2026-09-08T12:00:00Z",
      ageHours: 1,
      hitMs: 1000, // exactly at the bar: not over
      missMs: 5000, // exactly at the bar: not over
      hitCount: 0,
      missResolved: false,
    };
    const atBar = buildReport(base);
    expect(atBar.evidence.slice().sort()).toEqual(["measured", "sequence-mass-concentrated"].sort());
    expect(atBar.fields["heaviest-3-path"]).toBe("none");
    expect(atBar.fields["heaviest-3-sequences"]).toBe(0);
    expect(atBar.value).toBe(5000);

    const overBar = buildReport({ ...base, hitMs: 1000.001, missMs: 5000.001, docPathIndex: false, ageHours: 24.001 });
    expect(overBar.evidence.slice().sort()).toEqual(
      ["doc-path-index-absent", "hit-path-over-1-second", "index-stale-over-a-day", "measured", "miss-path-over-5-seconds", "sequence-mass-concentrated"].sort(),
    );
  });
});

// ─── the guarded live smoke test ─────────────────────────────────────────────

describe("live index (guarded)", () => {
  test("this machine's live corpus has at least a thousand documents", () => {
    if (!process.env["STACK_SPRINTS_LIVE"]) return;
    const liveDb = join(homedir(), ".renown", "index.db");
    if (!existsSync(liveDb)) return;
    const report = measure({ root: process.cwd(), ledger: null, now: new Date().toISOString(), json: false, rest: {} });
    expect(Number(report.fields["documents"])).toBeGreaterThanOrEqual(1000);
  });
});

describe("the index is read through a snapshot", () => {
  test("measure() leaves the source database's bytes untouched and reads a VACUUM INTO copy that is disposed afterwards", () => {
    const { corpusRoot, dbPath } = threeFileCorpus();
    const before = readFileSync(dbPath);
    const snap = snapshotIndex(dbPath);
    expect(snap.copy).not.toBe(dbPath);
    expect(existsSync(snap.copy)).toBe(true);
    snap.dispose();
    expect(existsSync(snap.copy)).toBe(false);
    const report = measure(parseSpineArgs(["--root", corpusRoot, "--corpus-root", corpusRoot, "--db", dbPath, "--no-ledger", "--now", NOW], "x"));
    expect(report.evidence).toContain("measured");
    expect(Buffer.compare(readFileSync(dbPath), before)).toBe(0);
  });
});
