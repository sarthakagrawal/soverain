/**
 * conformance/renown-e2e/vscode-doc-claims.test.ts -- the CI entry for
 * vscode-doc-claims.ts, mirroring doc-claims.test.ts's own shape but scoped
 * to its own closed bijection over products/renown-vscode/docs/user-guide.md
 * and products/renown-vscode/docs/ste-controlled-vocabulary.md ONLY.
 *
 * This file does NOT import doc-claims.test.ts, does NOT touch its CLAIMS
 * registry, and does NOT read or write renown/docs/guide.md or
 * renown/docs/misconceptions.md. See products/renown-vscode/docs/_work/
 * step_2_claim_mechanism.json for why a sibling bijection exists instead of
 * an extension of the pinned r4 one.
 */
import { describe, test, expect } from "bun:test";
import { readFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const REPO = fileURLToPath(new URL("../../", import.meta.url));
const USER_GUIDE = fileURLToPath(new URL("../../products/renown-vscode/docs/user-guide.md", import.meta.url));
const VOCAB_DOC = fileURLToPath(new URL("../../products/renown-vscode/docs/ste-controlled-vocabulary.md", import.meta.url));

// In the isolated child, begin evaluating the mock-backed registry at module
// startup. Bun 1.3 applies package mocks reliably during test-module setup;
// waiting until the first test callback can leave a conditional export cached.
const isolatedRegistry = process.env["RENOWN_VSCODE_CLAIMS_ISOLATED"] === "1"
  ? import("./vscode-doc-claims.ts")
  : null;

async function loaded() {
  const mod = await (isolatedRegistry ?? import("./vscode-doc-claims.ts"));
  return mod as typeof import("./vscode-doc-claims.ts");
}

let envMemo: Promise<{ dc: Awaited<ReturnType<typeof loaded>>; ctx: import("./doc-claims.ts").ClaimContext }> | null = null;
function claimEnv() {
  envMemo ??= (async () => {
    const dc = await loaded();
    const ctx: import("./doc-claims.ts").ClaimContext = {
      repoRoot: REPO,
      stage: () => {
        throw new Error("vscode-doc-claims checkers do not stage the CLI demo corpus -- none of them need ctx.stage()");
      },
      runRouter: () => {
        throw new Error("vscode-doc-claims checkers do not drive the CLI router -- none of them need ctx.runRouter()");
      },
      env: { ...process.env },
    };
    return { dc, ctx };
  })();
  return envMemo;
}

async function runBatch(ids: readonly string[]) {
  const { dc, ctx } = await claimEnv();
  const registered = new Set(dc.VSCODE_CLAIMS.map((c) => c.id));
  const missing = ids.filter((id) => !registered.has(id));
  if (missing.length > 0) throw new Error(`no checker registered in VSCODE_CLAIMS for: ${missing.join(", ")}`);
  const results = await dc.runVscodeClaims(ids, ctx);
  expect(results.map((r) => r.id)).toEqual([...ids]);
  const failed = results.filter((r) => !r.pass);
  if (failed.length > 0) throw new Error(failed.map((r) => `claim ${r.id}: ${r.detail}`).join("\n"));
  for (const r of results) {
    if (r.detail.trim().length === 0) throw new Error(`claim ${r.id}: passed with an empty detail`);
  }
  return results;
}

function h2Sections(markdown: string): { heading: string; body: string }[] {
  const lines = markdown.split("\n");
  const sections: { heading: string; body: string[] }[] = [];
  let current: { heading: string; body: string[] } | null = null;
  for (const line of lines) {
    if (/^##\s+(?!#)/.test(line)) {
      if (current) sections.push(current);
      current = { heading: line.replace(/^##\s+/, "").trim(), body: [] };
    } else if (current) {
      current.body.push(line);
    }
  }
  if (current) sections.push(current);
  return sections.map((s) => ({ heading: s.heading, body: s.body.join("\n") }));
}

function tableColumn(markdown: string): string[] {
  const ids: string[] = [];
  for (const line of markdown.split("\n")) {
    const m = line.match(/^\|\s*([A-Za-z0-9-]+)\s*\|/);
    if (m && /^VSC-[A-Z]+(?:-[A-Z0-9]+)*-[0-9]+$/.test(m[1]!)) ids.push(m[1]!);
  }
  return ids;
}

if (process.env["RENOWN_VSCODE_CLAIMS_ISOLATED"] === "1") {
describe("§2.1/§2.2 -- user-guide.md structure and the pinned marker grammar (reused from doc-claims.ts)", () => {
  test("1. ten H2 sections, in order, chapters 1-7 usable + 8-9 optional + 10 appendix", async () => {
    const guide = readFileSync(USER_GUIDE, "utf8");
    const { dc } = await claimEnv();

    expect(dc.extractClaimIds("nothing here")).toEqual([]);
    expect(dc.extractClaimIds("one (claim VSC-AUDIT-1) two (claim VSC-AUDIT-1)")).toEqual(["VSC-AUDIT-1", "VSC-AUDIT-1"]);

    const sections = h2Sections(guide);
    expect(sections.map((s) => s.heading.match(/^(\d+)\./)?.[1])).toEqual(["1", "2", "3", "4", "5", "6", "7", "8", "9", "10"]);
    expect(sections[7]!.heading).toMatch(/^8\.\s*\(Optional\)/);
    expect(sections[8]!.heading).toMatch(/^9\.\s*\(Optional\)/);

    const ids = dc.extractClaimIds(guide);
    expect(ids.length).toBeGreaterThan(0);
    expect([...new Set(ids)].length).toBe(ids.length);
    expect(ids.every((id) => /^VSC-[A-Z]+(?:-[A-Z0-9]+)*-[0-9]+$/.test(id))).toBe(true);

    const registryIds = dc.VSCODE_CLAIMS.map((c) => c.id);
    expect([...new Set(registryIds)].length).toBe(registryIds.length);
  });

  test("2. the coverage bijection: guide markers == VSCODE_CLAIMS == the §9 appendix table", async () => {
    const { dc } = await claimEnv();
    const guide = readFileSync(USER_GUIDE, "utf8");
    const guideIds = dc.extractClaimIds(guide);
    const registryIds = dc.VSCODE_CLAIMS.map((c) => c.id);
    expect([...registryIds].sort()).toEqual([...guideIds].sort());

    const appendix = h2Sections(guide).at(-1)!;
    expect(appendix.heading).toMatch(/^10\.\s*Claims appendix/);
    const tableIds = tableColumn(appendix.body);
    expect([...new Set(tableIds)].length).toBe(tableIds.length);
    expect([...tableIds].sort()).toEqual([...guideIds].sort());
  });

  test("3. ste-controlled-vocabulary.md carries no claim markers of its own (all claims live in the guide)", async () => {
    const { dc } = await claimEnv();
    const vocab = readFileSync(VOCAB_DOC, "utf8");
    expect(dc.extractClaimIds(vocab)).toEqual([]);
  });
});

describe("§2 install, reach, and the registry sentinel", () => {
  test("4. VSC-REACH-1, VSC-INSTALL-1, VSC-REGISTRY-1, VSC-CORPUS-1", async () => {
    await runBatch(["VSC-REACH-1", "VSC-INSTALL-1", "VSC-REGISTRY-1", "VSC-CORPUS-1"]);
  }, 60_000);
});

describe("§5 the entity card command", () => {
  test("5. VSC-CMD-SHOWCARD-1..3", async () => {
    await runBatch(["VSC-CMD-SHOWCARD-1", "VSC-CMD-SHOWCARD-2", "VSC-CMD-SHOWCARD-3"]);
  }, 60_000);
});

describe("§6 the audit status item and the audit report command", () => {
  test("6. VSC-AUDIT-1, VSC-AUDIT-2, VSC-CMD-SHOWAUDIT-1..2", async () => {
    await runBatch(["VSC-AUDIT-1", "VSC-AUDIT-2", "VSC-CMD-SHOWAUDIT-1", "VSC-CMD-SHOWAUDIT-2"]);
  }, 60_000);
});

describe("§7 settings and troubleshooting", () => {
  test("7. VSC-CORPUS-2, VSC-RECEIPTS-1, VSC-CORPUS-3, VSC-CMD-RESTART-1", async () => {
    await runBatch(["VSC-CORPUS-2", "VSC-RECEIPTS-1", "VSC-CORPUS-3", "VSC-CMD-RESTART-1"]);
  }, 60_000);
});

describe("§9 the optional AI chapter", () => {
  test("8. VSC-AI-1..3 -- off, local preview, and certified boundaries are traceable to source", async () => {
    await runBatch(["VSC-AI-1", "VSC-AI-2", "VSC-AI-3"]);
  }, 60_000);
});

describe("§8 the v0.4 authoring, definition, package, and save-history surface", () => {
  test("9. every newly documented v0.4 claim has a hermetic checker", async () => {
    await runBatch([
      "VSC-SETTINGS-V4-1", "VSC-AUTHOR-SCOPE-1", "VSC-AUTHOR-PIN-1",
      "VSC-VIEWER-1", "VSC-RND-1", "VSC-SURFACE-V4-1", "VSC-SAVE-1",
    ]);
  }, 60_000);

  test("10. the carried v0.3 authoring claims remain executable under transactional writes", async () => {
    await runBatch([
      "VSC-SUGAR-1", "VSC-SUGAR-2", "VSC-SUGAR-3", "VSC-SUGAR-4",
      "VSC-AUTHOR-1", "VSC-AUTHOR-2", "VSC-AUTHOR-3", "VSC-AUTHOR-4", "VSC-AUTHOR-5",
      "VSC-PANEL-1", "VSC-PANEL-2", "VSC-VERSION-1", "VSC-VERSIONLENS-1", "VSC-GITGATE-1",
    ]);
  }, 60_000);
});
} else {
  describe("VS Code documentation claims", () => {
    test("run the mock-backed claim bijection in an isolated Bun process", () => {
      // Bun's mock.module registry is process-global. The extension product
      // suite intentionally owns a different vscode/LanguageClient seam, so
      // running this claim suite in a child keeps a repository-wide test run
      // deterministic without weakening either set of behavioral checks.
      const run = spawnSync(process.execPath, ["test", fileURLToPath(import.meta.url)], {
        cwd: REPO,
        env: { ...process.env, RENOWN_VSCODE_CLAIMS_ISOLATED: "1" },
        encoding: "utf8",
        timeout: 180_000,
      });
      if (run.status !== 0) {
        throw new Error(`isolated VS Code claim suite failed\n${String(run.stdout)}\n${String(run.stderr)}`);
      }
      const output = `${String(run.stdout)}\n${String(run.stderr)}`;
      expect(output).toContain("10 pass");
      expect(output).toContain("0 fail");
    }, 190_000);
  });
}
