import { expect, test } from "bun:test";
import { createIdentity } from "../src/identity.ts";
import { createEncryptionIdentity } from "../src/sealed-message.ts";
import { MeshNode, parsePeerCard } from "../src/mesh-node.ts";
import { OWNER_DISCLOSURE } from "../src/projection.ts";

test("house-signed invitations bind encryption keys and endpoints; rotation rejects rollback and retires the old decryption key", async () => {
  const now = "2026-09-09T00:00:00.000Z", owner = new MeshNode(createIdentity(), await createEncryptionIdentity(), { save: async () => {} }, () => now, () => {}), reader = new MeshNode(createIdentity(), await createEncryptionIdentity(), { save: async () => {} }, () => now, () => {});
  const old = owner.card("https://owner.example/"), alien = await createEncryptionIdentity();
  expect(() => parsePeerCard({ ...old, encryptionKey: alien.publicKey })).toThrow("TRUST_PEER_BINDING_INVALID");
  expect(() => parsePeerCard({ ...old, endpoint: "https://attacker.example/" })).toThrow("TRUST_PEER_BINDING_INVALID");
  await reader.acceptPeer(old); await owner.acceptPeer(reader.card("https://reader.example/"));
  const grant = await owner.entrust({ recipient: reader.identity.house, mode: "owner-query", resource: { houseId: owner.identity.house, kind: "documents", id: "idea" }, source: "{<An entrusted idea ^evidence>}", disclosure: OWNER_DISCLOSURE, now, expiresAt: "2026-09-10T00:00:00.000Z", operations: ["mesh.read"], remainingDepth: 0 });
  const digest = await reader.acceptGrant(grant), transport = { exchange: async (_peer: unknown, message: Parameters<MeshNode["receive"]>[0]) => owner.receive(message) };
  await owner.replaceEncryption(alien, 2, async () => {});
  await expect(reader.request(owner.identity.house, { operation: "read", grant: digest, query: "" }, transport)).rejects.toThrow();
  await reader.acceptPeer(owner.card("https://owner.example/"));
  expect(JSON.stringify(await reader.request(owner.identity.house, { operation: "read", grant: digest, query: "" }, transport))).toContain("An entrusted idea");
  await expect(reader.acceptPeer(old)).rejects.toThrow("TRUST_PEER_ROTATION_REQUIRED");
  await expect(owner.replaceEncryption(await createEncryptionIdentity(), 2, async () => {})).rejects.toThrow("TRUST_KEY_ROLLBACK");
});
