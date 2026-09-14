import { spawnSync } from "node:child_process";
import { describe, expect, test } from "bun:test";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";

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

function repositoryRoot(): string {
  return resolve(import.meta.dir, "../../../../../..");
}

function stagedRoot(): string {
  return resolve(import.meta.dir, "../../..");
}

function copyRuntimeWorkspace(): string {
  const scratch = join(stagedRoot(), "scratch");
  mkdirSync(scratch, { recursive: true });
  const root = mkdtempSync(join(scratch, "cli-patch-"));
  const copy = (relativePath: string): void => {
    const source = join(repositoryRoot(), relativePath);
    const target = join(root, relativePath);
    mkdirSync(dirname(target), { recursive: true });
    cpSync(source, target, { recursive: true });
  };
  copy("packages/dialectic-core/src");
  copy("packages/harkness-core/src");
  copy("packages/harkness-run/src");
  copy("scopes/dialectic/_shared.ts");
  cpSync(
    join(stagedRoot(), "packages/dialectic-core/src/scope-render.ts"),
    join(root, "packages/dialectic-core/src/scope-render.ts"),
  );
  const patchPath = join(root, "dialectic/engineering/x3-scope-render/packages/dialectic-core/src/cli.ts.patch");
  mkdirSync(dirname(patchPath), { recursive: true });
  cpSync(join(stagedRoot(), "packages/dialectic-core/src/cli.ts.patch"), patchPath);
  mkdirSync(join(root, "dialectic", "build-a", "sibling"), { recursive: true });
  writeFileSync(join(root, "dialectic", "build-a", "sibling", "existing.txt"), "read-only sibling\n", "utf8");
  mkdirSync(join(root, "portraits", "observations"), { recursive: true });
  writeFileSync(join(root, "portraits", "observations", "existing.rn"), "standing observation\n", "utf8");
  mkdirSync(join(root, "renown-agent-logs"), { recursive: true });
  writeFileSync(join(root, "renown-agent-logs", "existing.rn"), "standing log\n", "utf8");
  return root;
}

describe("dialectic scope render", () => {
  test("renders read-all plus one exact per-run write subtree", () => {
    const source = renderScopeModule("build-a", "soul-gandhi");
    expect(source).toContain('from "../../../scopes/dialectic/_shared.js"');
    expect(source).toContain('["dialectic/build-a/soul-gandhi"]');
    expect(source).not.toContain("dialectic/build-a/**");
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
    expect(seen?.args).toContain(result.modulePath);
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

  test("refuses a module path whose canonical parent escapes the workspace", () => {
    const root = workspace();
    const outside = mkdtempSync(join(tmpdir(), "dialectic-scope-render-outside-"));
    mkdirSync(join(root, "dialectic"), { recursive: true });
    symlinkSync(outside, join(root, "dialectic", "build-a"), "dir");
    expect(() =>
      runScopeRender({
        role: "build-a",
        run: "escaped",
        workspace: root,
        runner: () => ({ status: 0, stdout: '{"ok":true}\n', stderr: "" }),
      }),
    ).toThrow(/escapes workspace/);
    expect(existsSync(join(outside, "escaped", "scope.ts"))).toBe(false);
  });

  test("applies the staged CLI patch and runs scope render end to end", () => {
    const root = copyRuntimeWorkspace();
    try {
      const patchPath = join(root, "dialectic/engineering/x3-scope-render/packages/dialectic-core/src/cli.ts.patch");
      const applied = spawnSync("git", ["apply", "-p0", patchPath], {
        cwd: root,
        encoding: "utf8",
      });
      expect(applied.status, applied.stderr).toBe(0);

      const cliPath = join(root, "packages/dialectic-core/src/cli.ts");
      const run = spawnSync(
        process.execPath,
        [cliPath, "scope", "render", "build-a", "patch-run", "--workspace", root, "--principal", "patch-test", "--json"],
        {
          cwd: root,
          env: { ...process.env, SOVERAIN_HOME: join(root, ".home") },
          encoding: "utf8",
        },
      );
      expect(run.status, run.stderr).toBe(0);
      const payload = JSON.parse(run.stdout) as {
        readonly ok: boolean;
        readonly writeSubtree: string;
        readonly grounding: { readonly writeSubtrees: readonly string[] };
        readonly record: string;
      };
      expect(payload.ok).toBe(true);
      expect(payload.writeSubtree).toBe("dialectic/build-a/patch-run/**");
      expect(payload.grounding.writeSubtrees).toContain("dialectic/build-a/patch-run");
      expect(payload.grounding.writeSubtrees).not.toContain("dialectic/build-a");
      expect(payload.grounding.writeSubtrees).toContain("portraits/observations");
      expect(payload.grounding.writeSubtrees).toContain("renown-agent-logs");
      expect(payload.record).toContain("run-set: dialectic scope render build-a patch-run");
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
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
