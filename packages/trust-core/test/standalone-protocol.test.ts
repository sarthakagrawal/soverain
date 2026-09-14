import { expect, test } from "bun:test";
import { canonical, hash, parseCanonical } from "../src/protocol-codec.js";
import { createRoot, delegateDevice, recoveryExport, recoveryImport } from "../src/protocol-identity.js";
import { createRelease, verifyRelease, createGrant, grantId, verifyGrant } from "../src/protocol-release.js";
import { createPeer, createTransportIdentity } from "../src/protocol-peer.js";
import { sealTransfer, openTransfer, type TransferMetadata, type TransferSink } from "../src/protocol-stream.js";

const now = "2026-09-10T12:00:00.000Z", expiry = "2027-09-10T12:00:00.000Z";
function actors() { const alice = createRoot(), bob = createRoot(); return { alice, bob, signer: delegateDevice(alice, "test-client", now, expiry), bobSigner: delegateDevice(bob, "test-client", now, expiry), context: { now, pinnedRoots: new Map([[alice.house, alice.publicKey], [bob.house, bob.publicKey]]) } }; }
test("canonical encoding rejects duplicate keys and malformed Unicode", () => {
  expect(canonical({ "10": 10, "2": 2 })).toBe('{"10":10,"2":2}');
  expect(() => parseCanonical(Buffer.from('{"a":1,"a":2}'))).toThrow();
  expect(() => canonical({ a: "\ud800" })).toThrow();
});
test("durable proofs separate attribution, file checks, and access", () => {
  const { alice, bob, signer, context } = actors();
  const release = createRelease(signer, [{ id: "f0", name: "hello.bin", mediaType: "application/octet-stream", size: 5, digest: hash("hello") }], { now });
  expect(verifyRelease(release, context).verification).toMatchObject({ signature: "verified", identity: "pinned", content: "not-checked", keyStatus: "unknown" });
  expect(verifyRelease(release, { ...context, now: "2028-01-01T00:00:00.000Z" }).verification.keyStatus).toBe("expired");
  const changed = structuredClone(release); (changed.manifest.files[0] as { name: string }).name = "forged.bin"; expect(() => verifyRelease(changed, context)).toThrow();
  const grant = createGrant(signer, release, bob.house, { now, expiresAt: expiry });
  expect(verifyGrant(grant, { ...context, recipient: bob.house, release })).toEqual(grant);
  expect(() => verifyGrant(grant, { ...context, recipient: alice.house, release })).toThrow();
  expect(() => verifyGrant(grant, { ...context, recipient: bob.house, release, revoked: new Set([grantId(grant)]) })).toThrow();
  expect(recoveryImport(recoveryExport(alice, "this-is-a-recovery-password"), "this-is-a-recovery-password")).toEqual(alice);
});
test("binary streams larger than control messages commit only after complete validation", async () => {
  const { bob, signer, bobSigner, context } = actors(), transport = await createTransportIdentity(), peer = createPeer(bobSigner, transport.publicKey, 1, now);
  const bytes = Buffer.alloc(9 * 1024 * 1024 + 3, 0xa7);
  const release = createRelease(signer, [{ id: "f0", name: "二進制.bin", mediaType: "application/octet-stream", size: bytes.length, digest: hash(bytes) }, { id: "f1", name: "empty", mediaType: "application/octet-stream", size: 0, digest: hash("") }], { now });
  const grant = createGrant(signer, release, bob.house, { now, expiresAt: expiry }), metadata: TransferMetadata = { schema: "trust-transfer@1", release, grant, parents: [] };
  const outputs: Buffer[] = [];
  for await (const chunk of sealTransfer(metadata, peer, file => (async function* () { if (file.id === "f0") yield bytes; })())) outputs.push(chunk);
  const wire = Buffer.concat(outputs); let committed = false, aborted = false, received = 0;
  const sink: TransferSink = { async begin() {}, async write(_, chunk) { received += chunk.length; }, async commit() { committed = true; }, async abort() { aborted = true; } };
  const result = await openTransfer((async function* () { for (let i = 0; i < wire.length; i += 17771) yield wire.subarray(i, i + 17771); })(), bob.house, transport, context, sink);
  expect(result.verification.content).toBe("verified"); expect(received).toBe(bytes.length); expect(committed).toBe(true); expect(aborted).toBe(false);
  committed = false;
  await expect(openTransfer((async function* () { yield wire.subarray(0, wire.length - 1); })(), bob.house, transport, context, sink)).rejects.toThrow();
  expect(committed).toBe(false); expect(aborted).toBe(true);
});
