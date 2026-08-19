import { randomBytes } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";

import { readJson } from "./canonical.ts";
import { parseProposalSet, type ProposalSet, type WorkflowState } from "./types.ts";
import { ReviewStore } from "./review-store.ts";
import type { WorkflowStore } from "./workflow-store.ts";

const MAX_BODY = 256 * 1024;

const mime: Readonly<Record<string, string>> = Object.freeze({
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
});

export interface ReviewServerOptions {
  readonly root: string;
  readonly workflow: WorkflowStore;
  readonly port?: number;
}

export function startReviewServer(options: ReviewServerOptions): { readonly server: ReturnType<typeof Bun.serve>; readonly url: string } {
  const state = options.workflow.read();
  if (state.status !== "awaiting-review") throw new Error(`review server requires awaiting-review, got ${state.status}`);
  const proposalSet = parseProposalSet(readJson<unknown>(resolve(options.workflow.runRoot, "proposal-set.json")));
  const dossier = readJson<unknown>(resolve(options.workflow.runRoot, "viewer/data.json"));
  const template = resolve(options.root, "products/shell-vibes/viewer");
  const token = randomBytes(24).toString("base64url");
  const store = new ReviewStore(options.root, state.runId);
  store.initialize(state, proposalSet, token);
  const port = options.port ?? 0;
  let origin = "";
  const server = Bun.serve({
    hostname: "127.0.0.1",
    port,
    async fetch(request) {
      const url = new URL(request.url);
      const response = (value: unknown, status = 200): Response => Response.json(value, { status, headers: { "cache-control": "no-store", "x-content-type-options": "nosniff", "content-security-policy": "default-src 'self'; script-src 'self'; style-src 'self'; connect-src 'self'; img-src 'none'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'" } });
      const sameOrigin = request.headers.get("origin") === null || request.headers.get("origin") === origin;
      if (!sameOrigin) return response({ error: "origin refused" }, 403);
      if (request.method !== "GET" && request.headers.get("x-shell-vibes-csrf") !== store.token()) return response({ error: "csrf refused" }, 403);
      if (url.pathname === "/api/run" && request.method === "GET") return response(dossier);
      if (url.pathname === "/api/review" && request.method === "GET") return response({ review: store.read() });
      if (url.pathname === "/api/review" && request.method === "POST") {
        const contentLength = Number(request.headers.get("content-length") ?? "0");
        if (!request.headers.get("content-type")?.startsWith("application/json")) return response({ error: "json required" }, 415);
        if (contentLength > MAX_BODY) return response({ error: "body too large" }, 413);
        const bytes = await request.text();
        if (Buffer.byteLength(bytes) > MAX_BODY) return response({ error: "body too large" }, 413);
        try {
          const payload = JSON.parse(bytes) as { expectedRevision?: unknown; review?: unknown };
          if (!Number.isInteger(payload.expectedRevision)) throw new Error("expectedRevision must be an integer");
          return response({ review: store.update(payload.review, payload.expectedRevision as number, proposalSet) });
        } catch (error) {
          const status = (error as { code?: string }).code === "STALE_REVIEW" ? 409 : 400;
          return response({ error: error instanceof Error ? error.message : String(error) }, status);
        }
      }
      if (url.pathname === "/session.js" && request.method === "GET") {
        return new Response(`window.SHELL_VIBES_SESSION=${JSON.stringify({ csrf: store.token(), runId: state.runId })};\n`, { headers: { "content-type": mime[".js"] ?? "text/javascript; charset=utf-8", "cache-control": "no-store", "content-security-policy": "default-src 'self'; script-src 'self'; style-src 'self'; connect-src 'self'; img-src 'none'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'" } });
      }
      const name = url.pathname === "/" ? "index.html" : url.pathname.slice(1);
      if (!/^(?:index\.html|styles\.css|app\.js)$/.test(name)) return response({ error: "not found" }, 404);
      const path = resolve(template, name);
      if (!existsSync(path)) return response({ error: "not found" }, 404);
      return new Response(readFileSync(path), { headers: { "content-type": mime[`.${name.split(".").pop()}`] ?? "application/octet-stream", "cache-control": "no-store", "x-content-type-options": "nosniff", "content-security-policy": "default-src 'self'; script-src 'self'; style-src 'self'; connect-src 'self'; img-src 'none'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'" } });
    },
  });
  origin = `http://127.0.0.1:${server.port}`;
  return Object.freeze({ server, url: origin });
}
