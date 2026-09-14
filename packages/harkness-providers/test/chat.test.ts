import { describe, expect, test } from "bun:test";
import { descriptorFor } from "../src/catalog.js";
import { recordedFetcher, requestKey, type HttpRequest } from "../src/fetcher.js";
import {
  openAiCompatibleProvider,
  ollamaProvider,
  runToolLoop,
  unfence,
  type ChatAsk,
  type ChatExchange,
  type ChatProvider,
  type Validator,
} from "../src/chat.js";
import { mockChatProvider, mockFetcher } from "../src/mock.js";

/** A validator for the one schema these fixtures name. No network, no key, no server. */
const verdictValidator: Validator = (value) => {
  if (typeof value !== "object" || value === null) return { ok: false, reason: "not an object" };
  const verdict = (value as { verdict?: unknown }).verdict;
  return verdict === "pass" || verdict === "fail" || verdict === "abstain"
    ? { ok: true, value }
    : { ok: false, reason: "verdict is not one of the three" };
};
const validators = new Map<string, Validator>([["verdict@1", verdictValidator]]);

const ask: ChatAsk = {
  tier: "referee",
  messages: [{ role: "user", content: "did the checks pass?" }],
  expects: "verdict@1",
  timeoutMs: 1_000,
};

function bodyFor(provider: "openai" | "ollama", extra: Record<string, unknown> = {}): string {
  return provider === "openai"
    ? JSON.stringify({ model: undefined, messages: [{ role: "user", content: "did the checks pass?" }], ...extra })
    : JSON.stringify({ model: undefined, prompt: "user: did the checks pass?", stream: false });
}

function fixture(url: string, body: string, status: number, replyBody: string) {
  const request: HttpRequest = { url, headers: {}, body, timeoutMs: 1_000 };
  return { key: requestKey(request), response: { status, body: replyBody } };
}

describe("the OpenAI-compatible adapter, offline", () => {
  const lmstudio = descriptorFor("lmstudio")!;
  const url = "http://localhost:1234/v1/chat/completions";

  test("a replayed reply is parsed and validated against the schema the move named", async () => {
    const reply = JSON.stringify({ choices: [{ message: { content: '{"verdict":"pass"}' } }] });
    const provider = openAiCompatibleProvider({
      descriptor: lmstudio,
      fetcher: recordedFetcher([fixture(url, bodyFor("openai"), 200, reply)]),
      validators,
      env: {},
    });
    const result = await provider.ask(ask);
    expect(result.kind).toBe("done");
    if (result.kind === "done") expect(result.value).toEqual({ verdict: "pass" });
  });

  test("a fenced reply is unwrapped before parsing, because that is the common failure", async () => {
    expect(unfence('```json\n{"verdict":"fail"}\n```')).toBe('{"verdict":"fail"}');
    const reply = JSON.stringify({ choices: [{ message: { content: '```json\n{"verdict":"fail"}\n```' } }] });
    const provider = openAiCompatibleProvider({
      descriptor: lmstudio,
      fetcher: mockFetcher({ status: 200, body: reply }),
      validators,
      env: {},
    });
    const result = await provider.ask(ask);
    expect(result.kind).toBe("done");
  });

  test("a reply that does not match the schema is an error with a reason, not a value passed through", async () => {
    const reply = JSON.stringify({ choices: [{ message: { content: '{"verdict":"maybe"}' } }] });
    const provider = openAiCompatibleProvider({
      descriptor: lmstudio,
      fetcher: mockFetcher({ status: 200, body: reply }),
      validators,
      env: {},
    });
    const result = await provider.ask(ask);
    expect(result.kind).toBe("error");
    if (result.kind !== "done") expect(result.reason).toContain("not one of the three");
  });

  test("an unregistered schema name is refused rather than guessed at", async () => {
    const reply = JSON.stringify({ choices: [{ message: { content: "{}" } }] });
    const provider = openAiCompatibleProvider({
      descriptor: lmstudio,
      fetcher: mockFetcher({ status: 200, body: reply }),
      validators,
      env: {},
    });
    const result = await provider.ask({ ...ask, expects: "diff@1" });
    expect(result.kind).toBe("error");
    if (result.kind !== "done") expect(result.reason).toContain("no validator registered");
  });

  test("a rejected credential is a refusal, a gateway timeout is a timeout, a 500 is an error", async () => {
    for (const [status, kind] of [
      [401, "refused"],
      [403, "refused"],
      [504, "timeout"],
      [500, "error"],
      [0, "error"],
    ] as const) {
      const provider = openAiCompatibleProvider({
        descriptor: lmstudio,
        fetcher: mockFetcher({ status, body: "nope" }),
        validators,
        env: {},
      });
      const result = await provider.ask(ask);
      expect({ status, kind: result.kind }).toEqual({ status, kind });
    }
  });

  test("the key is read by the NAME the descriptor declares and never stored in a field", async () => {
    const seen: HttpRequest[] = [];
    const provider = openAiCompatibleProvider({
      descriptor: descriptorFor("openrouter")!,
      fetcher: {
        kind: "mock",
        async fetch(request) {
          seen.push(request);
          return { status: 200, body: JSON.stringify({ choices: [{ message: { content: '{"verdict":"pass"}' } }] }) };
        },
      },
      validators,
      env: { OPENROUTER_API_KEY: "sk-fixture-only" },
    });
    await provider.ask(ask);
    expect(seen[0]!.headers["authorization"]).toBe("Bearer sk-fixture-only");
    expect(JSON.stringify(descriptorFor("openrouter"))).not.toContain("sk-fixture-only");
  });

  test("an absent key sends no authorization header at all, which is how a keyless local server works", async () => {
    const seen: HttpRequest[] = [];
    const provider = openAiCompatibleProvider({
      descriptor: lmstudio,
      fetcher: {
        kind: "mock",
        async fetch(request) {
          seen.push(request);
          return { status: 200, body: JSON.stringify({ choices: [{ message: { content: '{"verdict":"pass"}' } }] }) };
        },
      },
      validators,
      env: {},
    });
    await provider.ask(ask);
    expect(Object.keys(seen[0]!.headers)).toEqual(["content-type"]);
  });
});

describe("the local adapter, offline", () => {
  const ollama = descriptorFor("ollama")!;
  const url = "http://localhost:11434/api/generate";

  test("it speaks the native generate wire and returns a validated value", async () => {
    const fetcher = recordedFetcher([fixture(url, bodyFor("ollama"), 200, JSON.stringify({ response: '{"verdict":"abstain"}' }))]);
    const result = await ollamaProvider({ descriptor: ollama, fetcher, validators, env: {} }).ask(ask);
    expect(result.kind).toBe("done");
    if (result.kind === "done") expect(result.value).toEqual({ verdict: "abstain" });
  });

  test("an empty reply is an error carrying the server's own message", async () => {
    const fetcher = mockFetcher({ status: 200, body: JSON.stringify({ error: "model not pulled" }) });
    const result = await ollamaProvider({ descriptor: ollama, fetcher, validators, env: {} }).ask(ask);
    expect(result.kind).toBe("error");
    if (result.kind !== "done") expect(result.reason).toBe("model not pulled");
  });
});

describe("harkness owns the tool loop", () => {
  function scripted(exchanges: readonly ChatExchange[]): ChatProvider {
    let turn = 0;
    return {
      id: "scripted",
      family: "mock",
      async exchange(): Promise<ChatExchange> {
        const next = exchanges[Math.min(turn, exchanges.length - 1)]!;
        turn += 1;
        return next;
      },
      async ask() {
        throw new Error("unused");
      },
    };
  }

  test("a tool call is served locally and the loop asks again", async () => {
    const provider = scripted([
      { kind: "ok", content: "", toolCalls: [{ id: "c1", name: "readFile", argumentsJson: '{"path":"x"}' }], modelId: "m" },
      { kind: "ok", content: '{"verdict":"pass"}', toolCalls: [], modelId: "m" },
    ]);
    const handlers = new Map([["readFile", (args: string) => `contents for ${args}`]]);
    const result = await runToolLoop({ provider, ask, handlers, validators, maxTurns: 4 });
    expect(result.kind).toBe("done");
  });

  test("a call to a tool nobody registered is answered as an error string, not thrown", async () => {
    const provider = scripted([
      { kind: "ok", content: "", toolCalls: [{ id: "c1", name: "rm", argumentsJson: "{}" }], modelId: "m" },
      { kind: "ok", content: '{"verdict":"fail"}', toolCalls: [], modelId: "m" },
    ]);
    const result = await runToolLoop({ provider, ask, handlers: new Map(), validators, maxTurns: 4 });
    expect(result.kind).toBe("done");
  });

  test("a loop that never settles ends at the turn cap with a reason", async () => {
    const provider = scripted([
      { kind: "ok", content: "", toolCalls: [{ id: "c", name: "readFile", argumentsJson: "{}" }], modelId: "m" },
    ]);
    const handlers = new Map([["readFile", () => "x"]]);
    const result = await runToolLoop({ provider, ask, handlers, validators, maxTurns: 3 });
    expect(result.kind).toBe("error");
    if (result.kind !== "done") expect(result.reason).toContain("did not settle within 3 turns");
  });

  test("a transport failure inside the loop comes straight back", async () => {
    const provider = scripted([{ kind: "error", reason: "connection refused", modelId: "m" }]);
    const result = await runToolLoop({ provider, ask, handlers: new Map(), validators, maxTurns: 2 });
    expect(result.kind).toBe("error");
  });
});

describe("the mock chat provider", () => {
  test("answers with no fetcher at all", async () => {
    const result = await mockChatProvider('{"verdict":"pass"}').ask(ask);
    expect(result.kind).toBe("done");
    if (result.kind === "done") expect(result.modelId).toBe("mock-referee");
  });
});
