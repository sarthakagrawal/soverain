/**
 * Red-phase suite for packages/renown-lsp/src/receipts.ts — task 3 of the
 * R3 lsp stream: receipt recording on completion-accept, the r2 §2.7
 * writer discipline, `src/index.ts` `[ADR-0010]`, and the §1.5 stdio
 * protocol suite.
 * Contract: specs/contracts/r3-interfaces.rn §1.3 (one JSONL per channel
 * under .renown/receipts/, canonical single-line records, arktype
 * validation BEFORE the append — RL004 and nothing written; serve
 * resolution lock-active-else-card-active; RecordReceiptArgs pinned;
 * the renown/receipt notification after a successful append), §1.4 (the
 * custom methods), §1.5 (the pinned test transport: Bun.spawn of
 * src/server.ts speaking Content-Length frames, clientInfo.name
 * "conformance"), §5.2.1 (the protocol vectors incl. the non-null
 * informedUseRate after a suite-setup router index), §5.2 receipts-writer
 * strictness (grammar-valid handle, ISO-8601 UTC servedAt, lowercase-hex
 * 64-char contextSha256 on every written receipt), §0.2 (EOF-exit +
 * stdout laws), r2 §2.7 (the frozen record shape; unknown fields reject).
 * Fixtures: conformance/fixtures/renown-r3/corpus [ADR-0010].
 *
 * Protocol tests 6–10 share one live session (bring-up asserted by the
 * initialize test; later tests fail with a pointer when it is absent).
 * Dynamic imports keep the pre-implementation red per-test.
 *
 * Task 3, subtask 1 of 1: 11 tests.
 */
import { describe, test, expect } from "bun:test";
import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { isRagNameForVersion } from "@soverain/renown-core";

const RECEIPTS_URL = new URL("../src/receipts.ts", import.meta.url);
const INDEX_URL = new URL("../src/index.ts", import.meta.url);
const SERVER = fileURLToPath(new URL("../src/server.ts", import.meta.url));
const ROUTER = fileURLToPath(new URL("../../renown-index/src/cli.ts", import.meta.url));
const CORPUS = fileURLToPath(new URL("../../../conformance/fixtures/renown-r3/corpus/", import.meta.url));
const VOCAB = fileURLToPath(new URL("../../../conformance/fixtures/renown-identity/drift-vocabulary.json", import.meta.url));

const ACME_V1 = "Acme Corp, the US industrial company based in Toledo.";
const ACME_V2 = "Acme Corporation, the US industrial holding company headquartered in Toledo.";
const WIDGET_V1 = "Widget, the flagship receiver product line.";
const sha256 = (t: string): string => createHash("sha256").update(t, "utf8").digest("hex");

async function receipts(): Promise<Record<string, (...args: never[]) => unknown>> {
  return (await import(RECEIPTS_URL.href)) as Record<string, (...args: never[]) => unknown>;
}

async function stateOver(root: string): Promise<unknown> {
  const server = (await import(new URL("../src/server.ts", import.meta.url).href)) as {
    createServerState?: (r: string, e: unknown) => unknown;
  };
  if (typeof server.createServerState !== "function") throw new Error("red: createServerState missing from ../src/server.ts");
  return server.createServerState(root, { ...process.env, SOVERAIN_HOME: mkdtempSync(join(tmpdir(), "rl-rcpt-home-")) });
}

function corpusCopy(): { root: string; home: string; env: Record<string, string | undefined> } {
  const root = mkdtempSync(join(tmpdir(), "rl-rcpt-corpus-"));
  cpSync(CORPUS, root, { recursive: true });
  const home = mkdtempSync(join(tmpdir(), "rl-rcpt-home-"));
  return { root, home, env: { ...process.env, SOVERAIN_HOME: home } };
}

function canonical(value: unknown): string {
  const sort = (v: unknown): unknown =>
    Array.isArray(v)
      ? v.map(sort)
      : v !== null && typeof v === "object"
        ? Object.fromEntries(Object.entries(v as Record<string, unknown>).sort(([a], [b]) => (a < b ? -1 : 1)).map(([k, x]) => [k, sort(x)]))
        : v;
  return JSON.stringify(sort(value));
}

function validRecord(over: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    schema: "renown-receipt/1",
    servedAt: "2026-08-14T00:00:00.000Z",
    channel: "lsp",
    writer: "lsp:conformance",
    handle: "e_acme-corp",
    defVersion: "def-v2",
    contextSha256: sha256(ACME_V2),
    document: "docs/notes.md",
    span: { startByte: 76, endByte: 87 },
    ...over,
  };
}

// ─── Unit surface (§1.3.1–.3, §1.3.6) ────────────────────────────────────────

describe("resolveActiveDefinition (§1.3.2)", () => {
  test("card-active resolution without a lock; card-less is null", async () => {
    const m = await receipts();
    const { root } = corpusCopy();
    const state = await stateOver(root);
    const resolve = m["resolveActiveDefinition"] as (s: unknown, h: string) => { version: string; text: string; card: string } | null;
    expect(resolve(state, "e_acme-corp")).toEqual({ version: "def-v2", text: ACME_V2, card: "entities/e_acme-corp.rn" });
    expect(resolve(state, "e_widget")).toEqual({ version: "def-v1", text: WIDGET_V1, card: "entities/e_widget.rn" });
    expect(resolve(state, "e_orphan")).toBeNull();
  });

  test("a fresh lock naming a version wins over the card; a frozen handle is unresolvable", async () => {
    const m = await receipts();
    const resolve = m["resolveActiveDefinition"] as (s: unknown, h: string) => { version: string; text: string } | null;

    const { root, env } = corpusCopy();
    const refreshed = spawnSync(process.execPath, [ROUTER, "entities", "refresh", "--root", root, "--json"], { encoding: "utf8", env });
    expect(refreshed.status).toBe(0);
    const lockPath = join(root, ".renown", "lock.json");
    const lock = JSON.parse(readFileSync(lockPath, "utf8")) as { handles: Record<string, { activeVersion: string | null }> };
    // The card sha and registry digest stay correct — the lock is fresh by
    // any reading — but it names def-v1: the lock wins (§1.3.2).
    lock.handles["e_acme-corp"]!.activeVersion = "def-v1";
    writeFileSync(lockPath, JSON.stringify(lock));
    const state = await stateOver(root);
    expect(resolve(state, "e_acme-corp")).toEqual(expect.objectContaining({ version: "def-v1", text: ACME_V1 }));

    const frozenRoot = mkdtempSync(join(tmpdir(), "rl-rcpt-frozen-"));
    const vocabulary = JSON.parse(readFileSync(VOCAB, "utf8")) as Record<string, unknown>;
    writeFileSync(
      join(frozenRoot, "renown-registry.json"),
      JSON.stringify({
        ...vocabulary,
        entities: {
          e_pipe: { card: "entities/e_pipe.rn" },
          "e_pipe-a": { card: "entities/e_pipe-a.rn" },
          "e_pipe-b": { card: "entities/e_pipe-b.rn" },
        },
      }),
    );
    mkdirSync(join(frozenRoot, "entities"), { recursive: true });
    writeFileSync(
      join(frozenRoot, "entities", "e_pipe.rn"),
      "# e_pipe\n\n{<Pipe, the conduit registry before the split. ^def-v1(edit(split),drift(referent-split[0.9](judge(model-x))))>}\n\nJudgments:\n\n{<Successors. ^split-into(e_pipe-a,e_pipe-b,effective(def-v1))>}\n",
    );
    writeFileSync(join(frozenRoot, "entities", "e_pipe-a.rn"), "# e_pipe-a\n\n{<Pipe A, the upstream successor. ^def-v1(active)>}\n");
    writeFileSync(join(frozenRoot, "entities", "e_pipe-b.rn"), "# e_pipe-b\n\n{<Pipe B, the downstream successor. ^def-v1(active)>}\n");
    const frozenState = await stateOver(frozenRoot);
    expect(resolve(frozenState, "e_pipe")).toBeNull();
  });
});

describe("appendReceipt + parseReceiptLine (§1.3.1, §1.3.4–.6)", () => {
  test("appendReceipt: canonical single-line JSON appended to the channel file, mkdir -p, append-only", async () => {
    const m = await receipts();
    const root = mkdtempSync(join(tmpdir(), "rl-rcpt-append-"));
    const append = m["appendReceipt"] as (r: string, record: unknown) => void;
    const first = validRecord();
    const second = validRecord({ handle: "e_widget", defVersion: "def-v1", contextSha256: sha256(WIDGET_V1), document: null, span: null });
    const upper = validRecord({ handle: "Sarthak", document: null, span: null });
    append(root, first);
    append(root, second);
    append(root, upper);
    const file = readFileSync(join(root, ".renown", "receipts", "lsp.jsonl"), "utf8");
    expect(file.endsWith("\n")).toBe(true);
    const lines = file.slice(0, -1).split("\n");
    expect(lines.length).toBe(3);
    expect(lines[0]).toBe(canonical(first));
    expect(lines[1]).toBe(canonical(second));
    expect(lines[2]).toBe(canonical(upper));
  });

  test("pre-write validation: an invalid record is RL004 and no byte lands", async () => {
    const m = await receipts();
    const append = m["appendReceipt"] as (r: string, record: unknown) => void;
    const cases: Record<string, unknown>[] = [
      validRecord({ extra: 1 }), // unknown fields reject (r2 §2.7)
      validRecord({ handle: "Not A Name" }), // writer strictness: rag-name grammar
      validRecord({ contextSha256: sha256(ACME_V2).toUpperCase() }), // lowercase hex only
      validRecord({ servedAt: "yesterday" }), // ISO-8601 UTC only
    ];
    for (const record of cases) {
      const root = mkdtempSync(join(tmpdir(), "rl-rcpt-invalid-"));
      let thrown: unknown = null;
      try {
        append(root, record);
      } catch (error) {
        thrown = error;
      }
      expect(thrown).not.toBeNull();
      expect((thrown as { code?: string }).code).toBe("RL004");
      expect(existsSync(join(root, ".renown", "receipts", "lsp.jsonl"))).toBe(false);
    }
  });

  test("parseReceiptLine: the node-smoke op — a valid line is ok; unknown fields and malformed JSON are not", async () => {
    const m = await receipts();
    const parse = m["parseReceiptLine"] as (line: string) => { ok: boolean };
    expect(parse(canonical(validRecord())).ok).toBe(true);
    expect(parse(canonical(validRecord({ document: null, span: null }))).ok).toBe(true);
    expect(parse(canonical(validRecord({ extra: 1 }))).ok).toBe(false);
    expect(parse("not json at all").ok).toBe(false);
  });
});

// ─── The §1.5 protocol transport ─────────────────────────────────────────────

interface Msg {
  jsonrpc: string;
  id?: number | string | null;
  method?: string;
  params?: unknown;
  result?: unknown;
  error?: { code: number; message: string };
}

class LspSession {
  private readonly proc: ReturnType<typeof Bun.spawn<{ stdin: "pipe"; stdout: "pipe"; stderr: "pipe" }>>;
  private buffer = Buffer.alloc(0);
  private leftoverAtEnd = -1;
  readonly messages: Msg[] = [];
  private nextId = 1;
  private pump: Promise<void>;

  constructor(env: Record<string, string | undefined>) {
    this.proc = Bun.spawn([process.execPath, SERVER], { stdin: "pipe", stdout: "pipe", stderr: "pipe", env });
    this.pump = (async () => {
      for await (const chunk of this.proc.stdout) {
        this.buffer = Buffer.concat([this.buffer, Buffer.from(chunk)]);
        this.drain();
      }
      this.leftoverAtEnd = this.buffer.length;
    })();
  }

  private drain(): void {
    for (;;) {
      const headerEnd = this.buffer.indexOf("\r\n\r\n");
      if (headerEnd === -1) return;
      const header = this.buffer.subarray(0, headerEnd).toString("utf8");
      const match = /Content-Length: (\d+)/i.exec(header);
      if (match === null) throw new Error(`protocol corruption: headerless frame ${JSON.stringify(header)}`);
      const length = Number(match[1]);
      const frameEnd = headerEnd + 4 + length;
      if (this.buffer.length < frameEnd) return;
      const body = this.buffer.subarray(headerEnd + 4, frameEnd).toString("utf8");
      this.buffer = this.buffer.subarray(frameEnd);
      this.messages.push(JSON.parse(body) as Msg);
    }
  }

  send(message: Record<string, unknown>): void {
    const body = JSON.stringify({ jsonrpc: "2.0", ...message });
    this.proc.stdin.write(`Content-Length: ${Buffer.byteLength(body, "utf8")}\r\n\r\n${body}`);
    this.proc.stdin.flush();
  }

  private async wait<T>(pick: () => T | undefined, label: string, timeout = 10_000): Promise<T> {
    const start = Date.now();
    for (;;) {
      const found = pick();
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

  async notification(method: string, after = 0): Promise<Msg> {
    return this.wait(
      () => this.messages.filter((m) => m.method === method).at(after),
      `${method} notification`,
    );
  }

  async end(): Promise<{ exit: number; framedClean: boolean }> {
    this.proc.stdin.end();
    const exit = await Promise.race([
      this.proc.exited,
      new Promise<never>((_, reject) => setTimeout(() => reject(new Error("server did not exit on stdin EOF")), 10_000)),
    ]);
    await this.pump;
    return { exit, framedClean: this.leftoverAtEnd === 0 };
  }
}

function posOf(text: string, index: number): { line: number; character: number } {
  const before = text.slice(0, index);
  return { line: before.split("\n").length - 1, character: index - (before.lastIndexOf("\n") + 1) };
}

interface SharedSession {
  session: LspSession;
  root: string;
  notesUri: string;
  notesText: string;
  receiptArgs: { handle: string; defVersion: string; contextSha256: string; uri: string; range: unknown };
}
let shared: SharedSession | null = null;

function sharedOrThrow(): SharedSession {
  if (shared === null) throw new Error("red: the shared protocol session failed bring-up (see the initialize test)");
  return shared;
}

describe("the stdio protocol suite (§1.5, §5.2.1)", () => {
  test("initialize: the pinned capability set over the fixture corpus", async () => {
    if (!existsSync(SERVER)) throw new Error("red: packages/renown-lsp/src/server.ts is not implemented yet");
    const { root, env } = corpusCopy();
    const indexed = spawnSync(process.execPath, [ROUTER, "index", root], { encoding: "utf8", env });
    if (indexed.status !== 0) throw new Error(`suite setup: router index failed: ${indexed.stderr}`);

    const session = new LspSession(env);
    const rootUri = pathToFileURL(root).href;
    const reply = await session.request("initialize", {
      processId: null,
      capabilities: {},
      clientInfo: { name: "conformance", version: "0" },
      workspaceFolders: [{ uri: rootUri, name: "corpus" }],
    });
    const initialized = reply.result as { capabilities: Record<string, unknown>; serverInfo?: { name: string; version: string } };
    const caps = initialized.capabilities;
    const sync = caps["textDocumentSync"] as number | { change?: number };
    expect(typeof sync === "number" ? sync : sync.change).toBe(2);
    expect(caps["completionProvider"]).toEqual({ triggerCharacters: ["^", "(", "[", "{", ","] });
    expect(caps["hoverProvider"]).toBeTruthy();
    expect(caps["definitionProvider"]).toBeTruthy();
    expect(caps["inlayHintProvider"]).toBeTruthy();
    expect(caps["codeActionProvider"]).toBeTruthy();
    expect((caps["executeCommandProvider"] as { commands: string[] }).commands).toEqual(["renown.recordReceipt"]);
    expect(caps["experimental"]).toEqual({
      renown: {
        schema: "renown-capabilities/1",
        grammarVersions: ["renown/1.0", "renown/1.1"],
        familyAlgorithm: "base_ascii_v1",
        familyQuery: true,
      },
    });
    expect(initialized.serverInfo).toEqual({ name: "renown-lsp", version: "1.1.0" });
    session.notify("initialized", {});

    const notesText = readFileSync(join(root, "docs", "notes.md"), "utf8");
    const notesUri = pathToFileURL(join(root, "docs", "notes.md")).href;
    shared = { session, root, notesUri, notesText, receiptArgs: null as never };
  }, 30_000);

  test("completion serves the definition; acceptance appends the receipt and notifies renown/receipt", async () => {
    const s = sharedOrThrow();
    s.session.notify("textDocument/didOpen", {
      textDocument: { uri: s.notesUri, languageId: "renown", version: 1, text: s.notesText },
    });
    const idx = s.notesText.indexOf("e_acme-corp");
    const reply = await s.session.request("textDocument/completion", {
      textDocument: { uri: s.notesUri },
      position: posOf(s.notesText, idx + 4),
    });
    const raw = reply.result as { items?: unknown[] } | unknown[];
    const items = (Array.isArray(raw) ? raw : (raw.items ?? [])) as {
      label: string;
      documentation?: { value: string };
      command?: { command: string; arguments?: unknown[] };
    }[];
    const acme = items.find((i) => i.label === "e_acme-corp");
    if (acme === undefined) throw new Error("vacuity: no e_acme-corp completion item");
    expect(acme.documentation?.value).toContain(ACME_V2);
    expect(acme.documentation?.value).toContain("def-v2");
    expect(acme.command?.command).toBe("renown.recordReceipt");
    const args = acme.command?.arguments?.[0] as SharedSession["receiptArgs"];
    s.receiptArgs = args;

    await s.session.request("workspace/executeCommand", { command: "renown.recordReceipt", arguments: [args] });
    const note = await s.session.notification("renown/receipt");
    expect(note.params).toEqual({ handle: "e_acme-corp", defVersion: "def-v2", channel: "lsp" });

    const file = readFileSync(join(s.root, ".renown", "receipts", "lsp.jsonl"), "utf8");
    const lines = file.trim().split("\n");
    expect(lines.length).toBe(1);
    const record = JSON.parse(lines[0]!) as Record<string, unknown>;
    expect(record["schema"]).toBe("renown-receipt/1");
    expect(record["channel"]).toBe("lsp");
    expect(record["writer"]).toBe("lsp:conformance");
    expect(record["handle"]).toBe("e_acme-corp");
    expect(record["defVersion"]).toBe("def-v2");
    expect(record["contextSha256"]).toBe(sha256(ACME_V2));
    expect(record["document"]).toBe("docs/notes.md");
    expect(record["span"]).toEqual({ startByte: idx, endByte: idx + "e_acme-corp".length });
    // Writer strictness (§5.2): grammar-valid handle, ISO-8601 UTC, hex64.
    expect(isRagNameForVersion(record["handle"] as string, "renown/1.1")).toBe(true);
    expect(record["servedAt"]).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,3})?Z$/);
    expect(Number.isFinite(Date.parse(record["servedAt"] as string))).toBe(true);
    expect(record["contextSha256"]).toMatch(/^[0-9a-f]{64}$/);
  }, 30_000);

  test("an accept from a uri outside the corpus appends with null document and span; the log is append-only", async () => {
    const s = sharedOrThrow();
    const before = readFileSync(join(s.root, ".renown", "receipts", "lsp.jsonl"), "utf8");
    await s.session.request("workspace/executeCommand", {
      command: "renown.recordReceipt",
      arguments: [{ ...s.receiptArgs, uri: "file:///outside/elsewhere.md" }],
    });
    await s.session.notification("renown/receipt", 1);
    const file = readFileSync(join(s.root, ".renown", "receipts", "lsp.jsonl"), "utf8");
    expect(file.startsWith(before)).toBe(true);
    const lines = file.trim().split("\n");
    expect(lines.length).toBe(2);
    const record = JSON.parse(lines[1]!) as Record<string, unknown>;
    expect(record["document"]).toBeNull();
    expect(record["span"]).toBeNull();
  }, 30_000);

  test("renown/audit reports the non-null informed-use rate; renown/card summarizes the occurrence", async () => {
    const s = sharedOrThrow();
    const audit = await s.session.request("renown/audit", {});
    const envelope = audit.result as {
      ok: boolean;
      schema: string;
      receipts: { records: number; files: number } | null;
      informedUseRate: number | null;
    };
    expect(envelope.schema).toBe("renown-entities-audit/1");
    expect(envelope.receipts?.records).toBe(2);
    expect(envelope.receipts?.files).toBe(1);
    // The in-corpus accept informs the notes.md acme occurrence: 1 of 4.
    expect(envelope.informedUseRate).toBe(0.25);

    const card = await s.session.request("renown/card", {
      uri: s.notesUri,
      position: posOf(s.notesText, s.notesText.indexOf("e_widget") + 2),
    });
    expect(card.result).toEqual({
      handle: "e_widget",
      path: "entities/e_widget.rn",
      activeVersion: "def-v1",
      definitionText: WIDGET_V1,
      frozen: false,
      driftKinds: [],
    });
    const prose = await s.session.request("renown/card", {
      uri: s.notesUri,
      position: posOf(s.notesText, s.notesText.indexOf("Acme announced") + 1),
    });
    expect(prose.result).toBeNull();
  }, 30_000);

  test("feature vectors over the wire: hover, definition, inlay, near-atom quick-fix, diagnostics mapping; clean shutdown", async () => {
    const s = sharedOrThrow();
    const idx = s.notesText.indexOf("e_acme-corp");

    const hover = await s.session.request("textDocument/hover", {
      textDocument: { uri: s.notesUri },
      position: posOf(s.notesText, idx + 4),
    });
    expect(JSON.stringify(hover.result)).toContain("def-v2");

    const definition = await s.session.request("textDocument/definition", {
      textDocument: { uri: s.notesUri },
      position: posOf(s.notesText, idx + 4),
    });
    const location = (Array.isArray(definition.result) ? definition.result[0] : definition.result) as { uri: string };
    expect(location.uri.endsWith("entities/e_acme-corp.rn")).toBe(true);

    const hints = await s.session.request("textDocument/inlayHint", {
      textDocument: { uri: s.notesUri },
      range: { start: { line: 0, character: 0 }, end: posOf(s.notesText, s.notesText.length) },
    });
    const hintList = hints.result as { label: string }[];
    expect(hintList.length).toBe(1);
    expect(hintList[0]!.label).toBe(": binds-likelihood");

    // The near-atom hints arrived with notes.md's publishDiagnostics.
    const published = s.session.messages
      .filter((m) => m.method === "textDocument/publishDiagnostics")
      .map((m) => m.params as { uri: string; diagnostics: { code?: string; range: unknown }[] })
      .filter((p) => p.uri === s.notesUri)
      .at(-1);
    const nearAtom = published?.diagnostics.find((d) => d.code === "near-atom");
    if (nearAtom === undefined) throw new Error("vacuity: notes.md published no near-atom hint");
    const actions = await s.session.request("textDocument/codeAction", {
      textDocument: { uri: s.notesUri },
      range: nearAtom.range,
      context: { diagnostics: [nearAtom] },
    });
    const titles = (actions.result as { title: string }[]).map((a) => a.title);
    expect(titles).toContain("Replace with 'ship_confidence' (near-atom)");

    // Diagnostics mapping incl. the multibyte branch, over the wire.
    const badText = "{<A \u{1F642} note. ^binds>}\n";
    const badUri = pathToFileURL(join(s.root, "docs", "tmp-bad.md")).href;
    s.session.notify("textDocument/didOpen", {
      textDocument: { uri: badUri, languageId: "renown", version: 1, text: badText },
    });
    const bad = await (async () => {
      for (let i = 0; ; i++) {
        const found = s.session.messages
          .filter((m) => m.method === "textDocument/publishDiagnostics")
          .map((m) => m.params as { uri: string; diagnostics: { severity: number; code: string; source: string; range: { start: { line: number; character: number } } }[] })
          .find((p) => p.uri === badUri);
        if (found !== undefined) return found;
        if (i > 500) throw new Error("timed out waiting for tmp-bad.md diagnostics");
        await new Promise((resolve) => setTimeout(resolve, 10));
      }
    })();
    expect(bad.diagnostics.length).toBe(1);
    expect(bad.diagnostics[0]!.severity).toBe(1);
    expect(bad.diagnostics[0]!.code).toBe("RN006");
    expect(bad.diagnostics[0]!.source).toBe("renown");
    expect(bad.diagnostics[0]!.range.start.character).toBe(badText.indexOf("binds"));

    const down = await s.session.request("shutdown", null);
    expect(down.error).toBeUndefined();
    s.session.notify("exit");
    const { exit, framedClean } = await s.session.end();
    expect(exit).toBe(0);
    // The stdout law over the whole recorded session: every byte belonged
    // to a complete Content-Length frame that parsed as JSON.
    expect(framedClean).toBe(true);
    shared = null;
  }, 30_000);

  test("the EOF-exit law before and after initialize; runCli extra argv is usage, exit 2", async () => {
    if (!existsSync(SERVER)) throw new Error("red: packages/renown-lsp/src/server.ts is not implemented yet");
    const { env } = corpusCopy();

    const cold = new LspSession(env);
    const coldEnd = await cold.end();
    expect(coldEnd.exit).toBe(0);
    expect(cold.messages.length).toBe(0);
    expect(coldEnd.framedClean).toBe(true);

    const warm = new LspSession(env);
    await warm.request("initialize", { processId: null, capabilities: {}, clientInfo: { name: "conformance" } });
    warm.notify("initialized", {});
    const warmEnd = await warm.end();
    expect(warmEnd.exit).toBe(0);
    expect(warmEnd.framedClean).toBe(true);

    const scratch = mkdtempSync(join(tmpdir(), "rl-rcpt-driver-"));
    const driver = join(scratch, "driver.ts");
    const indexPath = fileURLToPath(INDEX_URL);
    if (!existsSync(indexPath)) throw new Error("red: packages/renown-lsp/src/index.ts is not implemented yet");
    writeFileSync(driver, `const m = await import(${JSON.stringify(indexPath)});\nprocess.exit(await m.runCli(process.argv.slice(2), process.env));\n`);
    const out = spawnSync(process.execPath, [driver, "lsp", "--extra"], { encoding: "utf8", env });
    expect(out.status).toBe(2);
    expect(out.stdout).toBe("");
    expect(out.stderr.length).toBeGreaterThan(0);
  }, 30_000);
});
