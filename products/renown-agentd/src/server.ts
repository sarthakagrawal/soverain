import { chmodSync, lstatSync, unlinkSync } from "node:fs";
import { createServer, type Server, type Socket } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { LmStudioClient, LmStudioError, type TaskKind } from "./lm-studio.js";

export type AgentServiceMode = "local-preview" | "certified-linux";

interface RequestEnvelope {
  readonly id: string;
  readonly method: string;
  readonly params: unknown;
}

const MAX_REQUEST_BYTES = 1024 * 1024;

function object(value: unknown): Record<string, unknown> | null {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? value as Record<string, unknown>
    : null;
}

function requestEnvelope(value: unknown): RequestEnvelope {
  const root = object(value);
  if (root === null || typeof root["id"] !== "string" || root["id"] === "" || typeof root["method"] !== "string") {
    throw new LmStudioError("AI_PROTOCOL", "Invalid renown-agent/1 request envelope.");
  }
  return { id: root["id"], method: root["method"], params: root["params"] };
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
  readonly lmClient?: Pick<LmStudioClient, "generate">;
}

export interface RunningAgentServer {
  readonly server: Server;
  readonly path: string;
  close(): Promise<void>;
}

export async function startAgentServer(options: AgentServerOptions): Promise<RunningAgentServer> {
  const path = options.path ?? socketPath(options.mode);
  removeOwnedStaleSocket(path);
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
      void handle(request).then(
        (result) => reply(socket, request.id, result),
        (error: unknown) => reject(socket, request.id, error),
      );
    });
  });

  async function handle(request: RequestEnvelope): Promise<unknown> {
    if (request.method === "hello") {
      return {
        protocol: "renown-agent/1",
        serviceMode: options.mode,
        certified: false,
        prerequisites: prerequisites(),
      };
    }
    if (request.method === "preview") {
      if (options.mode !== "local-preview") throw new LmStudioError("AI_MODE", "Preview is not available from the certified Linux service.");
      const params = object(request.params);
      const task = params?.["task"];
      const prompt = params?.["prompt"];
      const selection = params?.["selection"];
      if ((task !== "formal" && task !== "writer" && task !== "mixed") || typeof prompt !== "string" || (selection !== null && typeof selection !== "string")) {
        throw new LmStudioError("AI_PROTOCOL", "Preview parameters are invalid.");
      }
      const generated = await lm.generate({ task: task as TaskKind, prompt, selection: selection as string | null });
      return { task: generated.task, text: generated.text, model: generated.model };
    }
    if (request.method === "audit.status") {
      throw new LmStudioError("AI_CERTIFIED_UNAVAILABLE", "Certified audit v2 is not available.");
    }
    throw new LmStudioError("AI_METHOD", `Unknown renown-agent/1 method: ${request.method}`);
  }

  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(path, () => {
      server.off("error", reject);
      chmodSync(path, 0o600);
      resolve();
    });
  });

  return {
    server,
    path,
    close: async () => {
      await new Promise<void>((resolve, reject) => server.close((error) => error === undefined ? resolve() : reject(error)));
      removeOwnedStaleSocket(path);
    },
  };
}
