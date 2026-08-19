/**
 * Red-phase suite for packages/renown-mcp/src/identity-tools.ts — task 6
 * of the R3 mcp stream: serve-before-accept, the three identity tools,
 * and `src/index.ts` `[ADR-0010]`.
 * Contract: specs/contracts/r3-interfaces.md §3.3 (the gate parses the
 * submitted text, collects declared-handle occurrence names, and rejects
 * when any is unserved AND resolvable; the rejection IS the serving —
 * renown-mcp-serve/1 with isError, served sorted by handle covering ALL
 * unserved resolvable handles, one receipt per entry appended to
 * .renown/receipts/mcp.jsonl with channel "mcp", writer
 * "mcp:" + clientInfo.name, document = the call's path or null, span =
 * the handle's first occurrence in the submitted text; the retry passes;
 * parse-failed text and card-less handles never gate; `definition`
 * proactively serves with null document/span; `entities` (no scaffold)
 * and `judge` ride the §0.6 router seam returning frozen envelopes
 * verbatim — router exit 1 is a result, exit 2 is RM004; session state is
 * in-process only), §3.1.2 (writer), §0.2 (stdout law over sessions,
 * EOF-exit, extra argv usage), §3.3.8 (runCli + the index.ts exports),
 * r2 §2.7 (receipt shape). Fixtures: conformance/fixtures/renown-r3/
 * corpus [ADR-0010]; the R2 recorded-judge fixtures prove the RM004 path.
 *
 * The suite spawns the real server (src/server.ts self-start composes
 * §3.3's gate + tools once this task lands). Dynamic checks keep the red
 * per-test.
 *
 * Task 6, subtask 1 of 1: 13 tests.
 */
import { describe, test, expect } from "bun:test";
import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import { cpSync, existsSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { isRagNameForVersion } from "@soverain/renown-core";

const SERVER = fileURLToPath(new URL("../src/server.ts", import.meta.url));
const INDEX = fileURLToPath(new URL("../src/index.ts", import.meta.url));
const INDEX_URL = new URL("../src/index.ts", import.meta.url);
const ROUTER = fileURLToPath(new URL("../../renown-index/src/cli.ts", import.meta.url));
const CORPUS = fileURLToPath(new URL("../../../conformance/fixtures/renown-r3/corpus/", import.meta.url));
const JUDGE_FIXTURES = fileURLToPath(new URL("../../../conformance/fixtures/renown-identity/judge/", import.meta.url));

const ACME_V2 = "Acme Corporation, the US industrial holding company headquartered in Toledo.";
const WIDGET_V1 = "Widget, the flagship receiver product line.";
const PROP_V1 = "The widget line ships within the third quarter.";
const SERVE_NOTE =
  "first use of a handle in a session must follow definition service (renown-implementation-plan §1.2.2); the definition(s) above are now served — retry the call";
const sha256 = (t: string): string => createHash("sha256").update(t, "utf8").digest("hex");

interface Rpc {
  jsonrpc: string;
  id?: number | string | null;
  result?: unknown;
  error?: { code: number; message: string };
}

function corpusCopy(): { root: string; home: string; env: Record<string, string | undefined> } {
  const root = mkdtempSync(join(tmpdir(), "rm-idt-corpus-"));
  cpSync(CORPUS, root, { recursive: true });
  const home = mkdtempSync(join(tmpdir(), "rm-idt-home-"));
  const env = { ...process.env, SOVERAIN_HOME: home };
  delete env["RENOWN_JUDGE"]; // the §2.4.2 interlock stays closed in CI
  return { root, home, env };
}

function receiptsAt(root: string): Record<string, unknown>[] {
  const file = join(root, ".renown", "receipts", "mcp.jsonl");
  if (!existsSync(file)) return [];
  return readFileSync(file, "utf8")
    .trim()
    .split("\n")
    .filter((line) => line !== "")
    .map((line) => JSON.parse(line) as Record<string, unknown>);
}

class McpSession {
  private readonly proc: ReturnType<typeof Bun.spawn>;
  private buffer = "";
  private leftoverAtEnd = -1;
  readonly lines: Rpc[] = [];
  private nextId = 1;
  private readonly pump: Promise<void>;

  constructor(env: Record<string, string | undefined>) {
    if (!existsSync(SERVER)) throw new Error("red: packages/renown-mcp/src/server.ts is not implemented yet");
    this.proc = Bun.spawn([process.execPath, SERVER], { stdin: "pipe", stdout: "pipe", stderr: "pipe", env });
    this.pump = (async () => {
      const decoder = new TextDecoder();
      for await (const chunk of this.proc.stdout as AsyncIterable<Uint8Array>) {
        this.buffer += decoder.decode(chunk);
        let index = this.buffer.indexOf("\n");
        while (index !== -1) {
          const line = this.buffer.slice(0, index);
          this.buffer = this.buffer.slice(index + 1);
          this.lines.push(JSON.parse(line) as Rpc);
          index = this.buffer.indexOf("\n");
        }
      }
      this.leftoverAtEnd = this.buffer.length;
    })();
  }

  send(message: unknown): void {
    const stdin = this.proc.stdin as unknown as { write(text: string): void; flush(): void };
    stdin.write((typeof message === "string" ? message : JSON.stringify(message)) + "\n");
    stdin.flush();
  }

  private async wait(predicate: (m: Rpc) => boolean, label: string, timeout = 15_000): Promise<Rpc> {
    const start = Date.now();
    for (;;) {
      const found = this.lines.find(predicate);
      if (found !== undefined) return found;
      if (Date.now() - start > timeout) throw new Error(`timed out waiting for ${label}`);
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
  }

  async request(method: string, params?: unknown): Promise<Rpc> {
    const id = this.nextId++;
    this.send(params === undefined ? { jsonrpc: "2.0", id, method } : { jsonrpc: "2.0", id, method, params });
    return this.wait((m) => m.id === id, `${method} response`);
  }

  async initialize(): Promise<void> {
    const reply = await this.request("initialize", {
      protocolVersion: "2025-06-18",
      capabilities: {},
      clientInfo: { name: "conformance", version: "0" },
    });
    if (reply.error !== undefined) throw new Error(`initialize failed: ${JSON.stringify(reply.error)}`);
    this.send({ jsonrpc: "2.0", method: "notifications/initialized" });
  }

  async call(name: string, args: Record<string, unknown>): Promise<{ rpc: Rpc; envelope: Record<string, unknown>; isError: boolean }> {
    const rpc = await this.request("tools/call", { name, arguments: args });
    if (rpc.error !== undefined) return { rpc, envelope: {}, isError: true };
    const result = rpc.result as { content: { type: string; text: string }[]; isError?: boolean };
    return { rpc, envelope: JSON.parse(result.content[0]!.text) as Record<string, unknown>, isError: result.isError === true };
  }

  async end(): Promise<{ exit: number; framedClean: boolean }> {
    (this.proc.stdin as unknown as { end(): void }).end();
    const exit = await Promise.race([
      this.proc.exited,
      new Promise<never>((_, reject) => setTimeout(() => reject(new Error("server did not exit on stdin EOF")), 10_000)),
    ]);
    await this.pump;
    return { exit, framedClean: this.leftoverAtEnd === 0 };
  }
}

async function session(env: Record<string, string | undefined>): Promise<McpSession> {
  const s = new McpSession(env);
  await s.initialize();
  return s;
}

const DRAFT = "{<Recall memo draft. ^e_acme-corp>}\n";

describe("the additive eight-tool surface (§3.1.5, §3.3)", () => {
  test("the spawned server lists eight sorted tools with pinned schemas", async () => {
    const { env } = corpusCopy();
    const s = await session(env);
    const reply = await s.request("tools/list");
    const tools = (reply.result as { tools: { name: string; inputSchema: { required: string[]; additionalProperties: boolean } }[] }).tools;
    expect(tools.map((t) => t.name)).toEqual(["ast", "capabilities", "check", "compile", "definition", "entities", "judge", "query"]);
    expect(tools.find((t) => t.name === "definition")?.inputSchema.required).toEqual(["root", "handle"]);
    expect(tools.find((t) => t.name === "entities")?.inputSchema.required).toEqual(["root", "action"]);
    expect(tools.find((t) => t.name === "judge")?.inputSchema.required).toEqual(["root", "handle", "kind"]);
    for (const tool of tools) expect(tool.inputSchema.additionalProperties).toBe(false);
    await s.end();
  }, 30_000);
});

describe("serve-before-accept (§3.3.2–.4)", () => {
  test("the rejection IS the serving: renown-mcp-serve/1 with the definition, and the receipt lands", async () => {
    const { root, env } = corpusCopy();
    const s = await session(env);
    const out = await s.call("check", { root, path: "docs/agent-draft.md", text: DRAFT });
    expect(out.isError).toBe(true);
    expect(out.envelope).toEqual({
      ok: false,
      schema: "renown-mcp-serve/1",
      rejection: "serve-before-accept",
      tool: "check",
      served: [
        {
          handle: "e_acme-corp",
          version: "def-v2",
          card: "entities/e_acme-corp.rn",
          definition: ACME_V2,
          contextSha256: sha256(ACME_V2),
        },
      ],
      note: SERVE_NOTE,
    });
    const receipts = receiptsAt(root);
    expect(receipts.length).toBe(1);
    const receipt = receipts[0]!;
    expect(receipt["schema"]).toBe("renown-receipt/1");
    expect(receipt["channel"]).toBe("mcp");
    expect(receipt["writer"]).toBe("mcp:conformance");
    expect(receipt["handle"]).toBe("e_acme-corp");
    expect(receipt["defVersion"]).toBe("def-v2");
    expect(receipt["contextSha256"]).toBe(sha256(ACME_V2));
    expect(receipt["document"]).toBe("docs/agent-draft.md");
    expect(receipt["span"]).toEqual({ startByte: DRAFT.indexOf("e_acme-corp"), endByte: DRAFT.indexOf("e_acme-corp") + "e_acme-corp".length });
    expect(isRagNameForVersion(receipt["handle"] as string, "renown/1.1")).toBe(true);
    expect(receipt["servedAt"]).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,3})?Z$/);
    expect(receipt["contextSha256"]).toMatch(/^[0-9a-f]{64}$/);
    await s.end();
  }, 30_000);

  test("a declared 1.1 uppercase handle is served and recorded without lowercase substitution", async () => {
    const { root, env } = corpusCopy();
    const registryPath = join(root, "renown-registry.json");
    const registry = JSON.parse(readFileSync(registryPath, "utf8")) as {
      entities: Record<string, { card: string; kind?: string }>;
    };
    registry.entities["Sarthak"] = { card: "entities/Sarthak.rn", kind: "person" };
    writeFileSync(registryPath, `${JSON.stringify(registry, null, 2)}\n`);
    writeFileSync(
      join(root, "entities", "Sarthak.rn"),
      "#!renown/1.1\n# Sarthak\n\nCurrent definition:\n\n{<Sarthak, the exact-form fixture person. ^def-v1(active)>}\n",
    );
    const text = "#!renown/1.1\n{<An exact identity. ^Sarthak>}\n";
    const s = await session(env);
    const out = await s.call("check", { root, path: "docs/person.rn", text });
    expect(out.isError).toBe(true);
    const served = out.envelope["served"] as { handle: string; card: string }[];
    expect(served).toEqual([
      expect.objectContaining({ handle: "Sarthak", card: "entities/Sarthak.rn" }),
    ]);
    const receipts = receiptsAt(root);
    expect(receipts).toHaveLength(1);
    expect(receipts[0]!["handle"]).toBe("Sarthak");
    expect(receipts[0]!["span"]).toEqual({
      startByte: Buffer.byteLength(text.slice(0, text.indexOf("Sarthak")), "utf8"),
      endByte: Buffer.byteLength(text.slice(0, text.indexOf("Sarthak") + "Sarthak".length), "utf8"),
    });
    await s.end();
  }, 30_000);

  test("the retried call passes the gate without a second receipt", async () => {
    const { root, env } = corpusCopy();
    const s = await session(env);
    await s.call("check", { root, path: "docs/agent-draft.md", text: DRAFT });
    const retry = await s.call("check", { root, path: "docs/agent-draft.md", text: DRAFT });
    expect(retry.isError).toBe(false);
    expect(retry.envelope).toEqual({ ok: true, schema: "renown-mcp-check/1", path: "docs/agent-draft.md", profile: "markdown", diagnostics: [] });
    expect(receiptsAt(root).length).toBe(1);
    await s.end();
  }, 30_000);

  test("one rejection serves ALL unserved resolvable handles, sorted; card-less e_orphan never gates", async () => {
    const { root, env } = corpusCopy();
    const s = await session(env);
    const notesText = readFileSync(join(root, "docs", "notes.md"), "utf8");
    const out = await s.call("check", { root, path: "docs/notes.md", text: notesText });
    expect(out.isError).toBe(true);
    const served = out.envelope["served"] as { handle: string; version: string; definition: string }[];
    expect(served.map((e) => e.handle)).toEqual(["e_acme-corp", "e_widget", "prop_quarter-3-ship"]);
    expect(served.find((e) => e.handle === "e_widget")?.definition).toBe(WIDGET_V1);
    expect(served.find((e) => e.handle === "prop_quarter-3-ship")?.definition).toBe(PROP_V1);
    const receipts = receiptsAt(root);
    expect(receipts.map((r) => r["handle"]).sort()).toEqual(["e_acme-corp", "e_widget", "prop_quarter-3-ship"]);
    for (const receipt of receipts) {
      const handle = receipt["handle"] as string;
      const first = notesText.indexOf(handle);
      expect(receipt["document"]).toBe("docs/notes.md");
      expect(receipt["span"]).toEqual({ startByte: first, endByte: first + handle.length });
    }
    const retry = await s.call("check", { root, path: "docs/notes.md", text: notesText });
    expect(retry.isError).toBe(false);
    expect(retry.envelope["ok"]).toBe(true);
    await s.end();
  }, 30_000);

  test("card-less-only text and parse-failed text pass the gate without serving", async () => {
    const { root, env } = corpusCopy();
    const s = await session(env);
    const orphanOnly = await s.call("check", { root, text: "{<An orphan note. ^e_orphan>}\n" });
    expect(orphanOnly.isError).toBe(false);
    expect(orphanOnly.envelope["ok"]).toBe(true);

    const broken = await s.call("check", { root, text: "{<never closed\n" });
    expect(broken.isError).toBe(false);
    expect(broken.envelope["ok"]).toBe(false);
    expect((broken.envelope["diagnostics"] as unknown[]).length).toBeGreaterThan(0);
    expect(receiptsAt(root).length).toBe(0);
    await s.end();
  }, 30_000);

  test("compile is gated identically", async () => {
    const { root, env } = corpusCopy();
    const s = await session(env);
    const rejected = await s.call("compile", { root, text: DRAFT });
    expect(rejected.isError).toBe(true);
    expect(rejected.envelope["schema"]).toBe("renown-mcp-serve/1");
    expect(rejected.envelope["tool"]).toBe("compile");
    const retry = await s.call("compile", { root, text: DRAFT });
    expect(retry.isError).toBe(false);
    expect(retry.envelope["schema"]).toBe("renown-mcp-compile/1");
    expect(String(retry.envelope["output"])).toContain("Recall memo draft.");
    await s.end();
  }, 30_000);

  test("sessions are in-process only: a fresh server starts unserved; receipts are the durable trace", async () => {
    const { root, env } = corpusCopy();
    const first = await session(env);
    await first.call("definition", { root, handle: "e_widget" });
    const check1 = await first.call("check", { root, text: "{<W. ^e_widget>}\n" });
    expect(check1.isError).toBe(false);
    expect((await first.end()).exit).toBe(0);

    const second = await session(env);
    const check2 = await second.call("check", { root, text: "{<W. ^e_widget>}\n" });
    expect(check2.isError).toBe(true);
    expect(check2.envelope["schema"]).toBe("renown-mcp-serve/1");
    expect(receiptsAt(root).length).toBe(2);
    await second.end();
  }, 30_000);
});

describe("the identity tools (§3.3.5–.7)", () => {
  test("definition: proactive serving with a null-document receipt; unresolvable is RM005", async () => {
    const { root, env } = corpusCopy();
    const s = await session(env);
    const served = await s.call("definition", { root, handle: "e_widget" });
    expect(served.isError).toBe(false);
    expect(served.envelope).toEqual({
      ok: true,
      schema: "renown-mcp-definition/1",
      handle: "e_widget",
      version: "def-v1",
      card: "entities/e_widget.rn",
      definition: WIDGET_V1,
      contextSha256: sha256(WIDGET_V1),
      receiptRecorded: true,
    });
    const receipts = receiptsAt(root);
    expect(receipts.length).toBe(1);
    expect(receipts[0]!["document"]).toBeNull();
    expect(receipts[0]!["span"]).toBeNull();

    const orphan = await s.call("definition", { root, handle: "e_orphan" });
    expect(orphan.isError).toBe(true);
    expect((orphan.envelope["errors"] as { code: string }[])[0]!.code).toBe("RM005");
    await s.end();
  }, 30_000);

  test("entities: the router envelope verbatim; findings exit 1 is a result, never isError", async () => {
    const { root, env } = corpusCopy();
    const indexed = spawnSync(process.execPath, [ROUTER, "index", root], { encoding: "utf8", env });
    expect(indexed.status).toBe(0);
    const s = await session(env);

    const refreshed = await s.call("entities", { root, action: "refresh" });
    expect(refreshed.isError).toBe(false);
    expect(refreshed.envelope["schema"]).toBe("renown-entities-refresh/1");
    expect(existsSync(join(root, ".renown", "lock.json"))).toBe(true);

    const audited = await s.call("entities", { root, action: "audit" });
    expect(audited.isError).toBe(false); // router exit 1 (the e_orphan finding) is a result
    const viaRouter = spawnSync(process.execPath, [ROUTER, "entities", "audit", "--root", root, "--json"], { encoding: "utf8", env });
    expect(viaRouter.status).toBe(1);
    expect(audited.envelope).toEqual(JSON.parse(viaRouter.stdout.trim()) as Record<string, unknown>);
    await s.end();
  }, 30_000);

  test("entities excludes scaffold (schema-invalid action is -32602); list rides the seam", async () => {
    const { root, env } = corpusCopy();
    const indexed = spawnSync(process.execPath, [ROUTER, "index", root], { encoding: "utf8", env });
    expect(indexed.status).toBe(0);
    const s = await session(env);
    const scaffold = await s.request("tools/call", { name: "entities", arguments: { root, action: "scaffold" } });
    expect(scaffold.error?.code).toBe(-32602);
    const listed = await s.call("entities", { root, action: "list" });
    expect(listed.isError).toBe(false);
    expect(listed.envelope["schema"]).toBe("renown-entities-list/1");
    await s.end();
  }, 30_000);

  test("judge rides the router seam: a recorded-fixture miss and the closed claude interlock both surface RM004", async () => {
    const { root, env } = corpusCopy();
    const s = await session(env);
    const missed = await s.call("judge", {
      root,
      handle: "e_acme-corp",
      kind: "edit-drift",
      provider: "recorded",
      fixtures: JUDGE_FIXTURES,
    });
    expect(missed.isError).toBe(true);
    expect((missed.envelope["errors"] as { code: string }[])[0]!.code).toBe("RM004");

    const interlocked = await s.call("judge", { root, handle: "e_acme-corp", kind: "edit-drift", provider: "claude" });
    expect(interlocked.isError).toBe(true);
    expect((interlocked.envelope["errors"] as { code: string }[])[0]!.code).toBe("RM004");
    await s.end();
  }, 30_000);
});

describe("the launcher seam and the stdout law (§3.3.8, §0.2)", () => {
  test("runCli(['mcp']) serves stdio until EOF and resolves 0; extra argv is usage, exit 2; the exports hold", async () => {
    if (!existsSync(INDEX)) throw new Error("red: packages/renown-mcp/src/index.ts is not implemented yet");
    const m = (await import(INDEX_URL.href)) as Record<string, unknown>;
    expect(m["MCP_PROTOCOL_VERSION"]).toBe("2025-06-18");
    expect(typeof m["runCli"]).toBe("function");
    expect(typeof m["createMcpServer"]).toBe("function");
    expect(typeof m["handleMessage"]).toBe("function");

    const scratch = mkdtempSync(join(tmpdir(), "rm-idt-driver-"));
    const driver = join(scratch, "driver.ts");
    writeFileSync(driver, `const m = await import(${JSON.stringify(INDEX)});\nprocess.exit(await m.runCli(process.argv.slice(2), process.env));\n`);

    const usage = spawnSync(process.execPath, [driver, "mcp", "--extra"], { encoding: "utf8" });
    expect(usage.status).toBe(2);
    expect(usage.stdout).toBe("");
    expect(usage.stderr.length).toBeGreaterThan(0);

    const proc = Bun.spawn([process.execPath, driver, "mcp"], { stdin: "pipe", stdout: "pipe", stderr: "pipe" });
    const stdin = proc.stdin as unknown as { write(t: string): void; flush(): void; end(): void };
    stdin.write(JSON.stringify({ jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "conformance" } } }) + "\n");
    stdin.flush();
    stdin.end();
    const exit = await Promise.race([
      proc.exited,
      new Promise<never>((_, reject) => setTimeout(() => reject(new Error("runCli(['mcp']) did not resolve on stdin EOF")), 10_000)),
    ]);
    expect(exit).toBe(0);
    const stdout = await new Response(proc.stdout).text();
    expect(stdout).toContain("2025-06-18");
  }, 30_000);

  test("the stdout law over a whole session: every stdout byte is a complete JSON-RPC line", async () => {
    const { root, env } = corpusCopy();
    const s = new McpSession(env);
    await s.initialize();
    s.send("half formed {{{");
    await s.call("check", { root, path: "docs/agent-draft.md", text: DRAFT });
    await s.call("check", { root, path: "docs/agent-draft.md", text: DRAFT });
    await s.call("definition", { root, handle: "e_widget" });
    const { exit, framedClean } = await s.end();
    expect(exit).toBe(0);
    expect(framedClean).toBe(true);
    for (const line of s.lines) expect(line.jsonrpc).toBe("2.0");
  }, 30_000);
});
