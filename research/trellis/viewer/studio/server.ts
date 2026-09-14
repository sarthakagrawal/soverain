import { createHash } from "node:crypto";
import { realpath } from "node:fs/promises";
import { join, resolve } from "node:path";
import { fromRenown, projectGraph } from "./renown";
import { readGraph } from "./engine";

// {<This loopback server serves the local artifacts and translates explicit
// editor requests through the canonical parser. It writes no source files,
// executes no submitted code, and invokes no external effect. ^invariant>}
const root = await realpath(resolve(import.meta.dir, "../.."));
const port = Number(process.env.TRELLIS_STUDIO_PORT ?? "8874");
const json = (value: unknown, status = 200) => Response.json(value, { status, headers: { "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" } });
export async function handle(request: Request): Promise<Response> {
  const url = new URL(request.url);
  if (!(["127.0.0.1", "localhost"].includes(url.hostname))) return json({ error: "This is a local-only studio." }, 403);
  if (request.method === "POST" && ["/api/project", "/api/parse"].includes(url.pathname)) {
    const origin = request.headers.get("origin");
    if (origin && origin !== url.origin || request.headers.get("x-trellis-editor") !== "1" || !request.headers.get("content-type")?.startsWith("application/json")) return json({ error: "Use the local studio editor." }, 403);
    if (Number(request.headers.get("content-length")) > 1_500_000) return json({ error: "Request is too large." }, 413);
    try {
      if (!request.body) throw new Error("Missing editor request.");
      const reader = request.body.getReader();
      const chunks: Uint8Array[] = []; let size = 0;
      while (true) { const chunk = await reader.read(); if (chunk.done) break; size += chunk.value.length; if (size > 1_500_000) { await reader.cancel(); return json({ error: "Request is too large." }, 413); } chunks.push(chunk.value); }
      const body = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(Buffer.concat(chunks)));
      const result = url.pathname === "/api/project" ? projectGraph(readGraph(body.graph)) : typeof body.source === "string" ? fromRenown(body.source) : (() => { throw new Error("Supply Renown source text."); })();
      return json({ ...result, sha256: createHash("sha256").update(result.source).digest("hex") });
    } catch (error) { return json({ error: (error as Error).message }, 400); }
  }
  if (request.method !== "GET" && request.method !== "HEAD") return json({ error: "Method not available." }, 405);
  const paths: Record<string, string> = { "/": "studio.html", "/studio.html": "studio.html", "/viewer.html": "viewer.html" };
  if (url.pathname === "/favicon.ico") return new Response(null, { status: 204 });
  const file = paths[url.pathname];
  if (!file) return json({ error: "Not found." }, 404);
  const data = Bun.file(join(root, file));
  if (!await data.exists()) return json({ error: "Build the studio first." }, 404);
  return new Response(request.method === "HEAD" ? null : data, { headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" } });
}
if (import.meta.main) {
  Bun.serve({ hostname: "127.0.0.1", port, maxRequestBodySize: 1_500_000, fetch: handle });
  console.log(`Trellis graph studio: http://127.0.0.1:${port}/studio.html`);
}
