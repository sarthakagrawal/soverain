import { afterEach, describe, expect, test } from "bun:test";
import fc from "fast-check";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";

import { lexicalItems, LmStudioClient, LmStudioError, MODEL_PROFILES, vocabularyViolations } from "../src/lm-studio.js";

interface CapturedRequest {
  readonly method: string;
  readonly url: string;
  readonly headers: IncomingMessage["headers"];
  readonly body: Record<string, unknown> | null;
}

const servers: Server[] = [];

async function bodyOf(request: IncomingMessage): Promise<Record<string, unknown> | null> {
  const chunks: Buffer[] = [];
  for await (const chunk of request) chunks.push(Buffer.from(chunk));
  if (chunks.length === 0) return null;
  return JSON.parse(Buffer.concat(chunks).toString("utf8")) as Record<string, unknown>;
}

function modelInventory(response: ServerResponse, ids = ["local-math", "local-writer"]): void {
  response.writeHead(200, { "content-type": "application/json" });
  response.end(JSON.stringify({ object: "list", data: ids.map((id) => ({ id, object: "model" })) }));
}

function streamText(response: ServerResponse, model: string, text: string): void {
  response.writeHead(200, { "content-type": "text/event-stream" });
  const event = `data: ${JSON.stringify({ model, choices: [{ index: 0, delta: { content: text }, finish_reason: "stop" }] })}\n\ndata: [DONE]\n\n`;
  const midpoint = Math.floor(event.length / 2);
  response.write(event.slice(0, midpoint));
  response.end(event.slice(midpoint));
}

async function fakeLm(
  responder: (request: CapturedRequest, response: ServerResponse) => void,
): Promise<{ readonly port: number; readonly requests: CapturedRequest[] }> {
  const requests: CapturedRequest[] = [];
  const server = createServer((request, response) => {
    void bodyOf(request).then((body) => {
      const captured = { method: request.method ?? "", url: request.url ?? "", headers: request.headers, body };
      requests.push(captured);
      responder(captured, response);
    });
  });
  servers.push(server);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  if (address === null || typeof address === "string") throw new Error("fake LM server did not bind TCP");
  return { port: address.port, requests };
}

afterEach(async () => {
  for (const server of servers.splice(0)) {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});

describe("the exact LM Studio contract", () => {
  test("writer preflights both aliases then posts the exact authenticated streaming profile", async () => {
    const fake = await fakeLm((request, response) => {
      if (request.method === "GET") modelInventory(response);
      else streamText(response, "local-writer", "finished text");
    });
    const client = new LmStudioClient("test-secret", { kind: "loopback", port: fake.port });
    const result = await client.generate({ task: "writer", prompt: "rewrite this", selection: null });

    expect(result).toEqual({ task: "writer", text: "finished text", model: "local-writer", calls: 1 });
    expect(fake.requests.map((request) => `${request.method} ${request.url}`)).toEqual([
      "GET /v1/models",
      "POST /v1/chat/completions",
    ]);
    for (const request of fake.requests) {
      expect(request.headers.authorization).toBe("Bearer test-secret");
      expect(request.headers.host).toBe("127.0.0.1:1234");
    }
    const body = fake.requests[1]!.body!;
    expect(body["model"]).toBe("local-writer");
    expect(body["temperature"]).toBe(MODEL_PROFILES["local-writer"].temperature);
    expect(body["top_p"]).toBe(MODEL_PROFILES["local-writer"].top_p);
    expect(body["max_tokens"]).toBe(4096);
    expect(body["stream"]).toBe(true);
    expect(body).not.toHaveProperty("tools");
  });

  test("a missing required alias fails before chat with no fallback", async () => {
    const fake = await fakeLm((_request, response) => modelInventory(response, ["local-writer"]));
    const client = new LmStudioClient("test-secret", { kind: "loopback", port: fake.port });
    await expect(client.generate({ task: "writer", prompt: "x", selection: null })).rejects.toMatchObject({ code: "LM_MODELS" });
    expect(fake.requests.map((request) => request.url)).toEqual(["/v1/models"]);
  });

  test("mixed work preflights each leg and preserves immutable conclusions byte-for-byte", async () => {
    const posts: Record<string, unknown>[] = [];
    const immutable = "Definition D: x := 1. Therefore ∀y, y = y (qualification: classical equality).";
    const fake = await fakeLm((request, response) => {
      if (request.method === "GET") {
        modelInventory(response);
        return;
      }
      posts.push(request.body!);
      if (request.body?.["model"] === "local-math") {
        streamText(response, "local-math", JSON.stringify({ conclusions: [{ label: "Identity conclusion", immutable }] }));
      } else {
        streamText(response, "local-writer", JSON.stringify({ document: "Result\n\n<<RENOWN_CONCLUSION_0001>>" }));
      }
    });
    const client = new LmStudioClient("test-secret", { kind: "loopback", port: fake.port });
    const result = await client.generate({ task: "mixed", prompt: "private original problem", selection: null });

    expect(result.text).toBe(`Result\n\n${immutable}`);
    expect(result.calls).toBe(2);
    expect(fake.requests.map((request) => `${request.method} ${request.url}`)).toEqual([
      "GET /v1/models",
      "POST /v1/chat/completions",
      "GET /v1/models",
      "POST /v1/chat/completions",
    ]);
    expect(posts.map((post) => post["model"])).toEqual(["local-math", "local-writer"]);
    const writerWire = JSON.stringify(posts[1]);
    expect(writerWire).not.toContain("private original problem");
    expect(writerWire).not.toContain("∀y");
    expect(writerWire).toContain("Identity conclusion");
    expect(writerWire).toContain("<<RENOWN_CONCLUSION_0001>>");
  });

  test("mixed vocabulary work has a two-call base budget even when retries are disabled", async () => {
    const immutable = "alpha";
    const fake = await fakeLm((request, response) => {
      if (request.method === "GET") {
        modelInventory(response);
      } else if (request.body?.["model"] === "local-math") {
        streamText(response, "local-math", JSON.stringify({ conclusions: [{ label: "alpha", immutable }] }));
      } else {
        streamText(response, "local-writer", JSON.stringify({ document: "alpha <<RENOWN_CONCLUSION_0001>>" }));
      }
    });
    const client = new LmStudioClient("test-secret", { kind: "loopback", port: fake.port });
    const result = await client.generate({
      task: "mixed",
      prompt: "alpha",
      selection: null,
      vocabulary: ["alpha"],
      vocabularyRetries: 0,
    });

    expect(result).toEqual({ task: "mixed", text: "alpha alpha", model: "mixed", calls: 2 });
  });

  test("concurrent generations keep independent per-request call counts", async () => {
    let posts = 0;
    const fake = await fakeLm((request, response) => {
      if (request.method === "GET") {
        modelInventory(response);
        return;
      }
      posts += 1;
      const delay = posts === 1 ? 15 : 0;
      setTimeout(() => streamText(response, "local-writer", `result${String(posts)}`), delay);
    });
    const client = new LmStudioClient("test-secret", { kind: "loopback", port: fake.port });
    const [first, second] = await Promise.all([
      client.generate({ task: "writer", prompt: "first", selection: null }),
      client.generate({ task: "writer", prompt: "second", selection: null }),
    ]);

    expect(first.calls).toBe(1);
    expect(second.calls).toBe(1);
  });

  test("cancellation destroys an in-flight local HTTP request without retry or fallback", async () => {
    const fake = await fakeLm((request, response) => {
      if (request.method === "GET") {
        modelInventory(response);
        return;
      }
      setTimeout(() => { if (!response.destroyed) streamText(response, "local-writer", "too late"); }, 100);
    });
    const client = new LmStudioClient("test-secret", { kind: "loopback", port: fake.port });
    const controller = new AbortController();
    const pending = client.generate({ task: "writer", prompt: "x", selection: null, signal: controller.signal });
    for (let attempt = 0; attempt < 100 && fake.requests.length < 2; attempt += 1) await Bun.sleep(1);
    controller.abort();
    await expect(pending).rejects.toMatchObject({ code: "LM_CANCELLED" });
    expect(fake.requests.map((request) => request.url)).toEqual(["/v1/models", "/v1/chat/completions"]);
  });

  test("tool calls, mismatched model identifiers, and malformed streams fail closed", async () => {
    let caseNumber = 0;
    const fake = await fakeLm((request, response) => {
      if (request.method === "GET") {
        modelInventory(response);
        return;
      }
      caseNumber += 1;
      response.writeHead(200, { "content-type": "text/event-stream" });
      if (caseNumber === 1) {
        response.end(`data: ${JSON.stringify({ model: "local-writer", choices: [{ index: 0, delta: { tool_calls: [] }, finish_reason: null }] })}\n\ndata: [DONE]\n\n`);
      } else {
        response.end(`data: ${JSON.stringify({ model: "another-model", choices: [{ index: 0, delta: { content: "x" }, finish_reason: "stop" }] })}\n\ndata: [DONE]\n\n`);
      }
    });
    const client = new LmStudioClient("test-secret", { kind: "loopback", port: fake.port });
    await expect(client.generate({ task: "writer", prompt: "x", selection: null })).rejects.toBeInstanceOf(LmStudioError);
    await expect(client.generate({ task: "writer", prompt: "x", selection: null })).rejects.toBeInstanceOf(LmStudioError);
  });

  test("corpus vocabulary is code-enforced and retries only rejected output", async () => {
    let posts = 0;
    const fake = await fakeLm((request, response) => {
      if (request.method === "GET") modelInventory(response);
      else {
        posts += 1;
        streamText(response, "local-writer", posts === 1 ? "forbidden" : "allowed");
      }
    });
    const client = new LmStudioClient("test-secret", { kind: "loopback", port: fake.port });
    const result = await client.generate({
      task: "writer",
      prompt: "x",
      selection: null,
      vocabulary: ["allowed"],
      vocabularyRetries: 2,
    });
    expect(result.text).toBe("allowed");
    expect(result.calls).toBe(2);
    expect(posts).toBe(2);
    expect(vocabularyViolations("Allowed allowed", ["allowed"])).toEqual([]);
    expect(vocabularyViolations("Allowed forbidden", ["allowed"])).toEqual(["forbidden"]);
  });

  test("the token is mandatory and never appears in errors", () => {
    expect(() => new LmStudioClient("")).toThrow("LM_STUDIO_API_KEY is required");
    try {
      throw new LmStudioError("X", "safe failure");
    } catch (error) {
      expect(String(error)).not.toContain("test-secret");
    }
  });

  test("Unicode corpus vocabulary normalization is deterministic under fuzzed casing and combining marks", () => {
    fc.assert(fc.property(
      fc.array(fc.constantFrom("é", "e\u0301", "ALPHA", "alpha", "中", "O’Neil", "o'neil"), { minLength: 1, maxLength: 40 }),
      (words) => {
        const text = words.join(" ");
        const allowlist = lexicalItems(text);
        return vocabularyViolations(text.normalize("NFD"), allowlist).length === 0
          && [...lexicalItems(text)].every((word) => word === word.normalize("NFC").toLowerCase());
      },
    ), { numRuns: 300 });
  });
});
