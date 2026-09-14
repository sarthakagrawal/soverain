import { describe, expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { isAncestor, renderReceipt, separationReceipt } from "../src/separation.ts";
import { countUnits } from "../src/units.ts";

/**
 * {<The base handed to the separation verb must be an ancestor of both build branches. Given a later commit
 * the verb once charged the builders with the orchestrator's own files (the dennett orchestrator of the
 * rag-hegelian-dialectic run, 2026-09-10); now the receipt records ancestry per branch and the reasons name the
 * base. ^invariant ^ancestry>}
 */
function git(root: string, args: readonly string[]): string {
  const result = spawnSync("git", ["-C", root, ...args], { encoding: "utf8" });
  if (result.status !== 0) throw new Error(`git ${args.join(" ")} failed: ${String(result.stderr ?? "")}`);
  return String(result.stdout ?? "").trim();
}

function commitFile(root: string, path: string, body: string, message: string): string {
  mkdirSync(join(root, path, ".."), { recursive: true });
  writeFileSync(join(root, path), body, "utf8");
  git(root, ["add", "--", path]);
  git(root, ["commit", "--quiet", "-m", message]);
  return git(root, ["rev-parse", "--short", "HEAD"]);
}

function fixture(): { root: string; base: string; later: string } {
  const root = mkdtempSync(join(tmpdir(), "dialectic-separation-"));
  git(root, ["init", "--quiet", "-b", "main"]);
  git(root, ["config", "user.email", "test@example.invalid"]);
  git(root, ["config", "user.name", "Dialectic Test"]);
  const base = commitFile(root, "seed.txt", "seed\n", "seed");
  git(root, ["branch", "dd/t-build-a"]);
  git(root, ["branch", "dd/t-build-b"]);
  git(root, ["checkout", "--quiet", "dd/t-build-a"]);
  commitFile(root, "dialectic/build-a/t/build-record.rn", "#!renown/1.1\n{<record: build\nagent: a\ngrounding: {\"policyDigest\":\"p1\",\"planDigest\":\"x\",\"enforcement\":\"advisory\"}\n^build>}\n", "a");
  git(root, ["checkout", "--quiet", "dd/t-build-b"]);
  commitFile(root, "dialectic/build-b/t/build-record.rn", "#!renown/1.1\n{<record: build\nagent: b\ngrounding: {\"policyDigest\":\"p2\",\"planDigest\":\"y\",\"enforcement\":\"advisory\"}\n^build>}\n", "b");
  git(root, ["checkout", "--quiet", "main"]);
  const later = commitFile(root, "orchestration.rn", "#!renown/1.1\n{<later>}\n", "the orchestrator's own later commit");
  return { root, base, later };
}

describe("separation base ancestry", () => {
  test("isAncestor answers true, false and null", () => {
    const { root, base, later } = fixture();
    try {
      expect(isAncestor(root, base, "dd/t-build-a")).toBe(true);
      expect(isAncestor(root, later, "dd/t-build-a")).toBe(false);
      expect(isAncestor(root, "no-such-ref", "dd/t-build-a")).toBeNull();
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  test("the true merge-base separates; a later commit is refused as a base and the reasons name it", () => {
    const { root, base, later } = fixture();
    try {
      const input = {
        repo: root,
        run: "t",
        branchA: "dd/t-build-a",
        branchB: "dd/t-build-b",
        worktreeA: root,
        worktreeB: join(root, "dialectic"),
        recordA: join(root, "dialectic/build-a/t/build-record.rn"),
        recordB: join(root, "dialectic/build-b/t/build-record.rn"),
      };
      // The records live on branches, not in the single working tree, so grounding reads fall back to the branch files below.
      git(root, ["checkout", "--quiet", "dd/t-build-a", "--", "dialectic/build-a/t/build-record.rn"]);
      git(root, ["checkout", "--quiet", "dd/t-build-b", "--", "dialectic/build-b/t/build-record.rn"]);
      const good = separationReceipt({ ...input, base });
      expect(good.baseIsAncestor).toEqual([true, true]);
      expect(good.reasons.filter((r) => r.includes("ancestor"))).toEqual([]);
      expect(good.touchedA).toEqual(["dialectic/build-a/t/build-record.rn"]);
      expect(good.touchedB).toEqual(["dialectic/build-b/t/build-record.rn"]);

      const bad = separationReceipt({ ...input, base: later });
      expect(bad.baseIsAncestor).toEqual([false, false]);
      expect(bad.ok).toBe(false);
      expect(bad.reasons).toContain(`base ${later} is not an ancestor of dd/t-build-a`);
      expect(bad.reasons).toContain(`base ${later} is not an ancestor of dd/t-build-b`);
      const rendered = renderReceipt(bad);
      expect(rendered).toContain("base-ancestor-a: NO");
      const out = countUnits(rendered, "receipt.rn");
      if ("error" in out) throw new Error(String(out.error));
      for (const c of out.counts.filter((c) => !c.isRecord)) expect(c.total).toBeLessThanOrEqual(15);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});
