import { describe, expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import { existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, relative } from "node:path";

import {
  RND_REVISION_REF,
  RND_SEQUENCE_INDEX_FILE,
  RndEngine,
  convertRnToRnd,
  createRnd,
  openRnProjection,
  openRnd,
  parseRndManifest,
  project,
  publishLegacyMigration,
  recordLooseHead,
  recoverRndTransactions,
} from "../../../packages/renown-rnd/src/index.ts";
import { prepareCanonicalDefinitionCards } from "../src/definition-repair.js";

const IDS = [
  "11111111-1111-4111-8111-111111111111",
  "22222222-2222-4222-8222-222222222222",
  "33333333-3333-4333-8333-333333333333",
  "44444444-4444-4444-8444-444444444444",
  "55555555-5555-4555-8555-555555555555",
  "66666666-6666-4666-8666-666666666666",
  "77777777-7777-4777-8777-777777777777",
];

function git(root: string, ...args: string[]): string {
  const outcome = spawnSync("git", ["-C", root, ...args], { encoding: "utf8" });
  if (outcome.status !== 0) throw new Error(String(outcome.stderr));
  return String(outcome.stdout).trim();
}

function repository(): string {
  const root = mkdtempSync(join(tmpdir(), "rnd-v2-"));
  git(root, "init", "-q");
  git(root, "config", "user.name", "Human Author");
  git(root, "config", "user.email", "human@example.test");
  writeFileSync(join(root, "renown-registry.json"), '{"schemaVersion":"renown/registry@2","dimensions":{},"tags":{}}\n');
  git(root, "add", "renown-registry.json");
  git(root, "commit", "-qm", "baseline");
  return root;
}

function deterministic(...ids: string[]): () => string {
  let at = 0;
  return () => ids[at++]!;
}

describe("Git-pinned .rnd v2 documents", () => {
  test("creation publishes a regular manifest, visible heads, index, reachable blobs, and a pinned projection", () => {
    const root = repository();
    const path = join(root, "essay.rnd");
    const created = createRnd(path, "Essay", ["{<First note.>}\n", "{<Second note.>}\n"], deterministic(...IDS));
    if (!created.ok) throw new Error(created.message);

    expect(lstatSync(path).isFile()).toBe(true);
    const manifest = parseRndManifest(readFileSync(path, "utf8"));
    expect(manifest.ok && manifest.value.schema).toBe("reknown/document@2");
    expect(existsSync(join(root, RND_SEQUENCE_INDEX_FILE))).toBe(true);
    expect(created.value.members.every((member) => member.absolutePath !== null && existsSync(member.absolutePath))).toBe(true);
    expect(created.value.members.every((member) => readFileSync(member.absolutePath!, "utf8").startsWith("#!renown/1.1\n"))).toBe(true);
    expect(readdirSync(join(root, "essay.rnd.parts")).filter((name) => name.endsWith(".rn"))).toHaveLength(2);
    expect(git(root, "cat-file", "-t", RND_REVISION_REF)).toBe("commit");
    for (const member of created.value.members) expect(git(root, "cat-file", "-t", member.pinnedBlob)).toBe("blob");
    expect(project(created.value).text).toBe("# Essay\n\n{<First note.>}\n\n{<Second note.>}\n");
  });

  test("unaccounted prose, headings, and malformed regions reject without changing any durable file", () => {
    const root = repository();
    const path = join(root, "lossless.rnd");
    const created = createRnd(path, "Lossless", ["{<Accounted.>}\n"], deterministic(...IDS));
    if (!created.ok) throw new Error(created.message);
    const engine = new RndEngine();
    const opened = engine.openRnd(path);
    if (!opened.ok || opened.value.kind !== "v2") throw new Error("open failed");
    const manifestBefore = readFileSync(path, "utf8");
    const indexBefore = readFileSync(join(root, RND_SEQUENCE_INDEX_FILE), "utf8");
    for (const bad of [
      "# Lossless\n\nUnwrapped prose.\n\n{<Accounted.>}\n",
      "# Lossless\n\n## Stray heading\n\n{<Accounted.>}\n",
      "# Lossless\n\n{<Incomplete.\n",
    ]) {
      const planned = engine.planPublish(opened.value.token, bad);
      expect(planned.ok).toBe(false);
      expect(readFileSync(path, "utf8")).toBe(manifestBefore);
      expect(readFileSync(join(root, RND_SEQUENCE_INDEX_FILE), "utf8")).toBe(indexBefore);
    }
  });

  test("a direct loose-head save records a newer revision without advancing any document until Apply", () => {
    const root = repository();
    const path = join(root, "pinned.rnd");
    const created = createRnd(path, "Pinned", ["{<Pinned text.>}\n"], deterministic(...IDS));
    if (!created.ok) throw new Error(created.message);
    const memberPath = created.value.members[0]!.absolutePath!;
    const pinnedManifest = readFileSync(path, "utf8");
    writeFileSync(memberPath, "{<Loose revision.>}\n");

    const unrecorded = openRnd(path);
    if (!unrecorded.ok || unrecorded.value.kind !== "v2") throw new Error("open failed");
    expect(unrecorded.value.members[0]!.looseState).toBe("unrecorded");
    expect(new RndEngine().inspectUpdates(unrecorded.value)[0]?.applicable).toBe(false);

    const recorded = recordLooseHead(memberPath);
    expect(recorded.ok && recorded.value.changed).toBe(true);
    expect(readFileSync(path, "utf8")).toBe(pinnedManifest);
    const engine = new RndEngine();
    const opened = engine.openRnd(path);
    if (!opened.ok || opened.value.kind !== "v2") throw new Error("open failed");
    expect(opened.value.members[0]!.looseState).toBe("newer");
    expect(project(opened.value).text).toContain("Pinned text.");
    const applied = engine.applyUpdates(opened.value.token, [opened.value.members[0]!.sequenceId]);
    expect(applied.ok).toBe(true);
    if (applied.ok) expect(project(applied.value.snapshot).text).toContain("Loose revision.");
  });

  test("applying an update advances only the selected manifest; another manifest keeps the older blob", () => {
    const root = repository();
    const firstPath = join(root, "first.rnd");
    const created = createRnd(firstPath, "First", ["{<Shared old.>}\n"], deterministic(...IDS));
    if (!created.ok) throw new Error(created.message);
    const shared = created.value.manifest.members[0]!;
    const secondPath = join(root, "second.rnd");
    writeFileSync(secondPath, `${JSON.stringify({ ...created.value.manifest, documentId: IDS[6], title: "Second", members: [shared] }, null, 2)}\n`);
    writeFileSync(created.value.members[0]!.absolutePath!, "{<Shared new.>}\n");
    const recorded = recordLooseHead(created.value.members[0]!.absolutePath!);
    if (!recorded.ok) throw new Error(recorded.message);

    const engine = new RndEngine();
    const first = engine.openRnd(firstPath);
    const secondBefore = openRnd(secondPath);
    if (!first.ok || first.value.kind !== "v2" || !secondBefore.ok || secondBefore.value.kind !== "v2") throw new Error("open failed");
    const applied = engine.applyUpdates(first.value.token, [shared.sequenceId]);
    if (!applied.ok) throw new Error(applied.message);
    const secondAfter = openRnd(secondPath);
    if (!secondAfter.ok || secondAfter.value.kind !== "v2") throw new Error("open failed");
    expect(applied.value.snapshot.manifest.members[0]!.pinnedBlob).not.toBe(shared.pinnedBlob);
    expect(secondAfter.value.manifest.members[0]!.pinnedBlob).toBe(shared.pinnedBlob);
    expect(project(secondAfter.value).text).toContain("Shared old.");
  });

  test("snapshot CAS rejects concurrent loose-head/index/ref and repository-baseline changes", () => {
    const root = repository();
    const path = join(root, "cas.rnd");
    const created = createRnd(path, "CAS", ["{<Base.>}\n"], deterministic(...IDS));
    if (!created.ok) throw new Error(created.message);
    const engine = new RndEngine();
    const opened = engine.openRnd(path);
    if (!opened.ok || opened.value.kind !== "v2") throw new Error("open failed");
    const planned = engine.planPublish(opened.value.token, project(opened.value).text.replace("Base.", "Projection."));
    if (!planned.ok || planned.value.kind !== "publish") throw new Error("plan failed");
    writeFileSync(created.value.members[0]!.absolutePath!, "{<CLI edit.>}\n");
    const recorded = recordLooseHead(created.value.members[0]!.absolutePath!);
    if (!recorded.ok) throw new Error(recorded.message);
    const published = engine.publish(planned.value);
    expect(published.ok).toBe(false);
    if (!published.ok) expect(published.message).toContain("last-writer-wins");
  });

  test("saving another sequence never overwrites an already-unrecorded loose head", () => {
    const root = repository();
    const path = join(root, "untouched.rnd");
    const created = createRnd(path, "Untouched", ["{<External base.>}\n", "{<Projection base.>}\n"], deterministic(...IDS));
    if (!created.ok) throw new Error(created.message);
    const externalPath = created.value.members[0]!.absolutePath!;
    writeFileSync(externalPath, "{<Unrecorded CLI bytes.>}\n");
    const engine = new RndEngine();
    const opened = engine.openRnd(path);
    if (!opened.ok || opened.value.kind !== "v2") throw new Error("open failed");
    expect(opened.value.members[0]!.looseState).toBe("unrecorded");
    const edited = project(opened.value).text.replace("Projection base.", "Projection saved.");
    const planned = engine.planPublish(opened.value.token, edited);
    if (!planned.ok || planned.value.kind !== "publish") throw new Error("plan failed");
    const published = engine.publish(planned.value);
    if (!published.ok) throw new Error(published.message);
    expect(readFileSync(externalPath, "utf8")).toBe("{<Unrecorded CLI bytes.>}\n");
    expect(published.value.snapshot.members[0]!.looseState).toBe("unrecorded");
  });

  test("choosing a divergent projection preserves the competing unrecorded loose revision in the Renown ref", () => {
    const root = repository();
    const path = join(root, "diverged.rnd");
    const created = createRnd(path, "Diverged", ["{<Base.>}\n"], deterministic(...IDS));
    if (!created.ok) throw new Error(created.message);
    writeFileSync(created.value.members[0]!.absolutePath!, "{<Unrecorded competitor.>}\n");
    const engine = new RndEngine();
    const opened = engine.openRnd(path);
    if (!opened.ok || opened.value.kind !== "v2") throw new Error("open failed");
    const member = opened.value.members[0]!;
    const edited = project(opened.value).text.replace("Base.", "Projection winner.");
    const blocked = engine.planPublish(opened.value.token, edited);
    expect(blocked.ok && blocked.value.kind).toBe("reconcile");
    const planned = engine.planPublish(opened.value.token, edited, { divergences: { [member.sequenceId]: "projection" } });
    if (!planned.ok || planned.value.kind !== "publish") throw new Error("plan failed");
    const published = engine.publish(planned.value);
    if (!published.ok) throw new Error(published.message);
    expect(git(root, "cat-file", "-t", member.looseBlob!)).toBe("blob");
    expect(git(root, "rev-list", "--objects", RND_REVISION_REF)).toContain(member.looseBlob!);
  });

  test("exact reorders retain identities; split and merge require explicit retained identities with lineage", () => {
    const root = repository();
    const path = join(root, "identity.rnd");
    const created = createRnd(path, "Identity", ["{<Alpha.>}\n", "{<Beta.>}\n"], deterministic(...IDS));
    if (!created.ok) throw new Error(created.message);
    const engine = new RndEngine();
    const opened = engine.openRnd(path);
    if (!opened.ok || opened.value.kind !== "v2") throw new Error("open failed");
    const reorderedText = "# Identity\n\n{<Beta.>}\n\n{<Alpha.>}\n";
    const reordered = engine.planPublish(opened.value.token, reorderedText);
    if (!reordered.ok || reordered.value.kind !== "publish") throw new Error("reorder plan failed");
    expect(reordered.value.members.map((member) => member.sequenceId)).toEqual([...created.value.members].reverse().map((member) => member.sequenceId));
    const published = engine.publish(reordered.value);
    if (!published.ok) throw new Error(published.message);

    const splitText = "# Identity\n\n{<Beta one.>}\n\n{<Beta two.>}\n\n{<Alpha.>}\n";
    const split = engine.planPublish(published.value.snapshot.token, splitText, {}, deterministic(IDS[5]!, IDS[6]!));
    if (!split.ok || split.value.kind !== "reconcile") throw new Error("split should reconcile");
    expect(split.value.ambiguities[0]?.kind).toBe("split");
    const ambiguity = split.value.ambiguities[0]!;
    const resolved = engine.planPublish(published.value.snapshot.token, splitText, { identities: [{ ambiguityId: ambiguity.id, retainedNextIndex: ambiguity.nextIndexes[1] }] }, deterministic(IDS[5]!, IDS[6]!));
    if (!resolved.ok || resolved.value.kind !== "publish") throw new Error("resolution failed");
    expect(resolved.value.lineage[0]?.kind).toBe("split");
    const splitPublished = engine.publish(resolved.value);
    if (!splitPublished.ok) throw new Error(splitPublished.message);
    expect(readFileSync(splitPublished.value.lineagePath!, "utf8")).toContain("reknown/sequence-lineage@1");
  });

  test("missing pinned objects fail with an actionable shallow/history recovery message", () => {
    const root = repository();
    const path = join(root, "missing.rnd");
    const created = createRnd(path, "Missing", ["{<Present.>}\n"], deterministic(...IDS));
    if (!created.ok) throw new Error(created.message);
    const raw = JSON.parse(readFileSync(path, "utf8"));
    raw.members[0].pinnedBlob = "a".repeat(created.value.members[0]!.pinnedBlob.length);
    writeFileSync(path, `${JSON.stringify(raw, null, 2)}\n`);
    const opened = openRnd(path);
    expect(opened.ok).toBe(false);
    if (!opened.ok) expect(opened.message).toMatch(/Fetch full history|shallow|originating repository/);
  });

  test("restart recovery rolls back a prepared file publication from the Git-private journal", () => {
    const root = repository();
    const path = join(root, "recover.rnd");
    const created = createRnd(path, "Recover", ["{<Safe.>}\n"], deterministic(...IDS));
    if (!created.ok) throw new Error(created.message);
    const before = readFileSync(path, "utf8");
    const transactionId = "88888888-8888-4888-8888-888888888888";
    const journalRoot = git(root, "rev-parse", "--path-format=absolute", "--git-path", "renown/rnd-transactions");
    mkdirSync(journalRoot, { recursive: true });
    writeFileSync(join(journalRoot, `${transactionId}.json`), `${JSON.stringify({
      schema: "reknown/rnd-transaction@1",
      id: transactionId,
      state: "prepared",
      revisionBefore: git(root, "rev-parse", RND_REVISION_REF),
      revisionAfter: null,
      files: [{ path, existed: true, bytes: Buffer.from(before).toString("base64") }],
    })}\n`);
    writeFileSync(path, "corrupt partial publication\n");
    const recovered = recoverRndTransactions(path);
    expect(recovered).toEqual({ ok: true, value: 1 });
    expect(readFileSync(path, "utf8")).toBe(before);
  });

  test("base .rn projection is zero-write and conversion leaves the original intact", () => {
    const root = repository();
    const sourcePath = join(root, "base.rn");
    const source = "{<One.>}\n\n{<Two.>}\n";
    writeFileSync(sourcePath, source);
    const before = createHash("sha256").update(readFileSync(sourcePath)).digest("hex");
    const projected = openRnProjection(sourcePath);
    expect(projected.ok && projected.value.projection.spans).toHaveLength(2);
    expect(createHash("sha256").update(readFileSync(sourcePath)).digest("hex")).toBe(before);
    const converted = convertRnToRnd(sourcePath, join(root, "converted.rnd"), "Converted", deterministic(...IDS));
    expect(converted.ok).toBe(true);
    expect(readFileSync(sourcePath, "utf8")).toBe(source);
  });

  test("required rag cards, registry, lock, heads, index, and manifest share the recoverable publication", () => {
    const root = repository();
    const path = join(root, "semantic.rnd");
    const created = createRnd(path, "Semantic", ["{<Base.>}\n"], deterministic(...IDS));
    if (!created.ok) throw new Error(created.message);
    const engine = new RndEngine();
    const opened = engine.openRnd(path);
    if (!opened.ok || opened.value.kind !== "v2") throw new Error("open failed");
    const prepared = prepareCanonicalDefinitionCards(root, [{ handle: "topic" }]);
    if (!prepared.ok) throw new Error(prepared.message);
    expect(existsSync(join(root, "entities", "topic.rn"))).toBe(false);
    const planned = engine.planPublish(opened.value.token, "# Semantic\n\n{<Revised. ^topic>}\n", { supplementalWrites: prepared.writes });
    if (!planned.ok || planned.value.kind !== "publish") throw new Error("plan failed");
    const published = engine.publish(planned.value);
    if (!published.ok) throw new Error(published.message);
    expect(readFileSync(join(root, "entities", "topic.rn"), "utf8")).toContain("undefined");
    expect(readFileSync(join(root, "renown-registry.json"), "utf8")).toContain('"topic"');
    expect(existsSync(join(root, ".renown", "lock.json"))).toBe(true);
    expect(published.value.supplementalPaths.map((item) => relative(published.value.snapshot.corpusRoot, item)).sort()).toEqual([".renown/lock.json", "entities/topic.rn", "renown-registry.json"]);
  });

  test("legacy migration is previewed, preserves member UUIDs, and retains recoverable package storage", () => {
    const root = repository();
    const path = join(root, "legacy.rnd");
    const generation = IDS[1]!;
    const member = IDS[2]!;
    const source = "{<Legacy.>}\n";
    mkdirSync(join(path, ".generations", generation, "members"), { recursive: true });
    writeFileSync(join(path, "reknown-package.json"), `${JSON.stringify({ schema: "reknown/package@1", packageId: IDS[0], title: "Legacy", currentGeneration: generation }, null, 2)}\n`);
    writeFileSync(join(path, ".generations", generation, "generation.json"), `${JSON.stringify({ schema: "reknown/generation@1", generationId: generation, parentGeneration: null, members: [{ memberId: member, path: `members/${member}.rn`, sha256: createHash("sha256").update(source).digest("hex") }] }, null, 2)}\n`);
    writeFileSync(join(path, ".generations", generation, "members", `${member}.rn`), source);
    const engine = new RndEngine();
    const legacy = engine.openRnd(path);
    expect(legacy.ok && legacy.value.kind).toBe("legacy");
    const preview = engine.migrateLegacy(path);
    if (!preview.ok) throw new Error(preview.message);
    expect(existsSync(preview.value.recoveryPath)).toBe(false);
    const migrated = publishLegacyMigration(preview.value, deterministic(IDS[3], IDS[4], IDS[5]));
    if (!migrated.ok) throw new Error(migrated.message);
    expect(lstatSync(path).isFile()).toBe(true);
    expect(existsSync(preview.value.recoveryPath)).toBe(true);
    expect(migrated.value.manifest.members[0]?.sequenceId).toBe(member);
  });
});
