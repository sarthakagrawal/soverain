/**
 * Red-phase suite for conformance/renown-e2e/doc-claims.test.ts — R4 task #2:
 * the two published documents and the mechanism that keeps them from drifting
 * away from the shipped CLI.
 * Contract: specs/contracts/r4-interfaces.md §2.1 (guide.md's thirteen H2
 * sections, order pinned, prose free; §11 cites renown/docs/identity-audit.json
 * by path and rule and inlines NO numbers — §0.4; §12 is one row per frozen
 * envelope `schema` string), §2.2 (the claim-marker grammar and the pinned
 * extraction pattern), §2.3 (the claim floor — every id below MUST appear and
 * pass), §2.4 (misconceptions.md = the nine renown-spec §13.3 bullets, in spec
 * order, as M-1…M-9, each with an executable demonstration), §2.5 (the
 * doc-claims.ts execution contract: the coverage bijection, hermetic
 * subprocess-shaped checkers, the pinned `claim <ID>: ` failure prefix, and
 * this file as the CI entry), §5.2.2 (the suite obligations), §0.2
 * (hermeticity), §4.4 (parsed envelopes and exit codes, never stderr prose).
 * Normative: renown/renown-implementation-plan.md §1 + §1.3 (the conditional
 * form the identity claim is published in), specs/normative/renown-spec-1.0.md
 * §13.3 (the nine misconceptions). Consumes conformance/renown-e2e/harness.ts
 * (task #1, merged) and conformance/fixtures/renown-e2e/** [ADR-0011].
 *
 * THE RED-PHASE LOADING RULE (r4 pre-commits no scaffolds): doc-claims.ts is
 * this task's deliverable and harness.ts arrives with task #1. A top-level
 * `import … from "./doc-claims.ts"` would make the MODULE fail to load, `bun
 * test` would report ZERO tests, and the gate's mechanical `number_of_tests`
 * check would then pass on a threshold of zero. Every access goes through the
 * guarded dynamic imports below, so each test fails individually, loudly, and
 * countably. Do not convert them to static imports.
 *
 * Task 2: 13 tests — subtask 1 of 2 = tests 1–7 (guide coverage + the C-CLI /
 * C-CORE / C-ALG / C-ID / C-JUDGE floor batches); subtask 2 of 2 = tests 8–13
 * (the closed bijection, C-CAL, C-EMB, the two write-time claims, C-AUD, and
 * the nine misconception demonstrations).
 */
import { describe, test, expect } from "bun:test";
import { existsSync, mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const REPO = fileURLToPath(new URL("../../", import.meta.url));
const HARNESS_PATH = fileURLToPath(new URL("./harness.ts", import.meta.url));
const HARNESS_URL = new URL("./harness.ts", import.meta.url).href;
const DOC_CLAIMS_PATH = fileURLToPath(new URL("./doc-claims.ts", import.meta.url));
const DOC_CLAIMS_URL = new URL("./doc-claims.ts", import.meta.url).href;
const GUIDE = join(REPO, "renown", "docs", "guide.md");
const MISCONCEPTIONS = join(REPO, "renown", "docs", "misconceptions.md");

// ─── The §1.5 / §2.5 surfaces, declared structurally (never statically imported) ───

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
  driveReceipts(staged: StagedCorpus): Promise<{ lsp: number; mcp: number }>;
}
interface ClaimContext {
  readonly repoRoot: string;
  stage(): Promise<StagedCorpus>;
  readonly runRouter: Harness["runRouter"];
  readonly env: Readonly<Record<string, string | undefined>>;
}
interface ClaimResult {
  readonly id: string;
  readonly pass: boolean;
  readonly detail: string;
}
interface ClaimCheck {
  readonly id: string;
  run(ctx: ClaimContext): Promise<ClaimResult>;
}
interface DocClaims {
  readonly CLAIMS: readonly ClaimCheck[];
  extractClaimIds(markdown: string): readonly string[];
  runClaims(ids: readonly string[], ctx: ClaimContext): Promise<readonly ClaimResult[]>;
}

async function harness(): Promise<Harness> {
  if (!existsSync(HARNESS_PATH)) throw new Error("red: conformance/renown-e2e/harness.ts does not exist yet (r4 §1.5 — task #1 must be merged first)");
  return (await import(HARNESS_URL)) as unknown as Harness;
}

async function docClaims(): Promise<DocClaims> {
  if (!existsSync(DOC_CLAIMS_PATH)) throw new Error("red: conformance/renown-e2e/doc-claims.ts does not exist yet (r4 §2.5 — CLAIMS / extractClaimIds / runClaims)");
  const loaded = (await import(DOC_CLAIMS_URL)) as Partial<DocClaims>;
  if (!Array.isArray(loaded.CLAIMS)) throw new Error("red: doc-claims.ts does not export the CLAIMS registry (r4 §2.5)");
  for (const name of ["extractClaimIds", "runClaims"] as const) {
    if (typeof loaded[name] !== "function") throw new Error(`red: doc-claims.ts does not export ${name}() (r4 §2.5)`);
  }
  return loaded as DocClaims;
}

function readDoc(path: string, which: string): string {
  if (!existsSync(path)) throw new Error(`red: renown/docs/${which} does not exist yet (r4 §2.1/§2.4)`);
  return readFileSync(path, "utf8");
}

// ─── The §2.3 floor ──────────────────────────────────────────────────────────

const FLOOR_CLI = ["C-CLI-1", "C-CLI-2", "C-CLI-3", "C-CLI-4"] as const;
const FLOOR_CORE = ["C-CORE-1", "C-CORE-2", "C-CORE-3"] as const;
const FLOOR_ALG = ["C-ALG-1", "C-ALG-2", "C-ALG-3"] as const;
const FLOOR_ID_A = ["C-ID-1", "C-ID-2", "C-ID-3"] as const;
const FLOOR_ID_B = ["C-ID-4", "C-ID-5"] as const;
const FLOOR_JUDGE = ["C-JUDGE-1", "C-JUDGE-2"] as const;
const FLOOR_CAL = ["C-CAL-1", "C-CAL-2"] as const;
const FLOOR_EMB = ["C-EMB-1", "C-EMB-2"] as const;
const FLOOR_LSP = ["C-LSP-1"] as const;
const FLOOR_MCP = ["C-MCP-1", "C-AUD-1"] as const;
const MISCONCEPTIONS_IDS = ["M-1", "M-2", "M-3", "M-4", "M-5", "M-6", "M-7", "M-8", "M-9"] as const;

/**
 * §2.3's twenty-three ids, plus C-CLI-4. C-CLI-4 is NOT in the frozen §2.3
 * table — §2.3 explicitly permits the guide to add more, and the DECISIONS
 * 2026-08-14 R4-entry observation queued it for the author path: §2.1's
 * envelope-reference table is not covered by the §2.5.1 coverage bijection
 * (which binds markers and the appendix only), so a missing row would drift
 * silently. C-CLI-4 = "the §12 table lists exactly the frozen `schema`
 * strings". Test 1 additionally asserts that mechanism structurally, so the
 * hole is closed twice.
 */
const FLOOR = [
  ...FLOOR_CLI, ...FLOOR_CORE, ...FLOOR_ALG, ...FLOOR_ID_A, ...FLOOR_ID_B,
  ...FLOOR_JUDGE, ...FLOOR_CAL, ...FLOOR_EMB, ...FLOOR_LSP, ...FLOOR_MCP,
] as const;

/**
 * The r1 (C2) + r2 (§7.8) + r3 (§6) + r4 (§6) frozen envelope `schema`
 * strings §2.1.12's table must carry one row each. The guide may list more
 * (m2's shapes carry no versioned schema string — see the C-CLI-3 note in the
 * R4 author-path report); it may never list fewer.
 */
const FROZEN_SCHEMAS = [
  // r1 §2.5 — checkpoint C2
  "renown-ast/1", "renown-adopt/1", "renown-compile/1", "renown-linemap/1",
  "renown-export/1", "renown-dataset/1",
  // r2 §7.8 — the seventeen
  "renown-algebra/1", "renown-algebra-result/1", "renown-lock/1",
  "renown-entities-list/1", "renown-entities-scaffold/1", "renown-entities-refresh/1",
  "renown-entities-report/1", "renown-entities-audit/1", "renown-judge/1",
  "renown-identity-query/1", "renown-receipt/1", "renown-calibrate/1",
  "renown-pool/1", "renown-report/1", "renown-embed/1", "renown-similar/1",
  "renown-near-atoms/1",
  // r3 §6
  "renown-mcp-check/1", "renown-mcp-compile/1", "renown-mcp-serve/1",
  "renown-mcp-definition/1", "renown-mcp-transcript/1",
  // r4 §6
  "renown-e2e-expected/1", "renown-audit-publication/1",
] as const;

// ─── The claim-execution environment (one per suite run) ─────────────────────

let envMemo: Promise<{ dc: DocClaims; ctx: ClaimContext; h: Harness }> | null = null;
function claimEnv(): Promise<{ dc: DocClaims; ctx: ClaimContext; h: Harness }> {
  envMemo ??= (async () => {
    const h = await harness();
    const dc = await docClaims();
    const home = mkdtempSync(join(tmpdir(), "r4-doc-claims-home-"));
    const ctx: ClaimContext = {
      repoRoot: REPO,
      stage: () => h.stageCorpus(),
      runRouter: h.runRouter,
      env: { ...process.env, SOVERAIN_HOME: home },
    };
    return { dc, ctx, h };
  })();
  return envMemo;
}

/**
 * Runs a floor batch and fails with the §2.5.2 prefix so a broken doc claim is
 * findable from CI output alone.
 */
async function runFloorBatch(ids: readonly string[]): Promise<readonly ClaimResult[]> {
  const { dc, ctx } = await claimEnv();
  const registered = new Set(dc.CLAIMS.map((check) => check.id));
  const missing = ids.filter((id) => !registered.has(id));
  if (missing.length > 0) throw new Error(`red: CLAIMS has no checker for ${missing.join(", ")} (r4 §2.3 floor / §2.5.1 coverage law)`);

  const results = await dc.runClaims(ids, ctx);
  expect(results.map((result) => result.id)).toEqual([...ids]);
  const failed = results.filter((result) => !result.pass);
  if (failed.length > 0) {
    throw new Error(failed.map((result) => `claim ${result.id}: ${result.detail}`).join("\n"));
  }
  // Vacuity guard: a checker that proves nothing has nothing to say.
  for (const result of results) {
    if (result.detail.trim().length === 0) throw new Error(`claim ${result.id}: passed with an empty detail — a checker must report what it executed (r4 §2.5.2)`);
  }
  return results;
}

/** Slices a `## <n>. …` H2 section out of the guide. */
function h2Sections(markdown: string): { heading: string; body: string }[] {
  const lines = markdown.split("\n");
  const sections: { heading: string; body: string }[] = [];
  let current: { heading: string; body: string[] } | null = null;
  for (const line of lines) {
    if (/^##\s+(?!#)/.test(line)) {
      if (current !== null) sections.push({ heading: current.heading, body: current.body.join("\n") });
      current = { heading: line.replace(/^##\s+/, "").trim(), body: [] };
    } else if (current !== null) {
      current.body.push(line);
    }
  }
  if (current !== null) sections.push({ heading: current.heading, body: current.body.join("\n") });
  return sections;
}

/**
 * The first column of a section's markdown table, header dropped. §2.2 pins
 * the appendix's columns as `| ID | Section | Claim |`, so column 1 is the ID —
 * and a body row with no ID cell survives here rather than being filtered away,
 * which is what makes "a table row without a marker fails" enforceable.
 */
function tableColumn(body: string): string[] {
  const cells = body
    .split("\n")
    .filter((line) => line.trim().startsWith("|"))
    .map((line) => (line.split("|")[1] ?? "").replace(/`/g, "").trim())
    .filter((cell) => !/^:?-{2,}:?$/.test(cell));
  return cells.slice(1); // drop the header row
}

/** Body-row count of a section's markdown table (header and separator dropped). */
function tableRowCount(body: string): number {
  return tableColumn(body).length;
}

// ════════════════════════════════════════════════════════════════════════════
// Subtask 1 — guide coverage and the deterministic floor batches
// ════════════════════════════════════════════════════════════════════════════

describe("§2.1/§2.2/§2.3 — guide.md's structure, its markers, and the floor it must carry", () => {
  test("1. thirteen H2 sections in order, the pinned marker grammar, the floor as a subset, and the envelope table", async () => {
    const { dc } = await claimEnv();
    const guide = readDoc(GUIDE, "guide.md");

    // §2.2 grammar, exercised on vectors before it is trusted on the document.
    expect(dc.extractClaimIds("nothing here")).toEqual([]);
    expect(
      dc.extractClaimIds("first (claim C-CLI-1) then (claim M-9) then a repeat (claim C-CLI-1) and a near miss (claim c-cli-2) (claim NOTANID)"),
    ).toEqual(["C-CLI-1", "M-9", "C-CLI-1"]);

    // §2.1 structure: thirteen H2 sections, numbered, in order. Prose is free.
    const sections = h2Sections(guide);
    expect(sections.map((section) => section.heading.match(/^(\d+)\./)?.[1] ?? section.heading))
      .toEqual(["1", "2", "3", "4", "5", "6", "7", "8", "9", "10", "11", "12", "13"]);

    // §2.2: markers extract in document order with no duplicates.
    const guideIds = dc.extractClaimIds(guide);
    expect(guideIds.length).toBeGreaterThan(0);
    expect([...new Set(guideIds)].length).toBe(guideIds.length);
    expect(guideIds.every((id) => /^C-[A-Z]+(?:-[A-Z0-9]+)*-[0-9]+$/.test(id))).toBe(true);

    // §2.3: the floor is a subset of what the guide actually claims.
    const guideSet = new Set(guideIds);
    const absent = FLOOR.filter((id) => !guideSet.has(id));
    expect(absent).toEqual([]);

    // §2.5.1: the registry's ids are unique (one half of the bijection; the
    // closed form is test 8).
    const registryIds = dc.CLAIMS.map((check) => check.id);
    expect([...new Set(registryIds)].length).toBe(registryIds.length);

    // §0.4 / §2.1.11: the audit section cites the artifact by PATH and RULE and
    // inlines no numbers — the artifact belongs to task #3.
    const audited = sections[10]!;
    expect(audited.body).toContain("renown/docs/identity-audit.json");
    expect(audited.body).toContain("C5");
    const inlinedRate = /\b0\.\d+\b/.exec(audited.body);
    if (inlinedRate !== null) throw new Error(`§2.1.11 inlines a number (${inlinedRate[0]}); the guide cites the path and the rule, never the value`);

    // §2.1.12: one row per frozen envelope schema string (the silent-drift hole
    // the DECISIONS R4-entry observation named; C-CLI-4 checks it too). Column
    // order is NOT pinned for this table, so the schema strings are read out of
    // the whole slice and matched against the row count.
    const reference = sections[11]!.body;
    const listed = [...new Set([...reference.matchAll(/renown-[a-z0-9-]+\/[0-9]+/g)].map((match) => match[0]))];
    const missingRows = FROZEN_SCHEMAS.filter((schema) => !listed.includes(schema));
    expect(missingRows).toEqual([]);
    expect(tableRowCount(reference)).toBe(listed.length); // exactly one row per schema
  }, 120_000);

  test("2. C-CLI-1…4 — the exit-code law, the seventeen-verb usage, versioned envelopes, and the reference table", async () => {
    await runFloorBatch(FLOOR_CLI);
  }, 300_000);

  test("3. C-CORE-1…3 — clean files strip byte-identically, values are never rescaled, code hosts never lose lines", async () => {
    await runFloorBatch(FLOOR_CORE);
  }, 300_000);

  test("4. C-ALG-1…3 — honest negation, reported fragments, and an algebra that admits no similarity", async () => {
    await runFloorBatch(FLOOR_ALG);
  }, 300_000);

  test("5. C-ID-1…3 — clarify merges classes, a non-clarify edit without drift lints, split/merge quarantines", async () => {
    await runFloorBatch(FLOOR_ID_A);
  }, 300_000);

  test("6. C-ID-4…5 — a receipt-free audit reports null and never 0, and informed use names its join grain", async () => {
    await runFloorBatch(FLOOR_ID_B);
  }, 300_000);

  test("7. C-JUDGE-1…2 — out-of-vocabulary output is rejected untouched, and CI never invokes a model", async () => {
    await runFloorBatch(FLOOR_JUDGE);
  }, 300_000);
});

// ════════════════════════════════════════════════════════════════════════════
// Subtask 2 — the closed bijection and the claims that need the write-time surface
// ════════════════════════════════════════════════════════════════════════════

describe("§2.4/§2.5.1 — the coverage law closes over both documents and the appendix", () => {
  test("8. guide ∪ misconceptions ≡ CLAIMS ≡ the §13 appendix table, with M-1…M-9 in spec order", async () => {
    const { dc } = await claimEnv();
    const guide = readDoc(GUIDE, "guide.md");
    const misconceptions = readDoc(MISCONCEPTIONS, "misconceptions.md");

    // §2.4: the nine renown-spec §13.3 bullets, in spec order, one marker each.
    const misconceptionIds = dc.extractClaimIds(misconceptions);
    expect(misconceptionIds).toEqual([...MISCONCEPTIONS_IDS]);

    const guideIds = dc.extractClaimIds(guide);
    const documentIds = [...guideIds, ...misconceptionIds];
    expect([...new Set(documentIds)].length).toBe(documentIds.length); // no duplicates across the pair

    // §2.5.1: a bijection — every published claim is executed, every checker
    // checks a published claim.
    const registryIds = dc.CLAIMS.map((check) => check.id);
    expect([...registryIds].sort()).toEqual([...documentIds].sort());

    // §2.1.13: the appendix lists exactly the same set — every row carries a
    // marker, every marker has a row, nothing twice.
    const appendix = h2Sections(guide)[12]!;
    const tableIds = tableColumn(appendix.body);
    expect(tableIds.every((id) => /^[A-Z]+(?:-[A-Z0-9]+)*-[0-9]+$/.test(id))).toBe(true);
    expect([...new Set(tableIds)].length).toBe(tableIds.length);
    expect([...tableIds].sort()).toEqual([...documentIds].sort());
  }, 120_000);

  test("9. C-CAL-1…2 — a wrong 0/1 prediction nulls logLoss instead of clamping, and pooling refuses undeclared policies", async () => {
    await runFloorBatch(FLOOR_CAL);
  }, 300_000);

  test("10. C-EMB-1…2 — every similarity result is adapter-stamped, and the near-atom report is a lint", async () => {
    await runFloorBatch(FLOOR_EMB);
  }, 300_000);

  test("11. C-LSP-1 — completion serves the active definition and acceptance writes a validated receipt", async () => {
    const results = await runFloorBatch(FLOOR_LSP);
    // §2.5.2: this claim's checker must drive the real write-time surface, not
    // a fixture — the drive is the evidence, so the corpus must show for it.
    const { h } = await claimEnv();
    const staged = await h.stageCorpus();
    const env = { ...process.env, SOVERAIN_HOME: staged.home };
    expect((await h.runRouter(["index", staged.root, "--profiles", "code", "--json"], env)).exitCode).toBe(0);
    const channels = await h.driveReceipts(staged);
    expect(channels.lsp).toBeGreaterThanOrEqual(1);
    expect(existsSync(join(staged.root, ".renown", "receipts", "lsp.jsonl"))).toBe(true);
    expect(results[0]!.id).toBe("C-LSP-1");
  }, 300_000);

  test("12. C-MCP-1 + C-AUD-1 — serve-before-accept round-trips, and the published rate is informed/total", async () => {
    const results = await runFloorBatch(FLOOR_MCP);
    expect(results.map((result) => result.id)).toEqual([...FLOOR_MCP]);
    // The MCP channel's receipts exist for the same reason C-MCP-1 passes: the
    // rejection IS the serving (r3 §3.3.3).
    const { h } = await claimEnv();
    const staged = await h.stageCorpus();
    const env = { ...process.env, SOVERAIN_HOME: staged.home };
    expect((await h.runRouter(["index", staged.root, "--profiles", "code", "--json"], env)).exitCode).toBe(0);
    const channels = await h.driveReceipts(staged);
    expect(channels.mcp).toBeGreaterThanOrEqual(3);
    expect(existsSync(join(staged.root, ".renown", "receipts", "mcp.jsonl"))).toBe(true);
    // C-AUD-1 has two halves. The rate half is executed here, over a live
    // drive. The artifact-reproduction half is renown/docs/identity-audit.json's
    // and is asserted always-on by final-sweep §3.3(a) — task #3 — because the
    // artifact does not exist until #3 freezes it. Neither half goes unproven.
    const audited = await h.runRouter(["entities", "audit", "--root", staged.root, "--json"], env);
    expect(audited.exitCode).toBe(1);
    const audit = JSON.parse(audited.stdout.trim()) as {
      receipts: { records: number; malformed: number; files: number } | null;
      informedUseRate: number | null;
      rawUses: { count: number };
    };
    expect(audit.receipts).not.toBeNull();
    expect(audit.receipts!.malformed).toBe(0);
    expect(audit.informedUseRate ?? 0).toBeGreaterThan(0);
    expect(audit.informedUseRate ?? 1).toBeLessThan(1);
  }, 300_000);

  test("13. M-1…M-9 — every misconception's demonstration executes the naive expectation and shows the actual behavior", async () => {
    await runFloorBatch(MISCONCEPTIONS_IDS);
  }, 600_000);
});
