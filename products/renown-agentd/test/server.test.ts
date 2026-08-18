import { afterEach, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync, statSync } from "node:fs";
import { createConnection } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { startAgentServer, type RunningAgentServer } from "../src/server.js";
import type { GenerateRequest, GenerateResult } from "../src/lm-studio.js";

const running: RunningAgentServer[] = [];
const temporary: string[] = [];

async function request(path: string, value: unknown): Promise<Record<string, unknown>> {
  return await new Promise((resolve, reject) => {
    const socket = createConnection({ path });
    let input = "";
    socket.setEncoding("utf8");
    socket.on("connect", () => socket.write(`${JSON.stringify(value)}\n`));
    socket.on("data", (chunk) => { input += chunk; });
    socket.on("end", () => {
      try {
        resolve(JSON.parse(input.trim()) as Record<string, unknown>);
      } catch (error) {
        reject(error);
      }
    });
    socket.on("error", reject);
  });
}

afterEach(async () => {
  for (const server of running.splice(0)) await server.close();
  for (const directory of temporary.splice(0)) rmSync(directory, { recursive: true, force: true });
});

describe("renown-agent/1 local service", () => {
  test("the socket is owner-only and hello makes no model call", async () => {
    const directory = mkdtempSync(join(tmpdir(), "renown-agentd-test-"));
    temporary.push(directory);
    const path = join(directory, "agent.sock");
    let calls = 0;
    const server = await startAgentServer({
      mode: "local-preview",
      token: "not-logged",
      path,
      lmClient: { generate: async () => { calls += 1; throw new Error("not expected"); } },
    });
    running.push(server);

    expect(statSync(path).mode & 0o777).toBe(0o600);
    const response = await request(path, { id: "hello-1", method: "hello", params: {} });
    expect(response["ok"]).toBe(true);
    expect(response["result"]).toMatchObject({ protocol: "renown-agent/1", serviceMode: "local-preview", certified: false });
    expect(calls).toBe(0);
  });

  test("preview forwards only the explicit structured disclosure", async () => {
    const directory = mkdtempSync(join(tmpdir(), "renown-agentd-test-"));
    temporary.push(directory);
    const path = join(directory, "agent.sock");
    const seen: GenerateRequest[] = [];
    const server = await startAgentServer({
      mode: "local-preview",
      token: "not-logged",
      path,
      lmClient: {
        generate: async (value): Promise<GenerateResult> => {
          seen.push(value);
          return { task: value.task, text: "preview result", model: "local-writer", calls: 1 };
        },
      },
    });
    running.push(server);

    const response = await request(path, {
      id: "preview-1",
      method: "preview",
      params: { task: "writer", prompt: "explicit prompt", selection: "explicit selection" },
    });
    expect(response).toMatchObject({
      id: "preview-1",
      ok: true,
      result: { task: "writer", text: "preview result", model: "local-writer" },
    });
    expect(seen.map(({ signal: _signal, ...value }) => value)).toEqual([{ task: "writer", prompt: "explicit prompt", selection: "explicit selection" }]);
    expect(seen[0]?.signal).toBeInstanceOf(AbortSignal);
  });

  test("disconnecting the only client aborts the broker-side model request", async () => {
    const directory = mkdtempSync(join(tmpdir(), "renown-agentd-test-"));
    temporary.push(directory);
    const path = join(directory, "agent.sock");
    let observed: AbortSignal | undefined;
    let resolveObserved: (() => void) | undefined;
    const aborted = new Promise<void>((resolve) => { resolveObserved = resolve; });
    const server = await startAgentServer({
      mode: "local-preview", token: "not-logged", path,
      lmClient: { generate: async (value) => await new Promise<GenerateResult>((_resolve, reject) => {
        observed = value.signal;
        value.signal?.addEventListener("abort", () => { resolveObserved?.(); reject(new Error("aborted")); }, { once: true });
      }) },
    });
    running.push(server);
    const socket = createConnection({ path });
    await new Promise<void>((resolve, reject) => {
      socket.once("connect", () => {
        socket.write(`${JSON.stringify({ id: "cancel-1", method: "preview", params: { task: "writer", prompt: "x", selection: null } })}\n`, resolve);
      });
      socket.once("error", reject);
    });
    for (let attempt = 0; attempt < 100 && observed === undefined; attempt += 1) await Bun.sleep(1);
    socket.destroy();
    await aborted;
    expect(observed?.aborted).toBe(true);
  });

  test("certified mode reports every missing prerequisite and never downgrades to preview", async () => {
    const directory = mkdtempSync(join(tmpdir(), "renown-agentd-test-"));
    temporary.push(directory);
    const path = join(directory, "agent.sock");
    let calls = 0;
    const server = await startAgentServer({
      mode: "certified-linux",
      token: "not-logged",
      path,
      lmClient: { generate: async () => { calls += 1; throw new Error("not expected"); } },
    });
    running.push(server);

    const hello = await request(path, { id: "hello-2", method: "hello", params: {} });
    expect(hello).toMatchObject({ id: "hello-2", ok: true, result: { serviceMode: "certified-linux", certified: false } });
    expect(Object.values((hello["result"] as { prerequisites: Record<string, boolean> }).prerequisites)).toEqual([
      false, false, false, false, false, false, false,
    ]);
    const preview = await request(path, {
      id: "preview-2",
      method: "preview",
      params: { task: "writer", prompt: "x", selection: null },
    });
    expect(preview).toMatchObject({ id: "preview-2", ok: false, error: { code: "AI_MODE" } });
    expect(calls).toBe(0);
  });
});
