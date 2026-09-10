import { describe, expect, setDefaultTimeout, test } from "bun:test";

// Landed 2026-09-10 from dialectic/engineering/x13-law-in-the-hook: the scratch repositories spawn bun and git, so the
// default five-second budget fails under load (the machine also runs the program's codex judges).
setDefaultTimeout(60_000);
import { spawnSync } from "node:child_process";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";

import { readStagedFiles, stagedPaths } from "../src/staged.ts";

// At the landed location (packages/dialectic-core/test/) three levels up is the repository root itself.
const STAGED_ROOT = resolve(import.meta.dir, "../../..");
const REPOSITORY_ROOT = STAGED_ROOT;

function git(root: string, args: readonly string[]): string {
  const result = spawnSync("git", [...args], { cwd: root, encoding: "utf8" });
  if (result.status !== 0) throw new Error(`git ${args.join(" ")} failed: ${String(result.stderr ?? "")}`);
  return String(result.stdout ?? "");
}

function repository(): string {
  const root = mkdtempSync(join(tmpdir(), "dialectic-staged-"));
  git(root, ["init", "--quiet"]);
  git(root, ["config", "user.email", "test@example.invalid"]);
  git(root, ["config", "user.name", "Dialectic Test"]);
  writeFileSync(join(root, "seed.txt"), "seed\n", "utf8");
  git(root, ["add", "seed.txt"]);
  git(root, ["commit", "--quiet", "-m", "seed"]);
  return root;
}

function renown(words: number): string {
  const body = Array.from({ length: words }, (_, index) => `w${index}`).join(" ");
  return `#!renown/1.1\n# sample\n\n{<${body}>}\n`;
}

function stage(root: string, path: string, source: string): void {
  const target = join(root, path);
  mkdirSync(dirname(target), { recursive: true });
  writeFileSync(target, source, "utf8");
  git(root, ["add", "--", path]);
}

function runtime(): string {
  // The overlay must live INSIDE the repository so the copied CLI resolves @soverain/renown-core through the
  // repository's node_modules; the staged copy of this test keeps the same location.
  const root = mkdtempSync(join(REPOSITORY_ROOT, "dialectic/engineering/x13-law-in-the-hook", "scratch-cli-"));
  cpSync(join(REPOSITORY_ROOT, "packages/dialectic-core/src"), join(root, "packages/dialectic-core/src"), { recursive: true });
  // Once the staged change has LANDED (the root applied it to packages/dialectic-core on 2026-09-10 after the third sol
  // review approved it), the repository's cli.ts already carries --staged and staged.ts sits beside it; the overlay then
  // exercises the landed CLI as it is. Before landing, the staged module and patch are laid over the copy as before.
  const alreadyLanded = readFileSync(join(REPOSITORY_ROOT, "packages/dialectic-core/src/cli.ts"), "utf8").includes("--staged");
  if (!alreadyLanded) {
    cpSync(join(STAGED_ROOT, "packages/dialectic-core/src/staged.ts"), join(root, "packages/dialectic-core/src/staged.ts"));
    const patch = join(root, "dialectic/engineering/x13-law-in-the-hook/packages/dialectic-core/src/cli.ts.patch");
    mkdirSync(dirname(patch), { recursive: true });
    cpSync(join(STAGED_ROOT, "packages/dialectic-core/src/cli.ts.patch"), patch);
    const applied = spawnSync("git", ["apply", "-p0", patch], { cwd: root, encoding: "utf8" });
    if (applied.status !== 0) throw new Error(`CLI patch failed: ${String(applied.stderr ?? "")}`);
  }
  return root;
}

function runUnits(root: string, runtimeRoot: string, args: readonly string[]) {
  return spawnSync(process.execPath, [join(runtimeRoot, "packages/dialectic-core/src/cli.ts"), "units", ...args], {
    cwd: root,
    encoding: "utf8",
  });
}

function withRepository(run: (root: string) => void): void {
  const root = repository();
  try {
    run(root);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

function withCli(run: (root: string, cli: string) => void): void {
  const root = repository();
  let cli: string | undefined;
  try {
    cli = runtime();
    run(root, cli);
  } finally {
    if (cli !== undefined) rmSync(cli, { recursive: true, force: true });
    rmSync(root, { recursive: true, force: true });
  }
}

describe("staged dialectic files", () => {
  test("filters non-deleted .rn paths under the three law roots", () => withRepository((root) => {
    stage(root, "rags/modified.rn", renown(1));
    stage(root, "souls/deleted.rn", "deleted\n".repeat(20));
    git(root, ["commit", "--quiet", "-m", "law roots"]);
    stage(root, "rags/modified.rn", renown(2));
    rmSync(join(root, "souls/deleted.rn"));
    git(root, ["add", "--", "souls/deleted.rn"]);
    const oddPath = "rags/line\nbreak\\name.rn";
    stage(root, oddPath, renown(6));
    stage(root, "rags/clean.rn", renown(3));
    stage(root, "souls/clean.rn", renown(4));
    stage(root, "dialectic/clean.rn", renown(5));
    stage(root, "notes/ignored.rn", renown(16));
    stage(root, "dialectic/prompts/rendered/ignored.md", "not renown\n");
    const paths = stagedPaths(root);
    expect(paths).toContain(oddPath);
    expect(paths.filter((path) => path !== oddPath)).toEqual(["dialectic/clean.rn", "rags/clean.rn", "rags/modified.rn", "souls/clean.rn"]);
  }));

  test("includes a renamed destination and reads its staged blob", () => withRepository((root) => {
    stage(root, "notes/too-wide.rn", renown(16));
    git(root, ["commit", "--quiet", "-m", "rename source"]);
    mkdirSync(join(root, "rags"), { recursive: true });
    git(root, ["mv", "notes/too-wide.rn", "rags/renamed-too-wide.rn"]);

    expect(git(root, ["diff", "--cached", "--name-status", "--find-renames=100%"]))
      .toContain("R100\tnotes/too-wide.rn\trags/renamed-too-wide.rn");
    expect(stagedPaths(root)).toEqual(["rags/renamed-too-wide.rn"]);
    expect(readStagedFiles(root)).toEqual([{ path: "rags/renamed-too-wide.rn", source: renown(16) }]);
  }));

  test("includes a type-changed path and reads its staged blob", () => withRepository((root) => {
    stage(root, "rags/type-changed.rn", renown(15));
    git(root, ["commit", "--quiet", "-m", "type-change source"]);
    const path = join(root, "rags/type-changed.rn");
    rmSync(path);
    symlinkSync(renown(16), path);
    git(root, ["add", "--", "rags/type-changed.rn"]);

    expect(git(root, ["diff", "--cached", "--name-status"]))
      .toContain("T\trags/type-changed.rn");
    expect(stagedPaths(root)).toEqual(["rags/type-changed.rn"]);
    expect(readStagedFiles(root)).toEqual([{ path: "rags/type-changed.rn", source: renown(16) }]);
  }));

  test("reads the staged blob, not later worktree bytes", () => withRepository((root) => {
    stage(root, "rags/clean.rn", renown(15));
    writeFileSync(join(root, "rags/clean.rn"), renown(16), "utf8");
    expect(readStagedFiles(root)).toEqual([{ path: "rags/clean.rn", source: renown(15) }]);
  }));
});

describe("units --staged", () => {
  test("returns zero with no selected staged files and with a clean selected file", () => withCli((root, cli) => {
    const empty = runUnits(root, cli, []);
    expect(empty.status).toBe(2);
    const cleanWithoutTarget = runUnits(root, cli, ["--staged"]);
    expect(cleanWithoutTarget.status).toBe(0);
    stage(root, "rags/clean.rn", renown(15));
    const clean = runUnits(root, cli, ["--staged"]);
    expect(clean.status).toBe(0);
    expect(clean.stdout).toContain("rags/clean.rn");
    expect(clean.stdout).not.toContain("OVER");
  }));

  test("returns one and prints the checker line for a DD001 staged blob", () => withCli((root, cli) => {
    stage(root, "dialectic/too-wide.rn", renown(16));
    const result = runUnits(root, cli, ["--staged"]);
    expect(result.status).toBe(1);
    expect(result.stdout).toContain("dialectic/too-wide.rn");
    expect(result.stdout).toContain("OVER");
    expect(result.stdout).toContain("L   4");
    expect(result.stdout).toContain("16 = 16w + 0r + 0s");
  }));

  test("returns one and prints the destination for a renamed DD001 blob", () => withCli((root, cli) => {
    stage(root, "notes/too-wide.rn", renown(16));
    git(root, ["commit", "--quiet", "-m", "rename source"]);
    mkdirSync(join(root, "rags"), { recursive: true });
    git(root, ["mv", "notes/too-wide.rn", "rags/renamed-too-wide.rn"]);

    const result = runUnits(root, cli, ["--staged"]);
    expect(result.status).toBe(1);
    expect(result.stdout).toContain("rags/renamed-too-wide.rn");
    expect(result.stdout).toContain("OVER");
    expect(result.stdout).toContain("16 = 16w + 0r + 0s");
  }));

  test("returns one and prints the line for a type-changed DD001 blob", () => withCli((root, cli) => {
    stage(root, "rags/type-changed.rn", renown(15));
    git(root, ["commit", "--quiet", "-m", "type-change source"]);
    const path = join(root, "rags/type-changed.rn");
    rmSync(path);
    symlinkSync(renown(16), path);
    git(root, ["add", "--", "rags/type-changed.rn"]);

    const result = runUnits(root, cli, ["--staged"]);
    expect(result.status).toBe(1);
    expect(result.stdout).toContain("rags/type-changed.rn");
    expect(result.stdout).toContain("OVER");
    expect(result.stdout).toContain("16 = 16w + 0r + 0s");
  }));

  test("returns two for a staged mode operand", () => withCli((root, cli) => {
    const result = runUnits(root, cli, ["--staged", "rags/other.rn"]);
    expect(result.status).toBe(2);
    expect(result.stderr).toContain("cannot be combined");
  }));
});
