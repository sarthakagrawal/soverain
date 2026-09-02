/**
 * RED contract: `renown recall` increment 2 — rag provenance adoption and the
 * optimal-set ledger. Law: renown/rag-system.rn §2 (meta-invisibility), §3
 * (immediate, marked adoption), §4 (every analysis records the optimal set).
 * Contract: specs/contracts/rag-provenance-interfaces.rn §1 (adoption writer),
 * §2 (regression pin), §3 (ledger), §4 (analyze), §5 (acceptance). Authored
 * under ADR-0029 (Fable designs by writing the suite) and ADR-0030 (this prose
 * is renown). Increment 1 (`test/recall.test.ts`, 15 green) is extended, never
 * rewritten: its envelope, exit verdicts, and seam stay frozen.
 *
 * {<This suite is the design. Every test is RED against current main for want
 * of the `--adopt` writer, `src/ledger.ts`, and `src/analyze.ts`; none is
 * vacuous — each asserts positive bytes, positive counts, or exact rational
 * values that a no-op writer, an empty return, or a usage-error exit cannot
 * satisfy. Implementation lands in NON-protected files — `src/adopt.ts`,
 * `src/ledger.ts`, `src/analyze.ts`, and an extension of the landed
 * `src/cli.ts` — never `src/{index,types,schema}.ts` or `package.json`, which
 * are ceremony-only (recall-interfaces §7). ^decision ^contract>}
 *
 * ── The adoption writer (contract §1) ────────────────────────────────────────
 *
 * {<`recall --adopt` writes every gap proposal of the run onto its proposed
 * spans. The emission per adopted instance is byte-pinned: one space, then
 * `^<lexeme>(ai-authored,model-<slug>,effort-<slug>,provisional,policy-machine-adoption)`,
 * inserted immediately before the proposed sequence's closing `>}` — the
 * meta-rags in exactly that FIXED order, comma-joined with no spaces (the
 * grammar's own meta-tree continuation: a comma continues only when a name
 * letter follows, parse.ts scanTagList). Appending before the close appends to
 * the sequence's rag list without touching one existing byte of prose or of
 * any existing rag token, and it parses today: the staged post-adoption bytes
 * were indexed by the real indexer while authoring this suite — 4 documents,
 * 0 failed. ^decision ^emission ^append-only>}
 *
 * {<The adopting process's declared identity is the env triple
 * `SOVERAIN_MODEL`, `SOVERAIN_EFFORT`, `SOVERAIN_ADOPTED_AT` — read from the
 * `env` ARGUMENT only (§0 purity), never inferred, never process.env. Model
 * and effort are the contract's fail-closed pair; the adoption instant is
 * identity too, because the adoption log below is byte-replay-pinned and an
 * ambient clock could never reproduce it. Any missing member of the triple
 * fails the whole run LOUDLY — the failure names the missing declaration —
 * and writes NOTHING: no document byte moves, no `.renown/` appears. No
 * partial write exists even with several spans proposed. ^decision
 * ^attribution ^fail-closed>}
 *
 * {<Alongside the corpus write, the writer appends one JSONL line per adopted
 * instance to `<corpusRoot>/.renown/analysis/adoptions.jsonl`, in (path, span
 * start) order: `{"path","lexeme","model","effort","adopted"}` with `adopted`
 * the declared SOVERAIN_ADOPTED_AT. This is the durable adoption instant the
 * law's §4 age-correlation needs — the corpus itself must not carry it, since
 * the meta-rag set is closed and fixed. The walk never descends into dot
 * directories (indexer.ts pin 1), so `.renown/` never pollutes the index or
 * the document counts. ^decision ^adoption-log ^measurable>}
 *
 * {<Idempotence, keyed by (span, lexeme): a second `--adopt` run over the
 * adopted corpus changes NOTHING — the whole tree (documents and
 * adoptions.jsonl alike) is byte-identical, pinned by a recursive sha256 tree
 * digest. The second run still answers: the adopted lexeme now resolves, hits
 * ride the frozen verdict table (exit 0), and the gap report is empty.
 * Without `--adopt`, behavior is the landed increment 1, bit for bit — the
 * frozen seven-key envelope is asserted unchanged on every adopt run too.
 * ^invariant ^idempotent>}
 *
 * ── The regression pin (law §2, contract §2) ─────────────────────────────────
 *
 * {<After adoption, a corpus-wide recall for `provisional` returns ONLY the
 * sequence where `^provisional` is written FIRST-ORDER — never the adopted
 * carriers, whose `^provisional` lives in a meta-tree. The pin cannot pass
 * vacuously in either direction: the fixture holds one genuine first-order
 * `^provisional` sequence (an implementation returning nothing fails) AND
 * three provisional-carrying sequences — two written by the adoption under
 * test plus one pre-baked carrier staged in the fixture bytes (an
 * implementation returning carriers fails), and the same test proves the
 * carriers exist by reading them back through the sanctioned direct
 * provenance path, `inspectReverse`. ^invariant ^meta-invisibility
 * ^regression-pin>}
 *
 * {<Verified in source while authoring, not assumed: meta-rags are stored
 * with `target_kind='rag'` (renown-index/src/indexer.ts:382, `targetKind:
 * isRag(target) ? "rag" : "sequence"`), and both cross-sequence searches
 * select occurrences at `target_kind='sequence'` only — queryWritten
 * (renown-index/src/query.ts:986) and queryScope (query.ts:1036) both call
 * `selectOccurrences(context, plan, "sequence")`, whose SQL filters
 * `o.target_kind = ?` (query.ts:763). recall retrieves through queryScope
 * (recall.ts:431), so nothing in the retrieval path needs changing — which is
 * what makes this a REGRESSION pin, not a feature. The one path that reads
 * `target_kind='rag'` rows is inspectReverse (query.ts:1140), the "ask for
 * provenance directly" verb the law's §2 rationale names. ^evidence
 * ^unchanged>}
 *
 * ── The optimal-set ledger (law §4, contract §3) ─────────────────────────────
 *
 * {<Recording rides an explicit seam, `recordAnalysis(handle, corpusRoot,
 * {envelope, judgement, timestamp, ledgerPath?})` in `src/ledger.ts` — never
 * ambient on every recall, so existing callers stay untouched; the sprint
 * runner (out of scope, contract §5) is the caller that makes every sprint
 * query an analysis run. Default ledgerPath is the contract's
 * `<corpusRoot>/.renown/analysis/optimal-sets.jsonl`, created as needed,
 * APPENDED one record per call. The function returns the record it wrote,
 * byte-equal to the appended line. ^decision ^seam ^ledger>}
 *
 * {<The record, keys in this serialized order:
 * {query, corpusDigest, returned, optimal, judge, reason, timestamp}.
 *   query        the envelope's question verbatim.
 *   corpusDigest 64 lowercase hex chars over the indexed corpus content —
 *                recipe free, behavior pinned: identical across replays of an
 *                unchanged corpus, different after any document byte changes.
 *   returned     the envelope's hits in order, each member
 *                {sequenceId, provisional} when established or
 *                {sequenceId, provisional, model, effort, adopted} when
 *                provisional.
 *   optimal      the judged member list in judged order (same member shapes),
 *                or null when no judgement was supplied.
 *   judge        {kind:"human", id} | {kind:"model", model, effort}; null on
 *                an unjudged record.
 *   reason       non-empty string on an unjudged record; null when judged.
 *   timestamp    the caller's string, verbatim — the writer owns no clock.
 * ^decision ^record>}
 *
 * {<Per-member status is DERIVED from the meta-tree at judgement time (so the
 * record survives later promotion): a member is provisional exactly when
 * EVERY occurrence contributing to that hit carries `^provisional` in its
 * meta-tree — a hit with any established contributor would still have been
 * returned in a world without machine annotation, so crediting it to the
 * machine would corrupt the §4 measurement. model/effort come from the
 * member's `^model-*`/`^effort-*` meta-rags; `adopted` from the adoption
 * log's first (path, lexeme) match, and null when no adoption record exists
 * (a pre-baked or hand-marked carrier) — derived, never invented. ^decision
 * ^status-semantics ^honesty>}
 *
 * {<The judgement is an INPUT. A call without one records `optimal: null`
 * WITH a caller-supplied non-empty reason and a null judge — never a
 * fabricated judgement, never an empty-array stand-in; a call with neither
 * judgement nor reason fails loudly and appends nothing. ^constraint
 * ^honesty>}
 *
 * ── The analysis verb (law §4, contract §4) ──────────────────────────────────
 *
 * {<`analyzeLedger(ledgerPath)` in `src/analyze.ts` is pure counting over the
 * one file — no index, no corpus, no model. Envelope, keys in this serialized
 * order: {ok, ledger, provisional, precision, recall, byModel, byEffort,
 * byAge}. ledger = {path, records, judged, unjudged}. provisional counts
 * provisional members over ALL records' returned sets and over the judged
 * records' optimal sets. precision/recall = {included, excluded}, micro-
 * averaged over judged records: included over the sets as recorded, excluded
 * with provisional members dropped from BOTH sides — the world without
 * machine annotation. Intersection is by sequenceId. Every ratio is a
 * goodwill exact rational {numerator, denominator}, canonical and reduced —
 * no float touches any published number. ^decision ^measurable ^determinism>}
 *
 * {<Breakdowns count provisional members of JUDGED records only (an unjudged
 * appearance evidences nothing about helpfulness): rows {model|effort|bucket,
 * returned, inOptimal, helpfulness = inOptimal/returned as a canonical
 * rational}, byModel/byEffort sorted by slug ascending; byAge in the fixed
 * bucket order day, week, older, unknown with empty buckets omitted. Age =
 * seconds(record.timestamp) − seconds(member.adopted) over ISO-8601 UTC:
 * day 0 ≤ age < 86400, week 86400 ≤ age < 604800, older age ≥ 604800 (the
 * fixture pins the 604800 boundary as older), unknown when adopted is null.
 * ^decision ^buckets>}
 *
 * {<The verb rides the landed seam: `runCli(["recall", "analyze", "--ledger",
 * path, "--json"], env)` prints one line, byte-equal to
 * JSON.stringify(analyzeLedger(path)), exit 0; a missing --ledger is a usage
 * failure (exit 2, empty stdout); an unreadable ledger is an environment
 * failure (exit 2, no success envelope) — the increment-1 verdicts, reused,
 * never colliding. ^decision ^seam ^exit-codes>}
 *
 * ── Evidence ─────────────────────────────────────────────────────────────────
 *
 * {<Every pinned id, span, score, and byte literal below was derived by
 * running the real indexer, the landed recall engine, and
 * queryScope/inspectReverse over the staged fixtures (both corpora: 4
 * documents, 0 failed) and over a hand-staged copy of the exact pinned
 * post-adoption bytes — never hand-counted. The pinned emission is therefore
 * proven parseable and proven meta-invisible against today's main before any
 * implementation exists. ^evidence>}
 */
import { describe, expect, test } from "bun:test";
import { createHash } from "node:crypto";
import {
  cpSync,
  existsSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  realpathSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { parseRational, type Rational } from "../../../fleet/src/goodwill/rational.ts";
import { indexCorpus } from "../../renown-index/src/indexer.ts";
import { inspectReverse, parseSelector } from "../../renown-index/src/query.ts";
import { openIndex, type IndexHandle } from "../../renown-index/src/schema.ts";
import { recall, type RecallEnvelope } from "../src/recall.ts";

// ─── The designed shapes (mirrors of the header; nothing imports them yet) ───

interface EstablishedMember {
  readonly sequenceId: string;
  readonly provisional: false;
}

interface ProvisionalMember {
  readonly sequenceId: string;
  readonly provisional: true;
  readonly model: string;
  readonly effort: string;
  readonly adopted: string | null;
}

type LedgerMember = EstablishedMember | ProvisionalMember;

type LedgerJudge =
  | { readonly kind: "human"; readonly id: string }
  | { readonly kind: "model"; readonly model: string; readonly effort: string };

interface LedgerRecord {
  readonly query: string;
  readonly corpusDigest: string;
  readonly returned: readonly LedgerMember[];
  readonly optimal: readonly LedgerMember[] | null;
  readonly judge: LedgerJudge | null;
  readonly reason: string | null;
  readonly timestamp: string;
}

type LedgerJudgement =
  | { readonly optimal: readonly string[]; readonly judge: LedgerJudge }
  | { readonly optimal: null; readonly reason: string };

interface RecordAnalysisInput {
  readonly envelope: RecallEnvelope;
  readonly judgement: LedgerJudgement;
  readonly timestamp: string;
  readonly ledgerPath?: string;
}

interface BreakdownRow {
  readonly returned: number;
  readonly inOptimal: number;
  readonly helpfulness: Rational;
}

interface AnalyzeEnvelope {
  readonly ok: true;
  readonly ledger: {
    readonly path: string;
    readonly records: number;
    readonly judged: number;
    readonly unjudged: number;
  };
  readonly provisional: { readonly returned: number; readonly inOptimal: number };
  readonly precision: { readonly included: Rational; readonly excluded: Rational };
  readonly recall: { readonly included: Rational; readonly excluded: Rational };
  readonly byModel: readonly (BreakdownRow & { readonly model: string })[];
  readonly byEffort: readonly (BreakdownRow & { readonly effort: string })[];
  readonly byAge: readonly (BreakdownRow & { readonly bucket: string })[];
}

// ─── Loading the not-yet-written implementation ──────────────────────────────

/**
 * {<The router's sanctioned computed-specifier pattern, exactly as increment
 * 1's suite used it: the specifier is a value, never a literal at the
 * `import()` call site, so the toolchain does not resolve the missing module
 * and the absence surfaces as one clear runtime failure per test. ^decision
 * ^seam>}
 */
const CLI_SPECIFIER: string = new URL("../src/cli.ts", import.meta.url).href;
const LEDGER_SPECIFIER: string = new URL("../src/ledger.ts", import.meta.url).href;
const ANALYZE_SPECIFIER: string = new URL("../src/analyze.ts", import.meta.url).href;

type RunCliFn = (
  argv: readonly string[],
  env: Readonly<Record<string, string | undefined>>,
) => Promise<number>;
type RecordAnalysisFn = (
  handle: IndexHandle,
  corpusRoot: string,
  input: RecordAnalysisInput,
) => LedgerRecord;
type AnalyzeFn = (ledgerPath: string) => AnalyzeEnvelope;

async function loadExport<T>(specifier: string, name: string, shape: string): Promise<T> {
  try {
    const mod = (await import(specifier)) as Record<string, unknown>;
    const fn = mod[name];
    if (typeof fn !== "function") throw new Error(`module loads but exports no \`${name}\``);
    return fn as T;
  } catch (error) {
    throw new Error(
      `renown-recall increment 2 is not implemented: ${specifier} must export ${shape} ` +
        `(${error instanceof Error ? error.message : String(error)})`,
    );
  }
}

const loadRunCli = (): Promise<RunCliFn> =>
  loadExport<RunCliFn>(CLI_SPECIFIER, "runCli", "runCli([verb, ...rest], env)");
const loadRecordAnalysis = (): Promise<RecordAnalysisFn> =>
  loadExport<RecordAnalysisFn>(
    LEDGER_SPECIFIER,
    "recordAnalysis",
    "recordAnalysis(handle, corpusRoot, {envelope, judgement, timestamp, ledgerPath?})",
  );
const loadAnalyze = (): Promise<AnalyzeFn> =>
  loadExport<AnalyzeFn>(ANALYZE_SPECIFIER, "analyzeLedger", "analyzeLedger(ledgerPath)");

// ─── Fixtures and mechanically derived pins (see ^evidence in the header) ────

const FIXTURE_ADOPT = fileURLToPath(new URL("./fixtures/provenance/corpus", import.meta.url));
const FIXTURE_JUDGED = fileURLToPath(new URL("./fixtures/provenance/judged", import.meta.url));
const FIXTURE_LEDGER = fileURLToPath(
  new URL("./fixtures/provenance/ledger/optimal-sets.jsonl", import.meta.url),
);

const ADOPTED_AT = "2026-08-20T09:00:00Z";

/** The pinned byte emission, applied to the two proposed spans. */
const QUAY_ADOPTED =
  "{<The brinewatch relay hands the quay report to the harbormaster. ^quay-report" +
  " ^brinewatch(ai-authored,model-fable,effort-max,provisional,policy-machine-adoption)>}\n";
const MOLE_ADOPTED =
  "{<Landward stations. {<The brinewatch beacon sweeps the mole at dusk." +
  " ^brinewatch(ai-authored,model-fable,effort-max,provisional,policy-machine-adoption)>}" +
  " The seaward arm closes the ledger. ^mole-ledger>}\n";

/** One line per adopted instance, (path, span start) order, keys pinned. */
const ADOPTIONS_EXPECTED =
  '{"path":"docs/mole.rn","lexeme":"brinewatch","model":"fable","effort":"max","adopted":"2026-08-20T09:00:00Z"}\n' +
  '{"path":"docs/quay.rn","lexeme":"brinewatch","model":"fable","effort":"max","adopted":"2026-08-20T09:00:00Z"}\n';

/** Post-adoption identities (derived by indexing the staged adopted bytes). */
const QUAY_TOP_ADOPTED = "docs/quay.rn#b0-164";
const MOLE_TOP_ADOPTED = "docs/mole.rn#b0-205";
const FIRST_ORDER_TOP = "docs/first-order.rn#b0-80";

/** Judged-corpus identities (derived by indexing the staged fixture). */
const JETTY_TOP = "docs/jetty.rn#b0-142";
const BERM_TOP = "docs/berm.rn#b0-135";
const GROYNE_TOP = "docs/groyne.rn#b0-135";
const KELP_TOP = "docs/kelp.rn#b0-59";

const rat = (numerator: string, denominator: string): Rational => ({ numerator, denominator });

const keysOf = (value: unknown): readonly string[] => Object.keys(value as object).sort();
const keyOrder = (value: unknown): readonly string[] => Object.keys(value as object);

// ─── Helpers (existing green machinery only) ─────────────────────────────────

/** stdout/stderr capture for the runCli seam (fleet house pattern). */
async function captured(
  run: () => Promise<number>,
): Promise<{ code: number; stdout: string; stderr: string }> {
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

/** Recursive sha256 over (relative path, bytes), dot entries included. */
function treeDigest(root: string): string {
  const hash = createHash("sha256");
  const descend = (directory: string, prefix: string): void => {
    const entries = [...readdirSync(directory, { withFileTypes: true })].sort((a, b) =>
      a.name < b.name ? -1 : a.name > b.name ? 1 : 0,
    );
    for (const entry of entries) {
      const relative = prefix === "" ? entry.name : `${prefix}/${entry.name}`;
      const absolute = join(directory, entry.name);
      if (entry.isDirectory()) descend(absolute, relative);
      else if (entry.isFile()) {
        hash.update(relative);
        hash.update("\0");
        hash.update(readFileSync(absolute));
        hash.update("\0");
      }
    }
  };
  descend(root, "");
  return hash.digest("hex");
}

function copyToTmp(fixture: string, prefix: string): string {
  const root = mkdtempSync(join(tmpdir(), prefix));
  cpSync(fixture, root, { recursive: true });
  return root;
}

interface Session {
  readonly handle: IndexHandle;
  readonly root: string;
  readonly home: string;
  readonly env: Record<string, string>;
}

/** Copy the judged fixture to tmp and index it with the real indexer. */
function judgedSession(): Session {
  const root = copyToTmp(FIXTURE_JUDGED, "provenance-judged-");
  const home = mkdtempSync(join(tmpdir(), "provenance-home-"));
  const env = { SOVERAIN_HOME: home };
  const handle = openIndex({ env });
  const outcome = indexCorpus(handle, root, env);
  if (!outcome.ok) throw new Error(`fixture corpus did not index: ${JSON.stringify(outcome.errors)}`);
  return { handle, root: realpathSync(root), home, env };
}

interface AdoptedSession extends Session {
  readonly firstRun: { readonly code: number; readonly stdout: string; readonly stderr: string };
}

/**
 * The one adoption this suite performs: a tmp copy of the adoption fixture,
 * one `--adopt` run under the full declared identity, then a reindex of the
 * mutated corpus through the existing incremental indexer. Memoized: the
 * adoption tests each assert their own slice of the outcome.
 */
let adoptedShared: AdoptedSession | null = null;
async function adopted(): Promise<AdoptedSession> {
  if (adoptedShared !== null) return adoptedShared;
  const runCli = await loadRunCli();
  const root = copyToTmp(FIXTURE_ADOPT, "provenance-adopt-");
  const home = mkdtempSync(join(tmpdir(), "provenance-home-"));
  const env: Record<string, string> = {
    SOVERAIN_HOME: home,
    SOVERAIN_MODEL: "fable",
    SOVERAIN_EFFORT: "max",
    SOVERAIN_ADOPTED_AT: ADOPTED_AT,
  };
  const firstRun = await captured(() =>
    runCli(["recall", "--corpus", root, "--adopt", "--json", "brinewatch"], env),
  );
  if (firstRun.code !== 1) {
    throw new Error(
      "renown-recall increment 2 is not implemented: the --adopt run must answer the " +
        `gap-only recall (frozen exit 1) after writing the adoption; got exit ${firstRun.code} ` +
        `(stderr: ${firstRun.stderr.trim()})`,
    );
  }
  const handle = openIndex({ env });
  const outcome = indexCorpus(handle, root, env);
  if (!outcome.ok) {
    throw new Error(`adopted corpus did not reindex: ${JSON.stringify(outcome.errors)}`);
  }
  adoptedShared = { handle, root: realpathSync(root), home, env, firstRun };
  return adoptedShared;
}

const readLines = (path: string): readonly string[] => {
  const content = readFileSync(path, "utf8");
  expect(content.endsWith("\n")).toBe(true);
  return content.slice(0, -1).split("\n");
};

/** Every {numerator, denominator} object reachable inside a value. */
function collectRationals(value: unknown, found: Rational[] = []): readonly Rational[] {
  if (Array.isArray(value)) {
    for (const item of value) collectRationals(item, found);
    return found;
  }
  if (typeof value === "object" && value !== null) {
    const record = value as Record<string, unknown>;
    if (typeof record["numerator"] === "string" && typeof record["denominator"] === "string") {
      found.push({ numerator: record["numerator"], denominator: record["denominator"] });
      return found;
    }
    for (const key of Object.keys(record)) collectRationals(record[key], found);
  }
  return found;
}

// ─── The adoption writer (contract §1) ───────────────────────────────────────

describe("adoption writer (--adopt)", () => {
  test("the candidate rag lands on each proposed span with the fixed meta-rag order, byte-deterministically, and the frozen envelope still answers", async () => {
    const session = await adopted();

    // The frozen verdicts and envelope are untouched by --adopt: this run's
    // recall found only the gap, so it exits 1 with the full envelope.
    expect(session.firstRun.code).toBe(1);
    const envelope = JSON.parse(session.firstRun.stdout) as RecallEnvelope;
    expect(envelope.ok).toBe(true);
    expect(keysOf(envelope)).toEqual([
      "corpus",
      "explain",
      "gaps",
      "hits",
      "ok",
      "query",
      "resolved",
    ]);
    expect(envelope.hits).toEqual([]);
    expect(envelope.gaps.length).toBe(1);
    expect(envelope.gaps[0]!.term).toBe("brinewatch");
    expect(envelope.gaps[0]!.spans.length).toBe(2); // mole inner + quay top

    // The write, byte for byte: one space, the lexeme, the five meta-rags in
    // the FIXED order, immediately before the sequence close. Existing rags
    // (^quay-report) keep every byte and their position.
    expect(readFileSync(join(session.root, "docs/quay.rn"), "utf8")).toBe(QUAY_ADOPTED);

    // Documents that proposed nothing do not move by one byte.
    for (const untouched of ["docs/first-order.rn", "docs/anchorage.rn"]) {
      expect(readFileSync(join(session.root, untouched), "utf8")).toBe(
        readFileSync(join(FIXTURE_ADOPT, untouched), "utf8"),
      );
    }

    // The adoption log: one line per adopted instance, (path, span start)
    // order, pinned keys, the declared identity and instant verbatim.
    expect(readFileSync(join(session.root, ".renown/analysis/adoptions.jsonl"), "utf8")).toBe(
      ADOPTIONS_EXPECTED,
    );
  });

  test("span-exactness: the tightest carrier takes the rag — the nested inner sequence, never its parent", async () => {
    const session = await adopted();
    const mole = readFileSync(join(session.root, "docs/mole.rn"), "utf8");
    expect(mole).toBe(MOLE_ADOPTED);
    // The outer sequence also contains the term, but it holds the inner
    // carrier, so it was never proposed: exactly one writing exists.
    expect((mole.match(/\^brinewatch/g) ?? []).length).toBe(1);
    expect(mole.endsWith("The seaward arm closes the ledger. ^mole-ledger>}\n")).toBe(true);
  });

  test("fail-closed attribution: a missing identity declaration fails loudly, names itself, and writes nothing at all", async () => {
    const runCli = await loadRunCli();
    const root = copyToTmp(FIXTURE_ADOPT, "provenance-failclosed-");
    const before = treeDigest(root);

    const variants: readonly { readonly omit: string; readonly names: RegExp }[] = [
      { omit: "SOVERAIN_EFFORT", names: /SOVERAIN_EFFORT/i },
      { omit: "SOVERAIN_MODEL", names: /SOVERAIN_MODEL/i },
      { omit: "SOVERAIN_ADOPTED_AT", names: /SOVERAIN_ADOPTED_AT/i },
    ];
    for (const variant of variants) {
      const env: Record<string, string> = {
        SOVERAIN_HOME: mkdtempSync(join(tmpdir(), "provenance-home-")),
        SOVERAIN_MODEL: "fable",
        SOVERAIN_EFFORT: "max",
        SOVERAIN_ADOPTED_AT: ADOPTED_AT,
      };
      delete env[variant.omit];

      const result = await captured(() =>
        runCli(["recall", "--corpus", root, "--adopt", "--json", "brinewatch"], env),
      );
      expect(result.code).toBe(2);
      // Loud means actionable: the failure names the exact missing
      // declaration, on stderr or in the house `{"ok":false,…}` line.
      expect(result.stderr + result.stdout).toMatch(variant.names);
      expect(result.stdout).not.toContain('"ok":true');

      // NOTHING was written: not one byte across the tree — with two spans
      // proposed, this is also the no-partial-write pin — and no `.renown/`.
      expect(treeDigest(root)).toBe(before);
      expect(existsSync(join(root, ".renown"))).toBe(false);
    }
  });

  test("idempotence keyed by (span, lexeme): the second --adopt run answers with hits and changes zero bytes", async () => {
    const session = await adopted();
    const runCli = await loadRunCli();
    const afterFirst = treeDigest(session.root);

    const second = await captured(() =>
      runCli(["recall", "--corpus", session.root, "--adopt", "--json", "brinewatch"], session.env),
    );
    // The lexeme now resolves — the frozen verdict table gives the run hits
    // and exit 0 — and there is nothing left to adopt.
    expect(second.code).toBe(0);
    const envelope = JSON.parse(second.stdout) as RecallEnvelope;
    expect(envelope.hits.map((hit) => hit.sequenceId)).toEqual([QUAY_TOP_ADOPTED, MOLE_TOP_ADOPTED]);
    expect(envelope.gaps).toEqual([]);

    // Byte-identical corpus: every document AND the adoption log.
    expect(treeDigest(session.root)).toBe(afterFirst);
  });
});

// ─── The regression pin (law §2, contract §2) ────────────────────────────────

describe("meta-invisibility regression pin", () => {
  test("after adoption, a corpus-wide recall for ^provisional returns ONLY the first-order writing — and the carriers provably exist", async () => {
    const session = await adopted();

    // The search side: exactly the one sequence where ^provisional is written
    // first-order. An implementation that returns nothing fails here…
    const envelope = recall(session.handle, session.root, "provisional");
    expect(envelope.hits.length).toBe(1);
    expect(envelope.hits[0]!.sequenceId).toBe(FIRST_ORDER_TOP);
    expect(envelope.hits[0]!.why).toEqual([
      {
        rag: "provisional",
        term: "provisional",
        resolution: "exact",
        via: "written",
        weight: rat("4", "1"),
      },
    ]);
    // …and one that leaks meta-rags into retrieval fails here: none of the
    // three provisional-carrying sequences may answer.
    const paths = envelope.hits.map((hit) => hit.span.path);
    for (const carrier of ["docs/quay.rn", "docs/mole.rn", "docs/anchorage.rn"]) {
      expect(paths).not.toContain(carrier);
    }

    // The provenance side, read the sanctioned direct way: the provisional
    // meta-rags EXIST — the two adopted instances plus the pre-baked carrier —
    // so the exclusion above is discriminating, not vacuous.
    const selector = parseSelector("provisional");
    if (!selector.ok) throw new Error("^provisional must parse as a selector");
    const reverse = inspectReverse(session.handle, session.root, selector.selector);
    if (!reverse.ok) throw new Error(`inspectReverse failed: ${JSON.stringify(reverse.errors)}`);
    expect(
      reverse.matches.map((match) => ({
        name: match.occurrence.name,
        path: match.occurrence.span.path,
      })),
    ).toEqual([
      { name: "anchorage", path: "docs/anchorage.rn" },
      { name: "brinewatch", path: "docs/mole.rn" },
      { name: "brinewatch", path: "docs/quay.rn" },
    ]);
  });
});

// ─── The optimal-set ledger (law §4, contract §3) ────────────────────────────

describe("optimal-set ledger", () => {
  /** The judged corpus's returned members, statuses derived from meta-trees. */
  const JUDGED_RETURNED: readonly LedgerMember[] = [
    // jetty carries an established ^seawall alongside a provisional one: it
    // would have been returned without machine annotation, so it is
    // established — the discriminating case for the status semantics.
    { sequenceId: JETTY_TOP, provisional: false },
    { sequenceId: BERM_TOP, provisional: true, model: "sol-5-6", effort: "xhigh", adopted: null },
    { sequenceId: GROYNE_TOP, provisional: true, model: "fable", effort: "max", adopted: null },
    { sequenceId: KELP_TOP, provisional: false },
  ];

  test("a judged run appends one pinned record to the contract path and round-trips the judgement with derived provisional flags", async () => {
    const recordAnalysis = await loadRecordAnalysis();
    const session = judgedSession();
    const envelope = recall(session.handle, session.root, "seawall");
    expect(envelope.hits.map((hit) => hit.sequenceId)).toEqual([
      JETTY_TOP,
      BERM_TOP,
      GROYNE_TOP,
      KELP_TOP,
    ]); // guard: the fixture answers exactly as staged

    const record = recordAnalysis(session.handle, session.root, {
      envelope,
      judgement: {
        optimal: [GROYNE_TOP, KELP_TOP],
        judge: { kind: "human", id: "sarthak" },
      },
      timestamp: "2026-08-21T00:00:00Z",
    });

    expect(record.query).toBe("seawall");
    expect(record.corpusDigest).toMatch(/^[0-9a-f]{64}$/);
    expect(record.returned).toEqual(JUDGED_RETURNED);
    expect(record.optimal).toEqual([
      { sequenceId: GROYNE_TOP, provisional: true, model: "fable", effort: "max", adopted: null },
      { sequenceId: KELP_TOP, provisional: false },
    ]);
    expect(record.judge).toEqual({ kind: "human", id: "sarthak" });
    expect(record.reason).toBeNull();
    expect(record.timestamp).toBe("2026-08-21T00:00:00Z");

    // The contract path, the pinned serialization, and the round trip.
    const ledgerPath = join(session.root, ".renown/analysis/optimal-sets.jsonl");
    expect(existsSync(ledgerPath)).toBe(true);
    const lines = readLines(ledgerPath);
    expect(lines.length).toBe(1);
    const parsed = JSON.parse(lines[0]!) as LedgerRecord;
    expect(parsed).toEqual(record);
    expect(keyOrder(parsed)).toEqual([
      "query",
      "corpusDigest",
      "returned",
      "optimal",
      "judge",
      "reason",
      "timestamp",
    ]);
    expect(keyOrder(parsed.returned[0])).toEqual(["sequenceId", "provisional"]);
    expect(keyOrder(parsed.returned[1])).toEqual([
      "sequenceId",
      "provisional",
      "model",
      "effort",
      "adopted",
    ]);

    // Append-only: a second judgement is a second line, the first unchanged.
    recordAnalysis(session.handle, session.root, {
      envelope,
      judgement: { optimal: [JETTY_TOP], judge: { kind: "model", model: "opus-5", effort: "high" } },
      timestamp: "2026-08-21T00:05:00Z",
    });
    const appended = readLines(ledgerPath);
    expect(appended.length).toBe(2);
    expect(appended[0]).toBe(lines[0]!);
    const secondParsed = JSON.parse(appended[1]!) as LedgerRecord;
    expect(secondParsed.optimal).toEqual([{ sequenceId: JETTY_TOP, provisional: false }]);
    expect(secondParsed.judge).toEqual({ kind: "model", model: "opus-5", effort: "high" });
  });

  test("a run with no judgement records optimal: null WITH a reason — it never fabricates, and no reason means no record", async () => {
    const recordAnalysis = await loadRecordAnalysis();
    const session = judgedSession();
    const envelope = recall(session.handle, session.root, "seawall");
    const ledgerPath = join(mkdtempSync(join(tmpdir(), "provenance-ledger-")), "optimal-sets.jsonl");

    const record = recordAnalysis(session.handle, session.root, {
      envelope,
      judgement: { optimal: null, reason: "no judge was available for this run" },
      timestamp: "2026-08-21T01:00:00Z",
      ledgerPath,
    });
    // The honest shape: the full returned set is still logged (the query-log
    // value), the judgement is explicitly absent — null, never [] and never a
    // copy of the returned set — with the reason and no judge.
    expect(record.returned).toEqual(JUDGED_RETURNED);
    expect(record.optimal).toBeNull();
    expect(record.judge).toBeNull();
    expect(record.reason).toBe("no judge was available for this run");

    const lines = readLines(ledgerPath);
    expect(lines.length).toBe(1);
    expect(JSON.parse(lines[0]!)).toEqual(record);

    // No judgement AND no reason is not a recordable run: loud failure,
    // nothing appended.
    expect(() =>
      recordAnalysis(session.handle, session.root, {
        envelope,
        judgement: { optimal: null } as LedgerJudgement, // deliberately invalid input
        timestamp: "2026-08-21T01:05:00Z",
        ledgerPath,
      }),
    ).toThrow();
    expect(readLines(ledgerPath).length).toBe(1);
  });

  test("replays are byte-identical and the corpus digest tracks corpus bytes — equal when unchanged, different after an edit", async () => {
    const recordAnalysis = await loadRecordAnalysis();
    const session = judgedSession();
    const envelope = recall(session.handle, session.root, "seawall");
    const input: RecordAnalysisInput = {
      envelope,
      judgement: { optimal: [KELP_TOP], judge: { kind: "human", id: "sarthak" } },
      timestamp: "2026-08-21T02:00:00Z",
    };

    recordAnalysis(session.handle, session.root, input);
    // A fresh handle over the same home: the replay must not depend on
    // in-process state.
    const again = openIndex({ env: session.env });
    try {
      recordAnalysis(again, session.root, input);
    } finally {
      again.close();
    }
    const ledgerPath = join(session.root, ".renown/analysis/optimal-sets.jsonl");
    const lines = readLines(ledgerPath);
    expect(lines.length).toBe(2);
    expect(lines[1]).toBe(lines[0]!); // byte-identical replay
    const digestBefore = (JSON.parse(lines[0]!) as LedgerRecord).corpusDigest;
    expect(digestBefore).toMatch(/^[0-9a-f]{64}$/);

    // A same-length edit inside one sequence: every id, span, and score is
    // unchanged, so the ONLY thing that may move is the digest — and it must.
    const kelpPath = join(session.root, "docs/kelp.rn");
    const kelpSource = readFileSync(kelpPath, "utf8");
    expect(kelpSource).toContain("swell");
    writeFileSync(kelpPath, kelpSource.replace("swell", "surge"));
    const reindexed = indexCorpus(session.handle, session.root, session.env);
    if (!reindexed.ok) throw new Error(`edited corpus did not reindex: ${JSON.stringify(reindexed.errors)}`);

    recordAnalysis(session.handle, session.root, input);
    const after = readLines(ledgerPath);
    expect(after.length).toBe(3);
    const digestAfter = (JSON.parse(after[2]!) as LedgerRecord).corpusDigest;
    expect(digestAfter).toMatch(/^[0-9a-f]{64}$/);
    expect(digestAfter).not.toBe(digestBefore);
  });

  test("the chain welds: members adopted by --adopt carry their declared model, effort, and adoption instant into the record", async () => {
    const session = await adopted();
    const recordAnalysis = await loadRecordAnalysis();
    const envelope = recall(session.handle, session.root, "brinewatch");
    expect(envelope.hits.map((hit) => hit.sequenceId)).toEqual([QUAY_TOP_ADOPTED, MOLE_TOP_ADOPTED]); // guard

    const ledgerPath = join(mkdtempSync(join(tmpdir(), "provenance-ledger-")), "optimal-sets.jsonl");
    const record = recordAnalysis(session.handle, session.root, {
      envelope,
      judgement: {
        optimal: [QUAY_TOP_ADOPTED],
        judge: { kind: "model", model: "opus-5", effort: "high" },
      },
      timestamp: "2026-08-21T09:00:00Z",
      ledgerPath,
    });

    // Both members are provisional (their only contributors were adopted) and
    // both carry the identity the adopting process declared — the adoption
    // instant flows from the adoption log, not from any clock. The mole hit
    // inherits from the inner sequence the rag was written on: derivation
    // follows the contribution, not just rags written on the hit itself.
    const quayMember: LedgerMember = {
      sequenceId: QUAY_TOP_ADOPTED,
      provisional: true,
      model: "fable",
      effort: "max",
      adopted: ADOPTED_AT,
    };
    const moleMember: LedgerMember = {
      sequenceId: MOLE_TOP_ADOPTED,
      provisional: true,
      model: "fable",
      effort: "max",
      adopted: ADOPTED_AT,
    };
    expect(record.returned).toEqual([quayMember, moleMember]);
    expect(record.optimal).toEqual([quayMember]);
    expect(JSON.parse(readLines(ledgerPath)[0]!)).toEqual(record);
  });
});

// ─── The analysis verb (law §4, contract §4) ─────────────────────────────────

describe("analyze", () => {
  test("counting alone: record tallies, provisional membership, and micro-averaged precision/recall included vs excluded — all exact rationals", async () => {
    const analyzeLedger = await loadAnalyze();
    const envelope = analyzeLedger(FIXTURE_LEDGER);

    expect(keyOrder(envelope)).toEqual([
      "ok",
      "ledger",
      "provisional",
      "precision",
      "recall",
      "byModel",
      "byEffort",
      "byAge",
    ]);
    expect(envelope.ok).toBe(true);
    expect(envelope.ledger).toEqual({ path: FIXTURE_LEDGER, records: 3, judged: 2, unjudged: 1 });

    // All records' returned sets hold 5 provisional members (berm, groyne,
    // breakwater, bollard, fairlead — the last on the unjudged record); the
    // judged optimal sets hold 2 (groyne, bollard).
    expect(envelope.provisional).toEqual({ returned: 5, inOptimal: 2 });

    // Micro-averaged over the judged records, intersecting by sequenceId:
    // included = (2+2)/(4+2) = 4/6, published REDUCED as 2/3; recall (2+2)/(2+2).
    // Excluded drops provisional members from BOTH sides — R1 [kelp]/[kelp],
    // R2 [cleat]/[cleat] — so both ratios become 1/1: here the provisional
    // members diluted precision, and the two modes must not collapse into one.
    expect(envelope.precision).toEqual({ included: rat("2", "3"), excluded: rat("1", "1") });
    expect(envelope.recall).toEqual({ included: rat("1", "1"), excluded: rat("1", "1") });
  });

  test("helpfulness breaks down by model, effort, and adoption-age bucket over judged records, sorted and canonical", async () => {
    const analyzeLedger = await loadAnalyze();
    const envelope = analyzeLedger(FIXTURE_LEDGER);

    // Judged provisional members only — fairlead (unjudged record) evidences
    // nothing and appears nowhere below: fable has 3 returned, not 4.
    expect(envelope.byModel).toEqual([
      { model: "fable", returned: 3, inOptimal: 2, helpfulness: rat("2", "3") },
      { model: "sol-5-6", returned: 1, inOptimal: 0, helpfulness: rat("0", "1") },
    ]);
    expect(envelope.byEffort).toEqual([
      { effort: "max", returned: 3, inOptimal: 2, helpfulness: rat("2", "3") },
      { effort: "xhigh", returned: 1, inOptimal: 0, helpfulness: rat("0", "1") },
    ]);
    // Ages at judgement: groyne and bollard 43200s (day); berm exactly
    // 604800s — the closed boundary lands in older, not week; breakwater has
    // no adoption instant (unknown). No member ages into week, and absent
    // buckets are omitted, in the fixed order day, week, older, unknown.
    expect(envelope.byAge).toEqual([
      { bucket: "day", returned: 2, inOptimal: 2, helpfulness: rat("1", "1") },
      { bucket: "older", returned: 1, inOptimal: 0, helpfulness: rat("0", "1") },
      { bucket: "unknown", returned: 1, inOptimal: 0, helpfulness: rat("0", "1") },
    ]);
    expect(keyOrder(envelope.byModel[0])).toEqual(["model", "returned", "inOptimal", "helpfulness"]);
    expect(keyOrder(envelope.byAge[0])).toEqual(["bucket", "returned", "inOptimal", "helpfulness"]);
  });

  test("two runs produce byte-identical output and every published ratio is a canonical reduced rational", async () => {
    const analyzeLedger = await loadAnalyze();
    const one = analyzeLedger(FIXTURE_LEDGER);
    const two = analyzeLedger(FIXTURE_LEDGER);
    expect(JSON.stringify(two)).toBe(JSON.stringify(one));

    const ratios = collectRationals(one);
    expect(ratios.length).toBeGreaterThanOrEqual(7); // 4 precision/recall + 1 per breakdown row
    for (const ratio of ratios) {
      // Goodwill canonical form: reduced, sign-normalized integer strings —
      // parseRational throws on anything a float path would smuggle in.
      expect(parseRational(ratio)).toEqual(ratio);
    }
  });

  test("the verb rides the seam: `recall analyze --ledger` prints the engine's envelope byte-for-byte, and the verdicts never collide", async () => {
    const runCli = await loadRunCli();
    const analyzeLedger = await loadAnalyze();
    const env = { SOVERAIN_HOME: mkdtempSync(join(tmpdir(), "provenance-home-")) };

    // (1) The happy path: exit 0, one JSON line, byte-equal to the engine.
    const result = await captured(() =>
      runCli(["recall", "analyze", "--ledger", FIXTURE_LEDGER, "--json"], env),
    );
    expect(result.code).toBe(0);
    expect(result.stdout).toBe(`${JSON.stringify(analyzeLedger(FIXTURE_LEDGER))}\n`);
    expect(result.stdout.startsWith('{"ok":true,"ledger":')).toBe(true);

    // (2) A missing --ledger is a usage failure: exit 2, NOTHING on stdout.
    const usage = await captured(() => runCli(["recall", "analyze", "--json"], env));
    expect(usage.code).toBe(2);
    expect(usage.stdout).toBe("");
    expect(usage.stderr.length).toBeGreaterThan(0);

    // (3) An unreadable ledger is an environment failure: exit 2, and no
    // failure ever masquerades as an answer.
    const missing = await captured(() =>
      runCli(["recall", "analyze", "--ledger", join(FIXTURE_LEDGER, "no-such-file"), "--json"], env),
    );
    expect(missing.code).toBe(2);
    expect(missing.stdout).not.toContain('"ok":true');
  });
});
