import { afterEach, describe, expect, test } from "bun:test";
import { generateKeyPairSync, randomBytes } from "node:crypto";
import { chmodSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

import { AccessReceiptStore, AuditLog } from "@soverain/renown-audit";
import { AuditService } from "../src/server.js";
import { remoteWitness } from "../src/remote-witness.js";

const roots: string[] = [];
const children: Array<ReturnType<typeof Bun.spawn>> = [];
const digest = (character: string): string => character.repeat(64);

afterEach(async () => {
  for (const child of children.splice(0)) { child.kill(); await child.exited; }
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

async function witnessFixture() {
  const root = mkdtempSync(join(tmpdir(), "renown-remote-witness-"));
  roots.push(root);
  const keys = generateKeyPairSync("ed25519");
  const privatePath = join(root, "witness-private.pem");
  const authPath = join(root, "witness-auth.key");
  const socket = join(root, "witness.sock");
  const log = join(root, "witness.jsonl");
  writeFileSync(privatePath, keys.privateKey.export({ type: "pkcs8", format: "pem" }), { mode: 0o600 });
  writeFileSync(authPath, randomBytes(32), { mode: 0o600 });
  chmodSync(privatePath, 0o600); chmodSync(authPath, 0o600);
  const child = Bun.spawn([process.execPath, resolve("products/renown-witnessd/src/cli.ts")], {
    cwd: resolve("."),
    env: {
      ...process.env,
      RENOWN_WITNESS_SOCKET: socket,
      RENOWN_WITNESS_LOG: log,
      RENOWN_WITNESS_PRIVATE_KEY_FILE: privatePath,
      RENOWN_WITNESS_AUTH_KEY_FILE: authPath,
    },
    stdout: "pipe", stderr: "pipe",
  });
  children.push(child);
  for (let attempt = 0; attempt < 100 && !existsSync(socket); attempt += 1) await Bun.sleep(20);
  if (!existsSync(socket)) throw new Error(`witness did not start: ${await new Response(child.stderr).text()}`);
  return { root, socket, log, authKey: readFileSync(authPath), publicKey: keys.publicKey };
}

describe("separate audit and Mac witness services", () => {
  test("remote witness owns the signing key while auditd owns the HMAC chain key", async () => {
    const fixture = await witnessFixture();
    const witness = remoteWitness({ socketPath: fixture.socket, authKey: fixture.authKey, publicKey: fixture.publicKey });
    expect(witness.health()).toMatchObject({ schemaVersion: "renown-witness-health@1", witnessedAudit: true });
    const audit = new AuditLog({ path: join(fixture.root, "audit.jsonl"), logId: "session-1", key: randomBytes(32), witness });
    const intent = audit.appendIntent({
      action: "fragment-release", timestamp: "2026-08-18T12:00:00.000Z", sessionId: "session-1",
      policyDigest: digest("a"), scopeRevision: "scope-1", inputCommitment: digest("b"),
      writReceiptDigest: digest("c"), checkpointDigest: digest("d"), resourceDigest: digest("e"),
    });
    audit.appendResult({ intentHash: intent.recordHash, timestamp: "2026-08-18T12:00:01.000Z", outcome: "success", detailsDigest: digest("f") });
    expect(audit.status).toMatchObject({ records: 2, latestWitnessedSequence: 2, pendingIntentHashes: [] });
    expect(readFileSync(fixture.log, "utf8").trim().split("\n")).toHaveLength(2);
    const service = new AuditService(audit);
    expect(service.handle("intent.assert", { recordHash: intent.recordHash, action: "fragment-release" })).toEqual({ witnessed: true });
    expect(() => service.handle("intent.assert", { recordHash: intent.recordHash, action: "apply" })).toThrow();
  });

  test("unavailable witness leaves a durable but unusable tail and fails closed", () => {
    const root = mkdtempSync(join(tmpdir(), "renown-dead-witness-"));
    roots.push(root);
    const keys = generateKeyPairSync("ed25519");
    const witness = remoteWitness({ socketPath: join(root, "missing.sock"), authKey: randomBytes(32), publicKey: keys.publicKey });
    const path = join(root, "audit.jsonl");
    const audit = new AuditLog({ path, logId: "session-1", key: randomBytes(32), witness });
    expect(() => audit.appendIntent({
      action: "apply", timestamp: "2026-08-18T12:00:00.000Z", sessionId: "session-1",
      policyDigest: digest("a"), scopeRevision: "scope-1", inputCommitment: digest("b"),
      writReceiptDigest: null, checkpointDigest: digest("d"), resourceDigest: digest("e"),
    })).toThrow(/witness failed/u);
    expect(readFileSync(path, "utf8").trim().split("\n")).toHaveLength(1);
  });

  test("the agent and apply sockets expose disjoint audit authority", async () => {
    const fixture = await witnessFixture();
    const witness = remoteWitness({ socketPath: fixture.socket, authKey: fixture.authKey, publicKey: fixture.publicKey });
    const audit = new AuditLog({ path: join(fixture.root, "roles.jsonl"), logId: "roles-1", key: randomBytes(32), witness });
    const base = {
      timestamp: "2026-08-18T12:00:00.000Z", sessionId: "session-1", policyDigest: digest("a"),
      scopeRevision: "scope-1", inputCommitment: digest("b"), writReceiptDigest: null,
      checkpointDigest: digest("c"), resourceDigest: digest("d"),
    } as const;
    const agent = new AuditService(audit, () => witness.health(), "agent");
    const apply = new AuditService(audit, () => witness.health(), "apply");
    const proposal = agent.handle("intent.append", { ...base, action: "proposal" }) as { recordHash: string };
    expect(() => agent.handle("intent.append", { ...base, action: "apply" })).toThrow(/not authorized/u);
    expect(() => apply.handle("intent.append", { ...base, action: "fragment-release" })).toThrow(/not authorized/u);
    expect(apply.handle("intent.assert", { recordHash: proposal.recordHash, action: "proposal" })).toEqual({ witnessed: true });
    expect(() => agent.handle("intent.assert", { recordHash: proposal.recordHash, action: "proposal" })).toThrow(/not authorized/u);
    expect(() => apply.handle("result.append", {
      intentHash: proposal.recordHash, timestamp: "2026-08-18T12:00:01.000Z", outcome: "success", detailsDigest: digest("e"),
    })).toThrow(/not authorized/u);
  });
});
