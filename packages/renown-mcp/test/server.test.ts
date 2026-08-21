/**
 * Red-phase suite for packages/renown-mcp/src/server.ts — task 5 of the
 * R3 mcp stream: NDJSON framing, lifecycle, the pinned dispatch table,
 * and the deterministic plus additive Renown 1.1 tools.
 * Contract: specs/contracts/r3-interfaces.rn §3.1 (newline-delimited
 * JSON-RPC 2.0 over stdio; MCP_PROTOCOL_VERSION "2025-06-18" always
 * counter-offered; -32002 before initialize with ping allowed any time;
 * -32700 parse / -32600 non-object incl. arrays / -32601 unknown request /
 * silent unknown notification / -32602 unknown tool or invalid args;
 * tools/list sorted with draft-07-style schemas; tool results as one
 * text-content JSON envelope, failures isError + uniform envelope; the
 * §3.1.9 composition seam createMcpServer({ state, gate?, extraTools? })
 * + handleMessage(server, line)), §3.2 (session state in-process only),
 * §0.2 (stdout + EOF-exit laws). The in-process tests construct the
 * server with `createMcpServer({ state: { env } })` — no gate, no extra
 * tools: the deterministic/capability tools stand alone there. The SPAWNED
 * tests drive src/server.ts's self-start, which lazily composes §3.3's
 * identity-tools: with task 6 merged the spawned surface is the frozen
 * identity-tool list plus the additive capability tool.
 * Fixtures: conformance/fixtures/renown-r3/corpus [ADR-0010]. Dynamic
 * imports keep the red per-test.
 *
 * Task 5, subtask 1 of 1: 12 tests.
 */
import { describe, test, expect } from "bun:test";
import { spawnSync } from "node:child_process";
import { cpSync, existsSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const SERVER_URL = new URL("../src/server.ts", import.meta.url);
const SERVER = fileURLToPath(SERVER_URL);
const ROUTER = fileURLToPath(new URL("../../renown-index/src/cli.ts", import.meta.url));
const CORPUS = fileURLToPath(new URL("../../../conformance/fixtures/renown-r3/corpus/", import.meta.url));

const DRAFT = "{<Recall memo draft. ^e_acme-corp>}\n";

interface Rpc {
  jsonrpc: string;
  id?: number | string | null;
  result?: unknown;
  error?: { code: number; message: string };
}

interface ToolResult {
  content: { type: string; text: string }[];
  isError?: boolean;
}

function corpusCopy(): { root: string; home: string; env: Record<string, string | undefined> } {
  const root = mkdtempSync(join(tmpdir(), "rm-server-corpus-"));
  cpSync(CORPUS, root, { recursive: true });
  const home = mkdtempSync(join(tmpdir(), "rm-server-home-"));
  return { root, home, env: { ...process.env, SOVERAIN_HOME: home } };
}

interface Driver {
  handle(message: unknown): Promise<Rpc | null>;
}

/** In-process server over the §3.1.9 seam: no gate, no extra tools. */
async function boot(env: Record<string, string | undefined>): Promise<Driver> {
  const m = (await import(SERVER_URL.href)) as {
    createMcpServer?: (options: { state: { env: Record<string, string | undefined> } }) => unknown;
    handleMessage?: (server: unknown, line: string) => Promise<string | null>;
  };
  if (typeof m.createMcpServer !== "function" || typeof m.handleMessage !== "function") {
    throw new Error("red: createMcpServer/handleMessage missing from ../src/server.ts");
  }
  const server = m.createMcpServer({ state: { env } });
  const handleMessage = m.handleMessage;
  return {
    async handle(message: unknown): Promise<Rpc | null> {
      const out = await handleMessage(server, typeof message === "string" ? message : JSON.stringify(message));
      return out === null ? null : (JSON.parse(out) as Rpc);
    },
  };
}

const INIT = {
  jsonrpc: "2.0",
  id: 1,
  method: "initialize",
  params: { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "conformance", version: "0" } },
};
const INITIALIZED = { jsonrpc: "2.0", method: "notifications/initialized" };

async function booted(env: Record<string, string | undefined>): Promise<Driver> {
  const driver = await boot(env);
  await driver.handle(INIT);
  await driver.handle(INITIALIZED);
  return driver;
}

async function call(driver: Driver, id: number, name: string, args: Record<string, unknown>): Promise<{ rpc: Rpc; envelope: Record<string, unknown>; isError: boolean }> {
  const rpc = await driver.handle({ jsonrpc: "2.0", id, method: "tools/call", params: { name, arguments: args } });
  if (rpc === null || rpc.error !== undefined) throw new Error(`tools/call ${name} failed at the protocol level: ${JSON.stringify(rpc)}`);
  const result = rpc.result as ToolResult;
  expect(result.content.length).toBe(1);
  expect(result.content[0]!.type).toBe("text");
  return { rpc, envelope: JSON.parse(result.content[0]!.text) as Record<string, unknown>, isError: result.isError === true };
}

describe("lifecycle and dispatch (§3.1.1–.4)", () => {
  test("initialize counter-offers the pinned version whatever the client offered; initialized and ping flow", async () => {
    const driver = await boot(process.env);
    const reply = await driver.handle({ ...INIT, params: { ...INIT.params, protocolVersion: "2024-11-05" } });
    expect(reply?.result).toEqual({
      protocolVersion: "2025-06-18",
      capabilities: { tools: {} },
      serverInfo: { name: "renown-mcp", version: "0.1.0" },
    });
    expect(await driver.handle(INITIALIZED)).toBeNull();
    const pong = await driver.handle({ jsonrpc: "2.0", id: 2, method: "ping" });
    expect(pong?.result).toEqual({});
  });

  test("requests before initialize are -32002; ping is allowed any time", async () => {
    const driver = await boot(process.env);
    const early = await driver.handle({ jsonrpc: "2.0", id: 1, method: "tools/list" });
    expect(early?.error?.code).toBe(-32002);
    const pong = await driver.handle({ jsonrpc: "2.0", id: 2, method: "ping" });
    expect(pong?.result).toEqual({});
  });

  test("a non-JSON line is -32700 with a null id; arrays and scalars are -32600", async () => {
    const driver = await booted(process.env);
    const garbage = await driver.handle("{nope");
    expect(garbage?.id).toBeNull();
    expect(garbage?.error?.code).toBe(-32700);
    const batch = await driver.handle('[{"jsonrpc":"2.0","id":4,"method":"ping"}]');
    expect(batch?.error?.code).toBe(-32600);
    const scalar = await driver.handle('"hello"');
    expect(scalar?.error?.code).toBe(-32600);
  });

  test("an unknown request method is -32601; an unknown notification is ignored silently", async () => {
    const driver = await booted(process.env);
    const unknown = await driver.handle({ jsonrpc: "2.0", id: 3, method: "resources/list" });
    expect(unknown?.id).toBe(3);
    expect(unknown?.error?.code).toBe(-32601);
    expect(await driver.handle({ jsonrpc: "2.0", method: "notifications/whatever" })).toBeNull();
  });

  test("tools/call: unknown names and schema-invalid arguments are -32602", async () => {
    const { env } = corpusCopy();
    const driver = await booted(env);
    const unknown = await driver.handle({ jsonrpc: "2.0", id: 5, method: "tools/call", params: { name: "frobnicate", arguments: {} } });
    expect(unknown?.error?.code).toBe(-32602);
    const missing = await driver.handle({ jsonrpc: "2.0", id: 6, method: "tools/call", params: { name: "check", arguments: { text: "x" } } });
    expect(missing?.error?.code).toBe(-32602);
    const extra = await driver.handle({
      jsonrpc: "2.0",
      id: 7,
      method: "tools/call",
      params: { name: "check", arguments: { root: "/tmp", text: "x", bogus: 1 } },
    });
    expect(extra?.error?.code).toBe(-32602);
  });

  test("tools/list without extra tools: the additive capability tool and four deterministic tools", async () => {
    const driver = await booted(process.env);
    const reply = await driver.handle({ jsonrpc: "2.0", id: 8, method: "tools/list" });
    const tools = (reply?.result as { tools: { name: string; description: string; inputSchema: { type: string; required: string[]; additionalProperties: boolean } }[] }).tools;
    expect(tools.map((t) => t.name)).toEqual(["ast", "capabilities", "check", "compile", "query"]);
    for (const tool of tools) {
      expect(tool.description.length).toBeGreaterThan(0);
      expect(tool.inputSchema.type).toBe("object");
      expect(tool.inputSchema.additionalProperties).toBe(false);
    }
    expect(tools.find((t) => t.name === "ast")?.inputSchema.required).toEqual(["root", "text"]);
    expect(tools.find((t) => t.name === "capabilities")?.inputSchema.required).toEqual([]);
    expect(tools.find((t) => t.name === "check")?.inputSchema.required).toEqual(["root", "text"]);
    expect(tools.find((t) => t.name === "compile")?.inputSchema.required).toEqual(["root", "text"]);
    expect(tools.find((t) => t.name === "query")?.inputSchema.required).toEqual(["root", "mode", "selector"]);
  });
});

describe("the deterministic tools (§3.1.7 plus the Renown 1.1 additions)", () => {
  test("capabilities advertises both grammars and the fixed family algorithm", async () => {
    const driver = await booted(process.env);
    const result = await call(driver, 9, "capabilities", {});
    expect(result.isError).toBe(false);
    expect(result.envelope).toEqual({
      ok: true,
      schema: "renown-capabilities/1",
      grammarVersions: ["renown/1.0", "renown/1.1"],
      familyAlgorithm: "base_ascii_v1",
      familyQuery: true,
    });
  });

  test("check: clean and dirty text are both results (renown-mcp-check/1), ok ⇔ diagnostics empty", async () => {
    const { root, env } = corpusCopy();
    const driver = await booted(env);
    const clean = await call(driver, 10, "check", { root, path: "docs/agent-draft.md", text: DRAFT });
    expect(clean.isError).toBe(false);
    expect(clean.envelope).toEqual({ ok: true, schema: "renown-mcp-check/1", path: "docs/agent-draft.md", profile: "markdown", diagnostics: [] });

    const dirty = await call(driver, 11, "check", { root, text: "{<Assessment. ^binds>}\n" });
    expect(dirty.isError).toBe(false);
    expect(dirty.envelope["ok"]).toBe(false);
    expect(dirty.envelope["schema"]).toBe("renown-mcp-check/1");
    const diagnostics = dirty.envelope["diagnostics"] as { code: string }[];
    expect(diagnostics.length).toBe(1);
    expect(diagnostics[0]!.code).toBe("RN006");
  });

  test("compile: output with the optional line map; a failed compile is the uniform failure envelope", async () => {
    const { root, env } = corpusCopy();
    const driver = await booted(env);
    const mapped = await call(driver, 12, "compile", { root, text: DRAFT, map: true });
    expect(mapped.isError).toBe(false);
    expect(mapped.envelope["ok"]).toBe(true);
    expect(mapped.envelope["schema"]).toBe("renown-mcp-compile/1");
    expect(String(mapped.envelope["output"])).toContain("Recall memo draft.");
    expect(mapped.envelope["map"]).not.toBeNull();

    const plain = await call(driver, 13, "compile", { root, text: DRAFT });
    expect(plain.envelope["map"]).toBeNull();

    const failed = await call(driver, 14, "compile", { root, text: "{<never closed\n" });
    expect(failed.isError).toBe(true);
    expect(failed.envelope["ok"]).toBe(false);
    expect(failed.envelope["schema"]).toBe("renown-mcp-compile/1");
    const errors = failed.envelope["errors"] as { code: string }[];
    expect(errors.length).toBeGreaterThan(0);
    expect(errors[0]!.code).toMatch(/^RN/);
  });

  test("ast: the frozen renown-ast/1 envelope verbatim (router cross-check)", async () => {
    const { root, env } = corpusCopy();
    const driver = await booted(env);
    const notesText = readFileSync(join(root, "docs", "notes.md"), "utf8");
    const viaTool = await call(driver, 15, "ast", { root, text: notesText, path: "docs/notes.md" });
    expect(viaTool.isError).toBe(false);
    const viaRouter = spawnSync(process.execPath, [ROUTER, "ast", join(root, "docs", "notes.md"), "--root", root, "--json"], {
      encoding: "utf8",
      env,
    });
    expect(viaRouter.status).toBe(0);
    expect(viaTool.envelope).toEqual(JSON.parse(viaRouter.stdout.trim()) as Record<string, unknown>);
    expect(viaTool.envelope["schema"]).toBe("renown-ast/1");
  });

  test("query: written and scope verbatim against the frozen router; no index is the RM005 uniform failure", async () => {
    const { root, home, env } = corpusCopy();
    const db = join(home, "q.db");
    const indexed = spawnSync(process.execPath, [ROUTER, "index", root, "--db", db], { encoding: "utf8", env });
    expect(indexed.status).toBe(0);
    const driver = await booted(env);

    for (const [id, mode, selector] of [
      [16, "written", "^e_acme-corp"],
      [17, "scope", "^binds"],
    ] as const) {
      const viaTool = await call(driver, id, "query", { root, db, mode, selector });
      expect(viaTool.isError).toBe(false);
      const viaRouter = spawnSync(
        process.execPath,
        [ROUTER, "query", `--${mode}`, selector, "--root", root, "--db", db, "--json"],
        { encoding: "utf8", env },
      );
      expect(viaRouter.status).toBe(0);
      expect(viaTool.envelope).toEqual(JSON.parse(viaRouter.stdout.trim()) as Record<string, unknown>);
    }

    const bare = corpusCopy();
    const bareDriver = await booted(bare.env);
    const failed = await call(bareDriver, 18, "query", { root: bare.root, db: join(bare.home, "missing.db"), mode: "written", selector: "^e_acme-corp" });
    expect(failed.isError).toBe(true);
    expect(failed.envelope["ok"]).toBe(false);
    expect((failed.envelope["errors"] as { code: string }[])[0]!.code).toBe("RM005");
  });

  test("query: family mode groups exact case forms without changing their identities", async () => {
    const { root, home, env } = corpusCopy();
    writeFileSync(join(root, "docs", "family.md"), "#!renown/1.1\n{<^Signal ^signal ^SIGNAL ^sIGNAL>}\n");
    const db = join(home, "family.db");
    const indexed = spawnSync(process.execPath, [ROUTER, "index", root, "--db", db], { encoding: "utf8", env });
    expect(indexed.status).toBe(0);
    const driver = await booted(env);
    const result = await call(driver, 19, "query", { root, db, mode: "family", selector: "SIGNAL" });
    expect(result.isError).toBe(false);
    expect(result.envelope["schema"]).toBe("renown-family-query/1");
    expect(result.envelope["baseFamily"]).toBe("signal");
    expect(result.envelope["familyAlgorithm"]).toBe("base_ascii_v1");
    const occurrences = result.envelope["occurrences"] as { exactName: string; exactLexeme: string; grammarVersion: string }[];
    expect(occurrences.map((occurrence) => occurrence.exactName)).toEqual(["Signal", "signal", "SIGNAL", "sIGNAL"]);
    expect(occurrences.map((occurrence) => occurrence.exactLexeme)).toEqual(["Signal", "signal", "SIGNAL", "sIGNAL"]);
    expect(occurrences.every((occurrence) => occurrence.grammarVersion === "renown/1.1")).toBe(true);
  });
});

// ─── The spawned stdio lifecycle (§0.2, §3.1.8 regression pins) ──────────────

class McpSession {
  private readonly proc: ReturnType<typeof Bun.spawn>;
  private buffer = "";
  private leftoverAtEnd = -1;
  readonly lines: Rpc[] = [];
  private readonly pump: Promise<void>;

  constructor(env: Record<string, string | undefined>) {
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

  async response(predicate: (m: Rpc) => boolean, label: string, timeout = 10_000): Promise<Rpc> {
    const start = Date.now();
    for (;;) {
      const found = this.lines.find(predicate);
      if (found !== undefined) return found;
      if (Date.now() - start > timeout) throw new Error(`timed out waiting for ${label}`);
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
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

describe("the spawned server (§0.2, §3.1.8)", () => {
  test("stdio lifecycle: dispatch over real lines, then EOF → exit 0 with an NDJSON-clean stdout", async () => {
    if (!existsSync(SERVER)) throw new Error("red: packages/renown-mcp/src/server.ts is not implemented yet");
    const session = new McpSession(process.env);
    session.send({ jsonrpc: "2.0", id: 1, method: "tools/list" });
    const premature = await session.response((m) => m.id === 1, "the premature response");
    expect(premature.error?.code).toBe(-32002);
    session.send("{nope");
    const parseError = await session.response((m) => m.error?.code === -32700, "the parse error");
    expect(parseError.id).toBeNull();
    const { exit, framedClean } = await session.end();
    expect(exit).toBe(0);
    expect(framedClean).toBe(true);
  }, 20_000);

  test("never-crash regression vectors: the §3.1.4 table across one live session", async () => {
    if (!existsSync(SERVER)) throw new Error("red: packages/renown-mcp/src/server.ts is not implemented yet");
    const session = new McpSession(process.env);
    session.send("garbage that is not json");
    session.send("[]");
    session.send('"scalar"');
    session.send({ jsonrpc: "2.0", id: 2, method: "nope/nope" });
    session.send({ jsonrpc: "2.0", method: "notifications/mystery" });
    session.send(INIT);
    session.send(INITIALIZED);
    session.send({ jsonrpc: "2.0", id: 3, method: "tools/call", params: { name: "frobnicate", arguments: {} } });
    session.send({ jsonrpc: "2.0", id: 4, method: "tools/list" });
    const listed = await session.response((m) => m.id === 4, "the surviving tools/list");
    // The spawned self-start composes identity-tools (§3.3 merged): the
    // surviving surface is the seven identity-era tools plus the additive
    // Renown 1.1 capabilities tool, sorted.
    expect((listed.result as { tools: { name: string }[] }).tools.map((t) => t.name)).toEqual([
      "ast",
      "capabilities",
      "check",
      "compile",
      "definition",
      "entities",
      "judge",
      "query",
    ]);
    expect((await session.response((m) => m.error?.code === -32700, "-32700")).id).toBeNull();
    expect((await session.response((m) => m.id === 2, "-32002 for the pre-init unknown method")).error?.code).toBe(-32002);
    expect((await session.response((m) => m.id === 3, "-32602")).error?.code).toBe(-32602);
    const arrayErrors = session.lines.filter((m) => m.error?.code === -32600);
    expect(arrayErrors.length).toBe(2); // the array and the scalar
    const { exit, framedClean } = await session.end();
    expect(exit).toBe(0);
    expect(framedClean).toBe(true);
  }, 20_000);
});
