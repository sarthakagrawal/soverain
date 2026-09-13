import { test, expect } from "bun:test";
import { mkdtemp, writeFile, realpath, rm, mkdir } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { randomBytes } from "node:crypto";
import { NativeMeshService } from "../src/native-service.ts";
import type { MeshExchange } from "../src/mesh-node.ts";
import { EncryptedLocalState } from "../src/local-state.ts";
import { DEFAULT_READING_HUE } from "../../chromatic/src/reading.ts";

test("native query relevance has canonical witnesses and local reads stop when audit storage fails or a disk is excluded", async () => {
  const directory = await realpath(await mkdtemp(join(tmpdir(), "trust-local-gate-"))), key = randomBytes(32);
  let auditUnavailable = false;
  class TestState extends EncryptedLocalState { override appendAudit(record: unknown): void { if (auditUnavailable) throw new Error("AUDIT_UNAVAILABLE"); super.appendAudit(record); } }
  const state = new TestState(join(directory, "state"), key); let native: NativeMeshService | null = null;
  try {
    await writeFile(join(directory, "a.rn"), "{<One source ^evidence>}\n");
    await writeFile(join(directory, "b.rn"), "{<First source ^evidence>}\n{<Second source ^evidence>}\n");
    native = await NativeMeshService.create({ state, key, disks: async () => [{ id: "local", path: directory, label: "Local", local: true, authorized: true }], hueSource: DEFAULT_READING_HUE });
    let result = await native.handle({ method: "library" });
    for (let attempt = 0; attempt < 100 && result.scan?.running; attempt++) { await new Promise(resolve => setTimeout(resolve, 5)); result = await native.handle({ method: "library" }); }
    await native.handle({ method: "save-lens", definition: { id: "sources", name: "Sources", include: ["evidence"], exclude: [], order: "relevance", evaluatorHouse: null, hue: "evidence" } });
    const selected = await native.handle({ method: "library", query: "^evidence", address: "trust://local/library?lens=sources" });
    expect(selected.library?.items.map(item => item.title)).toEqual(["b", "a"]);
    expect(selected.ordering).toContain("matching passages");
    const { createIdentity } = await import("../src/identity.ts"), { signAlias } = await import("../src/names.ts"), namingAuthority = createIdentity();
    await native.handle({ method: "pin-alias-authority", authority: { namespace: "trust", signingKey: namingAuthority.publicKey } });
    await native.handle({ method: "accept-alias", envelope: JSON.stringify(signAlias(namingAuthority, { schema: "trust-alias@1", alias: "my-house.trust", house: selected.house, serial: 1, expiresAt: new Date(Date.now() + 60_000).toISOString(), publicOrigin: null }, new Date().toISOString())) });
    for (const authority of [selected.house, "my-house.trust"]) for (const selection of [{ query: "^private" }, { tags: ["private"] }, { folder: "/missing-folder" }]) expect((await native.handle({ method: "resolve", address: `trust://${authority}/library?lens=sources`, ...selection })).library?.total).toBe(0);
    const address = selected.library!.items[0]!.address;
    auditUnavailable = true;
    await expect(native.handle({ method: "resolve", address })).rejects.toThrow("AUDIT_UNAVAILABLE");
    await expect(native.handle({ method: "library", query: "^evidence" })).rejects.toThrow("AUDIT_UNAVAILABLE");
    auditUnavailable = false;
    await native.handle({ method: "settings", settings: { excludedDisks: ["local"] } });
    expect((await native.handle({ method: "library" })).library?.total).toBe(0);
    await expect(native.handle({ method: "resolve", address })).rejects.toThrow();
  } finally { await native?.close(); state.close(); await rm(directory, { recursive: true, force: true }); }
});

test("native browser contract discovers real files, reads opaque routes, changes hue and persists home settings", async () => {
  const directory = await realpath(await mkdtemp(join(tmpdir(), "trust-native-")));
  const services: NativeMeshService[] = [];
  try {
    await writeFile(join(directory, "test.rn"), "#!renown/1.1\n# A local idea\n{<Careful reading ^evidence>}\n");
    const key = randomBytes(32), state = new EncryptedLocalState(join(directory, "state"), key);
    const options = { state, key, disks: async () => [{ id: "disk", path: directory, label: "Test", local: true, authorized: true }], hueSource: DEFAULT_READING_HUE };
    const native = await NativeMeshService.create(options); services.push(native);
    let reply = await native.handle({ method: "library" });
    for (let attempt = 0; attempt < 100 && reply.scan?.running; attempt++) { await new Promise(resolve => setTimeout(resolve, 5)); reply = await native.handle({ method: "library" }); }
    expect(reply.library?.total).toBe(1); expect(reply.settings.home).toBe("trust://local/library");
    expect((await native.handle({ method: "library", query: "^evidence" })).library?.total).toBe(1);
    expect((await native.handle({ method: "library", query: "^private" })).library?.total).toBe(0);
    const address = reply.library!.items[0]!.address;
    const resource = await native.handle({ method: "resolve", address });
    expect(resource.resource?.source).toContain("Careful reading"); expect(resource.resource?.title).toBe("A local idea");
    const evidence = await native.handle({ method: "resolve", address: address + "&hue=evidence" });
    expect(evidence.resource?.presentation.hue.id).toBe("evidence");
    expect(evidence.resource?.presentation.passages[0]?.emphasized).toBe(true);
    await native.handle({ method: "save-resource", kind: "hues", id: "my-reading", source: DEFAULT_READING_HUE.replace('label: "Evidence"', 'label: "My evidence"') });
    const customHue = `trust://local/hues/my-reading`, customAddress = address + "&hue=" + encodeURIComponent(customHue) + "&view=evidence";
    const custom = await native.handle({ method: "resolve", address: customAddress });
    expect(custom.resource?.presentation.hue.id).toBe("evidence");
    expect(custom.resource?.address).toBe(customAddress);
    const homeAddress = "trust://local/library?lens=all&hue=" + encodeURIComponent(customHue) + "&view=evidence";
    const home = await native.handle({ method: "library", address: homeAddress });
    expect(new URL(home.library!.items[0]!.address).searchParams.get("hue")).toBe(customHue);
    expect(new URL(home.library!.items[0]!.address).searchParams.get("lens")).toBe("all");
    expect((await native.handle({ method: "resolve", address: homeAddress })).library?.items).toEqual(home.library?.items);
    await expect(native.handle({ method: "resolve", address: address + "&view=evidence" })).rejects.toThrow("TRUST_VIEW_REQUIRES_HUE");
    await expect(native.handle({ method: "resolve", address: address.replace(/rev=[a-f0-9]+/, `rev=${"0".repeat(64)}`) })).rejects.toThrow("TRUST_EDITION_UNAVAILABLE");
    await native.handle({ method: "settings", settings: { home: "https://example.com/", view: "files", theme: "dark" } });
    const restarted = await NativeMeshService.create(options), settings = await restarted.handle({ method: "settings" }); services.push(restarted);
    expect(settings.settings.home).toBe("https://example.com/"); expect(settings.settings.view).toBe("files"); expect(settings.house).toBe(reply.house);
    await expect(native.handle({ method: "validate-address", address: "trust://local/../private" })).rejects.toThrow();
  } finally { await Promise.all(services.map(service => service.close())); await rm(directory, { recursive: true, force: true }); }
});

test("native sharing previews pin a narrowed edition; harbors never open the local library and public artifacts stay separate", async () => {
  const directory = await realpath(await mkdtemp(join(tmpdir(), "trust-native-flow-"))), services: NativeMeshService[] = [];
  try {
    const { mkdir } = await import("node:fs/promises"), { ReleasedArtifactStore } = await import("../src/public-store.ts"), { publicArtifactHandler } = await import("../src/http.ts"), { authorLens } = await import("../src/lens.ts");
    const ownerRoot = join(directory, "owner"), harborRoot = join(directory, "harbor"), publicDirectory = join(directory, "public");
    await Promise.all([mkdir(ownerRoot), mkdir(harborRoot), mkdir(publicDirectory)]);
    await writeFile(join(ownerRoot, "idea.rn"), "#!renown/1.1\n{<An open idea {<OWNER-SECRET ^private>} {<HARBOR-SECRET ^harbor>} ^evidence>}\n");
    await writeFile(join(ownerRoot, "broken.rn"), "#!renown/99\n{<Unparsed ^evidence>}\n");
    const now = "2026-09-09T00:00:00.000Z", destinations = new Map<string, NativeMeshService>();
    const transport = { exchange: async (peer: { house: string }, message: Parameters<NativeMeshService["receive"]>[0]) => { const destination = destinations.get(peer.house); if (!destination) throw new Error("offline"); return destination.receive(message); } };
    for (const root of [ownerRoot, harborRoot]) {
      const key = randomBytes(32), service = await NativeMeshService.create({ state: new EncryptedLocalState(join(root, "state"), key), key, disks: async () => [{ id: root, path: root, label: "Local", local: true, authorized: true }], hueSource: DEFAULT_READING_HUE, clock: () => now, transport, publications: new ReleasedArtifactStore(publicDirectory, true) });
      services.push(service); destinations.set((await service.handle({ method: "settings" })).house, service);
    }
    const owner = services[0]!, harbor = services[1]!;
    let library = await owner.handle({ method: "library" });
    for (let attempt = 0; attempt < 100 && library.scan?.running; attempt++) { await new Promise(resolve => setTimeout(resolve, 5)); library = await owner.handle({ method: "library" }); }
    expect(library.library?.total).toBe(2);
    expect((await owner.handle({ method: "library", query: "^evidence" })).library?.total).toBe(1);
    const invalid = library.library!.items.find(item => item.diagnostic)!;
    const invalidRead = await owner.handle({ method: "resolve", address: invalid.address }); expect(invalidRead.resource?.projection).toBeNull(); expect(invalidRead.resource?.source).toContain("renown/99");
    await expect(owner.handle({ method: "preview-disclosure", address: invalid.address, deniedTags: [] })).rejects.toThrow("TRUST_RESOURCE_UNAVAILABLE");
    const address = library.library!.items.find(item => !item.diagnostic)!.address;
    const ownerCard = await owner.handle({ method: "invitation", endpoint: "https://owner.example/" }), harborCard = await harbor.handle({ method: "invitation", endpoint: "https://harbor.example/" });
    await owner.handle({ method: "accept-peer", invitation: harborCard.exported! }); await harbor.handle({ method: "accept-peer", invitation: ownerCard.exported! });
    const preview = (await owner.handle({ method: "preview-disclosure", address, deniedTags: ["private"] })).preview!;
    expect(preview.source).not.toContain("OWNER-SECRET");
    const exported = await owner.handle({ method: "entrust", address, preview: preview.id, recipient: harborCard.house, mode: "hosted", expiresAt: "2026-09-10T00:00:00.000Z", deniedTags: ["private"], remainingDepth: 1, allowPublication: true });
    await harbor.handle({ method: "accept-grant", grant: exported.exported! });
    const remote = await harbor.handle({ method: "resolve", address: `trust://${ownerCard.house}/library` });
    expect(remote.library).toBeUndefined(); expect(remote.remoteHouse).toBe(ownerCard.house); expect(remote.resources).toHaveLength(1);
    const remoteAddress = remote.resources![0]!.address;
    const read = await harbor.handle({ method: "resolve", address: remoteAddress }); expect(read.resource?.source).toContain("HARBOR-SECRET"); expect(read.resource?.source).not.toContain("OWNER-SECRET");
    const scopes = await harbor.handle({ method: "resources", kind: "scopes" }), scope = scopes.resources!.find(resource => resource.id.startsWith("grant-"))!;
    expect((await harbor.handle({ method: "resolve", address: scope.address })).resource?.source).toContain("mesh.publish");
    await owner.handle({ method: "save-resource", kind: "collections", id: "reading", source: "{<A reading path [Library](trust://local/library) ^collection>}" });
    const collection = await owner.handle({ method: "resolve", address: "trust://local/collections/reading" }); expect(collection.resource?.links[0]?.address).toBe("trust://local/library");
    await owner.handle({ method: "save-resource", kind: "lenses", id: "proof", source: authorLens({ id: "proof", name: "Proof", include: ["evidence"], exclude: [], order: "relevance", evaluatorHouse: null, hue: "evidence" }) });
    expect((await owner.handle({ method: "resolve", address: address + "&lens=" + encodeURIComponent("trust://local/lenses/proof") })).resource?.presentation.hue.id).toBe("evidence");
    expect((await owner.handle({ method: "resolve", address: "trust://local/hues/reading" })).resource?.source).toBe(DEFAULT_READING_HUE);
    const publicPreview = (await harbor.handle({ method: "preview-disclosure", address: remoteAddress, deniedTags: ["harbor"] })).preview!;
    const prepared = (await harbor.handle({ method: "prepare-publication", preview: publicPreview.id, title: "Open idea", lenses: [], includeWill: false })).publication!;
    expect(JSON.stringify(prepared)).not.toContain("SECRET");
    const gateway = await publicArtifactHandler(publicDirectory, "https://public.example");
    expect((await gateway.handle(new Request(`https://public.example/p/${prepared.id}`))).status).toBe(404);
    await harbor.handle({ method: "publish", id: prepared.id });
    const response = await gateway.handle(new Request(`https://public.example/p/${prepared.id}/source.rn`)); expect(response.status).toBe(200); expect(await response.text()).not.toContain("SECRET");
    await harbor.handle({ method: "withdraw", id: prepared.id }); expect((await gateway.handle(new Request(`https://public.example/p/${prepared.id}`))).status).toBe(404); gateway.close();
  } finally { await Promise.all(services.map(service => service.close())); await rm(directory, { recursive: true, force: true }); }
});


for (const scenario of ["document-revoked", "document-replaced", "document-expired", "lens-revoked", "hue-revoked"] as const) test(`native final release rejects ${scenario} during presentation loading`, async () => {
  const { MeshNode } = await import("../src/mesh-node.ts");
  const { createIdentity } = await import("../src/identity.ts"), { createEncryptionIdentity } = await import("../src/sealed-message.ts");
  const { OWNER_DISCLOSURE } = await import("../src/projection.ts"), { entrustmentDigest } = await import("../src/grants.ts");
  const { resourceKey } = await import("../src/address.ts"), { authorLens } = await import("../src/lens.ts");
  let now = "2026-09-10T12:00:00.000Z", armed = false, replies = 0;
  const owner = new MeshNode(createIdentity(), await createEncryptionIdentity(), { save: async () => {} }, () => now, () => {});
  let reader!: NativeMeshService, change: () => Promise<void> = async () => {};
  const transport: MeshExchange = { exchange: async (peer, message) => {
    if (peer.house !== owner.identity.house) return reader.receive(message);
    const response = await owner.receive(message); replies++;
    if (armed && replies === (scenario.startsWith("document") ? 1 : 2)) { armed = false; await change(); }
    return response;
  } };
  reader = await NativeMeshService.create({ state: null, key: new Uint8Array(32), disks: async () => [], hueSource: DEFAULT_READING_HUE, clock: () => now, transport });
  try {
    const card = JSON.parse((await reader.handle({ method: "invitation", endpoint: "https://reader.example/" })).exported!);
    await owner.acceptPeer(card); await reader.handle({ method: "accept-peer", invitation: JSON.stringify(owner.card("https://owner.example/")) });
    const document = { houseId: owner.identity.house, kind: "documents" as const, id: "race" };
    const input = { recipient: card.house, mode: "hosted" as const, resource: document, source: "{<A bounded edition ^evidence>}", disclosure: OWNER_DISCLOSURE, now, expiresAt: scenario === "document-expired" ? "2026-09-10T12:00:01.000Z" : "2026-09-12T00:00:00.000Z", operations: ["mesh.read" as const], remainingDepth: 0 };
    const documentGrant = await owner.entrust(input); await reader.handle({ method: "accept-grant", grant: JSON.stringify(documentGrant) });
    const lensResource = { houseId: owner.identity.house, kind: "lenses" as const, id: "delayed" }, hueResource = { houseId: owner.identity.house, kind: "hues" as const, id: "delayed" };
    const lensGrant = await owner.entrust({ ...input, resource: lensResource, mode: "owner-query", expiresAt: "2026-09-12T00:00:00.000Z", source: authorLens({ id: "delayed", name: "Evidence", include: ["evidence"], exclude: [], order: "relevance", evaluatorHouse: null, hue: "evidence" }) });
    const hueGrant = await owner.entrust({ ...input, resource: hueResource, mode: "owner-query", expiresAt: "2026-09-12T00:00:00.000Z", source: DEFAULT_READING_HUE });
    for (const grant of [lensGrant, hueGrant]) await reader.handle({ method: "accept-grant", grant: JSON.stringify(grant) });
    change = async () => {
      if (scenario === "document-expired") { now = "2026-09-10T12:00:02.000Z"; return; }
      const target = scenario === "lens-revoked" ? lensGrant : scenario === "hue-revoked" ? hueGrant : documentGrant;
      await owner.revoke(entrustmentDigest(target), transport);
      if (scenario === "document-replaced") await reader.handle({ method: "accept-grant", grant: JSON.stringify(await owner.entrust(input)) });
    };
    const address = resourceKey(document) + "?lens=" + encodeURIComponent(resourceKey(lensResource)) + (scenario.startsWith("document") ? "" : "&hue=" + encodeURIComponent(resourceKey(hueResource)));
    armed = true;
    await expect(reader.handle({ method: "resolve", address })).rejects.toThrow("TRUST_UNAVAILABLE");
    expect(armed).toBe(false);
    if (scenario === "document-replaced") expect((await reader.handle({ method: "resolve", address: resourceKey(document) })).resource?.source).toContain("bounded edition");
  } finally { await reader.close(); }
});

test("native library and local reader recheck excluded disks after a remote lens resolves", async () => {
  const { MeshNode } = await import("../src/mesh-node.ts"), { createIdentity } = await import("../src/identity.ts");
  const { createEncryptionIdentity } = await import("../src/sealed-message.ts"), { OWNER_DISCLOSURE } = await import("../src/projection.ts");
  const { authorLens } = await import("../src/lens.ts"), { resourceKey } = await import("../src/address.ts");
  const directory = await realpath(await mkdtemp(join(tmpdir(), "mesh-disk-race-"))), now = "2026-09-10T12:00:00.000Z";
  const owner = new MeshNode(createIdentity(), await createEncryptionIdentity(), { save: async () => {} }, () => now, () => {});
  let native!: NativeMeshService, excludeDuringRead = false;
  const transport: MeshExchange = { exchange: async (_peer, message) => { const response = await owner.receive(message); if (excludeDuringRead) { excludeDuringRead = false; await native.handle({ method: "settings", settings: { excludedDisks: ["disk"] } }); } return response; } };
  try {
    await writeFile(join(directory, "idea.rn"), "{<A local idea ^evidence>}");
    native = await NativeMeshService.create({ state: null, key: new Uint8Array(32), disks: async () => [{ id: "disk", path: directory, label: "Disk", local: true, authorized: true }], hueSource: DEFAULT_READING_HUE, clock: () => now, transport });
    const card = JSON.parse((await native.handle({ method: "invitation", endpoint: "https://reader.example/" })).exported!);
    await owner.acceptPeer(card); await native.handle({ method: "accept-peer", invitation: JSON.stringify(owner.card("https://owner.example/")) });
    const resource = { houseId: owner.identity.house, kind: "lenses" as const, id: "delayed" };
    const grant = await owner.entrust({ recipient: card.house, mode: "owner-query", resource, source: authorLens({ id: "delayed", name: "Evidence", include: ["evidence"], exclude: [], order: "relevance", evaluatorHouse: null, hue: "evidence" }), disclosure: OWNER_DISCLOSURE, now, expiresAt: "2026-09-12T00:00:00.000Z", operations: ["mesh.read"], remainingDepth: 0 });
    await native.handle({ method: "accept-grant", grant: JSON.stringify(grant) });
    const waitForScan = async () => { let reply = await native.handle({ method: "library" }); for (let attempt = 0; attempt < 100 && reply.scan?.running; attempt++) { await new Promise(resolve => setTimeout(resolve, 5)); reply = await native.handle({ method: "library" }); } return reply; };
    let home = await waitForScan(); expect(home.library?.total).toBe(1);
    excludeDuringRead = true;
    await expect(native.handle({ method: "library", lens: resourceKey(resource) })).rejects.toThrow("TRUST_LIBRARY_CHANGED");
    expect((await native.handle({ method: "library" })).library?.total).toBe(0);
    await native.handle({ method: "settings", settings: { excludedDisks: [] } }); home = await waitForScan();
    excludeDuringRead = true;
    await expect(native.handle({ method: "resolve", address: home.library!.items[0]!.address + "&lens=" + encodeURIComponent(resourceKey(resource)) })).rejects.toThrow("TRUST_DISK_EXCLUDED");
  } finally { await native?.close(); await rm(directory, { recursive: true, force: true }); }
});

test("native startup retries persisted offline revocations", async () => {
  const directory = await realpath(await mkdtemp(join(tmpdir(), "mesh-revocation-restart-"))), key = randomBytes(32), state = new EncryptedLocalState(join(directory, "state"), key);
  const now = "2026-09-10T12:00:00.000Z"; let online = true, reader!: NativeMeshService, owner!: NativeMeshService;
  const transport = { exchange: async (_peer: unknown, message: Parameters<NativeMeshService["receive"]>[0]) => { if (!online) throw new Error("offline"); return reader.receive(message); } };
  const options = { state, key, disks: async () => [], hueSource: DEFAULT_READING_HUE, clock: () => now, transport };
  try {
    owner = await NativeMeshService.create(options); reader = await NativeMeshService.create({ ...options, state: null });
    const ownerCard = await owner.handle({ method: "invitation", endpoint: "https://owner.example/" }), readerCard = await reader.handle({ method: "invitation", endpoint: "https://reader.example/" });
    await owner.handle({ method: "accept-peer", invitation: readerCard.exported! }); await reader.handle({ method: "accept-peer", invitation: ownerCard.exported! });
    await owner.handle({ method: "save-resource", kind: "collections", id: "pending", source: "{<An entrusted collection ^evidence>}" });
    const localAddress = "trust://local/collections/pending", address = `trust://${ownerCard.house}/collections/pending`;
    const preview = (await owner.handle({ method: "preview-disclosure", address: localAddress, deniedTags: [] })).preview!;
    const exported = await owner.handle({ method: "entrust", address: localAddress, preview: preview.id, recipient: readerCard.house, mode: "hosted", expiresAt: "2026-09-12T00:00:00.000Z", deniedTags: [], remainingDepth: 0, allowPublication: false });
    await reader.handle({ method: "accept-grant", grant: exported.exported! });
    const digest = (await owner.handle({ method: "mesh" })).grants![0]!.digest;
    online = false; const pending = await owner.handle({ method: "revoke", digest });
    expect(pending.grants!.find(grant => grant.digest === digest)?.pendingRevocations).toBe(1);
    expect((await reader.handle({ method: "resolve", address })).resource?.source).toContain("entrusted collection");
    await owner.close(); online = true; owner = await NativeMeshService.create(options);
    for (let attempt = 0; attempt < 100; attempt++) { const mesh = await state.read<{ pendingRevocations: unknown[] }>("mesh"); if (!mesh?.pendingRevocations.length) break; await new Promise(resolve => setTimeout(resolve, 5)); }
    expect((await state.read<{ pendingRevocations: unknown[] }>("mesh"))!.pendingRevocations).toHaveLength(0);
    expect((await owner.handle({ method: "mesh" })).grants!.find(grant => grant.digest === digest)?.pendingRevocations).toBe(0);
    await expect(reader.handle({ method: "resolve", address })).rejects.toThrow("TRUST_UNAVAILABLE");
  } finally { await Promise.allSettled([owner?.close(), reader?.close()]); state.close(); await rm(directory, { recursive: true, force: true }); }
});

test("allowed readers cannot resolve excluded file identities through a cached link during refresh", async () => {
  const directory = await realpath(await mkdtemp(join(tmpdir(), "mesh-link-exclusion-"))), allowed = join(directory, "allowed"), hidden = join(directory, "hidden");
  let native: NativeMeshService | null = null, pause = false, resume!: () => void;
  const refresh = new Promise<void>(resolve => { resume = resolve; });
  try {
    await Promise.all([mkdir(allowed), mkdir(hidden)]);
    await writeFile(join(allowed, "public.rn"), "{<A visible note [Linked note](../hidden/secret.rn) ^evidence>}");
    await writeFile(join(hidden, "secret.rn"), "{<An excluded target ^private>}");
    native = await NativeMeshService.create({ state: null, key: new Uint8Array(32), hueSource: DEFAULT_READING_HUE, disks: async excluded => [allowed, hidden].map(path => ({ id: path, path, label: path, local: true, authorized: !excluded.includes(path) })), unavailableFile: async () => { if (pause) await refresh; return false; } });
    let home = await native.handle({ method: "library" });
    for (let attempt = 0; attempt < 100 && home.scan?.running; attempt++) { await new Promise(resolve => setTimeout(resolve, 5)); home = await native.handle({ method: "library" }); }
    expect(home.library?.total).toBe(2);
    const visible = home.library!.items.find(item => item.title === "public")!, excluded = home.library!.items.find(item => item.title === "secret")!;
    expect((await native.handle({ method: "resolve", address: visible.address })).resource?.links[0]?.address).toBe(excluded.address);
    pause = true; await native.handle({ method: "settings", settings: { excludedDisks: [hidden] } });
    const current = await native.handle({ method: "library" }); expect(current.scan?.running).toBe(true); expect(current.library?.total).toBe(1);
    const read = await native.handle({ method: "resolve", address: visible.address });
    expect(read.resource?.links[0]?.address).toBeNull();
    const excludedRoute = new URL(excluded.address);
    expect(JSON.stringify(read)).not.toContain(excludedRoute.pathname.split("/").at(-1)!);
    expect(JSON.stringify(read)).not.toContain(excludedRoute.searchParams.get("rev")!);
    await expect(native.handle({ method: "resolve", address: excluded.address })).rejects.toThrow("TRUST_DISK_EXCLUDED");
  } finally { resume(); await native?.close(); await rm(directory, { recursive: true, force: true }); }
});
