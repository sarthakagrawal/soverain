/**
 * `fleet galley` over scratch repositories only (DEVELOPMENT_PLAN.rn §9.1; the
 * plan's own worktree rule): every repository and every worktree here lives
 * under a fresh `mkdtemp`, and `systemGitRunner`'s minimal `PATH`/`HOME`-only
 * environment keeps git from ever addressing the real development repository.
 */
import { afterEach, describe, expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { systemGitRunner } from "../../packages/writ-core/src/index.ts";
import { run } from "../src/galley.ts";

const dirs: string[] = [];
/**
 * `git worktree list` reports the REALPATH of every worktree (macOS resolves
 * `/tmp` through the `/private` symlink), so scratch roots are realpath'd up
 * front — otherwise every path comparison below would need its own
 * `realpathSync`, and it is easy to forget one.
 */
function scratchDir(): string {
  const dir = mkdtempSync(join(tmpdir(), "soverain-fleet-galley-"));
  dirs.push(dir);
  return realpathSync(dir);
}
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function git(cwd: string, ...args: string[]): { readonly exitCode: number; readonly stdout: string; readonly stderr: string } {
  return systemGitRunner.run({ cwd, args });
}
function gitOk(cwd: string, ...args: string[]): string {
  const result = git(cwd, ...args);
  if (result.exitCode !== 0) throw new Error(`git ${args.join(" ")} failed in ${cwd}: ${result.stderr}`);
  return result.stdout;
}
function initRepo(root: string): void {
  mkdirSync(root, { recursive: true });
  gitOk(root, "init", "-q", "-b", "main");
}
function commit(root: string, subject: string): string {
  gitOk(root, "add", "-A");
  gitOk(root, "-c", "user.name=test", "-c", "user.email=test@example.invalid", "-c", "commit.gpgsign=false", "commit", "-q", "-m", subject, "--allow-empty");
  return gitOk(root, "rev-parse", "HEAD").trim();
}

async function captureOutput(fn: () => Promise<number>): Promise<{ readonly code: number; readonly out: string; readonly err: string }> {
  const originalOut = process.stdout.write.bind(process.stdout);
  const originalErr = process.stderr.write.bind(process.stderr);
  let out = "";
  let err = "";
  process.stdout.write = ((chunk: string | Uint8Array) => {
    out += typeof chunk === "string" ? chunk : Buffer.from(chunk).toString("utf8");
    return true;
  }) as typeof process.stdout.write;
  process.stderr.write = ((chunk: string | Uint8Array) => {
    err += typeof chunk === "string" ? chunk : Buffer.from(chunk).toString("utf8");
    return true;
  }) as typeof process.stderr.write;
  try {
    const code = await fn();
    return { code, out, err };
  } finally {
    process.stdout.write = originalOut;
    process.stderr.write = originalErr;
  }
}

describe("fleet galley list", () => {
  test("reports name, branch, tagged edition, dirty state, and detached over several galleys", async () => {
    const root = scratchDir();
    const main = join(root, "main");
    initRepo(main);
    writeFileSync(join(main, "a.txt"), "one\n");
    commit(main, "first");
    gitOk(main, "tag", "v1.0.0");

    const featurePath = join(root, "feature-a");
    gitOk(main, "worktree", "add", "-q", "-b", "feature-a", featurePath, "HEAD");
    writeFileSync(join(featurePath, "dirty.txt"), "untracked\n");

    const detachedPath = join(root, "detached-1");
    gitOk(main, "worktree", "add", "-q", "--detach", detachedPath, "HEAD");

    const { code, out } = await captureOutput(() => run(["list", "--repo", main, "--json"]));
    expect(code).toBe(0);
    const rows = JSON.parse(out) as Record<string, unknown>[];
    expect(rows.length).toBe(3);

    const mainRow = rows.find((row) => row["path"] === main);
    expect(mainRow?.["branch"]).toBe("main");
    expect(mainRow?.["edition"]).toBe("v1.0.0");
    expect(mainRow?.["editionSource"]).toBe("tag");
    expect(mainRow?.["state"]).toBe("clean");
    expect(mainRow?.["detached"]).toBe(false);

    const featureRow = rows.find((row) => row["path"] === featurePath);
    expect(featureRow?.["branch"]).toBe("feature-a");
    expect(featureRow?.["state"]).toBe("dirty");
    expect(featureRow?.["detached"]).toBe(false);

    const detachedRow = rows.find((row) => row["path"] === detachedPath);
    expect(detachedRow?.["branch"]).toBeNull();
    expect(detachedRow?.["detached"]).toBe(true);
    expect(detachedRow?.["state"]).toBe("clean");
  });

  test("falls back to the commit subject when no tag is reachable", async () => {
    const root = scratchDir();
    const repo = join(root, "repo");
    initRepo(repo);
    writeFileSync(join(repo, "a.txt"), "one\n");
    commit(repo, "a commit with no tag anywhere");

    const { code, out } = await captureOutput(() => run(["list", "--repo", repo, "--json"]));
    expect(code).toBe(0);
    const rows = JSON.parse(out) as Record<string, unknown>[];
    expect(rows.length).toBe(1);
    expect(rows[0]?.["editionSource"]).toBe("subject");
    expect(rows[0]?.["edition"]).toBe("a commit with no tag anywhere");
  });

  test("tolerates a worktree whose directory was removed outside git, marking it prunable", async () => {
    const root = scratchDir();
    const repo = join(root, "repo");
    initRepo(repo);
    writeFileSync(join(repo, "a.txt"), "one\n");
    commit(repo, "first");
    await captureOutput(() => run(["pull", "vanished", "--repo", repo]));
    const path = join(repo, ".worktrees", "vanished");
    rmSync(path, { recursive: true, force: true });

    const { code, out } = await captureOutput(() => run(["list", "--repo", repo, "--json"]));
    expect(code).toBe(0);
    const rows = JSON.parse(out) as Record<string, unknown>[];
    const stale = rows.find((row) => row["path"] === path);
    expect(stale).toBeDefined();
    expect(stale?.["prunable"]).toBe(true);
  });

  test("table mode renders a header and one row per galley", async () => {
    const root = scratchDir();
    const repo = join(root, "repo");
    initRepo(repo);
    writeFileSync(join(repo, "a.txt"), "one\n");
    commit(repo, "first");

    const { code, out } = await captureOutput(() => run(["list", "--repo", repo]));
    expect(code).toBe(0);
    const lines = out.trim().split("\n");
    expect(lines.length).toBe(2); // header + the one (main) galley
    expect(lines[0]).toContain("NAME");
    expect(lines[0]).toContain("PRUNABLE");
  });

  test("defaults --repo to the repository the process is running in", async () => {
    const root = scratchDir();
    const repo = join(root, "repo");
    initRepo(repo);
    writeFileSync(join(repo, "a.txt"), "one\n");
    commit(repo, "first");

    const originalCwd = process.cwd();
    process.chdir(repo);
    try {
      const { code, out } = await captureOutput(() => run(["list", "--json"]));
      expect(code).toBe(0);
      const rows = JSON.parse(out) as Record<string, unknown>[];
      expect(rows.length).toBe(1);
    } finally {
      process.chdir(originalCwd);
    }
  });
});

describe("fleet galley pull", () => {
  test("creates .worktrees/<name> on a new branch cut from --from", async () => {
    const root = scratchDir();
    const repo = join(root, "repo");
    initRepo(repo);
    writeFileSync(join(repo, "a.txt"), "one\n");
    const first = commit(repo, "first");
    writeFileSync(join(repo, "a.txt"), "two\n");
    commit(repo, "second");

    const { code, out } = await captureOutput(() => run(["pull", "proof-1", "--from", first, "--repo", repo, "--json"]));
    expect(code).toBe(0);
    const row = JSON.parse(out) as Record<string, unknown>;
    const expectedPath = join(repo, ".worktrees", "proof-1");
    expect(row["path"]).toBe(expectedPath);
    expect(row["branch"]).toBe("proof-1");
    expect(existsSync(expectedPath)).toBe(true);
    expect(gitOk(expectedPath, "rev-parse", "HEAD").trim()).toBe(first);
    expect(readFileSync(join(expectedPath, "a.txt"), "utf8")).toBe("one\n");
  });

  test("defaults --from to HEAD", async () => {
    const root = scratchDir();
    const repo = join(root, "repo");
    initRepo(repo);
    writeFileSync(join(repo, "a.txt"), "one\n");
    const head = commit(repo, "first");

    const { code } = await captureOutput(() => run(["pull", "proof-2", "--repo", repo]));
    expect(code).toBe(0);
    const path = join(repo, ".worktrees", "proof-2");
    expect(gitOk(path, "rev-parse", "HEAD").trim()).toBe(head);
  });

  test("rejects a name outside the safe pattern before touching git", async () => {
    const root = scratchDir();
    const repo = join(root, "repo");
    initRepo(repo);
    writeFileSync(join(repo, "a.txt"), "one\n");
    commit(repo, "first");

    const { code, err } = await captureOutput(() => run(["pull", "../escape", "--repo", repo]));
    expect(code).toBe(2);
    expect(err).toContain("must match");
    expect(existsSync(join(repo, "..", "escape"))).toBe(false);
  });
});

describe("fleet galley strike", () => {
  test("removes a clean galley", async () => {
    const root = scratchDir();
    const repo = join(root, "repo");
    initRepo(repo);
    writeFileSync(join(repo, "a.txt"), "one\n");
    commit(repo, "first");
    await captureOutput(() => run(["pull", "clean-one", "--repo", repo]));
    const path = join(repo, ".worktrees", "clean-one");
    expect(existsSync(path)).toBe(true);

    const { code, out } = await captureOutput(() => run(["strike", "clean-one", "--repo", repo, "--json"]));
    expect(code).toBe(0);
    expect(JSON.parse(out)).toEqual({ struck: true, name: "clean-one", path });
    expect(existsSync(path)).toBe(false);
  });

  test("refuses a dirty galley and leaves it exactly in place", async () => {
    const root = scratchDir();
    const repo = join(root, "repo");
    initRepo(repo);
    writeFileSync(join(repo, "a.txt"), "one\n");
    commit(repo, "first");
    await captureOutput(() => run(["pull", "dirty-one", "--repo", repo]));
    const path = join(repo, ".worktrees", "dirty-one");
    writeFileSync(join(path, "scratch.txt"), "uncommitted\n");

    const { code, out } = await captureOutput(() => run(["strike", "dirty-one", "--repo", repo, "--json"]));
    expect(code).toBe(1);
    const result = JSON.parse(out) as Record<string, unknown>;
    expect(result["struck"]).toBe(false);
    expect(result["reason"]).toBe("dirty");
    expect(existsSync(path)).toBe(true);
    expect(existsSync(join(path, "scratch.txt"))).toBe(true);
  });

  test("reports an unknown galley name as a failure without touching anything", async () => {
    const root = scratchDir();
    const repo = join(root, "repo");
    initRepo(repo);
    writeFileSync(join(repo, "a.txt"), "one\n");
    commit(repo, "first");

    const { code, err } = await captureOutput(() => run(["strike", "does-not-exist", "--repo", repo]));
    expect(code).toBe(1);
    expect(err).toContain("no galley named");
  });
});

describe("fleet galley prune", () => {
  test("reports a stale galley without removing its administrative record or a live one", async () => {
    const root = scratchDir();
    const repo = join(root, "repo");
    initRepo(repo);
    writeFileSync(join(repo, "a.txt"), "one\n");
    commit(repo, "first");
    await captureOutput(() => run(["pull", "to-vanish", "--repo", repo]));
    const vanishedPath = join(repo, ".worktrees", "to-vanish");
    rmSync(vanishedPath, { recursive: true, force: true });

    const before = gitOk(repo, "worktree", "list", "--porcelain");
    expect(before).toContain(vanishedPath);

    const { code, out } = await captureOutput(() => run(["prune", "--repo", repo, "--json"]));
    expect(code).toBe(0);
    const result = JSON.parse(out) as { readonly wouldPrune: readonly string[] };
    expect(result.wouldPrune.length).toBeGreaterThan(0);

    const after = gitOk(repo, "worktree", "list", "--porcelain");
    expect(after).toContain(vanishedPath); // a report, never a mutation
  });

  test("reports nothing to prune over a repository with only live galleys", async () => {
    const root = scratchDir();
    const repo = join(root, "repo");
    initRepo(repo);
    writeFileSync(join(repo, "a.txt"), "one\n");
    commit(repo, "first");

    const { code, out } = await captureOutput(() => run(["prune", "--repo", repo]));
    expect(code).toBe(0);
    expect(out).toContain("nothing to prune");
  });
});

describe("fleet galley usage", () => {
  test("--help prints usage and exits 0", async () => {
    const { code, out } = await captureOutput(() => run(["--help"]));
    expect(code).toBe(0);
    expect(out).toContain("fleet galley");
  });

  test("no subcommand exits 2", async () => {
    const { code } = await captureOutput(() => run([]));
    expect(code).toBe(2);
  });

  test("an unknown subcommand exits 2", async () => {
    const root = scratchDir();
    const repo = join(root, "repo");
    initRepo(repo);
    commit(repo, "first");
    const { code, err } = await captureOutput(() => run(["nonsense", "--repo", repo]));
    expect(code).toBe(2);
    expect(err).toContain("unknown subcommand");
  });
});
