/**
 * Red-phase suite for conformance/renown-mcp/transcripts.test.ts — the R3
 * wave fan-in, subtask 2: the cross-channel audit integration and the
 * wave demo artifacts.
 * Contract: specs/contracts/r3-interfaces.md §5.2.2(b) (one temp corpus;
 * a scripted LSP session accepts a completion → .renown/receipts/
 * lsp.jsonl; a scripted MCP session triggers a serve rejection →
 * mcp.jsonl; `renown entities audit --json` then reports receipts.files
 * == 2 with a non-null informedUseRate and a span-grain join for the LSP
 * receipt; the receipts-free copy still reports the honest nulls — the
 * r2 §2.5 regression), §5.3 (checkpoints/r3-demo.sh drives both servers
 * headlessly via conformance/renown-mcp/demo-driver.ts — the serve
 * rejection text, the accepted retry, the definition tool, an LSP
 * completion-accept receipt — then prints the non-null informed-use rate
 * and exits 0; conformance/node-smoke-r3.mjs builds both packages with
 * tsc and drives one pure op each under stock node), §0.2 (the EOF-exit
 * law through the frozen router's launcher verbs — `renown lsp|mcp` with
 * closed stdin exit 0, extra argv is usage exit 2 and never the
 * not-installed line). Fixtures: conformance/fixtures/renown-r3/corpus
 * [ADR-0010]. Demo pins asserted here: the final stdout line is exactly
 * "R3 CHECK-IN: PASS"; stdout shows a numeric informedUseRate, the
 * serve-before-accept rejection, and the LSP receipt evidence
 * (channel "lsp" or lsp.jsonl).
 *
 * Task 7, subtask 2 of 2: 6 tests (13 for the task).
 */
import { describe, test, expect } from "bun:test";
import { spawnSync } from "node:child_process";
import { cpSync, existsSync, mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const REPO = fileURLToPath(new URL("../../", import.meta.url));
const LSP_SERVER = fileURLToPath(new URL("../../packages/renown-lsp/src/server.ts", import.meta.url));
const MCP_SERVER = fileURLToPath(new URL("../../packages/renown-mcp/src/server.ts", import.meta.url));
const ROUTER = fileURLToPath(new URL("../../packages/renown-index/src/cli.ts", import.meta.url));
const CORPUS = fileURLToPath(new URL("../fixtures/renown-r3/corpus/", import.meta.url));
const DEMO = join(REPO, "checkpoints", "r3-demo.sh");
const NODE_SMOKE = join(REPO, "conformance", "node-smoke-r3.mjs");
const DEMO_DRIVER = join(REPO, "conformance", "renown-mcp", "demo-driver.ts");

function corpusCopy(): { root: string; home: string; env: Record<string, string | undefined> } {
  const root = mkdtempSync(join(tmpdir(), "r3-cross-corpus-"));
  cpSync(CORPUS, root, { recursive: true });
  const home = mkdtempSync(join(tmpdir(), "r3-cross-home-"));
  return { root, home, env: { ...process.env, SOVERAIN_HOME: home } };
}

function indexCorpus(root: string, env: Record<string, string | undefined>): void {
  const out = spawnSync(process.execPath, [ROUTER, "index", root], { encoding: "utf8", env });
  if (out.status !== 0) throw new Error(`suite setup: router index failed: ${out.stderr}`);
}

interface Msg {
  jsonrpc: string;
  id?: number | string | null;
  method?: string;
  params?: unknown;
  result?: unknown;
  error?: { code: number; message: string };
}

/** A minimal LSP base-protocol client (Content-Length frames) — §1.5's transport. */
class LspSession {
  private readonly proc: ReturnType<typeof Bun.spawn>;
  private buffer = Buffer.alloc(0);
  readonly messages: Msg[] = [];
  private nextId = 1;
  private readonly pump: Promise<void>;

  constructor(env: Record<string, string | undefined>) {
    if (!existsSync(LSP_SERVER)) throw new Error("red: packages/renown-lsp/src/server.ts is not implemented yet");
    this.proc = Bun.spawn([process.execPath, LSP_SERVER], { stdin: "pipe", stdout: "pipe", stderr: "pipe", env });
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

/** A minimal NDJSON MCP client — §3.1's framing. */
class McpSession {
  private readonly proc: ReturnType<typeof Bun.spawn>;
  private buffer = "";
  readonly lines: Msg[] = [];
  private nextId = 1;
  private readonly pump: Promise<void>;

  constructor(env: Record<string, string | undefined>) {
    if (!existsSync(MCP_SERVER)) throw new Error("red: packages/renown-mcp/src/server.ts is not implemented yet");
    this.proc = Bun.spawn([process.execPath, MCP_SERVER], { stdin: "pipe", stdout: "pipe", stderr: "pipe", env });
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

function posOf(text: string, index: number): { line: number; character: number } {
  const before = text.slice(0, index);
  return { line: before.split("\n").length - 1, character: index - (before.lastIndexOf("\n") + 1) };
}

let demoStdout: string | null = null;

describe("the cross-channel audit integration (§5.2.2(b))", () => {
  test("an LSP accept and an MCP serve feed one audit: files 2, non-null rate, span-grain join", async () => {
    const { root, env } = corpusCopy();
    indexCorpus(root, env);

    // Channel 1: the LSP session accepts a completion inside the indexed
    // e_acme-corp occurrence — the receipt lands span-grain.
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
    const items = (Array.isArray(raw) ? raw : (raw.items ?? [])) as { label: string; command?: { command: string; arguments?: unknown[] } }[];
    const acme = items.find((i) => i.label === "e_acme-corp");
    if (acme?.command?.arguments === undefined) throw new Error("vacuity: no receipt command on the e_acme-corp item");
    await lsp.request("workspace/executeCommand", { command: "renown.recordReceipt", arguments: acme.command.arguments });
    await lsp.notification("renown/receipt");
    expect(await lsp.end()).toBe(0);
    expect(existsSync(join(root, ".renown", "receipts", "lsp.jsonl"))).toBe(true);

    // Channel 2: the MCP session triggers a serve rejection for e_widget.
    const mcp = new McpSession(env);
    await mcp.request("initialize", { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "conformance", version: "0" } });
    const rejected = await mcp.request("tools/call", {
      name: "check",
      arguments: { root, path: "docs/agent-draft.md", text: "{<Recall memo draft. ^e_widget>}\n" },
    });
    const result = rejected.result as { content: { text: string }[]; isError?: boolean };
    expect(result.isError).toBe(true);
    expect((JSON.parse(result.content[0]!.text) as { schema: string }).schema).toBe("renown-mcp-serve/1");
    expect(await mcp.end()).toBe(0);
    expect(existsSync(join(root, ".renown", "receipts", "mcp.jsonl"))).toBe(true);

    // The moment the identity claim becomes measurable: both channels in
    // one audit, span-grain for the LSP receipt.
    const audited = spawnSync(process.execPath, [ROUTER, "entities", "audit", "--root", root, "--json"], { encoding: "utf8", env });
    const audit = JSON.parse(audited.stdout.trim()) as {
      receipts: { records: number; malformed: number; files: number } | null;
      informedUseRate: number | null;
      receiptJoins?: { handle: string; joinGrain: string }[];
    };
    expect(audit.receipts).toEqual({ records: 2, malformed: 0, files: 2 });
    expect(audit.informedUseRate).toBe(0.25); // the accepted completion informs 1 of the 4 handle uses
    expect(audit.receiptJoins).toContainEqual({ handle: "e_acme-corp", joinGrain: "span" });
  }, 90_000);

  test("the receipts-free copy still reports the honest nulls (r2 §2.5 regression)", () => {
    const { root, env } = corpusCopy();
    indexCorpus(root, env);
    const audited = spawnSync(process.execPath, [ROUTER, "entities", "audit", "--root", root, "--json"], { encoding: "utf8", env });
    const audit = JSON.parse(audited.stdout.trim()) as { receipts: unknown; informedUseRate: unknown; note?: string };
    expect(audit.receipts).toBeNull();
    expect(audit.informedUseRate).toBeNull();
    expect(audit.note).toBe("no receipts recorded (write-time service not yet in use)");
  }, 60_000);
});

describe("the wave demo artifacts (§5.3)", () => {
  test("checkpoints/r3-demo.sh runs green from a clean tree and prints the claim", () => {
    if (!existsSync(DEMO)) throw new Error("red: checkpoints/r3-demo.sh does not exist yet");
    const out = spawnSync("bash", [DEMO], { cwd: REPO, encoding: "utf8", timeout: 300_000 });
    demoStdout = out.stdout;
    expect(out.status).toBe(0);
    const lines = out.stdout.trim().split("\n");
    expect(lines.at(-1)).toBe("R3 CHECK-IN: PASS");
    // The program's claim condition, first satisfied here: a numeric
    // informed-use rate (never null) somewhere in the demo's audit output.
    expect(/"informedUseRate":\s*[0-9]/.test(out.stdout)).toBe(true);
  }, 310_000);

  test("the demo drove both channels through the driver: rejection text and LSP receipt evidence", () => {
    if (!existsSync(DEMO_DRIVER)) throw new Error("red: conformance/renown-mcp/demo-driver.ts does not exist yet");
    if (demoStdout === null) throw new Error("vacuity: the demo did not run (see the previous test)");
    expect(readFileSync(DEMO, "utf8")).toContain("demo-driver.ts");
    expect(demoStdout).toContain("serve-before-accept");
    expect(/"channel":\s*"lsp"|lsp\.jsonl/.test(demoStdout)).toBe(true);
  });

  test("conformance/node-smoke-r3.mjs builds both packages and passes under stock node", () => {
    if (!existsSync(NODE_SMOKE)) throw new Error("red: conformance/node-smoke-r3.mjs does not exist yet");
    const out = spawnSync("node", [NODE_SMOKE], { cwd: REPO, encoding: "utf8", timeout: 300_000 });
    expect(out.status).toBe(0);
  }, 310_000);
});

describe("the launcher verbs and the EOF-exit law (§0.2)", () => {
  test("`renown lsp` and `renown mcp` exit 0 on closed stdin; extra argv is usage exit 2, never the not-installed line", async () => {
    for (const verb of ["lsp", "mcp"] as const) {
      const proc = Bun.spawn([process.execPath, ROUTER, verb], { stdin: "pipe", stdout: "pipe", stderr: "pipe" });
      (proc.stdin as unknown as { end(): void }).end();
      const exit = await Promise.race([
        proc.exited,
        new Promise<never>((_, reject) => setTimeout(() => reject(new Error(`renown ${verb} did not exit on stdin EOF`)), 15_000)),
      ]);
      expect(exit).toBe(0);
      expect(await new Response(proc.stdout).text()).toBe("");

      const usage = spawnSync(process.execPath, [ROUTER, verb, "--extra"], { encoding: "utf8" });
      expect(usage.status).toBe(2);
      expect(usage.stderr).not.toContain("not yet installed");
      expect(usage.stderr.length).toBeGreaterThan(0);
    }
  }, 60_000);
});
