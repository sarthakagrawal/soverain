import { afterEach, describe, expect, test } from "bun:test";
import { chmodSync, mkdtempSync, rmSync } from "node:fs";
import { createServer, type Server } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { agentSocketPath, requestAgent, RenownAgentError } from "../src/ai-client.js";

const servers: Server[] = [];
const directories: string[] = [];

async function socketServer(
  responder: (request: Record<string, unknown>) => unknown,
): Promise<string> {
  const directory = mkdtempSync(join(tmpdir(), "renown-ai-client-"));
  directories.push(directory);
  const path = join(directory, "agent.sock");
  const server = createServer((socket) => {
    socket.setEncoding("utf8");
    let input = "";
    socket.on("data", (chunk) => {
      input += chunk;
      const newline = input.indexOf("\n");
      if (newline < 0) return;
      const request = JSON.parse(input.slice(0, newline)) as Record<string, unknown>;
      const result = responder(request);
      socket.end(`${JSON.stringify({ id: request["id"], ok: true, result })}\n`);
    });
  });
  servers.push(server);
  await new Promise<void>((resolve) => server.listen(path, resolve));
  chmodSync(path, 0o600);
  return path;
}

afterEach(async () => {
  delete process.env["RENOWN_AGENT_SOCKET"];
  for (const server of servers.splice(0)) await new Promise<void>((resolve) => server.close(() => resolve()));
  for (const directory of directories.splice(0)) rmSync(directory, { recursive: true, force: true });
});

describe("the lazy extension broker client", () => {
  test("uses the operator socket override and validates one correlated response", async () => {
    const path = await socketServer((request) => {
      expect(request["method"]).toBe("hello");
      return { protocol: "renown-agent/1", certified: false };
    });
    process.env["RENOWN_AGENT_SOCKET"] = path;
    expect(agentSocketPath("local-preview")).toBe(path);
    const result = await requestAgent<{ protocol: string; certified: boolean }>("local-preview", "hello", {}, 2_000);
    expect(result).toEqual({ protocol: "renown-agent/1", certified: false });
  });

  test("refuses a mismatched response id", async () => {
    const directory = mkdtempSync(join(tmpdir(), "renown-ai-client-"));
    directories.push(directory);
    const path = join(directory, "agent.sock");
    const server = createServer((socket) => {
      socket.setEncoding("utf8");
      socket.once("data", () => socket.end(`${JSON.stringify({ id: "wrong", ok: true, result: {} })}\n`));
    });
    servers.push(server);
    await new Promise<void>((resolve) => server.listen(path, resolve));
    chmodSync(path, 0o600);
    process.env["RENOWN_AGENT_SOCKET"] = path;
    await expect(requestAgent("local-preview", "hello", {}, 2_000)).rejects.toBeInstanceOf(RenownAgentError);
  });

  test("refuses ambiguous or field-extended broker envelopes", async () => {
    const directory = mkdtempSync(join(tmpdir(), "renown-ai-client-"));
    directories.push(directory);
    const path = join(directory, "agent.sock");
    const server = createServer((socket) => {
      socket.setEncoding("utf8");
      socket.once("data", (chunk: string) => {
        const request = JSON.parse(chunk.trim()) as { id: string };
        socket.end(`${JSON.stringify({ id: request.id, ok: true, result: {}, error: { code: "X", message: "ambiguous" } })}\n`);
      });
    });
    servers.push(server);
    await new Promise<void>((resolve) => server.listen(path, resolve));
    chmodSync(path, 0o600);
    process.env["RENOWN_AGENT_SOCKET"] = path;
    await expect(requestAgent("local-preview", "hello", {}, 2_000)).rejects.toMatchObject({ code: "AI_PROTOCOL" });
  });

  test("a missing socket is an isolated AI_UNAVAILABLE error", async () => {
    process.env["RENOWN_AGENT_SOCKET"] = join(tmpdir(), `renown-no-socket-${Date.now().toString()}.sock`);
    await expect(requestAgent("local-preview", "hello", {}, 500)).rejects.toMatchObject({ code: "AI_UNAVAILABLE" });
  });

  test("cancellation closes a pending request and unsafe socket permissions are rejected", async () => {
    const directory = mkdtempSync(join(tmpdir(), "renown-ai-client-"));
    directories.push(directory);
    const path = join(directory, "agent.sock");
    const server = createServer(() => { /* deliberately pending */ });
    servers.push(server);
    await new Promise<void>((resolve) => server.listen(path, resolve));
    chmodSync(path, 0o600);
    process.env["RENOWN_AGENT_SOCKET"] = path;
    let listener: (() => void) | undefined;
    const cancellation = {
      isCancellationRequested: false,
      onCancellationRequested: (value: () => void) => { listener = value; return { dispose: () => { listener = undefined; } }; },
    };
    const request = requestAgent("local-preview", "hello", {}, 10_000, cancellation);
    listener?.();
    await expect(request).rejects.toMatchObject({ code: "AI_CANCELLED" });

    chmodSync(path, 0o666);
    await expect(requestAgent("local-preview", "hello", {}, 100)).rejects.toMatchObject({ code: "AI_SOCKET" });
  });
});
