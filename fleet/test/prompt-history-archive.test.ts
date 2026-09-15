import { afterEach, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import {
  readCurrentPromptHistory,
  verifyPromptArchiveBinding,
  type PromptArchiveBinding,
  type PromptCorrectionClaim,
} from "./support/prompt-history-archive.ts";

const roots: string[] = [];

afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

function git(root: string, ...args: string[]): string {
  const result = spawnSync("git", ["--no-replace-objects", "--literal-pathspecs", "-C", root, ...args], {
    encoding: "utf8",
    env: { ...process.env, GIT_OPTIONAL_LOCKS: "0" },
  });
  if (result.status !== 0) throw new Error(`git ${args.join(" ")} failed: ${result.stderr || result.stdout}`);
  return result.stdout.trim();
}

function commit(root: string, message: string): string {
  git(root, "add", "-A");
  git(root, "commit", "-q", "-m", message);
  return git(root, "rev-parse", "HEAD");
}

interface Fixture {
  readonly root: string;
  readonly binding: PromptArchiveBinding;
  readonly correction: PromptCorrectionClaim;
}

function archiveFixture(): Fixture {
  const root = mkdtempSync(join(tmpdir(), "prompt-history-archive-"));
  roots.push(root);
  git(root, "init", "-q", "--initial-branch=archive-source");
  git(root, "config", "user.name", "Prompt Archive Test");
  git(root, "config", "user.email", "prompt-archive@example.invalid");

  const initialPath = "prompts/original-name.md";
  const targetPath = "prompts/captured.md";
  const correctionPath = "prompts/captured-correction-2026-09-13.md";
  const originalBody = `${"captured line\n".repeat(80)}original ending\n`;
  const divergentBody = `${"captured line\n".repeat(80)}divergent ending\n`;
  mkdirSync(join(root, "prompts"), { recursive: true });
  writeFileSync(join(root, initialPath), originalBody, "utf8");
  const captureCommit = commit(root, "fixture: capture original prompt");
  const originalBlob = git(root, "rev-parse", `HEAD:${initialPath}`);

  git(root, "mv", initialPath, targetPath);
  writeFileSync(join(root, targetPath), divergentBody, "utf8");
  const divergenceCommit = commit(root, "fixture: rename and rewrite prompt");
  const divergentBlob = git(root, "rev-parse", `HEAD:${targetPath}`);

  writeFileSync(join(root, targetPath), originalBody, "utf8");
  const restorationCommit = commit(root, "fixture: restore original prompt");
  const archiveCommit = restorationCommit;
  const archiveRef = "refs/tags/archive-fixture";
  git(root, "update-ref", archiveRef, archiveCommit);

  git(root, "switch", "-q", "--orphan", "canonical-fixture");
  mkdirSync(join(root, "prompts"), { recursive: true });
  writeFileSync(join(root, targetPath), originalBody, "utf8");
  writeFileSync(join(root, correctionPath), divergentBody, "utf8");
  commit(root, "fixture: reconstructed canonical prompt");

  return {
    root,
    binding: {
      archiveRef,
      archiveCommit,
      initialPath,
      targetPath,
      correctionPath,
      originalBlob,
      divergentBlob,
      captureCommit,
      divergenceCommit,
      restorationCommit,
    },
    correction: { path: correctionPath, target: targetPath, originalBlob, divergentBlob, body: divergentBody },
  };
}

describe("prompt history archive provenance", () => {
  test("accepts exact archived rewrite behind reconstructed history", () => {
    const fixture = archiveFixture();
    const current = readCurrentPromptHistory(fixture.root, fixture.binding.targetPath);
    expect(current).toEqual({
      original: fixture.binding.originalBlob,
      current: fixture.binding.originalBlob,
      blobs: [fixture.binding.originalBlob],
    });
    const result = verifyPromptArchiveBinding(fixture.root, fixture.binding, fixture.correction);
    expect(result.ok).toBeTrue();
    if (result.ok) {
      expect(result.evidence.transitions.map((entry) => entry.commit)).toEqual([
        fixture.binding.restorationCommit,
        fixture.binding.divergenceCommit,
        fixture.binding.captureCommit,
      ]);
      expect(result.evidence.divergentSize).toBe(Buffer.byteLength(fixture.correction.body));
    }
  });

  test("retains ordinary single-blob and rewritten history", () => {
    const root = mkdtempSync(join(tmpdir(), "prompt-history-ordinary-"));
    roots.push(root);
    git(root, "init", "-q", "--initial-branch=main");
    git(root, "config", "user.name", "Prompt Archive Test");
    git(root, "config", "user.email", "prompt-archive@example.invalid");
    mkdirSync(join(root, "prompts"), { recursive: true });
    const path = "prompts/ordinary.md";
    writeFileSync(join(root, path), "first capture\n", "utf8");
    commit(root, "fixture: capture ordinary prompt");
    const first = readCurrentPromptHistory(root, path);
    expect(first.blobs).toEqual([first.original]);
    expect(first.current).toBe(first.original);
    writeFileSync(join(root, path), "rewritten capture\n", "utf8");
    commit(root, "fixture: rewrite ordinary prompt");
    const rewritten = readCurrentPromptHistory(root, path);
    expect(rewritten.blobs).toHaveLength(2);
    expect(rewritten.current).not.toBe(rewritten.original);
  });

  test("rejects unrelated correction and target paths", () => {
    const fixture = archiveFixture();
    const wrongCorrection = { ...fixture.correction, path: "prompts/unrelated-correction-2026-09-13.md" };
    expect(verifyPromptArchiveBinding(fixture.root, fixture.binding, wrongCorrection)).toEqual({
      ok: false,
      error: "correction path prompts/unrelated-correction-2026-09-13.md has no approved archive binding",
    });
    const wrongTarget = { ...fixture.correction, target: "prompts/unrelated.md" };
    const result = verifyPromptArchiveBinding(fixture.root, fixture.binding, wrongTarget);
    expect(result.ok).toBeFalse();
    if (!result.ok) expect(result.error).toContain("correction target does not match");
  });

  test("fails actionably when the exact archive ref is unavailable", () => {
    const fixture = archiveFixture();
    const unavailable = { ...fixture.binding, archiveCommit: "f".repeat(40) };
    const unavailableResult = verifyPromptArchiveBinding(fixture.root, unavailable, fixture.correction);
    expect(unavailableResult.ok).toBeFalse();
    if (!unavailableResult.ok) expect(unavailableResult.error).toBe(`archive commit unavailable: restore ${unavailable.archiveCommit} with ${unavailable.archiveRef}`);
    git(fixture.root, "update-ref", "-d", fixture.binding.archiveRef);
    const result = verifyPromptArchiveBinding(fixture.root, fixture.binding, fixture.correction);
    expect(result.ok).toBeFalse();
    if (!result.ok) expect(result.error).toBe(`archive evidence unavailable: restore ${fixture.binding.archiveRef} at ${fixture.binding.archiveCommit}`);
  });

  test("rejects moved refs and mismatched archive transitions", () => {
    const fixture = archiveFixture();
    git(fixture.root, "update-ref", fixture.binding.archiveRef, fixture.binding.captureCommit);
    const moved = verifyPromptArchiveBinding(fixture.root, fixture.binding, fixture.correction);
    expect(moved.ok).toBeFalse();
    if (!moved.ok) expect(moved.error).toContain("resolves to");
    git(fixture.root, "update-ref", fixture.binding.archiveRef, fixture.binding.archiveCommit);
    const wrong = { ...fixture.binding, divergenceCommit: fixture.binding.captureCommit };
    const transitions = verifyPromptArchiveBinding(fixture.root, wrong, fixture.correction);
    expect(transitions.ok).toBeFalse();
    if (!transitions.ok) expect(transitions.error).toContain("exact capture, divergence, and restoration transitions");
  });

  test("rejects mismatched declarations and altered correction bytes", () => {
    const fixture = archiveFixture();
    const mismatched = { ...fixture.correction, divergentBlob: fixture.binding.originalBlob };
    const blobResult = verifyPromptArchiveBinding(fixture.root, fixture.binding, mismatched);
    expect(blobResult.ok).toBeFalse();
    if (!blobResult.ok) expect(blobResult.error).toContain("declared divergent blob does not match");
    const altered = { ...fixture.correction, body: `${fixture.correction.body}altered\n` };
    const bodyResult = verifyPromptArchiveBinding(fixture.root, fixture.binding, altered);
    expect(bodyResult.ok).toBeFalse();
    if (!bodyResult.ok) expect(bodyResult.error).toContain("preserved body does not equal divergent blob");
  });
});
