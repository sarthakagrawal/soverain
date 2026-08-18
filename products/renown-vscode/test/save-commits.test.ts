import { describe, expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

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

  test("one queued snapshot commits without touching unrelated staging", () => {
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
    });
    expect(result.ok).toBe(true);
    expect(git(root, "diff", "--cached", "--name-only")).toBe("unrelated.txt");
    expect(git(root, "show", "--pretty=format:", "--name-only", "HEAD")).toBe("notes.rn");
    expect(git(root, "show", "-s", "--format=%B", "HEAD")).toContain("Renown-Meta:");
  });

  test("a package save commits changed members first and activates a complete generation last", () => {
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

    const manager = new SaveCommitManager({ enabled: true, includeAutoSaves: true, metadata: {}, validators: [] }, () => root);
    manager.capturePackage(packageRoot, saved.value);
    expect(manager.pendingCount).toBe(2);
    const results = manager.flush();
    expect(results).toHaveLength(2);
    expect(results.every((result) => result.ok)).toBe(true);
    expect(new Set(results.map((result) => result.item.batchId)).size).toBe(1);
    expect(results.at(-1)?.item.saveReason).toBe("rnd-activation");
    expect(git(root, "diff", "--cached", "--name-only")).toBe("unrelated.txt");
    const generationFiles = git(root, "ls-tree", "-r", "--name-only", "HEAD", "--", `notes.rnd/.generations/${saved.value.generationId}`).split("\n").filter(Boolean);
    expect(generationFiles).toHaveLength(3);
    expect(generationFiles.some((path) => path.endsWith("generation.json"))).toBe(true);
    expect(generationFiles.filter((path) => path.endsWith(".rn"))).toHaveLength(2);
  });

  test("the certified barrier fails closed on target queue work and attests an empty target", () => {
    const root = mkdtempSync(join(tmpdir(), "renown-save-barrier-v5-"));
    git(root, "init", "-q");
    git(root, "config", "user.name", "Human Author");
    git(root, "config", "user.email", "human@example.test");
    writeFileSync(join(root, "renown-registry.json"), '{"schemaVersion":"renown/registry@2","dimensions":{},"tags":{}}\n');
    writeFileSync(join(root, "notes.rn"), "{<Base.>}\n");
    git(root, "add", ".");
    git(root, "commit", "-qm", "baseline");
    const manager = new SaveCommitManager({ enabled: true, includeAutoSaves: true, metadata: {}, validators: [] }, () => root);
    const clear = manager.barrier(root, "notes.rn");
    expect(clear).toMatchObject({ ok: true, repositoryRoot: root, targetPath: "notes.rn" });
    if (clear.ok) expect(clear.digest).toMatch(/^[0-9a-f]{64}$/u);

    const queue = join(root, ".git", "renown", "save-queue", "blocked");
    mkdirSync(queue, { recursive: true });
    writeFileSync(join(queue, "0001.json"), `${JSON.stringify({
      schema: "renown-save-queue/1", corpusRoot: root, repositoryRoot: root,
      repositoryBaseline: "0".repeat(40), path: "notes.rn", beforeSha256: "0".repeat(64),
      savedSha256: "1".repeat(64), snapshotBase64: Buffer.from("{<Queued.>}\n").toString("base64"),
      batchId: "blocked", batchIndex: 1, batchSize: 1, saveReason: "manual", registryDigest: "test",
      metadata: {}, validators: [], queuedAt: new Date(0).toISOString(),
    })}\n`);
    expect(manager.barrier(root, "notes.rn")).toMatchObject({ ok: false, message: "target still has pending or persisted save work" });
  });
});
