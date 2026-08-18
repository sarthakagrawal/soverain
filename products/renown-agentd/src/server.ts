import { chmodSync, lstatSync, unlinkSync } from "node:fs";
import { createServer, type Server, type Socket } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { ValidatedSystemdListener } from "@soverain/renown-secure-ipc";

import { LmStudioClient, LmStudioError, type TaskKind } from "./lm-studio.js";
import {
  type CertifiedCoordinator,
  type EditorSnapshot,
  type ProposalRequest,
  type SessionOpenRequest,
} from "./certified.js";

export type AgentServiceMode = "local-preview" | "certified-linux";

interface RequestEnvelope {
  readonly id: string;
  readonly method: string;
  readonly params: unknown;
}

const MAX_REQUEST_BYTES = 1024 * 1024;
const RPC_ID = /^[a-zA-Z0-9][a-zA-Z0-9._:-]{0,127}$/u;

function object(value: unknown): Record<string, unknown> | null {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? value as Record<string, unknown>
    : null;
}

function requestEnvelope(value: unknown): RequestEnvelope {
  const root = object(value);
  if (root === null || Object.keys(root).sort().join(",") !== "id,method,params"
    || typeof root["id"] !== "string" || !RPC_ID.test(root["id"])
    || typeof root["method"] !== "string" || !RPC_ID.test(root["method"])) {
    throw new LmStudioError("AI_PROTOCOL", "Invalid renown-agent/1 request envelope.");
  }
  return { id: root["id"], method: root["method"], params: root["params"] };
}

function exact(value: unknown, keys: readonly string[]): value is Record<string, unknown> {
  const node = object(value);
  if (node === null) return false;
  const actual = Object.keys(node).sort();
  const expected = [...keys].sort();
  return actual.length === expected.length && actual.every((key, index) => key === expected[index]);
}

function socketPath(mode: AgentServiceMode): string {
  const override = process.env["RENOWN_AGENT_SOCKET"];
  if (override !== undefined && override !== "") return override;
  if (mode === "certified-linux") return "/run/renown/agentd.sock";
  const uid = typeof process.getuid === "function" ? process.getuid() : 0;
  return join(tmpdir(), `renown-agentd-${String(uid)}.sock`);
}

function removeOwnedStaleSocket(path: string): void {
  let stat;
  try {
    stat = lstatSync(path);
  } catch (error) {
    const code = object(error)?.["code"];
    if (code === "ENOENT") return;
    throw error;
  }
  const uid = typeof process.getuid === "function" ? process.getuid() : stat.uid;
  if (!stat.isSocket() || stat.uid !== uid) {
    throw new LmStudioError("AI_SOCKET", `Refusing to replace non-owned broker socket path: ${path}`);
  }
  unlinkSync(path);
}

function reply(socket: Socket, id: string, result: unknown): void {
  socket.end(`${JSON.stringify({ id, ok: true, result })}\n`);
}

function reject(socket: Socket, id: string, error: unknown): void {
  const code = error instanceof LmStudioError ? error.code : "AI_INTERNAL";
  const message = error instanceof Error ? error.message : "Renown AI broker failed.";
  socket.end(`${JSON.stringify({ id, ok: false, error: { code, message } })}\n`);
}

function prerequisites(): Readonly<Record<string, boolean>> {
  return Object.freeze({
    nativeHarkness: false,
    sessionRevocation: false,
    writRenown: false,
    writtenEnforcement: false,
    auditV2: false,
    identityCheckpoints: false,
    witnessedAudit: false,
  });
}

export interface AgentServerOptions {
  readonly mode: AgentServiceMode;
  readonly token: string;
  readonly path?: string;
  readonly listener?: ValidatedSystemdListener;
  readonly lmClient?: Pick<LmStudioClient, "generate">;
  readonly certifiedCoordinator?: Pick<CertifiedCoordinator,
    "status" | "auditTrail" | "openSession" | "prepareDisclosure" | "createProposal" | "applyProposal" | "narrowAndRevoke">;
}

export interface RunningAgentServer {
  readonly server: Server;
  readonly path: string;
  close(): Promise<void>;
}

export async function startAgentServer(options: AgentServerOptions): Promise<RunningAgentServer> {
  const path = options.listener?.path ?? options.path ?? socketPath(options.mode);
  if (options.listener === undefined) removeOwnedStaleSocket(path);
  const lm = options.lmClient ?? new LmStudioClient(
    options.token,
    options.mode === "certified-linux"
      ? { kind: "unix", socketPath: "/run/renown/lm-studio.sock" }
      : { kind: "loopback" },
  );
  const server = createServer((socket) => {
    socket.setEncoding("utf8");
    let bytes = 0;
    let input = "";
    let handled = false;
    let responding = false;
    const cancellation = new AbortController();
    socket.on("close", () => { if (!responding) cancellation.abort(); });
    socket.on("data", (chunk: string) => {
      if (handled) return;
      bytes += Buffer.byteLength(chunk, "utf8");
      if (bytes > MAX_REQUEST_BYTES) {
        handled = true;
        reject(socket, "unknown", new LmStudioError("AI_PROTOCOL", "Request exceeded the size limit."));
        return;
      }
      input += chunk;
      const newline = input.indexOf("\n");
      if (newline < 0) return;
      handled = true;
      let request: RequestEnvelope;
      try {
        if (input.slice(newline + 1).trim() !== "") throw new LmStudioError("AI_PROTOCOL", "Only one request is allowed per connection.");
        request = requestEnvelope(JSON.parse(input.slice(0, newline)) as unknown);
      } catch (error) {
        reject(socket, "unknown", error);
        return;
      }
      void handle(request, cancellation.signal).then(
        (result) => { responding = true; reply(socket, request.id, result); },
        (error: unknown) => { responding = true; reject(socket, request.id, error); },
      );
    });
  });

  async function handle(request: RequestEnvelope, signal: AbortSignal): Promise<unknown> {
    if (request.method === "hello") {
      if (!exact(request.params, [])) throw new LmStudioError("AI_PROTOCOL", "Hello parameters must be an empty object.");
      const certified = options.mode === "certified-linux" && options.certifiedCoordinator !== undefined
        ? await options.certifiedCoordinator.status()
        : { certified: false, prerequisites: prerequisites(), evidence: {}, quarantined: false };
      return {
        protocol: "renown-agent/1",
        serviceMode: options.mode,
        certified: certified.certified,
        prerequisites: certified.prerequisites,
        evidence: certified.evidence,
        quarantined: certified.quarantined,
      };
    }
    if (request.method === "preview") {
      if (options.mode !== "local-preview") throw new LmStudioError("AI_MODE", "Preview is not available from the certified Linux service.");
      const params = exact(request.params, ["task", "prompt", "selection"]) ? request.params : null;
      const task = params?.["task"];
      const prompt = params?.["prompt"];
      const selection = params?.["selection"];
      if ((task !== "formal" && task !== "writer" && task !== "mixed") || typeof prompt !== "string"
        || prompt.length === 0 || prompt.length > MAX_REQUEST_BYTES
        || (selection !== null && (typeof selection !== "string" || selection.length > MAX_REQUEST_BYTES))) {
        throw new LmStudioError("AI_PROTOCOL", "Preview parameters are invalid.");
      }
      const generated = await lm.generate({ task: task as TaskKind, prompt, selection: selection as string | null, signal });
      return { task: generated.task, text: generated.text, model: generated.model };
    }
    if (options.mode === "certified-linux") {
      const certified = options.certifiedCoordinator;
      if (certified === undefined) throw new LmStudioError("AI_CERTIFIED_UNAVAILABLE", "Certified services are not configured.");
      if (request.method === "session.open") return await certified.openSession(request.params as SessionOpenRequest);
      if (request.method === "disclosure.prepare") {
        const params = exact(request.params, ["sessionId", "editor"]) ? request.params : null;
        if (params === null || typeof params["sessionId"] !== "string") throw new LmStudioError("AI_PROTOCOL", "Disclosure parameters are invalid.");
        return await certified.prepareDisclosure(params["sessionId"], params["editor"] as EditorSnapshot);
      }
      if (request.method === "proposal.create") return await certified.createProposal(request.params as ProposalRequest, signal);
      if (request.method === "proposal.apply") return await certified.applyProposal(request.params as never);
      if (request.method === "session.narrow") {
        const params = exact(request.params, ["sessionId", "retainedPaths"]) ? request.params : null;
        if (params === null || typeof params["sessionId"] !== "string" || !Array.isArray(params["retainedPaths"])) throw new LmStudioError("AI_PROTOCOL", "Narrowing parameters are invalid.");
        return await certified.narrowAndRevoke(params["sessionId"], params["retainedPaths"] as string[]);
      }
      if (request.method === "audit.status") {
        if (!exact(request.params, [])) throw new LmStudioError("AI_PROTOCOL", "Audit status parameters must be an empty object.");
        return await certified.auditTrail();
      }
    }
    throw new LmStudioError("AI_METHOD", `Unknown renown-agent/1 method: ${request.method}`);
  }

  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(options.listener === undefined ? path : { fd: options.listener.takeDescriptor() }, () => {
      server.off("error", reject);
      if (options.listener === undefined) chmodSync(path, 0o600);
      resolve();
    });
  });

  return {
    server,
    path,
    close: async () => {
      await new Promise<void>((resolve, reject) => server.close((error) => error === undefined ? resolve() : reject(error)));
      if (options.listener === undefined) removeOwnedStaleSocket(path);
    },
  };
}
