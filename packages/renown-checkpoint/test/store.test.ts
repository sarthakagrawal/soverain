import { afterEach, describe, expect, test } from "bun:test";
import { randomBytes } from "node:crypto";
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { CheckpointError, CheckpointStore } from "../src/index.js";

const roots: string[] = [];
const digest = (value: string): string => value.repeat(64);

function fixture() {
  const root = mkdtempSync(join(tmpdir(), "renown-checkpoint-"));
  roots.push(root);
  const state = join(root, "state");
  const storeRoot = join(root, "store");
  mkdirSync(join(state, "work"), { recursive: true, mode: 0o700 });
  writeFileSync(join(state, "soul.md"), "identity one\n", { mode: 0o600 });
  writeFileSync(join(state, "work", "notes.rn"), "{<working>}", { mode: 0o600 });
  const key = randomBytes(32);
  const store = new CheckpointStore({ root: storeRoot, key });
  return { root, state, storeRoot, store, key };
}

afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

function create(store: CheckpointStore, state: string, createdAt: string, dependencies: readonly string[]) {
  return store.create({
    identityRoot: state,
    paths: ["soul.md", "work/notes.rn"],
    dependencies,
    createdAt,
    sessionId: "agent-1",
    scopeRevision: "scope-1",
  });
}

const revocation = {
  schemaVersion: "renown/revocation-proof@1",
  sessionId: "agent-1",
  enforcement: "native",
  cgroupEmpty: true,
  auditResultHash: digest("f"),
} as const;

describe("encrypted identity checkpoints", () => {
  test("creates authenticated content-addressed ciphertext with complete dependencies", () => {
    const { state, storeRoot, store } = fixture();
    const checkpoint = create(store, state, "2026-08-18T00:00:00.000Z", [digest("a"), digest("b")]);
    expect(checkpoint).toMatchObject({ sessionId: "agent-1", dependencies: [digest("a"), digest("b")], fileCount: 2 });
    expect(checkpoint.checkpointId).toMatch(/^[0-9a-f]{64}$/);
    const bytes = readFileSync(join(storeRoot, `${checkpoint.checkpointId}.rencp`), "utf8");
    expect(bytes).not.toContain("identity one");
    expect(bytes).not.toContain("working");
    expect(store.list()).toEqual([checkpoint]);
  });

  test("restores the newest compatible identity only after native cgroup revocation", () => {
    const { state, store } = fixture();
    const first = create(store, state, "2026-08-18T00:00:00.000Z", [digest("a")]);
    writeFileSync(join(state, "soul.md"), "identity two\n");
    const second = create(store, state, "2026-08-18T00:00:01.000Z", [digest("a"), digest("b")]);
    writeFileSync(join(state, "soul.md"), "escaped identity\n");
    expect(() => store.restoreNewestCompatible({
      identityRoot: state,
      authorizedDependencies: new Set([digest("a")]),
      revocation: { ...revocation, cgroupEmpty: false } as never,
    })).toThrow(CheckpointError);
    const restored = store.restoreNewestCompatible({ identityRoot: state, authorizedDependencies: new Set([digest("a")]), revocation });
    expect(restored.restored?.checkpointId).toBe(first.checkpointId);
    expect(restored.destroyedCheckpointIds).toEqual([second.checkpointId]);
    expect(readFileSync(join(state, "soul.md"), "utf8")).toBe("identity one\n");
  });

  test("selects the newest compatible state and retains older compatible checkpoints", () => {
    const { state, store } = fixture();
    const first = create(store, state, "2026-08-18T00:00:00.000Z", [digest("a")]);
    writeFileSync(join(state, "soul.md"), "identity two\n");
    const second = create(store, state, "2026-08-18T00:00:01.000Z", [digest("a")]);
    writeFileSync(join(state, "soul.md"), "changed\n");
    const restored = store.restoreNewestCompatible({ identityRoot: state, authorizedDependencies: new Set([digest("a")]), revocation });
    expect(restored.restored?.checkpointId).toBe(second.checkpointId);
    expect(restored.destroyedCheckpointIds).toEqual([]);
    expect(store.list().map((entry) => entry.checkpointId)).toEqual([first.checkpointId, second.checkpointId]);
    expect(readFileSync(join(state, "soul.md"), "utf8")).toBe("identity two\n");
  });

  test("requires a complete exact state listing and rejects symlinks", () => {
    const { state, store } = fixture();
    expect(() => store.create({ identityRoot: state, paths: ["soul.md"], dependencies: [], createdAt: "2026-08-18T00:00:00.000Z", sessionId: "agent-1", scopeRevision: "scope-1" })).toThrow(CheckpointError);
    symlinkSync("soul.md", join(state, "alias.md"));
    expect(() => store.create({ identityRoot: state, paths: ["alias.md", "soul.md", "work/notes.rn"], dependencies: [], createdAt: "2026-08-18T00:00:00.000Z", sessionId: "agent-1", scopeRevision: "scope-1" })).toThrow(CheckpointError);
  });

  test("tampering, a wrong key, and insecure store permissions fail closed", () => {
    const { state, storeRoot, store } = fixture();
    const checkpoint = create(store, state, "2026-08-18T00:00:00.000Z", [digest("a")]);
    const path = join(storeRoot, `${checkpoint.checkpointId}.rencp`);
    expect(() => new CheckpointStore({ root: storeRoot, key: randomBytes(32) }).list()).toThrow(CheckpointError);
    const envelope = JSON.parse(readFileSync(path, "utf8")) as { ciphertext: string };
    envelope.ciphertext = `${envelope.ciphertext.startsWith("A") ? "B" : "A"}${envelope.ciphertext.slice(1)}`;
    writeFileSync(path, `${JSON.stringify(envelope)}\n`);
    chmodSync(path, 0o600);
    expect(() => store.restoreNewestCompatible({ identityRoot: state, authorizedDependencies: new Set([digest("a")]), revocation })).toThrow(CheckpointError);
    chmodSync(storeRoot, 0o755);
    expect(() => new CheckpointStore({ root: storeRoot, key: randomBytes(32) })).toThrow(CheckpointError);
  });

  test("identity and checkpoint roots may never overlap", () => {
    const { storeRoot, store } = fixture();
    mkdirSync(join(storeRoot, "identity"), { mode: 0o700 });
    const empty = store.create({ identityRoot: join(storeRoot, "identity"), paths: [], dependencies: [], createdAt: "2026-08-18T00:00:00.000Z", sessionId: "agent-1", scopeRevision: "scope-1" });
    expect(empty.fileCount).toBe(0);
    expect(() => store.restoreNewestCompatible({ identityRoot: join(storeRoot, "identity"), authorizedDependencies: new Set(), revocation })).toThrow(CheckpointError);
  });
});
