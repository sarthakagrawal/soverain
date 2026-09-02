import { describe, expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, readFileSync, statSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { isProtectedPath, loadProtectedManifest } from "../../../src/protected.ts";
import { computeSaveBatchId, structuralSaveSummary } from "../../../../products/renown-vscode/src/save-commits.ts";

interface StagedPath {
  readonly path: string;
  readonly staged: string;
  readonly operation: "add" | "modify";
  readonly mode: "100644";
  readonly sha256: string;
}

interface Ledger {
  readonly schema: "writ-redesign-protected-staging@1";
  readonly paths: readonly StagedPath[];
}

const stagingRoot = dirname(fileURLToPath(import.meta.url));
const repositoryRoot = resolve(stagingRoot, "../../../..");
const ledger = JSON.parse(readFileSync(join(stagingRoot, "protected-paths.json"), "utf8")) as Ledger;

describe("writ-redesign-protected-staging", () => {
  test("closed-exact-byte-ledger", () => {
    expect(ledger.schema).toBe("writ-redesign-protected-staging@1");
    expect(ledger.paths).toHaveLength(19);
    expect(new Set(ledger.paths.map((entry) => entry.path)).size).toBe(ledger.paths.length);
    const protectedManifest = loadProtectedManifest(repositoryRoot);
    for (const entry of ledger.paths) {
      expect(Object.keys(entry).sort()).toEqual(["mode", "operation", "path", "sha256", "staged"]);
      expect(isProtectedPath(entry.path, protectedManifest)).toBe(true);
      const source = join(stagingRoot, entry.staged);
      const bytes = readFileSync(source);
      expect(createHash("sha256").update(bytes).digest("hex")).toBe(entry.sha256);
      expect(statSync(source).mode & 0o777).toBe(0o644);
      const live = join(repositoryRoot, entry.path);
      expect(existsSync(live)).toBe(entry.operation === "modify");
      if (entry.operation === "modify") {
        const base = spawnSync("git", ["show", `HEAD:${entry.path}`], { cwd: repositoryRoot });
        expect(base.status).toBe(0);
        expect(Buffer.compare(readFileSync(live), base.stdout)).toBe(0);
      }
    }
  });

  test("staged-save-claim-recognizes-writ-history", () => {
    const manifest = JSON.parse(readFileSync(join(stagingRoot, "products/renown-vscode/package.json"), "utf8")) as {
      readonly contributes: { readonly configuration: { readonly properties: Record<string, { readonly default: unknown; readonly description: string }> } };
    };
    const settings = manifest.contributes.configuration.properties;
    const source = readFileSync(join(repositoryRoot, "products/renown-vscode/src/save-commits.ts"), "utf8");
    const claim = readFileSync(join(stagingRoot, "conformance/renown-e2e/vscode-doc-claims.ts"), "utf8");
    const records = [
      { repositoryBaseline: "head", path: "b.rn", beforeSha256: "1", savedSha256: "2" },
      { repositoryBaseline: "head", path: "a.rn", beforeSha256: "3", savedSha256: "4" },
    ];
    expect(settings["renown.saveCommits.enabled"]?.default).toBe(true);
    expect(settings["renown.saveCommits.enabled"]?.description).toContain("Writ history");
    expect(settings["renown.saveCommits.includeAutoSaves"]?.default).toBe(false);
    expect(computeSaveBatchId(records)).toBe(computeSaveBatchId([...records].reverse()));
    expect(structuralSaveSummary("{<Before. ^topic>}\n", "{<After. ^topic(def-v2)>}\n", "notes.rn").join("\n")).toContain("Explicit definition pins: 0 → 1");
    expect(source).toContain("const kept = keepCaptured(shelf, desk, captured");
    expect(source).toContain("const desk = trackPath(shelf, item.repositoryRoot");
    expect(source).not.toContain('git(item.repositoryRoot, ["commit"');
    expect(claim).toContain('source.includes("const kept = keepCaptured(shelf, desk, captured")');
    expect(claim).toContain('!source.includes(\'git(item.repositoryRoot, ["commit"\')');
  });

  test("staged-desk-projection-uses-version-heads without touching the live protected file", () => {
    const staged = readFileSync(join(stagingRoot, "packages/writ-core/src/desk.ts"), "utf8");
    const live = readFileSync(join(repositoryRoot, "packages/writ-core/src/desk.ts"), "utf8");
    const history = readFileSync(join(repositoryRoot, "packages/writ-core/src/history.ts"), "utf8");
    expect(staged).toContain("projectGitHistory(library, shelf, definition.name)");
    expect(staged).toContain("const head = shelf.head(projection.ruleId)");
    expect(staged).toContain("snapshotDeskFromVersionCommit");
    expect(live).not.toContain("projectGitHistory(library, shelf, definition.name)");
    expect(history).toContain("for (const deskId of shelf.was(head))");
  });
});
