import { describe, expect, test } from "bun:test";
import { chmodSync, mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { verifyHooks } from "./install-hooks.ts";

function repo(): string {
  const dir = mkdtempSync(join(tmpdir(), "hooks-"));
  Bun.spawnSync(["git", "init", "-q"], { cwd: dir });
  return dir;
}

function writeHooks(dir: string, opts: { executable?: boolean; omit?: string[] } = {}): string {
  const hooks = join(dir, "subagent", "hooks");
  mkdirSync(hooks, { recursive: true });
  for (const name of ["pre-commit", "commit-msg", "post-commit"]) {
    if (opts.omit?.includes(name)) continue;
    const p = join(hooks, name);
    writeFileSync(p, "#!/bin/sh\nexit 0\n");
    chmodSync(p, opts.executable === false ? 0o644 : 0o755);
  }
  return hooks;
}

describe("verifyHooks", () => {
  test("an unset hooksPath is the loud case, not a silent pass", () => {
    const dir = repo();
    writeHooks(dir);
    const check = verifyHooks(dir);
    expect(check.ok).toBe(false);
    expect(check.problems[0]).toContain("core.hooksPath is unset");
  });

  test("a relative hooksPath that resolves and is executable passes", () => {
    const dir = repo();
    writeHooks(dir);
    Bun.spawnSync(["git", "config", "core.hooksPath", "subagent/hooks"], { cwd: dir });
    const check = verifyHooks(dir);
    expect(check.ok).toBe(true);
    expect(check.configured).toBe("subagent/hooks");
  });

  test("an absolute hooksPath is flagged even when it currently works", () => {
    const dir = repo();
    const hooks = writeHooks(dir);
    Bun.spawnSync(["git", "config", "core.hooksPath", hooks], { cwd: dir });
    const check = verifyHooks(dir);
    expect(check.ok).toBe(false);
    expect(check.problems.some((p) => p.includes("will not survive a clone"))).toBe(true);
  });

  test("a hooksPath pointing nowhere is caught", () => {
    const dir = repo();
    Bun.spawnSync(["git", "config", "core.hooksPath", "subagent/hooks"], { cwd: dir });
    const check = verifyHooks(dir);
    expect(check.ok).toBe(false);
    expect(check.problems.some((p) => p.includes("does not exist"))).toBe(true);
  });

  test("a non-executable or missing hook is caught", () => {
    const dir = repo();
    writeHooks(dir, { executable: false });
    Bun.spawnSync(["git", "config", "core.hooksPath", "subagent/hooks"], { cwd: dir });
    expect(verifyHooks(dir).problems.some((p) => p.includes("not executable"))).toBe(true);

    const dir2 = repo();
    writeHooks(dir2, { omit: ["commit-msg"] });
    Bun.spawnSync(["git", "config", "core.hooksPath", "subagent/hooks"], { cwd: dir2 });
    expect(verifyHooks(dir2).problems.some((p) => p.includes("commit-msg is missing"))).toBe(true);
  });

  test("outside a git repository it reports rather than throws", () => {
    const check = verifyHooks(mkdtempSync(join(tmpdir(), "nogit-")));
    expect(check.ok).toBe(false);
    expect(check.problems).toEqual(["not a git repository"]);
  });
});
