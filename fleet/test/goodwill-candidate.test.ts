import { describe, expect, test } from "bun:test";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { createDecisionRelocationReport, validateDecisionRelocationReport } from "../src/goodwill/candidate.ts";

function git(root: string, ...args: string[]): string {
  const result = spawnSync("git", args, { cwd: root, encoding: "utf8" });
  if (result.status !== 0) throw new Error(result.stderr || result.stdout);
  return result.stdout.trim();
}

describe("Goodwill decision relocation evidence", () => {
  test("proves unchanged ranges and counts every modified line", () => {
    const root = mkdtempSync(join(tmpdir(), "goodwill-relocation-"));
    git(root, "init");
    writeFileSync(join(root, "source.ts"), "one\ntwo\nthree\n");
    git(root, "add", "source.ts");
    git(root, "-c", "user.name=Test", "-c", "user.email=test@example.invalid", "commit", "-m", "base");
    const baseCommit = git(root, "rev-parse", "HEAD");
    writeFileSync(join(root, "destination.ts"), "one\nchanged\nthree\nnew\n");
    const exactPaths = ["source.ts", "destination.ts"];
    const report = createDecisionRelocationReport(root, baseCommit, exactPaths, [{ from: "source.ts", to: "destination.ts" }]);
    expect(report.relocatedLines).toBe(2);
    expect(report.novelChangedLines).toBe(3);
    expect(report.entries[0]!.sourceModifiedLines).toEqual([2]);
    expect(report.entries[0]!.destinationModifiedLines).toEqual([2, 4]);
    expect(validateDecisionRelocationReport(report)).toEqual(report);
  });
});
