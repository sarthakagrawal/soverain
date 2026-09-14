import { describe, expect, test } from "bun:test";

import { CODEX_APP_SERVER_ARGS, CodexAppServerRuntime, PermittedToolExhaustedError, ReadOnlyLlmCliRuntime, SUPPORTED_CODEX_APP_SERVER_VERSION, type AppServerTransport } from "../src/agent-runtime.ts";
import { digestOf, makeAgentEnvelope, makeDisclosureManifest } from "../src/agent-records.ts";

class FakeTransport implements AppServerTransport {
  readonly requests: { method: string; params: unknown }[] = [];
  readonly notifications: { method: string; params: unknown }[] = [];
  readonly responses: { id: string | number; result: unknown }[] = [];
  readonly messages: ({ id?: string | number; method: string; params?: unknown })[] = [];
  closed = false;

  request(method: string, params: unknown): Promise<unknown> {
    this.requests.push({ method, params });
    if (method === "initialize") return Promise.resolve({ userAgent: "fake" });
    if (method === "thread/start") return Promise.resolve({ thread: { id: "thread-1" } });
    if (method === "turn/start") return Promise.resolve({ turn: { id: "turn-1" } });
    if (method === "turn/interrupt") return Promise.resolve({});
    throw new Error(`Unexpected request ${method}`);
  }

  notify(method: string, params?: unknown): void {
    this.notifications.push({ method, params });
  }

  nextMessage(): Promise<{ id?: string | number; method: string; params?: unknown }> {
    const message = this.messages.shift();
    if (message === undefined) throw new Error("Fake transport exhausted");
    return Promise.resolve(message);
  }

  respond(id: string | number, result: unknown): void {
    this.responses.push({ id, result });
  }

  close(): void {
    this.closed = true;
  }
}

function envelope(tokens = 10_000) {
  return makeAgentEnvelope({
    rootTaskId: "task-1",
    nodeId: "node-1",
    parentNodeId: null,
    parentGoalDigest: null,
    goal: "Prepare a bounded action proposal",
    sourceScopes: ["public:web"],
    tools: ["search_public"],
    deadline: "2099-09-02T14:30:00.000Z",
    budget: { tokens, elapsedMs: 30_000 },
    depth: 0,
    maxChildren: 4,
  });
}

function disclosure(prompt: string) {
  return makeDisclosureManifest({
    taskId: "task-1",
    promptDigest: digestOf(prompt),
    facts: [],
    omittedClasses: ["direct-identifiers"],
    createdAt: "2026-09-02T14:00:00.000Z",
  });
}

describe("Codex App Server runtime contract", () => {
  test("pins the locally generated protocol version", () => {
    expect(SUPPORTED_CODEX_APP_SERVER_VERSION).toBe("0.152.1");
    expect(CODEX_APP_SERVER_ARGS).toContain("features.shell_tool=false");
    expect(CODEX_APP_SERVER_ARGS).toContain("mcp_servers={}");
  });

  test("starts an ephemeral read-only empty thread with only envelope tools", async () => {
    const prompt = "Prepare the action.";
    const transport = new FakeTransport();
    transport.messages.push(
      { id: 71, method: "item/tool/call", params: { tool: "search_public", arguments: { query: "lamp" } } },
      { id: 72, method: "item/commandExecution/requestApproval", params: { command: "pwd" } },
      { method: "thread/tokenUsage/updated", params: { threadId: "thread-1", turnId: "turn-1", tokenUsage: { total: { totalTokens: 321 } } } },
      { method: "item/completed", params: { item: { type: "agentMessage", text: "Prepared." } } },
      { method: "turn/completed", params: { turn: { status: "completed" } } },
    );
    const runtime = new CodexAppServerRuntime({ transport: () => transport });
    const result = await runtime.run({
      envelope: envelope(),
      prompt,
      disclosure: disclosure(prompt),
      checkpoint: null,
      tools: [{
        name: "search_public",
        description: "Search public sources.",
        inputSchema: { type: "object", properties: { query: { type: "string" } }, required: ["query"], additionalProperties: false },
        invoke: (argumentsValue) => Promise.resolve({ result: argumentsValue }),
      }],
    });
    const start = transport.requests.find((request) => request.method === "thread/start")?.params as Record<string, unknown>;
    const initialize = transport.requests.find((request) => request.method === "initialize")?.params as Record<string, unknown>;
    const turn = transport.requests.find((request) => request.method === "turn/start")?.params as Record<string, unknown>;
    expect(start).toMatchObject({ ephemeral: true, sandbox: "read-only", approvalPolicy: "never", runtimeWorkspaceRoots: [], environments: [] });
    expect(initialize).toMatchObject({ capabilities: { experimentalApi: true } });
    expect(start).toMatchObject({
      selectedCapabilityRoots: [],
      config: {
        features: { shell_tool: false, unified_exec: false, multi_agent: false, apps: false, hooks: false },
        agents: { enabled: false },
        web_search: "disabled",
        mcp_servers: {},
      },
    });
    expect(start.dynamicTools).toEqual([expect.objectContaining({ type: "function", name: "search_public" })]);
    expect(turn).toMatchObject({ approvalPolicy: "never", runtimeWorkspaceRoots: [], environments: [], sandboxPolicy: { type: "readOnly", networkAccess: false } });
    expect(transport.responses[0]).toMatchObject({ id: 71, result: { success: true } });
    expect(transport.responses[1]).toEqual({ id: 72, result: { decision: "decline" } });
    expect(result).toMatchObject({ text: "Prepared.", permittedToolAttempts: 1, tokensUsed: 321 });
    expect(transport.closed).toBe(true);
  });

  test("refuses tools outside the envelope and never exposes commit_action", async () => {
    const transport = new FakeTransport();
    const runtime = new CodexAppServerRuntime({ transport: () => transport });
    await expect(runtime.run({
      envelope: envelope(),
      prompt: "x",
      disclosure: disclosure("x"),
      checkpoint: null,
      tools: [{ name: "commit_action", description: "forbidden", inputSchema: {}, invoke: () => Promise.resolve(null) }],
    })).rejects.toThrow();
  });

  test("interrupts measured token use above the envelope ceiling", async () => {
    const transport = new FakeTransport();
    transport.messages.push({ method: "thread/tokenUsage/updated", params: { threadId: "thread-1", turnId: "turn-1", tokenUsage: { total: { totalTokens: 101 } } } });
    const runtime = new CodexAppServerRuntime({ transport: () => transport });
    await expect(runtime.run({ envelope: envelope(100), prompt: "x", disclosure: disclosure("x"), checkpoint: null, tools: [] }))
      .rejects.toThrow("token budget exceeded");
    expect(transport.requests.at(-1)).toEqual({ method: "turn/interrupt", params: { threadId: "thread-1", turnId: "turn-1" } });
    expect(transport.closed).toBe(true);
  });

  test("rejects a completed turn whose token usage was never measured", async () => {
    const transport = new FakeTransport();
    transport.messages.push(
      { method: "item/completed", params: { item: { type: "agentMessage", text: "Unmetered." } } },
      { method: "turn/completed", params: { turn: { status: "completed" } } },
    );
    const runtime = new CodexAppServerRuntime({ transport: () => transport });
    await expect(runtime.run({ envelope: envelope(), prompt: "x", disclosure: disclosure("x"), checkpoint: null, tools: [] }))
      .rejects.toThrow("without measured token usage");
  });

  test("does not count an unknown tool as a permitted connector attempt", async () => {
    const transport = new FakeTransport();
    transport.messages.push(
      { id: 73, method: "item/tool/call", params: { tool: "unknown_connector", arguments: {} } },
      { method: "thread/tokenUsage/updated", params: { threadId: "thread-1", turnId: "turn-1", tokenUsage: { total: { totalTokens: 55 } } } },
      { method: "item/completed", params: { item: { type: "agentMessage", text: "No access." } } },
      { method: "turn/completed", params: { turn: { status: "completed" } } },
    );
    const runtime = new CodexAppServerRuntime({ transport: () => transport });
    const result = await runtime.run({ envelope: envelope(), prompt: "x", disclosure: disclosure("x"), checkpoint: null, tools: [] });
    expect(result.permittedToolAttempts).toBe(0);
    expect(transport.responses[0]).toMatchObject({ id: 73, result: { success: false } });
  });

  test("counts explicit connector exhaustion but not invalid permitted-tool input", async () => {
    for (const [failure, expected] of [[new Error("invalid input"), 0], [new PermittedToolExhaustedError("connector absent"), 1]] as const) {
      const transport = new FakeTransport();
      transport.messages.push(
        { id: 74, method: "item/tool/call", params: { tool: "search_public", arguments: {} } },
        { method: "thread/tokenUsage/updated", params: { threadId: "thread-1", turnId: "turn-1", tokenUsage: { total: { totalTokens: 55 } } } },
        { method: "item/completed", params: { item: { type: "agentMessage", text: "No access." } } },
        { method: "turn/completed", params: { turn: { status: "completed" } } },
      );
      const runtime = new CodexAppServerRuntime({ transport: () => transport });
      const result = await runtime.run({
        envelope: envelope(), prompt: "x", disclosure: disclosure("x"), checkpoint: null,
        tools: [{ name: "search_public", description: "Search.", inputSchema: {}, invoke: () => Promise.reject(failure) }],
      });
      expect(result.permittedToolAttempts).toBe(expected);
    }
  });

  test("refuses a prompt or checkpoint not bound by the disclosure manifest", async () => {
    const transport = new FakeTransport();
    const runtime = new CodexAppServerRuntime({ transport: () => transport });
    const base = { envelope: envelope(), prompt: "safe", disclosure: disclosure("safe"), checkpoint: null, tools: [] };
    await expect(runtime.run({ ...base, prompt: "private bytes" })).rejects.toThrow("differs");
    await expect(runtime.run({ ...base, checkpoint: { private: "bytes" } })).rejects.toThrow("cloud-produced");
    await expect(runtime.run({ ...base, checkpoint: { finalText: "prior", disclosureDigest: "b".repeat(64) } })).rejects.toThrow("another disclosure");
    expect(transport.requests).toEqual([]);
  });
});

describe("llm-cli fallback", () => {
  test("answers read-only prompts and refuses every tool-enabled run", async () => {
    const runtime = new ReadOnlyLlmCliRuntime((prompt) => Promise.resolve(`answer:${prompt}`));
    const request = { envelope: envelope(), prompt: "question", disclosure: disclosure("question"), checkpoint: null, tools: [] };
    expect(await runtime.run(request)).toMatchObject({ text: "answer:question", permittedToolAttempts: 0, tokensUsed: null });
    await expect(runtime.run({ ...request, tools: [{ name: "search_public", description: "search", inputSchema: {}, invoke: () => Promise.resolve(null) }] })).rejects.toThrow("read-only");
  });
});
