import { afterEach, describe, expect, test } from "bun:test";
import { generateKeyPairSync, randomBytes } from "node:crypto";
import { chmodSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { AuditLog, AuditLogError, FileWitness, commitInput, verifyAuditFile } from "../src/index.js";

const roots: string[] = [];
const digest = (character: string): string => character.repeat(64);

function fixture() {
  const root = mkdtempSync(join(tmpdir(), "renown-audit-"));
  roots.push(root);
  const pair = generateKeyPairSync("ed25519");
  let tick = 0;
  const witness = new FileWitness({
    path: join(root, "witness", "acks.jsonl"),
    witnessId: "mac-witness",
    privateKey: pair.privateKey,
    publicKey: pair.publicKey,
    clock: () => `2026-08-18T00:00:0${String(tick++)}.000Z`,
  });
  const key = randomBytes(32);
  const log = new AuditLog({ path: join(root, "audit", "audit-v2.jsonl"), logId: "session-log", key, witness });
  return { root, pair, witness, key, log, path: join(root, "audit", "audit-v2.jsonl") };
}

afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

function intent(log: AuditLog) {
  return log.appendIntent({
    action: "fragment-release",
    timestamp: "2026-08-18T01:00:00.000Z",
    sessionId: "session-1",
    policyDigest: digest("a"),
    scopeRevision: "scope-7",
    inputCommitment: digest("b"),
    writReceiptDigest: digest("c"),
    checkpointDigest: digest("d"),
    resourceDigest: digest("e"),
  });
}

describe("audit v2", () => {
  test("durably chains a witnessed intent and its bound result", () => {
    const { log, path, key, witness } = fixture();
    const opened = intent(log);
    expect(log.status.pendingIntentHashes).toEqual([opened.recordHash]);
    const result = log.appendResult({ intentHash: opened.recordHash, timestamp: "2026-08-18T01:00:01.000Z", outcome: "success", detailsDigest: digest("f") });
    expect(result.previousHash).toBe(opened.recordHash);
    expect(result.intentHash).toBe(opened.recordHash);
    expect(log.status).toMatchObject({ records: 2, latestWitnessedSequence: 2, pendingIntentHashes: [], healthy: true });
    expect(verifyAuditFile(path, "session-log", key, witness)).toEqual(log.status);
    expect(readFileSync(path, "utf8").trim().split("\n")).toHaveLength(4);
  });

  test("tampering, truncation, permission widening, and result replay fail closed", () => {
    const { log, path, key, witness } = fixture();
    const opened = intent(log);
    expect(() => log.appendResult({ intentHash: digest("9"), timestamp: "2026-08-18T01:00:01.000Z", outcome: "failure", detailsDigest: digest("f") })).toThrow(AuditLogError);
    const bytes = readFileSync(path, "utf8");
    writeFileSync(path, bytes.replace(digest("e"), digest("0")));
    chmodSync(path, 0o600);
    expect(() => verifyAuditFile(path, "session-log", key, witness)).toThrow(AuditLogError);
    writeFileSync(path, bytes.slice(0, -1));
    expect(() => verifyAuditFile(path, "session-log", key, witness)).toThrow(AuditLogError);
    writeFileSync(path, bytes);
    chmodSync(path, 0o644);
    expect(() => verifyAuditFile(path, "session-log", key, witness)).toThrow(AuditLogError);
    expect(opened.phase).toBe("intent");
  });

  test("records contain commitments and references but no plaintext or token", () => {
    const { log, path } = fixture();
    const secret = "text-that-must-never-enter-the-log";
    const key = randomBytes(32);
    const commitment = commitInput(key, "prompt", [secret, Buffer.from("selection")]);
    log.appendIntent({
      action: "proposal", timestamp: "2026-08-18T01:00:00.000Z", sessionId: "session-1",
      policyDigest: digest("a"), scopeRevision: "scope-7", inputCommitment: commitment,
      writReceiptDigest: null, checkpointDigest: digest("d"), resourceDigest: digest("e"),
    });
    const stored = readFileSync(path, "utf8");
    expect(stored).not.toContain(secret);
    expect(stored).not.toContain("selection");
    expect(stored).not.toMatch(/api[_-]?key|bearer|token/i);
    expect(stored).toContain(commitment);
  });

  test("the witness refuses a conflicting sequence and validates its own chain", () => {
    const { log, witness } = fixture();
    const opened = intent(log);
    expect(witness.acknowledge(opened)).toEqual(expect.objectContaining({ recordHash: opened.recordHash }));
    expect(() => witness.acknowledge({ ...opened, recordHash: digest("0") })).toThrow(AuditLogError);
  });

  test("opening repairs only a valid fsynced record whose witness already agrees", () => {
    const { log, path, key, witness } = fixture();
    const opened = intent(log);
    const lines = readFileSync(path, "utf8").trimEnd().split("\n");
    writeFileSync(path, `${lines[0]}\n`);
    chmodSync(path, 0o600);
    expect(() => verifyAuditFile(path, "session-log", key, witness)).toThrow(AuditLogError);
    const recovered = new AuditLog({ path, logId: "session-log", key, witness });
    expect(recovered.status).toMatchObject({ records: 1, latestWitnessedSequence: 1, pendingIntentHashes: [opened.recordHash] });
    expect(readFileSync(path, "utf8").trim().split("\n")).toHaveLength(2);
  });

  test("hostile records are rejected before any append", () => {
    const { log, path } = fixture();
    for (const value of [null, {}, { action: "apply" }, { ...intent, ignored: true }]) {
      expect(() => log.appendIntent(value as never)).toThrow(AuditLogError);
    }
    expect(existsSync(path)).toBe(false);
  });
});
