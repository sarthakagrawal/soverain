/**
 * Red-phase suite for conformance/renown-e2e/final-sweep.test.ts — R4 task #3:
 * the program-wide seeded re-run and the audit publication.
 * Contract: specs/contracts/r4-interfaces.md §3.1 (the two tiers — the
 * always-on tier re-executes every seeded generative suite in the program at
 * its committed CI depth as child processes; the deep tier is env-gated behind
 * RENOWN_SWEEP_DEEP=1 and fans out RENOWN_FUZZ_DEEP / RENOWN_ORACLE_DEEP /
 * RENOWN_MCP_DEEP; seeds are consumed verbatim from the committed files, never
 * mutated, never supplemented; RENOWN_JUDGE is never set), §3.2 (the
 * `renown-audit-publication/1` artifact and its three mechanical laws —
 * provenance closure, null-with-reason, reproducibility), §3.3 (the four
 * regeneration equalities — (a) as corrected by AMENDMENT 12: a regeneration
 * REPLAYS the §1.3 catalog through `audit-informed`; it is not the
 * "stage → drive → audit" shorthand the clause used to carry, which omitted
 * step 13 and so could never satisfy (b)), §5.2.3 (the suite obligations),
 * §6 (what freezes), §0.2 (hermeticity), §4.2/§4.3 (exit codes asserted
 * exactly; a child failure carries the child's identity and a bounded tail).
 * Consumes conformance/renown-e2e/harness.ts (task #1, merged) and
 * conformance/fixtures/renown-e2e/demo-corpus-expected.json [ADR-0011];
 * freezes renown/docs/identity-audit.json [ADR-0011].
 * checkpoints/renown-demo.sh and conformance/node-smoke-r4.mjs are
 * gate-executed, not bun-test-executed (§5.2.3) — this file does not run them.
 *
 * THE RED-PHASE LOADING RULE (r4 pre-commits no scaffolds): harness.ts arrives
 * with task #1. A top-level `import … from "./harness.ts"` would make the
 * MODULE fail to load, `bun test` would report ZERO tests, and the gate's
 * mechanical `number_of_tests` check would then pass on a threshold of zero.
 * Every access goes through the guarded dynamic import in `harness()` below,
 * so each test fails individually, loudly, and countably. Do not convert it to
 * a static import.
 *
 * Task 3: 9 tests — subtask 1 of 2 = tests 1–5 (the five §3.1 child re-runs;
 * the TS-scanner oracle counts as one test over three seed runs); subtask 2 of
 * 2 = tests 6–9 (the §3.3 regeneration equalities).
 */
import { describe, test, expect } from "bun:test";
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const REPO = fileURLToPath(new URL("../../", import.meta.url));
const HARNESS_PATH = fileURLToPath(new URL("./harness.ts", import.meta.url));
const HARNESS_URL = new URL("./harness.ts", import.meta.url).href;
const EXPECTED_FILE = join(REPO, "conformance", "fixtures", "renown-e2e", "demo-corpus-expected.json");
const PUBLICATION = join(REPO, "renown", "docs", "identity-audit.json");
/**
 * §1.3 step 13's recorded-judge fixture directory, resolved from THIS MODULE's
 * URL rather than from a relative string. `runRouter` pins the child's cwd to
 * the repo root (amendment 9), but this suite's own cwd is whatever `bun test`
 * was invoked from — the demo script, the gate, and a bare `bun test` do not
 * agree — and `--fixtures` is resolved by the child against its own cwd. An
 * absolute path is the only spelling that is invariant across all three, and it
 * never reaches a frozen artifact (the judge envelope is not published).
 */
const JUDGE_FIXTURES = join(REPO, "conformance", "fixtures", "renown-e2e", "judge");
/** §1.1's planted narrow edit: the one handle whose card enters the run
 *  awaiting a drift classification, and so the one step 13 judges. */
const JUDGED_HANDLE = "e_quay-crane";

const DEEP = process.env["RENOWN_SWEEP_DEEP"] === "1";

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

async function harness(): Promise<Harness> {
  if (!existsSync(HARNESS_PATH)) throw new Error("red: conformance/renown-e2e/harness.ts does not exist yet (r4 §1.5 — task #1 must be merged first)");
  const loaded = (await import(HARNESS_URL)) as Partial<Harness>;
  for (const name of ["stageCorpus", "runRouter", "normalizeEnvelope", "driveReceipts", "validateReceiptLineStrict"] as const) {
    if (typeof loaded[name] !== "function") throw new Error(`red: harness.ts does not export ${name}() (r4 §1.5)`);
  }
  return loaded as Harness;
}

// ─── §3.1 — the child re-runs ────────────────────────────────────────────────

const CHILDREN = {
  fuzz: "conformance/renown/fuzz-grammar.test.ts",
  oracle: "conformance/renown-profiles/ts-scanner-oracle.test.ts",
  algebra: "conformance/renown-algebra/oracle.test.ts",
  roundtrip: "conformance/renown/roundtrip-properties.test.ts",
  mcp: "conformance/renown-mcp/transcripts.test.ts",
} as const;

/** The committed seed files the children consume. The sweep reads them to prove
 *  non-vacuity and to prove it left them untouched; it never passes them on. */
const SEED_FILES = [
  "conformance/fixtures/renown/fuzz-seeds.json",
  "conformance/fixtures/renown-algebra/expr-seeds.json",
  "conformance/fixtures/renown-mcp/session-seeds.json",
] as const;

function seedSnapshot(): Record<string, string> {
  const snapshot: Record<string, string> = {};
  for (const relative of SEED_FILES) {
    const path = join(REPO, relative);
    if (!existsSync(path)) throw new Error(`the sweep's seed file ${relative} is missing (r4 §3.1)`);
    snapshot[relative] = readFileSync(path, "utf8");
  }
  return snapshot;
}

function tail(text: string, lines = 40): string {
  return text.split("\n").slice(-lines).join("\n");
}

/**
 * Re-executes one committed suite as a child process — env additions only, no
 * argv beyond the file, stdout/stderr captured, a bounded tail surfaced on
 * failure with the child's identity (§3.1, §4.3). Seed files are proven
 * untouched across every child run.
 */
function runChild(label: string, file: string, extraEnv: Readonly<Record<string, string>>): { stdout: string; stderr: string } {
  const path = join(REPO, file);
  if (!existsSync(path)) throw new Error(`the sweep's child suite ${file} does not exist`);
  const before = seedSnapshot();

  const out = spawnSync(process.execPath, ["test", file], {
    cwd: REPO,
    encoding: "utf8",
    env: { ...process.env, ...extraEnv },
    maxBuffer: 64 * 1024 * 1024,
  });

  const after = seedSnapshot();
  for (const relative of SEED_FILES) {
    if (after[relative] !== before[relative]) throw new Error(`${label}: the child mutated the committed seed file ${relative} — the sweep never adds or rewrites seeds (r4 §3.1)`);
  }

  const combined = `${out.stdout ?? ""}\n${out.stderr ?? ""}`;
  if (out.status !== 0) {
    throw new Error(
      `${label} (${file}${Object.keys(extraEnv).length > 0 ? ` with ${JSON.stringify(extraEnv)}` : ""}) exited ${String(out.status)}:\n${tail(combined)}`,
    );
  }
  // Non-vacuity: a child that reports zero tests exits 0 too. The sweep exists
  // to re-execute evidence, so the evidence has to have run.
  const passed = /\b(\d+)\s+pass\b/.exec(combined);
  if (passed === null || Number(passed[1]) < 1) {
    throw new Error(`${label} (${file}) reported no passing tests — the re-run was vacuous:\n${tail(combined)}`);
  }
  return { stdout: out.stdout ?? "", stderr: out.stderr ?? "" };
}

// ─── §3.2/§3.3 — the audit publication ───────────────────────────────────────

interface AuditEnvelope {
  ok: boolean;
  schema: string;
  receipts: { records: number; malformed: number; files: number } | null;
  informedUseRate: number | null;
  receiptJoins?: readonly { handle: string; joinGrain: string }[];
  rawUses: { count: number; judged: number; backlog: readonly unknown[] };
  unclassifiedEdits: number;
  frozenHandleViolations: number;
  findings: readonly unknown[];
}

interface Publication {
  schema: string;
  corpus: string;
  generator: string;
  audit: Record<string, unknown>;
  channels: { lsp: number; mcp: number };
  claim: {
    statement: string;
    scope: string;
    informedUseRate: number;
    strictWithin: string;
    residuals: readonly string[];
  };
  unsupported: readonly { metric: string; value: unknown; reason: string }[];
  repoCorpus: { informedUseRate: null; reason: string };
  review: { checkpoint: string; status: string };
}

const CORPUS_LABEL = "conformance/fixtures/renown-e2e/corpus (staged per r4 §1.2)";
const GENERATOR_LABEL = "conformance/renown-e2e/final-sweep.test.ts";
const STRICT_WITHIN = "(handle, identity-class, informed use)";
const RESIDUALS = ["display-is-not-comprehension", "world-drift", "raw-uses", "measured-not-assumed"] as const;
const REPO_CORPUS_REASON =
  "no receipts exist for the repository's own corpus; repo-level entities/ adoption is out of scope (D-gate decision pending) — the strong claim is NOT asserted for it";

function statementFor(rate: number): string {
  return (
    `Versioned identity holds for this corpus as measured: strict within ${STRICT_WITHIN} at informed-use rate ${String(rate)}; ` +
    "graded, provenance-carrying, and never pooled across class boundaries; residuals per renown-implementation-plan §1.3."
  );
}

/**
 * §3.2's serialization. The contract pins the artifact's key set and value
 * rules but not its byte form; §1.4.2 is the wave's one pinned serialization,
 * so the publication uses it too. Byte-equality under regeneration (§3.3a) is
 * meaningless without a pinned form, which is why this is a suite constant.
 */
function serialize(artifact: Publication): string {
  return `${JSON.stringify(artifact, null, 2)}\n`;
}

interface Regeneration {
  readonly h: Harness;
  readonly staged: StagedCorpus;
  readonly channels: { lsp: number; mcp: number };
  readonly audit: AuditEnvelope;
  readonly normalizedAudit: Record<string, unknown>;
  readonly artifact: Publication;
  readonly serialized: string;
  readonly strictLines: { lsp: number; mcp: number };
}

let regenerationMemo: Promise<Regeneration> | null = null;
/** Memoized so the four §3.3 tests share one catalog replay. */
function regenerate(): Promise<Regeneration> {
  regenerationMemo ??= runRegeneration();
  return regenerationMemo;
}

/** Envelopes ride the LAST non-empty stdout line (demo-corpus.test.ts's rule —
 *  a verb may print progress ahead of its envelope). */
function lastEnvelope<T>(stdout: string, id: string): T {
  const line = stdout.split("\n").filter((text) => text.trim() !== "").at(-1) ?? "";
  try {
    return JSON.parse(line) as T;
  } catch {
    throw new Error(`regeneration: step ${id} emitted no JSON envelope on stdout (last non-empty line: ${JSON.stringify(line.slice(0, 200))})`);
  }
}

async function runRegeneration(): Promise<Regeneration> {
  const h = await harness();
  if (!existsSync(JUDGE_FIXTURES)) throw new Error("red: conformance/fixtures/renown-e2e/judge/ does not exist yet (r4 §1.3 step 13 — task #1 commits it [ADR-0011])");
  const staged = await h.stageCorpus();
  const env: Record<string, string | undefined> = { ...process.env, SOVERAIN_HOME: staged.home };

  const step = async (id: string, args: readonly string[], expected: number, why = ""): Promise<RouterResult> => {
    const out = await h.runRouter(args, env);
    if (out.exitCode !== expected) {
      throw new Error(
        `regeneration: step ${id} exited ${String(out.exitCode)}; §1.3 pins ${String(expected)}${why === "" ? "" : ` (${why})`}\n${tail(`${out.stdout}\n${out.stderr}`, 20)}`,
      );
    }
    return out;
  };

  // ── §3.3(a) AS AMENDED (amendment 12) ──────────────────────────────────────
  // The clause used to say "a fresh stage → drive → audit run". That shorthand
  // omitted step 13, so the regenerated audit still carried `missing-drift` and
  // never acquired the `stale-lock` warning — the exact opposite pair from the
  // `audit-informed` envelope that (b) demands byte-equality with, which is
  // taken at the END of the 22-step catalog. The two clauses were mutually
  // unsatisfiable. A regeneration therefore REPLAYS the §1.3 catalog through
  // `audit-informed`: at minimum every step that MUTATES identity state, in
  // catalog order. (The steps left out — 02–09, 11, 12, 15–21 — are reads, or
  // write only to the temp dataset/scratch, so the audit's four inputs (the
  // index, the cards on disk, `.renown/lock.json`, `.renown/receipts/`) are
  // identical to the catalog's at the moment it audits.)
  //
  // THE ORDER IS THE DEMONSTRATION, NOT AN ACCIDENT. `refresh` (10) writes
  // `.renown/lock.json` carrying the card's PRE-judgment `cardSha256`; step 13
  // then rewrites those bytes and NO second refresh follows, so the hash
  // mismatches at audit time and `stale-lock` is a true report of the corpus's
  // real state (§1.6(f), amendment 8 D5). Hoisting the refresh after the judge —
  // or "helpfully" adding a second one — deletes the warning and breaks (b).
  // Do not tidy this.
  await step("01 index", ["index", staged.root, "--profiles", "code", "--json"], 0);
  await step("10 entities-refresh", ["entities", "refresh", "--root", staged.root, "--json"], 0);

  const judged = await step(
    "13 judge-drift",
    ["judge", JUDGED_HANDLE, "--kind", "edit-drift", "--provider", "recorded", "--fixtures", JUDGE_FIXTURES, "--root", staged.root, "--write", "--json"],
    0,
    "the recorded provider accepts; RENOWN_JUDGE is never set (§3.1, r2 §2.4.2)",
  );
  // Exit 0 alone is not enough. A recorded provider that accepted nothing, or
  // accepted without writing, would leave `missing-drift` standing and quietly
  // regenerate the very artifact this amendment exists to correct — so the
  // §1.3 step-13 envelope is asserted here, not assumed.
  const judgeVerdict = lastEnvelope<{ schema: string; accepted: boolean; written: boolean }>(judged.stdout, "13 judge-drift");
  if (judgeVerdict.schema !== "renown-judge/1" || !judgeVerdict.accepted || !judgeVerdict.written) {
    throw new Error(
      `regeneration: step 13 did not land the judgment (${JSON.stringify({ schema: judgeVerdict.schema, accepted: judgeVerdict.accepted, written: judgeVerdict.written })}) — ` +
        "§1.3 pins renown-judge/1 with accepted: true, written: true",
    );
  }

  const reindexed = await step("14 reindex", ["index", staged.root, "--profiles", "code", "--json"], 0);
  // Non-vacuity: the judged card's bytes changed, so hash-based invalidation
  // has to re-parse at least it. The exact {parsed, skipped, failed} triple is
  // demo-corpus.test.ts's to pin — this suite only needs the reindex to be real.
  const reindexReport = lastEnvelope<{ report: { parsed: number } }>(reindexed.stdout, "14 reindex").report;
  if (reindexReport.parsed < 1) throw new Error(`regeneration: step 14 re-parsed ${String(reindexReport.parsed)} documents — the judged card did not re-index (§1.3 step 14)`);

  // The §1.5 drive and the audit come after the reindex, exactly as the catalog
  // runs them (the LSP leg completes at an INDEXED occurrence, so a stale index
  // would give the receipt a different span and a different join grain).
  const channels = await h.driveReceipts(staged);

  const audited = await step("22 audit-informed", ["entities", "audit", "--root", staged.root, "--json"], 1, "the surviving frozen-handle-use pins it to 1");
  const audit = lastEnvelope<AuditEnvelope>(audited.stdout, "22 audit-informed");
  const normalizedAudit = h.normalizeEnvelope(audit, staged, []) as Record<string, unknown>;

  // §3.1.5 / §1.5.3: the strict line counts, recomputed here rather than
  // trusted, so §3.3(c)'s equality has two independent sides.
  const strictLines = { lsp: 0, mcp: 0 };
  for (const channel of ["lsp", "mcp"] as const) {
    const file = join(staged.root, ".renown", "receipts", `${channel}.jsonl`);
    if (!existsSync(file)) continue;
    for (const line of readFileSync(file, "utf8").split("\n")) {
      if (line.trim() === "") continue;
      const verdict = h.validateReceiptLineStrict(line);
      if (!verdict.ok) throw new Error(`regeneration: ${channel} receipt failed the strict profile: ${verdict.reason}`);
      strictLines[channel] += 1;
    }
  }

  const rate = audit.informedUseRate;
  if (rate === null) throw new Error("regeneration: the audit reported a null rate after a live drive — nothing to publish");

  const artifact: Publication = {
    schema: "renown-audit-publication/1",
    corpus: CORPUS_LABEL,
    generator: GENERATOR_LABEL,
    audit: normalizedAudit,
    channels,
    claim: {
      statement: statementFor(rate),
      scope: "demo-corpus",
      informedUseRate: rate,
      strictWithin: STRICT_WITHIN,
      residuals: [...RESIDUALS],
    },
    unsupported: [],
    repoCorpus: { informedUseRate: null, reason: REPO_CORPUS_REASON },
    review: { checkpoint: "C5", status: "queued" },
  };

  return { h, staged, channels, audit, normalizedAudit, artifact, serialized: serialize(artifact), strictLines };
}

// ════════════════════════════════════════════════════════════════════════════
// Subtask 1 — the always-on tier: every seeded generative suite, re-executed
// ════════════════════════════════════════════════════════════════════════════

describe("§3.1 — the program-wide seeded re-run", () => {
  test("1. the grammar fuzz re-runs over its three committed seeds", () => {
    const seeds = JSON.parse(readFileSync(join(REPO, SEED_FILES[0]), "utf8")) as { seeds: number[]; ciCases: number; deepCases: number };
    expect(seeds.seeds).toEqual([20260812, 424243, 971131]);
    expect(seeds.ciCases).toBe(1000);
    expect(seeds.deepCases).toBe(100000);
    runChild("fuzz-grammar", CHILDREN.fuzz, DEEP ? { RENOWN_FUZZ_DEEP: "1" } : {});
  }, 1_800_000);

  test("2. the TS-scanner oracle re-runs at all three DECISIONS-verified seeds", () => {
    // The pinned seed plus the two RENOWN_ORACLE_SEED overrides — three child
    // runs, one test. Under the deep tier the oracle FLAGS grammar-rejected
    // input and never fails (the 602b618 semantics), so exit 0 still holds.
    const deepEnv = DEEP ? { RENOWN_ORACLE_DEEP: "1" } : {};
    runChild("ts-scanner-oracle (ORACLE_SEED 20260813)", CHILDREN.oracle, deepEnv);
    runChild("ts-scanner-oracle (seed 424242)", CHILDREN.oracle, { ...deepEnv, RENOWN_ORACLE_SEED: "424242" });
    runChild("ts-scanner-oracle (seed 271828)", CHILDREN.oracle, { ...deepEnv, RENOWN_ORACLE_SEED: "271828" });
  }, 1_800_000);

  test("3. the algebra native≡SQL oracle re-runs over its five committed seeds", () => {
    const seeds = JSON.parse(readFileSync(join(REPO, SEED_FILES[1]), "utf8")) as { seeds: number[]; ciCases: number };
    expect(seeds.seeds).toEqual([11, 23, 37, 53, 71]);
    expect(seeds.ciCases).toBe(200);
    // Recorded honestly: this child has no deep flag — the standard matrix IS
    // the deep run.
    runChild("algebra-oracle", CHILDREN.algebra, {});
  }, 1_800_000);

  test("4. the G13/G14 roundtrip properties re-run as committed", () => {
    runChild("roundtrip-properties", CHILDREN.roundtrip, {});
  }, 1_800_000);

  test("5. the MCP transcripts, never-crash fuzz, and serve-set property re-run over their committed seeds", () => {
    const seeds = JSON.parse(readFileSync(join(REPO, SEED_FILES[2]), "utf8")) as { seeds: number[]; ciCases: number; maxCalls: number };
    expect(Array.isArray(seeds.seeds)).toBe(true);
    expect(seeds.seeds.length).toBeGreaterThan(0); // the contract cites the file, never the literals
    expect(seeds.ciCases).toBeGreaterThan(0);
    expect(process.env["RENOWN_JUDGE"]).toBeUndefined(); // §3.1: the sweep never sets it
    runChild("mcp-transcripts", CHILDREN.mcp, DEEP ? { RENOWN_MCP_DEEP: "1" } : {});
  }, 1_800_000);
});

// ════════════════════════════════════════════════════════════════════════════
// Subtask 2 — the audit publication and the §3.3 regeneration equalities
// ════════════════════════════════════════════════════════════════════════════

describe("§3.2/§3.3 — the audit publication reproduces, agrees, and stays honest", () => {
  test("6. (a) a fresh replay of the §1.3 catalog through audit-informed byte-equals renown/docs/identity-audit.json", async () => {
    const run = await regenerate();

    // Shape first, so a freeze can never record a malformed artifact.
    expect(run.artifact.schema).toBe("renown-audit-publication/1");
    expect(run.artifact.corpus).toBe(CORPUS_LABEL);
    expect(run.artifact.generator).toBe(GENERATOR_LABEL);
    expect(run.artifact.claim.scope).toBe("demo-corpus");
    expect(run.artifact.claim.strictWithin).toBe(STRICT_WITHIN);
    expect(run.artifact.claim.residuals).toEqual([...RESIDUALS]);
    expect(run.artifact.review).toEqual({ checkpoint: "C5", status: "queued" });
    // No machine-local spelling may reach a published artifact (the wave's
    // recurring clean-clone inversion class).
    expect(run.serialized.includes(run.staged.root)).toBe(false);
    expect(run.serialized.includes(run.staged.home)).toBe(false);

    if (!existsSync(PUBLICATION)) {
      // §1.4.3 freeze semantics, applied to §3.2's artifact: self-checked
      // above, written here, committed [ADR-0011] in the same gated commit.
      writeFileSync(PUBLICATION, run.serialized);
      // eslint-disable-next-line no-console
      console.log(`froze renown/docs/identity-audit.json (${String(run.serialized.length)} bytes) — commit it [ADR-0011]`);
      const reparsed = JSON.parse(readFileSync(PUBLICATION, "utf8")) as Publication;
      expect(reparsed.schema).toBe("renown-audit-publication/1");
      return;
    }

    const committed = readFileSync(PUBLICATION, "utf8");
    if (committed !== run.serialized) {
      const parsed = JSON.parse(committed) as Record<string, unknown>;
      const fresh = JSON.parse(run.serialized) as Record<string, unknown>;
      const drifted = [...new Set([...Object.keys(parsed), ...Object.keys(fresh)])]
        .filter((key) => JSON.stringify(parsed[key]) !== JSON.stringify(fresh[key]));
      throw new Error(
        `renown/docs/identity-audit.json no longer reproduces. Keys that differ: ${drifted.join(", ") || "(serialization only)"}. ` +
          "The published numbers cannot drift from the behavior that produced them without an ADR (§3.2 law 3).",
      );
    }
    expect(committed).toBe(run.serialized);
  }, 900_000);

  test("7. (b) the artifact's audit object byte-equals demo-corpus-expected.json's audit-informed envelope", async () => {
    const run = await regenerate();
    if (!existsSync(EXPECTED_FILE)) throw new Error("red: conformance/fixtures/renown-e2e/demo-corpus-expected.json does not exist yet (task #1 freezes it)");
    const expected = JSON.parse(readFileSync(EXPECTED_FILE, "utf8")) as {
      schema: string;
      catalog: readonly string[];
      steps: Record<string, { exitCode: number; envelope: unknown }>;
    };
    expect(expected.schema).toBe("renown-e2e-expected/1");
    expect(expected.catalog.at(-1)).toBe("audit-informed");
    const step = expected.steps["audit-informed"];
    if (step === undefined) throw new Error("demo-corpus-expected.json has no audit-informed step");
    expect(step.exitCode).toBe(1);
    // The two frozen artifacts can never disagree.
    expect(JSON.stringify(run.normalizedAudit)).toBe(JSON.stringify(step.envelope));
    expect(JSON.stringify(run.artifact.audit)).toBe(JSON.stringify(step.envelope));
  }, 900_000);

  test("8. (c) channels equals the fresh drive's strict counts and the audit's own record count", async () => {
    const run = await regenerate();
    expect(run.channels).toEqual(run.strictLines); // returned counts ARE the strict counts
    expect(run.channels.lsp).toBeGreaterThanOrEqual(1);
    expect(run.channels.mcp).toBeGreaterThanOrEqual(3);
    expect(run.audit.receipts).not.toBeNull();
    const receipts = run.audit.receipts as { records: number; malformed: number; files: number };
    expect(receipts.records).toBe(run.channels.lsp + run.channels.mcp);
    expect(receipts.malformed).toBe(0); // zero malformed in a toolchain-only corpus
    expect(receipts.files).toBe(2);
    expect(run.artifact.channels).toEqual(run.channels);
    // §3.2 law 1 — provenance closure: the artifact publishes no number the
    // frozen audit surface did not compute.
    expect(run.artifact.claim.informedUseRate).toBe(run.audit.informedUseRate);
    expect(run.artifact.claim.statement).toContain(String(run.audit.informedUseRate));
    expect(run.artifact.claim.statement).toBe(statementFor(run.artifact.claim.informedUseRate));
    expect(run.artifact.claim.informedUseRate).toBeGreaterThan(0);
    expect(run.artifact.claim.informedUseRate).toBeLessThan(1);
  }, 900_000);

  test("9. (d) the null-with-reason ledger: nothing defaults to 0, and the repo corpus claims nothing", async () => {
    const run = await regenerate();
    // §3.3(d): the demo corpus supports every published metric, so the ledger
    // is empty — and it is a ledger, not an omission.
    expect(Array.isArray(run.artifact.unsupported)).toBe(true);
    expect(run.artifact.unsupported).toEqual([]);
    // §3.2 law 2 — null with reason. The one metric the receipts do not
    // support is published as null WITH its machine-readable reason, never 0.
    expect(run.artifact.repoCorpus.informedUseRate).toBeNull();
    expect(run.artifact.repoCorpus.reason).toBe(REPO_CORPUS_REASON);
    // The honesty this whole wave exists to demonstrate: a rate is published
    // only because receipts exist, and it is strictly inside (0,1).
    expect(run.audit.informedUseRate).not.toBeNull();
    expect(run.audit.rawUses.count).toBeGreaterThan(0); // residual "raw-uses" is real, not rhetorical
    expect(run.artifact.claim.residuals).toContain("raw-uses");
    expect(run.artifact.claim.residuals).toContain("measured-not-assumed");
    // C4's pattern governs review: the artifact ships queued, never signed off
    // by its own author.
    expect(run.artifact.review.status).toBe("queued");
    expect(run.artifact.review.checkpoint).toBe("C5");
  }, 900_000);
});
