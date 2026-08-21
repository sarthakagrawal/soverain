/**
 * Red-phase suite for packages/renown-identity/src/cards.ts — subtask 2:
 * `.renown/lock.json` (`renown-lock/1`), a pure function of card bytes and
 * the effective environment.
 * Contract: specs/contracts/r2-interfaces.rn §2.1 (the FROZEN renown-lock/1
 * shape; canonical single-line sorted-key LF-terminated bytes; NO timestamps;
 * handles = every entity + proposition declaration; declared handle without a
 * card gets the pinned null row; registryDigest = environmentDigest), §7.2
 * (byte-idempotent refresh), §5 (RI004). Fixture: entity-corpus [ADR-0008].
 *
 * Subtask 2 of 2: 5 tests must pass (11 for the task).
 */
import { describe, test, expect } from "bun:test";
import { createHash } from "node:crypto";
import { mkdtempSync, readFileSync, cpSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { parseRegistryFile, mergeRegistryLayers } from "@soverain/renown-index";
import * as M from "../src/cards.ts";

const CORPUS = new URL("../../../conformance/fixtures/renown-identity/entity-corpus/", import.meta.url);
const CORPUS_DIR = fileURLToPath(CORPUS);
const read = (rel: string): string => readFileSync(join(CORPUS_DIR, rel), "utf8");
const sha256 = (text: string): string => createHash("sha256").update(text, "utf8").digest("hex");

function environment() {
  const layer = parseRegistryFile(read("renown-registry.json"));
  if (!layer.ok) throw new Error("fixture registry failed to parse");
  const merged = mergeRegistryLayers([layer.layer]);
  if (!merged.ok) throw new Error("fixture environment failed to merge");
  return merged.environment;
}
const env = environment();

const CARD_FILES: readonly (readonly [string, string])[] = [
  ["e_acme-corp", "entities/e_acme-corp.rn"],
  ["e_acme-corp-us", "entities/e_acme-corp-us.rn"],
  ["e_acme-corp-eu", "entities/e_acme-corp-eu.rn"],
  ["e_river-lab", "entities/e_river-lab.rn"],
  ["e_river-a", "entities/e_river-a.rn"],
  ["e_river-b", "entities/e_river-b.rn"],
  ["prop_acme-ships-2026", "entities/prop_acme-ships-2026.rn"],
];

function cardOutcomes(): readonly M.CardOutcome[] {
  return CARD_FILES.map(([handle, rel]) => M.readCard(read(rel), rel, handle as never, env));
}

function lock(): M.LockFile {
  return M.computeLock(cardOutcomes(), env);
}

describe("computeLock (§2.1)", () => {
  test("every declared entity and proposition handle appears; card rows carry sha, active, classes, frozen", () => {
    const built = lock() as unknown as {
      schema: string;
      registryDigest: string;
      handles: Record<
        string,
        { card: string | null; cardSha256: string | null; activeVersion: string | null; versions: number; classes: readonly unknown[]; frozen: boolean }
      >;
    };
    expect(built.schema).toBe("renown-lock/1");
    expect(built.registryDigest).toBe(env.digest);
    expect(Object.keys(built.handles).sort()).toEqual([
      "e_acme-corp",
      "e_acme-corp-eu",
      "e_acme-corp-us",
      "e_river-a",
      "e_river-b",
      "e_river-lab",
      "prop_acme-ships-2026",
      "prop_lab-replicates",
    ]);
    const acme = built.handles["e_acme-corp"]!;
    expect(acme.card).toBe("entities/e_acme-corp.rn");
    expect(acme.cardSha256).toBe(sha256(read("entities/e_acme-corp.rn")));
    expect(acme.activeVersion).toBe("def-v3");
    expect(acme.versions).toBe(3);
    expect(acme.classes).toEqual([
      { label: "def-v1", members: ["def-v1", "def-v2"] },
      { label: "def-v3", members: ["def-v3"] },
    ] as never);
    const river = built.handles["e_river-lab"]!;
    expect(river.frozen).toBe(true);
    expect(river.activeVersion).toBeNull();
  });

  test("a declared handle with no card file gets the pinned null row", () => {
    const built = lock() as unknown as {
      handles: Record<string, { cardSha256: string | null; activeVersion: string | null; versions: number; classes: readonly unknown[]; frozen: boolean }>;
    };
    // prop_lab-replicates declares no card path at all (r1 §1.2: card is
    // nullable on propositions), so the lock row pins the honest nulls.
    expect(built.handles["prop_lab-replicates"]).toEqual({
      card: null,
      cardSha256: null,
      activeVersion: null,
      versions: 0,
      classes: [],
      frozen: false,
    } as never);
  });
});

describe("canonical encoding and parsing (§2.1, §7.2)", () => {
  test("encodeLock is canonical: single LF-terminated line, sorted keys, timestamp-free, idempotent", () => {
    const bytes = M.encodeLock(lock());
    expect(bytes.endsWith("\n")).toBe(true);
    expect(bytes.slice(0, -1)).not.toContain("\n");
    expect(bytes).not.toMatch(/generatedAt|indexedAt|servedAt|timestamp/i);
    expect(M.encodeLock(lock())).toBe(bytes);
    const keys = Object.keys(JSON.parse(bytes) as Record<string, unknown>);
    expect(keys).toEqual([...keys].sort());
  });

  test("parseLock round-trips the canonical bytes and rejects malformed input with RI004", () => {
    const bytes = M.encodeLock(lock());
    const outcome = M.parseLock(bytes);
    expect(outcome.ok).toBe(true);
    if (outcome.ok) expect(M.encodeLock(outcome.lock)).toBe(bytes);
    for (const bad of [
      "not json",
      JSON.stringify({ schema: "renown-lock/2", registryDigest: "x", handles: {} }),
      JSON.stringify({ schema: "renown-lock/1", registryDigest: "x", handles: {}, extra: 1 }),
    ]) {
      const failed = M.parseLock(bad);
      expect(failed.ok).toBe(false);
      if (!failed.ok) {
        expect(JSON.stringify(failed).includes("RI004")).toBe(true);
      }
    }
  });

  test("writeLockFile creates .renown/lock.json (mkdir -p); readLockFile round-trips; absent is null", () => {
    const root = mkdtempSync(join(tmpdir(), "ri-lock-"));
    cpSync(CORPUS_DIR, root, { recursive: true });
    expect(M.readLockFile(root)).toBeNull();
    const built = lock();
    M.writeLockFile(root, built);
    expect(existsSync(join(root, ".renown", "lock.json"))).toBe(true);
    expect(readFileSync(join(root, ".renown", "lock.json"), "utf8")).toBe(M.encodeLock(built));
    const reread = M.readLockFile(root);
    expect(reread).not.toBeNull();
    if (reread !== null && reread.ok) expect(M.encodeLock(reread.lock)).toBe(M.encodeLock(built));
    M.writeLockFile(root, built);
    expect(readFileSync(join(root, ".renown", "lock.json"), "utf8")).toBe(M.encodeLock(built));
  });
});
