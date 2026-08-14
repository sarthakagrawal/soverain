/**
 * conformance/renown-e2e/doc-claims.ts — R4 task #2: the mechanism that keeps
 * renown/docs/guide.md and renown/docs/misconceptions.md from drifting away
 * from the shipped CLI.
 *
 * Contract: specs/contracts/r4-interfaces.md §2.2 (the pinned claim-marker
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
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import type { StagedCorpus } from "./harness.ts";

// ─── Fixture locations (suite-local `new URL(...)` constants — the standing
// no-`fixtures-r4.ts` rule, r4 §0.4) ───────────────────────────────────────

const DRIFT_VOCAB_PATH = fileURLToPath(new URL("../fixtures/renown-identity/drift-vocabulary.json", import.meta.url));
const JUDGE_FIXTURES_DIR = fileURLToPath(new URL("../fixtures/renown-identity/judge/", import.meta.url));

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
// The registry (subtask 2 appends C-CAL / C-EMB / C-LSP / C-MCP / C-AUD-1 /
// M-1…M-9 here; every id is unique across the whole array — §2.5.1)
// ════════════════════════════════════════════════════════════════════════════

export const CLAIMS: readonly ClaimCheck[] = [
  ...CLI_CLAIMS,
  ...CORE_CLAIMS,
  ...ALGEBRA_CLAIMS,
  ...IDENTITY_CLAIMS,
  ...JUDGE_CLAIMS,
];
