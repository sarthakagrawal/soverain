import { test, expect } from "bun:test";
import { createIdentity } from "../src/identity.ts";
import { createEncryptionIdentity } from "../src/sealed-message.ts";
import { MeshNode, type MeshExchange } from "../src/mesh-node.ts";
import { entrustmentDigest } from "../src/grants.ts";
import { OWNER_DISCLOSURE } from "../src/projection.ts";
import { resourceKey } from "../src/address.ts";

test("owner-served reads cross authenticated encrypted transport without putting a snapshot in the grant", async () => {
  const now = "2026-09-08T12:00:00Z", storage = { save: async () => {} };
  const owner = new MeshNode(createIdentity(), await createEncryptionIdentity(), storage, () => now, () => {});
  const reader = new MeshNode(createIdentity(), await createEncryptionIdentity(), storage, () => now, () => {});
  await owner.acceptPeer(reader.card("https://reader.example/")); await reader.acceptPeer(owner.card("https://owner.example/"));
  const grant = await owner.entrust({ recipient: reader.identity.house, mode: "owner-query", resource: { houseId: owner.identity.house, kind: "documents", id: "idea" }, source: "#!renown/1.1\n{<an entrusted idea {<secret ^private>} ^evidence>}", disclosure: { ...OWNER_DISCLOSURE, deniedTags: ["private"] }, now, expiresAt: "2026-09-09T12:00:00Z", operations: ["mesh.read", "mesh.query"], remainingDepth: 0 });
  expect(grant.projection).toBeNull(); expect(JSON.stringify(grant)).not.toContain("entrusted idea");
  const digest = await reader.acceptGrant(grant);
  let intercepted = "";
  const transport: MeshExchange = { exchange: async (_peer, message) => { intercepted += JSON.stringify(message); return owner.receive(message); } };
  const result = await reader.request(owner.identity.house, { operation: "read", grant: digest, query: "" }, transport);
  expect(JSON.stringify(result)).toContain("an entrusted idea"); expect(JSON.stringify(result)).not.toContain("secret");
  expect(intercepted).not.toContain("entrusted idea");
  const query = await reader.request(owner.identity.house, { operation: "query", grant: digest, query: "secret" }, transport);
  expect(query).toEqual({ schema: "trust-query@1", status: "complete", results: [] });
  await owner.revoke(entrustmentDigest(grant));
  await expect(reader.request(owner.identity.house, { operation: "read", grant: digest, query: "" }, transport)).rejects.toThrow("TRUST_UNAVAILABLE");
});

for (const mode of ["hosted", "owner-query"] as const) test(`${mode}: owner, two harbors and reader preserve nested privacy without disclosing ancestor snapshots`, async () => {
  const now = "2026-09-08T12:00:00Z", nodes = await Promise.all(Array.from({ length: 4 }, async () => new MeshNode(createIdentity(), await createEncryptionIdentity(), { save: async () => {} }, () => now, () => {})));
  const [owner, harbor, upper, reader] = nodes as [MeshNode, MeshNode, MeshNode, MeshNode];
  for (const node of nodes) for (const peer of nodes) if (node !== peer) await node.acceptPeer(peer.card(`https://${peer.identity.house}.example/`));
  const transport: MeshExchange = { exchange: async (peer, message) => { const destination = nodes.find(node => node.identity.house === peer.house); if (!destination) throw new Error("offline"); return destination.receive(message); } };
  const resource = { houseId: owner.identity.house, kind: "documents" as const, id: "nested" }, address = resourceKey(resource);
  const first = await owner.entrust({ recipient: harbor.identity.house, mode, resource, source: "#!renown/1.1\n{<Open knowledge {<owner secret ^private>} {<harbor secret ^harbor>} {<upper secret ^upper>} ^claim>}", disclosure: { ...OWNER_DISCLOSURE, deniedTags: ["private"] }, now, expiresAt: "2026-09-09T12:00:00Z", operations: ["mesh.read", "mesh.query", "mesh.entrust"], remainingDepth: 2 }, transport);
  await harbor.acceptGrant(first);
  const harborView = await harbor.readAccepted(address, transport);
  const second = await harbor.entrust({ recipient: upper.identity.house, mode, resource, source: harborView.source, disclosure: { ...OWNER_DISCLOSURE, deniedTags: ["harbor"] }, now, expiresAt: "2026-09-09T11:00:00Z", operations: ["mesh.read", "mesh.query", "mesh.entrust"], remainingDepth: 1, parent: harbor.acceptedGrant(address)! }, transport);
  const secondBundle = harbor.exportGrant(entrustmentDigest(second));
  expect(secondBundle.parents.every(parent => parent.projection === null)).toBe(true);
  expect(JSON.stringify(secondBundle)).not.toContain("harbor secret");
  await upper.acceptGrant(second, secondBundle.parents);
  const upperView = await upper.readAccepted(address, transport);
  const third = await upper.entrust({ recipient: reader.identity.house, mode, resource, source: upperView.source, disclosure: { ...OWNER_DISCLOSURE, deniedTags: ["upper"] }, now, expiresAt: "2026-09-09T10:00:00Z", operations: ["mesh.read", "mesh.query"], remainingDepth: 0, parent: upper.acceptedGrant(address)! }, transport);
  const thirdBundle = upper.exportGrant(entrustmentDigest(third));
  expect(thirdBundle.parents.every(parent => parent.projection === null)).toBe(true);
  expect(JSON.stringify(thirdBundle)).not.toContain("secret");
  await reader.acceptGrant(third, thirdBundle.parents);
  const final = await reader.readAccepted(address, transport);
  expect(final.source).toContain("Open knowledge"); expect(JSON.stringify(final)).not.toContain("secret");
  await owner.revoke(entrustmentDigest(first), transport);
  /** {<This transport fixture drives the durable deliveries that the native service pumps automatically. The assertion concerns a received revocation; offline hosted copies cannot learn a remote change before delivery. ^contract ^revocation-delivery>} */
  await harbor.flushRevocations(transport); await upper.flushRevocations(transport);
  await expect(reader.readAccepted(address, transport)).rejects.toThrow();
});


test("sparse hosted delegation forwards revocation through restored harbor queues and permits an offline retry", async () => {
  const now = "2026-09-08T12:00:00Z", storage = { save: async () => {} };
  const nodes = await Promise.all(Array.from({ length: 4 }, async () => new MeshNode(createIdentity(), await createEncryptionIdentity(), storage, () => now, () => {})));
  for (let index = 0; index < nodes.length; index++) for (let peer = 0; peer < nodes.length; peer++) {
    if (peer < index || peer === index + 1) await nodes[index]!.acceptPeer(nodes[peer]!.card(`https://peer-${peer}.example/`));
  }
  let online = true;
  const transport: MeshExchange = { exchange: async (peer, message) => {
    if (!online) throw new Error("offline");
    const destination = nodes.find(node => node.identity.house === peer.house);
    if (!destination) throw new Error("unknown peer");
    return destination.receive(message);
  } };
  const owner = nodes[0]!, reader = nodes[3]!, resource = { houseId: owner.identity.house, kind: "documents" as const, id: "sparse" }, address = resourceKey(resource);
  const digests: string[] = [];
  for (let index = 0; index < 3; index++) {
    const issuer = nodes[index]!, parent = index ? issuer.acceptedGrant(address)! : undefined;
    const grant = await issuer.entrust({ recipient: nodes[index + 1]!.identity.house, mode: "hosted", resource, source: parent?.projection.source ?? "{<Sparse entrusted knowledge ^evidence>}", disclosure: OWNER_DISCLOSURE, now, expiresAt: "2026-09-09T12:00:00Z", operations: ["mesh.read", "mesh.entrust"], remainingDepth: 2 - index, ...(parent ? { parent } : {}) }, transport);
    const digest = entrustmentDigest(grant), bundle = issuer.exportGrant(digest);
    digests.push(digest); await nodes[index + 1]!.acceptGrant(bundle.grant, bundle.parents);
  }
  expect((await reader.readAccepted(address, transport)).source).toContain("Sparse entrusted knowledge");
  online = false; await owner.revoke(digests[0]!, transport);
  expect(owner.snapshot().pendingRevocations).toHaveLength(1);
  online = true; await owner.revoke(digests[0]!, transport);
  expect(owner.snapshot().pendingRevocations).toHaveLength(0);
  expect(nodes[1]!.snapshot().pendingRevocations.some(item => item.digest === digests[1])).toBe(true);
  const harbor = nodes[1]!;
  nodes[1] = new MeshNode(harbor.identity, harbor.encryption, storage, () => now, () => {}, harbor.snapshot());
  await nodes[1]!.flushRevocations(transport); await nodes[2]!.flushRevocations(transport);
  await expect(reader.readAccepted(address, transport)).rejects.toThrow("TRUST_UNAVAILABLE");
  expect(nodes.every(node => node.snapshot().pendingRevocations.length === 0)).toBe(true);
});

test("revocation stays queued until the recipient actually records it", async () => {
  const now = "2026-09-08T12:00:00Z", storage = { save: async () => {} };
  const owner = new MeshNode(createIdentity(), await createEncryptionIdentity(), storage, () => now, () => {}), reader = new MeshNode(createIdentity(), await createEncryptionIdentity(), storage, () => now, () => {});
  await owner.acceptPeer(reader.card("https://reader.example/")); await reader.acceptPeer(owner.card("https://owner.example/"));
  const transport: MeshExchange = { exchange: async (_peer, message) => reader.receive(message) };
  const resource = { houseId: owner.identity.house, kind: "documents" as const, id: "later" };
  const grant = await owner.entrust({ recipient: reader.identity.house, mode: "hosted", resource, source: "{<A delayed grant ^evidence>}", disclosure: OWNER_DISCLOSURE, now, expiresAt: "2026-09-09T12:00:00Z", operations: ["mesh.read"], remainingDepth: 0 });
  await owner.revoke(entrustmentDigest(grant), transport);
  expect(owner.snapshot().pendingRevocations).toHaveLength(1);
  await reader.acceptGrant(grant); await owner.flushRevocations(transport);
  expect(owner.snapshot().pendingRevocations).toHaveLength(0);
  await expect(reader.readAccepted(resourceKey(resource), transport)).rejects.toThrow("TRUST_UNAVAILABLE");
});
