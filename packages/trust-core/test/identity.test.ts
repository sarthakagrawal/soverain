import { test, expect } from "bun:test";
import { createIdentity, signMessage, verifyMessage, exportRecovery, recoverIdentity } from "../src/identity.ts";
import { createEncryptionIdentity, sealMessage, openMessage } from "../src/sealed-message.ts";

test("signed messages bind issuer, audience, lifetime and durable replay consumption", () => {
  const owner = createIdentity(), reader = createIdentity(), stranger = createIdentity();
  const input = { audience: reader.house, issuedAt: "2026-09-08T12:00:00Z", expiresAt: "2026-09-09T12:00:00Z", kind: "invite", body: { resource: "knowledge" } };
  const envelope = signMessage(owner, input), seen = new Set<string>();
  const ledger = { consume: (issuer: string, nonce: string) => { const key = issuer + nonce; if (seen.has(key)) return false; seen.add(key); return true; } };
  expect(verifyMessage(envelope, owner.publicKey, reader.house, input.issuedAt, ledger).body).toEqual(input.body);
  expect(() => verifyMessage(envelope, owner.publicKey, reader.house, input.issuedAt, ledger)).toThrow("TRUST_REPLAY");
  expect(() => verifyMessage(envelope, stranger.publicKey, reader.house, input.issuedAt)).toThrow();
  expect(() => verifyMessage(envelope, owner.publicKey, stranger.house, input.issuedAt)).toThrow("TRUST_AUDIENCE_INVALID");
  expect(() => verifyMessage(envelope, owner.publicKey, reader.house, input.expiresAt)).toThrow("TRUST_MESSAGE_EXPIRED");
  expect(() => verifyMessage({ ...envelope, payload: Buffer.from("{}").toString("base64") }, owner.publicKey, reader.house, input.issuedAt)).toThrow("TRUST_SIGNATURE_INVALID");
});
test("recovery is encrypted and preserves the root identity", () => {
  const root = createIdentity(), password = "a locally chosen recovery secret";
  const file = exportRecovery(root, password), recovered = recoverIdentity(file, password);
  expect(recovered.house).toBe(root.house);
  expect(() => recoverIdentity(file, "wrong-password")).toThrow();
  const signed = signMessage(recovered, { audience: root.house, issuedAt: "2026-09-08T12:00:00Z", expiresAt: "2026-09-09T12:00:00Z", kind: "recover", body: null });
  expect(verifyMessage(signed, root.publicKey, root.house, "2026-09-08T12:00:00Z").kind).toBe("recover");
});
test("HPKE binds recipient and fails on tampering or a different encryption key", async () => {
  const owner = createIdentity(), keys = await createEncryptionIdentity(), other = await createEncryptionIdentity();
  const body = new TextEncoder().encode("private entrusted knowledge");
  const sealed = await sealMessage(owner.house, keys.publicKey, body);
  expect(await openMessage(owner.house, keys, sealed)).toEqual(body);
  expect(JSON.stringify(sealed)).not.toContain("private entrusted");
  await expect(openMessage(owner.house, other, sealed)).rejects.toThrow();
  await expect(openMessage(createIdentity().house, keys, sealed)).rejects.toThrow();
});
