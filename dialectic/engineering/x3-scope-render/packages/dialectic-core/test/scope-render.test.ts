import { describe, expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import {
  ScopeRenderError,
  renderBuildRecord,
  renderScopeModule,
  runScopeRender,
  writeSubtree,
} from "../src/scope-render.ts";

function workspace(): string {
  const root = mkdtempSync(join(tmpdir(), "dialectic-scope-render-"));
  mkdirSync(join(root, "packages", "harkness-core", "src"), { recursive: true });
  mkdirSync(join(root, "packages", "harkness-run", "src"), { recursive: true });
  writeFileSync(join(root, "packages", "harkness-core", "src", "index.js"), "export {}\n", "utf8");
  writeFileSync(join(root, "packages", "harkness-run", "src", "cli.ts"), "export {}\n", "utf8");
  return root;
}

describe("dialectic scope render", () => {
  test("renders read-all plus one exact per-run write subtree", () => {
    const source = renderScopeModule("build-a", "soul-gandhi");
    expect(source).toContain('pattern: "dialectic/build-a/soul-gandhi/**"');
    expect(source).toContain('operations: ["fs.read", "fs.list"]');
    expect(source).toContain('operations: ["fs.write", "fs.create", "fs.delete"]');
    expect(writeSubtree("build-a", "soul-gandhi")).toBe("dialectic/build-a/soul-gandhi/**");
  });

  test("rejects path-bearing role and run values", () => {
    expect(() => renderScopeModule("../build-a", "run")).toThrow(ScopeRenderError);
    expect(() => renderScopeModule("build-a", "run/name")).toThrow(ScopeRenderError);
  });

  test("writes the module, grounds through the injected hark contract, and emits complete record lines", () => {
    const root = workspace();
    const grounding = {
      ok: true,
      policyDigest: "a".repeat(64),
      workspaceId: `ws:${"b".repeat(64)}`,
      groundingRevision: "1",
      planDigest: "c".repeat(64),
      decisions: 3,
      writeSubtrees: ["dialectic/build-a/run-1/**"],
      deniedSymlinks: [],
      enforcement: "advisory",
    } as const;
    let seen: { command: string; args: readonly string[] } | undefined;
    const result = runScopeRender({
      role: "build-a",
      run: "run-1",
      workspace: root,
      principal: "agent-test",
      env: { SOVERAIN_HOME: join(root, ".home") },
      runner: (command, args) => {
        seen = { command, args };
        return { status: 0, stdout: `${JSON.stringify(grounding)}\n`, stderr: "" };
      },
    });
    expect(result.exitCode).toBe(0);
    expect(result.ok).toBe(true);
    expect(existsSync(join(root, "dialectic", "build-a", "run-1", "scope.ts"))).toBe(true);
    expect(readFileSync(join(root, "dialectic", "build-a", "run-1", "scope.ts"), "utf8")).toBe(result.source);
    expect(result.record).toContain("read-set: workspace/**");
    expect(result.record).toContain("write-set: dialectic/build-a/run-1/**");
    expect(result.record).toContain("run-set: dialectic scope render build-a run-1");
    expect(result.record).toContain(`grounding-digest: ${"a".repeat(64)}`);
    expect(seen?.args).toContain("ground");
    expect(seen?.args).toContain(join(root, "dialectic", "build-a", "run-1", "scope.ts"));
  });

  test("preserves a denied grounding as exit 1 and a denied record", () => {
    const root = workspace();
    const result = runScopeRender({
      role: "build-b",
      run: "run-2",
      workspace: root,
      runner: () => ({ status: 1, stdout: '{"ok":false,"errors":[{"code":"HK005"}]}\n', stderr: "" }),
    });
    expect(result.exitCode).toBe(1);
    expect(result.ok).toBe(false);
    expect(result.record).toContain("grounding: denied");
  });

  test("record renderer exposes the grounding receipt fields", () => {
    const record = renderBuildRecord("synthesis", "run-3", "/tmp/workspace", "/tmp/workspace/dialectic/synthesis/run-3/scope.ts", {
      ok: true,
      policyDigest: "policy",
      planDigest: "plan",
      workspaceId: "workspace",
      groundingRevision: "2",
      enforcement: "advisory",
    });
    expect(record).toContain("grounding-digest: policy");
    expect(record).toContain("plan-digest: plan");
    expect(record).toContain("workspace-id: workspace");
    expect(record).toContain("grounding-revision: 2");
  });
});
