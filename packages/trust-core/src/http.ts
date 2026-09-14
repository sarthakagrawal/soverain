import { createServer, type ServerOptions } from "node:https";
import { Readable } from "node:stream";
import type { MeshNode } from "./mesh-node.js";
import type { SealedMessage } from "./sealed-message.js";
import { publicOrigin } from "./names.js";
import { canonicalJson, TrustError } from "./validation.js";
import { PublicationGateway, type PublicationOptions } from "./publication.js";
import { ReleasedArtifactStore } from "./public-store.js";

export async function boundedJson(request: Request, maximum = 16_000_000): Promise<unknown> {
  const declaredLength = request.headers.get("content-length");
  if (!/^application\/json(?:\s*;[^\r\n]*)?$/i.test(request.headers.get("content-type") ?? "") || (declaredLength !== null && (!/^\d+$/.test(declaredLength) || Number(declaredLength) > maximum))) throw new TrustError("TRUST_REQUEST_INVALID");
  const reader = request.body?.getReader(); if (!reader) throw new TrustError("TRUST_REQUEST_INVALID");
  const chunks: Uint8Array[] = []; let length = 0;
  for (;;) { const part = await reader.read(); if (part.done) break; length += part.value.length; if (length > maximum) { await reader.cancel(); throw new TrustError("TRUST_REQUEST_TOO_LARGE"); } chunks.push(part.value); }
  return JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(Buffer.concat(chunks)));
}

/** {<The private endpoint receives ciphertext only. A declared origin, bounded request, authenticated node and broker-gated response are required; no browser cookie, query parameter or HTTP header selects local authority. ^contract ^mesh-http>} */
export function meshHttpHandler(node: Pick<MeshNode, "receive">, origin: string): (request: Request) => Promise<Response> {
  const expected = publicOrigin(origin);
  return async request => {
    const url = new URL(request.url), headers = { "Content-Type": "application/json", "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" };
    if (url.origin !== expected || url.pathname !== "/mesh/v1/exchange" || url.search || request.headers.has("origin")) return new Response(null, { status: 404, headers });
    if (request.method !== "POST") return new Response(null, { status: 405, headers });
    try { const response = await node.receive(await boundedJson(request) as SealedMessage); return new Response(canonicalJson(response), { headers }); }
    catch { return new Response('{"error":"TRUST_UNAVAILABLE"}', { status: 403, headers }); }
  };
}

export interface TrustHttpsOptions { readonly origin: string; readonly hostname: string; readonly port: number; readonly tls: Pick<ServerOptions, "key" | "cert">; }
/** {<Only explicit local launch starts a listener. The native browser's privileged host remains stdio-only. TLS identity and domain configuration are supplied by the operator, not purchased or activated by the library. ^contract ^https-listener>} */
export async function listenTrustHttps(handler: (request: Request) => Response | Promise<Response>, options: TrustHttpsOptions): Promise<{ readonly port: number; close(): Promise<void> }> {
  const origin = publicOrigin(options.origin), expectedHost = new URL(origin).host;
  if (!options.tls.key || !options.tls.cert || !Number.isInteger(options.port) || options.port < 0 || options.port > 65535) throw new TrustError("TRUST_TLS_CONFIGURATION_REQUIRED");
  const server = createServer({ ...options.tls, minVersion: "TLSv1.3", maxHeaderSize: 16_384, requestTimeout: 35_000, headersTimeout: 10_000 }, async (incoming, outgoing) => {
    if (incoming.headers.host !== expectedHost || !incoming.url?.startsWith("/") || incoming.url.startsWith("//")) { outgoing.writeHead(421); outgoing.end(); return; }
    try {
      const init = { method: incoming.method ?? "GET", headers: incoming.headers as Record<string, string>, ...(["GET", "HEAD"].includes(incoming.method ?? "GET") ? {} : { body: Readable.toWeb(incoming) as unknown as ReadableStream, duplex: "half" as const }) };
      const response = await handler(new Request(new URL(incoming.url, origin).href, init));
      outgoing.writeHead(response.status, Object.fromEntries(response.headers));
      if (!response.body || incoming.method === "HEAD") { outgoing.end(); return; }
      const reader = response.body.getReader();
      try { for (;;) { const part = await reader.read(); if (part.done) break; if (outgoing.destroyed) { await reader.cancel(); break; } if (!outgoing.write(part.value)) await new Promise<void>((resolve, reject) => {
        const clean = () => { outgoing.off("drain", drained); outgoing.off("error", failed); outgoing.off("close", closed); };
        const drained = () => { clean(); resolve(); }, failed = (error: Error) => { clean(); reject(error); }, closed = () => failed(new Error("TRUST_RESPONSE_CLOSED"));
        outgoing.once("drain", drained); outgoing.once("error", failed); outgoing.once("close", closed);
      }); } } catch (error) { await reader.cancel().catch(() => {}); throw error; } finally { reader.releaseLock(); }
      outgoing.end();
    } catch { if (!outgoing.headersSent) outgoing.writeHead(500); outgoing.end(); }
  });
  server.on("clientError", (_error, socket) => socket.destroy());
  await new Promise<void>((resolve, reject) => { server.once("error", reject); server.listen(options.port, options.hostname, () => { server.off("error", reject); resolve(); }); });
  const address = server.address(); if (!address || typeof address === "string") throw new TrustError("TRUST_LISTENER_FAILED");
  return { port: address.port, close: () => new Promise<void>((resolve, reject) => { server.close(error => error ? reject(error) : resolve()); server.closeAllConnections(); }) };
}

export async function publicArtifactHandler(directory: string, origin: string, options: PublicationOptions = {}): Promise<{ handle(request: Request): Promise<Response>; close(): void }> {
  const expected = publicOrigin(origin), store = new ReleasedArtifactStore(directory), gateway = new PublicationGateway(store, options);
  let revision = await store.revision(); await gateway.restore(); let tail: Promise<unknown> = Promise.resolve();
  return {
    handle(request) {
      const result = tail.then(async () => {
        if (new URL(request.url).origin !== expected) return new Response(null, { status: 421 });
        try { const nextRevision = await store.revision(); if (nextRevision !== revision) { await gateway.restore(); revision = nextRevision; } return gateway.handle(request); } catch { return new Response("Public editions are temporarily unavailable.", { status: 503, headers: { "Cache-Control": "no-store" } }); }
      }); tail = result.catch(() => {}); return result;
    },
    close: () => gateway.close(),
  };
}
