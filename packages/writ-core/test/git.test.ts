/**
 * Red-phase suite for packages/writ-core/src/git.ts
 * Contract: specs/contracts/m4-interfaces.rn §1 (GitRunner seam, synchronous;
 * systemGitRunner minimal env; openLibrary WR001; initLibrary idempotent via
 * `git init -b main`; libraryState head/clean/trackedCount; WR002 carries
 * stderr; runner failures never throw through the library surface), §7 codes.
 * Normative: m4 §0 purity (all git effects through the injected runner) and
 * §9.1 (scratch repos only — never the development repo).
 *
 * Single subtask: 10 tests must pass.
 */
import { describe, test, expect } from "bun:test";
import { spawnSync } from "node:child_process";
import { mkdtempSync, writeFileSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import * as M from "../src/git.ts";

const scratch = () => mkdtempSync(join(tmpdir(), "writ-git-"));

function rawGit(cwd: string, ...args: string[]) {
  return spawnSync("git", args, { cwd, encoding: "utf8" });
}

function commitOne(root: string, name: string, contents: string): void {
  writeFileSync(join(root, name), contents);
  rawGit(root, "add", name);
  rawGit(
    root,
    "-c",
    "user.name=test",
    "-c",
    "user.email=test@example.invalid",
    "-c",
    "commit.gpgsign=false",
    "commit",
    "-m",
    "seed",
  );
}

function okLibrary(outcome: M.LibraryOutcome): M.Library {
  if (!outcome.ok) throw new Error(`expected ok library: ${JSON.stringify(outcome.errors)}`);
  return outcome.library;
}

describe("systemGitRunner (§1)", () => {
  test("runs git synchronously and captures exit code and stdout", () => {
    const result = M.systemGitRunner.run({ args: ["--version"], cwd: scratch() });
    expect(result.exitCode).toBe(0);
    expect(result.stdout.startsWith("git version")).toBe(true);
  });

  test("captures stderr on failure without throwing", () => {
    const result = M.systemGitRunner.run({ args: ["definitely-not-a-verb"], cwd: scratch() });
    expect(result.exitCode).not.toBe(0);
    expect(result.stderr.length).toBeGreaterThan(0);
  });
});

describe("initLibrary / openLibrary (§1)", () => {
  test("initLibrary creates a repo with branch main and is idempotent over an existing repo", () => {
    const root = scratch();
    const first = okLibrary(M.initLibrary(root, M.systemGitRunner));
    expect(existsSync(join(root, ".git"))).toBe(true);
    const branch = rawGit(root, "symbolic-ref", "--short", "HEAD").stdout.trim();
    expect(branch).toBe("main");
    const again = M.initLibrary(root, M.systemGitRunner);
    expect(again.ok).toBe(true);
    expect(first.root).toBe(root);
  });

  test("openLibrary succeeds on a work tree and fails WR001 elsewhere", () => {
    const root = scratch();
    M.initLibrary(root, M.systemGitRunner);
    expect(M.openLibrary(root, M.systemGitRunner).ok).toBe(true);
    const bare = M.openLibrary(scratch(), M.systemGitRunner);
    expect(bare.ok).toBe(false);
    if (!bare.ok) expect(bare.errors[0]!.code).toBe("WR001");
    const missing = M.openLibrary(join(tmpdir(), "writ-absent-root-xyz"), M.systemGitRunner);
    expect(missing.ok).toBe(false);
    if (!missing.ok) expect(missing.errors[0]!.code).toBe("WR001");
  });
});

describe("libraryState (§1)", () => {
  test("an unborn repository reports head null, clean, zero tracked files", () => {
    const root = scratch();
    const library = okLibrary(M.initLibrary(root, M.systemGitRunner));
    const state = M.libraryState(library);
    expect(state.head).toBeNull();
    expect(state.clean).toBe(true);
    expect(state.trackedCount).toBe(0);
  });

  test("after a commit: head is a 40-hex sha, clean, tracked count matches", () => {
    const root = scratch();
    const library = okLibrary(M.initLibrary(root, M.systemGitRunner));
    commitOne(root, "a.txt", "alpha\n");
    const state = M.libraryState(library);
    expect(state.head).toMatch(/^[0-9a-f]{40}$/);
    expect(state.clean).toBe(true);
    expect(state.trackedCount).toBe(1);
  });

  test("a dirty worktree reports clean false", () => {
    const root = scratch();
    const library = okLibrary(M.initLibrary(root, M.systemGitRunner));
    commitOne(root, "a.txt", "alpha\n");
    writeFileSync(join(root, "a.txt"), "changed\n");
    expect(M.libraryState(library).clean).toBe(false);
  });
});

describe("the injected runner seam (§0 purity)", () => {
  test("openLibrary consults the injected runner, not child_process", () => {
    const invocations: M.GitInvocation[] = [];
    const fake: M.GitRunner = {
      run(invocation) {
        invocations.push(invocation);
        return { exitCode: 0, stdout: "true\n", stderr: "" };
      },
    };
    const outcome = M.openLibrary("/anywhere/at/all", fake);
    expect(outcome.ok).toBe(true);
    expect(invocations.length).toBeGreaterThan(0);
    expect(invocations[0]!.cwd).toBe("/anywhere/at/all");
    expect(invocations[0]!.args.join(" ")).toContain("rev-parse");
  });

  test("a failing runner surfaces WR002 with the captured stderr in the issue message", () => {
    const failing: M.GitRunner = {
      run: () => ({ exitCode: 128, stdout: "", stderr: "fatal: kaboom" }),
    };
    const outcome = M.initLibrary(scratch(), failing);
    expect(outcome.ok).toBe(false);
    if (!outcome.ok) {
      expect(outcome.errors[0]!.code).toBe("WR002");
      expect(outcome.errors[0]!.message).toContain("kaboom");
    }
  });

  test("runner failures never throw through the library surface", () => {
    const throwingSafe: M.GitRunner = { run: () => ({ exitCode: 1, stdout: "", stderr: "broken" }) };
    expect(() => M.openLibrary(scratch(), throwingSafe)).not.toThrow();
    expect(() => M.initLibrary(scratch(), throwingSafe)).not.toThrow();
  });
});
