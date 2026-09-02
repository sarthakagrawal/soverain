import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { randomBytes, timingSafeEqual } from "node:crypto";

import type { AppPaths } from "./app-home.ts";
import { ensureAppPaths } from "./app-home.ts";
import { ShellVibesApplication, type ReviewInput } from "./app-workflow.ts";
import { engineBinaryPath, engineDoctor } from "./engine-bridge.ts";

export interface AppServerOptions {
  readonly port?: number;
  readonly hostname?: "127.0.0.1" | "localhost";
  readonly workspace?: string;
  readonly fixture?: boolean;
  readonly model?: string;
}

interface ErrorBody {
  readonly error: string;
  readonly code: string;
}

function json(value: unknown, status = 200, headers: HeadersInit = {}): Response {
  return new Response(JSON.stringify(value), { status, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", ...headers } });
}

async function body(request: Request): Promise<Record<string, unknown>> {
  const contentType = request.headers.get("content-type") ?? "";
  if (!contentType.toLowerCase().includes("application/json")) throw new Error("request body must be application/json");
  const value = await request.json();
  if (typeof value !== "object" || value === null || Array.isArray(value)) throw new Error("request body must be an object");
  return value as Record<string, unknown>;
}

function identifier(path: string, suffix = ""): string | null {
  const escaped = suffix.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const match = path.match(new RegExp(`^/api/runs/(sv-[a-z0-9-]+)${escaped}$`));
  return match?.[1] ?? null;
}

function token(paths: AppPaths): string {
  const path = join(paths.tokens, "csrf-token");
  if (!existsSync(path)) writeFileSync(path, `${randomBytes(32).toString("hex")}\n`, { mode: 0o600 });
  return readFileSync(path, "utf8").trim();
}

function validToken(request: Request, expected: string): boolean {
  const supplied = request.headers.get("x-shell-vibes-csrf") ?? "";
  const left = Buffer.from(supplied);
  const right = Buffer.from(expected);
  return left.length === right.length && timingSafeEqual(left, right);
}

function staticPath(pathname: string): string | null {
  const root = resolve(import.meta.dir, "../app");
  const file = pathname === "/" ? "index.html" : pathname.slice(1);
  if (!/^(?:index\.html|app\.js|styles\.css)$/.test(file)) return null;
  return join(root, file);
}

function mime(path: string): string {
  if (path.endsWith(".js")) return "text/javascript; charset=utf-8";
  if (path.endsWith(".css")) return "text/css; charset=utf-8";
  return "text/html; charset=utf-8";
}

export function startAppServer(paths: AppPaths, options: AppServerOptions = {}): ReturnType<typeof Bun.serve> {
  ensureAppPaths(paths);
  const app = new ShellVibesApplication(paths, {
    ...(options.fixture === undefined ? {} : { fixture: options.fixture }),
    ...(options.model === undefined ? {} : { model: options.model }),
  });
  const csrf = token(paths);
  const defaultWorkspace = resolve(options.workspace ?? process.cwd());
  const server = Bun.serve({
    hostname: options.hostname ?? "127.0.0.1",
    port: options.port ?? 4175,
    async fetch(request) {
      const url = new URL(request.url);
      const host = request.headers.get("host")?.split(":")[0] ?? "";
      if (host !== "127.0.0.1" && host !== "localhost") return json({ error: "Shell Vibes is loopback-only", code: "LOOPBACK_ONLY" } satisfies ErrorBody, 403);
      try {
        if (request.method === "GET" && url.pathname === "/api/bootstrap") {
          return json({ schema: "shell-vibes/bootstrap@1", version: "0.2.0", csrf, defaultWorkspace, privacy: "privacy-not-certified", runs: app.listRuns() });
        }
        if (request.method === "GET" && url.pathname === "/api/runs") return json({ runs: app.listRuns() });
        const plainRun = identifier(url.pathname);
        if (request.method === "GET" && plainRun !== null) return json(app.getRun(plainRun));
        if (request.method === "GET" && url.pathname === "/api/doctor") {
          return json({ schema: "shell-vibes/doctor@2", version: "0.2.0", engine: engineDoctor(), engineBinary: engineBinaryPath(), ledgerHead: app.ledger.ledgerHead(), loopbackOnly: true, provider: app.provider.fixture ? "fixture" : "codex", model: app.model, privateExecution: "privacy-not-certified", memoreCore: "unavailable; promotion discipline only" });
        }
        if (request.method !== "GET" && !validToken(request, csrf)) return json({ error: "CSRF token is missing or invalid", code: "CSRF" } satisfies ErrorBody, 403);
        if (request.method === "POST" && url.pathname === "/api/runs") {
          const value = await body(request);
          return json(app.startRun({ request: String(value.request ?? ""), workspace: String(value.workspace ?? defaultWorkspace), ...(typeof value.model === "string" ? { model: value.model } : {}) }), 201);
        }
        const questionRun = identifier(url.pathname, "/question");
        if (request.method === "POST" && questionRun !== null) {
          const value = await body(request);
          return json(app.answerQuestion(questionRun, String(value.answer ?? "")));
        }
        const reviewRun = identifier(url.pathname, "/review");
        if (request.method === "POST" && reviewRun !== null) {
          const value = await body(request);
          const expectedRevision = Number(value.expectedRevision);
          if (!Number.isInteger(expectedRevision) || expectedRevision < 0) throw new Error("expectedRevision must be a non-negative integer");
          return json(app.saveReview(reviewRun, expectedRevision, value.review as unknown as ReviewInput));
        }
        const schellingRun = identifier(url.pathname, "/schelling");
        if (request.method === "POST" && schellingRun !== null) return json(app.schellingOnce(schellingRun));
        const approvalRun = identifier(url.pathname, "/approval");
        if (request.method === "POST" && approvalRun !== null) return json(app.prepareApproval(approvalRun));
        const applyRun = identifier(url.pathname, "/apply");
        if (request.method === "POST" && applyRun !== null) {
          const value = await body(request);
          const approvalDigest = String(value.approvalDigest ?? "");
          if (String(value.confirmation ?? "") !== approvalDigest) throw new Error("exact apply confirmation does not match the approval digest");
          return json(app.apply(applyRun, approvalDigest));
        }
        const undoRun = identifier(url.pathname, "/undo");
        if (request.method === "POST" && undoRun !== null) return json(app.undo(undoRun));
        const asset = staticPath(url.pathname);
        if (request.method === "GET" && asset !== null && existsSync(asset)) return new Response(Bun.file(asset), { headers: { "content-type": mime(asset), "cache-control": "no-store", "content-security-policy": "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'", "x-content-type-options": "nosniff", "referrer-policy": "no-referrer" } });
        return json({ error: "Not found", code: "NOT_FOUND" } satisfies ErrorBody, 404);
      } catch (error) {
        const code = typeof error === "object" && error !== null && "code" in error ? String((error as { code: unknown }).code) : "INVALID_REQUEST";
        const status = code === "REVIEW_CONFLICT" ? 409 : 400;
        return json({ error: error instanceof Error ? error.message : String(error), code } satisfies ErrorBody, status);
      }
    },
  });
  return server;
}
