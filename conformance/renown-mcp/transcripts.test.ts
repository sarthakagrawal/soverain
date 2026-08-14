/**
 * Red-phase suite for conformance/renown-mcp/transcripts.test.ts — the R3
 * wave fan-in, subtask 1: transcript replay, the seeded malformed-frame
 * fuzz, the seeded session-script property, and the receipts-validity
 * sweep.
 * Contract: specs/contracts/r3-interfaces.md §5.2.2(a) (every §5.1
 * transcript replays against a live server spawned per §1.5's pattern
 * with NDJSON framing; comparison normalizes servedAt values and nothing
 * else — envelope strings inside tool-result text compare structurally,
 * serialization order is not pinned; `${CORPUS_ROOT}` in a send is the
 * replay corpus root), §3.1.8 (the never-crash claim's mechanism: seeded
 * frames against the §3.1.4 dispatch-table oracle — response classified
 * per table ∧ process alive until EOF), §3.3.4 (the serve-set oracle:
 * every non-rejected check/compile has served ⊇ its resolvable handles,
 * every rejection serves exactly the unserved-resolvable set; the
 * served-set is keyed by the root string as given, §3.2), §1.3.5 (every
 * receipt line produced anywhere in this suite re-validates), §5.1
 * (session-seeds.json = { seeds, ciCases, maxCalls }; deep sweeps gated
 * by RENOWN_MCP_DEEP=1). Fixtures: conformance/fixtures/renown-mcp/
 * transcripts + session-seeds.json, conformance/fixtures/renown-r3/corpus
 * [ADR-0010].
 *
 * Task 7, subtask 1 of 2: 7 tests (13 for the task).
 */
import { describe, test, expect } from "bun:test";
import { spawnSync } from "node:child_process";
import { cpSync, existsSync, mkdtempSync, readFileSync, readdirSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { ragNamePattern } from "../../packages/renown-core/src/index.ts";

const MCP_SERVER = fileURLToPath(new URL("../../packages/renown-mcp/src/server.ts", import.meta.url));
const ROUTER = fileURLToPath(new URL("../../packages/renown-index/src/cli.ts", import.meta.url));
const CORPUS = fileURLToPath(new URL("../fixtures/renown-r3/corpus/", import.meta.url));
const TRANSCRIPTS = fileURLToPath(new URL("../fixtures/renown-mcp/transcripts/", import.meta.url));
const SEEDS_FILE = fileURLToPath(new URL("../fixtures/renown-mcp/session-seeds.json", import.meta.url));

/** Every corpus root that saw a server in this suite — swept by the receipts-validity test. */
const ROOTS_USED: string[] = [];

interface Rpc {
  jsonrpc: string;
  id?: number | string | null;
  result?: unknown;
  error?: { code: number; message: string };
}

interface Transcript {
  schema: string;
  steps: { send: unknown; expect: unknown }[];
}

function corpusCopy(): { root: string; home: string; env: Record<string, string | undefined> } {
  const root = mkdtempSync(join(tmpdir(), "r3-mcp-corpus-"));
  cpSync(CORPUS, root, { recursive: true });
  const home = mkdtempSync(join(tmpdir(), "r3-mcp-home-"));
  ROOTS_USED.push(root);
  return { root, home, env: { ...process.env, SOVERAIN_HOME: home } };
}

function indexCorpus(root: string, env: Record<string, string | undefined>): void {
  const out = spawnSync(process.execPath, [ROUTER, "index", root], { encoding: "utf8", env });
  if (out.status !== 0) throw new Error(`suite setup: router index failed: ${out.stderr}`);
}

class McpSession {
  private readonly proc: ReturnType<typeof Bun.spawn>;
  private buffer = "";
  private leftoverAtEnd = -1;
  readonly lines: Rpc[] = [];
  private nextId = 1000;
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
          const line = this.buffer.slice(0, index);
          this.buffer = this.buffer.slice(index + 1);
          this.lines.push(JSON.parse(line) as Rpc);
          index = this.buffer.indexOf("\n");
        }
      }
      this.leftoverAtEnd = this.buffer.length;
    })();
  }

  sendRaw(text: string): void {
    const stdin = this.proc.stdin as unknown as { write(t: string): void; flush(): void };
    stdin.write(text + "\n");
    stdin.flush();
  }

  send(message: unknown): void {
    this.sendRaw(typeof message === "string" ? message : JSON.stringify(message));
  }

  async waitCount(count: number, label: string, timeout = 15_000): Promise<void> {
    const start = Date.now();
    while (this.lines.length < count) {
      if (Date.now() - start > timeout) throw new Error(`timed out waiting for ${label} (have ${String(this.lines.length)}, want ${String(count)})`);
      await new Promise((resolve) => setTimeout(resolve, 5));
    }
  }

  async request(method: string, params?: unknown): Promise<Rpc> {
    const id = this.nextId++;
    this.send(params === undefined ? { jsonrpc: "2.0", id, method } : { jsonrpc: "2.0", id, method, params });
    const start = Date.now();
    for (;;) {
      const found = this.lines.find((m) => m.id === id);
      if (found !== undefined) return found;
      if (Date.now() - start > 15_000) throw new Error(`timed out waiting for ${method}`);
      await new Promise((resolve) => setTimeout(resolve, 5));
    }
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

  async call(name: string, args: Record<string, unknown>): Promise<{ envelope: Record<string, unknown>; isError: boolean; rpc: Rpc }> {
    const rpc = await this.request("tools/call", { name, arguments: args });
    if (rpc.error !== undefined) return { envelope: {}, isError: true, rpc };
    const result = rpc.result as { content: { text: string }[]; isError?: boolean };
    return { envelope: JSON.parse(result.content[0]!.text) as Record<string, unknown>, isError: result.isError === true, rpc };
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

// ─── Transcript replay (§5.2.2(a)) ───────────────────────────────────────────

/** Deep-substitute `${CORPUS_ROOT}` in send payloads. */
function substitute(value: unknown, root: string): unknown {
  if (typeof value === "string") return value.replaceAll("${CORPUS_ROOT}", root);
  if (Array.isArray(value)) return value.map((v) => substitute(v, root));
  if (value !== null && typeof value === "object") {
    return Object.fromEntries(Object.entries(value as Record<string, unknown>).map(([k, v]) => [k, substitute(v, root)]));
  }
  return value;
}

/**
 * The pinned comparison: parse both sides structurally, normalize every
 * `servedAt` value, and parse envelope strings inside `text` fields so
 * serialization order is never load-bearing. Nothing else is normalized.
 */
function normalize(value: unknown, key?: string): unknown {
  if (key === "servedAt" && typeof value === "string") return "<servedAt>";
  if (key === "text" && typeof value === "string" && (value.startsWith("{") || value.startsWith("["))) {
    try {
      return normalize(JSON.parse(value));
    } catch {
      return value;
    }
  }
  if (Array.isArray(value)) return value.map((v) => normalize(v));
  if (value !== null && typeof value === "object") {
    return Object.fromEntries(Object.entries(value as Record<string, unknown>).map(([k, v]) => [k, normalize(v, k)]));
  }
  return value;
}

async function replay(name: string): Promise<{ root: string; session: McpSession }> {
  const file = join(TRANSCRIPTS, name);
  const transcript = JSON.parse(readFileSync(file, "utf8")) as Transcript;
  expect(transcript.schema).toBe("renown-mcp-transcript/1");
  const { root, env } = corpusCopy();
  if (JSON.stringify(transcript).includes("${CORPUS_ROOT}")) indexCorpus(root, env);
  const session = new McpSession(env);
  let expected = 0;
  for (const step of transcript.steps) {
    if (typeof step.send === "string") session.sendRaw(step.send);
    else session.send(substitute(step.send, root));
    if (step.expect !== null) {
      expected += 1;
      await session.waitCount(expected, `${name} response ${String(expected)}`);
      const actual = session.lines[expected - 1];
      expect(normalize(actual)).toEqual(normalize(step.expect));
    }
  }
  // A trailing fence proves the notification steps stayed silent.
  const fence = await session.request("ping");
  expect(fence.result).toEqual({});
  expect(session.lines.length).toBe(expected + 1);
  const { exit, framedClean } = await session.end();
  expect(exit).toBe(0);
  expect(framedClean).toBe(true);
  return { root, session };
}

describe("transcript replay (§5.2.2(a))", () => {
  test("handshake.json: initialize, initialized, ping, the seven-tool listing", async () => {
    await replay("handshake.json");
  }, 60_000);

  test("serve-loop.json: rejection serves, retry passes, definition, audit — and the receipts land", async () => {
    const { root } = await replay("serve-loop.json");
    const receipts = readFileSync(join(root, ".renown", "receipts", "mcp.jsonl"), "utf8").trim().split("\n");
    expect(receipts.length).toBe(2);
    expect(receipts.map((line) => (JSON.parse(line) as { handle: string }).handle)).toEqual(["e_acme-corp", "e_widget"]);
  }, 60_000);

  test("dispatch-errors.json: the pinned error table over a live session", async () => {
    await replay("dispatch-errors.json");
  }, 60_000);
});

// ─── The seeded generators ───────────────────────────────────────────────────

interface Seeds {
  seeds: number[];
  ciCases: number;
  maxCalls: number;
}

function loadSeeds(): Seeds {
  const parsed = JSON.parse(readFileSync(SEEDS_FILE, "utf8")) as Seeds;
  if (!Array.isArray(parsed.seeds) || parsed.seeds.length === 0) throw new Error("vacuity: session-seeds.json has no seeds");
  return parsed;
}

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const pick = <T,>(rng: () => number, items: readonly T[]): T => items[Math.floor(rng() * items.length)]!;

function junkWord(rng: () => number): string {
  const chars = "abcdefghijklmnopqrstuvwxyz0123456789_-";
  let word = "";
  const length = 1 + Math.floor(rng() * 12);
  for (let i = 0; i < length; i++) word += chars[Math.floor(rng() * chars.length)];
  return word;
}

describe("the never-crash fuzz (§3.1.8)", () => {
  test("seeded malformed frames classify per the §3.1.4 table and the process survives to EOF", async () => {
    const { seeds, ciCases, maxCalls } = loadSeeds();
    const deep = process.env["RENOWN_MCP_DEEP"] === "1";
    const totalCases = deep ? ciCases * 10 : ciCases;
    type Expectation = { kind: "error"; id: number | null; code: number } | { kind: "pong"; id: number };

    for (const seed of seeds) {
      const session = new McpSession(process.env);
      await session.initialize();
      const baseline = session.lines.length;
      const expected: Expectation[] = [];
      let fuzzId = 1;
      const rng = mulberry32(seed);
      const perSeed = Math.max(1, Math.floor(totalCases / seeds.length));
      for (let caseIndex = 0; caseIndex < perSeed; caseIndex++) {
        const calls = 1 + Math.floor(rng() * maxCalls);
        for (let i = 0; i < calls; i++) {
          const category = pick(rng, [
            "notJson",
            "array",
            "scalar",
            "objNoMethod",
            "unknownRequest",
            "unknownNotification",
            "ping",
            "toolsCallUnknown",
            "toolsCallBadArgs",
          ] as const);
          const id = fuzzId++;
          switch (category) {
            case "notJson":
              session.sendRaw(`nope ${junkWord(rng)} {`);
              expected.push({ kind: "error", id: null, code: -32700 });
              break;
            case "array":
              session.send([{ jsonrpc: "2.0", id, method: "ping" }]);
              expected.push({ kind: "error", id: null, code: -32600 });
              break;
            case "scalar":
              session.sendRaw(JSON.stringify(junkWord(rng)));
              expected.push({ kind: "error", id: null, code: -32600 });
              break;
            case "objNoMethod":
              session.send({ jsonrpc: "2.0", id });
              expected.push({ kind: "error", id, code: -32600 });
              break;
            case "unknownRequest":
              session.send({ jsonrpc: "2.0", id, method: `x/${junkWord(rng)}` });
              expected.push({ kind: "error", id, code: -32601 });
              break;
            case "unknownNotification":
              session.send({ jsonrpc: "2.0", method: `noise/${junkWord(rng)}` });
              break; // silence — proven by the next response lining up
            case "ping":
              session.send({ jsonrpc: "2.0", id, method: "ping" });
              expected.push({ kind: "pong", id });
              break;
            case "toolsCallUnknown":
              session.send({ jsonrpc: "2.0", id, method: "tools/call", params: { name: `tool_${junkWord(rng)}`, arguments: {} } });
              expected.push({ kind: "error", id, code: -32602 });
              break;
            case "toolsCallBadArgs":
              session.send({ jsonrpc: "2.0", id, method: "tools/call", params: { name: "check", arguments: { bogus: true } } });
              expected.push({ kind: "error", id, code: -32602 });
              break;
          }
        }
      }
      await session.waitCount(baseline + expected.length, `seed ${String(seed)} responses`, 60_000);
      const responses = session.lines.slice(baseline);
      expect(responses.length).toBe(expected.length);
      for (let i = 0; i < expected.length; i++) {
        const want = expected[i]!;
        const got = responses[i]!;
        if (want.kind === "pong") {
          expect({ at: i, id: got.id, result: got.result }).toEqual({ at: i, id: want.id, result: {} });
        } else {
          expect({ at: i, id: got.id, code: got.error?.code }).toEqual({ at: i, id: want.id, code: want.code });
        }
      }
      const { exit, framedClean } = await session.end();
      expect(exit).toBe(0);
      expect(framedClean).toBe(true);
    }
  }, 240_000);
});

describe("the serve-set property (§3.3.4)", () => {
  test("seeded session scripts hold the served-set oracle over check/compile/definition", async () => {
    const { seeds, ciCases, maxCalls } = loadSeeds();
    const deep = process.env["RENOWN_MCP_DEEP"] === "1";
    const totalCases = deep ? ciCases * 10 : ciCases;

    // One real corpus; each case gets its own root *string* via a symlink —
    // the served-set is keyed by the root as given (§3.2), receipts all land
    // in the one real .renown/receipts/mcp.jsonl.
    const { root: realRoot, env } = corpusCopy();
    const linkHome = mkdtempSync(join(tmpdir(), "r3-mcp-links-"));
    const notesText = readFileSync(join(realRoot, "docs", "notes.md"), "utf8");

    const POOL = [
      { text: "{<Recall memo draft. ^e_acme-corp>}\n", path: "docs/agent-draft.md", resolvable: ["e_acme-corp"], parses: true },
      { text: "{<W. ^e_widget>}\n", path: null, resolvable: ["e_widget"], parses: true },
      { text: notesText, path: "docs/notes.md", resolvable: ["e_acme-corp", "e_widget", "prop_quarter-3-ship"], parses: true },
      { text: "{<An orphan note. ^e_orphan>}\n", path: null, resolvable: [], parses: true },
      { text: "{<never closed\n", path: null, resolvable: [], parses: false },
      { text: "Plain prose, no occurrences.\n", path: null, resolvable: [], parses: true },
    ] as const;
    const DEFINABLE = ["e_acme-corp", "e_widget", "prop_quarter-3-ship", "e_orphan"] as const;

    let expectedReceipts = 0;
    const session = new McpSession(env);
    await session.initialize();

    for (let caseIndex = 0; caseIndex < totalCases; caseIndex++) {
      const seed = seeds[caseIndex % seeds.length]!;
      const rng = mulberry32(seed ^ (caseIndex * 2654435761));
      const caseRoot = join(linkHome, `case-${String(caseIndex)}`);
      symlinkSync(realRoot, caseRoot);
      const served = new Set<string>();
      const calls = 1 + Math.floor(rng() * maxCalls);

      for (let i = 0; i < calls; i++) {
        if (rng() < 0.25) {
          const handle = pick(rng, DEFINABLE);
          const out = await session.call("definition", { root: caseRoot, handle });
          if (handle === "e_orphan") {
            expect(out.isError).toBe(true);
            expect((out.envelope["errors"] as { code: string }[])[0]!.code).toBe("RM005");
          } else {
            expect(out.isError).toBe(false);
            expect(out.envelope["receiptRecorded"]).toBe(true);
            served.add(handle);
            expectedReceipts += 1;
          }
        } else {
          const entry = pick(rng, POOL);
          const tool = rng() < 0.5 ? "check" : "compile";
          const args: Record<string, unknown> = { root: caseRoot, text: entry.text };
          if (entry.path !== null) args["path"] = entry.path;
          const out = await session.call(tool, args);
          const missing = entry.resolvable.filter((h) => !served.has(h)).sort();
          if (missing.length > 0) {
            // The oracle: a rejection serves exactly the unserved-resolvable set.
            expect(out.isError).toBe(true);
            expect(out.envelope["schema"]).toBe("renown-mcp-serve/1");
            expect((out.envelope["served"] as { handle: string }[]).map((e) => e.handle)).toEqual(missing);
            for (const handle of missing) served.add(handle);
            expectedReceipts += missing.length;
          } else {
            // The oracle: with served ⊇ resolvable the gate never fires.
            expect(out.envelope["schema"]).not.toBe("renown-mcp-serve/1");
            if (entry.parses && entry.resolvable.length > 0) expect(out.envelope["ok"]).toBe(true);
          }
        }
      }
    }

    const receiptsFile = join(realRoot, ".renown", "receipts", "mcp.jsonl");
    const lines = expectedReceipts === 0 ? [] : readFileSync(receiptsFile, "utf8").trim().split("\n").filter((l) => l !== "");
    expect(lines.length).toBe(expectedReceipts);
    expect(expectedReceipts).toBeGreaterThan(0); // vacuity: the scripts must actually serve
    const { exit, framedClean } = await session.end();
    expect(exit).toBe(0);
    expect(framedClean).toBe(true);
  }, 240_000);
});

describe("receipts validity and fixture integrity (§1.3.5, §5.1)", () => {
  test("every receipt line produced anywhere in this suite re-validates strictly", () => {
    let total = 0;
    for (const root of ROOTS_USED) {
      const dir = join(root, ".renown", "receipts");
      if (!existsSync(dir)) continue;
      for (const name of readdirSync(dir)) {
        if (!name.endsWith(".jsonl")) continue;
        const lines = readFileSync(join(dir, name), "utf8").trim().split("\n").filter((l) => l !== "");
        for (const line of lines) {
          total += 1;
          const record = JSON.parse(line) as Record<string, unknown>;
          expect(record["schema"]).toBe("renown-receipt/1");
          expect(record["channel"]).toBe("mcp");
          expect(String(record["writer"]).startsWith("mcp:")).toBe(true);
          expect(ragNamePattern.test(record["handle"] as string)).toBe(true);
          expect(record["defVersion"]).toMatch(/^def-v[1-9][0-9]*$/);
          expect(record["servedAt"]).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,3})?Z$/);
          expect(record["contextSha256"]).toMatch(/^[0-9a-f]{64}$/);
          const document = record["document"];
          expect(document === null || typeof document === "string").toBe(true);
          const span = record["span"] as { startByte: number; endByte: number } | null;
          if (span !== null) {
            expect(typeof span.startByte).toBe("number");
            expect(span.endByte).toBeGreaterThan(span.startByte);
          }
        }
      }
    }
    // Vacuity guard: the replay + property tests must have produced receipts.
    expect(total).toBeGreaterThan(2);
  });

  test("the three transcript fixtures parse as renown-mcp-transcript/1 with the pinned conformance client", () => {
    const names = readdirSync(TRANSCRIPTS).sort();
    expect(names).toEqual(["dispatch-errors.json", "handshake.json", "serve-loop.json"]);
    for (const name of names) {
      const transcript = JSON.parse(readFileSync(join(TRANSCRIPTS, name), "utf8")) as Transcript;
      expect(transcript.schema).toBe("renown-mcp-transcript/1");
      expect(transcript.steps.length).toBeGreaterThan(0);
      for (const step of transcript.steps) {
        expect("send" in step && "expect" in step).toBe(true);
        expect(typeof step.send === "string" || (typeof step.send === "object" && step.send !== null && !Array.isArray(step.send))).toBe(true);
      }
      const initialize = transcript.steps
        .map((s) => s.send)
        .find((s): s is { method: string; params: { clientInfo: { name: string } } } =>
          typeof s === "object" && s !== null && (s as { method?: string }).method === "initialize",
        );
      if (initialize === undefined) throw new Error(`vacuity: ${name} has no initialize step`);
      expect(initialize.params.clientInfo.name).toBe("conformance");
    }
  });
});
