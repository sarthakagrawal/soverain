/**
 * RED contract: the §6 recall sprint runner — the pinned evaluator that runs a
 * fixed query set BOTH ways (recall engine vs a scripted grep baseline) and
 * reports the fraction of queries answered by structure alone
 * (specs/contracts/recall-interfaces.rn §6; ADR-0031; the Track R plan,
 * plans/dogfooding-closure_20260828.rn §2).
 *
 * {<This suite is the design. It pins the `dogfood/rags@1` report shape, the
 * data-driven structure-alone judgement (`answeredBy` lives in the query set,
 * never in code), the grep baseline seam, and the optimal-sets ledger wiring.
 * Every test is RED against current main for want of
 * `packages/renown-recall/src/sprint.ts`. ^decision ^contract>}
 *
 * {<The judgement is honest by construction: a query is answered by structure
 * alone exactly when EVERY rag in its `answeredBy.rags` resolves in the
 * recall envelope AND at least one hit's span path is in `answeredBy.paths` —
 * the paths the originating search-debt record itself identified as the
 * answer. A resolved rag that hits only the debt record that coined it does
 * NOT count. ^decision ^honesty>}
 *
 * {<The runner may only report, never annotate (§6: the spine is
 * deterministic; tissue proposes adoptions elsewhere) — so the suite asserts
 * no corpus mutation beyond the ledger append the contract's increment 2
 * already owns. ^constraint ^spine>}
 */
import { describe, expect, test } from "bun:test";
import { cpSync, existsSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

// ─── Loading the not-yet-written implementation (house computed-specifier) ───

const SPRINT_SPECIFIER: string = new URL("../src/sprint.ts", import.meta.url).href;

interface AnsweredBy {
  readonly rags: readonly string[];
  readonly paths: readonly string[];
}

interface SprintQuery {
  readonly id: string;
  readonly query: string;
  readonly corpusRoot: string;
  readonly expectedRags: readonly string[];
  readonly grepBaseline: { readonly pattern: string; readonly paths: readonly string[] };
  readonly answeredBy: AnsweredBy;
}

interface PerQuery {
  readonly id: string;
  readonly structureAlone: boolean;
  readonly latencyMs: { readonly recall: number; readonly grep: number };
  readonly overlap: number;
}

interface SprintReport {
  readonly generatedAt: string;
  readonly schemaVersion: "dogfood/rags@1";
  readonly queries: number;
  readonly structureAloneFraction: number;
  readonly demotionBar: 0.8;
  readonly meanLatencyMs: { readonly recall: number; readonly grep: number };
  readonly perQuery: readonly PerQuery[];
}

interface SprintModule {
  loadQuerySet(path: string): readonly SprintQuery[];
  judgeStructureAlone(
    envelope: unknown,
    answeredBy: AnsweredBy,
  ): { ragsResolved: boolean; pathCovered: boolean; structureAlone: boolean };
  runGrep(
    pattern: string,
    paths: readonly string[],
    cwd: string,
  ): { paths: readonly string[]; latencyMs: number };
  runSprint(options: {
    readonly repoRoot: string;
    readonly queries: readonly SprintQuery[];
    readonly env: Readonly<Record<string, string | undefined>>;
    readonly now?: () => string;
    readonly ledger?: boolean;
  }): Promise<SprintReport>;
}

async function loadSprint(): Promise<SprintModule> {
  try {
    return (await import(SPRINT_SPECIFIER)) as unknown as SprintModule;
  } catch (error) {
    throw new Error(
      `the recall sprint runner is not implemented: ${SPRINT_SPECIFIER} ` +
        `(${error instanceof Error ? error.message : String(error)})`,
    );
  }
}

// ─── Fixtures ────────────────────────────────────────────────────────────────

const FIXTURE_CORPUS = fileURLToPath(new URL("./fixtures/corpus", import.meta.url));
const COMMITTED_QUERY_SET = fileURLToPath(new URL("../sprint/queries.json", import.meta.url));

/** A disposable repo-shaped root holding one corpus under `corpus/`. */
function stageRepo(): string {
  const root = mkdtempSync(join(tmpdir(), "recall-sprint-"));
  cpSync(FIXTURE_CORPUS, join(root, "corpus"), { recursive: true });
  return root;
}

const ANSWERABLE: SprintQuery = {
  id: "fx-answerable",
  query: "tideward",
  corpusRoot: "corpus",
  expectedRags: ["tideward"],
  grepBaseline: { pattern: "tideward", paths: ["corpus"] },
  // pipeline.rn writes ^tideward on its top sequence: rag resolves AND the
  // named answer path carries a hit.
  answeredBy: { rags: ["tideward"], paths: ["docs/pipeline.rn"] },
};

const UNANSWERABLE: SprintQuery = {
  id: "fx-unanswerable",
  query: "harborfog",
  corpusRoot: "corpus",
  expectedRags: ["harborfog"],
  grepBaseline: { pattern: "harborfog", paths: ["corpus"] },
  // "harborfog" is prose, never a rag: structure cannot answer, grep can.
  answeredBy: { rags: ["harborfog"], paths: ["docs/pipeline.rn"] },
};

function sprintEnv(): Record<string, string> {
  return { SOVERAIN_HOME: mkdtempSync(join(tmpdir(), "recall-sprint-home-")) };
}

// ─── The query set file ──────────────────────────────────────────────────────

describe("query set", () => {
  test("loadQuerySet round-trips a valid file and freezes the pinned shape", async () => {
    const sprint = await loadSprint();
    const root = mkdtempSync(join(tmpdir(), "recall-queries-"));
    const path = join(root, "queries.json");
    writeFileSync(path, JSON.stringify([ANSWERABLE, UNANSWERABLE]));
    const queries = sprint.loadQuerySet(path);
    expect(queries.length).toBe(2);
    expect(queries[0]).toEqual(ANSWERABLE);
  });

  test("loadQuerySet rejects a malformed entry loudly", async () => {
    const sprint = await loadSprint();
    const root = mkdtempSync(join(tmpdir(), "recall-queries-bad-"));
    const path = join(root, "queries.json");
    writeFileSync(path, JSON.stringify([{ id: "broken", query: "x" }]));
    expect(() => sprint.loadQuerySet(path)).toThrow();
  });

  test("the committed query set loads, is non-trivial, and its ids are unique", async () => {
    const sprint = await loadSprint();
    const queries = sprint.loadQuerySet(COMMITTED_QUERY_SET);
    // Seeded from the four search-debt records: every extractable query.
    expect(queries.length).toBeGreaterThanOrEqual(10);
    expect(new Set(queries.map((query) => query.id)).size).toBe(queries.length);
    for (const query of queries) {
      expect(query.answeredBy.rags.length).toBeGreaterThan(0);
      expect(query.answeredBy.paths.length).toBeGreaterThan(0);
      expect(query.grepBaseline.pattern.length).toBeGreaterThan(0);
    }
  });
});

// ─── The judgement (data, not code) ──────────────────────────────────────────

describe("structure-alone judgement", () => {
  const envelope = {
    ok: true,
    resolved: [
      { term: "tideward", rag: "tideward", resolution: "exact" },
      { term: "decision", rag: "decision", resolution: "exact" },
    ],
    hits: [
      {
        sequenceId: "docs/pipeline.rn#b0-93",
        span: { path: "docs/pipeline.rn" },
        why: [{ rag: "tideward", via: "written" }],
      },
      {
        sequenceId: "docs/other.rn#b0-50",
        span: { path: "docs/other.rn" },
        why: [{ rag: "decision", via: "written" }],
      },
    ],
  };

  test("resolved rag + covered path = structure alone", async () => {
    const sprint = await loadSprint();
    const verdict = sprint.judgeStructureAlone(envelope, {
      rags: ["tideward"],
      paths: ["docs/pipeline.rn"],
    });
    expect(verdict).toEqual({ ragsResolved: true, pathCovered: true, structureAlone: true });
  });

  test("an unresolved expected rag fails the judgement even when paths hit", async () => {
    const sprint = await loadSprint();
    const verdict = sprint.judgeStructureAlone(envelope, {
      rags: ["tideward", "saltmark"],
      paths: ["docs/pipeline.rn"],
    });
    expect(verdict.ragsResolved).toBe(false);
    expect(verdict.structureAlone).toBe(false);
  });

  test("a resolved rag whose hits miss every answer path fails the judgement", async () => {
    const sprint = await loadSprint();
    const verdict = sprint.judgeStructureAlone(envelope, {
      rags: ["tideward"],
      paths: ["docs/elsewhere.rn"],
    });
    expect(verdict.pathCovered).toBe(false);
    expect(verdict.structureAlone).toBe(false);
  });

  test("an answer-path hit that cites only an UNRELATED rag does not cover: the covering hit must cite an answeredBy rag", async () => {
    const sprint = await loadSprint();
    // docs/other.rn is hit — but only via ^decision, which is not the rag the
    // debt record said would answer. Structure did not answer this query.
    const verdict = sprint.judgeStructureAlone(envelope, {
      rags: ["tideward"],
      paths: ["docs/other.rn"],
    });
    expect(verdict.ragsResolved).toBe(true);
    expect(verdict.pathCovered).toBe(false);
    expect(verdict.structureAlone).toBe(false);
  });

  test("EVERY answeredBy rag must be carried by some answer-path hit: one facet answered is not the ask answered", async () => {
    const sprint = await loadSprint();
    // ^tideward is carried on an answer path, ^saltmark resolves (the debt
    // record coined it) but no answer-path hit cites it: the multi-facet ask
    // is NOT answered by structure alone.
    const withSaltmark = {
      ...envelope,
      resolved: [...envelope.resolved, { term: "saltmark", rag: "saltmark", resolution: "exact" }],
    };
    const verdict = sprint.judgeStructureAlone(withSaltmark, {
      rags: ["tideward", "saltmark"],
      paths: ["docs/pipeline.rn", "docs/other.rn"],
    });
    expect(verdict.ragsResolved).toBe(true);
    expect(verdict.pathCovered).toBe(false);
    expect(verdict.structureAlone).toBe(false);
  });
});

// ─── The grep baseline ───────────────────────────────────────────────────────

describe("grep baseline", () => {
  test("runGrep finds the files whose text says the word, with a measured latency", async () => {
    const sprint = await loadSprint();
    const repo = stageRepo();
    const outcome = sprint.runGrep("tideward", ["corpus"], repo);
    // pipeline.rn (rag + prose), nested.rn (rag), storage.rn (prose only).
    expect(outcome.paths.length).toBeGreaterThanOrEqual(3);
    expect(outcome.paths.some((path) => path.endsWith("docs/storage.rn"))).toBe(true);
    expect(outcome.latencyMs).toBeGreaterThanOrEqual(0);
  });

  test("zero matches is an answer, not an error", async () => {
    const sprint = await loadSprint();
    const repo = stageRepo();
    const outcome = sprint.runGrep("no-such-word-anywhere-xyzzy", ["corpus"], repo);
    expect(outcome.paths).toEqual([]);
  });
});

// ─── The sprint run ──────────────────────────────────────────────────────────

describe("runSprint", () => {
  test("emits the pinned dogfood/rags@1 report over both queries", async () => {
    const sprint = await loadSprint();
    const repo = stageRepo();
    const report = await sprint.runSprint({
      repoRoot: repo,
      queries: [ANSWERABLE, UNANSWERABLE],
      env: sprintEnv(),
      now: () => "2026-08-28T00:00:00Z",
    });

    expect(Object.keys(report).sort()).toEqual([
      "demotionBar",
      "generatedAt",
      "indexBuildMs",
      "meanLatencyMs",
      "perQuery",
      "queries",
      "schemaVersion",
      "structureAloneFraction",
    ]);
    // The one-time index build is reported apart from per-query lookup latency.
    expect(typeof report.indexBuildMs).toBe("number");
    expect(report.indexBuildMs).toBeGreaterThanOrEqual(0);
    expect(report.schemaVersion).toBe("dogfood/rags@1");
    expect(report.generatedAt).toBe("2026-08-28T00:00:00Z");
    expect(report.queries).toBe(2);
    expect(report.demotionBar).toBe(0.8);
    // Exactly one of the two is answerable by structure.
    expect(report.structureAloneFraction).toBe(0.5);

    expect(report.perQuery.map((entry) => entry.id)).toEqual(["fx-answerable", "fx-unanswerable"]);
    const [answered, unanswered] = report.perQuery;
    expect(answered!.structureAlone).toBe(true);
    expect(unanswered!.structureAlone).toBe(false);
    for (const entry of report.perQuery) {
      expect(Object.keys(entry).sort()).toEqual(["id", "latencyMs", "overlap", "structureAlone"]);
      expect(entry.latencyMs.recall).toBeGreaterThanOrEqual(0);
      expect(entry.latencyMs.grep).toBeGreaterThanOrEqual(0);
      expect(entry.overlap).toBeGreaterThanOrEqual(0);
      expect(entry.overlap).toBeLessThanOrEqual(1);
    }
    expect(report.meanLatencyMs.recall).toBeGreaterThanOrEqual(0);
    expect(report.meanLatencyMs.grep).toBeGreaterThanOrEqual(0);

    // Overlap is real: recall's answer set and grep's share docs/pipeline.rn
    // for the answerable query but grep also matches prose-only storage.rn,
    // so the sets differ and the Jaccard overlap sits strictly inside (0, 1).
    expect(answered!.overlap).toBeGreaterThan(0);
    expect(answered!.overlap).toBeLessThan(1);
    // The unanswerable query has zero recall hits and nonzero grep hits.
    expect(unanswered!.overlap).toBe(0);
  });

  test("wires recordAnalysis: each run appends one unjudged record per query to the corpus ledger", async () => {
    const sprint = await loadSprint();
    const repo = stageRepo();
    const ledgerPath = join(repo, "corpus", ".renown", "analysis", "optimal-sets.jsonl");
    expect(existsSync(ledgerPath)).toBe(false);

    await sprint.runSprint({
      repoRoot: repo,
      queries: [ANSWERABLE, UNANSWERABLE],
      env: sprintEnv(),
      ledger: true,
    });

    const lines = readFileSync(ledgerPath, "utf8").trimEnd().split("\n");
    expect(lines.length).toBe(2);
    for (const line of lines) {
      const record = JSON.parse(line) as {
        query: string;
        optimal: null;
        judge: null;
        reason: string;
      };
      expect(record.optimal).toBeNull();
      expect(record.judge).toBeNull();
      expect(typeof record.reason).toBe("string");
      expect(record.reason.length).toBeGreaterThan(0);
    }
    expect(JSON.parse(lines[0]!).query).toBe("tideward");
  });

  test("ledger off by default: a plain run leaves the corpus untouched", async () => {
    const sprint = await loadSprint();
    const repo = stageRepo();
    await sprint.runSprint({
      repoRoot: repo,
      queries: [ANSWERABLE],
      env: sprintEnv(),
    });
    expect(existsSync(join(repo, "corpus", ".renown"))).toBe(false);
  });
});
