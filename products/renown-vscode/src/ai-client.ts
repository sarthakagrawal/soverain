import { randomUUID } from "node:crypto";
import { tmpdir } from "node:os";
import { join } from "node:path";

export type RenownAiMode = "off" | "local-preview" | "certified-linux";
export type RenownAiTask = "formal" | "writer" | "mixed";

export interface AgentHello {
  readonly protocol: "renown-agent/1";
  readonly serviceMode: "local-preview" | "certified-linux";
  readonly certified: boolean;
  readonly prerequisites: Readonly<Record<string, boolean>>;
}

export interface AgentPreview {
  readonly task: RenownAiTask;
  readonly text: string;
  readonly model: "local-math" | "local-writer" | "mixed";
}

interface AgentEnvelope {
  readonly id: string;
  readonly method: string;
  readonly params: unknown;
}

interface AgentReply {
  readonly id: string;
  readonly ok: boolean;
  readonly result?: unknown;
  readonly error?: { readonly code?: unknown; readonly message?: unknown };
}

const MAX_REPLY_BYTES = 8 * 1024 * 1024;

export class RenownAgentError extends Error {
  constructor(
    readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = "RenownAgentError";
  }
}

export function agentSocketPath(mode: Exclude<RenownAiMode, "off">): string {
  const testOrOperatorOverride = process.env["RENOWN_AGENT_SOCKET"];
  if (testOrOperatorOverride !== undefined && testOrOperatorOverride !== "") return testOrOperatorOverride;
  if (mode === "certified-linux") return "/run/renown/agentd.sock";
  const uid = typeof process.getuid === "function" ? process.getuid() : 0;
  return join(tmpdir(), `renown-agentd-${String(uid)}.sock`);
}

function validReply(value: unknown, expectedId: string): AgentReply {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    throw new RenownAgentError("AI_PROTOCOL", "Renown AI broker returned a non-object response.");
  }
  const reply = value as Partial<AgentReply>;
  if (reply.id !== expectedId || typeof reply.ok !== "boolean") {
    throw new RenownAgentError("AI_PROTOCOL", "Renown AI broker returned an invalid response envelope.");
  }
  return reply as AgentReply;
}

export async function requestAgent<T>(
  mode: Exclude<RenownAiMode, "off">,
  method: string,
  params: unknown,
  timeoutMs: number,
): Promise<T> {
  const net = await import("node:net");
  const id = randomUUID();
  const envelope: AgentEnvelope = { id, method, params };
  const wire = `${JSON.stringify(envelope)}\n`;

  return await new Promise<T>((resolve, reject) => {
    let settled = false;
    let bytes = 0;
    let input = "";
    const socket = net.createConnection({ path: agentSocketPath(mode) });
    const timer = setTimeout(() => {
      finish(new RenownAgentError("AI_TIMEOUT", `Renown AI broker timed out after ${String(timeoutMs)} ms.`));
    }, timeoutMs);

    function finish(error: Error | null, result?: T): void {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      socket.destroy();
      if (error !== null) reject(error);
      else resolve(result as T);
    }

    socket.setEncoding("utf8");
    socket.on("connect", () => socket.write(wire));
    socket.on("data", (chunk: string) => {
      bytes += Buffer.byteLength(chunk, "utf8");
      if (bytes > MAX_REPLY_BYTES) {
        finish(new RenownAgentError("AI_PROTOCOL", "Renown AI broker response exceeded the size limit."));
        return;
      }
      input += chunk;
      const newline = input.indexOf("\n");
      if (newline < 0) return;
      if (input.slice(newline + 1).trim() !== "") {
        finish(new RenownAgentError("AI_PROTOCOL", "Renown AI broker sent more than one response."));
        return;
      }
      try {
        const reply = validReply(JSON.parse(input.slice(0, newline)) as unknown, id);
        if (!reply.ok) {
          const code = typeof reply.error?.code === "string" ? reply.error.code : "AI_BROKER";
          const message = typeof reply.error?.message === "string" ? reply.error.message : "Renown AI broker rejected the request.";
          finish(new RenownAgentError(code, message));
          return;
        }
        finish(null, reply.result as T);
      } catch (error) {
        finish(error instanceof Error ? error : new RenownAgentError("AI_PROTOCOL", String(error)));
      }
    });
    socket.on("error", (error) => {
      finish(new RenownAgentError("AI_UNAVAILABLE", `Renown AI broker is unavailable: ${error.message}`));
    });
    socket.on("end", () => {
      if (!settled) finish(new RenownAgentError("AI_PROTOCOL", "Renown AI broker closed before a complete response."));
    });
  });
}
