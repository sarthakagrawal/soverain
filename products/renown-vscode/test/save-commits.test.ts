import { describe, expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { FileShelf, history, resolveTrackedDesk } from "@soverain/writ-core";

const { commitSaveQueueItem, computeSaveBatchId, SaveCommitManager, structuralSaveSummary } = await import("../src/save-commits.js");
const { createReknownPackage, projectionForPackage, saveReknownProjection } = await import("../src/rnd-package.js");

function git(root: string, ...args: string[]): string {
  const outcome = spawnSync("git", ["-C", root, ...args], { encoding: "utf8" });
  if (outcome.status !== 0) throw new Error(String(outcome.stderr));
  return String(outcome.stdout).trim();
}

const sha = (value: string): string => createHash("sha256").update(value).digest("hex");

describe("deterministic save history", () => {
  test("batch ids are order-independent and content-sensitive", () => {
    const a = { repositoryBaseline: "abc", path: "b.rn", beforeSha256: "1", savedSha256: "2" };
    const b = { repositoryBaseline: "abc", path: "a.rn", beforeSha256: "3", savedSha256: "4" };
    expect(computeSaveBatchId([a, b])).toBe(computeSaveBatchId([b, a]));
    expect(computeSaveBatchId([a, b])).not.toBe(computeSaveBatchId([a, { ...b, savedSha256: "5" }]));
  });

  test("summaries report only factual structural, rag, and pin changes", () => {
    const before = "{<One. ^topic>}\n";
    const after = "{<One revised. ^topic(def-v2)>}\n{<Two.>}\n";
    const summary = structuralSaveSummary(before, after, "notes.rn").join("\n");
    expect(summary).toContain("Rewrote");
    expect(summary).toContain("Added");
    expect(summary).toContain("Explicit definition pins: 0 → 1");
    expect(summary).not.toContain("intent");
  });

  test("large structural summaries cap at twelve bullets and state omitted excerpts", () => {
    const before = Array.from({ length: 20 }, (_, index) => `{<Before ${String(index)}.>}\n`).join("");
    const after = Array.from({ length: 20 }, (_, index) => `{<After ${String(index)}.>}\n`).join("");
    const summary = structuralSaveSummary(before, after, "large.rn");
    expect(summary.length).toBeLessThanOrEqual(12);
    expect(summary.at(-1)).toContain("omitted");
  });

  test("one queued snapshot is kept by writ without moving Git or touching unrelated staging", () => {
    const root = mkdtempSync(join(tmpdir(), "renown-save-v4-"));
    git(root, "init", "-q");
    git(root, "config", "user.name", "Human Author");
    git(root, "config", "user.email", "human@example.test");
    const before = "{<Before.>}\n";
    const after = "{<After.>}\n";
    writeFileSync(join(root, "renown-registry.json"), '{"schemaVersion":"renown/registry@2","dimensions":{},"tags":{}}\n');
    writeFileSync(join(root, "notes.rn"), before);
    writeFileSync(join(root, "unrelated.txt"), "base\n");
    git(root, "add", ".");
    git(root, "commit", "-qm", "baseline");
    const baseline = git(root, "rev-parse", "HEAD");
    writeFileSync(join(root, "notes.rn"), after);
    writeFileSync(join(root, "unrelated.txt"), "staged\n");
    git(root, "add", "unrelated.txt");
    mkdirSync(join(root, ".git", "renown", "save-queue", "batch"), { recursive: true });
    const shelf = new FileShelf({ root: mkdtempSync(join(tmpdir(), "renown-save-shelf-")) });
    const result = commitSaveQueueItem({
      schema: "renown-save-queue/1",
      corpusRoot: root,
      repositoryRoot: root,
      repositoryBaseline: baseline,
      path: "notes.rn",
      beforeSha256: sha(before),
      savedSha256: sha(after),
      snapshotBase64: Buffer.from(after).toString("base64"),
      batchId: "batch",
      batchIndex: 1,
      batchSize: 1,
      saveReason: "manual",
      registryDigest: "test",
      metadata: {},
      validators: [],
      queuedAt: new Date(0).toISOString(),
    }, shelf);
    expect(result.ok).toBe(true);
    expect(git(root, "diff", "--cached", "--name-only")).toBe("unrelated.txt");
    expect(git(root, "rev-parse", "HEAD")).toBe(baseline);
    const desk = resolveTrackedDesk(shelf, root);
    expect(desk).not.toBeNull();
    expect(history(shelf, desk!)[0]?.files.map((file) => file.path)).toEqual(["notes.rn"]);
    expect(history(shelf, desk!)[0]?.message).toContain("renown-save/1");
  });

  test("a v2 document save commits manifest, index, and changed visible heads atomically", () => {
    const root = mkdtempSync(join(tmpdir(), "renown-package-save-v4-"));
    git(root, "init", "-q");
    git(root, "config", "user.name", "Human Author");
    git(root, "config", "user.email", "human@example.test");
    writeFileSync(join(root, "renown-registry.json"), '{"schemaVersion":"renown/registry@2","dimensions":{},"tags":{}}\n');
    writeFileSync(join(root, "unrelated.txt"), "base\n");
    const ids = [
      "11111111-1111-4111-8111-111111111111", "22222222-2222-4222-8222-222222222222",
      "33333333-3333-4333-8333-333333333333", "44444444-4444-4444-8444-444444444444",
      "55555555-5555-4555-8555-555555555555",
    ];
    let at = 0;
    const packageRoot = join(root, "notes.rnd");
    const created = createReknownPackage(packageRoot, "Notes", ["{<First.>}\n", "{<Second.>}\n"], () => ids[at++]!);
    if (!created.ok) throw new Error(created.message);
    git(root, "add", ".");
    git(root, "commit", "-qm", "baseline");
    writeFileSync(join(root, "unrelated.txt"), "staged\n");
    git(root, "add", "unrelated.txt");
    const projection = projectionForPackage(created.value);
    const saved = saveReknownProjection(packageRoot, projection.text.replace("First.", "First revised."), () => ids[at++]!);
    if (!saved.ok) throw new Error(saved.message);
    expect(saved.value.changedMembers).toHaveLength(1);
    expect(saved.value.generationMembers).toHaveLength(2);

    const shelf = new FileShelf({ root: mkdtempSync(join(tmpdir(), "renown-package-save-shelf-")) });
    const manager = new SaveCommitManager({ enabled: true, includeAutoSaves: true, metadata: {}, validators: [] }, () => root, () => undefined, shelf);
    manager.capturePackage(packageRoot, saved.value);
    expect(manager.pendingCount).toBe(1);
    const results = manager.flush();
    expect(results).toHaveLength(1);
    expect(results.every((result) => result.ok)).toBe(true);
    expect(new Set(results.map((result) => result.item.batchId)).size).toBe(1);
    expect(results.at(-1)?.item.saveReason).toBe("rnd-activation");
    expect(git(root, "diff", "--cached", "--name-only")).toBe("unrelated.txt");
    const desk = resolveTrackedDesk(shelf, results[0]!.item.repositoryRoot);
    expect(desk).not.toBeNull();
    const kept = history(shelf, desk!)[0]?.files.map((file) => file.path) ?? [];
    expect(kept).toContain("notes.rnd");
    expect(kept).toContain(".renown/sequences.json");
    expect(kept.filter((path) => path.startsWith("notes.rnd.parts/") && path.endsWith(".rn"))).toHaveLength(1);
  });
});
