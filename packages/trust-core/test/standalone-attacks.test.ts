import { expect, test } from "bun:test";
import { canonical, hash, timestamp } from "../src/protocol-codec.js";
import { certificate, createRoot, delegateDevice, deviceSign, signRootStatus, verifyRootStatus } from "../src/protocol-identity.js";
import { createRelease, verifyRelease, createGrant, verifyGrant, grantId } from "../src/protocol-release.js";
import { createPeer, createTransportIdentity, verifyPeer } from "../src/protocol-peer.js";
import { automaticClaims, verifyRenownClaims } from "../src/standalone-renown.js";
import { sealTransfer, openTransfer, type TransferSink } from "../src/protocol-stream.js";
import { serveTrustIPC } from "../src/standalone-ipc.js";
import type { TrustService } from "../src/standalone-service.js";
import { verifyHistory } from "../src/protocol-history.js";

const now = "2026-09-10T12:00:00.000Z", expiresAt = "2027-09-10T12:00:00.000Z";
function fixtures() {
  const alice = createRoot(), bob = createRoot(), charlie = createRoot();
  const a = delegateDevice(alice, "tool-a", now, expiresAt), b = delegateDevice(bob, "tool-b", now, expiresAt);
  const context = { now, pinnedRoots: new Map([[alice.house, alice.publicKey], [bob.house, bob.publicKey], [charlie.house, charlie.publicKey]]) };
  const files = [{ id: "f0", name: "opaque", mediaType: "application/octet-stream", digest: hash("payload"), size: 7 }];
  const release = createRelease(a, files, { now, claims: automaticClaims(files) }); return { alice, bob, charlie, a, b, context, files, release };
}
test("timestamp ordering and predecessor verification do not claim a globally latest version", () => {
  expect(() => timestamp("+010000-01-01T00:00:00.000Z")).toThrow("TRUST_TIMESTAMP"); expect(() => timestamp("-000001-01-01T00:00:00.000Z")).toThrow("TRUST_TIMESTAMP");
  const { a, release, files, context } = fixtures(), next = createRelease(a, files, { now, subject: release.manifest.subject, predecessor: hash(canonical(release.manifest)) });
  expect(verifyHistory([release, next], context)).toMatchObject({ links: 1, latest: "not-established" }); expect(() => verifyHistory([next, release], context)).toThrow("TRUST_HISTORY_LINK");
});
test("copied, moved, or redefined rags cannot preserve verified provenance", () => {
  const { a, release, context, files } = fixtures();
  for (const mutate of [(r: any) => { r.manifest.claims.source = r.manifest.claims.source.replace("machine-produced", "human-authored"); }, (r: any) => { r.manifest.claims.protected[0].start++; }, (r: any) => { r.manifest.files[0].digest = hash("forgery"); }]) {
    const changed = structuredClone(release); mutate(changed); expect(() => verifyRelease(changed, context, verifyRenownClaims)).toThrow();
  }
  const moved = structuredClone(release.manifest.claims!); (moved.protected[0] as { start: number }).start++;
  expect(() => verifyRelease(createRelease(a, files, { now, claims: moved }), context, verifyRenownClaims)).toThrow("TRUST_OCCURRENCE_SCOPE");
  const unknown = structuredClone(release.manifest.claims!); const definition = "{<An unsupported meaning. ^definition>}", digest = hash(definition);
  (unknown.definitions as any)[0] = { source: definition, digest }; (unknown.protected[0] as any).definitionDigest = digest;
  expect(verifyRelease(createRelease(a, files, { now, claims: unknown }), context, verifyRenownClaims).verification.semantics).toBe("unverified");
});
test("delegation rejects widening, missing ancestors, ancestor revocation, and unpinned roots", () => {
  const { a, b, bob, charlie, context, release } = fixtures();
  const parent = createGrant(a, release, bob.house, { now, expiresAt, operations: ["read", "delegate"], remainingDepth: 1 });
  const child = createGrant(b, release, charlie.house, { now, expiresAt, parent }), ctx = { ...context, release, recipient: charlie.house, parents: new Map([[grantId(parent), parent]]) };
  expect(verifyGrant(child, ctx)).toEqual(child);
  expect(() => createGrant(b, release, charlie.house, { now, expiresAt, parent, operations: ["read", "publish"] })).toThrow("TRUST_GRANT_WIDENING");
  expect(() => verifyGrant(child, { ...ctx, parents: new Map() })).toThrow();
  expect(() => verifyGrant(child, { ...ctx, revoked: new Set([grantId(parent)]) })).toThrow();
  expect(() => verifyGrant(child, { ...ctx, pinnedRoots: new Map() })).toThrow();
  expect(() => verifyGrant(child, { ...ctx, now: expiresAt })).toThrow();
});
test("root status and device rotation reject rollback and retain historical signature evidence", async () => {
  const { alice, a, context, release } = fixtures(), key = await createTransportIdentity();
  const peer = createPeer(a, key.publicKey, 1, now), rotated = delegateDevice(alice, "tool-a", now, expiresAt, 2), next = createPeer(rotated, (await createTransportIdentity()).publicKey, 2, now);
  expect(verifyPeer(next, context, peer)).toEqual(next); expect(() => verifyPeer(peer, context, next)).toThrow("TRUST_CONTACT_ROLLBACK");
  const status = verifyRootStatus(signRootStatus(alice, 1, now, [certificate(a).serial]), alice.publicKey);
  expect(() => verifyRootStatus(signRootStatus(alice, 0, now, []), alice.publicKey, status)).toThrow("TRUST_STATUS_ROLLBACK");
  expect(verifyRelease(release, { ...context, status }, verifyRenownClaims).verification).toMatchObject({ signature: "verified", keyStatus: "revoked" });
});
test("wrong recipients, altered chunks, reordered frames, and trailing bytes never commit", async () => {
  const { bob, a, b, release, context } = fixtures(), key = await createTransportIdentity(), peer = createPeer(b, key.publicKey, 1, now), grant = createGrant(a, release, bob.house, { now, expiresAt });
  const frames: Buffer[] = []; for await (const part of sealTransfer({ schema: "trust-transfer@1", release, grant, parents: [] }, peer, () => (async function* () { yield Buffer.from("payload"); })())) frames.push(part);
  const wire = Buffer.concat(frames), changed = Buffer.from(wire); changed[changed.length - 24] = changed[changed.length - 24]! ^ 1;
  for (const corrupted of [changed, Buffer.concat([...frames.slice(0, 2), frames[3]!, frames[2]!, ...frames.slice(4)]), Buffer.concat([wire, Buffer.from([0])]), wire.subarray(0, wire.length - 8)]) {
    let committed = false, aborted = false; const sink: TransferSink = { async begin() {}, async write() {}, async commit() { committed = true; }, async abort() { aborted = true; } };
    await expect(openTransfer((async function* () { yield corrupted; })(), bob.house, key, context, sink)).rejects.toThrow(); expect(committed).toBe(false); expect(aborted).toBe(true);
  }
  const sink: TransferSink = { async begin() { throw new Error("unexpected"); }, async write() {}, async commit() {}, async abort() {} };
  await expect(openTransfer((async function* () { yield wire; })(), bob.house, await createTransportIdentity(), context, sink)).rejects.toThrow();
});
test("IPC caches identical requests and rejects identity spoofing, changed IDs, and unknown fields", async () => {
  let calls = 0; const service = { async list() { calls++; return { releases: [] }; } } as unknown as TrustService;
  const request = { schema: "trust-local-request@1", id: "r1", method: "list", params: {} }, outputs: any[] = [];
  const values = [request, request, { ...request, method: "release", params: { files: ["/forbidden"] } }, { ...request, id: "r2", principal: "owner" }, { ...request, id: "r3", params: { application: "wholenest" } }];
  await serveTrustIPC(service, (async function* () { for (const value of values) yield Buffer.from(canonical(value) + "\n"); })(), async line => { outputs.push(JSON.parse(line)); });
  expect(calls).toBe(1); expect(outputs[0]).toEqual(outputs[1]); expect(outputs.slice(2).map(value => value.ok)).toEqual([false, false, false]);
});
