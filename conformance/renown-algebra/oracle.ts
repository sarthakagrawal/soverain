/**
 * `@soverain/conformance` — the algebra stream's dual-engine oracle checker
 * module, driven by the pre-committed `./oracle.test.ts`.
 *
 * Contract: specs/contracts/r2-interfaces.rn §6.2.1 (the six checker
 * obligations), §1.4 (what the differ compares: raw sets, post-frontier
 * matches, per-leaf contribution multisets), §7.5 (native ≡ oracle is the
 * wave's theorem). Also specs/contracts/r1-interfaces.rn §2.5 (`renown
 * export`, the `renown-dataset/1` schema the oracle reads).
 *
 * Every checker returns `null` when its pin holds and a human-readable
 * counterexample string otherwise (the M1 `propositions.ts` convention,
 * followed by every conformance checker file in this repo —
 * `conformance/renown-index/dataset-and-verbs.ts` is the closest R1
 * precedent this module mirrors).
 *
 * `openAlgebraCorpora()` indexes two hermetic corpora into temp
 * `SOVERAIN_HOME`s: the m2 §6.7 query corpus (`worked-example.rn`,
 * `modifiers.rn`, the RN006-violating `violations.rn`) and a small
 * registry@2-based corpus exercising the r1 §1 widened registry shape
 * (`evidence`/`peak-signal`/`outcome` dimensions, pool policies, entities).
 * Both are exported via the library `exportDataset` (the same call
 * `packages/renown-algebra/test/sql-oracle.test.ts` already uses) to produce
 * a `dataset.db` the SQL oracle (`evaluateOnDataset`) reads. Everything is
 * closed by `Session.close()`; nothing here touches `~/.renown` or the
 * development repo.
 */
import { spawnSync } from "node:child_process";
import {
  cpSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import {
  openIndex,
  indexCorpus,
  exportDataset,
  queryWritten,
  queryScope,
  parseSelector,
  type IndexHandle,
} from "../../packages/renown-index/src/index.ts";
import { openDatabase, type SqliteDatabase } from "../../packages/soverain-sqlite/src/index.ts";
import {
  parseInfix,
  validateAst,
  evaluate,
  evaluateOnDataset,
  classifyFragment,
  type Fragment,
  type AlgebraAst,
} from "../../packages/renown-algebra/src/index.ts";
import { QUERY_CORPUS_DIR, QUERY_EXPECTED } from "../fixtures-m2.ts";

const REGISTRY_V2_FIXTURE = new URL("../fixtures/renown/registry-v2.json", import.meta.url);
const SEEDS_URL = new URL("../fixtures/renown-algebra/expr-seeds.json", import.meta.url);
const GOLDEN_URL = new URL("../fixtures/renown-algebra/oracle-expected.json", import.meta.url);
const GOLDEN_PATH = fileURLToPath(GOLDEN_URL);
const ROUTER = fileURLToPath(new URL("../../packages/renown-index/src/cli.ts", import.meta.url));

// ─── §6.2.1 the session: two hermetic corpora, indexed + exported ───────────

interface CorpusSet {
  readonly root: string;
  readonly home: string;
  readonly dbPath: string;
  readonly handle: IndexHandle;
  readonly datasetDb: SqliteDatabase;
}

export interface AlgebraDocument {
  readonly path: string;
  readonly status: string;
}

export interface AlgebraCorpora {
  readonly queryRoot: string;
  readonly registryV2Root: string;
  readonly query: CorpusSet;
  readonly registryV2: CorpusSet;
  documents(): readonly AlgebraDocument[];
  close(): void;
}

/** A small registry@2-based document exercising `evidence`/`peak-signal`/`outcome`. */
const REGISTRY_V2_DOCUMENT =
  "{<A trial produced ^evidence[3] with a peak of ^peak_signal[80]>}\n\n" +
  "{<A second trial saw an outcome of ^outcome{1,2} and more ^evidence[7]>}\n\n" +
  "{<Further evidence spanned a range ^evidence(2,5)>}\n";

function mkBase(prefix: string): string {
  return mkdtempSync(join(realpathSync(tmpdir()), prefix));
}

function buildCorpusSet(root: string, home: string, dbPath: string, outDir: string): CorpusSet {
  mkdirSync(home, { recursive: true });
  const env = { SOVERAIN_HOME: home };
  const handle = openIndex({ db: dbPath, env });
  const indexed = indexCorpus(handle, root, env);
  if (!indexed.ok) {
    throw new Error(`openAlgebraCorpora: failed to index ${root}: ${JSON.stringify(indexed.errors)}`);
  }
  const realRoot = indexed.report.corpusRoot;
  const exported = exportDataset(handle, realRoot, { out: outDir, formats: ["sqlite"] });
  if (!exported.ok) {
    throw new Error(`openAlgebraCorpora: failed to export ${root}: ${JSON.stringify(exported.errors)}`);
  }
  const datasetDb = openDatabase(join(outDir, "dataset.db"), { readonly: true });
  return { root: realRoot, home, dbPath, handle, datasetDb };
}

function documentsOf(corpus: CorpusSet): readonly AlgebraDocument[] {
  const row = corpus.handle.db.prepare("SELECT corpus_id FROM corpora WHERE root = ?").get(corpus.root);
  if (row === undefined) return [];
  const corpusId = Number((row as Record<string, unknown>)["corpus_id"]);
  return corpus.handle.db
    .prepare("SELECT path, status FROM documents WHERE corpus_id = ? ORDER BY path")
    .all(corpusId)
    .map((r: unknown) => {
      const record = r as Record<string, unknown>;
      return { path: String(record["path"]), status: String(record["status"]) };
    });
}

/**
 * §6.2.1: indexes the m2 query corpus and a registry@2-based corpus into two
 * temp `SOVERAIN_HOME`s, exports each with the library `exportDataset` (the
 * same call the CLI's `renown export` makes), and returns a session exposing
 * both roots plus the merged document set.
 */
export function openAlgebraCorpora(): AlgebraCorpora {
  const base = mkBase("soverain-ra-oracle-");
  try {
    const queryRootDir = join(base, "query-corpus");
    cpSync(fileURLToPath(QUERY_CORPUS_DIR), queryRootDir, { recursive: true });
    const query = buildCorpusSet(
      queryRootDir,
      join(base, "query-home"),
      join(base, "query-home", "algebra-oracle.db"),
      join(base, "query-export"),
    );

    const v2RootDir = join(base, "registry-v2-corpus");
    mkdirSync(v2RootDir, { recursive: true });
    cpSync(fileURLToPath(REGISTRY_V2_FIXTURE), join(v2RootDir, "renown-registry.json"));
    writeFileSync(join(v2RootDir, "signals.rn"), REGISTRY_V2_DOCUMENT);
    const registryV2 = buildCorpusSet(
      v2RootDir,
      join(base, "v2-home"),
      join(base, "v2-home", "algebra-oracle.db"),
      join(base, "v2-export"),
    );

    return {
      queryRoot: query.root,
      registryV2Root: registryV2.root,
      query,
      registryV2,
      documents(): readonly AlgebraDocument[] {
        return [...documentsOf(query), ...documentsOf(registryV2)];
      },
      close(): void {
        query.handle.close();
        query.datasetDb.close();
        registryV2.handle.close();
        registryV2.datasetDb.close();
        rmSync(base, { recursive: true, force: true });
      },
    };
  } catch (thrown) {
    rmSync(base, { recursive: true, force: true });
    throw thrown;
  }
}

// ─── small shared helpers ────────────────────────────────────────────────────

function sameStringArray(a: readonly string[], b: readonly string[]): boolean {
  const sa = [...a].sort();
  const sb = [...b].sort();
  return sa.length === sb.length && sa.every((v, i) => v === sb[i]);
}

function isSubset(subset: readonly string[], superset: readonly string[]): boolean {
  const set = new Set(superset);
  return subset.every((id) => set.has(id));
}

function astOf(text: string): AlgebraAst {
  const outcome = parseInfix(text);
  if (!outcome.ok) {
    throw new Error(`bad matrix expression \`${text}\`: ${outcome.errors.map((e) => e.message).join("; ")}`);
  }
  return outcome.ast;
}

function loadQueryExpectedVectors(): Record<string, { readonly matches: readonly { readonly sequenceId: string }[] }> {
  const parsed = JSON.parse(readFileSync(fileURLToPath(QUERY_EXPECTED), "utf8")) as {
    readonly vectors: Record<string, { readonly matches: readonly { readonly sequenceId: string }[] }>;
  };
  return parsed.vectors;
}

// ─── §6.2.1 (a) — the worked example recast as algebra ──────────────────────

/**
 * The §6.7 worked example, recast as algebra (`written`/`scope`/`meta`
 * forms), agrees with `queryWritten`/`queryScope` and the frozen m2
 * `query-expected.json` vectors. The `meta` recast checks
 * `written(meta(confidence[0.7]))` against the one sentence the worked
 * example actually carries `deadpan(confidence[0.7])` on — read directly off
 * the frozen `written/deadpan` vector's first match rather than a hand-typed
 * literal, so a change to the fixture cannot silently desync this check.
 */
export function checkWorkedExampleAgreement(corpora: AlgebraCorpora): string | null {
  try {
    const vectors = loadQueryExpectedVectors();

    const deadpanSelector = parseSelector("deadpan");
    if (!deadpanSelector.ok) return "checkWorkedExampleAgreement: parseSelector('deadpan') failed";

    // written(deadpan)
    const writtenAst = astOf("written(deadpan)");
    const nativeWritten = evaluate(corpora.query.handle, corpora.queryRoot, writtenAst);
    if (!nativeWritten.ok) return `written(deadpan): native evaluation failed: ${JSON.stringify(nativeWritten.errors)}`;
    const m2Written = queryWritten(corpora.query.handle, corpora.queryRoot, deadpanSelector.selector);
    if (!m2Written.ok) return `written(deadpan): queryWritten failed: ${m2Written.errors.map((e) => e.message).join("; ")}`;
    const oracleWritten = evaluateOnDataset(corpora.query.datasetDb, writtenAst);
    if (!oracleWritten.ok) return `written(deadpan): oracle evaluation failed: ${JSON.stringify(oracleWritten.errors)}`;

    const algebraWrittenIds = nativeWritten.result.matches.map((m) => m.sequenceId);
    const m2WrittenIds = m2Written.matches.map((m) => m.sequenceId);
    const oracleWrittenIds = oracleWritten.result.matches.map((m) => m.sequenceId);
    const expectedWritten = vectors["written/deadpan"];
    if (expectedWritten === undefined) return "written(deadpan): query-expected.json has no written/deadpan vector";
    const expectedWrittenIds = expectedWritten.matches.map((m) => m.sequenceId);

    if (!sameStringArray(algebraWrittenIds, m2WrittenIds)) {
      return `written(deadpan): algebra ids [${algebraWrittenIds.join(",")}] != queryWritten ids [${m2WrittenIds.join(",")}]`;
    }
    if (!sameStringArray(algebraWrittenIds, oracleWrittenIds)) {
      return `written(deadpan): native ids [${algebraWrittenIds.join(",")}] != oracle ids [${oracleWrittenIds.join(",")}]`;
    }
    if (!sameStringArray(algebraWrittenIds, expectedWrittenIds)) {
      return `written(deadpan): algebra ids [${algebraWrittenIds.join(",")}] != the frozen m2 vector [${expectedWrittenIds.join(",")}]`;
    }

    // scope(deadpan)
    const scopeAst = astOf("scope(deadpan)");
    const nativeScope = evaluate(corpora.query.handle, corpora.queryRoot, scopeAst);
    if (!nativeScope.ok) return `scope(deadpan): native evaluation failed: ${JSON.stringify(nativeScope.errors)}`;
    const m2Scope = queryScope(corpora.query.handle, corpora.queryRoot, deadpanSelector.selector);
    if (!m2Scope.ok) return `scope(deadpan): queryScope failed: ${m2Scope.errors.map((e) => e.message).join("; ")}`;
    const oracleScope = evaluateOnDataset(corpora.query.datasetDb, scopeAst);
    if (!oracleScope.ok) return `scope(deadpan): oracle evaluation failed: ${JSON.stringify(oracleScope.errors)}`;

    const algebraScopeIds = nativeScope.result.matches.map((m) => m.sequenceId);
    const m2ScopeIds = m2Scope.matches.map((m) => m.sequenceId);
    const oracleScopeIds = oracleScope.result.matches.map((m) => m.sequenceId);
    const expectedScope = vectors["scope/deadpan"];
    if (expectedScope === undefined) return "scope(deadpan): query-expected.json has no scope/deadpan vector";
    const expectedScopeIds = expectedScope.matches.map((m) => m.sequenceId);

    if (!sameStringArray(algebraScopeIds, m2ScopeIds)) {
      return `scope(deadpan): algebra ids [${algebraScopeIds.join(",")}] != queryScope ids [${m2ScopeIds.join(",")}]`;
    }
    if (!sameStringArray(algebraScopeIds, oracleScopeIds)) {
      return `scope(deadpan): native ids [${algebraScopeIds.join(",")}] != oracle ids [${oracleScopeIds.join(",")}]`;
    }
    if (!sameStringArray(algebraScopeIds, expectedScopeIds)) {
      return `scope(deadpan): algebra ids [${algebraScopeIds.join(",")}] != the frozen m2 vector [${expectedScopeIds.join(",")}]`;
    }

    // written(meta(confidence[0.7])): exactly the sentence carrying deadpan(confidence[0.7]) —
    // that is written/deadpan's FIRST match (S2), per the worked example text.
    const firstWritten = expectedWritten.matches[0];
    if (firstWritten === undefined) return "written(deadpan): expected vector has no matches to derive the meta case from";
    const metaAst = astOf("written(meta(confidence[0.7]))");
    const nativeMeta = evaluate(corpora.query.handle, corpora.queryRoot, metaAst);
    if (!nativeMeta.ok) return `written(meta(confidence[0.7])): native evaluation failed: ${JSON.stringify(nativeMeta.errors)}`;
    const oracleMeta = evaluateOnDataset(corpora.query.datasetDb, metaAst);
    if (!oracleMeta.ok) return `written(meta(confidence[0.7])): oracle evaluation failed: ${JSON.stringify(oracleMeta.errors)}`;

    const nativeMetaIds = nativeMeta.result.matches.map((m) => m.sequenceId);
    const oracleMetaIds = oracleMeta.result.matches.map((m) => m.sequenceId);
    if (!sameStringArray(nativeMetaIds, [firstWritten.sequenceId])) {
      return `written(meta(confidence[0.7])): native ids [${nativeMetaIds.join(",")}] != expected [${firstWritten.sequenceId}]`;
    }
    if (!sameStringArray(nativeMetaIds, oracleMetaIds)) {
      return `written(meta(confidence[0.7])): native ids [${nativeMetaIds.join(",")}] != oracle ids [${oracleMetaIds.join(",")}]`;
    }

    return null;
  } catch (thrown) {
    return `checkWorkedExampleAgreement: ${(thrown as Error).message}`;
  }
}

// ─── §6.2.1 (b) — the fixed expression matrix, freezing the golden ─────────

interface MatrixCase {
  readonly id: string;
  readonly corpus: "query" | "registryV2";
  readonly expr: string;
}

/**
 * Every layer-1/layer-2 op appears at least once; the absence idiom
 * (`all() \ scope(...)`), the `carrier ≡ written∘meta` theorem pair
 * (ids 3/4), nested difference (id 11), and dimension leaves with coverage
 * (ids 6/12) are each represented, over both corpora.
 */
const MATRIX_CASES: readonly MatrixCase[] = [
  { id: "written-exact-deadpan", corpus: "query", expr: "written(deadpan)" },
  { id: "scope-exact-deadpan", corpus: "query", expr: "scope(deadpan)" },
  { id: "carrier-confidence", corpus: "query", expr: "carrier(confidence[0.7])" },
  { id: "written-meta-confidence", corpus: "query", expr: "written(meta(confidence[0.7]))" },
  { id: "written-overlap-wink", corpus: "query", expr: "written(wink~[4,6])" },
  { id: "written-dimension-salience", corpus: "query", expr: "written(dim(salience)~[0,50])" },
  { id: "written-and-or-not", corpus: "query", expr: "written((deadpan & !posh) | punchline)" },
  { id: "union-deadpan-posh", corpus: "query", expr: "written(deadpan) | written(posh)" },
  { id: "intersect-scope-all", corpus: "query", expr: "scope(deadpan) & all()" },
  { id: "absence-all-minus-scope", corpus: "query", expr: "all() \\ scope(deadpan)" },
  { id: "nested-difference", corpus: "query", expr: "(all() \\ scope(deadpan)) \\ written(posh)" },
  { id: "v2-dimension-evidence", corpus: "registryV2", expr: "written(dim(evidence)~[0,10])" },
  { id: "v2-overlap-outcome-set", corpus: "registryV2", expr: "written(outcome~{1,2})" },
];

interface FrozenMatch {
  readonly sequenceId: string;
  readonly contributions: readonly string[];
}

interface FrozenEntry {
  readonly id: string;
  readonly corpus: "query" | "registryV2";
  readonly expr: string;
  readonly raw: readonly string[];
  readonly matches: readonly FrozenMatch[];
}

function contributionKeys(matches: readonly { readonly sequenceId: string; readonly contributions: readonly { readonly leaf: number; readonly occId: string }[] }[]): readonly FrozenMatch[] {
  return matches.map((m) => ({
    sequenceId: m.sequenceId,
    contributions: m.contributions.map((c) => `${c.leaf}:${c.occId}`).sort(),
  }));
}

function nativeContribKeys(matches: AlgebraResultMatches): readonly string[] {
  return matches.flatMap((m) => m.contributions.map((c) => `${m.sequenceId}|${c.leaf}:${c.occurrence.ragId}`)).sort();
}

function oracleContribKeys(matches: OracleResultMatches): readonly string[] {
  return matches.flatMap((m) => m.contributions.map((c) => `${m.sequenceId}|${c.leaf}:${c.occId}`)).sort();
}

type AlgebraResultMatches = readonly {
  readonly sequenceId: string;
  readonly contributions: readonly { readonly leaf: number; readonly occurrence: { readonly ragId: string } }[];
}[];
type OracleResultMatches = readonly {
  readonly sequenceId: string;
  readonly contributions: readonly { readonly leaf: number; readonly occId: string }[];
}[];

/**
 * §6.2.1 (b): runs the fixed matrix on both engines, diffing raw sets,
 * post-frontier matches, and per-leaf contribution multisets; freezes
 * `conformance/fixtures/renown-algebra/oracle-expected.json` on first run
 * (self-checked against (a) first — never freeze on top of a broken oracle),
 * and is byte-stable on every subsequent run (sequence/occurrence ids are
 * corpus-relative, so the golden's bytes never depend on the temp corpus
 * root of any particular run).
 */
export function checkFixedMatrix(corpora: AlgebraCorpora): string | null {
  const selfCheck = checkWorkedExampleAgreement(corpora);
  if (selfCheck !== null) return `checkFixedMatrix: refusing to freeze on top of a failing self-check: ${selfCheck}`;

  try {
    const byId = new Map<string, { readonly nativeIds: readonly string[]; readonly oracleResult: { readonly raw: readonly string[]; readonly matches: OracleResultMatches } }>();
    const entries: FrozenEntry[] = [];

    for (const matrixCase of MATRIX_CASES) {
      const ast = astOf(matrixCase.expr);
      const corpusSet = matrixCase.corpus === "query" ? corpora.query : corpora.registryV2;
      const root = matrixCase.corpus === "query" ? corpora.queryRoot : corpora.registryV2Root;

      const nativeOutcome = evaluate(corpusSet.handle, root, ast);
      if (!nativeOutcome.ok) return `matrix[${matrixCase.id}] (${matrixCase.expr}): native evaluation failed: ${JSON.stringify(nativeOutcome.errors)}`;
      const oracleOutcome = evaluateOnDataset(corpusSet.datasetDb, ast);
      if (!oracleOutcome.ok) return `matrix[${matrixCase.id}] (${matrixCase.expr}): oracle evaluation failed: ${JSON.stringify(oracleOutcome.errors)}`;

      const nativeMatches = nativeOutcome.result.matches as unknown as AlgebraResultMatches;
      const oracleMatches = oracleOutcome.result.matches as unknown as OracleResultMatches;

      const nativeIds = nativeMatches.map((m) => m.sequenceId);
      const oracleIds = oracleMatches.map((m) => m.sequenceId);
      if (!sameStringArray(nativeIds, oracleIds)) {
        return `matrix[${matrixCase.id}] (${matrixCase.expr}): post-frontier sequence ids diverge\n  native: [${[...nativeIds].sort().join(",")}]\n  oracle: [${[...oracleIds].sort().join(",")}]`;
      }

      const nativeContribs = nativeContribKeys(nativeMatches);
      const oracleContribs = oracleContribKeys(oracleMatches);
      if (JSON.stringify(nativeContribs) !== JSON.stringify(oracleContribs)) {
        return `matrix[${matrixCase.id}] (${matrixCase.expr}): per-leaf contribution multisets diverge\n  native: ${JSON.stringify(nativeContribs)}\n  oracle: ${JSON.stringify(oracleContribs)}`;
      }

      byId.set(matrixCase.id, { nativeIds, oracleResult: oracleOutcome.result });
      entries.push({
        id: matrixCase.id,
        corpus: matrixCase.corpus,
        expr: matrixCase.expr,
        raw: oracleOutcome.result.raw,
        matches: contributionKeys(oracleMatches),
      });
    }

    // The carrier ≡ written∘meta theorem, explicitly (ids 3/4 of the matrix).
    const viaCarrier = byId.get("carrier-confidence");
    const viaMeta = byId.get("written-meta-confidence");
    if (viaCarrier === undefined || viaMeta === undefined) return "checkFixedMatrix: carrier/meta theorem pair missing from the matrix";
    if (!sameStringArray(viaCarrier.nativeIds, viaMeta.nativeIds)) {
      return `checkFixedMatrix: carrier(p) != written(meta(p)): carrier=[${viaCarrier.nativeIds.join(",")}] meta=[${viaMeta.nativeIds.join(",")}]`;
    }

    // The absence idiom: all() \ scope(deadpan) never contains a deadpan-scoped sequence.
    const scoped = byId.get("scope-exact-deadpan");
    const absent = byId.get("absence-all-minus-scope");
    if (scoped === undefined || absent === undefined) return "checkFixedMatrix: absence case missing from the matrix";
    if (absent.nativeIds.some((id) => scoped.nativeIds.includes(id))) {
      return `checkFixedMatrix: all() \\ scope(deadpan) retained a deadpan-scoped sequence: ${JSON.stringify(absent.nativeIds)}`;
    }

    // Nested difference narrows further: its result is a subset of the single-difference case.
    const nested = byId.get("nested-difference");
    if (nested === undefined) return "checkFixedMatrix: nested-difference case missing from the matrix";
    if (!isSubset(nested.nativeIds, absent.nativeIds)) {
      return `checkFixedMatrix: nested difference is not a subset of its single-difference parent: nested=[${nested.nativeIds.join(",")}] parent=[${absent.nativeIds.join(",")}]`;
    }

    // Dimension leaves report coverage matching the frozen m2 vector (salience case).
    const salienceAst = astOf("written(dim(salience)~[0,50])");
    const nativeSalience = evaluate(corpora.query.handle, corpora.queryRoot, salienceAst);
    if (!nativeSalience.ok) return "checkFixedMatrix: written(dim(salience)~[0,50]) failed to re-evaluate for the coverage check";
    const expectedSalience = loadQueryExpectedVectors()["written/dimension-salience[0,50]"] as
      | { readonly coverage?: { readonly declaredNames: readonly string[]; readonly undeclaredNamesSeen: readonly string[] } }
      | undefined;
    const coverage = nativeSalience.result.coverage["salience"];
    if (expectedSalience?.coverage !== undefined && coverage !== undefined) {
      if (!sameStringArray(coverage.declaredNames, expectedSalience.coverage.declaredNames)) {
        return `checkFixedMatrix: salience coverage.declaredNames diverges from the frozen m2 vector`;
      }
      if (!sameStringArray(coverage.undeclaredNamesSeen, expectedSalience.coverage.undeclaredNamesSeen)) {
        return `checkFixedMatrix: salience coverage.undeclaredNamesSeen diverges from the frozen m2 vector`;
      }
    }

    const payload = { schemaVersion: "soverain/renown-algebra-oracle-golden@1", entries };
    const json = `${JSON.stringify(payload, null, 2)}\n`;

    let existing: string | null = null;
    try {
      existing = readFileSync(GOLDEN_PATH, "utf8");
    } catch {
      existing = null;
    }

    if (existing === null) {
      writeFileSync(GOLDEN_PATH, json);
    } else if (existing !== json) {
      return "checkFixedMatrix: a fresh matrix run diverges from the frozen conformance/fixtures/renown-algebra/oracle-expected.json";
    }

    return null;
  } catch (thrown) {
    return `checkFixedMatrix: ${(thrown as Error).message}`;
  }
}

// ─── §6.2.1 (c) — the seeded randomized differ ──────────────────────────────

interface SeedFile {
  readonly seeds: readonly number[];
  readonly ciCases: number;
  readonly maxDepth: number;
}

function loadSeeds(): SeedFile {
  return JSON.parse(readFileSync(fileURLToPath(SEEDS_URL), "utf8")) as SeedFile;
}

/** mulberry32 — small, seeded, deterministic; never `Math.random()`. */
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function pick<T>(rng: () => number, items: readonly T[]): T {
  const index = Math.min(items.length - 1, Math.floor(rng() * items.length));
  return items[index] as T;
}

/** Real names/dimensions drawn from the query corpus, plus guaranteed misses (§6.2.1 (c)). */
const GEN_REAL_NAMES = ["wink", "deadpan", "posh", "punchline", "salience", "confidence", "vintage-1996", "model_year"];
const GEN_MISS_NAMES = ["never-used-tag", "ghost-selector", "absent-mark"];
const GEN_NAMES = [...GEN_REAL_NAMES, ...GEN_MISS_NAMES];
const GEN_REAL_DIMENSIONS = ["confidence", "salience", "model-year"];
const GEN_MISS_DIMENSIONS = ["nonexistent-dim"];
const GEN_DIMENSIONS = [...GEN_REAL_DIMENSIONS, ...GEN_MISS_DIMENSIONS];
const GEN_MODIFIERS = ["1", "5", "30", "[0,1]", "[0,0.8]", "(0,1)", "[4,6]", "{4,5}", "[1990,2000]", "[0.7]"];

function randomLeafText(rng: () => number): string {
  const kind = pick(rng, ["exact", "exact", "overlap", "dimension"] as const);
  if (kind === "exact") {
    const name = pick(rng, GEN_NAMES);
    return rng() < 0.4 ? name : `${name}${pick(rng, GEN_MODIFIERS)}`;
  }
  if (kind === "overlap") {
    const name = pick(rng, GEN_NAMES);
    return `${name}~${pick(rng, GEN_MODIFIERS)}`;
  }
  const dimension = pick(rng, GEN_DIMENSIONS);
  const restrict = rng() < 0.5 ? "" : `,${pick(rng, GEN_NAMES)}`;
  return `dim(${dimension}${restrict})~${pick(rng, GEN_MODIFIERS)}`;
}

function randomPredText(rng: () => number, depth: number): string {
  if (depth <= 0 || rng() < 0.45) return randomLeafText(rng);
  const kind = pick(rng, ["and", "or", "not", "meta"] as const);
  switch (kind) {
    case "and":
      return `(${randomPredText(rng, depth - 1)}) & (${randomPredText(rng, depth - 1)})`;
    case "or":
      return `(${randomPredText(rng, depth - 1)}) | (${randomPredText(rng, depth - 1)})`;
    case "not":
      return `!(${randomPredText(rng, depth - 1)})`;
    case "meta":
      return `meta(${randomPredText(rng, depth - 1)})`;
  }
}

function randomSetExprText(rng: () => number, depth: number): string {
  if (depth <= 0 || rng() < 0.35) {
    const kind = pick(rng, ["written", "scope", "carrier", "all"] as const);
    return kind === "all" ? "all()" : `${kind}(${randomPredText(rng, depth)})`;
  }
  const kind = pick(rng, ["union", "intersect", "difference"] as const);
  switch (kind) {
    case "union":
      return `(${randomSetExprText(rng, depth - 1)}) | (${randomSetExprText(rng, depth - 1)})`;
    case "intersect":
      return `(${randomSetExprText(rng, depth - 1)}) & (${randomSetExprText(rng, depth - 1)})`;
    case "difference":
      return `(${randomSetExprText(rng, depth - 1)}) \\ (${randomSetExprText(rng, depth - 1)})`;
  }
}

export interface DifferReport {
  readonly ran: number;
  readonly failure: string | null;
}

/**
 * §6.2.1 (c): seeded randomized expressions (`expr-seeds.json`) diffed on
 * both engines, over the query corpus. Purely a function of `corpora`'s
 * already-built handle/dataset plus the fixed seeds — two calls with the
 * same session reproduce the same `ran` and `failure` (§7.5's determinism
 * pin, tested directly by the suite).
 */
export function checkRandomizedDiffer(corpora: AlgebraCorpora): DifferReport {
  const seeds = loadSeeds();
  const perSeed = Math.ceil(seeds.ciCases / seeds.seeds.length);
  let ran = 0;

  for (const seed of seeds.seeds) {
    const rng = mulberry32(seed);
    for (let i = 0; i < perSeed && ran < seeds.ciCases; i += 1) {
      const text = randomSetExprText(rng, seeds.maxDepth);
      ran += 1;

      const parsed = parseInfix(text);
      if (!parsed.ok) {
        return { ran, failure: `seed ${seed} case ${i}: generated text failed to parse: \`${text}\`: ${parsed.errors.map((e) => e.message).join("; ")}` };
      }

      let nativeOutcome: ReturnType<typeof evaluate>;
      let oracleOutcome: ReturnType<typeof evaluateOnDataset>;
      try {
        nativeOutcome = evaluate(corpora.query.handle, corpora.queryRoot, parsed.ast);
        oracleOutcome = evaluateOnDataset(corpora.query.datasetDb, parsed.ast);
      } catch (thrown) {
        return { ran, failure: `seed ${seed} case ${i} (\`${text}\`): threw: ${(thrown as Error).message}` };
      }

      if (nativeOutcome.ok !== oracleOutcome.ok) {
        return {
          ran,
          failure: `seed ${seed} case ${i} (\`${text}\`): outcome kind diverges: native ok=${nativeOutcome.ok}, oracle ok=${oracleOutcome.ok}`,
        };
      }
      if (!nativeOutcome.ok || !oracleOutcome.ok) continue;

      const nativeMatches = nativeOutcome.result.matches as unknown as AlgebraResultMatches;
      const oracleMatches = oracleOutcome.result.matches as unknown as OracleResultMatches;

      const nativeIds = nativeMatches.map((m) => m.sequenceId);
      const oracleIds = oracleMatches.map((m) => m.sequenceId);
      if (!sameStringArray(nativeIds, oracleIds)) {
        return {
          ran,
          failure: `seed ${seed} case ${i} (\`${text}\`): sequence ids diverge\n  native: [${[...nativeIds].sort().join(",")}]\n  oracle: [${[...oracleIds].sort().join(",")}]`,
        };
      }

      const nativeContribs = nativeContribKeys(nativeMatches);
      const oracleContribs = oracleContribKeys(oracleMatches);
      if (JSON.stringify(nativeContribs) !== JSON.stringify(oracleContribs)) {
        return {
          ran,
          failure: `seed ${seed} case ${i} (\`${text}\`): per-leaf contributions diverge\n  native: ${JSON.stringify(nativeContribs)}\n  oracle: ${JSON.stringify(oracleContribs)}`,
        };
      }
    }
  }

  return { ran, failure: null };
}

// ─── §6.2.1 (d) — fragment classification vectors (pure) ───────────────────

const FRAGMENT_VECTORS: readonly { readonly expr: string; readonly expected: Fragment }[] = [
  { expr: "written(deadpan)", expected: "monotone" },
  { expr: "scope(deadpan)", expected: "monotone" },
  { expr: "carrier(deadpan)", expected: "monotone" },
  { expr: "written(deadpan) | written(posh)", expected: "monotone" },
  { expr: "written(deadpan) & written(posh)", expected: "monotone" },
  { expr: "written(deadpan & !posh)", expected: "monotone" },
  { expr: "all()", expected: "terminal" },
  { expr: "written(deadpan) \\ written(posh)", expected: "terminal" },
  { expr: "all() \\ scope(deadpan)", expected: "terminal" },
  { expr: "(written(deadpan) & written(posh)) \\ all()", expected: "terminal" },
];

/** §6.2.1 (d): `classifyFragment` is pure over the AST — no corpus needed. */
export function checkFragmentVectors(): string | null {
  for (const vector of FRAGMENT_VECTORS) {
    const parsed = parseInfix(vector.expr);
    if (!parsed.ok) return `checkFragmentVectors: \`${vector.expr}\` failed to parse: ${parsed.errors.map((e) => e.message).join("; ")}`;
    const got = classifyFragment(parsed.ast);
    if (got !== vector.expected) {
      return `checkFragmentVectors: classifyFragment(\`${vector.expr}\`) = ${got}, expected ${vector.expected}`;
    }
  }
  return null;
}

// ─── §6.2.1 (e) — CLI subprocess: envelopes, --ast/infix agreement, exits ──

interface CliResult {
  readonly status: number;
  readonly stdout: string;
  readonly stderr: string;
}

function spawnCli(args: readonly string[], env: NodeJS.ProcessEnv, stdin?: string): CliResult {
  const result = spawnSync(process.execPath, [ROUTER, ...args], {
    encoding: "utf8",
    env,
    input: stdin,
  });
  return { status: result.status ?? -1, stdout: result.stdout ?? "", stderr: result.stderr ?? "" };
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** The FROZEN `renown-algebra-result/1` envelope shape (§1.5). */
function checkResultEnvelopeShape(payload: unknown): string | null {
  if (!isPlainObject(payload)) return `envelope is not an object: ${JSON.stringify(payload)}`;
  if (payload["schema"] !== "renown-algebra-result/1") return `envelope schema mismatch: ${JSON.stringify(payload["schema"])}`;
  if (payload["ok"] !== true) return null; // failure envelopes are shape-checked separately

  const plan = payload["plan"];
  if (!isPlainObject(plan)) return "envelope: plan is not an object";
  if (plan["fragment"] !== "monotone" && plan["fragment"] !== "terminal") return `envelope: plan.fragment invalid: ${JSON.stringify(plan["fragment"])}`;
  const ast = plan["ast"];
  if (!isPlainObject(ast) || ast["schema"] !== "renown-algebra/1") return "envelope: plan.ast is not a renown-algebra/1 document";
  if (!Array.isArray(plan["leaves"])) return "envelope: plan.leaves is not an array";
  for (const leaf of plan["leaves"] as unknown[]) {
    if (!isPlainObject(leaf) || typeof leaf["index"] !== "number" || typeof leaf["op"] !== "string" || typeof leaf["lexeme"] !== "string") {
      return `envelope: plan.leaves entry malformed: ${JSON.stringify(leaf)}`;
    }
  }
  if (!Array.isArray(payload["matches"])) return "envelope: matches is not an array";
  if (!isPlainObject(payload["coverage"])) return "envelope: coverage is not an object";
  const corpus = payload["corpus"];
  if (!isPlainObject(corpus) || typeof corpus["documents"] !== "number" || typeof corpus["failed"] !== "number") {
    return "envelope: corpus is malformed";
  }
  return null;
}

/**
 * §6.2.1 (e): the real `renown algebra` CLI through the frozen r1 §2.1.2
 * router seam, subprocess-spawned (never in-process) — a divergence between
 * the library surface and the shipped bin cannot hide behind an in-process
 * call, matching `conformance/renown-index/dataset-and-verbs.ts`'s own
 * reasoning for spawning `reindex.ts`'s CLI checks the same way.
 */
export function checkCliEnvelopes(corpora: AlgebraCorpora): string | null {
  const env: NodeJS.ProcessEnv = { ...process.env, SOVERAIN_HOME: corpora.query.home };
  const base = ["--root", corpora.queryRoot, "--db", corpora.query.dbPath] as const;

  try {
    const infixRun = spawnCli(["algebra", "written(deadpan)", ...base, "--json"], env);
    if (infixRun.status !== 0) return `renown algebra written(deadpan): expected exit 0, got ${infixRun.status} (stderr: ${infixRun.stderr})`;
    let envelope: unknown;
    try {
      envelope = JSON.parse(infixRun.stdout.trim());
    } catch (thrown) {
      return `renown algebra written(deadpan): stdout did not parse as JSON: ${infixRun.stdout} (${(thrown as Error).message})`;
    }
    const shapeProblem = checkResultEnvelopeShape(envelope);
    if (shapeProblem !== null) return `renown algebra written(deadpan): ${shapeProblem}`;
    const record = envelope as Record<string, unknown>;
    if (record["ok"] !== true) return `renown algebra written(deadpan): ok !== true: ${JSON.stringify(envelope)}`;
    const matches = record["matches"];
    if (!Array.isArray(matches) || matches.length !== 2) return `renown algebra written(deadpan): expected 2 matches, got ${JSON.stringify(matches)}`;

    // --ast on stdin (-) agrees byte-for-byte with the equivalent infix run.
    const astDoc = JSON.stringify((record["plan"] as Record<string, unknown>)["ast"]);
    const viaAst = spawnCli(["algebra", "-", "--ast", ...base, "--json"], env, astDoc);
    if (viaAst.status !== 0) return `renown algebra --ast (stdin): expected exit 0, got ${viaAst.status} (stderr: ${viaAst.stderr})`;
    if (viaAst.stdout !== infixRun.stdout) {
      return `renown algebra --ast (stdin) diverges from the equivalent infix run:\n  infix: ${infixRun.stdout}\n  ast:   ${viaAst.stdout}`;
    }

    // Zero matches is still exit 0 with an empty matches array.
    const zero = spawnCli(["algebra", "written(never-used-tag-xyz)", ...base, "--json"], env);
    if (zero.status !== 0) return `renown algebra with zero matches: expected exit 0, got ${zero.status}`;
    const zeroEnvelope = JSON.parse(zero.stdout.trim()) as Record<string, unknown>;
    if (!Array.isArray(zeroEnvelope["matches"]) || zeroEnvelope["matches"].length !== 0) {
      return `renown algebra with zero matches: expected an empty matches array, got ${JSON.stringify(zeroEnvelope["matches"])}`;
    }

    // An infix syntax error is exit 2 with an RA002 failure envelope.
    const badInfix = spawnCli(["algebra", "written(posh", ...base, "--json"], env);
    if (badInfix.status !== 2) return `renown algebra with a syntax error: expected exit 2, got ${badInfix.status}`;
    const badEnvelope = JSON.parse(badInfix.stdout.trim()) as Record<string, unknown>;
    if (badEnvelope["ok"] !== false || badEnvelope["schema"] !== "renown-algebra-result/1") {
      return `renown algebra syntax-error envelope shape mismatch: ${JSON.stringify(badEnvelope)}`;
    }
    const badErrors = badEnvelope["errors"];
    if (!Array.isArray(badErrors) || !badErrors.some((e) => isPlainObject(e) && e["code"] === "RA002")) {
      return `renown algebra syntax-error envelope missing an RA002 issue: ${JSON.stringify(badEnvelope)}`;
    }

    // An unindexed root is exit 2.
    const strangeRoot = mkBase("soverain-ra-cli-unindexed-");
    const strangeHome = mkBase("soverain-ra-cli-unindexed-home-");
    try {
      const strange = spawnCli(["algebra", "all()", "--root", strangeRoot, "--json"], { ...process.env, SOVERAIN_HOME: strangeHome });
      if (strange.status !== 2) return `renown algebra on an unindexed root: expected exit 2, got ${strange.status}`;
    } finally {
      rmSync(strangeRoot, { recursive: true, force: true });
      rmSync(strangeHome, { recursive: true, force: true });
    }

    return null;
  } catch (thrown) {
    return `checkCliEnvelopes: ${(thrown as Error).message}`;
  }
}

// ─── §6.2.1 (f) — the separation law ────────────────────────────────────────

/**
 * §6.2.1 (f) / §1.5 / §4.3.7: no similarity-, embedding-, or judge-shaped
 * node validates in the AST schema; the infix grammar has no `similar`
 * production; a real `renown query --json` envelope carries no such keys.
 * Self-contained (indexes its own throwaway corpus) since the pre-committed
 * suite calls this checker with zero arguments.
 */
export function checkSeparationLaw(): string | null {
  for (const op of ["similar", "embedding", "judge"]) {
    const node = { schema: "renown-algebra/1", expr: { op, text: "buyers regret" } };
    const validated = validateAst(node);
    if (validated.ok) return `validateAst accepted a \`${op}\`-shaped node — the separation law is broken`;
    if (!validated.errors.some((e) => e.code === "RA001")) {
      return `validateAst rejected the \`${op}\`-shaped node but not with RA001: ${JSON.stringify(validated.errors)}`;
    }
  }

  const infixOutcome = parseInfix("similar(buyers regret)");
  if (infixOutcome.ok) return "parseInfix accepted `similar(...)` — the infix grammar admits a similarity construct";

  const base = mkBase("soverain-ra-separation-");
  try {
    const root = join(base, "corpus");
    mkdirSync(root, { recursive: true });
    writeFileSync(join(root, "doc.rn"), "{<A tagged clause ^deadpan>}\n");
    const home = join(base, "home");
    mkdirSync(home, { recursive: true });
    const dbPath = join(home, "index.db");
    const env: NodeJS.ProcessEnv = { ...process.env, SOVERAIN_HOME: home };

    const handle = openIndex({ db: dbPath, env });
    let indexed: ReturnType<typeof indexCorpus>;
    try {
      indexed = indexCorpus(handle, root, env);
    } finally {
      handle.close();
    }
    if (!indexed.ok) return `checkSeparationLaw: failed to index the throwaway corpus: ${JSON.stringify(indexed.errors)}`;

    const result = spawnSync(process.execPath, [ROUTER, "query", "--written", "^deadpan", "--root", root, "--db", dbPath, "--json"], {
      encoding: "utf8",
      env,
    });
    if (result.status !== 0) return `checkSeparationLaw: renown query --json exited ${result.status}: ${result.stderr ?? ""}`;
    const text = (result.stdout ?? "").trim();
    if (/\bsimilar\b|\bembedding\b|\bjudge\b/i.test(text)) {
      return `checkSeparationLaw: renown query --json output carries a forbidden similarity-shaped key: ${text}`;
    }
    return null;
  } catch (thrown) {
    return `checkSeparationLaw: ${(thrown as Error).message}`;
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
}

// ─── §6.2.1 fragment vectors (kept unexported/private types out of the surface) ─

export type { Fragment };
