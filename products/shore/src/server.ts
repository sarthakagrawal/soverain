/** Loopback-only Shore HTTP server. No account, hosted backend, telemetry, or external request path. */
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { homedir } from "node:os";
import { dirname, extname, join, normalize, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { mkdirSync, readFileSync, rmSync } from "node:fs";
import { systemSpawner, type Spawner } from "@soverain/sprint-core";
import { calibrate, reviewQueue } from "./calibration.js";
import { canonicalJson, sha256 } from "./canonical.js";
import { createCorpusGrant, materializePacket } from "./corpus.js";
import type { CorpusGrant, Evidence, Reading, Resolution, ReviewPack } from "./contracts.js";
import { coverageFor, extractEvidence, persistEvidence, resolveEvidenceExcerpt, searchEvidence } from "./evidence.js";
import { previewHypothesisRequest, runHypothesisJudge } from "./hypothesis-judge.js";
import { importLegacyHtml } from "./legacy.js";
import { compileReading, verifyReading, type CandidateHypothesis } from "./reading.js";
import {
  createResolution,
  createReviewPack,
  importResolutionBundle,
  persistResolution,
  renderReviewPackHtml,
  resolutionsFor,
  statementDigest,
  type ResolutionBundle,
} from "./resolution.js";
import { ShoreStore } from "./store.js";

const PUBLIC_ROOT = fileURLToPath(new URL("../public", import.meta.url));
const LOOPBACK = new Set(["127.0.0.1", "::1", "localhost", "[::1]"]);

export interface ShoreServerOptions {
  readonly host?: string;
  readonly port?: number;
  readonly dataRoot?: string;
  readonly hypothesisSpawner?: Spawner;
  readonly env?: Readonly<Record<string, string | undefined>>;
}

function currentTimestamp(): string {
  return new Date().toISOString().replace(/\.\d{3}Z$/, "Z");
}

function preciseTimestamp(): string {
  return new Date().toISOString();
}

function json(response: ServerResponse, status: number, value: unknown): void {
  const body = `${JSON.stringify(value)}\n`;
  response.writeHead(status, {
    "content-type": "application/json; charset=utf-8",
    "content-length": Buffer.byteLength(body),
    "cache-control": "no-store",
    "x-content-type-options": "nosniff",
    "content-security-policy": "default-src 'none'; frame-ancestors 'none'",
  });
  response.end(body);
}

function failure(response: ServerResponse, status: number, error: unknown): void {
  json(response, status, { ok: false, error: error instanceof Error ? error.message : String(error) });
}

async function body(request: IncomingMessage, maximumBytes = 10 * 1024 * 1024): Promise<unknown> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of request) {
    const bytes = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    size += bytes.length;
    if (size > maximumBytes) throw new Error("request body exceeds the local limit");
    chunks.push(bytes);
  }
  return JSON.parse(Buffer.concat(chunks).toString("utf8"));
}

function safeStaticPath(pathname: string): string | null {
  const requested = pathname === "/" ? "index.html" : pathname.slice(1);
  const target = resolve(PUBLIC_ROOT, normalize(requested));
  return target.startsWith(`${resolve(PUBLIC_ROOT)}/`) || target === resolve(PUBLIC_ROOT) ? target : null;
}

function serveStatic(pathname: string, response: ServerResponse): void {
  const path = safeStaticPath(pathname);
  if (path === null) return failure(response, 404, "not found");
  try {
    const bytes = readFileSync(path);
    const mime = { ".html": "text/html", ".css": "text/css", ".js": "text/javascript", ".png": "image/png" }[extname(path)] ?? "application/octet-stream";
    response.writeHead(200, {
      "content-type": `${mime}; charset=utf-8`,
      "content-length": bytes.length,
      "cache-control": "no-cache",
      "x-content-type-options": "nosniff",
      "referrer-policy": "no-referrer",
      "content-security-policy": "default-src 'self'; connect-src 'self'; img-src 'self' data:; style-src 'self'; script-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'",
    });
    response.end(bytes);
  } catch {
    failure(response, 404, "not found");
  }
}

function latestReading(store: ShoreStore): Reading | null {
  return [...store.list<Reading & Record<string, unknown>>("shore/reading@1")]
    .sort((left, right) => left.generatedAt.localeCompare(right.generatedAt) || left.seal.localeCompare(right.seal))
    .at(-1) ?? null;
}

function clearDerivedCaches(store: ShoreStore): readonly string[] {
  const packetCache = join(store.root, "packets");
  const runtimeCache = join(dirname(store.root), ".shore-runtime", sha256(store.root));
  for (const target of [packetCache, runtimeCache]) rmSync(target, { recursive: true, force: true });
  mkdirSync(packetCache, { recursive: true });
  return Object.freeze(["materialized-packets", "sprint-workspaces"]);
}

function state(store: ShoreStore) {
  const grants = store.list<CorpusGrant & Record<string, unknown>>("shore/corpus-grant@1");
  const evidence = store.list<Evidence & Record<string, unknown>>("shore/evidence@1");
  const readings = store.list<Reading & Record<string, unknown>>("shore/reading@1");
  const resolutions = store.list<Resolution & Record<string, unknown>>("shore/resolution@1");
  const latest = latestReading(store);
  const statementIds = new Map(
    readings.flatMap((reading) => reading.statements.map((statement) => [statementDigest(statement), statement.statementId] as const)),
  );
  return {
    ok: true,
    schema: "shore-state/1",
    enforcement: process.platform === "linux" ? "advisory" : "advisory",
    localOnly: true,
    grants: grants.map((grant) => ({ ...grant, revokedAt: store.revokedAt(grant.grantId) ?? grant.revokedAt })),
    evidence: evidence.map((record) => ({ ...record, source: { ...record.source, root: undefined } })),
    readings,
    readingVerification: Object.fromEntries(readings.map((reading) => [reading.seal, verifyReading(reading)])),
    latestReadingSeal: latest?.seal ?? null,
    resolutions,
    resolutionViews: resolutions.map((resolution) => ({ ...resolution, statementId: statementIds.get(resolution.statementDigest) ?? null })),
    drafts: store.drafts(),
    calibration: calibrate(readings, resolutions, currentTimestamp()),
    reviewQueue: reviewQueue(readings, resolutions, evidence),
    history: store.history(),
  };
}

function assertSameOrigin(request: IncomingMessage): void {
  const origin = request.headers.origin;
  if (origin === undefined) return;
  const parsed = new URL(origin);
  if (!LOOPBACK.has(parsed.hostname)) throw new Error("Shore accepts state changes only from its loopback interface");
}

async function api(
  request: IncomingMessage,
  response: ServerResponse,
  store: ShoreStore,
  pathname: string,
  hypothesisSpawner: Spawner,
  env: Readonly<Record<string, string | undefined>>,
): Promise<void> {
  if (request.method !== "GET") assertSameOrigin(request);
  if (request.method === "GET" && pathname === "/api/health") return json(response, 200, { ok: true, schema: "shore-health/1", localOnly: true });
  if (request.method === "GET" && pathname === "/api/state") return json(response, 200, state(store));

  if (request.method === "GET" && pathname.startsWith("/api/evidence/")) {
    const id = decodeURIComponent(pathname.slice("/api/evidence/".length));
    const record = store.find<Evidence & Record<string, unknown>>("shore/evidence@1", (candidate) => candidate.evidenceId === id);
    if (record === null) return failure(response, 404, "evidence not found");
    return json(response, 200, { ok: true, evidence: { ...record, source: { ...record.source, root: undefined } }, excerpt: resolveEvidenceExcerpt(record) });
  }

  if (request.method === "POST" && pathname === "/api/search") {
    const input = await body(request) as { grantId?: unknown; query?: unknown };
    if (typeof input.grantId !== "string" || typeof input.query !== "string") throw new Error("evidence search needs grantId and query");
    const grant = store.find<CorpusGrant & Record<string, unknown>>("shore/corpus-grant@1", (candidate) => candidate.grantId === input.grantId);
    if (grant === null) throw new Error("grant not found");
    const records = store.list<Evidence & Record<string, unknown>>("shore/evidence@1").filter((record) => record.grantId === grant.grantId);
    return json(response, 200, { ok: true, hits: searchEvidence(records, input.query) });
  }

  if (request.method === "POST" && pathname === "/api/caches/clear") {
    return json(response, 200, { ok: true, cleared: clearDerivedCaches(store), retained: ["Writ source history", "sealed Shore records"] });
  }

  if (request.method === "POST" && pathname === "/api/import/legacy") {
    const input = await body(request) as { html?: unknown };
    if (typeof input.html !== "string") throw new Error("legacy import needs the HTML artifact text");
    const imported = importLegacyHtml(store, input.html);
    return json(response, 201, { ok: true, readingSeal: imported.reading.seal, statements: imported.reading.statements.length, evidence: imported.evidence.length });
  }

  if (request.method === "POST" && pathname === "/api/grants") {
    const input = await body(request) as { name?: unknown; desks?: unknown; modelEgress?: unknown };
    if (typeof input.name !== "string" || !Array.isArray(input.desks)) throw new Error("grant needs a name and desks");
    const requestedEgress = input.modelEgress as Record<string, unknown> | null;
    const modelEgress = requestedEgress?.["mode"] === "review-required"
      ? {
          mode: "review-required" as const,
          provider: typeof requestedEgress["provider"] === "string" && requestedEgress["provider"].trim() ? requestedEgress["provider"].trim() : null,
          model: typeof requestedEgress["model"] === "string" && requestedEgress["model"].trim() ? requestedEgress["model"].trim() : null,
        }
      : { mode: "none" as const, provider: null, model: null };
    if (modelEgress.mode === "review-required" && (!modelEgress.provider || !modelEgress.model)) throw new Error("review-required model egress needs a pinned provider and model");
    const grant = createCorpusGrant({ name: input.name, desks: input.desks as { root: string; desk: string }[], modelEgress, now: currentTimestamp() });
    const existing = store.find<CorpusGrant & Record<string, unknown>>("shore/corpus-grant@1", (candidate) => candidate.grantId === grant.grantId);
    if (existing !== null) {
      const replay = { ...grant, createdAt: existing.createdAt, revokedAt: existing.revokedAt };
      if (canonicalJson(replay) !== canonicalJson(existing)) throw new Error(`corpus grant identity ${grant.grantId} is ambiguous`);
      if (store.revokedAt(existing.grantId) !== null) {
        throw new Error("this exact corpus grant was revoked; create a newly named grant until the protected event-identity contract is ratified");
      }
      return json(response, 200, { ok: true, grant: existing, created: false });
    }
    store.append("shore/corpus-grant@1", grant as unknown as Record<string, unknown>, "record Shore corpus grant");
    return json(response, 201, { ok: true, grant, created: true });
  }

  const revokeMatch = /^\/api\/grants\/(.+)\/revoke$/.exec(pathname);
  if (request.method === "POST" && revokeMatch?.[1] !== undefined) {
    const grantId = decodeURIComponent(revokeMatch[1]);
    const grant = store.find<CorpusGrant & Record<string, unknown>>("shore/corpus-grant@1", (candidate) => candidate.grantId === grantId);
    if (grant === null) return failure(response, 404, "grant not found");
    const revoked = store.revokeGrant(grantId, currentTimestamp());
    return json(response, 201, { ok: true, grantId, ...revoked });
  }

  const packetMatch = /^\/api\/grants\/(.+)\/read$/.exec(pathname);
  if (request.method === "POST" && packetMatch?.[1] !== undefined) {
    const grantId = decodeURIComponent(packetMatch[1]);
    const grant = store.find<CorpusGrant & Record<string, unknown>>("shore/corpus-grant@1", (candidate) => candidate.grantId === grantId);
    if (grant === null) return failure(response, 404, "grant not found");
    if (store.revokedAt(grant.grantId) !== null) throw new Error(`grant ${grant.grantId} is revoked`);
    const input = await body(request) as { domain?: unknown; relation?: unknown };
    const materialized = materializePacket(grant);
    try {
      const relation = input.relation === "contradicts" || input.relation === "limits" ? input.relation : "supports";
      const extracted = extractEvidence(materialized.packet, { domain: typeof input.domain === "string" ? input.domain : "general", relation, now: currentTimestamp() });
      persistEvidence(store, extracted);
      return json(response, 201, { ok: true, packetDigest: materialized.packet.digest, documents: materialized.packet.documents.length, evidence: extracted.length });
    } finally {
      materialized.dispose();
    }
  }

  const judgePreviewMatch = /^\/api\/grants\/(.+)\/judge-preview$/.exec(pathname);
  if (request.method === "POST" && judgePreviewMatch?.[1] !== undefined) {
    const grantId = decodeURIComponent(judgePreviewMatch[1]);
    const grant = store.find<CorpusGrant & Record<string, unknown>>("shore/corpus-grant@1", (candidate) => candidate.grantId === grantId);
    if (grant === null) return failure(response, 404, "grant not found");
    if (store.revokedAt(grant.grantId) !== null) throw new Error(`grant ${grant.grantId} is revoked`);
    const input = await body(request) as { subject?: unknown };
    if (typeof input.subject !== "string") throw new Error("judge preview needs a subject");
    const evidence = store.list<Evidence & Record<string, unknown>>("shore/evidence@1").filter((record) => record.grantId === grant.grantId);
    const preview = previewHypothesisRequest(grant, evidence, input.subject);
    try {
      return json(response, 200, { ok: true, request: preview.request });
    } finally {
      preview.dispose();
    }
  }

  if (request.method === "POST" && pathname === "/api/readings/judge") {
    const input = await body(request) as { subject?: unknown; grantId?: unknown; approvedRequestDigest?: unknown };
    if (typeof input.subject !== "string" || typeof input.grantId !== "string" || typeof input.approvedRequestDigest !== "string") throw new Error("judge execution needs subject, grantId, and the approved request digest");
    const grant = store.find<CorpusGrant & Record<string, unknown>>("shore/corpus-grant@1", (candidate) => candidate.grantId === input.grantId);
    if (grant === null) throw new Error("grant not found");
    if (store.revokedAt(grant.grantId) !== null) throw new Error(`grant ${grant.grantId} is revoked`);
    const evidence = store.list<Evidence & Record<string, unknown>>("shore/evidence@1").filter((record) => record.grantId === grant.grantId);
    const result = runHypothesisJudge({ grant, evidence, subject: input.subject, approvedRequestDigest: input.approvedRequestDigest, spawner: hypothesisSpawner, env });
    const stored = store.appendJudgeOutput({
      requestDigest: result.requestDigest,
      grantId: grant.grantId,
      subject: input.subject.trim(),
      candidates: result.candidates,
      judge: result.judge,
      createdAt: currentTimestamp(),
    });
    return json(response, 201, { ok: true, judgeOutputId: stored.outputId, candidates: stored.candidates, judge: stored.judge });
  }

  if (request.method === "POST" && pathname === "/api/readings") {
    const input = await body(request) as { subject?: unknown; grantId?: unknown; candidates?: unknown; judgeOutputId?: unknown };
    if (typeof input.subject !== "string" || typeof input.grantId !== "string" || !Array.isArray(input.candidates)) throw new Error("reading needs subject, grantId, and candidates");
    const grant = store.find<CorpusGrant & Record<string, unknown>>("shore/corpus-grant@1", (candidate) => candidate.grantId === input.grantId);
    if (grant === null) throw new Error("grant not found");
    if (store.revokedAt(grant.grantId) !== null) throw new Error(`grant ${grant.grantId} is revoked`);
    const evidence = store.list<Evidence & Record<string, unknown>>("shore/evidence@1").filter((record) => record.grantId === grant.grantId);
    const judgeOutput = typeof input.judgeOutputId === "string"
      ? store.judgeOutputs().find((record) => record.outputId === input.judgeOutputId) ?? null
      : null;
    if (typeof input.judgeOutputId === "string" && judgeOutput === null) throw new Error("approved judge output not found");
    if (judgeOutput !== null && judgeOutput.grantId !== grant.grantId) throw new Error("approved judge output belongs to a different grant");
    if (judgeOutput !== null && judgeOutput.subject !== input.subject.trim()) throw new Error("approved judge output belongs to a different reading subject");
    if (judgeOutput !== null && canonicalJson(judgeOutput.candidates) !== canonicalJson(input.candidates)) throw new Error("candidate hypotheses changed after the model output was recorded");
    const reading = compileReading({
      subject: input.subject,
      grant,
      evidence,
      candidates: input.candidates as CandidateHypothesis[],
      coverage: coverageFor(grant, evidence),
      now: currentTimestamp(),
      store,
      ...(judgeOutput === null ? {} : { judge: judgeOutput.judge }),
      priorReadingSeal: latestReading(store)?.seal ?? null,
    });
    store.append("shore/reading@1", reading as unknown as Record<string, unknown>, "publish sealed Shore reading");
    return json(response, 201, { ok: true, reading });
  }

  if (request.method === "POST" && pathname === "/api/resolutions") {
    const input = await body(request) as Record<string, unknown>;
    const reading = store.find<Reading & Record<string, unknown>>("shore/reading@1", (candidate) => candidate.seal === input["readingSeal"]);
    if (reading === null) throw new Error("reading not found");
    const rawChallenge = input["evidenceChallenge"];
    const evidenceChallenge = rawChallenge !== null && typeof rawChallenge === "object" && !Array.isArray(rawChallenge)
      ? rawChallenge as Record<string, unknown>
      : null;
    if (evidenceChallenge !== null && (
      typeof evidenceChallenge["evidenceId"] !== "string" ||
      evidenceChallenge["evidenceId"].length === 0 ||
      typeof evidenceChallenge["reason"] !== "string" ||
      evidenceChallenge["reason"].trim().length === 0
    )) throw new Error("an evidence challenge needs an evidence ID and a reason");
    const resolution = createResolution(store, {
      reading,
      statementId: String(input["statementId"] ?? ""),
      resolverId: String(input["resolverId"] ?? "self"),
      resolverRole: input["resolverRole"] === "trusted-reader" ? "trusted-reader" : "self",
      verdict: input["verdict"] as Resolution["verdict"],
      ...(typeof input["correctedText"] === "string" ? { correctedText: input["correctedText"] } : {}),
      ...(input["editKind"] === "clarify" || input["editKind"] === "narrow" || input["editKind"] === "widen" || input["editKind"] === "split" || input["editKind"] === "merge"
        ? { editKind: input["editKind"], relation: input["editKind"] === "split" ? "splits" as const : input["editKind"] === "merge" ? "merges" as const : "supersedes" as const }
        : {}),
      ...(typeof input["note"] === "string" ? { note: input["note"] } : {}),
      ...(evidenceChallenge === null ? {} : { evidenceChallenge: {
        evidenceId: evidenceChallenge["evidenceId"] as string,
        reason: (evidenceChallenge["reason"] as string).trim(),
      } }),
      resolvedAt: currentTimestamp(),
    });
    persistResolution(store, resolution);
    return json(response, 201, { ok: true, resolution, all: resolutionsFor(store, reading.seal) });
  }

  if (request.method === "POST" && pathname === "/api/drafts") {
    const input = await body(request) as Record<string, unknown>;
    const reading = store.find<Reading & Record<string, unknown>>("shore/reading@1", (candidate) => candidate.seal === input["readingSeal"]);
    if (reading === null) throw new Error("reading not found");
    const statementId = String(input["statementId"] ?? "");
    if (!reading.statements.some((statement) => statement.statementId === statementId)) throw new Error("statement not found");
    const resolverId = String(input["resolverId"] ?? "");
    if (resolverId.length === 0) throw new Error("resolverId is required");
    const resolverRole = input["resolverRole"] === "trusted-reader" ? "trusted-reader" as const : "self" as const;
    const editKind = input["editKind"] === "narrow" || input["editKind"] === "widen" || input["editKind"] === "split" || input["editKind"] === "merge"
      ? input["editKind"]
      : "clarify" as const;
    const draft = store.appendDraft({
      readingSeal: reading.seal,
      statementId,
      resolverId,
      resolverRole,
      correctedText: typeof input["correctedText"] === "string" ? input["correctedText"] : "",
      note: typeof input["note"] === "string" ? input["note"] : "",
      editKind,
      updatedAt: preciseTimestamp(),
    });
    return json(response, 201, { ok: true, draft });
  }

  if (request.method === "POST" && pathname === "/api/review-packs") {
    const input = await body(request) as { readingSeal?: unknown; selectedEvidenceIds?: unknown };
    const reading = store.find<Reading & Record<string, unknown>>("shore/reading@1", (candidate) => candidate.seal === input.readingSeal);
    if (reading === null) throw new Error("reading not found");
    const evidence = store.list<Evidence & Record<string, unknown>>("shore/evidence@1");
    const pack = createReviewPack({
      reading,
      evidence,
      selectedEvidenceIds: Array.isArray(input.selectedEvidenceIds) ? input.selectedEvidenceIds as string[] : [],
      now: currentTimestamp(),
    });
    store.append("shore/review-pack@1", pack as unknown as Record<string, unknown>, "create claims-only review pack");
    return json(response, 201, { ok: true, pack, html: renderReviewPackHtml(pack) });
  }

  if (request.method === "POST" && pathname === "/api/resolution-bundles") {
    const input = await body(request) as { bundle?: unknown };
    if (input.bundle === null || typeof input.bundle !== "object") throw new Error("resolution bundle is required");
    const bundle = input.bundle as ResolutionBundle;
    const pack = store.find<ReviewPack & Record<string, unknown>>("shore/review-pack@1", (candidate) => candidate.digest === bundle.packDigest);
    if (pack === null) throw new Error("review pack is unknown to this Shore history");
    const reading = store.find<Reading & Record<string, unknown>>("shore/reading@1", (candidate) => candidate.seal === bundle.readingSeal);
    if (reading === null) throw new Error("reading is unknown to this Shore history");
    const imported = importResolutionBundle(store, reading, pack, bundle);
    return json(response, 201, { ok: true, imported: imported.length, resolutionIds: imported.map((record) => record.resolutionId) });
  }

  failure(response, 404, "API route not found");
}

export function createShoreServer(options: ShoreServerOptions = {}) {
  const host = options.host ?? "127.0.0.1";
  if (!LOOPBACK.has(host)) throw new Error("Shore binds only to loopback addresses");
  const port = options.port ?? 4317;
  const dataRoot = resolve(options.dataRoot ?? process.env["SHORE_HOME"] ?? join(homedir(), ".shore"));
  const store = new ShoreStore(dataRoot);
  const hypothesisSpawner = options.hypothesisSpawner ?? systemSpawner;
  const env = options.env ?? process.env;
  const server = createServer((request, response) => {
    const url = new URL(request.url ?? "/", `http://${host}:${port}`);
    if (url.pathname.startsWith("/api/")) {
      void api(request, response, store, url.pathname, hypothesisSpawner, env).catch((error) => failure(response, 400, error));
      return;
    }
    if (request.method !== "GET" && request.method !== "HEAD") return failure(response, 405, "method not allowed");
    serveStatic(url.pathname, response);
  });
  return { server, store, host, port, dataRoot };
}

export async function listen(options: ShoreServerOptions = {}): Promise<ReturnType<typeof createShoreServer>> {
  const app = createShoreServer(options);
  await new Promise<void>((resolvePromise, reject) => {
    app.server.once("error", reject);
    app.server.listen(app.port, app.host, () => resolvePromise());
  });
  return app;
}
