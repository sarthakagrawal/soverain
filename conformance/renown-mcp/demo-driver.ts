#!/usr/bin/env bun
/**
 * demo-driver.ts — the R3 wave demo's headless client, owned by the fan-in
 * task (§5.3, §0.5). Drives one MCP session and one LSP session against a
 * caller-supplied corpus root and prints evidence to stdout for
 * `checkpoints/r3-demo.sh` to show and for the composition suite to grep:
 * the serve-before-accept rejection text, the accepted retry, the
 * `definition` tool result, and the LSP completion-accept receipt
 * (`.renown/receipts/lsp.jsonl`).
 *
 * Two minimal clients mirror the transport pins (§1.5 Content-Length
 * frames for LSP, §3.1.1 NDJSON for MCP) — conformance code, not a test
 * file: nothing here is imported from a `*.test.ts` module.
 *
 * Usage: `bun conformance/renown-mcp/demo-driver.ts <corpus-root>` with
 * `SOVERAIN_HOME` set in the environment by the caller.
 */
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const MCP_SERVER = fileURLToPath(new URL("../../packages/renown-mcp/src/server.ts", import.meta.url));
const LSP_SERVER = fileURLToPath(new URL("../../packages/renown-lsp/src/server.ts", import.meta.url));

interface Msg {
  jsonrpc: string;
  id?: number | string | null;
  method?: string;
  params?: unknown;
  result?: unknown;
  error?: { code: number; message: string };
}

/** A minimal NDJSON MCP client — mirrors §3.1's framing. */
class McpSession {
  private readonly proc: ReturnType<typeof Bun.spawn>;
  private buffer = "";
  readonly lines: Msg[] = [];
  private nextId = 1;
  private readonly pump: Promise<void>;

  constructor(env: Record<string, string | undefined>) {
    this.proc = Bun.spawn([process.execPath, MCP_SERVER], { stdin: "pipe", stdout: "pipe", stderr: "inherit", env });
    this.pump = (async () => {
      const decoder = new TextDecoder();
      for await (const chunk of this.proc.stdout as AsyncIterable<Uint8Array>) {
        this.buffer += decoder.decode(chunk);
        let index = this.buffer.indexOf("\n");
        while (index !== -1) {
          this.lines.push(JSON.parse(this.buffer.slice(0, index)) as Msg);
          this.buffer = this.buffer.slice(index + 1);
          index = this.buffer.indexOf("\n");
        }
      }
    })();
  }

  async request(method: string, params?: unknown): Promise<Msg> {
    const id = this.nextId++;
    const stdin = this.proc.stdin as unknown as { write(t: string): void; flush(): void };
    stdin.write(JSON.stringify(params === undefined ? { jsonrpc: "2.0", id, method } : { jsonrpc: "2.0", id, method, params }) + "\n");
    stdin.flush();
    const start = Date.now();
    for (;;) {
      const found = this.lines.find((m) => m.id === id);
      if (found !== undefined) return found;
      if (Date.now() - start > 15_000) throw new Error(`timed out waiting for ${method}`);
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
  }

  notify(method: string, params?: unknown): void {
    const stdin = this.proc.stdin as unknown as { write(t: string): void; flush(): void };
    stdin.write(JSON.stringify(params === undefined ? { jsonrpc: "2.0", method } : { jsonrpc: "2.0", method, params }) + "\n");
    stdin.flush();
  }

  async end(): Promise<number> {
    (this.proc.stdin as unknown as { end(): void }).end();
    const exit = await Promise.race([
      this.proc.exited,
      new Promise<never>((_, reject) => setTimeout(() => reject(new Error("mcp server did not exit on stdin EOF")), 10_000)),
    ]);
    await this.pump;
    return exit;
  }
}

/** A minimal LSP base-protocol client — mirrors §1.5's transport. */
class LspSession {
  private readonly proc: ReturnType<typeof Bun.spawn>;
  private buffer = Buffer.alloc(0);
  readonly messages: Msg[] = [];
  private nextId = 1;
  private readonly pump: Promise<void>;

  constructor(env: Record<string, string | undefined>) {
    this.proc = Bun.spawn([process.execPath, LSP_SERVER], { stdin: "pipe", stdout: "pipe", stderr: "inherit", env });
    this.pump = (async () => {
      for await (const chunk of this.proc.stdout as AsyncIterable<Uint8Array>) {
        this.buffer = Buffer.concat([this.buffer, Buffer.from(chunk)]);
        for (;;) {
          const headerEnd = this.buffer.indexOf("\r\n\r\n");
          if (headerEnd === -1) break;
          const match = /Content-Length: (\d+)/i.exec(this.buffer.subarray(0, headerEnd).toString("utf8"));
          if (match === null) throw new Error("protocol corruption: headerless frame");
          const frameEnd = headerEnd + 4 + Number(match[1]);
          if (this.buffer.length < frameEnd) break;
          this.messages.push(JSON.parse(this.buffer.subarray(headerEnd + 4, frameEnd).toString("utf8")) as Msg);
          this.buffer = this.buffer.subarray(frameEnd);
        }
      }
    })();
  }

  send(message: Record<string, unknown>): void {
    const body = JSON.stringify({ jsonrpc: "2.0", ...message });
    const stdin = this.proc.stdin as unknown as { write(t: string): void; flush(): void };
    stdin.write(`Content-Length: ${Buffer.byteLength(body, "utf8")}\r\n\r\n${body}`);
    stdin.flush();
  }

  private async wait<T>(picker: () => T | undefined, label: string, timeout = 15_000): Promise<T> {
    const start = Date.now();
    for (;;) {
      const found = picker();
      if (found !== undefined) return found;
      if (Date.now() - start > timeout) throw new Error(`timed out waiting for ${label}`);
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
  }

  async request(method: string, params: unknown): Promise<Msg> {
    const id = this.nextId++;
    this.send({ id, method, params });
    return this.wait(() => this.messages.find((m) => m.id === id && m.method === undefined), `${method} response`);
  }

  notify(method: string, params?: unknown): void {
    this.send(params === undefined ? { method } : { method, params });
  }

  async notification(method: string): Promise<Msg> {
    return this.wait(() => this.messages.find((m) => m.method === method), `${method} notification`);
  }

  async end(): Promise<number> {
    (this.proc.stdin as unknown as { end(): void }).end();
    const exit = await Promise.race([
      this.proc.exited,
      new Promise<never>((_, reject) => setTimeout(() => reject(new Error("lsp server did not exit on stdin EOF")), 10_000)),
    ]);
    await this.pump;
    return exit;
  }
}

function posOf(text: string, index: number): { line: number; character: number } {
  const before = text.slice(0, index);
  return { line: before.split("\n").length - 1, character: index - (before.lastIndexOf("\n") + 1) };
}

function fail(message: string): never {
  console.error(`demo-driver: ${message}`);
  process.exit(1);
}

async function driveMcp(root: string, env: Record<string, string | undefined>): Promise<void> {
  console.log("-- MCP session --");
  const mcp = new McpSession(env);
  await mcp.request("initialize", { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "conformance", version: "0" } });
  mcp.notify("notifications/initialized");

  const rejected = await mcp.request("tools/call", {
    name: "check",
    arguments: { root, path: "docs/agent-draft.md", text: "{<Recall memo draft. ^e_acme-corp>}\n" },
  });
  const rejectedResult = rejected.result as { content: { text: string }[]; isError?: boolean };
  const rejectedText = rejectedResult?.content?.[0]?.text ?? "";
  console.log(`serve rejection: ${rejectedText}`);
  const rejectedEnvelope = JSON.parse(rejectedText) as { rejection?: string };
  if (rejectedEnvelope.rejection !== "serve-before-accept") fail("expected a serve-before-accept rejection on the first check call");

  const retried = await mcp.request("tools/call", {
    name: "check",
    arguments: { root, path: "docs/agent-draft.md", text: "{<Recall memo draft. ^e_acme-corp>}\n" },
  });
  const retriedResult = retried.result as { content: { text: string }[]; isError?: boolean };
  console.log(`accepted retry: ${retriedResult?.content?.[0]?.text ?? ""}`);
  if (retriedResult?.isError === true) fail("the retried check call was still rejected after the handle was served");

  const definition = await mcp.request("tools/call", { name: "definition", arguments: { root, handle: "e_widget" } });
  const definitionResult = definition.result as { content: { text: string }[]; isError?: boolean };
  console.log(`definition tool: ${definitionResult?.content?.[0]?.text ?? ""}`);
  if (definitionResult?.isError === true) fail("the definition tool call failed");

  const exit = await mcp.end();
  if (exit !== 0) fail(`mcp server did not exit 0 on stdin EOF (got ${String(exit)})`);
  console.log("MCP session complete: exit 0");
}

async function driveLsp(root: string, env: Record<string, string | undefined>): Promise<void> {
  console.log("-- LSP session --");
  const lsp = new LspSession(env);
  await lsp.request("initialize", {
    processId: null,
    capabilities: {},
    clientInfo: { name: "conformance", version: "0" },
    workspaceFolders: [{ uri: pathToFileURL(root).href, name: "corpus" }],
  });
  lsp.notify("initialized", {});

  const notesText = readFileSync(join(root, "docs", "notes.md"), "utf8");
  const notesUri = pathToFileURL(join(root, "docs", "notes.md")).href;
  lsp.notify("textDocument/didOpen", { textDocument: { uri: notesUri, languageId: "renown", version: 1, text: notesText } });

  const completion = await lsp.request("textDocument/completion", {
    textDocument: { uri: notesUri },
    position: posOf(notesText, notesText.indexOf("e_acme-corp") + 4),
  });
  const raw = completion.result as { items?: unknown[] } | unknown[];
  const items = (Array.isArray(raw) ? raw : (raw?.items ?? [])) as { label: string; command?: { command: string; arguments?: unknown[] } }[];
  const acme = items.find((i) => i.label === "e_acme-corp");
  if (acme?.command?.arguments === undefined) fail("no receipt command on the e_acme-corp completion item");

  await lsp.request("workspace/executeCommand", { command: "renown.recordReceipt", arguments: acme.command.arguments });
  const receiptNotification = await lsp.notification("renown/receipt");
  console.log(`completion-accept receipt notification: ${JSON.stringify(receiptNotification.params)}`);

  const exit = await lsp.end();
  if (exit !== 0) fail(`lsp server did not exit 0 on stdin EOF (got ${String(exit)})`);
  console.log("LSP session complete: exit 0");

  const receiptsFile = join(root, ".renown", "receipts", "lsp.jsonl");
  if (!existsSync(receiptsFile)) fail(`expected receipts file missing: ${receiptsFile}`);
  console.log(`lsp receipt file: ${receiptsFile}`);
  console.log(readFileSync(receiptsFile, "utf8").trim());
}

async function main(): Promise<void> {
  const root = process.argv[2];
  if (root === undefined) fail("usage: demo-driver.ts <corpus-root>");
  const env = { ...process.env };

  await driveMcp(root, env);
  await driveLsp(root, env);

  console.log("demo-driver: both channels driven to completion");
}

await main();
