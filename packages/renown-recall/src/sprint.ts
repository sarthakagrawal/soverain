/**
 * `@soverain/renown-recall` — the §6 recall sprint: a pinned evaluator that
 * runs a fixed query set BOTH ways (the recall engine and a scripted grep
 * baseline) and reports one number, the fraction of queries answered by
 * structure alone (specs/contracts/recall-interfaces.rn §6; ADR-0031;
 * plans/dogfooding-closure_20260828.rn Track R).
 *
 * {<Standalone runner, not `sprint-core`: sprint-core's spine is an
 * LLM-judged manifest/spawner chain (judge fixtures, proposals, run store),
 * while this evaluator is fully deterministic — two tool invocations and a
 * data-driven boolean per query. Reusing sprint-core would import a judgment
 * seam this design forbids. ^decision ^rationale>}
 *
 * {<The structure-alone judgement is DATA, not code: each query carries its
 * own `answeredBy` — the rags that must resolve and the answer paths (the
 * spans the originating search-debt record identified) that a hit must
 * cover. The runner computes the boolean; the criterion lives in
 * sprint/queries.json where it can be reviewed and amended without touching
 * this module. ^decision ^honesty>}
 *
 * {<The spine may only report, never annotate (§6): the runner writes the
 * report file and the increment-2 optimal-sets ledger (an explicit
 * `recordAnalysis` seam, opt-in via `ledger`), and mutates nothing else in
 * any corpus. Ledger records are honest unjudged records — `optimal: null`
 * with a reason — because no optimal-set judge sits in this loop.
 * ^constraint ^spine>}
 *
 * {<Latency honesty (corrected): the recall figure times ONLY the warm lookup;
 * each corpus is indexed once up front and that one-time cost is reported apart
 * as `indexBuildMs`. The earlier version timed `indexCorpus` (incremental,
 * digest-driven) PLUS the engine — the price an agent actually pays per
 * query on a warm home — and the grep figure times the subprocess wall
 * clock. A cold first index is the run's cost, and shows up in whichever
 * query pays it, exactly as it would for an agent. ^decision ^measurement>}
 *
 * {<The baseline prefers `rg` when it is on PATH and falls back to BSD
 * `grep -rEl` (with node_modules/dist/.git pruned) — the same fallback an
 * agent in this repo reaches for; exit status 1 is "no matches", an answer,
 * never an error. ^decision ^fallback>}
 *
 * {<ADR-0031 §3, corrected: the ratchet is met when the structure-alone
 * fraction is RISING, not when it clears an invented bar — no document ever
 * ratified `demotionBar: 0.8`, so it is deleted rather than kept alongside
 * the trend. `trend` is computed over `fleet/reports/dogfood/rags-history.jsonl`
 * (one appended line per run, oldest first); fewer than two data points is
 * reported as `insufficient-history`, honestly, never guessed at.
 * ^decision ^ratchet-fix>}
 *
 * {<The structure-alone judgement gained a second, falsifiable leg (Track R
 * plan §2, R2): each query's `expectedSpans` are concrete files adjudicated
 * BY HAND from the originating search-debt record's own
 * spans-that-should-carry-them field — never guessed from a bare directory
 * mention, and always corpus-relative (matching `answeredBy.paths` and
 * `hit.span.path`) so a corpusRoot-scoped query (harkd-wall-w4, rooted at
 * "plans") never lists a span the query could never reach. A query counts
 * structureAlone only when the existing answeredBy judgement passes AND at
 * least one expectedSpans path is among recall's returned hit paths; when
 * EVERY expectedSpans path is absent from the corpus on disk (some debt
 * records name spans that are excluded writ-redesign debris here, e.g.
 * writ_redesign.rn, adr/0039, adr/0040), the corpus cannot fairly judge the
 * query either way and the honest status is `expected-spans-absent` — not
 * structure-alone, and not silently dropped. ^decision ^falsifiable>}
 *
 * {<Per-query `overlap` (vs the grep baseline) is a DIAGNOSTIC field only and
 * plays no role in any judgement above: the baselines are fresh authorship
 * no debt record vouched for, so near-zero overlap on a PASSING query
 * measures divergence from grep, not failure. ^decision ^diagnostic-only>}
 */
import { createHash } from "node:crypto";
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";

import { indexCorpus } from "../../renown-index/src/indexer.ts";
import { openIndex, type IndexHandle } from "../../renown-index/src/schema.ts";
import { recordAnalysis } from "./ledger.ts";
import { recall, type RecallEnvelope } from "./recall.ts";

// ─── The query set (sprint/queries.json) ─────────────────────────────────────

export interface AnsweredBy {
  /** Every one of these must resolve in the envelope. */
  readonly rags: readonly string[];
  /** At least one hit's span path (corpus-relative) must be one of these. */
  readonly paths: readonly string[];
}

export interface SprintQuery {
  readonly id: string;
  readonly query: string;
  /** Corpus root, relative to the repo root ("." for the repo itself). */
  readonly corpusRoot: string;
  /** The rags the originating debt record said would answer. */
  readonly expectedRags: readonly string[];
  /** The scripted fallback the debt record's grep actually won with. */
  readonly grepBaseline: { readonly pattern: string; readonly paths: readonly string[] };
  readonly answeredBy: AnsweredBy;
  /**
   * {<The falsifiable gate (Track R plan §2, R2): concrete files adjudicated
   * BY HAND from the originating search-debt record's own
   * spans-that-should-carry-them field. Corpus-relative, matching
   * `answeredBy.paths` — a path outside this query's own `corpusRoot` is
   * never adjudicated in, since recall could never return a hit there. A
   * bare directory mention in a debt record (no filename, no "package
   * boundary" convention to lean on) is never guessed into one; where the
   * SAME debt-record corpus uses "package boundary" to mean a package's
   * `src/index.ts` (e.g. "packages/writ-core/src/index.ts package
   * boundary"), that convention is applied consistently elsewhere (e.g.
   * "packages/renown-core and packages/renown-index package boundaries").
   * ^decision ^adjudication>}
   */
  readonly expectedSpans: readonly string[];
}

function isStringArray(value: unknown): value is readonly string[] {
  return Array.isArray(value) && value.every((entry) => typeof entry === "string");
}

function validateQuery(value: unknown, ordinal: number): SprintQuery {
  const raw = value as Record<string, unknown>;
  const fail = (message: string): never => {
    throw new Error(`sprint query #${ordinal}: ${message}`);
  };
  if (typeof raw !== "object" || raw === null) fail("not an object");
  if (typeof raw["id"] !== "string" || raw["id"].length === 0) fail("missing id");
  if (typeof raw["query"] !== "string" || raw["query"].length === 0) fail("missing query");
  if (typeof raw["corpusRoot"] !== "string" || raw["corpusRoot"].length === 0) {
    fail("missing corpusRoot");
  }
  if (!isStringArray(raw["expectedRags"])) fail("expectedRags must be a string array");
  const grep = raw["grepBaseline"] as Record<string, unknown> | undefined;
  if (
    grep === undefined ||
    grep === null ||
    typeof grep !== "object" ||
    typeof grep["pattern"] !== "string" ||
    grep["pattern"].length === 0 ||
    !isStringArray(grep["paths"])
  ) {
    fail("grepBaseline must carry {pattern, paths}");
  }
  const answeredBy = raw["answeredBy"] as Record<string, unknown> | undefined;
  if (
    answeredBy === undefined ||
    answeredBy === null ||
    typeof answeredBy !== "object" ||
    !isStringArray(answeredBy["rags"]) ||
    !isStringArray(answeredBy["paths"]) ||
    answeredBy["rags"].length === 0 ||
    answeredBy["paths"].length === 0
  ) {
    fail("answeredBy must carry non-empty {rags, paths}");
  }
  if (!isStringArray(raw["expectedSpans"]) || raw["expectedSpans"].length === 0) {
    fail("expectedSpans must be a non-empty string array");
  }
  return value as SprintQuery;
}

export function loadQuerySet(path: string): readonly SprintQuery[] {
  const parsed: unknown = JSON.parse(readFileSync(path, "utf8"));
  if (!Array.isArray(parsed)) throw new Error(`sprint query set ${path}: not an array`);
  return parsed.map((entry, ordinal) => validateQuery(entry, ordinal));
}

// ─── The judgement ───────────────────────────────────────────────────────────

export interface StructureVerdict {
  readonly ragsResolved: boolean;
  readonly pathCovered: boolean;
  readonly structureAlone: boolean;
}

/**
 * {<Both legs required: every `answeredBy` rag resolved AND every one of
 * them carried by (cited in the `why` of) at least one hit on an answer
 * path. A hit reached only through an unrelated rag does not cover; one
 * answered facet of a multi-facet ask does not answer the ask; and a rag
 * that resolves only because the debt record itself coined it fails the
 * path leg — the debt record is never its own answer. ^invariant ^honesty>}
 */
export function judgeStructureAlone(envelope: unknown, answeredBy: AnsweredBy): StructureVerdict {
  const view = envelope as {
    readonly resolved?: readonly { readonly rag: string }[];
    readonly hits?: readonly {
      readonly span: { readonly path: string };
      readonly why?: readonly { readonly rag: string }[];
    }[];
  };
  const resolvedRags = new Set((view.resolved ?? []).map((entry) => entry.rag));
  const ragsResolved = answeredBy.rags.every((rag) => resolvedRags.has(rag));
  const answerPaths = new Set(answeredBy.paths);
  const carried = new Set<string>();
  for (const hit of view.hits ?? []) {
    if (!answerPaths.has(hit.span.path)) continue;
    for (const why of hit.why ?? []) carried.add(why.rag);
  }
  const pathCovered = answeredBy.rags.every((rag) => carried.has(rag));
  return { ragsResolved, pathCovered, structureAlone: ragsResolved && pathCovered };
}

// ─── The falsifiable expectedSpans gate (Track R plan §2, R2) ───────────────

export type QueryStatus = "structure-alone" | "not-structure-alone" | "expected-spans-absent";

export interface SpansVerdict {
  readonly status: QueryStatus;
  readonly structureAlone: boolean;
}

/**
 * {<A second, independent leg on top of `judgeStructureAlone`: a query counts
 * structureAlone only when the base verdict passes AND at least one of its
 * adjudicated `expectedSpans` is among recall's returned hit paths ("member
 * sources", in ledger.ts's own vocabulary — the source path of a returned
 * hit). `presentExpectedSpans` is the subset that exists in the corpus ON
 * DISK, computed by the caller (a filesystem fact, not a recall outcome) —
 * when that subset is empty, the corpus cannot fairly judge the query in
 * either direction, so the status is `expected-spans-absent` and it counts
 * NOT structure-alone, honesty over a favorable score. ^decision ^honesty>}
 */
export function judgeExpectedSpans(
  base: StructureVerdict,
  presentExpectedSpans: ReadonlySet<string>,
  hitPaths: ReadonlySet<string>,
): SpansVerdict {
  if (presentExpectedSpans.size === 0) {
    return { status: "expected-spans-absent", structureAlone: false };
  }
  let covered = false;
  for (const path of presentExpectedSpans) {
    if (hitPaths.has(path)) {
      covered = true;
      break;
    }
  }
  const structureAlone = base.structureAlone && covered;
  return { status: structureAlone ? "structure-alone" : "not-structure-alone", structureAlone };
}

// ─── The trend (ADR-0031 §3: rising, not high — never an invented bar) ──────

export type TrendDirection = "rising" | "falling" | "flat" | "insufficient-history";

export interface Trend {
  readonly direction: TrendDirection;
  readonly lastValues: readonly number[];
}

/**
 * {<Sub-L6 default, recorded rather than asked: a 5-run window bounds how far
 * back "direction over available runs" looks, so one early outlier run does
 * not permanently anchor the comparison as the history grows long. Fewer
 * than 2 points in the window (including the run just computed) is honestly
 * `insufficient-history`, never guessed at. ^decision ^default>}
 */
const TREND_WINDOW = 5;

export function computeTrend(fractionsOldestFirst: readonly number[]): Trend {
  const window = fractionsOldestFirst.slice(-TREND_WINDOW);
  if (window.length < 2) return { direction: "insufficient-history", lastValues: window };
  const first = window[0]!;
  const last = window[window.length - 1]!;
  const direction: TrendDirection = last > first ? "rising" : last < first ? "falling" : "flat";
  return { direction, lastValues: window };
}

// ─── The history series (fleet/reports/dogfood/rags-history.jsonl) ─────────

export interface HistoryPerQuery {
  readonly id: string;
  readonly structureAlone: boolean;
  readonly status: QueryStatus;
}

export interface HistoryEntry {
  readonly generatedAt: string;
  readonly corpusDigest?: string;
  readonly structureAloneFraction: number;
  readonly queryCount: number;
  readonly perQuery: readonly HistoryPerQuery[];
}

export function readHistory(path: string): readonly HistoryEntry[] {
  let content: string;
  try {
    content = readFileSync(path, "utf8");
  } catch {
    return [];
  }
  return content
    .split("\n")
    .filter((line) => line.length > 0)
    .map((line) => JSON.parse(line) as HistoryEntry);
}

export function appendHistoryLine(path: string, entry: HistoryEntry): void {
  mkdirSync(dirname(path), { recursive: true });
  appendFileSync(path, `${JSON.stringify(entry)}\n`);
}

/**
 * {<corpusDigest "if cheap": every corpus this run touches is already
 * indexed by the caller's loop, so a digest over already-fetched (path,
 * content_sha256) rows costs one additional SELECT per corpus — no new I/O,
 * no re-indexing. That is cheap ALWAYS for this design, so the caller
 * includes it whenever at least one corpus was indexed. Multiple corpus
 * roots (the committed query set indexes both "." and "plans") combine into
 * one digest, root-sorted for determinism, so the field stays singular and
 * reproducible regardless of query-set corpus shape. Deliberately a small
 * duplicate of ledger.ts's private `corpusDigest` rather than an import from
 * it: exporting from ledger.ts is a separate ceremony this track does not
 * own. ^decision ^cheap>}
 */
function computeCorpusDigest(handle: IndexHandle, canonicalRoots: readonly string[]): string {
  const hash = createHash("sha256");
  for (const canonicalRoot of [...canonicalRoots].sort()) {
    const row = handle.db.prepare("SELECT corpus_id FROM corpora WHERE root = ?").get(canonicalRoot);
    if (row === undefined) throw new Error(`corpus root is not indexed: ${canonicalRoot}`);
    const corpusId = Number((row as Record<string, unknown>)["corpus_id"]);
    hash.update(canonicalRoot);
    hash.update("\u0000");
    for (const documentRow of handle.db
      .prepare("SELECT path, content_sha256 FROM documents WHERE corpus_id = ? ORDER BY path")
      .all(corpusId)) {
      const record = documentRow as Record<string, unknown>;
      hash.update(String(record["path"]));
      hash.update("\u0000");
      hash.update(String(record["content_sha256"]));
      hash.update("\u0000");
    }
  }
  return hash.digest("hex");
}

// ─── The grep baseline ───────────────────────────────────────────────────────

export interface GrepOutcome {
  readonly paths: readonly string[];
  readonly latencyMs: number;
}

function grepCommand(pattern: string, paths: readonly string[]): readonly string[] {
  const rg = Bun.which("rg");
  if (rg !== null) {
    return [rg, "--files-with-matches", "--no-messages", "-e", pattern, ...paths];
  }
  return [
    "grep",
    "-rEl",
    "--exclude-dir=node_modules",
    "--exclude-dir=dist",
    "--exclude-dir=.git",
    "--exclude-dir=.worktrees",
    "-e",
    pattern,
    ...paths,
  ];
}

export function runGrep(pattern: string, paths: readonly string[], cwd: string): GrepOutcome {
  const started = performance.now();
  // {<A grepBaseline path can legitimately be absent from THIS corpus — the
  // same writ-redesign debris some queries' expectedSpans also name (§R2):
  // a query's grepBaseline was authored against the debt record's ORIGINAL
  // checkout, not this one. Both rg and BSD grep hard-error on a missing
  // path ARGUMENT (BSD: exit 2, "No such file or directory") rather than
  // reporting "no matches", so an excluded path would otherwise fail the
  // whole baseline instead of the honest empty answer it deserves — the
  // same honesty rule this track applies to an absent expectedSpans path.
  // Filtered to nothing: the answer is "no matches", not "no command to run".
  // ^decision ^honesty>}
  const reachable = paths.filter((path) => existsSync(join(cwd, path)));
  if (reachable.length === 0) {
    return { paths: [], latencyMs: performance.now() - started };
  }
  const outcome = Bun.spawnSync({
    cmd: [...grepCommand(pattern, reachable)],
    cwd,
    stdout: "pipe",
    stderr: "pipe",
  });
  const latencyMs = performance.now() - started;
  // Exit 1 is "no matches" for both tools — an answer. Anything above is a
  // real failure and must not masquerade as an empty result.
  if (outcome.exitCode > 1) {
    throw new Error(
      `grep baseline failed (exit ${outcome.exitCode}): ${outcome.stderr.toString()}`,
    );
  }
  const found = outcome.stdout
    .toString()
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line.length > 0)
    .sort();
  return { paths: found, latencyMs };
}

// ─── The report (dogfood/rags@1, pinned by the Track R plan) ─────────────────

export interface PerQueryReport {
  readonly id: string;
  readonly structureAlone: boolean;
  /** The falsifiable gate's verdict (`judgeExpectedSpans`), not just the base judgement's. */
  readonly status: QueryStatus;
  readonly latencyMs: { readonly recall: number; readonly grep: number };
  /**
   * {<Jaccard overlap of the two answer sets, in repo-root-relative paths —
   * DIAGNOSTIC ONLY, no role in `structureAlone`/`status` above. The
   * baselines are fresh authorship no debt record vouched for, so near-zero
   * overlap on a PASSING query measures divergence from grep, not failure.
   * ^decision ^diagnostic-only>}
   */
  readonly overlap: number;
}

export interface SprintReport {
  readonly generatedAt: string;
  readonly schemaVersion: "dogfood/rags@1";
  readonly queries: number;
  readonly structureAloneFraction: number;
  /**
   * {<ADR-0031 §3: the ratchet is met when this fraction is RISING over the
   * history series, never when it clears a bar — no `demotionBar` here by
   * design. ^decision ^ratchet-fix>}
   */
  readonly trend: Trend;
  /**
   * Per-query LOOKUP latency only. The index is built once per distinct corpus
   * BEFORE the loop and that one-time cost is reported separately as
   * `indexBuildMs` — timing the build into every query (a fresh cold index per
   * corpus) is what made recall look ~10× slower than grep; that is amortized
   * infrastructure, not query cost. A warm posting-list lookup is near-flat in
   * corpus size while grep scans every file, so recall overtakes grep as the
   * corpus grows.
   */
  readonly meanLatencyMs: { readonly recall: number; readonly grep: number };
  /** One-time index build cost, summed over the distinct corpora touched. */
  readonly indexBuildMs: number;
  readonly perQuery: readonly PerQueryReport[];
}

export interface RunSprintOptions {
  readonly repoRoot: string;
  readonly queries: readonly SprintQuery[];
  readonly env: Readonly<Record<string, string | undefined>>;
  readonly now?: () => string;
  /** Opt-in: append one unjudged optimal-sets ledger record per query. */
  readonly ledger?: boolean;
  /**
   * {<When provided, `runSprint` reads any prior lines (the file may not
   * exist yet), folds this run's fraction into the trend window, and appends
   * this run's line — each run is the one place that both knows the new
   * fraction and owns writing it. Omitted (as most unit tests do): the trend
   * is computed from this run alone, honestly `insufficient-history`, and
   * nothing touches disk. ^decision ^history>}
   */
  readonly historyPath?: string;
}

function jaccard(left: ReadonlySet<string>, right: ReadonlySet<string>): number {
  if (left.size === 0 && right.size === 0) return 1;
  let intersection = 0;
  for (const member of left) if (right.has(member)) intersection += 1;
  const union = left.size + right.size - intersection;
  return union === 0 ? 1 : intersection / union;
}

function round(value: number): number {
  return Math.round(value * 1000) / 1000;
}

/** Repo-root-relative form of a corpus-relative hit path. */
function rootRelative(corpusRoot: string, path: string): string {
  return corpusRoot === "." ? path : join(corpusRoot, path);
}

export async function runSprint(options: RunSprintOptions): Promise<SprintReport> {
  const now = options.now ?? (() => new Date().toISOString().replace(/\.\d{3}Z$/, "Z"));
  const generatedAt = now();
  const handle: IndexHandle = openIndex({ env: options.env });
  const perQuery: PerQueryReport[] = [];
  const historyPerQuery: HistoryPerQuery[] = [];
  let answered = 0;
  let recallTotal = 0;
  let grepTotal = 0;
  let indexBuildMs = 0;
  let corpusDigest: string | undefined;

  try {
    // {<Build each distinct corpus's index ONCE, up front, and record the total
    // build time as amortized infrastructure — never folded into a query's
    // latency. This is what a real retrieval deployment does: index on change,
    // query many times cheaply. The map from a query's declared corpusRoot to
    // the indexer's canonical corpusRoot is reused per query. ^decision ^measurement>}
    const canonicalRoot = new Map<string, string>();
    for (const corpusRoot of new Set(options.queries.map((q) => q.corpusRoot))) {
      const corpusDir = resolve(options.repoRoot, corpusRoot);
      const buildStarted = performance.now();
      const indexed = indexCorpus(handle, corpusDir, options.env);
      indexBuildMs += performance.now() - buildStarted;
      if (!indexed.ok) {
        throw new Error(
          `sprint corpus ${corpusRoot} did not index: ${JSON.stringify(indexed.errors)}`,
        );
      }
      canonicalRoot.set(corpusRoot, indexed.report.corpusRoot);
    }

    if (canonicalRoot.size > 0) {
      corpusDigest = computeCorpusDigest(handle, [...canonicalRoot.values()]);
    }

    for (const query of options.queries) {
      const corpusRoot = canonicalRoot.get(query.corpusRoot)!;

      // Recall leg: the LOOKUP only, against the already-built warm index.
      const recallStarted = performance.now();
      const envelope: RecallEnvelope = recall(handle, corpusRoot, query.query);
      const recallMs = performance.now() - recallStarted;

      // Grep leg: the scripted fallback, from the repo root.
      const grep = runGrep(query.grepBaseline.pattern, query.grepBaseline.paths, options.repoRoot);

      const baseVerdict = judgeStructureAlone(envelope, query.answeredBy);
      const hitPaths = new Set(envelope.hits.map((hit) => hit.span.path));
      // "Absent from this corpus" is a filesystem fact, checked once per
      // query against the already-resolved canonical corpus root — never a
      // recall outcome (see judgeExpectedSpans's header).
      const presentExpectedSpans = new Set(
        query.expectedSpans.filter((path) => existsSync(join(corpusRoot, path))),
      );
      const spansVerdict = judgeExpectedSpans(baseVerdict, presentExpectedSpans, hitPaths);

      const recallPaths = new Set(
        envelope.hits.map((hit) => rootRelative(query.corpusRoot, hit.span.path)),
      );
      const grepPaths = new Set(grep.paths);

      if (options.ledger === true) {
        recordAnalysis(handle, corpusRoot, {
          envelope,
          judgement: {
            optimal: null,
            reason:
              `recall sprint ${query.id}: automated dual-path run ` +
              `(structureAlone=${spansVerdict.structureAlone}, status=${spansVerdict.status}); ` +
              `no optimal-set judge in the loop`,
          },
          timestamp: generatedAt,
        });
      }

      if (spansVerdict.structureAlone) answered += 1;
      recallTotal += recallMs;
      grepTotal += grep.latencyMs;
      perQuery.push({
        id: query.id,
        structureAlone: spansVerdict.structureAlone,
        status: spansVerdict.status,
        latencyMs: { recall: round(recallMs), grep: round(grep.latencyMs) },
        overlap: round(jaccard(recallPaths, grepPaths)),
      });
      historyPerQuery.push({
        id: query.id,
        structureAlone: spansVerdict.structureAlone,
        status: spansVerdict.status,
      });
    }
  } finally {
    handle.close();
  }

  const count = options.queries.length;
  const structureAloneFraction = count === 0 ? 0 : round(answered / count);

  // {<The trend folds THIS run into the prior series before it is reported —
  // the just-computed fraction is itself a data point in "available runs",
  // never a look-ahead. No historyPath (most unit tests): the series is just
  // this one run, honestly insufficient-history. ^decision ^ratchet-fix>}
  const priorFractions =
    options.historyPath !== undefined && existsSync(options.historyPath)
      ? readHistory(options.historyPath).map((entry) => entry.structureAloneFraction)
      : [];
  const trend = computeTrend([...priorFractions, structureAloneFraction]);

  if (options.historyPath !== undefined) {
    appendHistoryLine(options.historyPath, {
      generatedAt,
      ...(corpusDigest !== undefined ? { corpusDigest } : {}),
      structureAloneFraction,
      queryCount: count,
      perQuery: historyPerQuery,
    });
  }

  return {
    generatedAt,
    schemaVersion: "dogfood/rags@1",
    queries: count,
    structureAloneFraction,
    trend,
    meanLatencyMs: {
      recall: count === 0 ? 0 : round(recallTotal / count),
      grep: count === 0 ? 0 : round(grepTotal / count),
    },
    indexBuildMs: round(indexBuildMs),
    perQuery,
  };
}

export function writeReport(path: string, report: SprintReport): void {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, `${JSON.stringify(report, null, 2)}\n`);
}

// ─── Standalone entry (`bun run sprint:recall`) ──────────────────────────────

const DEFAULT_QUERY_SET = new URL("../sprint/queries.json", import.meta.url).pathname;
const DEFAULT_REPORT = "fleet/reports/dogfood/rags.json";
const DEFAULT_HISTORY = "fleet/reports/dogfood/rags-history.jsonl";

if (import.meta.main) {
  const repoRoot = resolve(dirname(DEFAULT_QUERY_SET), "../../..");
  const queries = loadQuerySet(DEFAULT_QUERY_SET);
  runSprint({
    repoRoot,
    queries,
    env: process.env,
    ledger: true,
    historyPath: join(repoRoot, DEFAULT_HISTORY),
  }).then(
    (report) => {
      const reportPath = join(repoRoot, DEFAULT_REPORT);
      writeReport(reportPath, report);
      process.stdout.write(
        `${report.queries} queries; structure alone ${report.structureAloneFraction} ` +
          `(trend ${report.trend.direction}, last ${JSON.stringify(report.trend.lastValues)}); ` +
          `mean latency recall ${report.meanLatencyMs.recall}ms vs grep ${report.meanLatencyMs.grep}ms; ` +
          `report ${reportPath}\n`,
      );
      process.exitCode = 0;
    },
    (error: unknown) => {
      process.stderr.write(
        `recall sprint: ${error instanceof Error ? error.message : String(error)}\n`,
      );
      process.exitCode = 2;
    },
  );
}
