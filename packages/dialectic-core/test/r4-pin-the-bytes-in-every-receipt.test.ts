import { describe, expect, test } from "bun:test";
import { chmodSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";

import { candidateProse, parseCandidate, renderCandidate } from "../src/candidate.ts";
import { renderReceipt, separationReceipt } from "../src/separation.ts";
import { verifyRun } from "../src/verification.ts";

// Landed form of r4's staged test (dialectic/engineering/r4-pin-the-bytes-in-every-receipt/…/r4-pin-the-bytes-in-every-receipt.test.staged.ts,
// landed by the x63 verb): the staged copy overlaid its modules and two patches onto copies of the package and of stage.ts; the
// landed test runs ../src/cli.ts directly, copies the LANDED dialectic/prompts/stage.ts into its fixture (its REPO constant
// rewritten to the fixture), and keeps its fixtures under the system tmpdir. The staged copy's last test (both patches apply
// to their current files) is gone: the patches are applied.
const REPOSITORY_ROOT = resolve(import.meta.dir, "../../..");
const CLI = resolve(import.meta.dir, "../src/cli.ts");
const SCRATCH_ROOT = mkdtempSync(join(tmpdir(), "r4-pinned-receipts-"));

function scratch(name: string): string {
  const path = join(SCRATCH_ROOT, name);
  rmSync(path, { recursive: true, force: true });
  mkdirSync(path, { recursive: true });
  return path;
}

function git(root: string, args: readonly string[]): string {
  const result = spawnSync("git", args, { cwd: root, encoding: "utf8" });
  if (result.status !== 0) throw new Error(`git ${args.join(" ")} failed: ${String(result.stderr ?? "")}`);
  return String(result.stdout ?? "").trim();
}

function repository(name: string): string {
  const root = scratch(name);
  git(root, ["init", "--quiet", "-b", "main"]);
  git(root, ["config", "user.email", "test@example.invalid"]);
  git(root, ["config", "user.name", "Dialectic Test"]);
  writeFileSync(join(root, "seed.txt"), "seed\n", "utf8");
  git(root, ["add", "seed.txt"]);
  git(root, ["commit", "--quiet", "-m", "seed"]);
  return root;
}

function commitFile(root: string, path: string, body: string, message: string): string {
  mkdirSync(dirname(join(root, path)), { recursive: true });
  writeFileSync(join(root, path), body, "utf8");
  git(root, ["add", "--", path]);
  git(root, ["commit", "--quiet", "-m", message]);
  return git(root, ["rev-parse", "HEAD"]);
}

function separationInput(root: string): { readonly root: string; readonly base: string; readonly tipA: string; readonly tipB: string; readonly rendered: string } {
  const base = git(root, ["rev-parse", "HEAD"]);
  git(root, ["branch", "dd/test-build-a"]);
  git(root, ["branch", "dd/test-build-b"]);
  git(root, ["checkout", "--quiet", "dd/test-build-a"]);
  const tipA = commitFile(root, "build-a.txt", "a\n", "build a");
  git(root, ["checkout", "--quiet", "dd/test-build-b"]);
  const tipB = commitFile(root, "build-b.txt", "b\n", "build b");
  git(root, ["checkout", "--quiet", "main"]);
  const worktreeA = join(root, "worktree-a");
  const worktreeB = join(root, "worktree-b");
  mkdirSync(worktreeA, { recursive: true });
  mkdirSync(worktreeB, { recursive: true });
  const record = (principal: string, policy: string) => `#!renown/1.1\n{<record: build\nagent: ${principal}\ngrounding: {"policyDigest":"${policy}","planDigest":"plan-${principal}","enforcement":"advisory"}\n^build>}\n`;
  const recordA = join(worktreeA, "build-record.rn");
  const recordB = join(worktreeB, "build-record.rn");
  writeFileSync(recordA, record("builder-a", "policy-a"), "utf8");
  writeFileSync(recordB, record("builder-b", "policy-b"), "utf8");
  const receipt = separationReceipt({
    repo: root,
    run: "test",
    base: base.slice(0, 7),
    branchA: "dd/test-build-a",
    branchB: "dd/test-build-b",
    worktreeA,
    worktreeB,
    recordA,
    recordB,
  });
  return { root, base, tipA, tipB, rendered: renderReceipt(receipt) };
}

function runCli(args: readonly string[]): { readonly status: number | null; readonly stdout: string; readonly stderr: string } {
  const result = spawnSync(process.execPath, ["run", CLI, ...args], { cwd: REPOSITORY_ROOT, encoding: "utf8" });
  return { status: result.status, stdout: result.stdout, stderr: result.stderr };
}

function verificationFixture(): { readonly root: string; readonly run: string; readonly base: string; readonly candidate: string; readonly receiptPath: string; readonly candidatePath: string } {
  const root = repository("verified-repository");
  const base = git(root, ["rev-parse", "HEAD"]);
  git(root, ["branch", "dd/verified-build-a"]);
  git(root, ["branch", "dd/verified-build-b"]);
  git(root, ["checkout", "--quiet", "dd/verified-build-a"]);
  const tipA = commitFile(root, "a.txt", "a\n", "a");
  git(root, ["checkout", "--quiet", "dd/verified-build-b"]);
  const tipB = commitFile(root, "b.txt", "b\n", "b");
  git(root, ["checkout", "--quiet", "main"]);
  const candidate = commitFile(root, "artifact.txt", "candidate\n", "candidate");
  git(root, ["branch", "integration", candidate]);
  const run = "verified-run";
  const receiptPath = join(root, "dialectic/receipts", run, "separation.rn");
  const candidatePath = join(root, "dialectic/synthesis", run, "candidate.txt");
  mkdirSync(dirname(receiptPath), { recursive: true });
  mkdirSync(dirname(candidatePath), { recursive: true });
  writeFileSync(receiptPath, `#!renown/1.1\n{<record: separation-receipt\nschema: soverain/dialectic-separation-receipt@1\nrun: ${run}\nbase: ${base.slice(0, 7)}\nbase-sha: ${base}\nbranch-a: dd/verified-build-a\nbranch-b: dd/verified-build-b\ntip-a: ${tipA}\ntip-b: ${tipB}\n^separation-receipt>}\n`, "utf8");
  writeFileSync(candidatePath, renderCandidate({ schema: "soverain/dialectic-candidate@1", run, branch: "dd/verified-run-synthesis", base, sha: candidate }, "Frozen artifact."), "utf8");
  return { root, run, base, candidate, receiptPath, candidatePath };
}

function stageRetryFixture(): { readonly root: string; readonly run: string; readonly stagePath: string; readonly candidate: string; readonly worktree: string; readonly candidatePath: string; readonly relative: string; readonly expected: string; readonly counter: string } {
  const root = scratch("stage-retry-repository");
  git(root, ["init", "--quiet", "-b", "main"]);
  git(root, ["config", "user.email", "test@example.invalid"]);
  git(root, ["config", "user.name", "Dialectic Test"]);
  const run = "stage-retry";
  const stageDirectory = join(root, "dialectic/prompts");
  const candidateDirectory = join(root, "packages/dialectic-core/src");
  const synthesisDirectory = join(root, "dialectic/synthesis", run);
  mkdirSync(stageDirectory, { recursive: true });
  mkdirSync(candidateDirectory, { recursive: true });
  mkdirSync(synthesisDirectory, { recursive: true });
  const stagePath = join(stageDirectory, "stage.ts");
  const stageSource = readFileSync(join(REPOSITORY_ROOT, "dialectic/prompts/stage.ts"), "utf8");
  const patched = stageSource.replace("const REPO = \"/Users/atlantic-01/dev/soverain2\";", `const REPO = ${JSON.stringify(root)};`);
  if (patched === stageSource) throw new Error("stage.ts no longer carries the REPO constant this fixture rewrites");
  writeFileSync(stagePath, patched, "utf8");
  cpSync(join(REPOSITORY_ROOT, "packages/dialectic-core/src/candidate.ts"), join(candidateDirectory, "candidate.ts"));
  writeFileSync(join(stageDirectory, "render.ts"), "process.exit(0);\n", "utf8");
  writeFileSync(join(synthesisDirectory, "synthesis.rn"), `#!renown/1.1\n{<record: synthesis\nbranch: dd/${run}-synthesis\nbase: main\n^synthesis>}\n`, "utf8");
  git(root, ["add", "."]);
  git(root, ["commit", "--quiet", "-m", "seed"]);
  const candidate = git(root, ["rev-parse", "HEAD"]);
  const counter = join(root, "pre-commit-count");
  const hook = join(root, ".git/hooks/pre-commit");
  writeFileSync(hook, `#!/bin/sh\ncounter=${JSON.stringify(counter)}\nif test -f "$counter"; then\n  count=$(<"$counter")\nelse\n  count=0\nfi\ncount=$((count + 1))\nprintf '%s\\n' "$count" > "$counter"\nif test "$count" -eq 1; then\n  exit 1\nfi\nexit 0\n`, "utf8");
  chmodSync(hook, 0o755);
  const worktree = join(root, ".worktrees", `dd-${run}-approval`);
  const relative = `dialectic/synthesis/${run}/candidate.txt`;
  const candidatePath = join(worktree, relative);
  const expected = renderCandidate({ schema: "soverain/dialectic-candidate@1", run, branch: `dd/${run}-synthesis`, base: "main", sha: candidate });
  return { root, run, stagePath, candidate, worktree, candidatePath, relative, expected, counter };
}

function runStageApproval(fixture: ReturnType<typeof stageRetryFixture>): { readonly status: number | null; readonly stdout: string; readonly stderr: string } {
  const result = spawnSync(process.execPath, ["run", fixture.stagePath, "approval", fixture.run, "tester", fixture.candidate], { cwd: fixture.root, encoding: "utf8" });
  return { status: result.status, stdout: result.stdout, stderr: result.stderr };
}

describe("r4 pinned separation", () => {
  test("resolves full commit ids and preserves the old moving fields", () => {
    const fixture = separationInput(repository("separation-repository"));
    try {
      expect(fixture.rendered).toContain(`base: ${fixture.base.slice(0, 7)}`);
      expect(fixture.rendered).toContain("branch-a: dd/test-build-a");
      expect(fixture.rendered).toContain("branch-b: dd/test-build-b");
      expect(fixture.rendered).toContain(`base-sha: ${fixture.base}`);
      expect(fixture.rendered).toContain(`tip-a: ${fixture.tipA}`);
      expect(fixture.rendered).toContain(`tip-b: ${fixture.tipB}`);
      expect(fixture.rendered).not.toContain(`base-sha: ${fixture.base.slice(0, 7)}\n`);
    } finally {
      rmSync(fixture.root, { recursive: true, force: true });
    }
  });

  test("writes one canonical candidate record and leaves freeze prose below it", () => {
    const sha = "a".repeat(40);
    const source = renderCandidate({ schema: "soverain/dialectic-candidate@1", run: "run", branch: "dd/run-synthesis", base: "base", sha }, "Frozen prose.");
    expect(source.startsWith("#!renown/1.1\n\n{<record: candidate\n")).toBe(true);
    expect(parseCandidate(source)).toEqual({ schema: "soverain/dialectic-candidate@1", run: "run", branch: "dd/run-synthesis", base: "base", sha });
    expect(candidateProse(source)).toBe("Frozen prose.");
    expect(parseCandidate(`sha: ${sha}\n\nlegacy prose\n`)).toBeNull();
  });

  test("verified reads only pinned fields, checks objects, and checks candidate ancestry", () => {
    const fixture = verificationFixture();
    try {
      const direct = verifyRun(fixture.root, fixture.run, "integration");
      expect(direct.ok).toBe(true);
      expect(direct.pins).toEqual({ baseSha: fixture.base, tipA: direct.pins.tipA, tipB: direct.pins.tipB, candidateSha: fixture.candidate });
      expect(direct.objects.every((object) => object.exists)).toBe(true);
      expect(direct.candidateAncestor).toBe(true);

      const accepted = runCli(["verified", fixture.run, "--repo", fixture.root, "--integration", "integration", "--json"]);
      expect(accepted.status, accepted.stderr).toBe(0);
      expect(JSON.parse(accepted.stdout)).toMatchObject({ ok: true, run: fixture.run, candidateAncestor: true });

      const receipt = readFileSync(fixture.receiptPath, "utf8");
      writeFileSync(fixture.receiptPath, receipt.replace(/^base-sha: .*\n/mu, ""), "utf8");
      const unpinned = runCli(["verified", fixture.run, "--repo", fixture.root, "--integration", "integration", "--json"]);
      expect(unpinned.status, unpinned.stderr).toBe(1);
      expect(JSON.parse(unpinned.stdout)).toMatchObject({ ok: false, pins: { baseSha: null } });
      expect(JSON.parse(unpinned.stdout).reasons.join(" ")).toContain("base-sha");
      writeFileSync(fixture.receiptPath, receipt, "utf8");

      const candidate = readFileSync(fixture.candidatePath, "utf8");
      writeFileSync(fixture.candidatePath, renderCandidate({ schema: "soverain/dialectic-candidate@1", run: fixture.run, branch: "dd/verified-run-synthesis", base: fixture.base, sha: "b".repeat(40) }), "utf8");
      const wrongCandidate = runCli(["verified", fixture.run, "--repo", fixture.root, "--integration", "integration", "--json"]);
      expect(wrongCandidate.status, wrongCandidate.stderr).toBe(1);
      expect(JSON.parse(wrongCandidate.stdout).ok).toBe(false);
      writeFileSync(fixture.candidatePath, candidate, "utf8");

      const usage = runCli(["verified", "--json"]);
      expect(usage.status).toBe(2);
    } finally {
      rmSync(fixture.root, { recursive: true, force: true });
    }
  });

  test("approval retry reads the committed candidate after a failed naming commit", () => {
    const fixture = stageRetryFixture();
    try {
      const first = runStageApproval(fixture);
      expect(first.status, first.stderr).toBe(1);
      expect(existsSync(fixture.candidatePath)).toBe(true);
      const missing = spawnSync("git", ["show", `HEAD:${fixture.relative}`], { cwd: fixture.worktree, encoding: "utf8" });
      expect(missing.status).not.toBe(0);
      expect(git(fixture.worktree, ["rev-parse", "HEAD"])).toBe(fixture.candidate);

      const retry = runStageApproval(fixture);
      expect(retry.status, retry.stderr).toBe(0);
      const committed = spawnSync("git", ["show", `HEAD:${fixture.relative}`], { cwd: fixture.worktree, encoding: "utf8" });
      expect(committed.status, String(committed.stderr ?? "")).toBe(0);
      expect(committed.stdout).toBe(fixture.expected);
      expect(parseCandidate(committed.stdout)).toEqual({ schema: "soverain/dialectic-candidate@1", run: fixture.run, branch: `dd/${fixture.run}-synthesis`, base: "main", sha: fixture.candidate });
      expect(git(fixture.worktree, ["rev-parse", "HEAD"])).not.toBe(fixture.candidate);
      expect(readFileSync(fixture.counter, "utf8")).toBe("2\n");
    } finally {
      spawnSync("git", ["worktree", "remove", "--force", fixture.worktree], { cwd: fixture.root, encoding: "utf8" });
      rmSync(fixture.root, { recursive: true, force: true });
    }
  });
});
