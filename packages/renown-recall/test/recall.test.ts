/**
 * RED contract: `renown recall` increment 1 — rag-native retrieval (the RAG
 * replacement), specs/contracts/recall-interfaces.rn §3 (pipeline), §4 (gap
 * report), §7 (increment-1 scope and acceptance). Authored under ADR-0029
 * (Fable designs by writing the suite) and ADR-0030 (this prose is renown).
 *
 * {<This suite is the design. It pins the `renown-recall/1` envelope, the
 * deterministic score algebra, the term→rag resolution ladder, the gap
 * report, the §7 mutation clause, and the §2.1.2 `runCli` seam. Every test is
 * RED against current main for want of `packages/renown-recall/src/recall.ts`
 * and `src/cli.ts`; none is vacuous — each asserts positive envelope content
 * that an empty return, a zero score, or a usage-error exit cannot satisfy.
 * ^decision ^contract>}
 *
 * ── The pinned envelope ──────────────────────────────────────────────────────
 *
 * {<`renown-recall/1` is the seven-key object the contract names, exactly:
 * {ok, corpus, query, resolved, hits, gaps, explain} — no more keys, none
 * fewer, serialized in that order. Like the §2.5 native query envelope (and
 * unlike the additive 1.1 family envelope) the version is named by the
 * contract, not by a `schema` payload field; adding one is a contract
 * amendment, not a drift. ^decision ^envelope>}
 *
 *   ok       true for every answered recall, gap-only recalls included.
 *   corpus   {root, documents, failed}: realpath of the corpus root and the
 *            §2.5-style answerability counts.
 *   query    {text, terms}: the question verbatim, and the extracted term
 *            multiset — lowercased, split on /[^a-z0-9]+/, stopworded, order
 *            and repeats preserved.
 *   resolved [{term, rag, resolution}] in resolution order, deduplicated by
 *            term; resolution ∈ "exact" | "family" | "near-miss". A bigram
 *            resolution records the two words joined by one space as `term`.
 *   hits     [{sequenceId, span, score, why}] — see the score algebra below.
 *   gaps     [{term, lexeme, spans}] in first-appearance order: the terms
 *            that resolved to nothing, each with its candidate rag lexeme and
 *            the spans that would have carried it.
 *   explain  [{rag, weight, df, documents}] sorted by rag: the corpus-rarity
 *            table for every resolved rag with a nonempty posting list.
 *
 * {<Stopwords, pinned as the increment-1 closed list: a an and are as at be
 * by for from how in is it of on or that the to was what when where which
 * who why with. ^decision ^extraction>}
 *
 * ── The resolution ladder (§3.2) ─────────────────────────────────────────────
 *
 * {<Terms resolve against the union of the registry's declared tag names and
 * the corpus's coined (written) rag names, in ladder order: (1) exact — the
 * term equals a rag name verbatim; (2) family — the hyphen/case family,
 * where familyKey lowercases ASCII and maps `_` to `-`, tried first for the
 * bigram of the term and its successor joined by `-` (a resolved bigram
 * consumes both terms), then for the term alone; (3) near-miss — the term is
 * within Damerau-Levenshtein distance 1 of exactly one candidate name. A
 * term that resolves to nothing becomes a gap, never a silent drop, and a
 * resolved term never appears as a gap. ^decision ^resolution>}
 *
 * {<No lexical near-miss distance exists in the repo today — the LSP's
 * near-atom hints ride embedding cosine distance, which §1 of the contract
 * forbids at query time — so this suite pins the lint distance itself:
 * DL ≤ 1 with a uniqueness requirement (ambiguity gaps). The registry lint,
 * when it lands, adopts this same rule. ^assumption ^honesty>}
 *
 * ── The score algebra (§3.4), pinned exactly ─────────────────────────────────
 *
 * {<Hits are the maximal disjoint spans of the scope expansion: one hit per
 * distinct top-level sequence that inherits at least one resolved rag — what
 * queryScope's `top_id` grouping already computes. No new index. ^decision
 * ^reuse>}
 *
 * {<score(hit) = Σ over level-0 occurrences o of resolved rags inside the
 * hit of weight(rag(o)) × 1/(1 + dist(o)), plus a co-occurrence bonus of
 * (m − 1)/1 when m ≥ 2 distinct resolved rags meet on the hit. weight(r) =
 * documents/df(r): the corpus's ok-document count over the count of distinct
 * ok documents where r is written — a plain rarity IDF. dist(o) = containment
 * steps from the sequence o is written on up to the hit's maximal sequence,
 * so the tightest carriage weighs most and a deliberate repetition is data
 * (renown-spec §6.1) — each writing contributes. All arithmetic is the
 * goodwill exact-rational core's — `{numerator, denominator}` canonical
 * integer strings, reduced, no float anywhere. Ranking is score descending;
 * ties break by document path then span start, byte-stable across runs and
 * machines. ^decision ^ranking ^invariant>}
 *
 * {<Written-vs-inherited: a hit's why entry carries via "written" when any
 * counted occurrence of that rag sits on the maximal sequence itself, else
 * "inherited". why entries are sorted by rag and carry {rag, term,
 * resolution, via, weight}. ^decision ^explainability>}
 *
 * {<Gap spans are the tightest indexed sequences whose raw document slice
 * contains the gap term as a word, case-insensitive — the spans an adopted
 * rag would be written on. Proposals are proposals: recall never writes a
 * rag (§4 prohibition), so the suite never asserts any registry or corpus
 * mutation. ^decision ^self-improving>}
 *
 * ── The float sentinel (fixtures/float-order) ────────────────────────────────
 *
 * {<Seven writings of one weight-1 rag at containment distance 6 sum to
 * exactly 1 as rationals; as doubles, 7 × (1/7) accumulates to
 * 0.9999999999999998 in every summation order (forward, reverse, ascending,
 * descending — verified mechanically against IEEE-754 before this fixture
 * was frozen), while 1/2 + 1/4 + 1/4 is float-exact 1.0. The early block
 * carries the sevenths, the late block the dyadics: exact arithmetic ties
 * them and the path/span-start tie-break puts the early block first; any
 * float in the score ranks the late block strictly higher and reorders the
 * hits. The test would FAIL under IEEE-754 scoring in any accumulation
 * order. ^invariant ^determinism>}
 *
 * ── Seams and boundaries ─────────────────────────────────────────────────────
 *
 * {<`packages/renown-recall/src/{index,types,schema}.ts` and `package.json`
 * are protected boundary paths that land only at a ceremony (§7), so this
 * suite reaches the implementation through direct module paths —
 * `../src/recall.ts` (engine) and `../src/cli.ts` (the §2.1.2 `runCli`
 * seam) — loaded with the frozen router's own computed-specifier pattern so
 * `tsc` never resolves a module that does not exist yet. The engine is
 * synchronous: recall(handle, corpusRoot, question) over an indexed corpus,
 * house-shaped like queryScope. The CLI owns indexing: `runCli(["recall",
 * "--corpus", root, ...], env)` indexes the corpus incrementally (the
 * existing indexCorpus, per-corpus and digest-driven) before recalling,
 * reads only the env it is handed (§0 purity), and exits 0 with hits, 1 on
 * an answered recall with zero hits (the gap report is the value), 2 on
 * usage or environment failure — three verdicts that never collide. A usage
 * failure puts nothing on stdout; an environment failure may print the
 * house RX-class `{"ok":false,…}` line under --json but never a success
 * envelope. ^decision ^seam ^constraint>}
 *
 * {<§7's "two checkout depths" replay clause is an e2e/ceremony obligation;
 * the unit-level pins here are byte-identical envelopes across two runs with
 * a fresh index handle between them, plus the float sentinel. ^constraint
 * ^honesty>}
 *
 * {<Fixture facts (documents 4, failed 0; sequence ids and spans; df tideward
 * 2, saltmark 2, gap-report 1) were derived by running the real indexer and
 * queryScope over the staged fixtures, never hand-counted. ^evidence>}
 */
import { describe, expect, test } from "bun:test";
import { cpSync, mkdtempSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { parseRational, type Rational } from "../../../fleet/src/goodwill/rational.ts";
import { indexCorpus } from "../../renown-index/src/indexer.ts";
import { openIndex, type IndexHandle } from "../../renown-index/src/schema.ts";

// ─── The pinned envelope, as types (design mirror of the header) ─────────────

interface RecallSpan {
  readonly path: string;
  readonly startByte: number;
  readonly endByte: number;
  readonly startLine: number;
  readonly endLine: number;
}

type Resolution = "exact" | "family" | "near-miss";

interface RecallWhy {
  readonly rag: string;
  readonly term: string;
  readonly resolution: Resolution;
  readonly via: "written" | "inherited";
  readonly weight: Rational;
}

interface RecallHit {
  readonly sequenceId: string;
  readonly span: RecallSpan;
  readonly score: Rational;
  readonly why: readonly RecallWhy[];
}

interface RecallGap {
  readonly term: string;
  readonly lexeme: string;
  readonly spans: readonly RecallSpan[];
}

interface RecallResolved {
  readonly term: string;
  readonly rag: string;
  readonly resolution: Resolution;
}

interface RecallExplain {
  readonly rag: string;
  readonly weight: Rational;
  readonly df: number;
  readonly documents: number;
}

interface RecallEnvelope {
  readonly ok: true;
  readonly corpus: { readonly root: string; readonly documents: number; readonly failed: number };
  readonly query: { readonly text: string; readonly terms: readonly string[] };
  readonly resolved: readonly RecallResolved[];
  readonly hits: readonly RecallHit[];
  readonly gaps: readonly RecallGap[];
  readonly explain: readonly RecallExplain[];
}

// ─── Loading the not-yet-written implementation ──────────────────────────────

/**
 * {<The router's sanctioned computed-specifier pattern (renown-index cli.ts
 * §2.1.2): the specifier is a value, never a literal at the `import()` call
 * site, so the toolchain does not resolve the missing module and the absence
 * surfaces as one clear runtime failure per test. ^decision ^seam>}
 */
const RECALL_SPECIFIER: string = new URL("../src/recall.ts", import.meta.url).href;
const CLI_SPECIFIER: string = new URL("../src/cli.ts", import.meta.url).href;

type RecallFn = (handle: IndexHandle, corpusRoot: string, question: string) => unknown;
type RunCliFn = (
  argv: readonly string[],
  env: Readonly<Record<string, string | undefined>>,
) => Promise<number>;

async function loadRecall(): Promise<RecallFn> {
  try {
    const mod = (await import(RECALL_SPECIFIER)) as Record<string, unknown>;
    const fn = mod["recall"];
    if (typeof fn !== "function") throw new Error("module loads but exports no `recall`");
    return fn as RecallFn;
  } catch (error) {
    throw new Error(
      `renown-recall increment 1 is not implemented: ${RECALL_SPECIFIER} must export ` +
        `recall(handle, corpusRoot, question) (${error instanceof Error ? error.message : String(error)})`,
    );
  }
}

async function loadRunCli(): Promise<RunCliFn> {
  try {
    const mod = (await import(CLI_SPECIFIER)) as Record<string, unknown>;
    const fn = mod["runCli"];
    if (typeof fn !== "function") throw new Error("module loads but exports no `runCli`");
    return fn as RunCliFn;
  } catch (error) {
    throw new Error(
      `renown-recall increment 1 is not implemented: ${CLI_SPECIFIER} must export ` +
        `runCli([verb, ...rest], env) (${error instanceof Error ? error.message : String(error)})`,
    );
  }
}

// ─── Fixture corpora (staged in-repo; indexed with the real indexer) ─────────

const FIXTURE_CORPUS = fileURLToPath(new URL("./fixtures/corpus", import.meta.url));
const FIXTURE_FLOAT = fileURLToPath(new URL("./fixtures/float-order", import.meta.url));

/** Mechanically derived pins (see ^evidence in the header). */
const PIPELINE_TOP = "docs/pipeline.rn#b0-93";
const NESTED_TOP = "docs/nested.rn#b0-145";
const LEDGER_TOP = "docs/ledger.rn#b0-76";
const PIPELINE_SPAN: RecallSpan = { path: "docs/pipeline.rn", startByte: 0, endByte: 93, startLine: 1, endLine: 1 };
const NESTED_SPAN: RecallSpan = { path: "docs/nested.rn", startByte: 0, endByte: 145, startLine: 1, endLine: 1 };
const LEDGER_SPAN: RecallSpan = { path: "docs/ledger.rn", startByte: 0, endByte: 76, startLine: 1, endLine: 1 };
const STORAGE_SPAN: RecallSpan = { path: "docs/storage.rn", startByte: 0, endByte: 101, startLine: 1, endLine: 1 };
const FLOAT_EARLY_TOP = "float-order.rn#b0-171";
const FLOAT_LATE_TOP = "float-order.rn#b173-275";

const rat = (numerator: string, denominator: string): Rational => ({ numerator, denominator });
const ONE = rat("1", "1");
const TWO = rat("2", "1");
const FOUR = rat("4", "1");
const SIX = rat("6", "1");

interface Session {
  readonly handle: IndexHandle;
  readonly root: string;
  readonly home: string;
}

/** Index a corpus into a fresh SOVERAIN_HOME; existing green code only. */
function indexSession(corpusDir: string): Session {
  const home = mkdtempSync(join(tmpdir(), "recall-red-"));
  const env = { SOVERAIN_HOME: home };
  const handle = openIndex({ env });
  const outcome = indexCorpus(handle, corpusDir, env);
  if (!outcome.ok) throw new Error(`fixture corpus did not index: ${JSON.stringify(outcome.errors)}`);
  return { handle, root: realpathSync(corpusDir), home };
}

let mainSession: Session | null = null;
function main(): Session {
  if (mainSession === null) mainSession = indexSession(FIXTURE_CORPUS);
  return mainSession;
}

async function recallMain(question: string): Promise<RecallEnvelope> {
  // Session first: the fixture corpus must index with the REAL indexer even
  // in the red run, so a fixture defect surfaces as a suite bug today rather
  // than hiding behind the feature-absence failure.
  const session = main();
  const recall = await loadRecall();
  return recall(session.handle, session.root, question) as RecallEnvelope;
}

const keysOf = (value: unknown): readonly string[] => Object.keys(value as object).sort();

/** stdout/stderr capture for the runCli seam (fleet house pattern). */
async function captured(run: () => Promise<number>): Promise<{ code: number; stdout: string; stderr: string }> {
  const decoder = new TextDecoder();
  const originalOut = process.stdout.write;
  const originalErr = process.stderr.write;
  let stdout = "";
  let stderr = "";
  process.stdout.write = ((chunk: string | Uint8Array): boolean => {
    stdout += typeof chunk === "string" ? chunk : decoder.decode(chunk);
    return true;
  }) as typeof process.stdout.write;
  process.stderr.write = ((chunk: string | Uint8Array): boolean => {
    stderr += typeof chunk === "string" ? chunk : decoder.decode(chunk);
    return true;
  }) as typeof process.stderr.write;
  try {
    return { code: await run(), stdout, stderr };
  } finally {
    process.stdout.write = originalOut;
    process.stderr.write = originalErr;
  }
}

// ─── The envelope and the pipeline ───────────────────────────────────────────

describe("renown-recall/1: envelope and extraction", () => {
  test("the envelope carries exactly {ok, corpus, query, resolved, hits, gaps, explain}, typed as pinned", async () => {
    const envelope = await recallMain("tideward");

    expect(keysOf(envelope)).toEqual(["corpus", "explain", "gaps", "hits", "ok", "query", "resolved"]);
    expect(envelope.ok).toBe(true);

    expect(keysOf(envelope.corpus)).toEqual(["documents", "failed", "root"]);
    expect(envelope.corpus).toEqual({ root: main().root, documents: 4, failed: 0 });

    expect(keysOf(envelope.query)).toEqual(["terms", "text"]);
    expect(envelope.query).toEqual({ text: "tideward", terms: ["tideward"] });

    expect(envelope.resolved).toEqual([{ term: "tideward", rag: "tideward", resolution: "exact" }]);
    expect(envelope.gaps).toEqual([]);
    expect(envelope.explain).toEqual([{ rag: "tideward", weight: TWO, df: 2, documents: 4 }]);

    expect(envelope.hits.length).toBe(2);
    for (const hit of envelope.hits) {
      expect(keysOf(hit)).toEqual(["score", "sequenceId", "span", "why"]);
      expect(keysOf(hit.span)).toEqual(["endByte", "endLine", "path", "startByte", "startLine"]);
      expect(keysOf(hit.score)).toEqual(["denominator", "numerator"]);
      expect(typeof hit.score.numerator).toBe("string");
      expect(typeof hit.score.denominator).toBe("string");
      // Goodwill canonical form: reduced, sign-normalized integer strings.
      expect(parseRational(hit.score)).toEqual(hit.score);
      expect(hit.why.length).toBeGreaterThan(0);
      for (const why of hit.why) {
        expect(keysOf(why)).toEqual(["rag", "resolution", "term", "via", "weight"]);
        expect(parseRational(why.weight)).toEqual(why.weight);
      }
    }
  });

  test("term extraction lowercases, splits on non-word runs, drops stopwords, and keeps the multiset", async () => {
    const question = "The Tideward, the tideward—and REPLAY?";
    const envelope = await recallMain(question);
    expect(envelope.query.text).toBe(question);
    expect(envelope.query.terms).toEqual(["tideward", "tideward", "replay"]);
    // Deduplicated resolution table; the repeat stays in the multiset above.
    expect(envelope.resolved).toEqual([{ term: "tideward", rag: "tideward", resolution: "exact" }]);
    expect(envelope.gaps.map((gap) => gap.term)).toEqual(["replay"]);
  });
});

// ─── Determinism (§3.4's headline property) ──────────────────────────────────

describe("determinism", () => {
  test("the same corpus and query yield byte-identical envelopes across two runs and a fresh handle", async () => {
    const first = main();
    const recall = await loadRecall();
    const one = recall(first.handle, first.root, "tideward saltmark") as RecallEnvelope;
    expect(one.hits.length).toBe(3); // guard: an empty-vs-empty replay proves nothing

    const again = openIndex({ env: { SOVERAIN_HOME: first.home } });
    try {
      const two = recall(again, first.root, "tideward saltmark") as RecallEnvelope;
      expect(JSON.stringify(two)).toBe(JSON.stringify(one));
    } finally {
      again.close();
    }
  });

  test("exact rationals decide the order: the float-order sentinel ties and tie-breaks by span start", async () => {
    const session = indexSession(FIXTURE_FLOAT);
    const recall = await loadRecall();
    try {
      const envelope = recall(session.handle, session.root, "tideward") as RecallEnvelope;
      // Seven sevenths (early block) versus 1/2 + 1/4 + 1/4 (late block):
      // exactly 1 each. IEEE-754 doubles sum the sevenths to
      // 0.9999999999999998 in every accumulation order and the dyadics to
      // exactly 1.0, so a float-scored ranking puts the late block first and
      // fails these order pins; exact arithmetic ties them and span start
      // decides.
      expect(envelope.hits.length).toBe(2);
      expect(envelope.hits.map((hit) => hit.sequenceId)).toEqual([FLOAT_EARLY_TOP, FLOAT_LATE_TOP]);
      expect(envelope.hits[0]!.span.startByte).toBe(0);
      expect(envelope.hits[1]!.span.startByte).toBe(173);
      expect(envelope.hits[0]!.score).toEqual(ONE);
      expect(envelope.hits[1]!.score).toEqual(ONE);
      expect(typeof envelope.hits[0]!.score.numerator).toBe("string");
    } finally {
      session.handle.close();
    }
  });
});

// ─── Retrieval correctness (§7: the up-set and no more) ──────────────────────

describe("retrieval", () => {
  test("a query naming an existing rag returns exactly its up-set: the maximal disjoint carrier spans", async () => {
    const envelope = await recallMain("tideward");
    // pipeline.rn writes ^tideward on its top sequence; nested.rn inherits it
    // from a child. storage.rn merely SAYS "tideward" in prose — structural
    // recall must not grep it in — and ledger.rn is untouched.
    expect(new Set(envelope.hits.map((hit) => hit.sequenceId))).toEqual(new Set([PIPELINE_TOP, NESTED_TOP]));
    expect(envelope.hits.map((hit) => hit.span.path)).not.toContain("docs/storage.rn");
    expect(envelope.hits.map((hit) => hit.span.path)).not.toContain("docs/ledger.rn");
  });

  test("written beats inherited: containment divides the weight and the output distinguishes the two", async () => {
    const envelope = await recallMain("tideward");
    expect(envelope.hits.map((hit) => hit.sequenceId)).toEqual([PIPELINE_TOP, NESTED_TOP]);

    const [written, inherited] = envelope.hits;
    // weight(tideward) = documents/df = 4/2 = 2; written on the maximal
    // sequence: 2 × 1/(1+0) = 2. Inherited from one step down: 2 × 1/(1+1) = 1.
    expect(written!.span).toEqual(PIPELINE_SPAN);
    expect(written!.score).toEqual(TWO);
    expect(written!.why).toEqual([
      { rag: "tideward", term: "tideward", resolution: "exact", via: "written", weight: TWO },
    ]);
    expect(inherited!.span).toEqual(NESTED_SPAN);
    expect(inherited!.score).toEqual(ONE);
    expect(inherited!.why).toEqual([
      { rag: "tideward", term: "tideward", resolution: "exact", via: "inherited", weight: TWO },
    ]);
  });

  test("co-occurrence outranks either rag alone and equal scores tie-break by document path", async () => {
    const envelope = await recallMain("tideward saltmark");
    // nested.rn: saltmark written on top (2) + tideward inherited (1) +
    // co-occurrence bonus (m − 1 = 1) = 4. pipeline.rn and storage.rn score 2
    // each and tie; docs/pipeline.rn sorts before docs/storage.rn.
    expect(envelope.hits.map((hit) => hit.sequenceId)).toEqual([
      NESTED_TOP,
      PIPELINE_TOP,
      "docs/storage.rn#b0-101",
    ]);
    expect(envelope.hits.map((hit) => hit.score)).toEqual([FOUR, TWO, TWO]);

    const nested = envelope.hits[0]!;
    expect(nested.why).toEqual([
      { rag: "saltmark", term: "saltmark", resolution: "exact", via: "written", weight: TWO },
      { rag: "tideward", term: "tideward", resolution: "exact", via: "inherited", weight: TWO },
    ]);
    // The rarity table explains every resolved rag, sorted by rag.
    expect(envelope.explain).toEqual([
      { rag: "saltmark", weight: TWO, df: 2, documents: 4 },
      { rag: "tideward", weight: TWO, df: 2, documents: 4 },
    ]);
  });
});

// ─── Term→rag resolution (§3.2) ──────────────────────────────────────────────

describe("resolution ladder", () => {
  test("the hyphen family bridges a bigram: 'gap report' resolves to ^gap-report and consumes both terms", async () => {
    const envelope = await recallMain("the gap report");
    expect(envelope.query.terms).toEqual(["gap", "report"]);
    expect(envelope.resolved).toEqual([{ term: "gap report", rag: "gap-report", resolution: "family" }]);
    expect(envelope.gaps).toEqual([]); // neither word survives as a gap

    expect(envelope.hits.length).toBe(1);
    const hit = envelope.hits[0]!;
    expect(hit.sequenceId).toBe(LEDGER_TOP);
    expect(hit.span).toEqual(LEDGER_SPAN);
    expect(hit.score).toEqual(FOUR); // weight 4/1, written on the maximal sequence
    expect(hit.why).toEqual([
      { rag: "gap-report", term: "gap report", resolution: "family", via: "written", weight: FOUR },
    ]);
  });

  test("a unique near-miss within lint distance 1 resolves: 'tidewrd' finds ^tideward", async () => {
    const envelope = await recallMain("tidewrd");
    expect(envelope.resolved).toEqual([{ term: "tidewrd", rag: "tideward", resolution: "near-miss" }]);
    expect(envelope.gaps).toEqual([]);
    expect(new Set(envelope.hits.map((hit) => hit.sequenceId))).toEqual(new Set([PIPELINE_TOP, NESTED_TOP]));
    for (const hit of envelope.hits) {
      expect(hit.why.map((why) => why.resolution)).toEqual(["near-miss"]);
      expect(hit.why[0]!.weight).toEqual(TWO); // the ladder changes nothing about rarity
    }
  });
});

// ─── The gap report (§4) ─────────────────────────────────────────────────────

describe("gap report", () => {
  test("an unknown term answers zero hits AND a proposal naming the lexeme and its carrier spans", async () => {
    const envelope = await recallMain("harborfog");
    expect(envelope.ok).toBe(true);
    expect(envelope.hits).toEqual([]);
    expect(envelope.resolved).toEqual([]);
    expect(envelope.explain).toEqual([]);
    expect(envelope.gaps).toEqual([
      {
        term: "harborfog",
        lexeme: "harborfog",
        // The tightest sequences whose text says "harborfog": the spans an
        // adopted ^harborfog would be written on, in (path, startByte) order.
        spans: [PIPELINE_SPAN, STORAGE_SPAN],
      },
    ]);
    expect(keysOf(envelope.gaps[0]!)).toEqual(["lexeme", "spans", "term"]);
  });

  test("every term lands in exactly one of resolved or gaps: no silent drops, no gapped resolutions", async () => {
    // "confidence" is declared by the corpus registry but written nowhere:
    // it must RESOLVE (exact, against the declared name) and must not gap —
    // resolution and retrieval are different questions.
    const envelope = await recallMain("tideward harborfog confidence the");
    expect(envelope.query.terms).toEqual(["tideward", "harborfog", "confidence"]);
    expect(envelope.resolved).toEqual([
      { term: "tideward", rag: "tideward", resolution: "exact" },
      { term: "confidence", rag: "confidence", resolution: "exact" },
    ]);
    expect(envelope.gaps.map((gap) => gap.term)).toEqual(["harborfog"]);

    const resolvedTerms = new Set(envelope.resolved.map((entry) => entry.term));
    for (const gap of envelope.gaps) expect(resolvedTerms.has(gap.term)).toBe(false);
    expect([...resolvedTerms, ...envelope.gaps.map((gap) => gap.term)].sort()).toEqual(
      [...new Set(envelope.query.terms)].sort(),
    );
    // Unwritten rags have no posting list and therefore no rarity row.
    expect(envelope.explain).toEqual([{ rag: "tideward", weight: TWO, df: 2, documents: 4 }]);
    // Retrieval is untouched by the extra terms.
    expect(envelope.hits.map((hit) => hit.sequenceId)).toEqual([PIPELINE_TOP, NESTED_TOP]);
  });
});

// ─── The §7 mutation clause ──────────────────────────────────────────────────

describe("mutation", () => {
  test("removing one rag changes exactly the hits that rag carried — nothing else moves", async () => {
    const recall = await loadRecall();
    const baseline = await recallMain("tideward saltmark");

    const mutantRoot = mkdtempSync(join(tmpdir(), "recall-mutant-"));
    cpSync(FIXTURE_CORPUS, mutantRoot, { recursive: true });
    const storagePath = join(mutantRoot, "docs", "storage.rn");
    const storageSource = readFileSync(storagePath, "utf8");
    expect(storageSource).toContain(" ^saltmark");
    writeFileSync(storagePath, storageSource.replace(" ^saltmark", ""));

    const session = indexSession(mutantRoot);
    try {
      const mutated = recall(session.handle, session.root, "tideward saltmark") as RecallEnvelope;

      // storage.rn carried only the removed writing: its hit is gone.
      expect(mutated.hits.length).toBe(2);
      expect(mutated.hits.map((hit) => hit.span.path)).not.toContain("docs/storage.rn");

      // pipeline.rn carried no ^saltmark: its hit does not move by one byte.
      // (Definedness first, so a missing hit on both sides cannot satisfy the
      // byte-equality through JSON.stringify(undefined) === undefined.)
      const pipelineBefore = baseline.hits.find((hit) => hit.sequenceId === PIPELINE_TOP);
      const pipelineAfter = mutated.hits.find((hit) => hit.sequenceId === PIPELINE_TOP);
      expect(pipelineBefore).toBeDefined();
      expect(pipelineAfter).toBeDefined();
      expect(JSON.stringify(pipelineAfter)).toBe(JSON.stringify(pipelineBefore));

      // nested.rn carried the rag, so it changes in exactly the pinned way:
      // df(saltmark) 2 → 1 doubles the rarity weight (4/1), and the score
      // moves 4 → 1 + 4 + 1 = 6. The document count itself is unchanged.
      expect(mutated.corpus.documents).toBe(4);
      const nested = mutated.hits.find((hit) => hit.sequenceId === NESTED_TOP);
      expect(nested?.score).toEqual(SIX);
      expect(nested?.why).toEqual([
        { rag: "saltmark", term: "saltmark", resolution: "exact", via: "written", weight: FOUR },
        { rag: "tideward", term: "tideward", resolution: "exact", via: "inherited", weight: TWO },
      ]);
      expect(mutated.hits.map((hit) => hit.sequenceId)).toEqual([NESTED_TOP, PIPELINE_TOP]);
      // saltmark still resolves — it is still written in nested.rn — so the
      // mutation must not invent a gap.
      expect(mutated.gaps).toEqual([]);
    } finally {
      session.handle.close();
    }
  });
});

// ─── The §2.1.2 seam: runCli([verb, ...rest], env) ───────────────────────────

describe("runCli seam", () => {
  test("recall rides the future-package seam: verb-led argv, passed-in env, one JSON envelope line, exit 0", async () => {
    const runCli = await loadRunCli();
    const recall = await loadRecall();

    const home = mkdtempSync(join(tmpdir(), "recall-cli-"));
    const bogusHome = mkdtempSync(join(tmpdir(), "recall-cli-bogus-"));
    const env = { SOVERAIN_HOME: home };

    // §0 purity: only the env ARGUMENT may steer resolution. If the CLI read
    // process.env instead it would open an empty index under the bogus home,
    // find no corpus, and fail these pins.
    const hadOwn = Object.prototype.hasOwnProperty.call(process.env, "SOVERAIN_HOME");
    const previous = process.env["SOVERAIN_HOME"];
    process.env["SOVERAIN_HOME"] = bogusHome;
    try {
      // The CLI owns indexing: nothing has indexed this home yet.
      const result = await captured(() =>
        runCli(["recall", "--corpus", FIXTURE_CORPUS, "--json", "tideward", "saltmark"], env),
      );
      expect(result.code).toBe(0);

      // One envelope line, byte-equal to the engine's own answer, keys in
      // contract order.
      const session = indexSession(FIXTURE_CORPUS);
      try {
        const engine = recall(session.handle, session.root, "tideward saltmark") as RecallEnvelope;
        expect(result.stdout).toBe(`${JSON.stringify(engine)}\n`);
      } finally {
        session.handle.close();
      }
      expect(result.stdout.startsWith('{"ok":true,"corpus":')).toBe(true);
    } finally {
      if (hadOwn) process.env["SOVERAIN_HOME"] = previous;
      else delete process.env["SOVERAIN_HOME"];
    }
  });

  test("three verdicts never collide: hits exit 0, an answered gap-only recall exits 1, usage exits 2", async () => {
    const runCli = await loadRunCli();

    // (1) Zero hits is an ANSWER — the gap report is the value: exit 1 with
    // the full envelope still on stdout.
    const gapHome = mkdtempSync(join(tmpdir(), "recall-cli-gap-"));
    const gapOnly = await captured(() =>
      runCli(["recall", "--corpus", FIXTURE_CORPUS, "--json", "harborfog"], { SOVERAIN_HOME: gapHome }),
    );
    expect(gapOnly.code).toBe(1);
    const envelope = JSON.parse(gapOnly.stdout) as RecallEnvelope;
    expect(envelope.ok).toBe(true);
    expect(envelope.hits).toEqual([]);
    expect(envelope.gaps.map((gap) => gap.term)).toEqual(["harborfog"]);

    // (2) A missing question is a usage error: exit 2, NOTHING on stdout.
    const usageHome = mkdtempSync(join(tmpdir(), "recall-cli-usage-"));
    const usage = await captured(() =>
      runCli(["recall", "--corpus", FIXTURE_CORPUS, "--json"], { SOVERAIN_HOME: usageHome }),
    );
    expect(usage.code).toBe(2);
    expect(usage.stdout).toBe("");
    expect(usage.stderr.length).toBeGreaterThan(0);

    // (3) An unresolvable corpus is an environment error: exit 2, and no
    // failure ever masquerades as an answer — stdout carries no success
    // envelope (an RX-class `{"ok":false,…}` line is the house-sanctioned
    // shape under --json; a bare stderr report is equally acceptable).
    const envHome = mkdtempSync(join(tmpdir(), "recall-cli-env-"));
    const missing = await captured(() =>
      runCli(["recall", "--corpus", join(FIXTURE_CORPUS, "no-such-dir"), "--json", "tideward"], {
        SOVERAIN_HOME: envHome,
      }),
    );
    expect(missing.code).toBe(2);
    expect(missing.stdout).not.toContain('"ok":true');
    expect(missing.stdout).not.toContain('"hits"');
  });

  test("human output names every hit without leaking the JSON shape", async () => {
    const runCli = await loadRunCli();
    const home = mkdtempSync(join(tmpdir(), "recall-cli-human-"));
    const result = await captured(() =>
      runCli(["recall", "--corpus", FIXTURE_CORPUS, "tideward"], { SOVERAIN_HOME: home }),
    );
    expect(result.code).toBe(0);
    expect(result.stdout).toContain("docs/pipeline.rn");
    expect(result.stdout).toContain("docs/nested.rn");
    expect(result.stdout.startsWith("{")).toBe(false);
  });
});

// ─── Source hygiene: recall.ts must stay grep-visible (Track R plan §2, R4) ──

describe("source hygiene", () => {
  test("recall.ts carries no raw NUL byte: grep (and git diff) must see it as text, never binary", () => {
    // {<Pin, by construction rather than by inspection: a single raw NUL byte
    // once made every plain-text tool classify this file as binary — the
    // RAG-replacement engine's own core file, opaque to the very search
    // policy it exists to serve. The fix is the `\u0000` JS/TS escape
    // (byte-identical runtime string); this test pins the fix. ^invariant
    // ^grep-visible>}
    const source = readFileSync(fileURLToPath(new URL("../src/recall.ts", import.meta.url)));
    expect(source.includes(0)).toBe(false);
  });
});
