import { spawn, spawnSync, type ChildProcessWithoutNullStreams } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createInterface } from "node:readline";

import { canonicalJson } from "@soverain/private-store";

import { assertDisclosureManifest, digestOf, type AgentEnvelope, type DisclosureManifest } from "./agent-records.js";

export const SUPPORTED_CODEX_APP_SERVER_VERSION = "0.152.1";
export const CODEX_APP_SERVER_ARGS = [
  "app-server",
  "--listen",
  "stdio://",
  "--strict-config",
  "-c",
  "features.shell_tool=false",
  "-c",
  "features.unified_exec=false",
  "-c",
  "features.multi_agent=false",
  "-c",
  "agents.enabled=false",
  "-c",
  "features.apps=false",
  "-c",
  "features.hooks=false",
  "-c",
  "web_search=\"disabled\"",
  "-c",
  "mcp_servers={}",
] as const;

export interface RuntimeTool {
  readonly name: string;
  readonly description: string;
  readonly inputSchema: Readonly<Record<string, unknown>>;
  invoke(argumentsValue: unknown): Promise<unknown>;
}

export class PermittedToolExhaustedError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "PermittedToolExhaustedError";
  }
}

export interface AgentRuntimeRequest {
  readonly envelope: AgentEnvelope;
  readonly prompt: string;
  readonly disclosure: DisclosureManifest;
  readonly checkpoint: unknown;
  readonly tools: readonly RuntimeTool[];
}

export interface AgentRuntimeResult {
  readonly text: string;
  readonly permittedToolAttempts: number;
  readonly tokensUsed: number | null;
  readonly checkpoint: unknown;
}

export interface AgentRuntime {
  readonly name: string;
  available(): Promise<{ readonly ready: boolean; readonly why: string | null }>;
  run(request: AgentRuntimeRequest): Promise<AgentRuntimeResult>;
}

interface JsonRpcRequest {
  readonly id: string | number;
  readonly method: string;
  readonly params?: unknown;
}

interface JsonRpcNotification {
  readonly method: string;
  readonly params?: unknown;
}

type JsonRpcMessage = JsonRpcRequest | JsonRpcNotification;

export interface AppServerTransport {
  request(method: string, params: unknown): Promise<unknown>;
  notify(method: string, params?: unknown): void;
  nextMessage(): Promise<JsonRpcMessage>;
  respond(id: string | number, result: unknown): void;
  close(): void;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function checkedCloudCheckpoint(value: unknown): { readonly finalText: string; readonly disclosureDigest: string } | null {
  if (value === null) return null;
  if (!isRecord(value) || Object.keys(value).sort().join(",") !== "disclosureDigest,finalText" ||
    typeof value.finalText !== "string" || typeof value.disclosureDigest !== "string" || !/^[0-9a-f]{64}$/.test(value.disclosureDigest)) {
    throw new Error("Recovered agent checkpoint is not a cloud-produced Reckon checkpoint");
  }
  return { finalText: value.finalText, disclosureDigest: value.disclosureDigest };
}

/**
 * {<Every cloud-bound prompt and recovered checkpoint is validated against
 * its task-local disclosure manifest before the App Server process starts.
 * ^invariant ^privacy ^disclosure-manifest>}
 */
function assertRuntimeDisclosure(request: AgentRuntimeRequest): void {
  assertDisclosureManifest(request.disclosure);
  if (request.disclosure.taskId !== request.envelope.rootTaskId) throw new Error("Disclosure manifest addresses another root task");
  if (request.disclosure.promptDigest !== digestOf(request.prompt)) throw new Error("Cloud prompt differs from its disclosure manifest");
}

export class StdioAppServerTransport implements AppServerTransport {
  readonly #child: ChildProcessWithoutNullStreams;
  readonly #pending = new Map<number, { readonly resolve: (value: unknown) => void; readonly reject: (error: Error) => void }>();
  readonly #messages: JsonRpcMessage[] = [];
  readonly #waiters: ((message: JsonRpcMessage) => void)[] = [];
  #nextId = 1;
  #closed = false;

  constructor(binary = "codex") {
    this.#child = spawn(binary, CODEX_APP_SERVER_ARGS, { stdio: ["pipe", "pipe", "pipe"] });
    this.#child.stderr.resume();
    const lines = createInterface({ input: this.#child.stdout });
    lines.on("line", (line) => this.#receive(line));
    this.#child.on("error", (error) => this.#fail(error));
    this.#child.on("close", (code) => this.#fail(new Error(`Codex App Server exited with ${String(code)}`)));
  }

  request(method: string, params: unknown): Promise<unknown> {
    if (this.#closed) return Promise.reject(new Error("Codex App Server transport is closed"));
    const id = this.#nextId++;
    this.#write({ id, method, params });
    return new Promise((resolve, reject) => this.#pending.set(id, { resolve, reject }));
  }

  notify(method: string, params?: unknown): void {
    this.#write({ method, ...(params === undefined ? {} : { params }) });
  }

  nextMessage(): Promise<JsonRpcMessage> {
    const message = this.#messages.shift();
    if (message !== undefined) return Promise.resolve(message);
    if (this.#closed) return Promise.reject(new Error("Codex App Server transport is closed"));
    return new Promise((resolve) => this.#waiters.push(resolve));
  }

  respond(id: string | number, result: unknown): void {
    this.#write({ id, result });
  }

  close(): void {
    if (this.#closed) return;
    this.#closed = true;
    this.#child.kill("SIGTERM");
  }

  #write(value: unknown): void {
    this.#child.stdin.write(`${JSON.stringify(value)}\n`);
  }

  #receive(line: string): void {
    let value: unknown;
    try { value = JSON.parse(line); } catch { return; }
    if (!isRecord(value)) return;
    if (typeof value.id === "number" && ("result" in value || "error" in value)) {
      const pending = this.#pending.get(value.id);
      if (pending === undefined) return;
      this.#pending.delete(value.id);
      if ("error" in value) pending.reject(new Error(`Codex App Server request failed: ${canonicalJson(value.error)}`));
      else pending.resolve(value.result);
      return;
    }
    if (typeof value.method !== "string") return;
    const message = value as unknown as JsonRpcMessage;
    const waiter = this.#waiters.shift();
    if (waiter === undefined) this.#messages.push(message);
    else waiter(message);
  }

  #fail(error: Error): void {
    if (this.#closed) return;
    this.#closed = true;
    for (const pending of this.#pending.values()) pending.reject(error);
    this.#pending.clear();
  }
}

export interface CodexRuntimeOptions {
  readonly binary?: string;
  readonly model?: string;
  readonly transport?: () => AppServerTransport;
  readonly expectedVersion?: string;
}

export class CodexAppServerRuntime implements AgentRuntime {
  readonly name = "codex-app-server";
  readonly #binary: string;
  readonly #model: string | null;
  readonly #transport: () => AppServerTransport;
  readonly #expectedVersion: string;

  constructor(options: CodexRuntimeOptions = {}) {
    this.#binary = options.binary ?? "codex";
    this.#model = options.model ?? null;
    this.#transport = options.transport ?? (() => new StdioAppServerTransport(this.#binary));
    this.#expectedVersion = options.expectedVersion ?? SUPPORTED_CODEX_APP_SERVER_VERSION;
  }

  available(): Promise<{ readonly ready: boolean; readonly why: string | null }> {
    const result = spawnSync(this.#binary, ["--version"], { encoding: "utf8" });
    if (result.status !== 0) return Promise.resolve({ ready: false, why: `${this.#binary} is not available` });
    const found = /codex-cli\s+([^\s]+)/.exec(result.stdout)?.[1] ?? null;
    if (found !== this.#expectedVersion) return Promise.resolve({ ready: false, why: `Codex App Server ${this.#expectedVersion} is required; found ${found ?? "unknown"}` });
    return Promise.resolve({ ready: true, why: null });
  }

  async run(request: AgentRuntimeRequest): Promise<AgentRuntimeResult> {
    assertRuntimeDisclosure(request);
    const checkpoint = checkedCloudCheckpoint(request.checkpoint);
    if (checkpoint !== null && checkpoint.disclosureDigest !== request.disclosure.digest) {
      throw new Error("Recovered agent checkpoint belongs to another disclosure manifest");
    }
    const allowed = new Set(request.envelope.tools);
    if (request.tools.some((tool) => !allowed.has(tool.name as AgentEnvelope["tools"][number]))) throw new Error("Runtime tool exceeds the agent envelope");
    if (request.tools.some((tool) => tool.name === "commit_action")) throw new Error("commit_action is never agent-visible");
    const workspace = mkdtempSync(join(tmpdir(), "reckon-agent-empty-"));
    const transport = this.#transport();
    try {
      await transport.request("initialize", {
        clientInfo: { name: "reckon", title: "Reckon", version: "1" },
        capabilities: { experimentalApi: true },
      });
      transport.notify("initialized");
      const started = await transport.request("thread/start", {
        model: this.#model,
        cwd: workspace,
        runtimeWorkspaceRoots: [],
        approvalPolicy: "never",
        sandbox: "read-only",
        ephemeral: true,
        historyMode: "paginated",
        environments: [],
        baseInstructions: "Use only the dynamic tools supplied by Reckon. Do not use shell, filesystem, MCP, apps, skills, browser, computer, or collaboration tools.",
        developerInstructions: "Return a decision-support result. Never perform an external effect. Unknown facts remain explicit. Medical work is administrative only: never diagnose, prescribe, alter a dosage, or impersonate a clinician.",
        config: {
          features: { shell_tool: false, unified_exec: false, multi_agent: false, apps: false, hooks: false },
          agents: { enabled: false },
          web_search: "disabled",
          mcp_servers: {},
        },
        dynamicTools: request.tools.map((tool) => ({
          type: "function",
          name: tool.name,
          description: tool.description,
          inputSchema: tool.inputSchema,
          deferLoading: false,
        })),
        selectedCapabilityRoots: [],
      });
      if (!isRecord(started) || !isRecord(started.thread) || typeof started.thread.id !== "string") throw new Error("Codex App Server returned no thread id");
      const threadId = started.thread.id;
      const cloudPrompt = [
        request.prompt,
        "",
        "Disclosure manifest:",
        canonicalJson(request.disclosure),
        "",
        "Recovered checkpoint:",
        canonicalJson(checkpoint),
      ].join("\n");
      const turnStarted = await transport.request("turn/start", {
        threadId,
        input: [{ type: "text", text: cloudPrompt, text_elements: [] }],
        cwd: workspace,
        runtimeWorkspaceRoots: [],
        approvalPolicy: "never",
        sandboxPolicy: { type: "readOnly", networkAccess: false },
        environments: [],
      });
      if (!isRecord(turnStarted) || !isRecord(turnStarted.turn) || typeof turnStarted.turn.id !== "string") throw new Error("Codex App Server returned no turn id");
      const turnId = turnStarted.turn.id;
      const deadline = Math.min(Date.parse(request.envelope.deadline), Date.now() + request.envelope.budget.elapsedMs);
      let text = "";
      let permittedToolAttempts = 0;
      let tokensUsed: number | null = null;
      for (;;) {
        const remaining = deadline - Date.now();
        if (remaining <= 0) throw new Error("Agent runtime deadline expired");
        const message = await Promise.race([
          transport.nextMessage(),
          new Promise<never>((_resolve, reject) => setTimeout(() => reject(new Error("Agent runtime deadline expired")), remaining)),
        ]);
        if ("id" in message && message.method === "item/tool/call") {
          const params = isRecord(message.params) ? message.params : {};
          const name = typeof params.tool === "string" ? params.tool : "";
          const tool = request.tools.find((candidate) => candidate.name === name);
          if (tool === undefined) {
            transport.respond(message.id, { contentItems: [{ type: "inputText", text: `Tool ${name} is outside this envelope.` }], success: false });
          } else {
            try {
              const result = await tool.invoke(params.arguments);
              /** {<Only a successful permitted tool or an explicitly exhausted connector counts as an attempt; invalid arguments, rejected requests, and unknown tools prove no exhaustion. ^invariant ^permitted-tool-attempt ^least-authority>} */
              permittedToolAttempts += 1;
              transport.respond(message.id, { contentItems: [{ type: "inputText", text: canonicalJson(result) }], success: true });
            } catch (error) {
              if (error instanceof PermittedToolExhaustedError) permittedToolAttempts += 1;
              transport.respond(message.id, { contentItems: [{ type: "inputText", text: error instanceof Error ? error.message : String(error) }], success: false });
            }
          }
          continue;
        }
        if ("id" in message) {
          transport.respond(message.id, { decision: "decline" });
          continue;
        }
        if (message.method === "thread/tokenUsage/updated") {
          const params = isRecord(message.params) ? message.params : {};
          const tokenUsage = isRecord(params.tokenUsage) ? params.tokenUsage : {};
          const total = isRecord(tokenUsage.total) ? tokenUsage.total : {};
          const measured = total.totalTokens;
          if (params.threadId !== threadId || params.turnId !== turnId || !Number.isSafeInteger(measured) || (measured as number) < 0) {
            throw new Error("Codex App Server returned invalid token usage");
          }
          if (tokensUsed !== null && (measured as number) < tokensUsed) throw new Error("Codex App Server token usage moved backwards");
          tokensUsed = measured as number;
          if (tokensUsed > request.envelope.budget.tokens) {
            /** {<The host interrupts and rejects an App Server turn as soon as measured thread usage exceeds the envelope token ceiling; no over-budget outcome becomes durable agent work. ^invariant ^token-metering ^recursive-authority>} */
            await transport.request("turn/interrupt", { threadId, turnId });
            throw new Error("Agent runtime token budget exceeded");
          }
          continue;
        }
        if (message.method === "item/completed" && isRecord(message.params) && isRecord(message.params.item) && message.params.item.type === "agentMessage" && typeof message.params.item.text === "string") {
          text += message.params.item.text;
        }
        if (message.method === "turn/completed") {
          const params = isRecord(message.params) ? message.params : {};
          const turn = isRecord(params.turn) ? params.turn : {};
          if (turn.status !== "completed") throw new Error(`Codex App Server turn ended with ${typeof turn.status === "string" ? turn.status : "unknown status"}`);
          if (tokensUsed === null) throw new Error("Codex App Server completed without measured token usage");
          if (text.trim() === "") throw new Error("Codex App Server completed without an agent outcome");
          return { text, permittedToolAttempts, tokensUsed, checkpoint: { finalText: text, disclosureDigest: request.disclosure.digest } };
        }
      }
    } finally {
      transport.close();
      rmSync(workspace, { recursive: true, force: true });
    }
  }
}

export class ReadOnlyLlmCliRuntime implements AgentRuntime {
  readonly name = "llm-cli-read-only";
  readonly #ask: (prompt: string) => Promise<string>;

  constructor(ask: (prompt: string) => Promise<string>) {
    this.#ask = ask;
  }

  available(): Promise<{ readonly ready: boolean; readonly why: string | null }> {
    return Promise.resolve({ ready: true, why: null });
  }

  async run(request: AgentRuntimeRequest): Promise<AgentRuntimeResult> {
    assertRuntimeDisclosure(request);
    const checkpoint = checkedCloudCheckpoint(request.checkpoint);
    if (checkpoint !== null && checkpoint.disclosureDigest !== request.disclosure.digest) {
      throw new Error("Recovered agent checkpoint belongs to another disclosure manifest");
    }
    if (request.tools.length > 0) throw new Error("The llm-cli fallback is read-only and cannot invoke tools");
    const text = await this.#ask(request.prompt);
    return { text, permittedToolAttempts: 0, tokensUsed: null, checkpoint: { finalText: text, disclosureDigest: request.disclosure.digest } };
  }
}
