/**
 * conformance/renown-e2e/doc-claims.ts — R4 task #2: the mechanism that keeps
 * renown/docs/guide.md and renown/docs/misconceptions.md from drifting away
 * from the shipped CLI.
 *
 * Contract: specs/contracts/r4-interfaces.rn §2.2 (the pinned claim-marker
 * grammar), §2.5 (this file's execution contract — `CLAIMS` / `extractClaimIds`
 * / `runClaims`, hermetic subprocess-shaped checkers, the coverage bijection).
 * Consumes conformance/renown-e2e/harness.ts (task #1, merged, never edited)
 * for its `StagedCorpus` shape only — every checker drives the frozen router
 * (`ctx.runRouter`) as a subprocess, never a package import of program
 * internals (the DocumentParser precedent this program uses everywhere else).
 *
 * Subtask 1 of 2 registers the C-CLI / C-CORE / C-ALG / C-ID / C-JUDGE floor
 * checkers (r4 §2.3). Subtask 2 appends C-CAL / C-EMB / C-LSP / C-MCP /
 * C-AUD-1 and the nine M-1…M-9 misconception checkers to `CLAIMS` — the
 * markers for all of those already appear in guide.md (§2.3's floor is a
 * subset of what the guide claims), but their checkers land with subtask 2.
 */
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { driveReceipts, type StagedCorpus } from "./harness.ts";

// ─── Fixture locations (suite-local `new URL(...)` constants — the standing
// no-`fixtures-r4.ts` rule, r4 §0.4) ───────────────────────────────────────

const DRIFT_VOCAB_PATH = fileURLToPath(new URL("../fixtures/renown-identity/drift-vocabulary.json", import.meta.url));
const JUDGE_FIXTURES_DIR = fileURLToPath(new URL("../fixtures/renown-identity/judge/", import.meta.url));
const SYNTHETIC_CALIBRATE_DIR = fileURLToPath(new URL("../fixtures/renown-calibrate/synthetic/", import.meta.url));
const NEAR_CORPUS_DIR = fileURLToPath(new URL("../fixtures/renown-embed/near-corpus/", import.meta.url));

// ─── The r4 §2.5 execution-contract surfaces (verbatim) ───────────────────

export interface RouterResult {
  readonly exitCode: number;
  readonly stdout: string;
  readonly stderr: string;
}

export interface ClaimContext {
  readonly repoRoot: string;
  stage(): Promise<StagedCorpus>;
  readonly runRouter: (args: readonly string[], env: Readonly<Record<string, string | undefined>>) => Promise<RouterResult>;
  readonly env: Readonly<Record<string, string | undefined>>;
}

export interface ClaimResult {
  readonly id: string;
  readonly pass: boolean;
  readonly detail: string;
}

export interface ClaimCheck {
  readonly id: string;
  run(ctx: ClaimContext): Promise<ClaimResult>;
}

// ─── §2.2 — the pinned claim-marker grammar ────────────────────────────────

const CLAIM_MARKER_PATTERN = /\(claim ([A-Z]+(?:-[A-Z0-9]+)*-[0-9]+)\)/g;

/** Document order, no deduplication (the §2.5.1 duplicate vector depends on it). */
export function extractClaimIds(markdown: string): readonly string[] {
  const ids: string[] = [];
  for (const match of markdown.matchAll(CLAIM_MARKER_PATTERN)) {
    const id = match[1];
    if (id !== undefined) ids.push(id);
  }
  return ids;
}

export async function runClaims(ids: readonly string[], ctx: ClaimContext): Promise<readonly ClaimResult[]> {
  const byId = new Map(CLAIMS.map((check) => [check.id, check] as const));
  const results: ClaimResult[] = [];
  for (const id of ids) {
    const check = byId.get(id);
    if (check === undefined) {
      results.push({ id, pass: false, detail: `no checker is registered in CLAIMS for ${id}` });
      continue;
    }
    try {
      results.push(await check.run(ctx));
    } catch (error) {
      results.push({ id, pass: false, detail: error instanceof Error ? error.message : String(error) });
    }
  }
  return results;
}

// ─── The r1(C2)/r2(§7.8)/r3(§6)/r4(§6) frozen envelope `schema` freeze list ─
// (own copy — doc-claims.ts and doc-claims.test.ts are independently
// authored surfaces that must agree by construction, not by import).

const FROZEN_SCHEMAS: readonly string[] = [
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
];

// ─── Small hermetic helpers (temp corpora built by this file, never the repo) ─

function lastJsonLine(stdout: string): unknown {
  const lines = stdout.trim().split("\n").filter((line) => line.trim() !== "");
  const last = lines.at(-1);
  if (last === undefined) return null;
  try {
    return JSON.parse(last);
  } catch {
    return null;
  }
}

async function runJson(
  ctx: ClaimContext,
  args: readonly string[],
  env: Readonly<Record<string, string | undefined>> = ctx.env,
): Promise<{ readonly result: RouterResult; readonly envelope: unknown }> {
  const result = await ctx.runRouter(args, env);
  return { result, envelope: lastJsonLine(result.stdout) };
}

/** Writes a small standalone corpus under a fresh temp dir; never the repo tree. */
function writeMiniCorpus(prefix: string, files: Readonly<Record<string, string>>): string {
  const root = mkdtempSync(join(tmpdir(), prefix));
  for (const [relativePath, content] of Object.entries(files)) {
    const full = join(root, relativePath);
    mkdirSync(dirname(full), { recursive: true });
    writeFileSync(full, content);
  }
  return root;
}

function driftVocabularyMergedWith(extra: Readonly<Record<string, unknown>>): string {
  const vocabulary = JSON.parse(readFileSync(DRIFT_VOCAB_PATH, "utf8")) as Record<string, unknown>;
  return JSON.stringify({ ...vocabulary, ...extra });
}

/** The r2 §6.2.2.5 out-of-vocabulary fixture: `e_dial`'s mid-edit card + the
 * recorded `edit-drift` response that names `meaning-shifted` — not one of
 * the six §2.8 declared drift kinds. Shared by C-JUDGE-1 and C-JUDGE-2. */
const CARD_DIAL_MID_EDIT = `# e_dial

Current definition:

{<Dial, any circular indicator face, analog or digital. ^def-v2(active)>}

History:

{<Dial, the analog indicator face. ^def-v1(superseded_by(def-v2),edit(widen))>}
`;

function buildDialCorpus(prefix: string): string {
  return writeMiniCorpus(prefix, {
    "renown-registry.json": driftVocabularyMergedWith({ entities: { e_dial: { card: "entities/e_dial.rn" } } }),
    "entities/e_dial.rn": CARD_DIAL_MID_EDIT,
  });
}

// ─── A shared, read-only base staging: stage → index → refresh → report/audit
// (preflight). Memoized once per suite run: many floor checkers (C-CORE-3,
// C-ALG-1/2, C-ID-1..4) only ever READ this state, so they share one staging
// instead of paying for it repeatedly. Checkers that WRITE to a corpus
// (C-ID-5's synthetic receipt) stage their own, independent copy. */

interface BaseCorpus {
  readonly staged: StagedCorpus;
  readonly indexResult: RouterResult;
  readonly reportPre: unknown;
  readonly auditPreResult: RouterResult;
  readonly auditPre: unknown;
}

let baseMemo: Promise<BaseCorpus> | null = null;

function base(ctx: ClaimContext): Promise<BaseCorpus> {
  baseMemo ??= (async () => {
    const staged = await ctx.stage();
    const indexResult = await ctx.runRouter(["index", staged.root, "--profiles", "code", "--json"], ctx.env);
    if (indexResult.exitCode !== 0) {
      throw new Error(`base corpus staging: index exited ${String(indexResult.exitCode)}: ${indexResult.stderr}`);
    }
    const refreshed = await ctx.runRouter(["entities", "refresh", "--root", staged.root, "--json"], ctx.env);
    if (refreshed.exitCode !== 0) {
      throw new Error(`base corpus staging: entities refresh exited ${String(refreshed.exitCode)}: ${refreshed.stderr}`);
    }
    const { envelope: reportPre } = await runJson(ctx, ["entities", "report", "--root", staged.root, "--json"]);
    const auditPreResult = await ctx.runRouter(["entities", "audit", "--root", staged.root, "--json"], ctx.env);
    const auditPre = lastJsonLine(auditPreResult.stdout);
    return { staged, indexResult, reportPre, auditPreResult, auditPre };
  })();
  return baseMemo;
}

interface ReportHandle {
  readonly handle: string;
  readonly frozen: boolean;
  readonly activeVersion: string | null;
  readonly classes: readonly { readonly label: string; readonly members: readonly string[] }[];
}
interface ReportEnvelope {
  readonly handles: readonly ReportHandle[];
}
interface AuditFinding {
  readonly kind: string;
  readonly severity: string;
  readonly handle: string;
}
interface AuditEnvelope {
  readonly receipts: { readonly records: number; readonly malformed: number; readonly files: number } | null;
  readonly informedUseRate: number | null;
  readonly note?: string;
  readonly receiptJoins?: readonly { readonly handle: string; readonly joinGrain: string }[];
  readonly rawUses: { readonly count: number };
  readonly frozenHandleViolations: number;
  readonly findings: readonly AuditFinding[];
}

function findHandle(report: ReportEnvelope, handle: string): ReportHandle {
  const found = report.handles.find((h) => h.handle === handle);
  if (found === undefined) throw new Error(`entities report carries no row for '${handle}'`);
  return found;
}

// ════════════════════════════════════════════════════════════════════════════
// C-CLI — the router's own laws
// ════════════════════════════════════════════════════════════════════════════

const CLI_CLAIMS: readonly ClaimCheck[] = [
  {
    id: "C-CLI-1",
    async run(ctx) {
      const { indexResult, auditPreResult } = await base(ctx);
      const unknown = await ctx.runRouter(["renown-nonexistent-verb-zzz"], ctx.env);
      if (indexResult.exitCode !== 0) return { id: "C-CLI-1", pass: false, detail: `index (an ok operation) exited ${String(indexResult.exitCode)}, expected 0` };
      if (auditPreResult.exitCode !== 1) return { id: "C-CLI-1", pass: false, detail: `entities audit before any receipts exist (findings present) exited ${String(auditPreResult.exitCode)}, expected 1` };
      if (unknown.exitCode !== 2) return { id: "C-CLI-1", pass: false, detail: `an unknown verb exited ${String(unknown.exitCode)}, expected 2` };
      return {
        id: "C-CLI-1",
        pass: true,
        detail:
          "drove `index` (exit 0, ok), `entities audit` over a receipts-free corpus " +
          "(exit 1, findings reported: missing-drift + frozen-handle-use), and an " +
          "unknown verb (exit 2, usage) over the real router — the three exit codes " +
          "the program-wide law admits, each demonstrated by a distinct invocation.",
      };
    },
  },
  {
    id: "C-CLI-2",
    async run(ctx) {
      const unknown = await ctx.runRouter(["renown-nonexistent-verb-zzz"], ctx.env);
      if (unknown.exitCode !== 2) return { id: "C-CLI-2", pass: false, detail: `unknown verb exited ${String(unknown.exitCode)}, expected 2` };
      const verbs = [
        "check", "strip", "index", "query", "compile", "ast", "adopt", "export",
        "algebra", "entities", "judge", "calibrate", "pool", "report", "similar", "lsp", "mcp",
      ];
      const missing = verbs.filter((verb) => !unknown.stderr.includes(verb));
      if (missing.length > 0) return { id: "C-CLI-2", pass: false, detail: `usage text on stderr is missing verb(s): ${missing.join(", ")}; stderr=${unknown.stderr}` };
      return {
        id: "C-CLI-2",
        pass: true,
        detail: `an unknown verb exited 2 and its stderr usage block named all seventeen verbs: ${verbs.join(", ")}.`,
      };
    },
  },
  {
    id: "C-CLI-3",
    async run(ctx) {
      const { staged } = await base(ctx);
      const { result: indexRes, envelope: indexEnv } = await runJson(ctx, ["index", staged.root, "--profiles", "code", "--json"]);
      const { result: queryRes, envelope: queryEnv } = await runJson(ctx, ["query", "--written", "^e_harbor-office", "--root", staged.root, "--json"]);
      const { result: checkRes, envelope: checkEnv } = await runJson(ctx, ["check", join(staged.root, "docs", "harbor-notes.md"), "--json"]);
      const { result: astRes, envelope: astEnv } = await runJson(ctx, ["ast", join(staged.root, "src", "ship-estimate.ts"), "--json"]);

      const unversioned: { readonly name: string; readonly result: RouterResult; readonly envelope: unknown }[] = [
        { name: "index", result: indexRes, envelope: indexEnv },
        { name: "query", result: queryRes, envelope: queryEnv },
        { name: "check", result: checkRes, envelope: checkEnv },
      ];
      for (const { name, result, envelope } of unversioned) {
        if (envelope === null || typeof envelope !== "object") {
          return { id: "C-CLI-3", pass: false, detail: `'${name} --json' produced no envelope (exit ${String(result.exitCode)}): ${result.stdout.slice(0, 200)}` };
        }
        if ("schema" in (envelope as Record<string, unknown>)) {
          return { id: "C-CLI-3", pass: false, detail: `'${name} --json' unexpectedly carries a 'schema' field — the m1/m2 core shapes are pinned unversioned` };
        }
      }
      if (astEnv === null || typeof astEnv !== "object" || (astEnv as Record<string, unknown>)["schema"] !== "renown-ast/1") {
        return { id: "C-CLI-3", pass: false, detail: `'ast --json' did not carry the versioned schema 'renown-ast/1' (got ${JSON.stringify((astEnv as Record<string, unknown> | null)?.["schema"])})` };
      }
      return {
        id: "C-CLI-3",
        pass: true,
        detail:
          "drove index/query/check --json and confirmed none carries a 'schema' field " +
          "(the m1/m2 core shapes stay unversioned), then drove ast --json and confirmed " +
          "it carries the versioned schema 'renown-ast/1' — the two populations the claim distinguishes.",
      };
    },
  },
  {
    id: "C-CLI-4",
    async run(ctx) {
      const guidePath = join(ctx.repoRoot, "renown", "docs", "guide.md");
      if (!existsSync(guidePath)) return { id: "C-CLI-4", pass: false, detail: "renown/docs/guide.md does not exist" };
      const guide = readFileSync(guidePath, "utf8");
      const section12 = sectionBody(guide, 12);
      if (section12 === null) return { id: "C-CLI-4", pass: false, detail: "guide.md has no '## 12.' section" };
      const listed = [...new Set([...section12.matchAll(/renown-[a-z0-9-]+\/[0-9]+/g)].map((m) => m[0]))];
      const missing = FROZEN_SCHEMAS.filter((schema) => !listed.includes(schema));
      if (missing.length > 0) return { id: "C-CLI-4", pass: false, detail: `guide.md §12 is missing frozen schema row(s): ${missing.join(", ")}` };
      const extra = listed.filter((schema) => !FROZEN_SCHEMAS.includes(schema));
      if (extra.length > 0) return { id: "C-CLI-4", pass: false, detail: `guide.md §12 lists schema string(s) outside the frozen freeze lists: ${extra.join(", ")}` };
      return {
        id: "C-CLI-4",
        pass: true,
        detail: `guide.md §12 names all ${String(FROZEN_SCHEMAS.length)} frozen 'schema' strings (r1 C2 + r2 §7.8 + r3 §6 + r4 §6), one row each.`,
      };
    },
  },
];

/** Slices the body of `## <n>. …` (1-based section number) out of a guide. */
function sectionBody(markdown: string, n: number): string | null {
  const lines = markdown.split("\n");
  let capturing = false;
  const body: string[] = [];
  for (const line of lines) {
    const heading = /^##\s+(\d+)\./.exec(line);
    if (heading !== null) {
      if (capturing) break;
      capturing = Number(heading[1]) === n;
      continue;
    }
    if (capturing) body.push(line);
  }
  return capturing || body.length > 0 ? body.join("\n") : null;
}

// ════════════════════════════════════════════════════════════════════════════
// C-CORE — the renown-core theorems, live over real invocations
// ════════════════════════════════════════════════════════════════════════════

const CORE_CLAIMS: readonly ClaimCheck[] = [
  {
    id: "C-CORE-1",
    async run(ctx) {
      const root = mkdtempSync(join(tmpdir(), "r4-doc-claim-core1-"));
      const filePath = join(root, "clean.md");
      const original = "Just plain prose with no renown markup at all.\nA second, equally plain line.\n";
      writeFileSync(filePath, original);

      const { result: checkResult, envelope: checkEnvelope } = await runJson(ctx, ["check", filePath, "--json"]);
      if (checkResult.exitCode !== 0) return { id: "C-CORE-1", pass: false, detail: `check on a clean file exited ${String(checkResult.exitCode)}, expected 0` };
      const checkOk = (checkEnvelope as { ok?: boolean } | null)?.ok;
      if (checkOk !== true) return { id: "C-CORE-1", pass: false, detail: `check on a clean file reported ok:${String(checkOk)}` };

      const { result: stripResult, envelope: stripEnvelope } = await runJson(ctx, ["strip", filePath, "--json"]);
      if (stripResult.exitCode !== 0) return { id: "C-CORE-1", pass: false, detail: `strip on a clean file exited ${String(stripResult.exitCode)}, expected 0` };
      const output = (stripEnvelope as { output?: string } | null)?.output;
      if (output !== original) {
        return { id: "C-CORE-1", pass: false, detail: `strip output was not byte-identical to the clean input (got ${JSON.stringify(output)}, expected ${JSON.stringify(original)})` };
      }
      return {
        id: "C-CORE-1",
        pass: true,
        detail: "a clean file (no renown markup, `check` reports ok:true) strips through the real CLI to bytes identical to the input — verified byte-for-byte.",
      };
    },
  },
  {
    id: "C-CORE-2",
    async run(ctx) {
      const registry = JSON.stringify({
        schemaVersion: "renown/registry@2",
        dimensions: {
          confidence: {
            scale: "probability", encoding: "percent", integersOnly: false,
            domain: { lo: "0", hi: "1", loClosed: true, hiClosed: true }, pool: "none",
          },
        },
        tags: { confidence: { dimension: "confidence" } },
      });
      const root = writeMiniCorpus("r4-doc-claim-core2-", {
        "renown-registry.json": registry,
        "docs/good.md": "{<A properly scaled estimate. ^widget,confidence[0.9]>}\n",
        "docs/bad.md": "{<A mistakenly percent-literal estimate. ^widget,confidence[90]>}\n",
      });
      const { result, envelope } = await runJson(ctx, ["index", root, "--json"]);
      // §4.2 exit law: `index` exits 1 when `failed > 0`.
      if (result.exitCode !== 1) return { id: "C-CORE-2", pass: false, detail: `index over one good + one out-of-domain doc exited ${String(result.exitCode)}, expected 1` };
      const parsed = envelope as { report?: { parsed?: number; failed?: number }; failedDocuments?: readonly { path: string; diagnostics: readonly { code: string; message: string }[] }[] } | null;
      if (parsed?.report?.parsed !== 1 || parsed.report.failed !== 1) {
        return { id: "C-CORE-2", pass: false, detail: `expected report {parsed:1, failed:1}, got ${JSON.stringify(parsed?.report)}` };
      }
      const bad = (parsed.failedDocuments ?? []).find((doc) => doc.path === "docs/bad.md");
      if (bad === undefined) return { id: "C-CORE-2", pass: false, detail: "docs/bad.md (confidence[90], domain [0,1]) did not fail — 90 was silently accepted" };
      const rn006 = bad.diagnostics.find((d) => d.code === "RN006");
      if (rn006 === undefined) return { id: "C-CORE-2", pass: false, detail: `docs/bad.md failed for a reason other than RN006: ${JSON.stringify(bad.diagnostics)}` };
      if (!rn006.message.includes("outside the domain")) return { id: "C-CORE-2", pass: false, detail: `RN006 message did not name a domain violation: ${rn006.message}` };
      return {
        id: "C-CORE-2",
        pass: true,
        detail:
          "over a dimension declared with domain [0,1]: 'confidence[0.9]' indexes cleanly and " +
          `'confidence[90]' is rejected by RN006 ('${rn006.message}') rather than being ` +
          "silently rescaled to 0.9 — 90 is never quietly reinterpreted as a percent of 1.",
      };
    },
  },
  {
    id: "C-CORE-3",
    async run(ctx) {
      const { staged } = await base(ctx);
      const codeHost = join(staged.root, "src", "ship-estimate.ts");
      const { result, envelope } = await runJson(ctx, ["compile", codeHost, "--json"]);
      if (result.exitCode !== 0) return { id: "C-CORE-3", pass: false, detail: `compile over the annotated code host exited ${String(result.exitCode)}, expected 0` };
      const parsed = envelope as { ok?: boolean; map?: { pairs?: readonly (readonly number[])[] } | null } | null;
      const pairs = parsed?.map?.pairs;
      if (parsed?.ok !== true || pairs === undefined || pairs === null || pairs.length === 0) {
        return { id: "C-CORE-3", pass: false, detail: `compile did not return a non-empty line map: ${JSON.stringify(parsed)}` };
      }
      const isIdentity = pairs.every((pair, i) => pair[0] === i + 1 && pair[1] === i + 1);
      if (!isIdentity) return { id: "C-CORE-3", pass: false, detail: `the code host's line map was not the identity: ${JSON.stringify(pairs)}` };
      return {
        id: "C-CORE-3",
        pass: true,
        detail: `compiling the corpus's annotated TypeScript code host produced a ${String(pairs.length)}-pair line map that is exactly the identity — no output line lost or reordered.`,
      };
    },
  },
];

// ════════════════════════════════════════════════════════════════════════════
// C-ALG — the query algebra
// ════════════════════════════════════════════════════════════════════════════

const ALGEBRA_CLAIMS: readonly ClaimCheck[] = [
  {
    id: "C-ALG-1",
    async run(ctx) {
      const { staged } = await base(ctx);
      const { result: terminal, envelope: terminalEnv } = await runJson(ctx, ["algebra", "all() \\ scope(salience)", "--root", staged.root, "--json"]);
      if (terminal.exitCode !== 0) return { id: "C-ALG-1", pass: false, detail: `'all() \\\\ scope(salience)' exited ${String(terminal.exitCode)}, expected 0` };
      const fragment = (terminalEnv as { plan?: { fragment?: string } } | null)?.plan?.fragment;
      if (fragment !== "terminal") return { id: "C-ALG-1", pass: false, detail: `'all() \\\\ scope(salience)' reported fragment '${String(fragment)}', expected 'terminal'` };

      const bareNegation = await ctx.runRouter(["algebra", "\\ scope(salience)", "--root", staged.root, "--json"], ctx.env);
      if (bareNegation.exitCode !== 2) {
        return { id: "C-ALG-1", pass: false, detail: `a bare '\\\\ scope(salience)' (no left operand) exited ${String(bareNegation.exitCode)}, expected 2 (parse error — no such construct exists)` };
      }
      return {
        id: "C-ALG-1",
        pass: true,
        detail:
          "'all() \\\\ scope(salience)' evaluates (exit 0, fragment: terminal) — the only spelling of " +
          "sequence-level absence — while a bare '\\\\ scope(salience)' with no left operand is a parse " +
          "error (exit 2): the grammar admits difference, `left \\\\ right`, and nothing that reads as bare set negation.",
      };
    },
  },
  {
    id: "C-ALG-2",
    async run(ctx) {
      const { staged } = await base(ctx);
      const { result: monotone, envelope: monotoneEnv } = await runJson(ctx, ["algebra", "scope(salience) & written(confidence)", "--root", staged.root, "--json"]);
      const { result: terminal, envelope: terminalEnv } = await runJson(ctx, ["algebra", "all() \\ scope(salience)", "--root", staged.root, "--json"]);
      if (monotone.exitCode !== 0 || terminal.exitCode !== 0) {
        return { id: "C-ALG-2", pass: false, detail: `algebra queries did not both exit 0 (got ${String(monotone.exitCode)}, ${String(terminal.exitCode)})` };
      }
      const monotoneFragment = (monotoneEnv as { schema?: string; plan?: { fragment?: string } } | null);
      const terminalFragment = (terminalEnv as { schema?: string; plan?: { fragment?: string } } | null);
      if (monotoneFragment?.schema !== "renown-algebra-result/1" || monotoneFragment.plan?.fragment !== "monotone") {
        return { id: "C-ALG-2", pass: false, detail: `'scope(salience) & written(confidence)' did not report fragment 'monotone': ${JSON.stringify(monotoneFragment)}` };
      }
      if (terminalFragment?.schema !== "renown-algebra-result/1" || terminalFragment.plan?.fragment !== "terminal") {
        return { id: "C-ALG-2", pass: false, detail: `'all() \\\\ scope(salience)' did not report fragment 'terminal': ${JSON.stringify(terminalFragment)}` };
      }
      return {
        id: "C-ALG-2",
        pass: true,
        detail:
          "a conjunction ('scope(salience) & written(confidence)') reports plan.fragment 'monotone' and a " +
          "difference expression ('all() \\\\ scope(salience)') reports plan.fragment 'terminal' — every " +
          "renown-algebra-result/1 envelope carries the G7 classification.",
      };
    },
  },
  {
    id: "C-ALG-3",
    async run(ctx) {
      const badAst = JSON.stringify({ schema: "renown-algebra/1", expr: { op: "similar", threshold: "0.5" } });
      const result = await ctx.runRouter(["algebra", "--ast", badAst, "--json"], ctx.env);
      if (result.exitCode !== 2) return { id: "C-ALG-3", pass: false, detail: `an AST document with a 'similar' set-expr node exited ${String(result.exitCode)}, expected 2 (RA001 — no such node exists in the schema)` };
      const envelope = lastJsonLine(result.stdout) as { ok?: boolean; errors?: readonly { code?: string }[] } | null;
      if (envelope?.ok !== false || !(envelope.errors ?? []).some((e) => e.code === "RA001")) {
        return { id: "C-ALG-3", pass: false, detail: `expected an RA001-carrying failure envelope, got ${JSON.stringify(envelope)}` };
      }
      return {
        id: "C-ALG-3",
        pass: true,
        detail:
          "an ast document naming a similarity-shaped set-expression op ('similar') is rejected at parse " +
          "time (RA001, exit 2) — the renown-algebra/1 schema has no similarity, embedding, or judge " +
          "construct for any input to name.",
      };
    },
  },
];

// ════════════════════════════════════════════════════════════════════════════
// C-ID — versioned identity
// ════════════════════════════════════════════════════════════════════════════

const IDENTITY_CLAIMS: readonly ClaimCheck[] = [
  {
    id: "C-ID-1",
    async run(ctx) {
      const { reportPre } = await base(ctx);
      const report = reportPre as ReportEnvelope;
      const clarified = findHandle(report, "e_harbor-office"); // v1 --clarify--> v2
      const split = findHandle(report, "e_dockyard-trust"); // frozen split, non-clarify
      if (clarified.classes.length !== 1) {
        return { id: "C-ID-1", pass: false, detail: `e_harbor-office (a clarify chain) reports ${String(clarified.classes.length)} identity classes, expected 1: ${JSON.stringify(clarified.classes)}` };
      }
      const clarifiedMembers = clarified.classes[0]?.members ?? [];
      if (!clarifiedMembers.includes("def-v1") || !clarifiedMembers.includes("def-v2")) {
        return { id: "C-ID-1", pass: false, detail: `e_harbor-office's one class does not span both versions: ${JSON.stringify(clarified.classes)}` };
      }
      if (split.classes.length < 2) {
        return { id: "C-ID-1", pass: false, detail: `e_dockyard-trust (a non-clarify split) reports ${String(split.classes.length)} identity classes, expected >= 2: ${JSON.stringify(split.classes)}` };
      }
      return {
        id: "C-ID-1",
        pass: true,
        detail:
          "entities report: e_harbor-office's clarify chain (def-v1 -> def-v2) is ONE identity class " +
          `spanning both versions (${JSON.stringify(clarified.classes)}); e_dockyard-trust's non-clarify ` +
          `split reports ${String(split.classes.length)} separate classes (${JSON.stringify(split.classes)}).`,
      };
    },
  },
  {
    id: "C-ID-2",
    async run(ctx) {
      const { auditPre } = await base(ctx);
      const audit = auditPre as AuditEnvelope;
      const finding = audit.findings.find((f) => f.kind === "missing-drift");
      if (finding === undefined) return { id: "C-ID-2", pass: false, detail: `no 'missing-drift' finding in the preflight audit: ${JSON.stringify(audit.findings)}` };
      return {
        id: "C-ID-2",
        pass: true,
        detail: `entities audit reports a 'missing-drift' finding for '${finding.handle}' — a non-clarify (narrow) edit lacking a drift(...) annotation fails lint, exactly as pinned.`,
      };
    },
  },
  {
    id: "C-ID-3",
    async run(ctx) {
      const { auditPre } = await base(ctx);
      const audit = auditPre as AuditEnvelope;
      if (audit.frozenHandleViolations < 1) return { id: "C-ID-3", pass: false, detail: `frozenHandleViolations = ${String(audit.frozenHandleViolations)}, expected >= 1` };
      const finding = audit.findings.find((f) => f.kind === "frozen-handle-use");
      if (finding === undefined) return { id: "C-ID-3", pass: false, detail: `no 'frozen-handle-use' finding despite frozenHandleViolations = ${String(audit.frozenHandleViolations)}` };
      return {
        id: "C-ID-3",
        pass: true,
        detail: `a split-frozen handle ('${finding.handle}') has an unpinned post-freeze use outside its own card, and the audit quarantines it as a 'frozen-handle-use' finding (frozenHandleViolations = ${String(audit.frozenHandleViolations)}).`,
      };
    },
  },
  {
    id: "C-ID-4",
    async run(ctx) {
      const { auditPre } = await base(ctx);
      const audit = auditPre as AuditEnvelope;
      if (audit.receipts !== null) return { id: "C-ID-4", pass: false, detail: `receipts was not null on a corpus with no .renown/receipts/ (got ${JSON.stringify(audit.receipts)})` };
      if (audit.informedUseRate !== null) return { id: "C-ID-4", pass: false, detail: `informedUseRate was ${String(audit.informedUseRate)}, expected null (never 0-by-default)` };
      if (audit.note === undefined || audit.note.length === 0) return { id: "C-ID-4", pass: false, detail: "the null-receipts audit carried no explanatory note" };
      return {
        id: "C-ID-4",
        pass: true,
        detail: `entities audit over a receipts-free corpus reports receipts:null, informedUseRate:null, and the note '${audit.note}' — never a fabricated 0.`,
      };
    },
  },
  {
    id: "C-ID-5",
    async run(ctx) {
      const staged = await ctx.stage();
      const indexed = await ctx.runRouter(["index", staged.root, "--profiles", "code", "--json"], ctx.env);
      if (indexed.exitCode !== 0) return { id: "C-ID-5", pass: false, detail: `index exited ${String(indexed.exitCode)}, expected 0` };

      // A hand-written, spec-shaped renown-receipt/1 line over a real backlog
      // occurrence — cheaper than a full LSP/MCP drive (that evidence belongs
      // to C-LSP-1/C-MCP-1) and equally probative for THIS claim: the audit's
      // join is over receipt content, not over which surface wrote it.
      const receiptsDir = join(staged.root, ".renown", "receipts");
      mkdirSync(receiptsDir, { recursive: true });
      const receipt = {
        schema: "renown-receipt/1",
        servedAt: "2026-08-14T09:00:00Z",
        channel: "lsp",
        writer: "lsp:doc-claims",
        handle: "e_quay-crane",
        defVersion: "def-v1",
        contextSha256: "a".repeat(64),
        document: "docs/harbor-notes.md",
        span: { startByte: 141, endByte: 153 },
      };
      writeFileSync(join(receiptsDir, "lsp.jsonl"), `${JSON.stringify(receipt)}\n`);

      const { result: auditResult, envelope: auditEnv } = await runJson(ctx, ["entities", "audit", "--root", staged.root, "--json"]);
      const audit = auditEnv as AuditEnvelope;
      if (audit.receipts === null || audit.receipts.records !== 1) {
        return { id: "C-ID-5", pass: false, detail: `expected receipts.records === 1 after writing one receipt (exit ${String(auditResult.exitCode)}), got ${JSON.stringify(audit.receipts)}` };
      }
      if (audit.informedUseRate === null || audit.informedUseRate <= 0) {
        return { id: "C-ID-5", pass: false, detail: `informedUseRate should be positive once a matching receipt exists, got ${String(audit.informedUseRate)}` };
      }
      const joins = audit.receiptJoins ?? [];
      const matchedJoin = joins.find((j) => j.handle === "e_quay-crane");
      if (matchedJoin === undefined || matchedJoin.joinGrain !== "span") {
        return { id: "C-ID-5", pass: false, detail: `expected a span-grain receiptJoins entry for e_quay-crane, got ${JSON.stringify(joins)}` };
      }
      return {
        id: "C-ID-5",
        pass: true,
        detail:
          `writing one well-formed receipt naming a real occurrence turned the audit's informedUseRate ` +
          `from null to ${String(audit.informedUseRate)}, and the audit named its join grain ('span') for ` +
          "that handle in receiptJoins — informed strictly means receipt-matched, and the grain is reported.",
      };
    },
  },
];

// ════════════════════════════════════════════════════════════════════════════
// C-JUDGE — the judgment layer's trust boundary
// ════════════════════════════════════════════════════════════════════════════

const JUDGE_CLAIMS: readonly ClaimCheck[] = [
  {
    id: "C-JUDGE-1",
    async run(ctx) {
      const root = buildDialCorpus("r4-doc-claim-judge1-");
      const cardPath = join(root, "entities", "e_dial.rn");
      const result = await ctx.runRouter(
        ["judge", "e_dial", "--kind", "edit-drift", "--provider", "recorded", "--fixtures", JUDGE_FIXTURES_DIR, "--root", root, "--json"],
        ctx.env,
      );
      if (result.exitCode !== 1) return { id: "C-JUDGE-1", pass: false, detail: `an out-of-vocabulary judge response exited ${String(result.exitCode)}, expected 1` };
      const envelope = lastJsonLine(result.stdout) as { accepted?: boolean; rejections?: readonly { code?: string }[] } | null;
      if (envelope?.accepted !== false) return { id: "C-JUDGE-1", pass: false, detail: `expected accepted:false, got ${JSON.stringify(envelope)}` };
      if (!(envelope.rejections ?? []).some((r) => r.code === "RI007")) {
        return { id: "C-JUDGE-1", pass: false, detail: `expected a rejection carrying RI007, got ${JSON.stringify(envelope.rejections)}` };
      }
      const cardAfter = readFileSync(cardPath, "utf8");
      if (cardAfter !== CARD_DIAL_MID_EDIT) return { id: "C-JUDGE-1", pass: false, detail: "the card changed even though the judgment was rejected" };
      return {
        id: "C-JUDGE-1",
        pass: true,
        detail:
          "a recorded judge response naming the drift kind 'meaning-shifted' (outside the six declared " +
          "drift kinds) is rejected whole (accepted:false, RI007, exit 1) and the card file is byte-identical " +
          "to before the call — rejected output is reported, never applied.",
      };
    },
  },
  {
    id: "C-JUDGE-2",
    async run(ctx) {
      const root = buildDialCorpus("r4-doc-claim-judge2-");
      const env: Record<string, string | undefined> = { ...ctx.env, RENOWN_JUDGE: undefined };
      const result = await ctx.runRouter(
        ["judge", "e_dial", "--kind", "edit-drift", "--provider", "claude", "--root", root, "--json"],
        env,
      );
      if (result.exitCode !== 2) return { id: "C-JUDGE-2", pass: false, detail: `'judge --provider claude' without RENOWN_JUDGE=claude exited ${String(result.exitCode)}, expected 2` };
      if (!result.stderr.includes("RI006")) return { id: "C-JUDGE-2", pass: false, detail: `expected the RI006 interlock message on stderr, got ${result.stderr}` };
      if (!result.stderr.toLowerCase().includes("renown_judge")) {
        return { id: "C-JUDGE-2", pass: false, detail: `expected the RENOWN_JUDGE interlock named on stderr, got ${result.stderr}` };
      }
      return {
        id: "C-JUDGE-2",
        pass: true,
        detail:
          "'judge --provider claude' run without RENOWN_JUDGE=claude in the environment refuses before " +
          "spawning anything (RI006, exit 2, naming the RENOWN_JUDGE interlock) — CI, which never sets " +
          "that variable, can never invoke a model; the recorded provider is the default everywhere else in this file.",
      };
    },
  },
];

// ════════════════════════════════════════════════════════════════════════════
// C-CAL — calibration, over the pre-committed synthetic fixture
// (conformance/fixtures/renown-calibrate/synthetic — read-only; `index`
// writes only to a temp `--db` under SOVERAIN_HOME and `export` only to a
// temp `--out`, so the committed fixture tree is never mutated).
// ════════════════════════════════════════════════════════════════════════════

interface CalibrateDataset {
  readonly root: string;
  readonly dataset: string;
}

let calibrateMemo: Promise<CalibrateDataset> | null = null;

/** Index + export the synthetic fixture once; every C-CAL/M-5/M-6 checker reads the one dataset. */
function calibrateDataset(ctx: ClaimContext): Promise<CalibrateDataset> {
  calibrateMemo ??= (async () => {
    const root = SYNTHETIC_CALIBRATE_DIR;
    const out = mkdtempSync(join(tmpdir(), "r4-doc-claim-cal-dataset-"));
    const indexed = await ctx.runRouter(["index", root, "--json"], ctx.env);
    if (indexed.exitCode !== 0) {
      throw new Error(`calibrate synthetic fixture failed to index (exit ${String(indexed.exitCode)}): ${indexed.stderr}`);
    }
    const exported = await ctx.runRouter(["export", "--out", out, "--root", root, "--json"], ctx.env);
    if (exported.exitCode !== 0) {
      throw new Error(`export of the calibrate synthetic fixture failed (exit ${String(exported.exitCode)}): ${exported.stderr}`);
    }
    return { root, dataset: out };
  })();
  return calibrateMemo;
}

interface CalibrateEnvelope {
  readonly logLoss: number | null;
  readonly logLossInfinite: number;
  readonly samples: number;
  readonly excluded: { readonly nonScalarPredictions: number; readonly metaTagUses: number };
  readonly bins: readonly { readonly lo: string; readonly hi: string; readonly n: number }[];
}

const CALIBRATE_CLAIMS: readonly ClaimCheck[] = [
  {
    id: "C-CAL-1",
    async run(ctx) {
      const { root, dataset } = await calibrateDataset(ctx);
      const { envelope } = await runJson(ctx, ["calibrate", "--dimension", "certainty", "--outcome", "outcome", "--dataset", dataset, "--root", root, "--json"]);
      const calib = envelope as CalibrateEnvelope | null;
      if (calib === null) return { id: "C-CAL-1", pass: false, detail: "calibrate --dimension certainty --outcome outcome produced no envelope" };
      if (calib.logLoss !== null) return { id: "C-CAL-1", pass: false, detail: `a maximally-wrong 0-certainty prediction against alpha's resolved outcome 1 produced logLoss=${String(calib.logLoss)}, expected null` };
      if (calib.logLossInfinite < 1) return { id: "C-CAL-1", pass: false, detail: `expected logLossInfinite >= 1, got ${String(calib.logLossInfinite)}` };
      return {
        id: "C-CAL-1",
        pass: true,
        detail:
          `calibrate --dimension certainty --outcome outcome over the synthetic fixture: certainty0 scored against ` +
          `alpha's resolved outcome 1 (a maximally-wrong 0/1 prediction) makes one log-loss term infinite; the ` +
          `envelope reports logLoss:null and logLossInfinite:${String(calib.logLossInfinite)} — the offending term is ` +
          "counted, never clamped into a finite-looking number.",
      };
    },
  },
  {
    id: "C-CAL-2",
    async run(ctx) {
      const { root, dataset } = await calibrateDataset(ctx);
      const undeclared = await ctx.runRouter(["pool", "--policy", "ghost-pool", "--dataset", dataset, "--root", root, "--json"], ctx.env);
      const none = await ctx.runRouter(["pool", "--policy", "flat-none", "--dataset", dataset, "--root", root, "--json"], ctx.env);
      if (undeclared.exitCode !== 2) return { id: "C-CAL-2", pass: false, detail: `pool --policy ghost-pool (undeclared) exited ${String(undeclared.exitCode)}, expected 2` };
      if (none.exitCode !== 2) return { id: "C-CAL-2", pass: false, detail: `pool --policy flat-none (declared with reduction:"none") exited ${String(none.exitCode)}, expected 2` };
      const undeclaredEnv = lastJsonLine(undeclared.stdout) as { errors?: readonly { code?: string }[] } | null;
      const noneEnv = lastJsonLine(none.stdout) as { errors?: readonly { code?: string }[] } | null;
      if (!(undeclaredEnv?.errors ?? []).some((e) => e.code === "RC003")) {
        return { id: "C-CAL-2", pass: false, detail: `expected an RC003-carrying refusal for the undeclared policy, got ${JSON.stringify(undeclaredEnv)}` };
      }
      if (!(noneEnv?.errors ?? []).some((e) => e.code === "RC003")) {
        return { id: "C-CAL-2", pass: false, detail: `expected an RC003-carrying refusal for the reduction:"none" policy, got ${JSON.stringify(noneEnv)}` };
      }
      return {
        id: "C-CAL-2",
        pass: true,
        detail:
          "pool --policy ghost-pool (a name absent from the registry's poolPolicies) and --policy flat-none " +
          "(declared, but with reduction:\"none\") both refuse RC003, exit 2 — pooling never silently defaults " +
          "to a built-in reduction.",
      };
    },
  },
];

// ════════════════════════════════════════════════════════════════════════════
// C-EMB — similarity, over the pre-committed near-corpus fixture (copied into
// a fresh temp root before indexing, so the committed fixture tree is never
// mutated).
// ════════════════════════════════════════════════════════════════════════════

interface EmbedSession {
  readonly root: string;
}

let embedMemo: Promise<EmbedSession> | null = null;

function embedSession(ctx: ClaimContext): Promise<EmbedSession> {
  embedMemo ??= (async () => {
    const root = mkdtempSync(join(tmpdir(), "r4-doc-claim-embed-"));
    cpSync(NEAR_CORPUS_DIR, root, { recursive: true });
    const indexed = await ctx.runRouter(["index", root, "--json"], ctx.env);
    if (indexed.exitCode !== 0) throw new Error(`near-corpus fixture failed to index (exit ${String(indexed.exitCode)}): ${indexed.stderr}`);
    return { root };
  })();
  return embedMemo;
}

interface SimilarEnvelope {
  readonly adapter: { readonly name: string; readonly model: { readonly id: string; readonly version: string; readonly dim: number } };
  readonly results: readonly { readonly span: { readonly path: string }; readonly cosine: Readonly<Record<string, number>> }[];
}

const EMBED_CLAIMS: readonly ClaimCheck[] = [
  {
    id: "C-EMB-1",
    async run(ctx) {
      const { root } = await embedSession(ctx);
      const { result, envelope } = await runJson(ctx, ["similar", "the follow-up interview about the unwound purchase", "--root", root, "--json"]);
      if (result.exitCode !== 0) return { id: "C-EMB-1", pass: false, detail: `similar <text> exited ${String(result.exitCode)}, expected 0: ${result.stderr}` };
      const env = envelope as (SimilarEnvelope & Record<string, unknown>) | null;
      if (env?.adapter?.name !== "char-ngram" || env.adapter.model?.id !== "soverain-char-ngram") {
        return { id: "C-EMB-1", pass: false, detail: `similar --json did not stamp the adapter/model identity: ${JSON.stringify(env?.adapter)}` };
      }
      if ((env.results ?? []).length === 0) return { id: "C-EMB-1", pass: false, detail: "similar --json returned zero results over a corpus with a near-verbatim prose target" };
      if ("matches" in env) return { id: "C-EMB-1", pass: false, detail: "similar --json unexpectedly carries a 'matches' key — a similarity score must never read as an exact/algebra match" };
      return {
        id: "C-EMB-1",
        pass: true,
        detail:
          `similar --json stamps every result set with the embedding adapter's identity (${env.adapter.name}, model ` +
          `${env.adapter.model.id}@${env.adapter.model.version}) and reports 'results' — never 'matches' — so a ` +
          "similarity score can never be mistaken for a match produced by the deterministic core.",
      };
    },
  },
  {
    id: "C-EMB-2",
    async run(ctx) {
      const { root } = await embedSession(ctx);
      const nearAtoms = await ctx.runRouter(["similar", "--near-atoms", "--root", root, "--json"], ctx.env);
      if (nearAtoms.exitCode !== 1) return { id: "C-EMB-2", pass: false, detail: `similar --near-atoms over a corpus with a planted near-duplicate pair exited ${String(nearAtoms.exitCode)}, expected 1` };
      const env = lastJsonLine(nearAtoms.stdout) as { schema?: string; pairs?: readonly { a: string; b: string }[] } | null;
      if (env?.schema !== "renown-near-atoms/1" || (env.pairs ?? []).length === 0) {
        return { id: "C-EMB-2", pass: false, detail: `expected a non-empty renown-near-atoms/1 envelope, got ${JSON.stringify(env)}` };
      }
      return {
        id: "C-EMB-2",
        pass: true,
        detail: `similar --near-atoms finds ${String(env.pairs!.length)} near-duplicate atom pair(s) (e.g. '${env.pairs![0]!.a}'/'${env.pairs![0]!.b}') and exits 1 — the report is a lint, exactly like any other finding-bearing verb in this program.`,
      };
    },
  },
];

// ════════════════════════════════════════════════════════════════════════════
// C-LSP / C-MCP / C-AUD-1 — the write-time surface, driven for real over a
// freshly staged corpus (never a fixture stand-in — the drive is the
// evidence, r4 §2.5.2).
// ════════════════════════════════════════════════════════════════════════════

async function indexStagedForCode(ctx: ClaimContext, staged: StagedCorpus): Promise<{ readonly exitCode: number; readonly stderr: string }> {
  const env = { ...ctx.env, SOVERAIN_HOME: staged.home };
  return ctx.runRouter(["index", staged.root, "--profiles", "code", "--json"], env);
}

const LSP_CLAIMS: readonly ClaimCheck[] = [
  {
    id: "C-LSP-1",
    async run(ctx) {
      const staged = await ctx.stage();
      const indexed = await indexStagedForCode(ctx, staged);
      if (indexed.exitCode !== 0) return { id: "C-LSP-1", pass: false, detail: `index before driving the LSP leg exited ${String(indexed.exitCode)}, expected 0: ${indexed.stderr}` };
      const channels = await driveReceipts(staged);
      if (channels.lsp < 1) return { id: "C-LSP-1", pass: false, detail: `driveReceipts reported ${String(channels.lsp)} strictly-valid lsp receipt line(s), expected >= 1` };
      const lspFile = join(staged.root, ".renown", "receipts", "lsp.jsonl");
      if (!existsSync(lspFile)) return { id: "C-LSP-1", pass: false, detail: "driveReceipts reported a valid lsp receipt but .renown/receipts/lsp.jsonl does not exist" };
      return {
        id: "C-LSP-1",
        pass: true,
        detail:
          "driving the real LSP server over a freshly staged corpus: completion requested inside the in-progress " +
          "'^e_harbor-office' occurrence in docs/quarter-close.md served that handle's active definition, and " +
          `accepting it (workspace/executeCommand renown.recordReceipt) wrote ${String(channels.lsp)} strictly-valid ` +
          "renown-receipt/1 line(s) to .renown/receipts/lsp.jsonl.",
      };
    },
  },
];

const MCP_CLAIMS: readonly ClaimCheck[] = [
  {
    id: "C-MCP-1",
    async run(ctx) {
      const staged = await ctx.stage();
      const indexed = await indexStagedForCode(ctx, staged);
      if (indexed.exitCode !== 0) return { id: "C-MCP-1", pass: false, detail: `index before driving the MCP leg exited ${String(indexed.exitCode)}, expected 0: ${indexed.stderr}` };
      const channels = await driveReceipts(staged);
      if (channels.mcp < 3) return { id: "C-MCP-1", pass: false, detail: `driveReceipts reported ${String(channels.mcp)} strictly-valid mcp receipt line(s), expected >= 3` };
      const mcpFile = join(staged.root, ".renown", "receipts", "mcp.jsonl");
      if (!existsSync(mcpFile)) return { id: "C-MCP-1", pass: false, detail: "driveReceipts reported valid mcp receipts but .renown/receipts/mcp.jsonl does not exist" };
      return {
        id: "C-MCP-1",
        pass: true,
        detail:
          "driving the real MCP server: the first 'check' call on docs/intake-log.md is rejected with a " +
          "serve-before-accept envelope naming the definition, the identical retry then passes, and a proactive " +
          `'definition' call serves the same handle without waiting for a rejection — ${String(channels.mcp)} ` +
          "strictly-valid renown-receipt/1 line(s) landed in .renown/receipts/mcp.jsonl.",
      };
    },
  },
  {
    id: "C-AUD-1",
    async run(ctx) {
      const staged = await ctx.stage();
      const indexed = await indexStagedForCode(ctx, staged);
      if (indexed.exitCode !== 0) return { id: "C-AUD-1", pass: false, detail: `index before the audit drive exited ${String(indexed.exitCode)}, expected 0: ${indexed.stderr}` };
      const env = { ...ctx.env, SOVERAIN_HOME: staged.home };

      // Amendment 14 / A1. r4 §2.3 pins an EQUALITY — "the published rate
      // equals informed/total over well-formed receipts" — so a (0,1) range
      // check under-proves it. The envelope publishes `informedUseRate` and
      // `rawUses.count` but never `total`, so the denominator is MEASURED
      // rather than pinned as a constant: this same corpus is audited BEFORE
      // the drive, where no receipt exists to inform anything and every handle
      // use outside its own card therefore lands in `rawUses`. That pre-drive
      // `rawUses.count` is the total. Nothing between the two audits touches
      // the index (the drive only appends `.renown/receipts/*.jsonl`, and no
      // re-index runs), so both audits count the same use population — the
      // §1.6(f) bracketing the demo's two audit steps already rely on.
      const { envelope: preEnvelope } = await runJson(ctx, ["entities", "audit", "--root", staged.root, "--json"], env);
      const pre = preEnvelope as AuditEnvelope | null;
      if (pre === null) return { id: "C-AUD-1", pass: false, detail: "the pre-drive entities audit produced no envelope, so the use total could not be measured" };
      if ((pre.informedUseRate ?? 0) !== 0) {
        return { id: "C-AUD-1", pass: false, detail: `the pre-drive audit already reports informedUseRate=${String(pre.informedUseRate)}; on a freshly staged corpus no use can be informed, and if one is then rawUses.count is not the total` };
      }
      const total = pre.rawUses.count;
      if (total < 2) return { id: "C-AUD-1", pass: false, detail: `the pre-drive audit counted ${String(total)} handle use(s); a rate over fewer than two uses cannot be strictly inside (0,1)` };

      const channels = await driveReceipts(staged);
      if (channels.lsp < 1 || channels.mcp < 1) {
        return { id: "C-AUD-1", pass: false, detail: `expected both channels to contribute at least one receipt before the rate can be measured; got lsp=${String(channels.lsp)}, mcp=${String(channels.mcp)}` };
      }
      const { envelope } = await runJson(ctx, ["entities", "audit", "--root", staged.root, "--json"], env);
      const audit = envelope as AuditEnvelope | null;
      if (audit?.receipts === null || audit?.receipts === undefined) return { id: "C-AUD-1", pass: false, detail: `entities audit reported receipts:null even though receipts were just driven: ${JSON.stringify(audit)}` };
      if (audit.receipts.malformed !== 0) return { id: "C-AUD-1", pass: false, detail: `entities audit reported ${String(audit.receipts.malformed)} malformed receipt(s), expected 0 — the rate is only claimed over well-formed receipts` };
      if (audit.informedUseRate === null) return { id: "C-AUD-1", pass: false, detail: "informedUseRate was null despite well-formed receipts existing" };

      const raw = audit.rawUses.count;
      if (raw >= total) return { id: "C-AUD-1", pass: false, detail: `the drive informed nothing: rawUses.count stayed at ${String(raw)} of ${String(total)} uses` };
      if (raw < 1) return { id: "C-AUD-1", pass: false, detail: `every one of the ${String(total)} uses is informed (rawUses.count=0), so this corpus cannot exhibit a rate strictly inside (0,1)` };
      const informed = total - raw;
      const expected = informed / total;
      // The equality itself, in the CLI's own arithmetic: informedCount /
      // totalCount over the same two integers, so an exact `===` is the right
      // comparison — a rounded, clamped, receipt-denominated or otherwise
      // fabricated rate all fail here. 0 < rate < 1 then FOLLOWS from
      // 1 <= informed < total and is not re-asserted (it could not fail).
      if (audit.informedUseRate !== expected) {
        return {
          id: "C-AUD-1",
          pass: false,
          detail:
            `the published informedUseRate ${String(audit.informedUseRate)} is not informed/total: the pre-drive audit counted ` +
            `${String(total)} handle uses, ${String(raw)} of them are still raw after the drive, so informed/total = ` +
            `(${String(total)} - ${String(raw)}) / ${String(total)} = ${String(expected)}`,
        };
      }
      return {
        id: "C-AUD-1",
        pass: true,
        detail:
          `over a live drive (lsp=${String(channels.lsp)}, mcp=${String(channels.mcp)} well-formed receipts, 0 malformed), the ` +
          `published informedUseRate is EXACTLY informed/total: the same corpus audited before the drive counted ${String(total)} ` +
          `handle uses with none informed; after it, ${String(raw)} remain raw, so informed/total = (${String(total)} - ` +
          `${String(raw)}) / ${String(total)} = ${String(expected)}, which is the number the envelope publishes bit-for-bit ` +
          "(and is therefore strictly inside (0,1) for this corpus). Both counts come from the audit's own envelopes, never a " +
          "pinned constant. The claim's other half — that renown/docs/identity-audit.json byte-reproduces under regeneration — " +
          "belongs to final-sweep's always-on §3.3(a) assertion over that committed artifact (r4 §2.3, amendment 10 D8); the two " +
          "suites partition the claim and neither half goes unproven.",
      };
    },
  },
];

// ════════════════════════════════════════════════════════════════════════════
// M-1…M-9 — renown-spec §13.3's nine misconceptions, each demonstrated by
// executing the naive expectation and showing the actual behavior.
// ════════════════════════════════════════════════════════════════════════════

/** §6.7's worked example, standalone (registry declares only `confidence`; `deadpan`/`punchline`/`posh` stay undeclared — undeclared names never violate). */
interface MetaCorpus {
  readonly root: string;
}

let metaCorpusMemo: Promise<MetaCorpus> | null = null;

function metaCorpus(ctx: ClaimContext): Promise<MetaCorpus> {
  metaCorpusMemo ??= (async () => {
    const registry = JSON.stringify({
      schemaVersion: "renown/registry@2",
      dimensions: {
        confidence: { scale: "probability", encoding: "unit", integersOnly: false, domain: { lo: "0", hi: "1", loClosed: true, hiClosed: true }, pool: "none" },
      },
      tags: { confidence: { dimension: "confidence" } },
    });
    const doc =
      "{<They have won ^punchline\n" +
      "  {<I have retreated from fishing {<forever ^deadpan(confidence[0.7])>}>}.\n" +
      "  I shall retire {<to a writing life ^deadpan,posh>} now.>}\n";
    const root = writeMiniCorpus("r4-doc-claim-meta-", { "renown-registry.json": registry, "docs/worked-example.rn": doc });
    const indexed = await ctx.runRouter(["index", root, "--json"], ctx.env);
    if (indexed.exitCode !== 0) throw new Error(`meta-tag worked-example corpus failed to index (exit ${String(indexed.exitCode)}): ${indexed.stderr}`);
    return { root };
  })();
  return metaCorpusMemo;
}

function matchCount(envelope: unknown): number {
  return Array.isArray((envelope as { matches?: unknown[] } | null)?.matches) ? (envelope as { matches: unknown[] }).matches.length : 0;
}

/** Object KEY names only (never string values, which can coincidentally contain a scanned-for substring — e.g. a temp path). */
function collectKeys(node: unknown, out: string[]): void {
  if (Array.isArray(node)) {
    for (const item of node) collectKeys(item, out);
  } else if (node !== null && typeof node === "object") {
    for (const [key, value] of Object.entries(node as Record<string, unknown>)) {
      out.push(key);
      collectKeys(value, out);
    }
  }
}

const MISCONCEPTION_CLAIMS: readonly ClaimCheck[] = [
  {
    id: "M-1",
    async run(ctx) {
      const { root } = await metaCorpus(ctx);
      const { envelope: deadpanEnv } = await runJson(ctx, ["query", "--written", "^deadpan", "--root", root, "--json"]);
      const { envelope: confidenceEnv } = await runJson(ctx, ["query", "--written", "^confidence", "--root", root, "--json"]);
      const deadpanMatches = matchCount(deadpanEnv);
      const confidenceMatches = matchCount(confidenceEnv);
      if (deadpanMatches === 0) return { id: "M-1", pass: false, detail: "control failed: written 'deadpan' (a level-0 tag) matched nothing" };
      if (confidenceMatches !== 0) return { id: "M-1", pass: false, detail: `written 'confidence' (a meta-tag on the nested deadpan occurrence) matched ${String(confidenceMatches)} sequence(s); expected 0 — a meta-tag would then be making its carrying sequence searchable by that name` };
      return {
        id: "M-1",
        pass: true,
        detail: `written search for 'deadpan' (a level-0 tag) matches ${String(deadpanMatches)} sequence(s), while written search for 'confidence' — present only as a meta-tag nested inside one of those very occurrences — matches 0: a meta-tag is reached through inspection, never through ordinary written search, so it never makes the text sequence carrying it searchable by that name.`,
      };
    },
  },
  {
    id: "M-2",
    async run(ctx) {
      const { root } = await metaCorpus(ctx);
      const { envelope: scopeDeadpanEnv } = await runJson(ctx, ["query", "--scope", "^deadpan", "--root", root, "--json"]);
      const { envelope: scopeConfidenceEnv } = await runJson(ctx, ["query", "--scope", "^confidence", "--root", root, "--json"]);
      const { envelope: reverseEnv } = await runJson(ctx, ["query", "--inspect", "confidence", "--reverse", "--root", root, "--json"]);
      const scopeDeadpan = matchCount(scopeDeadpanEnv);
      const scopeConfidence = matchCount(scopeConfidenceEnv);
      const reverseMatches = matchCount(reverseEnv);
      if (scopeDeadpan === 0) return { id: "M-2", pass: false, detail: "control failed: scope 'deadpan' (inherited upward through containment) matched nothing at the outermost sequence" };
      if (scopeConfidence !== 0) return { id: "M-2", pass: false, detail: `scope 'confidence' matched ${String(scopeConfidence)} sequence(s) at the outermost level; expected 0 — inheritance would then be copying the meta-tree, not just the level-0 pair` };
      if (reverseMatches === 0) return { id: "M-2", pass: false, detail: "reverse inspection for 'confidence' found nothing — the meta-tag data should still exist, only unreachable via inheritance/scope" };
      return {
        id: "M-2",
        pass: true,
        detail: `scope 'deadpan' inherits upward through two levels of containment and matches ${String(scopeDeadpan)} sequence(s) at the outermost level; scope 'confidence' — the meta-tag nested on that very same deadpan occurrence — matches 0 there, even though reverse inspection still finds it (${String(reverseMatches)} match(es)): upward inheritance propagates only the (name, modifier) pair, never the meta-tree beneath an occurrence.`,
      };
    },
  },
  {
    id: "M-3",
    async run(ctx) {
      const registry = JSON.stringify({ schemaVersion: "renown/registry@2", dimensions: {}, tags: {} });
      const root = writeMiniCorpus("r4-doc-claim-m3-", {
        "renown-registry.json": registry,
        "docs/atom.rn": "{<I bought a car ^purchase(buyers_regret[0.4])>}\n",
        "docs/tree.rn": "{<I bought a car ^purchase(buyer(regret[0.4]))>}\n",
      });
      const indexed = await ctx.runRouter(["index", root, "--json"], ctx.env);
      if (indexed.exitCode !== 0) return { id: "M-3", pass: false, detail: `index exited ${String(indexed.exitCode)}, expected 0: ${indexed.stderr}` };
      const { envelope: atomEnv } = await runJson(ctx, ["query", "--inspect", "buyers_regret", "--reverse", "--root", root, "--json"]);
      const { envelope: buyerEnv } = await runJson(ctx, ["query", "--inspect", "buyer", "--reverse", "--root", root, "--json"]);
      const { envelope: regretEnv } = await runJson(ctx, ["query", "--inspect", "regret", "--reverse", "--root", root, "--json"]);
      const atomMatches = matchCount(atomEnv);
      const buyerMatches = matchCount(buyerEnv);
      const regretMatches = matchCount(regretEnv);
      if (atomMatches !== 1) return { id: "M-3", pass: false, detail: `expected exactly 1 occurrence named 'buyers_regret' (the atom document), got ${String(atomMatches)}` };
      if (buyerMatches !== 1) return { id: "M-3", pass: false, detail: `expected exactly 1 occurrence named 'buyer' (the two-node tree document), got ${String(buyerMatches)}` };
      if (regretMatches !== 1) return { id: "M-3", pass: false, detail: `expected exactly 1 occurrence named 'regret' (nested under 'buyer' in the tree document, distinct from 'buyers_regret'), got ${String(regretMatches)}` };
      return {
        id: "M-3",
        pass: true,
        detail:
          "'buyers_regret' (one opaque atom) and 'buyer' -> 'regret' (two distinct occurrences joined by a " +
          "directed edge) each resolve to exactly one occurrence in their own document and never in the other's — " +
          "no query, index, or graph traversal treats the atom and the tree as the same claim or converts one into the other.",
      };
    },
  },
  {
    id: "M-4",
    async run(ctx) {
      const registry = JSON.stringify({ schemaVersion: "renown/registry@2", dimensions: {}, tags: {} });
      const root = writeMiniCorpus("r4-doc-claim-m4-", {
        "renown-registry.json": registry,
        "docs/category.rn": "{<a 1996 car ^car(vintage-1996)>}\n",
        "docs/analytical.rn": "{<a 1996 car ^car(model_year1996,vintage[0.9])>}\n",
      });
      const indexed = await ctx.runRouter(["index", root, "--json"], ctx.env);
      if (indexed.exitCode !== 0) return { id: "M-4", pass: false, detail: `index exited ${String(indexed.exitCode)}, expected 0: ${indexed.stderr}` };
      const { envelope: categoryEnv } = await runJson(ctx, ["query", "--inspect", "vintage-1996", "--reverse", "--root", root, "--json"]);
      const { envelope: vintageEnv } = await runJson(ctx, ["query", "--inspect", "vintage", "--reverse", "--root", root, "--json"]);
      const { envelope: yearEnv } = await runJson(ctx, ["query", "--inspect", "model_year1996", "--reverse", "--root", root, "--json"]);
      const categoryMatches = matchCount(categoryEnv);
      const vintageMatches = matchCount(vintageEnv);
      const yearMatches = matchCount(yearEnv);
      if (categoryMatches !== 1) return { id: "M-4", pass: false, detail: `expected exactly 1 occurrence named 'vintage-1996' (the atomic-category document), got ${String(categoryMatches)}` };
      if (vintageMatches !== 1) return { id: "M-4", pass: false, detail: `expected exactly 1 occurrence named 'vintage' (the analytical-pair document, distinct from 'vintage-1996'), got ${String(vintageMatches)}` };
      if (yearMatches !== 1) return { id: "M-4", pass: false, detail: `expected exactly 1 occurrence named 'model_year1996', got ${String(yearMatches)}` };
      return {
        id: "M-4",
        pass: true,
        detail:
          "'vintage-1996' (one atomic category) and the pair 'model_year1996'+'vintage[0.9]' (an ordered model-year " +
          "value and an independent probability-like judgment) each resolve as their own distinct occurrence, never " +
          "merged, equated, or converted into one another by any core operation.",
      };
    },
  },
  {
    id: "M-5",
    async run(ctx) {
      const { root, dataset } = await calibrateDataset(ctx);
      const { envelope } = await runJson(ctx, ["calibrate", "--dimension", "confidence", "--outcome", "outcome", "--dataset", dataset, "--root", root, "--json"]);
      const calib = envelope as CalibrateEnvelope | null;
      if (calib === null) return { id: "M-5", pass: false, detail: "calibrate --dimension confidence --outcome outcome produced no envelope" };
      if (calib.excluded.nonScalarPredictions < 1) {
        return { id: "M-5", pass: false, detail: `expected the hedged interval prediction confidence[0.2,0.4] to be excluded as non-scalar, got excluded.nonScalarPredictions=${String(calib.excluded.nonScalarPredictions)}` };
      }
      return {
        id: "M-5",
        pass: true,
        detail:
          `alpha's hedged confidence[0.2,0.4] interval prediction is excluded from scoring entirely ` +
          `(excluded.nonScalarPredictions=${String(calib.excluded.nonScalarPredictions)}), never treated as a ` +
          "probability distribution with an implied mean folded into logLoss or Brier — an interval denotes a set " +
          "of admitted values, not a distribution with a computable expectation.",
      };
    },
  },
  {
    id: "M-6",
    async run(ctx) {
      const { root, dataset } = await calibrateDataset(ctx);
      const { envelope } = await runJson(ctx, ["calibrate", "--dimension", "confidence", "--outcome", "outcome", "--dataset", dataset, "--root", root, "--json"]);
      const calib = envelope as CalibrateEnvelope | null;
      if (calib === null) return { id: "M-6", pass: false, detail: "calibrate --dimension confidence --outcome outcome produced no envelope" };
      if (calib.samples !== 4) {
        return { id: "M-6", pass: false, detail: `expected 4 independent scoring samples (alpha alone writes confidence[0.8] and confidence[0.6] as two separate occurrences, never averaged into one 0.7), got samples=${String(calib.samples)}` };
      }
      const occupiedBins = calib.bins.filter((bin) => bin.n > 0).length;
      if (occupiedBins < 4) {
        return { id: "M-6", pass: false, detail: `expected 4 distinct occupied bins (0.8, 0.6, 0.3, 0.5 each scoring separately), got ${String(occupiedBins)}` };
      }
      return {
        id: "M-6",
        pass: true,
        detail:
          `proposition prop_alpha-ships alone carries two separately-written confidence occurrences (0.8 and 0.6) ` +
          `and both score as two independent samples — samples=${String(calib.samples)} total across ` +
          `${String(occupiedBins)} distinct occupied bins, never collapsed into one averaged or summed value per proposition.`,
      };
    },
  },
  {
    id: "M-7",
    async run(ctx) {
      // Amendment 14 / B1. The equality this claim publishes is only worth
      // anything if a magnitude leak could BREAK it. Three properties make the
      // probe able to fail, each replacing a way the pre-amendment probe could
      // not:
      //
      //  (a) TWO atoms per sequence, not one. Cosine is scale-invariant, so a
      //      one-atom bag reads identically at every weight — cos(q, w*v) does
      //      not depend on w at all. Each planted sequence therefore carries
      //      `refund-window` (bare) alongside `emphasis[n]`, so a leaked
      //      magnitude changes the MIXTURE of the two atoms, i.e. the bag
      //      vector's direction, which cosine does see.
      //  (b) A query that lands NON-ZERO on that bag. The pre-amendment probe
      //      queried 'A weighted claim about timing' against a bag holding the
      //      single atom `emphasis`, whose eight trigrams share no bucket with
      //      that query's: both sides measured exactly 0, and `0 !== 0` can
      //      never fail. The query is now the atom text itself, and the
      //      manifest pins `atom_text: "verbatim"`, so the query vector IS
      //      charNgramVector('emphasis') — the same function over the same
      //      framing — and the bag cosine is the closed form
      //      (1 + c)/sqrt(2 + 2c) = sqrt((1 + c)/2), c = cos(v('refund-window'),
      //      v('emphasis')) ~ 0, i.e. about 0.707. Non-zero is asserted below,
      //      so this can never silently regress to a dead channel again.
      //  (c) THREE magnitudes, not two. Under a `value`-mode leak the cosine
      //      would read f(b) = (b + c)/sqrt(b*b + 2bc + 1), which is either
      //      strictly monotone or unimodal in b, so at most TWO distinct
      //      magnitudes can ever share a value. Requiring 10, 50 and 90 to
      //      agree is unsatisfiable for ANY weighting that reads the magnitude
      //      (under `value` mode they would read about 0.995 / 0.9998 /
      //      0.99994) and exactly satisfied under the manifest's declared
      //      `presence` mode, which weighs 1 per written pair regardless of
      //      modifier.
      //
      // The embedding cache cannot launder the difference either: a bag row is
      // keyed on sha256 of the sorted `exactKey` array, and `exactKey` renders
      // the canonical modifier (renown-core canonical.ts), so the three
      // sequences occupy three distinct cache rows.
      const root = mkdtempSync(join(tmpdir(), "r4-doc-claim-m7-"));
      cpSync(NEAR_CORPUS_DIR, root, { recursive: true });
      const PROSE = "The refund-window aside about timing.";
      const PLANTED = [
        { file: "coef-a.rn", magnitude: "10" },
        { file: "coef-b.rn", magnitude: "90" },
        { file: "coef-c.rn", magnitude: "50" },
      ] as const;
      for (const { file, magnitude } of PLANTED) {
        writeFileSync(join(root, "docs", file), `{<${PROSE} ^refund-window,emphasis[${magnitude}]>}\n`);
      }
      const indexed = await ctx.runRouter(["index", root, "--json"], ctx.env);
      if (indexed.exitCode !== 0) return { id: "M-7", pass: false, detail: `index exited ${String(indexed.exitCode)}, expected 0: ${indexed.stderr}` };

      // `--k 50`: the planted trio takes the candidate universe to exactly the
      // default k of 10, so the window is pinned wide rather than left at its
      // edge — a probe that silently fell out of the result set would read as
      // "absent", not as "equal".
      const { result, envelope } = await runJson(ctx, ["similar", "emphasis", "--k", "50", "--root", root, "--json"]);
      if (result.exitCode !== 0) return { id: "M-7", pass: false, detail: `similar <text> exited ${String(result.exitCode)}, expected 0: ${result.stderr}` };
      const env = envelope as SimilarEnvelope | null;
      const ranked = env?.results ?? [];

      const probes: { readonly file: string; readonly magnitude: string; readonly bag: number; readonly prose: number }[] = [];
      for (const { file, magnitude } of PLANTED) {
        const row = ranked.find((r) => r.span.path === `docs/${file}`);
        if (row === undefined) {
          return { id: "M-7", pass: false, detail: `docs/${file} is absent from the similar results, so nothing about it was measured; ranked ${JSON.stringify(ranked.map((r) => r.span.path))}` };
        }
        const bag = row.cosine["bag"];
        const prose = row.cosine["prose"];
        if (typeof bag !== "number" || typeof prose !== "number") {
          return { id: "M-7", pass: false, detail: `docs/${file} carries no bag/prose cosine pair: ${JSON.stringify(row.cosine)}` };
        }
        probes.push({ file, magnitude, bag, prose });
      }

      // (b) — the equality below is only discriminating over a live channel. A
      // 0 on every side would compare equal no matter what the adapter did.
      const dead = probes.filter((probe) => probe.bag === 0);
      if (dead.length > 0) {
        return {
          id: "M-7",
          pass: false,
          detail:
            `the bag-channel cosine is exactly 0 for ${dead.map((probe) => `docs/${probe.file}`).join(", ")}: the query does not reach ` +
            "these documents' bag vectors at all, so an equality between them would hold for a magnitude-weighting adapter too and would prove nothing",
        };
      }

      // (c) — the claim: identical prose, three magnitudes, one bag cosine.
      const bags = [...new Set(probes.map((probe) => probe.bag))];
      if (bags.length !== 1) {
        return {
          id: "M-7",
          pass: false,
          detail:
            `sequences with identical prose differing only in '^emphasis[n]' produced ${String(bags.length)} distinct bag-channel cosines ` +
            `(${probes.map((probe) => `${probe.magnitude} => ${String(probe.bag)}`).join(", ")}) — a scalar modifier's magnitude must never silently become a vector weight`,
        };
      }

      // Construction control (proves the probe, not the claim): the three
      // documents are prose-identical, so the prose channel must agree too. If
      // it does not, the magnitude was not their only difference and the bag
      // equality above was measured over the wrong thing.
      const proses = [...new Set(probes.map((probe) => probe.prose))];
      if (proses.length !== 1) {
        return { id: "M-7", pass: false, detail: `the three planted documents are not prose-identical after all (prose cosines ${JSON.stringify(proses)}) — the scalar magnitude is not their only difference` };
      }

      return {
        id: "M-7",
        pass: true,
        detail:
          `three sequences with identical prose ('${PROSE}'), each carrying '^refund-window' alongside '^emphasis[n]' for n = ` +
          `${probes.map((probe) => probe.magnitude).join(", ")}, all report the SAME bag-channel cosine against the query 'emphasis': ` +
          `${String(bags[0])} — non-zero, which is what gives the equality force. The second atom makes the bag vector's DIRECTION ` +
          "depend on the two atoms' relative weight, so any weighting that read the magnitude would have to map 10, 50 and 90 onto one " +
          "cosine, and (b + c)/sqrt(b*b + 2bc + 1) cannot do that for three distinct b. The adapter's declared 'presence' weighting " +
          `reads whether the tag was written at all, never the scalar's magnitude (the prose channel agrees at ${String(proses[0])} ` +
          "for all three, confirming the magnitude was their only difference).",
      };
    },
  },
  {
    id: "M-8",
    async run(ctx) {
      const { root } = await embedSession(ctx);
      // Amendment 14: the run's exit code and the envelope's shape are checked
      // BEFORE the key sweep. Dropping the result and walking a null envelope
      // would leave `keys` empty, and the filter below would then run over an
      // empty set — reporting "no embedding field" having examined no field.
      const { result: indexResult, envelope: indexEnv } = await runJson(ctx, ["index", root, "--json"]);
      if (indexResult.exitCode !== 0) {
        return { id: "M-8", pass: false, detail: `index --json exited ${String(indexResult.exitCode)}, expected 0: ${indexResult.stderr}` };
      }
      if (indexEnv === null || typeof indexEnv !== "object") {
        return { id: "M-8", pass: false, detail: `index --json produced no envelope to sweep (exit ${String(indexResult.exitCode)}): ${indexResult.stdout.slice(0, 200)}` };
      }
      const keys: string[] = [];
      collectKeys(indexEnv, keys);
      // Positive control: every m2 index envelope carries report.parsed /
      // report.failed, so their presence proves the sweep walked a real
      // envelope and the absence of an embedding key below is a measurement.
      const controls = ["report", "parsed", "failed"].filter((key) => !keys.includes(key));
      if (controls.length > 0) {
        return { id: "M-8", pass: false, detail: `the swept index envelope is missing the control key(s) ${controls.join(", ")}, so the sweep did not walk an m2 index envelope: ${JSON.stringify(indexEnv).slice(0, 200)}` };
      }
      const suspect = keys.filter((key) => /embed|vector/i.test(key));
      if (suspect.length > 0) {
        return { id: "M-8", pass: false, detail: `index --json unexpectedly carries a field naming embeddings/vectors: ${suspect.join(", ")} (envelope ${JSON.stringify(indexEnv)})` };
      }
      const badAst = JSON.stringify({ schema: "renown-algebra/1", expr: { op: "embed", text: "x" } });
      const algebraResult = await ctx.runRouter(["algebra", "--ast", badAst, "--json"], ctx.env);
      if (algebraResult.exitCode !== 2) {
        return { id: "M-8", pass: false, detail: `an AST document naming an 'embed' op exited ${String(algebraResult.exitCode)}, expected 2 — the algebra schema has no embedding construct to accept` };
      }
      // Exit 2 is also the usage code, so the exit alone would also be produced
      // by an argv error: the RA001 envelope is what proves the 'embed' op was
      // refused BY THE SCHEMA (the C-ALG-3 construction, same rejection class).
      const algebraEnv = lastJsonLine(algebraResult.stdout) as { ok?: boolean; errors?: readonly { code?: string }[] } | null;
      if (algebraEnv?.ok !== false || !(algebraEnv.errors ?? []).some((error) => error.code === "RA001")) {
        return { id: "M-8", pass: false, detail: `expected an RA001-carrying failure envelope for the 'embed' op, got ${JSON.stringify(algebraEnv)}` };
      }
      const { result: similarResult, envelope: similarEnv } = await runJson(ctx, ["similar", "a query", "--root", root, "--json"]);
      if (similarResult.exitCode !== 0) return { id: "M-8", pass: false, detail: `similar <text> exited ${String(similarResult.exitCode)}, expected 0` };
      const stamped = (similarEnv as { adapter?: { name?: string } } | null)?.adapter?.name;
      if (stamped === undefined) {
        return { id: "M-8", pass: false, detail: "similar --json did not stamp an adapter name — if renown itself silently computed embeddings, no external adapter identity would be required" };
      }
      return {
        id: "M-8",
        pass: true,
        detail:
          `a sweep of all ${String(keys.length)} field names in the index --json envelope (report.parsed/report.failed among them, ` +
          "so the sweep walked the real envelope) finds none naming an embedding or vector; the algebra schema rejects an 'embed' op " +
          "the same way it rejects 'similar' (RA001, exit 2, no such construct); and the one place an embedding IS computed, " +
          `'similar --json', requires and stamps an explicit external adapter identity ('${stamped}') — renown ` +
          "itself never computes or stores an embedding.",
      };
    },
  },
  {
    id: "M-9",
    async run(ctx) {
      const root = mkdtempSync(join(tmpdir(), "r4-doc-claim-m9-"));
      const filePath = join(root, "opaque-invariance.ts");
      const original =
        'const line1 = "line one";\n' +
        "// {<A tracked note. ^some_tag>}\n" +
        'const secretMarker = "raw code containing {<not-a-tag ^also_not_a_tag>} bytes";\n';
      writeFileSync(filePath, original);
      const { result, envelope } = await runJson(ctx, ["strip", filePath, "--json"]);
      if (result.exitCode !== 0) return { id: "M-9", pass: false, detail: `strip exited ${String(result.exitCode)}, expected 0: ${result.stderr}` };
      const output = (envelope as { output?: string } | null)?.output;
      if (output === undefined) return { id: "M-9", pass: false, detail: "strip --json produced no 'output' field" };
      if (output === original) return { id: "M-9", pass: false, detail: "stripped output was byte-identical to the input — the demonstration needs a prose byte to actually change" };
      const opaqueLine = 'const secretMarker = "raw code containing {<not-a-tag ^also_not_a_tag>} bytes";';
      if (!output.includes(opaqueLine)) {
        return { id: "M-9", pass: false, detail: `the opaque string literal did not survive stripping byte-for-byte: ${JSON.stringify(output)}` };
      }
      if (output.includes("{<A tracked note. ^some_tag>}")) {
        return { id: "M-9", pass: false, detail: "the prose comment's renown tag survived stripping unchanged — it should have been removed, since it is prose, not opaque" };
      }
      return {
        id: "M-9",
        pass: true,
        detail:
          "stripping a code host whose comment carries a real renown tag and whose string literal carries " +
          "look-alike bytes: the comment's tag is removed (prose bytes change) while the string literal survives " +
          "byte-for-byte (opaque bytes only) — opaque byte invariance binds the bytes classified opaque, never the " +
          "whole compiled program.",
      };
    },
  },
];

// ════════════════════════════════════════════════════════════════════════════
// The registry — every id is unique across the whole array (§2.5.1)
// ════════════════════════════════════════════════════════════════════════════

export const CLAIMS: readonly ClaimCheck[] = [
  ...CLI_CLAIMS,
  ...CORE_CLAIMS,
  ...ALGEBRA_CLAIMS,
  ...IDENTITY_CLAIMS,
  ...JUDGE_CLAIMS,
  ...CALIBRATE_CLAIMS,
  ...EMBED_CLAIMS,
  ...LSP_CLAIMS,
  ...MCP_CLAIMS,
  ...MISCONCEPTION_CLAIMS,
];
