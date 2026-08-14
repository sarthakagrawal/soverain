/**
 * Red-phase suite for conformance/renown-e2e/demo-corpus.test.ts — R4 task #1:
 * the staged demo corpus, the §1.3 twenty-two-step catalog, the write-time
 * receipt drive, and the frozen expectation.
 * Contract: specs/contracts/r4-interfaces.md §1.1 (corpus content
 * requirements), §1.2 (the staged two-commit history — the split card frozen
 * in stage-1 per amendment 8 D1), §1.3 (the pinned step ids, order, and exit
 * codes; amendment 9: `index`'s root is POSITIONAL and `calibrate` REQUIRES
 * `--root`), §1.4 (the `renown-e2e-expected/1` schema, the three-spelling
 * normalization rule, the freeze governance), §1.5 (harness.ts — stageCorpus /
 * runRouter / normalizeEnvelope / driveReceipts / validateReceiptLineStrict,
 * and the two drive legs), §1.6 (the six self-checks, including (f)'s
 * amendment-8 delta with `stale-lock`, `note`, `receiptJoins`), §5.2.1 (the
 * suite obligations), §0.2 (hermeticity), §4.2/§4.4 (exit codes asserted
 * exactly; never assert stderr prose). Upstream envelopes consumed frozen:
 * m2 §2.3/§2.5 (index + query), r1 §2.2/§2.3/§2.4/§2.5 (ast/adopt/compile/
 * linemap/export), r2 §1.5 (algebra), §2.5 (entities list/refresh/report/
 * audit, judge), §2.6 (identity query), §2.7 (receipts), §3.1/§3.2/§3.3
 * (calibrate/pool/report), §4.3 (similar + near-atoms), r3 §1.3/§3.3 (the
 * two write-time channels). Fixtures: conformance/fixtures/renown-e2e/
 * {corpus,adopt,judge} [ADR-0011]; freezes conformance/fixtures/renown-e2e/
 * demo-corpus-expected.json [ADR-0011].
 *
 * THE RED-PHASE LOADING RULE (r4 pre-commits no scaffolds): harness.ts is this
 * task's deliverable and does not exist when this file lands. A top-level
 * `import … from "./harness.ts"` would make the MODULE fail to load, `bun test`
 * would report ZERO tests, and the gate's mechanical `number_of_tests` check
 * would then pass on a threshold of zero. Every harness access therefore goes
 * through the guarded dynamic import in `harness()` below, so each test fails
 * individually, loudly, and countably. Do not convert it to a static import.
 *
 * THE FIXTURE-BYTES READS (tests 5 and 12): every other claim here is read
 * off an envelope. Three §1.1 pins cannot be, because the value they pin reaches
 * NO envelope in the catalog — so the byte-freeze cannot guard them either (it
 * only sees what an envelope publishes; a same-byte-length edit to something
 * invisible keeps all fourteen tests green AND reproduces the frozen file).
 *
 *   (1) `split-into` must NAME two declared successor handles with cards. The
 *       atom does not occur anywhere in demo-corpus-expected.json, and the
 *       successors' own list rows report `occurrences: 0` because meta children
 *       of a judgment are not level-0 occurrences. Renaming a successor inside
 *       the atom to an undeclared, cardless handle of identical byte length is
 *       invisible. Test 5 closes it.
 *   (2) The pinned `(def-vN)` use. Step 11 runs PRE-JUDGE, when `e_quay-crane`
 *       has no resolvable version, so `createBindingResolver` returns
 *       `no-versions` BEFORE it reads the pin and the occurrence freezes as
 *       `binding/basis/class: null, reason: "no-versions"` — byte-identical to
 *       what an UNPINNED use of the same handle produces. Strip `(def-v1)` and
 *       the only frozen byte that moves is `export.counts.occurrences`, an
 *       aggregate a dozen unrelated edits also move. Tests 5 and 12 close it.
 *   (3) The §1.1 registry row's "r2 §2.8 drift vocabulary (byte-per-§2.8, as
 *       `entities scaffold` would merge it)". Only two of the six §2.8 DRIFT
 *       tags are exercised by any card here — `referent-split` on the split
 *       card and `scope-narrowed`, which step 13 writes — while `binds` and
 *       `same-as` carry the other two §2.8 dimensions; the remaining four drift
 *       kinds are named nowhere in the corpus. And the lint reads the vocabulary
 *       as ONE BIT: `vocabularyDeclared` (renown-identity/src/edits.ts) asks
 *       only whether the `drift-likelihood` DIMENSION exists, and
 *       `driftKindDeclared` only ever validates the kind a card actually uses.
 *       So deleting `renamed`, `scope-widened`, `referent-merged` or
 *       `attribute-changed`, or altering a dimension's `integersOnly`/`domain`/
 *       `modifierKinds`, produces no finding and moves no envelope field. The
 *       one incidental guard, `index`'s `report.registryDigest`, fails twice
 *       over: it hashes WHATEVER IS THERE rather than conformance to §2.8, and
 *       a fixture regeneration re-freezes a wrong value silently. Test 5 closes
 *       it against the frozen §2.8 fixture.
 *
 * All three are closed the same way: read the value out of the repo's read-only
 * fixtures and JOIN it to something an envelope does publish, so neither side
 * alone can satisfy the check. Corpus bytes are read from the repo
 * fixture, never from `staged.root` — the staged tree is a temp copy this suite
 * itself mutates (step 13 `judge --write`), so it is not a stable oracle. Test
 * 5's read (3) touches `staged.root`'s registry, but only to assert it IS the
 * fixture: a same-file check, never an oracle.
 *
 * Task 1: 14 tests — subtask 1 of 2 = tests 1–9 (the read-only catalog, steps
 * 01–21, plus the normalizeEnvelope unit vectors); subtask 2 of 2 = tests
 * 10–14 (the drive, the informed audit, and the frozen expectation).
 */
import { describe, test, expect } from "bun:test";
import { spawnSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";

const REPO = fileURLToPath(new URL("../../", import.meta.url));
const HARNESS_PATH = fileURLToPath(new URL("./harness.ts", import.meta.url));
const HARNESS_URL = new URL("./harness.ts", import.meta.url).href;
const EXPECTED_FILE = fileURLToPath(new URL("../fixtures/renown-e2e/demo-corpus-expected.json", import.meta.url));
const JUDGE_FIXTURES = fileURLToPath(new URL("../fixtures/renown-e2e/judge/", import.meta.url));
const ADOPT_FIXTURE = fileURLToPath(new URL("../fixtures/renown-e2e/adopt/collisions.md", import.meta.url));
/** The overlays as they sit in the repo — read-only, and the only stable
 *  spelling of the corpus bytes (see THE FIXTURE-BYTES READS in the
 *  header). Their union is the corpus at HEAD: test 1 pins that stage-2 changes
 *  exactly `docs/quarter-close.md` and `entities/e_quay-crane.rn`, so no
 *  document path is contributed by both. */
const CORPUS_STAGE1 = fileURLToPath(new URL("../fixtures/renown-e2e/corpus/stage-1/", import.meta.url));
const CORPUS_STAGE2 = fileURLToPath(new URL("../fixtures/renown-e2e/corpus/stage-2/", import.meta.url));
/** The frozen §2.8 spelling of the drift vocabulary — r2 §2.8 pins this file
 *  byte-for-byte, `packages/renown-identity` mirrors it into `DRIFT_VOCABULARY`
 *  and into the constants `entities scaffold` merges, and the r2/renown-lsp
 *  suites consume it. Read-only, from the repo: test 5's §2.8 oracle. */
const DRIFT_VOCABULARY_FILE = fileURLToPath(new URL("../fixtures/renown-identity/drift-vocabulary.json", import.meta.url));

// ─── The §1.5 harness surface, declared structurally (never statically imported) ───

interface StagedCorpus {
  readonly root: string;
  readonly home: string;
  readonly commits: { readonly stage1: string; readonly stage2: string };
}

interface RouterResult {
  readonly exitCode: number;
  readonly stdout: string;
  readonly stderr: string;
}

interface Harness {
  stageCorpus(): Promise<StagedCorpus>;
  runRouter(args: readonly string[], env: Readonly<Record<string, string | undefined>>): Promise<RouterResult>;
  normalizeEnvelope(value: unknown, staged: StagedCorpus, extraTmp: readonly string[]): unknown;
  driveReceipts(staged: StagedCorpus): Promise<{ lsp: number; mcp: number }>;
  validateReceiptLineStrict(line: string): { ok: true } | { ok: false; reason: string };
}

/** The guarded dynamic import — see THE RED-PHASE LOADING RULE in the header. */
async function harness(): Promise<Harness> {
  if (!existsSync(HARNESS_PATH)) {
    throw new Error("red: conformance/renown-e2e/harness.ts does not exist yet (r4 §1.5 — stageCorpus/runRouter/normalizeEnvelope/driveReceipts/validateReceiptLineStrict)");
  }
  const loaded = (await import(HARNESS_URL)) as Partial<Harness>;
  for (const name of ["stageCorpus", "runRouter", "normalizeEnvelope", "driveReceipts", "validateReceiptLineStrict"] as const) {
    if (typeof loaded[name] !== "function") throw new Error(`red: harness.ts does not export ${name}() (r4 §1.5)`);
  }
  return loaded as Harness;
}

// ─── The §1.3 catalog (ids + order + exit codes are FROZEN, r4 §6) ───────────

const CATALOG = [
  "index",
  "query-written",
  "ast-code",
  "compile-map",
  "adopt-scan",
  "export",
  "algebra-monotone",
  "algebra-terminal",
  "entities-list",
  "entities-refresh",
  "entities-report",
  "audit-preflight",
  "judge-drift",
  "reindex",
  "calibrate",
  "report-segments",
  "pool",
  "review-queue",
  "similar-hybrid",
  "near-atoms",
  "expand",
  "audit-informed",
] as const;

type StepId = (typeof CATALOG)[number];

/** §4.2: every expected-nonzero child exit is asserted exactly, never as a range. */
const EXIT: Readonly<Record<StepId, number>> = {
  index: 0,
  "query-written": 0,
  "ast-code": 0,
  "compile-map": 0,
  "adopt-scan": 1,
  export: 0,
  "algebra-monotone": 0,
  "algebra-terminal": 0,
  "entities-list": 0,
  "entities-refresh": 0,
  "entities-report": 0,
  "audit-preflight": 1,
  "judge-drift": 0,
  reindex: 0,
  calibrate: 1,
  "report-segments": 1,
  pool: 0,
  "review-queue": 0,
  "similar-hybrid": 0,
  "near-atoms": 1,
  expand: 0,
  "audit-informed": 1,
};

const AUDIT_NULL_NOTE = "no receipts recorded (write-time service not yet in use)";
/** §1.1: the binds-judged occurrence id, verified by `rawUses.judged === 1`. */
const BINDS_RAG_ID = "docs/harbor-notes.md#b19-34";
/** Step 02's match count — step 21's expansion must strictly widen it. */
const BASE_MATCH_COUNT = 2;

// ─── Envelope shapes (read contracts, not redefinitions) ─────────────────────

interface IndexEnvelope {
  ok: boolean;
  report: { corpusRoot: string; scanned: number; parsed: number; skipped: number; failed: number; removed: number };
  failedDocuments: readonly unknown[];
}
interface QueryEnvelope {
  ok: boolean;
  kind: string;
  matches: readonly { sequenceId: string; span: { path: string; startByte: number; endByte: number } }[];
  corpus: { documents: number; failed: number };
}
interface AuditEnvelope {
  ok: boolean;
  schema: string;
  receipts: { records: number; malformed: number; files: number } | null;
  informedUseRate: number | null;
  note?: string;
  receiptJoins?: readonly { handle: string; joinGrain: string }[];
  rawUses: { count: number; judged: number; backlog: readonly { ragId: string }[] };
  unclassifiedEdits: number;
  frozenHandleViolations: number;
  findings: readonly { kind: string; severity: string; handle: string; path: string }[];
}
interface Receipt {
  schema: string;
  servedAt: string;
  channel: string;
  writer: string;
  handle: string;
  defVersion: string;
  contextSha256: string;
  document: string | null;
  span: { startByte: number; endByte: number } | null;
}

// ─── The shared catalog drive (phase 1 = steps 01–21, phase 2 = drive + 22) ──

interface StepResult {
  readonly exitCode: number;
  readonly envelope: unknown;
  readonly stdout: string;
  readonly stderr: string;
}

interface Phase1 {
  readonly h: Harness;
  readonly staged: StagedCorpus;
  readonly env: Record<string, string | undefined>;
  readonly extraTmp: readonly string[];
  readonly scratch: string;
  readonly steps: Map<string, StepResult>;
  readonly lockFirst: string;
  readonly lockSecond: string;
  run(id: string, args: readonly string[]): Promise<StepResult>;
}

interface Phase2 extends Phase1 {
  readonly channels: { lsp: number; mcp: number };
}

let stagingMemo: Promise<{ h: Harness; staged: StagedCorpus }> | null = null;
/** Memoized so one staging serves every test; created lazily inside a test so a
 *  rejection is always awaited (never an unhandled rejection that kills the run). */
function staging(): Promise<{ h: Harness; staged: StagedCorpus }> {
  stagingMemo ??= (async () => {
    const h = await harness();
    return { h, staged: await h.stageCorpus() };
  })();
  return stagingMemo;
}

let phase1Memo: Promise<Phase1> | null = null;
function phase1(): Promise<Phase1> {
  phase1Memo ??= runPhase1();
  return phase1Memo;
}

let phase2Memo: Promise<Phase2> | null = null;
function phase2(): Promise<Phase2> {
  phase2Memo ??= runPhase2();
  return phase2Memo;
}

async function runPhase1(): Promise<Phase1> {
  const { h, staged } = await staging();
  const env: Record<string, string | undefined> = { ...process.env, SOVERAIN_HOME: staged.home };
  const scratch = mkdtempSync(join(tmpdir(), "r4-e2e-scratch-"));
  const datasetDir = join(scratch, "dataset");
  const adoptDir = join(scratch, "adopt");
  mkdirSync(adoptDir, { recursive: true });
  const adoptCopy = join(adoptDir, "collisions.md");
  cpSync(ADOPT_FIXTURE, adoptCopy);
  const segmentsFile = join(scratch, "segments.json");
  const filterFile = join(scratch, "filter.json");
  const codeHost = join(staged.root, "src", "ship-estimate.ts");
  const extraTmp = [scratch, realpathSync(scratch)];
  const steps = new Map<string, StepResult>();

  const run = async (id: string, args: readonly string[]): Promise<StepResult> => {
    const out = await h.runRouter(args, env);
    const text = out.stdout.trim();
    let envelope: unknown = null;
    if (text.length > 0) {
      const lastLine = text.split("\n").filter((line) => line.trim() !== "").at(-1) ?? "";
      try {
        envelope = JSON.parse(lastLine);
      } catch {
        envelope = null;
      }
    }
    const result: StepResult = { exitCode: out.exitCode, envelope, stdout: out.stdout, stderr: out.stderr };
    steps.set(id, result);
    return result;
  };

  await run("index", ["index", staged.root, "--profiles", "code", "--json"]);
  await run("query-written", ["query", "--written", "^e_harbor-office", "--root", staged.root, "--json"]);
  await run("ast-code", ["ast", codeHost, "--json"]);
  await run("compile-map", ["compile", codeHost, "--json"]);
  await run("adopt-scan", ["adopt", adoptCopy, "--json"]);
  await run("export", ["export", "--out", datasetDir, "--root", staged.root, "--json"]);
  await run("algebra-monotone", ["algebra", "scope(salience) & written(confidence)", "--root", staged.root, "--json"]);
  await run("algebra-terminal", ["algebra", "all() \\ scope(salience)", "--root", staged.root, "--json"]);
  await run("entities-list", ["entities", "list", "--root", staged.root, "--json"]);
  await run("entities-refresh", ["entities", "refresh", "--root", staged.root, "--json"]);

  // r2 §2.1: `refresh` is timestamp-free and byte-idempotent. The re-run sits
  // between steps 10 and 11 on purpose — before step 13's `judge --write`, so
  // the §1.6(f) `stale-lock` delta is untouched by this check.
  const lockPath = join(staged.root, ".renown", "lock.json");
  const lockFirst = existsSync(lockPath) ? readFileSync(lockPath, "utf8") : "";
  await h.runRouter(["entities", "refresh", "--root", staged.root, "--json"], env);
  const lockSecond = existsSync(lockPath) ? readFileSync(lockPath, "utf8") : "";

  await run("entities-report", ["entities", "report", "--root", staged.root, "--json"]);
  await run("audit-preflight", ["entities", "audit", "--root", staged.root, "--json"]);
  await run("judge-drift", [
    "judge", "e_quay-crane", "--kind", "edit-drift", "--provider", "recorded",
    "--fixtures", JUDGE_FIXTURES, "--root", staged.root, "--write", "--json",
  ]);
  await run("reindex", ["index", staged.root, "--profiles", "code", "--json"]);
  await run("calibrate", [
    "calibrate", "--dimension", "confidence", "--outcome", "outcome",
    "--dataset", datasetDir, "--root", staged.root, "--group-by", "judge", "--json",
  ]);

  // §1.3 step 16: the step-11 report becomes the `--segments` file.
  writeFileSync(segmentsFile, `${(steps.get("entities-report")?.stdout ?? "").trim()}\n`);
  await run("report-segments", [
    "report", "calibration", "--dimension", "confidence", "--outcome", "outcome",
    "--dataset", datasetDir, "--segments", segmentsFile, "--root", staged.root, "--json",
  ]);
  await run("pool", ["pool", "--policy", "corroboration-sum", "--dataset", datasetDir, "--root", staged.root, "--json"]);
  await run("review-queue", [
    "report", "review-queue", "--confidence-dimension", "confidence",
    "--salience-dimension", "salience", "--dataset", datasetDir, "--root", staged.root, "--json",
  ]);

  // §1.3 step 19: the step-07 `renown-algebra-result/1` envelope is the outer
  // pipeline's prefilter. `runRouter` closes stdin (§1.5, the r3 §0.6 seam), so
  // the envelope rides a file — `readFilterSource` reads `readFileSync(spec)`
  // for any spec other than `-`, the identical `parseFilterIds` path.
  writeFileSync(filterFile, `${(steps.get("algebra-monotone")?.stdout ?? "").trim()}\n`);
  await run("similar-hybrid", [
    "similar", "--filter", filterFile, "dredging completes before the freeze",
    "--root", staged.root, "--json",
  ]);
  await run("near-atoms", ["similar", "--near-atoms", "--root", staged.root, "--json"]);
  await run("expand", ["query", "--written", "^e_harbor-office", "--expand-same-as", "0.8", "--root", staged.root, "--json"]);

  return { h, staged, env, extraTmp, scratch, steps, lockFirst, lockSecond, run };
}

async function runPhase2(): Promise<Phase2> {
  const p = await phase1();
  const channels = await p.h.driveReceipts(p.staged);
  await p.run("audit-informed", ["entities", "audit", "--root", p.staged.root, "--json"]);
  return { ...p, channels, run: p.run };
}

function stepOf(p: Phase1, id: StepId): StepResult {
  const found = p.steps.get(id);
  if (found === undefined) throw new Error(`step '${id}' never ran`);
  return found;
}

function envelopeOf<T>(p: Phase1, id: StepId): T {
  const step = stepOf(p, id);
  if (step.envelope === null) {
    throw new Error(
      `step '${id}': stdout carried no JSON envelope (exit ${String(step.exitCode)}); ` +
        `stdout=${JSON.stringify(step.stdout.slice(0, 300))} stderr=${JSON.stringify(step.stderr.slice(0, 300))}`,
    );
  }
  return step.envelope as T;
}

/** Asserts the pinned exit code and returns the parsed envelope. */
function checked<T>(p: Phase1, id: StepId): T {
  expect({ step: id, exit: stepOf(p, id).exitCode }).toEqual({ step: id, exit: EXIT[id] });
  return envelopeOf<T>(p, id);
}

function readReceipts(root: string, channel: "lsp" | "mcp"): string[] {
  const file = join(root, ".renown", "receipts", `${channel}.jsonl`);
  if (!existsSync(file)) return [];
  return readFileSync(file, "utf8").split("\n").filter((line) => line.trim() !== "");
}

function git(root: string, ...args: string[]): string {
  const out = spawnSync("git", ["-C", root, ...args], { encoding: "utf8" });
  if (out.status !== 0) throw new Error(`git ${args.join(" ")} failed: ${out.stderr}`);
  return out.stdout;
}

/**
 * The successor handles named by the one `^split-into(…)` judgment in a card's
 * SOURCE BYTES — §1.1's "naming" half, which no envelope carries (header).
 * Reads the atom the way `readSplit` does (packages/renown-identity/src/
 * cards.ts): the judgment's top-level children are the successors, minus the
 * `name(…)` meta children (`effective(def-vN)` in this corpus).
 *
 * Throws — never returns `[]` — when the judgment is absent, duplicated, or
 * unbalanced, so deleting the judgment fails the caller loudly instead of
 * emptying its check into a vacuous pass.
 */
function splitIntoSuccessors(source: string, where: string): readonly string[] {
  const marker = "^split-into(";
  const open = source.indexOf(marker);
  if (open === -1) throw new Error(`§1.1: ${where} carries no \`split-into\` judgment`);
  if (source.indexOf(marker, open + 1) !== -1) {
    throw new Error(`§1.1: ${where} carries more than one \`split-into\` judgment`);
  }

  // Balance from the atom's own '(' so a nested meta child cannot end the list.
  let depth = 0;
  let close = -1;
  for (let i = open + marker.length - 1; i < source.length; i++) {
    const ch = source.charAt(i);
    if (ch === "(") depth += 1;
    else if (ch === ")") {
      depth -= 1;
      if (depth === 0) {
        close = i;
        break;
      }
    }
  }
  if (close === -1) throw new Error(`§1.1: ${where}'s \`split-into\` argument list never closes`);

  const children: string[] = [];
  let current = "";
  let nesting = 0;
  for (const ch of source.slice(open + marker.length, close)) {
    if (ch === "(") nesting += 1;
    else if (ch === ")") nesting -= 1;
    if (ch === "," && nesting === 0) {
      children.push(current);
      current = "";
    } else {
      current += ch;
    }
  }
  children.push(current);
  return children.map((child) => child.trim()).filter((child) => child !== "" && !child.includes("("));
}

/** A `^handle(…def-vN…)` pinned use as it sits in a corpus document's bytes. */
interface PinnedUse {
  readonly handle: string;
  readonly version: string;
  readonly document: string;
  /** `<document>#b<start>-<end>` over the rag-name lexeme — the id the indexer publishes. */
  readonly ragId: string;
}

/** §2.3's explicit-pin spelling, as `binding.ts`/`cli.ts` both test it. */
const EXPLICIT_PIN = /^def-v[1-9][0-9]*$/;
/** `^<name>(<flat meta group>)` — a written occurrence carrying direct meta children. */
const WRITTEN_WITH_META = /\^([A-Za-z_][A-Za-z0-9_-]*)\(([^()]*)\)/g;

function pinnedUsesIn(source: string, document: string): PinnedUse[] {
  // The id arithmetic below is byte arithmetic while `match.index` counts UTF-16
  // units; the corpus is all-ASCII by construction, so assert that rather than
  // assume it — a non-ASCII byte would silently shift every computed span.
  const nonAscii = source.split("").findIndex((ch) => ch.charCodeAt(0) > 127);
  if (nonAscii !== -1) {
    throw new Error(
      `§1.1: ${document} carries a non-ASCII byte at offset ${String(nonAscii)}; ` +
        "this scan's occurrence-id arithmetic assumes byte == char",
    );
  }
  const found: PinnedUse[] = [];
  for (const match of source.matchAll(WRITTEN_WITH_META)) {
    const handle = match[1] ?? "";
    const version = (match[2] ?? "")
      .split(",")
      .map((child) => child.trim())
      .find((child) => EXPLICIT_PIN.test(child));
    if (version === undefined) continue; // a meta group, but not a pin (`^def-v1(active)`)
    // Ids run over the rag-name lexeme only: the `^` sigil and any meta group
    // are excluded (renown-core `parse.ts` — `spanOf(lexemeStart, lexemeEnd)`).
    const start = match.index + 1;
    found.push({ handle, version, document, ragId: `${document}#b${String(start)}-${String(start + handle.length)}` });
  }
  return found;
}

/**
 * Every pinned `(def-vN)` use in the corpus's DOCUMENTS — §1.1's "one **pinned**
 * `(def-vN)` use on a **non-frozen** handle (survives)", which no envelope
 * carries (header, read (2)). Read from the repo overlays, never from
 * `staged.root`.
 *
 * Both overlays are scanned because the corpus the catalog runs against is
 * stage-1 overlaid by stage-2 — scanning stage-1 alone would miss a pin ADDED
 * in stage-2 (the amendment-8 D2 trap: a pinned post-freeze use of the frozen
 * handle is a second violation, not a survivor).
 *
 * Entity cards are excluded deliberately: there `^def-vN(…)` is a version
 * DECLARATION, not a use, and occurrences inside a handle's own card are
 * outside the audit's universe entirely (r2 §2.5 skips them).
 *
 * Fails loudly rather than quietly returning `[]`: a re-spelling this scan
 * cannot read (a nested meta group, a document directory that is not flat) must
 * break the caller's count check, not empty it into a vacuous pass.
 */
function pinnedDocumentUses(): readonly PinnedUse[] {
  const uses: PinnedUse[] = [];
  for (const overlay of [CORPUS_STAGE1, CORPUS_STAGE2]) {
    for (const dir of ["docs", "src"]) {
      const abs = join(overlay, dir);
      if (!existsSync(abs)) continue;
      const entries = [...readdirSync(abs, { withFileTypes: true })]
        .sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
      for (const entry of entries) {
        if (!entry.isFile()) {
          throw new Error(`§1.1: ${dir}/${entry.name} is not a flat file; this scan assumes flat corpus document directories`);
        }
        uses.push(...pinnedUsesIn(readFileSync(join(abs, entry.name), "utf8"), `${dir}/${entry.name}`));
      }
    }
  }
  return uses;
}

// ─── The §2.8 drift vocabulary (header, read (3)) ────────────────────────────

/**
 * §2.8's own NAMES, spelled HERE rather than read from either file. Without
 * them the comparison below would say only "the corpus registry agrees with
 * `drift-vocabulary.json`", which one edit applied to BOTH files would satisfy;
 * with them it says "…and that file is §2.8". Names only, deliberately: the
 * field VALUES ride on the frozen fixture, which r2 §2.8 pins byte-for-byte and
 * which renown-identity (`DRIFT_VOCABULARY`, and the constants `entities
 * scaffold` merges), renown-lsp and the r2 conformance suites all mirror — so it
 * is not a file this suite alone could quietly re-spell.
 */
const VOCABULARY_DIMENSIONS = ["binds-likelihood", "drift-likelihood", "same-as-likelihood"] as const;
const VOCABULARY_TAGS = [
  "attribute-changed",
  "binds",
  "referent-merged",
  "referent-split",
  "renamed",
  "same-as",
  "scope-narrowed",
  "scope-widened",
] as const;

/** Marks a name the registry does not declare AT ALL, so a DELETED dimension or
 *  tag fails the deep-equal with a legible diff instead of leaning on
 *  `toEqual`'s ignore-an-undefined-property rule. */
const NOT_DECLARED = "<not declared by the corpus registry>";

function jsonObject(value: unknown): Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
}

function blockAt(value: unknown, key: string, where: string): Record<string, unknown> {
  const block = jsonObject(value)[key];
  if (typeof block !== "object" || block === null || Array.isArray(block)) {
    throw new Error(`§2.8: ${where} declares no \`${key}\` object`);
  }
  return block as Record<string, unknown>;
}

function sliceNamed(block: Record<string, unknown>, names: readonly string[]): Record<string, unknown> {
  return Object.fromEntries(
    names.map((name): readonly [string, unknown] => [
      name,
      Object.prototype.hasOwnProperty.call(block, name) ? block[name] : NOT_DECLARED,
    ]),
  );
}

/**
 * The corpus registry's §2.8 blocks against the frozen vocabulary, as one
 * `{ actual, expected }` deep-equal pair — §1.1's registry row, "the r2 §2.8
 * drift vocabulary (byte-per-§2.8, as `entities scaffold` would merge it)",
 * which nothing else in this suite reads (header, read (3)).
 *
 * Sliced and deep-equalled rather than string-compared, so key ORDER and JSON
 * whitespace are not spuriously load-bearing (§2.8 itself says "byte-for-byte
 * (modulo JSON whitespace)") — but never weakened to a subset check:
 *   · every canonical dimension and tag is PROJECTED OUT of the registry, with
 *     `NOT_DECLARED` standing in where it is absent, so a deletion fails;
 *   · each projected value is compared WHOLE, so an altered `domain`,
 *     `integersOnly`, `scale`, `encoding`, `modifierKinds`, `required` or `pool`
 *     fails — as does an extra field added inside one of them; and
 *   · `tagsInventedOnAVocabularyDimension` carries back any tag the registry
 *     declares on a §2.8 dimension that §2.8 does not name, so an addition
 *     fails. The corpus's own `confidence`/`outcome`/`salience`/`corroboration`
 *     tags are untouched by this — they name their own dimensions, and the
 *     calibrate/pool/review-queue steps exercise them.
 *
 * The first two clauses are exactly `entities scaffold`'s merge predicate
 * (renown-identity/src/cli.ts — `deepEqualJson(existing[name], shape)` per name,
 * plus a missing-name list), so a green comparison IS the statement that
 * scaffold over this registry would report neither a conflict nor an addition.
 * The third is the clause scaffold cannot make: it only ever adds its own eight.
 */
function driftVocabularyComparison(registryValue: unknown): {
  readonly expected: Record<string, unknown>;
  readonly actual: Record<string, unknown>;
  readonly canonicalNames: { readonly dimensions: readonly string[]; readonly tags: readonly string[] };
} {
  const canonical = JSON.parse(readFileSync(DRIFT_VOCABULARY_FILE, "utf8")) as unknown;
  // Fail loudly if the frozen vocabulary ever grows a block this scan does not
  // compare, rather than silently narrowing to the two blocks it knows about.
  const canonicalKeys = Object.keys(jsonObject(canonical)).sort();
  if (canonicalKeys.join(" ") !== "dimensions schemaVersion tags") {
    throw new Error(
      `§2.8: the frozen vocabulary's top-level keys are [${canonicalKeys.join(", ")}] — this comparison covers ` +
        "schemaVersion/dimensions/tags; extend it rather than let a new block go unchecked",
    );
  }
  const canonicalDimensions = blockAt(canonical, "dimensions", "the frozen §2.8 vocabulary");
  const canonicalTags = blockAt(canonical, "tags", "the frozen §2.8 vocabulary");
  const registryDimensions = blockAt(registryValue, "dimensions", "the corpus registry");
  const registryTags = blockAt(registryValue, "tags", "the corpus registry");

  const vocabularyDimensionNames = Object.keys(canonicalDimensions);
  const vocabularyTagNames = Object.keys(canonicalTags);
  const invented = Object.entries(registryTags)
    .filter(([name]) => !vocabularyTagNames.includes(name))
    .filter(([, shape]) => {
      const dimension = jsonObject(shape)["dimension"];
      return typeof dimension === "string" && vocabularyDimensionNames.includes(dimension);
    })
    .map(([name]) => name)
    .sort();

  return {
    expected: {
      schemaVersion: jsonObject(canonical)["schemaVersion"],
      dimensions: canonicalDimensions,
      tags: canonicalTags,
      tagsInventedOnAVocabularyDimension: [],
    },
    actual: {
      // The vocabulary's field shapes ARE `renown/registry@2` shapes, so the two
      // layers must agree on the schema that gives those fields meaning.
      schemaVersion: jsonObject(registryValue)["schemaVersion"],
      dimensions: sliceNamed(registryDimensions, vocabularyDimensionNames),
      tags: sliceNamed(registryTags, vocabularyTagNames),
      tagsInventedOnAVocabularyDimension: invented,
    },
    canonicalNames: { dimensions: [...vocabularyDimensionNames].sort(), tags: [...vocabularyTagNames].sort() },
  };
}

// ════════════════════════════════════════════════════════════════════════════
// Subtask 1 — the staged corpus and the read-only catalog (steps 01–21)
// ════════════════════════════════════════════════════════════════════════════

describe("§1.2 — the staged two-commit history", () => {
  test("1. stageCorpus builds the pinned overlay history and restages byte-identically", async () => {
    const { h, staged } = await staging();

    // Two commits, both real, both reachable, stage-2 on top of stage-1.
    expect(staged.commits.stage1).toMatch(/^[0-9a-f]{40}$/);
    expect(staged.commits.stage2).toMatch(/^[0-9a-f]{40}$/);
    expect(staged.commits.stage1).not.toBe(staged.commits.stage2);
    expect(git(staged.root, "rev-list", "HEAD").trim().split("\n")).toEqual([staged.commits.stage2, staged.commits.stage1]);

    // §1.2: committer identity and dates are pinned, so the history is
    // byte-reproducible — a second staging yields the same two shas.
    const second = await h.stageCorpus();
    expect(second.commits).toEqual(staged.commits);
    expect(second.root).not.toBe(staged.root); // a fresh temp root each time

    // The overlay is strict: exactly two paths change at the stage-2 commit
    // (amendment 8 D1 — the split card is NOT one of them; it is frozen in
    // stage-1 so the stage-2 use is strictly post-freeze).
    const changed = git(staged.root, "show", "--name-only", "--format=", staged.commits.stage2)
      .split("\n").filter((line) => line.trim() !== "").sort();
    expect(changed).toEqual(["docs/quarter-close.md", "entities/e_quay-crane.rn"]);
    expect(git(staged.root, "log", "-1", "--format=%an <%ae>", staged.commits.stage1).trim())
      .toBe(git(staged.root, "log", "-1", "--format=%an <%ae>", staged.commits.stage2).trim());

    // The dotted adapter path survives the copy (a plain directory-contents
    // copy drops it in some shells — the §1.1 `adapters` row depends on it).
    expect(existsSync(join(staged.root, ".renown", "adapters", "char-ngram.json"))).toBe(true);
    expect(existsSync(join(staged.root, "renown-registry.json"))).toBe(true);
    expect(existsSync(join(staged.root, "src", "ship-estimate.ts"))).toBe(true);
  }, 120_000);
});

describe("§1.3 steps 01–06 — the read surface over one corpus, every extension", () => {
  test("2. index / query-written / adopt-scan / export", async () => {
    const p = await phase1();

    // Step 01 — the root is POSITIONAL (amendment 9); every document parses.
    const index = checked<IndexEnvelope>(p, "index");
    expect(index.ok).toBe(true);
    expect({
      scanned: index.report.scanned,
      parsed: index.report.parsed,
      skipped: index.report.skipped,
      failed: index.report.failed,
    }).toEqual({ scanned: 17, parsed: 17, skipped: 0, failed: 0 });
    expect(index.failedDocuments).toEqual([]); // §1.1 indexability: the quarantined
    // and raw uses are identity-level findings, never parse failures.

    // Step 02 — the two level-0 uses of the handle; the card contributes none.
    const query = checked<QueryEnvelope>(p, "query-written");
    expect(query.kind).toBe("written");
    expect(query.matches.map((m) => m.span.path)).toEqual(["docs/harbor-notes.md", "docs/quarter-close.md"]);
    expect(query.corpus.failed).toBe(0);

    // Step 05 — the adopt vector lives OUTSIDE the overlays; exit 1 is the lint.
    const adopt = checked<{ schema: string; written: boolean; files: readonly { collisions: readonly { kind: string }[] }[] }>(p, "adopt-scan");
    expect(adopt.schema).toBe("renown-adopt/1");
    expect(adopt.written).toBe(false);
    const kinds = adopt.files.flatMap((f) => f.collisions.map((c) => c.kind));
    expect(kinds.filter((k) => k === "open-digraph").length).toBeGreaterThanOrEqual(2);
    expect(kinds.filter((k) => k === "close-digraph").length).toBeGreaterThanOrEqual(1);

    // Step 06 — the pre-judge dataset every later report consumes.
    const exported = checked<{ schema: string; outDir: string; counts: Record<string, number>; failedDocuments: readonly unknown[] }>(p, "export");
    expect(exported.schema).toBe("renown-export/1");
    // PRE-JUDGE BY CATALOG ORDER — §1.3's own step-06 note ("Step 15's dataset
    // is the step-06 export (pre-judge …); recorded so nobody 'fixes' the
    // ordering"). `export` runs at step 06; step 13's `judge --write` grafts a
    // drift subtree onto e_quay-crane's card, and those new card-internal atoms
    // are additional occurrences. A run that exports AFTER the judge therefore
    // reports a HIGHER `occurrences` — that number belongs to a different
    // corpus state, not to this step. Do not raise 113 on the strength of a
    // post-judge measurement; the ordering is the demonstration, not an
    // accident. (`documents`, `sequences`, and `fullPairs` are unchanged by the
    // judge — it edits one existing card, adding no document and no sequence.)
    expect(exported.counts).toEqual({ documents: 17, sequences: 54, occurrences: 113, fullPairs: 48 });
    expect(exported.failedDocuments).toEqual([]);
    expect(existsSync(join(p.scratch, "dataset", "manifest.json"))).toBe(true);
  }, 300_000);

  test("3. ast-code / compile-map — the R1 code host is live and its map is the identity (G12)", async () => {
    const p = await phase1();

    const ast = checked<{ ok: boolean; schema: string; document: { path: string; profile: string }; sequences: readonly unknown[] }>(p, "ast-code");
    expect(ast.ok).toBe(true);
    expect(ast.schema).toBe("renown-ast/1");
    expect(ast.document.profile).toBe("ts-js"); // a bare `.ts`, no --profile flag
    expect(ast.sequences.length).toBeGreaterThan(0);

    const compiled = checked<{ ok: boolean; schema: string; output: string; map: { schema: string; pairs: readonly (readonly number[])[] } | null }>(p, "compile-map");
    expect(compiled.ok).toBe(true);
    expect(compiled.schema).toBe("renown-compile/1");
    expect(compiled.map).not.toBeNull();
    const map = compiled.map!;
    expect(map.schema).toBe("renown-linemap/1");
    expect(map.pairs.length).toBeGreaterThan(0);
    // G12: code hosts never lose a line — the map is the identity.
    expect(map.pairs).toEqual(map.pairs.map((_pair, i) => [i + 1, i + 1]));
  }, 300_000);
});

describe("§1.3 steps 07–08 — the two algebra fragments (C-ALG-2's mechanism)", () => {
  test("4. a monotone conjunction and a terminal difference both report their classification", async () => {
    const p = await phase1();

    const monotone = checked<{ ok: boolean; schema: string; plan: { fragment: string }; matches: readonly unknown[] }>(p, "algebra-monotone");
    expect(monotone.schema).toBe("renown-algebra-result/1");
    expect(monotone.plan.fragment).toBe("monotone");
    // Vacuity guard: the prefilter of step 19 is this result set.
    expect(monotone.matches.length).toBeGreaterThan(0);

    const terminal = checked<{ ok: boolean; schema: string; plan: { fragment: string }; matches: readonly unknown[] }>(p, "algebra-terminal");
    expect(terminal.schema).toBe("renown-algebra-result/1");
    expect(terminal.plan.fragment).toBe("terminal"); // `all() \ x` — the only honest negation
    expect(terminal.matches.length).toBeGreaterThan(0);
  }, 300_000);
});

describe("§1.3 steps 09–11 — the identity state, the lock, and the git binding basis", () => {
  test("5. entities-list / entities-refresh (byte-idempotent) / entities-report", async () => {
    const p = await phase1();

    const list = checked<{
      schema: string;
      handles: readonly { handle: string; frozen: boolean; active: string | null; versions: number }[];
    }>(p, "entities-list");
    expect(list.schema).toBe("renown-entities-list/1");
    expect(list.handles.length).toBe(10); // 7 entities + 3 propositions, all carded
    const frozen = list.handles.filter((h) => h.frozen);
    expect(frozen.map((h) => h.handle)).toEqual(["e_dockyard-trust"]);
    expect(frozen[0]!.active).toBeNull(); // a frozen handle has no active version

    // The exact (frozen, active) partition at step 09 — PRE-JUDGE. A blanket
    // "every non-frozen handle has an active version" is FALSE over this corpus
    // by design: `active: null` arises for two different reasons here.
    //   · e_dockyard-trust — frozen, so `active` is null by construction (the
    //     assertion above); its versions are still enumerated.
    //   · e_quay-crane — NOT frozen, but its stage-2 narrow edit carries no
    //     `drift(…)` yet, so the card does not resolve and no version can be
    //     active. That is exactly why step 12 fires `missing-drift` and why
    //     step 13 exists. The judge supplies the missing classification, after
    //     which this handle DOES gain an active version — so this table must
    //     never be re-measured on a post-judge corpus.
    // The remaining eight resolve to a real active version.
    expect(
      [...list.handles]
        .sort((x, y) => (x.handle < y.handle ? -1 : x.handle > y.handle ? 1 : 0))
        .map((h) => ({ handle: h.handle, frozen: h.frozen, active: h.active })),
    ).toEqual([
      { handle: "e_dockyard-trust", frozen: true, active: null },
      { handle: "e_harbor-office", frozen: false, active: "def-v2" },
      { handle: "e_pilot-boat", frozen: false, active: "def-v1" },
      { handle: "e_quay-crane", frozen: false, active: null },
      { handle: "e_ropewalk-yard", frozen: false, active: "def-v1" },
      { handle: "e_slipway-works", frozen: false, active: "def-v1" },
      { handle: "e_tug-fleet", frozen: false, active: "def-v1" },
      { handle: "prop_berth-lease-renews", frozen: false, active: "def-v1" },
      { handle: "prop_dredging-completes", frozen: false, active: "def-v1" },
      { handle: "prop_hull-refit-ships", frozen: false, active: "def-v1" },
    ]);

    // …and the law the table instantiates, so a corpus edit that moves the
    // unjudged narrow edit to a different handle fails here loudly instead of
    // drifting: the ONLY non-frozen handle without an active version is the one
    // step 12 names in its `missing-drift` finding. Non-vacuous — the table
    // above pins that set to exactly one member.
    const preflight = envelopeOf<AuditEnvelope>(p, "audit-preflight");
    expect(list.handles.filter((h) => !h.frozen && h.active === null).map((h) => h.handle).sort())
      .toEqual(preflight.findings.filter((f) => f.kind === "missing-drift").map((f) => f.handle).sort());

    // §1.1's split pin, second half: "`split-into` naming two declared successor
    // handles with cards". The table above holds the first half (exactly one
    // frozen handle). The names it points at reach no envelope at all — see THE
    // FIXTURE-BYTES READS in the header — so this is the only guard on them,
    // and it is a JOIN: the successor NAMES come from the frozen card's bytes,
    // their declared/carded/unfrozen STATUS from the ten-row table above, so
    // neither side alone can satisfy it. Registry-first, so the card being read
    // is the one the FROZEN HANDLE declares rather than a path guessed here.
    const registryBytes = readFileSync(join(CORPUS_STAGE1, "renown-registry.json"), "utf8");
    const registry = JSON.parse(registryBytes) as {
      entities: Record<string, { card: string } | undefined>;
    };
    const carrier = frozen[0]!.handle; // pinned `e_dockyard-trust` above
    const carrierCard = registry.entities[carrier]?.card;
    if (carrierCard === undefined) {
      throw new Error(`§1.1: the frozen handle '${carrier}' declares no entity card in the fixture registry`);
    }
    const successors = splitIntoSuccessors(
      readFileSync(join(CORPUS_STAGE1, carrierCard), "utf8"),
      `stage-1/${carrierCard} (the card of frozen handle '${carrier}')`,
    );
    const rowOf = new Map(list.handles.map((row) => [row.handle, row] as const));
    const successorStatus = successors.map((name) => {
      const row = rowOf.get(name);
      if (row === undefined) {
        // The rows ARE the declared handles (`entities list` walks the registry),
        // so a name with no row is a successor that was never declared.
        throw new Error(
          `§1.1: \`split-into\` on ${carrier} names '${name}', which is not a declared handle — ` +
            `renown-entities-list/1 declares ${[...rowOf.keys()].sort().join(", ")}`,
        );
      }
      // `versions`/`active` are non-zero/non-null only when the declared card
      // file exists and reads clean (a declared handle with no readable card
      // lists as `versions: 0, active: null`), which is the "with cards" half of
      // the pin — mere presence of a row would only prove "declared".
      return { carded: row.versions >= 1 && row.active !== null, frozen: row.frozen, isCarrier: name === carrier };
    });
    // Exactly two — the two-element literal fixes the length, so an emptied or
    // widened extraction fails here rather than passing over a shorter list.
    expect(successorStatus).toEqual([
      { carded: true, frozen: false, isCarrier: false },
      { carded: true, frozen: false, isCarrier: false },
    ]);
    expect(new Set(successors).size).toBe(2); // two DISTINCT successors, not one twice

    // §1.1's registry row, "the r2 §2.8 drift vocabulary (byte-per-§2.8, as
    // `entities scaffold` would merge it)" — the same registry file the split
    // pin above walked, read for its OTHER unguarded claim. Four of the six
    // §2.8 drift tags (`scope-widened`, `referent-merged`, `renamed`,
    // `attribute-changed`) are named by no card in this corpus, and the lint
    // reads the vocabulary as one bit, so nothing else here and nothing in the
    // frozen artifact can see them (header, read (3)). Three parts, none
    // sufficient alone.
    //
    // (a) The ORACLE is §2.8 itself, not merely a file the corpus agrees with:
    //     one edit applied to both fixtures would satisfy (b) on its own.
    const vocabulary = driftVocabularyComparison(registry);
    expect(vocabulary.canonicalNames).toEqual({
      dimensions: [...VOCABULARY_DIMENSIONS],
      tags: [...VOCABULARY_TAGS],
    });

    // (b) The corpus registry declares exactly it — every §2.8 dimension and tag
    //     present, none deleted, none invented on a §2.8 dimension, every field
    //     value identical. See `driftVocabularyComparison` for which mutation
    //     each clause catches; it is a deep-equal (key order and whitespace are
    //     not load-bearing) over slices (the registry's own `confidence`,
    //     `outcome`, `salience` and `corroboration` declarations, which steps 15
    //     to 18 exercise, stay legal).
    expect(vocabulary.actual).toEqual(vocabulary.expected);

    // (c) The join into the envelope world — without it (a) and (b) are a
    //     file-to-file diff. The vocabulary the corpus DECLARES is the one the
    //     running system ACCEPTS: `lintCards` calls `vocabularyMissingFinding`
    //     unconditionally (renown-identity/src/edits.ts), so the absence is
    //     MEASURED, not unreachable — the finding population is non-empty at
    //     this very audit (`findingsObserved`), and dropping `drift-likelihood`
    //     from the registry turns the warning on while also failing (b).
    //     `loadRegistryEnvironment` merges the user layer under SOVERAIN_HOME
    //     with `<corpusRoot>/renown-registry.json`, so the layer the audit read
    //     is the STAGED copy — pinned here to be the same bytes (a) and (b) were
    //     computed from, and pinned as stage-1's because stage-2 overlays no
    //     registry of its own. Reading `staged.root` here does not breach the
    //     header's no-oracle rule: the staged bytes are never the source of a
    //     claim, they are only asserted to BE the fixture's.
    expect({
      stagedRegistryIsTheFixture:
        readFileSync(join(p.staged.root, "renown-registry.json"), "utf8") === registryBytes,
      stage2AlsoDeclaresARegistry: existsSync(join(CORPUS_STAGE2, "renown-registry.json")),
      vocabularyMissing: preflight.findings
        .filter((f) => f.kind === "vocabulary-missing")
        .map((f) => `${f.kind}:${f.severity}:${f.path}`),
      findingsObserved: preflight.findings.length > 0,
    }).toEqual({
      stagedRegistryIsTheFixture: true,
      stage2AlsoDeclaresARegistry: false,
      vocabularyMissing: [],
      findingsObserved: true,
    });

    const refresh = checked<{ schema: string; handles: number }>(p, "entities-refresh");
    expect(refresh.schema).toBe("renown-entities-refresh/1");
    expect(refresh.handles).toBe(10);
    expect(existsSync(join(p.staged.root, ".renown", "lock.json"))).toBe(true);
    expect(p.lockFirst.length).toBeGreaterThan(0);
    expect(p.lockSecond).toBe(p.lockFirst); // r2 §2.1: timestamp-free, byte-idempotent

    const report = checked<{
      schema: string;
      bindingBasis: string;
      handles: readonly { handle: string; occurrences: readonly { ragId: string }[] }[];
    }>(p, "entities-report");
    expect(report.schema).toBe("renown-entities-report/1");
    expect(report.bindingBasis).toBe("git"); // the staged corpus is a real repo
    expect(report.handles.length).toBe(10);
    expect(report.handles.flatMap((h) => h.occurrences).length).toBeGreaterThan(0);

    // §1.1's docs row: "one **pinned** `(def-vN)` use on a **non-frozen** handle
    // (survives)" — which is also amendment 8's D2 decision vector (a pin
    // exempts nothing while git is present, so the survivor must NOT sit on the
    // frozen handle), a recorded ruling that had no test behind it.
    //
    // Nothing above can see the pin. Step 11 runs PRE-JUDGE, so `e_quay-crane`
    // has no resolvable version and `createBindingResolver` returns
    // `no-versions` before it ever reads `occ.pin`: the pinned occurrence
    // reports `binding/basis/class: null, reason: "no-versions"`, byte-identical
    // to an UNPINNED use of the same handle. So this is the same JOIN shape as
    // the split above — the pin's NAME, VERSION and SPAN come from the fixture
    // bytes; its declared/non-frozen STATUS and the reality of the occurrence
    // come from the envelopes — and neither side alone can satisfy it. The
    // remaining half, "the version exists, so no `invalid-pin`", needs a card
    // that resolves and is therefore asserted in test 12 (step 22).
    const pinnedUses = pinnedDocumentUses();
    if (pinnedUses.length !== 1) {
      // The count claim, carrying its own diagnostic: 0 means the pin was
      // stripped (or re-spelled past this scan), >1 means one was added.
      throw new Error(
        `§1.1 pins exactly ONE pinned \`(def-vN)\` use across the corpus documents; found ${String(pinnedUses.length)}: ` +
          (pinnedUses.map((use) => `${use.document} ^${use.handle}(${use.version})`).join(" | ") || "(none)"),
      );
    }
    const pinStatus = pinnedUses.map((use) => {
      const row = rowOf.get(use.handle);
      if (row === undefined) {
        // The rows ARE the declared handles, as for the successors above.
        throw new Error(
          `§1.1: the pinned use \`^${use.handle}(${use.version})\` at ${use.ragId} names a handle that is not ` +
            `declared — renown-entities-list/1 declares ${[...rowOf.keys()].sort().join(", ")}`,
        );
      }
      const reportRow = report.handles.find((h) => h.handle === use.handle);
      return {
        frozen: row.frozen,
        isFrozenCarrier: use.handle === carrier,
        // A "pin" written where no occurrence parses is not a pinned USE: the id
        // computed from the fixture bytes must be one the report publishes under
        // that same handle, which is what makes the fixture-side read a join.
        onIndexedOccurrence: (reportRow?.occurrences ?? []).some((o) => o.ragId === use.ragId),
      };
    });
    // The one pin's status: declared (the throw above), non-frozen, not the
    // frozen carrier, and sitting on an occurrence the report actually
    // publishes. The one-element literal deliberately re-fixes the count too, so
    // the count claim survives even if the diagnostic throw above is ever
    // refactored away.
    expect(pinStatus).toEqual([{ frozen: false, isFrozenCarrier: false, onIndexedOccurrence: true }]);
  }, 300_000);
});

describe("§1.3 steps 12–14 — the honest pre-receipt audit, the recorded judgment, the incremental reindex", () => {
  test("6. audit-preflight reports null-not-zero; judge --write completes the edit; reindex touches one document", async () => {
    const p = await phase1();

    // Step 12 — the r2 §2.5 honesty law, live over the demo corpus.
    const preflight = checked<AuditEnvelope>(p, "audit-preflight");
    expect(preflight.schema).toBe("renown-entities-audit/1");
    expect(preflight.receipts).toBeNull();
    expect(preflight.informedUseRate).toBeNull(); // never 0-by-default
    expect(preflight.note).toBe(AUDIT_NULL_NOTE);
    expect(preflight.rawUses.count).toBe(16); // the audit denominator
    expect(preflight.rawUses.judged).toBe(1); // the `binds` judgment resolves its id
    expect(preflight.rawUses.backlog.some((b) => b.ragId === BINDS_RAG_ID)).toBe(false);
    expect(preflight.unclassifiedEdits).toBe(0);
    expect(preflight.frozenHandleViolations).toBe(1); // amendment 8 D1, empirically
    expect(preflight.findings.map((f) => `${f.kind}:${f.handle}`).sort())
      .toEqual(["frozen-handle-use:e_dockyard-trust", "missing-drift:e_quay-crane"]);

    // Step 13 — the recorded provider; RENOWN_JUDGE is never set (r2 §2.4.2).
    const judged = checked<{ schema: string; provider: string; accepted: boolean; written: boolean; annotations: readonly string[]; rejections: readonly unknown[] }>(p, "judge-drift");
    expect(judged.schema).toBe("renown-judge/1");
    expect(judged.provider).toBe("recorded");
    expect(judged.accepted).toBe(true);
    expect(judged.written).toBe(true);
    expect(judged.rejections).toEqual([]);
    expect(judged.annotations.length).toBeGreaterThan(0);
    expect(readFileSync(join(p.staged.root, "entities", "e_quay-crane.rn"), "utf8")).toContain("drift(");

    // Step 14 — hash-based invalidation: only the judged card re-parses.
    const reindex = checked<IndexEnvelope>(p, "reindex");
    expect({ parsed: reindex.report.parsed, skipped: reindex.report.skipped, failed: reindex.report.failed })
      .toEqual({ parsed: 1, skipped: 16, failed: 0 });
  }, 300_000);
});

describe("§1.3 steps 15–18 — calibration, identity segmentation, pooling, and the review queue", () => {
  test("7. calibrate / report-segments / pool / review-queue over the pre-judge dataset", async () => {
    const p = await phase1();

    // Step 15 — `--root` is REQUIRED to license the dimension (amendment 9).
    const calibrate = checked<{
      schema: string; dimension: string; outcome: string; encoding: string;
      propositions: Record<string, number>; samples: number; minBinN: number;
      bins: readonly { n: number; observed: number; belowFloor: boolean }[];
      groups: Record<string, unknown> | null;
      doctrineLint: { groupBy: string; missing: number; bare: number; multiChild: number } | null;
    }>(p, "calibrate");
    expect(calibrate.schema).toBe("renown-calibrate/1");
    expect({ dimension: calibrate.dimension, outcome: calibrate.outcome, encoding: calibrate.encoding })
      .toEqual({ dimension: "confidence", outcome: "outcome", encoding: "unit" });
    expect(calibrate.propositions).toEqual({ declared: 3, resolved: 2, unresolved: 1, conflicted: 0, nonBinary: 0 });
    expect(calibrate.samples).toBe(3);
    expect(calibrate.minBinN).toBe(10);
    expect(calibrate.bins.filter((b) => b.n > 0).length).toBe(3);
    expect(calibrate.bins.every((b) => b.belowFloor)).toBe(true);
    expect(calibrate.doctrineLint).toEqual({ groupBy: "judge", missing: 1, bare: 0, multiChild: 0 });
    expect(Object.keys(calibrate.groups ?? {}).sort()).toEqual(["(ungrouped)", "sextant", "tidewatch"]);

    // §1.1's propositions row also pins "two resolved-binary (**outcomes 0 and 1
    // represented**)", and NOTHING above can see it: `propositions`, `samples`,
    // the three occupied bins and `belowFloor` are every one of them invariant
    // under flipping `outcome0` → `outcome1` in docs/outcomes.md — same byte
    // length, still resolved-binary, still three distinct predictions. §1.1
    // takes explicit care to exclude exactly this degeneracy on the informed-use
    // side (the rate-bounds row forbids a degenerate 0 or 1) and leaves it
    // unguarded here, so it is asserted here.
    //
    // A bin's `observed` is its `outcomeSum / n` (renown-calibrate/src/
    // reports.ts), so `Σ n·observed` is the number of samples that resolved 1.
    // The bound is EXACT at both ends rather than approached: an all-ones bin
    // has `observed === 1` (x/x) and an all-zeros bin `observed === 0`, so a
    // corpus where every proposition resolves the same way attains 0 or
    // `samples` and fails. `binned === samples` is the control that makes the
    // upper bound decisive — without it, "fewer positives than samples" could
    // mean a dropped sample rather than an observed 0.
    const occupied = calibrate.bins.filter((b) => b.n > 0);
    const binned = occupied.reduce((total, b) => total + b.n, 0);
    const resolvedOne = occupied.reduce((total, b) => total + b.n * b.observed, 0);
    expect(binned).toBe(calibrate.samples);
    expect(resolvedOne).toBeGreaterThan(0); // some proposition resolved `outcome1`
    expect(resolvedOne).toBeLessThan(calibrate.samples); // …and some resolved `outcome0`

    // Step 16 — the identity stream's only coupling into the reports.
    const segmented = checked<{ schema: string; report: string; segmentation: string }>(p, "report-segments");
    expect(segmented.schema).toBe("renown-report/1");
    expect(segmented.report).toBe("calibration");
    expect(segmented.segmentation).toBe("identity-class");

    // Step 17 — the pooled value never travels without its multiset (I12/G15).
    const pooled = checked<{
      schema: string; policy: string; dimension: string; reduction: string; independence: string;
      handles: readonly { handle: string; pooled: string; values: readonly { value: string; occurrence: string }[]; unpoolable: readonly unknown[] }[];
    }>(p, "pool");
    expect(pooled.schema).toBe("renown-pool/1");
    expect({ policy: pooled.policy, dimension: pooled.dimension, reduction: pooled.reduction, independence: pooled.independence })
      .toEqual({ policy: "corroboration-sum", dimension: "corroboration", reduction: "sum", independence: "independent-sources-assumed" });
    const hull = pooled.handles.find((h) => h.handle === "prop_hull-refit-ships");
    if (hull === undefined) throw new Error("vacuity: pool reported no row for prop_hull-refit-ships");
    expect(hull.pooled).toBe("3.5"); // exact decimal string addition of "1.5" and "2"
    expect(hull.values.length).toBe(2);
    expect(hull.values.every((v) => v.occurrence.length > 0)).toBe(true);
    expect(hull.unpoolable.length).toBe(1); // the [1,2] interval, itemized, never midpointed

    // Step 18 — the R1 code host reaches the calibration reports.
    const queue = checked<{ schema: string; report: string; rows: readonly { document: string }[] }>(p, "review-queue");
    expect(queue.schema).toBe("renown-report/1");
    expect(queue.report).toBe("review-queue");
    expect(queue.rows.map((r) => r.document)).toContain("src/ship-estimate.ts");
  }, 300_000);
});

describe("§1.3 steps 19–21 — similarity stays separate, the near-atom lint fires, the same-as edge expands", () => {
  test("8. similar-hybrid / near-atoms / expand", async () => {
    const p = await phase1();

    // Step 19 — the outer pipeline, adapter-stamped (I15: never a match).
    const similar = checked<{
      schema: string; adapter: { name: string; model: { id: string; version: string; dim: number } };
      filtered: number | null; results: readonly unknown[];
    }>(p, "similar-hybrid");
    expect(similar.schema).toBe("renown-similar/1");
    expect(similar.adapter.name).toBe("char-ngram");
    expect(similar.adapter.model).toEqual({ id: "soverain-char-ngram", version: "1", dim: 256 });
    expect(similar.filtered).not.toBeNull();
    expect(similar.filtered ?? 0).toBeGreaterThan(0); // the prefilter restricted, not emptied

    // Step 20 — §1.6(c): the planted separator-variant pair reports; the
    // synonymous control pair does not. The lint is a SPELLING lint.
    const near = checked<{ schema: string; epsilon: number; pairs: readonly { a: string; b: string; cosineDistance: number }[] }>(p, "near-atoms");
    expect(near.schema).toBe("renown-near-atoms/1");
    expect(near.epsilon).toBe(0.4);
    const planted = near.pairs.find((pair) => pair.a === "warehouse-intake" && pair.b === "warehouse_intake");
    if (planted === undefined) throw new Error(`§1.6(c) planted pair missing; pairs=${JSON.stringify(near.pairs)}`);
    expect(planted.cosineDistance).toBe(0.1875);
    const control = near.pairs.some((pair) => [pair.a, pair.b].sort().join("|") === "depot-receiving|warehouse-intake");
    expect(control).toBe(false);
    // r2 §4.3.6 order law: `a < b` lexicographic, sorted (distance asc, a asc).
    expect(near.pairs.every((pair) => pair.a < pair.b)).toBe(true);
    expect(near.pairs.every((pair) => pair.cosineDistance <= near.epsilon)).toBe(true);
    expect([...near.pairs].sort((x, y) => x.cosineDistance - y.cosineDistance || (x.a < y.a ? -1 : x.a > y.a ? 1 : 0)))
      .toEqual([...near.pairs]);

    // Step 21 — §1.6(e): exactly one itemized expansion; the control edge is out.
    const expand = checked<{
      schema: string; base: { matches: readonly unknown[] };
      identity: { bindingBasis: string; expansions: readonly { from: string; to: string; likelihood: string; judge: string }[]; classFilter: unknown };
    }>(p, "expand");
    expect(expand.schema).toBe("renown-identity-query/1");
    expect(expand.identity.classFilter).toBeNull();
    expect(expand.identity.expansions.length).toBe(1);
    expect(expand.identity.expansions[0]).toMatchObject({
      from: "e_harbor-office", to: "e_pilot-boat", likelihood: "0.85", judge: "tidewatch",
    });
    expect(expand.identity.expansions.some((e) => e.to === "e_tug-fleet")).toBe(false); // 0.35 < 0.8
    expect(expand.base.matches.length).toBeGreaterThan(BASE_MATCH_COUNT);
  }, 300_000);
});

describe("§1.4.1 — normalizeEnvelope is exactly two transformations and nothing else", () => {
  test("9. all three root spellings, the home, extraTmp, and the two timestamp keys — with no sorting, rounding, or key dropping", async () => {
    const { h, staged } = await staging();
    const scratch = mkdtempSync(join(tmpdir(), "r4-e2e-normvec-"));
    const spellings = {
      asSpawned: staged.root,
      realpath: realpathSync(staged.root),
      cwdRelative: relative(REPO, staged.root), // amendment 9 — the checkout-depth trap
    };

    const normalized = h.normalizeEnvelope(
      {
        a: `${spellings.asSpawned}/docs/harbor-notes.md`,
        b: `${spellings.realpath}/src/ship-estimate.ts`,
        c: `${spellings.cwdRelative}/src/ship-estimate.ts`,
        home: `${staged.home}/handle.db`,
        tmp: `${scratch}/dataset/manifest.json`,
        generatedAt: "2026-08-14T09:00:00Z",
        nested: { servedAt: "2026-08-14T09:00:01.123Z", keep: "servedAt is a key, not a value" },
        unsorted: ["zulu", "alpha", "mike"],
        floats: [0.1875, 0.09666666666666668, 1e-7],
        nulls: { present: null },
        counted: 17,
      },
      staged,
      [scratch, realpathSync(scratch)],
    ) as Record<string, unknown>;

    // (a) all three spellings of the corpus root collapse to one literal.
    expect(normalized["a"]).toBe("<corpusRoot>/docs/harbor-notes.md");
    expect(normalized["b"]).toBe("<corpusRoot>/src/ship-estimate.ts");
    expect(normalized["c"]).toBe("<corpusRoot>/src/ship-estimate.ts");
    expect(normalized["home"]).toBe("<home>/handle.db");
    expect(normalized["tmp"]).toBe("<tmp>/dataset/manifest.json");
    // (b) only the two timestamp KEYS are rewritten, and only their values.
    expect(normalized["generatedAt"]).toBe("<timestamp>");
    expect(normalized["nested"]).toEqual({ servedAt: "<timestamp>", keep: "servedAt is a key, not a value" });
    // "Nothing else": no sorting, no float rounding, no key dropping.
    expect(normalized["unsorted"]).toEqual(["zulu", "alpha", "mike"]);
    expect(normalized["floats"]).toEqual([0.1875, 0.09666666666666668, 1e-7]);
    expect(normalized["nulls"]).toEqual({ present: null });
    expect(normalized["counted"]).toBe(17);
    expect(Object.keys(normalized).sort()).toEqual(
      ["a", "b", "c", "counted", "floats", "generatedAt", "home", "nested", "nulls", "tmp", "unsorted"],
    );
  }, 120_000);
});

// ════════════════════════════════════════════════════════════════════════════
// Subtask 2 — the write-time drive, the informed audit, and the freeze
// ════════════════════════════════════════════════════════════════════════════

describe("§1.5.1 — the LSP leg: an accepted completion writes a span-grain receipt", () => {
  test("10. lsp.jsonl re-validates strictly, is written by lsp:e2e, and its span equals the indexed occurrence span", async () => {
    const p = await phase2();
    const lines = readReceipts(p.staged.root, "lsp");

    expect(p.channels.lsp).toBeGreaterThanOrEqual(1); // §1.5.1 floor
    expect(lines.length).toBe(p.channels.lsp); // the returned count IS the strict count

    const report = envelopeOf<{ handles: readonly { handle: string; occurrences: readonly { ragId: string; document: string }[] }[] }>(p, "entities-report");
    for (const line of lines) {
      const verdict = p.h.validateReceiptLineStrict(line);
      if (!verdict.ok) throw new Error(`lsp receipt failed the r3 §5.2 strict profile: ${verdict.reason} — ${line}`);
      const record = JSON.parse(line) as Receipt;
      expect(record.schema).toBe("renown-receipt/1");
      expect(record.channel).toBe("lsp");
      expect(record.writer).toBe("lsp:e2e"); // §1.5.1 pins clientInfo.name "e2e"
      expect(record.defVersion).toMatch(/^def-v[1-9][0-9]*$/);
      expect(record.contextSha256).toMatch(/^[0-9a-f]{64}$/);
      expect(record.servedAt).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,3})?Z$/);
      // The span-grain join vector: the textEdit replace-run makes the receipt
      // span equal the indexed occurrence span, byte for byte.
      expect(record.document).not.toBeNull();
      expect(record.span).not.toBeNull();
      const span = record.span as { startByte: number; endByte: number };
      const ragId = `${String(record.document)}#b${String(span.startByte)}-${String(span.endByte)}`;
      const handleRow = report.handles.find((h) => h.handle === record.handle);
      if (handleRow === undefined) throw new Error(`lsp receipt names an undeclared handle '${record.handle}'`);
      expect(handleRow.occurrences.map((o) => o.ragId)).toContain(ragId);
    }
  }, 300_000);
});

describe("§1.5.2 — the MCP leg: the rejection IS the serving, the retry passes, the proactive serve is not a use", () => {
  test("11. mcp.jsonl carries the gate serves with spans and the definition serve with nulls", async () => {
    const p = await phase2();
    const lines = readReceipts(p.staged.root, "mcp");

    expect(p.channels.mcp).toBeGreaterThanOrEqual(3); // §1.5.2 floor
    expect(lines.length).toBe(p.channels.mcp);

    const records: Receipt[] = [];
    for (const line of lines) {
      const verdict = p.h.validateReceiptLineStrict(line);
      if (!verdict.ok) throw new Error(`mcp receipt failed the r3 §5.2 strict profile: ${verdict.reason} — ${line}`);
      const record = JSON.parse(line) as Receipt;
      expect(record.channel).toBe("mcp");
      expect(record.writer).toBe("mcp:e2e");
      expect(record.contextSha256).toMatch(/^[0-9a-f]{64}$/);
      records.push(record);
    }

    // The gate rejection served BOTH resolvable handles of the check document
    // in one round-trip (r3 §3.3.3) — and served each exactly once, which is
    // what proves the retry passed instead of rejecting again.
    const gate = records.filter((r) => r.document === "docs/intake-log.md");
    expect(gate.map((r) => r.handle).sort()).toEqual(["e_pilot-boat", "e_tug-fleet"]);
    expect(gate.every((r) => r.span !== null && r.span.endByte > r.span.startByte)).toBe(true);

    // The proactive `definition` serve carries no document and no span — r3
    // §3.3.5: a serve is not a use, so it must not inform anything.
    const proactive = records.filter((r) => r.document === null);
    expect(proactive.length).toBeGreaterThanOrEqual(1);
    expect(proactive.every((r) => r.span === null)).toBe(true);

    expect(gate.length + proactive.length).toBe(records.length);
  }, 300_000);
});

describe("§1.3 step 22 + §1.6(f) — the audit the drive makes measurable", () => {
  test("12. audit-informed reports a non-null rate strictly inside (0,1), a span-grain join, and exactly the permitted delta", async () => {
    const p = await phase2();
    const preflight = checked<AuditEnvelope>(p, "audit-preflight");
    const informed = checked<AuditEnvelope>(p, "audit-informed");

    // §1.5.3: the returned counts are the STRICT counts and must equal the
    // audit's own record count (the A2 permissive-reader / strict-writer
    // cross-check, made a standing e2e assertion).
    expect(informed.receipts).toEqual({
      records: p.channels.lsp + p.channels.mcp,
      malformed: 0,
      files: 2,
    });

    // §1.6(b): the rate is informed/total, computed — never designed. `rawUses`
    // is "occurrences that are not informed", and the denominator is constant
    // across the two audits (step 13 edits a card, and card-internal
    // occurrences are excluded), so this recomputation needs no hardcoded
    // numerator.
    const total = preflight.rawUses.count;
    const informedCount = total - informed.rawUses.count;
    expect(total).toBe(16);
    expect(informedCount).toBeGreaterThan(0);
    expect(informedCount).toBeLessThan(total);
    expect(informed.informedUseRate).toBe(informedCount / total);
    expect(informed.informedUseRate ?? 0).toBeGreaterThan(0);
    expect(informed.informedUseRate ?? 1).toBeLessThan(1);
    expect(informed.rawUses.count).toBeLessThan(preflight.rawUses.count);

    // §1.3 step 22: the audit names its join grain, and the drive's spans join.
    const joins = informed.receiptJoins ?? [];
    expect(joins.length).toBeGreaterThan(0);
    expect(joins.every((j) => j.joinGrain === "span")).toBe(true);

    // The binds-judged entry never enters the backlog and never leaves `judged`.
    expect(informed.rawUses.judged).toBe(1);
    expect(informed.rawUses.backlog.some((b) => b.ragId === BINDS_RAG_ID)).toBe(false);

    // §1.6(f), as amended (D5): exactly six keys may differ.
    const before = preflight as unknown as Record<string, unknown>;
    const after = informed as unknown as Record<string, unknown>;
    const changed = [...new Set([...Object.keys(before), ...Object.keys(after)])]
      .filter((key) => JSON.stringify(before[key]) !== JSON.stringify(after[key]))
      .sort();
    expect(changed).toEqual(["findings", "informedUseRate", "note", "rawUses", "receiptJoins", "receipts"]);
    expect(informed.note).toBeUndefined(); // the note is receipts-null only
    expect(informed.frozenHandleViolations).toBe(preflight.frozenHandleViolations);
    expect(informed.frozenHandleViolations).toBe(1);
    expect(informed.unclassifiedEdits).toBe(preflight.unclassifiedEdits);

    const key = (finding: unknown): string => JSON.stringify(finding);
    const beforeKeys = preflight.findings.map(key);
    const afterKeys = informed.findings.map(key);
    const cleared = preflight.findings.filter((f) => !afterKeys.includes(key(f)));
    const introduced = informed.findings.filter((f) => !beforeKeys.includes(key(f)));
    expect(cleared.map((f) => `${f.kind}:${f.handle}`)).toEqual(["missing-drift:e_quay-crane"]);
    expect(introduced.map((f) => `${f.kind}:${f.severity}:${f.handle}`)).toEqual(["stale-lock:warning:e_quay-crane"]);

    // §1.1's pinned use, second half: it **survives**. Test 5 proved there is
    // exactly one pin, on a declared non-frozen handle, sitting on a real
    // occurrence; what is left is that its version EXISTS on the card, which
    // shows up only as the absence of an `invalid-pin` finding — and step 22 is
    // the only audit that can speak to it.
    //
    // `occurrenceFindings` (renown-identity/src/edits.ts) pin-checks an
    // occurrence only when its handle has an `ok` card. Pre-judge, this card is
    // NOT ok — its `missing-drift` is a *structural* finding, so `readCard`
    // returns `ok: false` and the handle never enters `byHandle` — so the pin
    // branch is unreachable at step 12 and asserting "no `invalid-pin` at
    // preflight" would be vacuous. It is deliberately not asserted. Two positive
    // controls make step 22's absence mean something:
    //   · `staleLockFindings` skips `!outcome.ok` cards, so the `stale-lock`
    //     warning introduced just above for THIS handle is itself the witness
    //     that its card now reads clean and the pin branch ran; and
    //   · the pinned occurrence is in the audit's own population — the id
    //     computed from the fixture bytes is one this audit lists.
    // Relocating the pin to some other (perfectly legal) handle must fail the
    // first control: not because such a corpus would be wrong, but because this
    // proof's witness would no longer cover it, and the argument has to be
    // re-made here rather than silently lost.
    //
    // `frozen-handle-use` is checked over both audits and is not vacuous either
    // way: the population is non-empty at both (the `e_dockyard-trust`
    // violation, pinned at 1 above), so a pin relocated onto the frozen handle
    // would show up here as a second, differently-named violation.
    const pins = pinnedDocumentUses();
    const pin = pins[0];
    if (pins.length !== 1 || pin === undefined) {
      throw new Error(`§1.1 pins exactly one pinned \`(def-vN)\` use across the corpus documents; found ${String(pins.length)}`);
    }
    const label = (f: { kind: string; handle: string; path: string }): string => `${f.kind}:${f.handle}:${f.path}`;
    expect({
      pinnedCardResolvesAtStep22: introduced.some((f) => f.kind === "stale-lock" && f.handle === pin.handle),
      pinnedOccurrenceInAuditPopulation: informed.rawUses.backlog.some((b) => b.ragId === pin.ragId),
      invalidPins: informed.findings.filter((f) => f.kind === "invalid-pin").map(label),
      frozenUsesOfThePinnedHandle: [...preflight.findings, ...informed.findings]
        .filter((f) => f.kind === "frozen-handle-use" && f.handle === pin.handle)
        .map(label),
    }).toEqual({
      pinnedCardResolvesAtStep22: true,
      pinnedOccurrenceInAuditPopulation: true,
      invalidPins: [],
      frozenUsesOfThePinnedHandle: [],
    });
  }, 300_000);

  test("13. a receipts-free staged copy still reports the honest nulls (the r2 §2.5 regression, pinned e2e)", async () => {
    const { h } = await staging();
    const fresh = await h.stageCorpus();
    const env: Record<string, string | undefined> = { ...process.env, SOVERAIN_HOME: fresh.home };
    const indexed = await h.runRouter(["index", fresh.root, "--profiles", "code", "--json"], env);
    expect(indexed.exitCode).toBe(0);
    expect(existsSync(join(fresh.root, ".renown", "receipts"))).toBe(false);

    const audited = await h.runRouter(["entities", "audit", "--root", fresh.root, "--json"], env);
    expect(audited.exitCode).toBe(1);
    const audit = JSON.parse(audited.stdout.trim()) as AuditEnvelope;
    expect(audit.receipts).toBeNull();
    expect(audit.informedUseRate).toBeNull();
    expect(audit.note).toBe(AUDIT_NULL_NOTE);
    expect(audit.frozenHandleViolations).toBe(1);
    expect(audit.rawUses.count).toBe(16);
  }, 300_000);
});

describe("§1.4 — the frozen expectation: normalize, self-check, freeze or byte-compare", () => {
  test("14. demo-corpus-expected.json holds the whole catalog under the pinned serialization", async () => {
    const p = await phase2();

    // §1.6(a): the step set computed equals the catalog exactly — no missing,
    // no extra. The drive between 21 and 22 is not a step.
    expect([...p.steps.keys()].sort()).toEqual([...CATALOG].sort());

    // Every pinned exit code, asserted here as a set so the freeze can never
    // record a step that silently changed its verdict.
    expect(Object.fromEntries(CATALOG.map((id) => [id, stepOf(p, id).exitCode])))
      .toEqual(Object.fromEntries(CATALOG.map((id) => [id, EXIT[id]])));

    const steps: Record<string, { exitCode: number; envelope: unknown }> = {};
    for (const id of CATALOG) {
      const step = stepOf(p, id);
      steps[id] = {
        exitCode: step.exitCode,
        envelope: p.h.normalizeEnvelope(envelopeOf(p, id), p.staged, p.extraTmp),
      };
    }
    const artifact = { schema: "renown-e2e-expected/1", catalog: [...CATALOG], steps };
    const serialized = `${JSON.stringify(artifact, null, 2)}\n`; // §1.4.2

    // The clean-clone inversion class, caught before the freeze: not one
    // machine-local or checkout-depth-dependent spelling may reach the bytes.
    for (const spelling of [
      p.staged.root, realpathSync(p.staged.root), relative(REPO, p.staged.root),
      p.staged.home, realpathSync(p.staged.home),
      p.scratch, realpathSync(p.scratch),
    ]) {
      if (serialized.includes(spelling)) {
        throw new Error(`§1.4.1: the un-normalized spelling ${JSON.stringify(spelling)} reached the frozen bytes`);
      }
    }
    expect(/"(generatedAt|servedAt)":\s*(?!"<timestamp>")/.test(serialized)).toBe(false);
    expect(Object.keys(steps)).toEqual([...CATALOG]); // steps keys in catalog order

    if (!existsSync(EXPECTED_FILE)) {
      // §1.4.3 freeze governance (the r2 §6.2.1 oracle-expected pattern): the
      // self-checks above and in tests 8/12 have run; write, log, and pass.
      writeFileSync(EXPECTED_FILE, serialized);
      // eslint-disable-next-line no-console
      console.log(`froze conformance/fixtures/renown-e2e/demo-corpus-expected.json (${String(serialized.length)} bytes) — commit it [ADR-0011]`);
      const reparsed = JSON.parse(readFileSync(EXPECTED_FILE, "utf8")) as { schema: string; catalog: readonly string[]; steps: Record<string, unknown> };
      expect(reparsed.schema).toBe("renown-e2e-expected/1");
      expect(reparsed.catalog).toEqual([...CATALOG]);
      expect(Object.keys(reparsed.steps)).toEqual([...CATALOG]);
      return;
    }

    const committed = readFileSync(EXPECTED_FILE, "utf8");
    if (committed !== serialized) {
      const parsed = JSON.parse(committed) as { steps: Record<string, { exitCode: number; envelope: unknown }> };
      const drifted = CATALOG.filter((id) => JSON.stringify(parsed.steps[id]) !== JSON.stringify(steps[id]));
      throw new Error(
        `demo-corpus-expected.json no longer reproduces. Steps that differ: ${drifted.join(", ") || "(serialization only)"}. ` +
          "Regenerating a committed expectation is a new ADR (architecture.md §5) — never delete the file to make this pass.",
      );
    }
    expect(committed).toBe(serialized);
  }, 300_000);
});
