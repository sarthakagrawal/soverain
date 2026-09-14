import { expect, test } from "bun:test";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { execFileSync } from "node:child_process";
import { request as httpsRequest } from "node:https";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { MeshRelay, relayClient, type RelayState, type RelayOutbox } from "../src/relay.ts";
import { MeshNode, httpMeshExchange } from "../src/mesh-node.ts";
import { createIdentity, signMessage } from "../src/identity.ts";
import { createEncryptionIdentity } from "../src/sealed-message.ts";
import { OWNER_DISCLOSURE } from "../src/projection.ts";
import { listenTrustHttps, meshHttpHandler } from "../src/http.ts";

test("real HTTPS and outbound rendezvous return only authorized data through an encrypted relay", async () => {
  const directory = await mkdtemp(join(tmpdir(), "mesh-https-")), now = () => new Date().toISOString();
  let server: Awaited<ReturnType<typeof listenTrustHttps>> | undefined;
  const controller = new AbortController(); let worker: Promise<void> | undefined;
  try {
    const keyPath = join(directory, "test.key"), certPath = join(directory, "test.pem");
    execFileSync("openssl", ["req", "-x509", "-newkey", "rsa:2048", "-nodes", "-keyout", keyPath, "-out", certPath, "-days", "1", "-subj", "/CN=localhost", "-addext", "subjectAltName=DNS:localhost,DNS:mesh.example,DNS:attacker.invalid,IP:127.0.0.1"], { stdio: "ignore" });
    const key = await readFile(keyPath), cert = await readFile(certPath), origin = "https://mesh.example";
    const owner = new MeshNode(createIdentity(), await createEncryptionIdentity(), { save: async () => {} }, now, () => {});
    const reader = new MeshNode(createIdentity(), await createEncryptionIdentity(), { save: async () => {} }, now, () => {});
    await owner.acceptPeer(reader.card(`${origin}/`)); await reader.acceptPeer(owner.card(`${origin}/`));
    const grant = await owner.entrust({ recipient: reader.identity.house, mode: "owner-query", resource: { houseId: owner.identity.house, kind: "documents", id: "idea" }, source: "{<Visible through the mesh {<hidden-network-secret ^private>} ^evidence>}", disclosure: { ...OWNER_DISCLOSURE, deniedTags: ["private"] }, now: now(), expiresAt: new Date(Date.now() + 120_000).toISOString(), operations: ["mesh.read", "mesh.query"], remainingDepth: 0 });
    const digest = await reader.acceptGrant(grant), relayIdentity = createIdentity();
    let stored: RelayState | null = null; const snapshots: string[] = [];
    const relay = new MeshRelay(relayIdentity, [owner.card(`${origin}/`), reader.card(`${origin}/`)], { load: async () => stored, save: async state => { stored = structuredClone(state); snapshots.push(JSON.stringify(state)); } });
    const relayHandler = relay.handler(origin), directHandler = meshHttpHandler(owner, origin);
    server = await listenTrustHttps(request => new URL(request.url).pathname === "/mesh/v1/relay" ? relayHandler(request) : directHandler(request), { origin, hostname: "127.0.0.1", port: 0, tls: { key, cert } });
    const port = server.port;
    const fetcher = (async (url: URL | string, init: RequestInit = {}) => {
      const input = new URL(String(url));
      return new Promise<Response>((resolve, reject) => {
        const request = httpsRequest({ hostname: "127.0.0.1", servername: "localhost", port, ca: cert, path: input.pathname + input.search, method: init.method ?? "GET", headers: { ...Object.fromEntries(new Headers(init.headers)), host: input.host }, ...(init.signal ? { signal: init.signal } : {}) }, response => {
          const chunks: Buffer[] = []; response.on("data", part => chunks.push(Buffer.from(part))); response.once("error", reject); response.on("end", () => resolve(new Response(Buffer.concat(chunks), { status: response.statusCode ?? 500, headers: response.headers as Record<string, string> })));
        }); request.on("error", reject); request.end(typeof init.body === "string" ? init.body : undefined);
      });
    }) as typeof fetch;
    const direct = await reader.request(owner.identity.house, { operation: "read", grant: digest, query: "" }, httpMeshExchange(fetcher));
    expect(JSON.stringify(direct)).toContain("Visible through the mesh"); expect(JSON.stringify(direct)).not.toContain("hidden-network-secret");
    expect((await fetcher("https://attacker.invalid/mesh/v1/exchange", { method: "POST", body: "{}" })).status).toBe(421);
    const endpoint = { origin, signingKey: relayIdentity.publicKey }, ownerRelay = relayClient(owner.identity, endpoint, fetcher), readerRelay = relayClient(reader.identity, endpoint, fetcher);
    let outbox: Awaited<ReturnType<RelayOutbox["load"]>> = [];
    worker = ownerRelay.serve(owner, { load: async () => outbox, save: async entries => { outbox = structuredClone(entries); } }, controller.signal, () => {});
    const throughRelay = await reader.request(owner.identity.house, { operation: "read", grant: digest, query: "" }, readerRelay.transport);
    expect(throughRelay).toEqual(direct);
    expect(snapshots.join("\n")).not.toContain("Visible through the mesh"); expect(snapshots.join("\n")).not.toContain("hidden-network-secret");
    const signed = signMessage(reader.identity, { audience: relayIdentity.house, issuedAt: now(), expiresAt: new Date(Date.now() + 60_000).toISOString(), kind: "relay", body: { operation: "collect" } });
    await relay.receive(signed); await expect(relay.receive(signed)).rejects.toThrow("TRUST_REPLAY");
    const restarted = new MeshRelay(relayIdentity, [owner.card(`${origin}/`), reader.card(`${origin}/`)], { load: async () => stored, save: async state => { stored = state; } }); await restarted.restore();
    await expect(restarted.receive(signed)).rejects.toThrow("TRUST_REPLAY");
    controller.abort(); await worker; worker = undefined;
    const offline = new AbortController(); const timer = setTimeout(() => offline.abort(), 100);
    await expect(reader.request(owner.identity.house, { operation: "read", grant: digest, query: "" }, readerRelay.transport, offline.signal)).rejects.toThrow(); clearTimeout(timer);
  } finally { controller.abort(); await worker; await server?.close(); await rm(directory, { recursive: true, force: true }); }
}, 15_000);
