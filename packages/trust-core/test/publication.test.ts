import { expect, test } from "bun:test";
import { PublicationGateway, preparePublication, type PublicArtifact } from "../src/publication.ts";
import { createIdentity } from "../src/identity.ts";
import { projectDocument, OWNER_DISCLOSURE, contentDigest } from "../src/projection.ts";
import { LocalMeshBroker } from "../src/broker.ts";
import { resourceKey } from "../src/address.ts";
import { canonicalJson } from "../src/validation.ts";
import { authorLens } from "../src/lens.ts";
import { DEFAULT_READING_HUE } from "../../chromatic/src/reading.ts";

test("public Will lenses order released editions independently and reject malformed evaluation data", async () => {
  const house = createIdentity().house, now = "2026-09-09T00:00:00.000Z";
  const lens = authorLens({ id: "value", name: "Will through my house", include: ["evidence"], exclude: [], order: "will", evaluatorHouse: house, hue: "read" });
  const make = (id: string, title: string, exactValue: string | null) => {
    const resource = { houseId: house, kind: "documents" as const, id }, projection = projectDocument(`{<${title} ^evidence>}`, resource, [OWNER_DISCLOSURE]);
    return preparePublication(title, projection, [lens], now, { will: exactValue === null ? [] : [{ schema: "trust-will-view@1", resource: resourceKey(resource), evaluatorHouse: house, tide: `tide-${title}`, asOf: now, principle: "knowledge", principleRevision: "v1", principleDigest: projection.edition, status: "complete", exactValue, verification: "canonical-replay" }] });
  };
  const current = make("same", "Current", "1/1"), previous = make("same", "Previous", "100/1"), precise = make("precise", "Precise", "9007199254740993/9007199254740992"), unrated = make("unrated", "Unrated", null);
  const gateway = new PublicationGateway({ load: async () => [current, previous, precise, unrated], replace: async () => {} });
  try {
    await gateway.restore();
    const response = gateway.handle(new Request("https://public.example/index.json?lens=value"));
    expect(response.status).toBe(200);
    const body = await response.json() as { items: { title: string }[] };
    expect(body.items.map(item => item.title)).toEqual(["Previous", "Precise", "Current", "Unrated"]);
    expect(await gateway.handle(new Request("https://public.example/search?lens=value")).text()).toContain('name="lens"');
  } finally { gateway.close(); }
  const invalid = new PublicationGateway({ load: async () => [{ ...current, will: [{ ...current.will[0]!, exactValue: "2/2" }] }], replace: async () => {} });
  try { await expect(invalid.restore()).rejects.toThrow(); } finally { invalid.close(); }
});

test("public search, hues, source and provenance contain only the released projection; withdrawal removes the index", async () => {
  const house = createIdentity().house, now = "2026-09-09T00:00:00.000Z", resource = { houseId: house, kind: "documents" as const, id: "public-idea" };
  const projection = projectDocument("#!renown/1.1\n{<An open idea {<NEVER-DISCLOSE-THIS ^private ^secret-rag>} ^evidence>}\n", resource, [{ ...OWNER_DISCLOSURE, deniedTags: ["private"] }]);
  const lens = authorLens({ id: "evidence", name: "Evidence", include: ["evidence"], exclude: [], order: "relevance", evaluatorHouse: null, hue: "evidence" });
  const artifact = preparePublication("An idea", projection, [lens], now, { hues: [DEFAULT_READING_HUE] });
  let stored: readonly PublicArtifact[] = [], failWrites = false;
  const store = { load: async () => stored, replace: async (next: readonly PublicArtifact[]) => { if (failWrites) throw new Error("disk unavailable"); stored = structuredClone(next); } };
  const gateway = new PublicationGateway(store), audit: unknown[] = [];
  const broker = (payload: unknown, operation: "mesh.publish" | "mesh.revoke") => new LocalMeshBroker(house, { principal: house, permissions: [{ resource: resourceKey(resource), revision: contentDigest(canonicalJson(payload)), operations: [operation], expiresAt: "2026-09-10T00:00:00.000Z", grant: null }] }, () => ({ now, publicKey: () => null, parent: () => null, revoked: () => false }), record => audit.push(record));
  await gateway.release(artifact, broker(artifact, "mesh.publish"));
  expect(audit.length).toBeGreaterThanOrEqual(3);
  for (const path of ["/", "/index.json", `/p/${artifact.id}`, `/p/${artifact.id}?lens=evidence&hue=evidence`, `/p/${artifact.id}/source.rn`, `/p/${artifact.id}/provenance.json`]) {
    const response = gateway.handle(new Request(`https://public.example${path}`)), body = await response.text();
    expect(response.status).toBe(200); expect(body).not.toContain("NEVER-DISCLOSE-THIS"); expect(body).not.toContain("secret-rag");
    expect(response.headers.get("content-security-policy")).toContain("default-src 'none'");
  }
  expect(await gateway.handle(new Request("https://public.example/index.json?q=%5Eevidence")).json()).toMatchObject({ total: 1 });
  expect(await gateway.handle(new Request("https://public.example/index.json?q=%5Esecret-rag")).json()).toMatchObject({ total: 0 });
  expect(await gateway.handle(new Request(`https://public.example/p/${artifact.id}`, { method: "HEAD" })).text()).toBe("");
  expect(gateway.handle(new Request(`https://public.example/p/${artifact.id}?theme=dark`)).headers.get("set-cookie")).toContain("trust-theme=dark");
  const restarted = new PublicationGateway(store); await restarted.restore(); expect(restarted.list()).toHaveLength(1); restarted.close();
  failWrites = true;
  await expect(gateway.withdraw(artifact.id, broker({ withdraw: artifact.id }, "mesh.revoke"))).rejects.toThrow("disk unavailable");
  expect(gateway.handle(new Request(`https://public.example/p/${artifact.id}`)).status).toBe(200);
  failWrites = false; await gateway.withdraw(artifact.id, broker({ withdraw: artifact.id }, "mesh.revoke"));
  expect(gateway.handle(new Request(`https://public.example/p/${artifact.id}/source.rn`)).status).toBe(404);
  expect(await gateway.handle(new Request("https://public.example/index.json?q=%5Eevidence")).json()).toMatchObject({ total: 0 });
  gateway.close();
});

test("publication rejects forged projections, missing release authority and unexpected private metadata", async () => {
  const resource = { houseId: createIdentity().house, kind: "documents" as const, id: "idea" }, now = "2026-09-09T00:00:00.000Z";
  const artifact = preparePublication("Idea", projectDocument("{<Public ^open>}", resource, [OWNER_DISCLOSURE]), [], now);
  const broker = new LocalMeshBroker(resource.houseId, { principal: resource.houseId, permissions: [] }, () => ({ now, publicKey: () => null, parent: () => null, revoked: () => false }), () => {});
  const gateway = new PublicationGateway({ load: async () => [], replace: async () => {} });
  await expect(gateway.release(artifact, broker)).rejects.toThrow("TRUST_DENIED");
  await expect(gateway.release({ ...artifact, privatePath: "/private" } as PublicArtifact, broker)).rejects.toThrow();
  await expect(gateway.release({ ...artifact, projection: { ...artifact.projection, text: "forged" } }, broker)).rejects.toThrow("TRUST_PUBLICATION_PROJECTION_INVALID");
  gateway.close();
});
