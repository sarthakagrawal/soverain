import { describe, expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { goodwillDigest } from "@soverain/goodwill-core";
import { createDecisionRelocationReport, protectedCandidateBinding, protectedRelocationBinding, validateDecisionRelocationReport } from "../src/goodwill/candidate.ts";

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
    writeFileSync(join(root, "outside.ts"), "original\n");
    git(root, "add", "source.ts", "outside.ts");
    git(root, "-c", "user.name=Test", "-c", "user.email=test@example.invalid", "commit", "-m", "base");
    const baseCommit = git(root, "rev-parse", "HEAD");
    writeFileSync(join(root, "destination.ts"), "one\nchanged\nthree\nnew\n");
    writeFileSync(join(root, "outside.ts"), "changed outside the candidate\n");
    const exactPaths = ["source.ts", "destination.ts"];
    const report = createDecisionRelocationReport(root, baseCommit, exactPaths, [{ from: "source.ts", to: "destination.ts" }]);
    expect(report.relocatedLines).toBe(2);
    expect(report.novelChangedLines).toBe(3);
    expect(report.entries[0]!.sourceModifiedLines).toEqual([2]);
    expect(report.entries[0]!.destinationModifiedLines).toEqual([2, 4]);
    expect(validateDecisionRelocationReport(report)).toEqual(report);
    const local = join(root, "fleet/.local/protected-changes/fixture"); mkdirSync(local, { recursive: true });
    writeFileSync(join(local, "relocation.json"), `${JSON.stringify(report, null, 2)}\n`);
    expect(protectedRelocationBinding(root, "fixture")?.reportDigest).toBe(report.reportDigest);
    const forgedBody = { schema: "fleet-decision-relocation@1" as const, baseCommit, exactPaths, entries: [], relocatedLines: 999, novelChangedLines: 0 };
    writeFileSync(join(local, "relocation.json"), `${JSON.stringify({ ...forgedBody, reportDigest: goodwillDigest(forgedBody) }, null, 2)}\n`);
    expect(protectedRelocationBinding(root, "fixture")).toBeNull();
  });

  test("uses the protected controller's normalized manifest digest", () => {
    const root = mkdtempSync(join(tmpdir(), "goodwill-manifest-")); const changeId = "fixture";
    const directory = join(root, "fleet/protected-changes", changeId); mkdirSync(directory, { recursive: true });
    const manifest = { schema: "protected-change-manifest@1", repository: { baseCommit: "a".repeat(40) }, candidateDigest: "b".repeat(64) };
    const bytes = `${JSON.stringify(manifest, null, 2)}\n`; writeFileSync(join(directory, "manifest.json"), bytes);
    expect(protectedCandidateBinding(root, changeId)).toEqual({ baseCommit: "a".repeat(40), candidateDigest: "b".repeat(64), manifestDigest: createHash("sha256").update(bytes).digest("hex") });
  });
});
