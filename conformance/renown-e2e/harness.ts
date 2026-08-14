/**
 * conformance/renown-e2e/harness.ts — the r4 §1.5 staging/normalization/
 * receipt-driver surface. Single writer: task #1 (r4-interfaces.md §0.4);
 * every other R4 task imports this module and never edits it.
 *
 * The five exports are declared VERBATIM to r4 §1.5:
 *   stageCorpus / runRouter / normalizeEnvelope / driveReceipts /
 *   validateReceiptLineStrict
 * plus the `import.meta.main` CLI mode (`stage` / `drive <root> <home>`).
 *
 * `runRouter` and the LSP/MCP receipt-drive clients are structural
 * redeclarations of the r3 §0.6 seam and the r3 §1.5/§5.2.2 direct-spawn
 * precedent (`conformance/renown-mcp/demo-driver.ts`) — never a cross-import
 * of R3 conformance code or package internals (the DocumentParser
 * precedent). `conformance/` has no `@soverain/*` workspace dependency
 * declared (r4 adds none, §0.1), so the router/server entry points are
 * resolved as plain relative paths off this file's own URL, not via
 * `require.resolve`.
 */
import { spawn, spawnSync } from "node:child_process";
import { cpSync, existsSync, mkdtempSync, readFileSync, realpathSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, relative } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

// ─── fixture + repo locations (suite-local `new URL(...)` constants — the
// standing no-`fixtures-r4.ts` rule, r4 §0.4) ─────────────────────────────

const REPO_ROOT = fileURLToPath(new URL("../../", import.meta.url));
const STAGE1_DIR = fileURLToPath(new URL("../fixtures/renown-e2e/corpus/stage-1/", import.meta.url));
const STAGE2_DIR = fileURLToPath(new URL("../fixtures/renown-e2e/corpus/stage-2/", import.meta.url));
const LSP_SERVER = fileURLToPath(new URL("../../packages/renown-lsp/src/server.ts", import.meta.url));
const MCP_SERVER = fileURLToPath(new URL("../../packages/renown-mcp/src/server.ts", import.meta.url));

function routerEntry(): string {
  const packageDir = fileURLToPath(new URL("../../packages/renown-index/", import.meta.url));
  return typeof process.versions.bun === "string" ? join(packageDir, "src", "cli.ts") : join(packageDir, "dist", "cli.js");
}

// ─── §1.2 stageCorpus — the pinned overlay history ────────────────────────

export interface StagedCorpus {
  readonly root: string;
  readonly home: string;
  readonly commits: { readonly stage1: string; readonly stage2: string };
}

/** Committer identity + dates pinned so the two commit shas are byte-reproducible. */
const GIT_IDENTITY: Readonly<Record<string, string>> = {
  GIT_AUTHOR_NAME: "RENOWN E2E",
  GIT_AUTHOR_EMAIL: "e2e@soverain.invalid",
  GIT_COMMITTER_NAME: "RENOWN E2E",
  GIT_COMMITTER_EMAIL: "e2e@soverain.invalid",
  GIT_AUTHOR_DATE: "2026-01-01T00:00:00Z",
  GIT_COMMITTER_DATE: "2026-01-01T00:00:00Z",
  GIT_CONFIG_NOSYSTEM: "1",
};

/**
 * A suite that shells git out directly inherits whatever the runner's
 * environment holds (test-preload.ts's documented concern — the pre-commit
 * hook exports `GIT_DIR`/`GIT_INDEX_FILE`, which outrank `-C` during
 * repository discovery). Build a scrubbed env explicitly rather than rely on
 * the preload's auto-wrap, which only fires when the caller passes no `env`
 * of its own.
 */
function hermeticGitEnv(fakeHome: string): Record<string, string> {
  const base: Record<string, string> = {};
  for (const [key, value] of Object.entries(process.env)) {
    if (value === undefined) continue;
    if (key.startsWith("GIT_") && key !== "GIT_EXEC_PATH") continue;
    base[key] = value;
  }
  base["HOME"] = fakeHome;
  return { ...base, ...GIT_IDENTITY };
}

function git(root: string, args: readonly string[]): string {
  const out = spawnSync(
    "git",
    ["-C", root, "-c", "commit.gpgsign=false", "-c", "user.name=RENOWN E2E", "-c", "user.email=e2e@soverain.invalid", ...args],
    { encoding: "utf8", env: hermeticGitEnv(root) },
  );
  if (out.status !== 0) {
    throw new Error(`git ${args.join(" ")} failed (status ${String(out.status)}): ${out.stderr}`);
  }
  return out.stdout;
}

export async function stageCorpus(): Promise<StagedCorpus> {
  const root = mkdtempSync(join(tmpdir(), "r4-e2e-corpus-"));
  const home = mkdtempSync(join(tmpdir(), "r4-e2e-home-"));

  // Explicit recursive copy (never a shell glob) so dotted paths — the
  // `.renown/adapters/` row — survive (r4 §1.2 / DESIGN-NOTE §8.1).
  cpSync(STAGE1_DIR, root, { recursive: true });
  git(root, ["init", "--quiet"]);
  git(root, ["add", "-A"]);
  git(root, ["commit", "--quiet", "-m", "stage-1"]);
  const stage1 = git(root, ["rev-parse", "HEAD"]).trim();

  cpSync(STAGE2_DIR, root, { recursive: true });
  git(root, ["add", "-A"]);
  git(root, ["commit", "--quiet", "-m", "stage-2"]);
  const stage2 = git(root, ["rev-parse", "HEAD"]).trim();

  return { root, home, commits: { stage1, stage2 } };
}

// ─── §1.5 runRouter — the r3 §0.6 seam shape, structurally redeclared ─────

export interface RouterResult {
  readonly exitCode: number;
  readonly stdout: string;
  readonly stderr: string;
}

export function runRouter(
  args: readonly string[],
  env: Readonly<Record<string, string | undefined>>,
): Promise<RouterResult> {
  return new Promise((resolve, reject) => {
    // cwd pinned to the repo root (amendment 9): `ast`/`compile` render
    // `document.path` relative to the process cwd, so an unpinned cwd would
    // put a checkout-depth-dependent string into the frozen bytes.
    const child = spawn(process.execPath, [routerEntry(), ...args], {
      stdio: ["ignore", "pipe", "pipe"],
      env,
      cwd: REPO_ROOT,
    });
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (chunk: Buffer) => {
      stdout += chunk.toString("utf8");
    });
    child.stderr.on("data", (chunk: Buffer) => {
      stderr += chunk.toString("utf8");
    });
    child.once("error", (error) => {
      reject(error);
    });
    child.once("close", (code) => {
      resolve({ exitCode: code ?? 0, stdout, stderr });
    });
  });
}

// ─── §1.4.1 normalizeEnvelope — exactly two transformations ───────────────

function allSpellingsOf(staged: StagedCorpus): { from: string; to: string }[] {
  const pairs: { from: string; to: string }[] = [];
  const add = (from: string, to: string): void => {
    if (from.length > 0) pairs.push({ from, to });
  };
  add(staged.root, "<corpusRoot>");
  add(relative(REPO_ROOT, staged.root), "<corpusRoot>");
  add(staged.home, "<home>");
  // realpath is the macOS `/tmp` → `/private/tmp` case; resolve defensively
  // (a temp dir that has since been removed must not throw).
  try {
    add(realpathSync(staged.root), "<corpusRoot>");
  } catch {
    // best-effort — the as-spawned + cwd-relative spellings above still apply
  }
  try {
    add(realpathSync(staged.home), "<home>");
  } catch {
    // best-effort
  }
  return pairs;
}

export function normalizeEnvelope(value: unknown, staged: StagedCorpus, extraTmp: readonly string[]): unknown {
  const pairs = allSpellingsOf(staged);
  for (const tmp of extraTmp) {
    if (tmp.length > 0) pairs.push({ from: tmp, to: "<tmp>" });
  }
  pairs.sort((a, b) => b.from.length - a.from.length);

  function rewriteString(input: string): string {
    let out = input;
    for (const { from, to } of pairs) {
      if (from.length === 0) continue;
      out = out.split(from).join(to);
    }
    return out;
  }

  function transform(node: unknown): unknown {
    if (typeof node === "string") return rewriteString(node);
    if (Array.isArray(node)) return node.map((item) => transform(item));
    if (node !== null && typeof node === "object") {
      const result: Record<string, unknown> = {};
      for (const [key, val] of Object.entries(node as Record<string, unknown>)) {
        result[key] = key === "generatedAt" || key === "servedAt" ? "<timestamp>" : transform(val);
      }
      return result;
    }
    return node;
  }

  return transform(value);
}

// ─── §1.5 driveReceipts — the two write-time legs ─────────────────────────

interface RpcMessage {
  jsonrpc?: string;
  id?: number | string | null;
  method?: string;
  params?: unknown;
  result?: unknown;
  error?: { code: number; message: string };
}

function posOf(text: string, index: number): { line: number; character: number } {
  const before = text.slice(0, index);
  const lines = before.split("\n");
  return { line: lines.length - 1, character: lines[lines.length - 1]!.length };
}

/** A minimal LSP base-protocol client — mirrors r3 §1.5's Content-Length transport. */
class LspClient {
  private readonly proc!: ReturnType<typeof Bun.spawn>;
  private buffer = Buffer.alloc(0);
  private readonly messages: RpcMessage[] = [];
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
          if (match === null) throw new Error("driveReceipts: lsp protocol corruption (headerless frame)");
          const frameEnd = headerEnd + 4 + Number(match[1]);
          if (this.buffer.length < frameEnd) break;
          this.messages.push(JSON.parse(this.buffer.subarray(headerEnd + 4, frameEnd).toString("utf8")) as RpcMessage);
          this.buffer = this.buffer.subarray(frameEnd);
        }
      }
    })();
  }

  private send(message: Record<string, unknown>): void {
    const body = JSON.stringify({ jsonrpc: "2.0", ...message });
    const stdin = this.proc.stdin as unknown as { write(t: string): void; flush(): void };
    stdin.write(`Content-Length: ${Buffer.byteLength(body, "utf8")}\r\n\r\n${body}`);
    stdin.flush();
  }

  private async wait<T>(picker: () => T | undefined, label: string, timeoutMs = 15_000): Promise<T> {
    const start = Date.now();
    for (;;) {
      const found = picker();
      if (found !== undefined) return found;
      if (Date.now() - start > timeoutMs) throw new Error(`driveReceipts: timed out waiting for ${label}`);
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
  }

  async request(method: string, params: unknown): Promise<RpcMessage> {
    const id = this.nextId++;
    this.send({ id, method, params });
    return this.wait(() => this.messages.find((m) => m.id === id && m.method === undefined), `${method} response`);
  }

  notify(method: string, params?: unknown): void {
    this.send(params === undefined ? { method } : { method, params });
  }

  async notification(method: string): Promise<RpcMessage> {
    return this.wait(() => this.messages.find((m) => m.method === method), `${method} notification`);
  }

  async end(): Promise<number> {
    (this.proc.stdin as unknown as { end(): void }).end();
    const exit = await Promise.race([
      this.proc.exited,
      new Promise<never>((_, reject) => setTimeout(() => reject(new Error("driveReceipts: lsp server did not exit on stdin EOF")), 10_000)),
    ]);
    await this.pump;
    return exit;
  }
}

/** A minimal NDJSON MCP client — mirrors r3 §3.1's framing. */
class McpClient {
  private readonly proc!: ReturnType<typeof Bun.spawn>;
  private buffer = "";
  private readonly lines: RpcMessage[] = [];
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
          this.lines.push(JSON.parse(this.buffer.slice(0, index)) as RpcMessage);
          this.buffer = this.buffer.slice(index + 1);
          index = this.buffer.indexOf("\n");
        }
      }
    })();
  }

  private async wait<T>(picker: () => T | undefined, label: string, timeoutMs = 15_000): Promise<T> {
    const start = Date.now();
    for (;;) {
      const found = picker();
      if (found !== undefined) return found;
      if (Date.now() - start > timeoutMs) throw new Error(`driveReceipts: timed out waiting for ${label}`);
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
  }

  async request(method: string, params?: unknown): Promise<RpcMessage> {
    const id = this.nextId++;
    const stdin = this.proc.stdin as unknown as { write(t: string): void; flush(): void };
    stdin.write(`${JSON.stringify(params === undefined ? { jsonrpc: "2.0", id, method } : { jsonrpc: "2.0", id, method, params })}\n`);
    stdin.flush();
    return this.wait(() => this.lines.find((m) => m.id === id), method);
  }

  notify(method: string, params?: unknown): void {
    const stdin = this.proc.stdin as unknown as { write(t: string): void; flush(): void };
    stdin.write(`${JSON.stringify(params === undefined ? { jsonrpc: "2.0", method } : { jsonrpc: "2.0", method, params })}\n`);
    stdin.flush();
  }

  async end(): Promise<number> {
    (this.proc.stdin as unknown as { end(): void }).end();
    const exit = await Promise.race([
      this.proc.exited,
      new Promise<never>((_, reject) => setTimeout(() => reject(new Error("driveReceipts: mcp server did not exit on stdin EOF")), 10_000)),
    ]);
    await this.pump;
    return exit;
  }
}

/**
 * The LSP leg (r4 §1.5.1 / DESIGN-NOTE §3.1): completion is taken INSIDE the
 * existing `^e_harbor-office` occurrence at `docs/quarter-close.md:3` so the
 * textEdit replace-run makes the receipt span equal the indexed occurrence
 * span — the numerator arithmetic behind the frozen 0.1875 rate depends on
 * this exact target.
 */
async function driveLspLeg(root: string, env: Record<string, string | undefined>): Promise<void> {
  const lsp = new LspClient(env);
  try {
    await lsp.request("initialize", {
      processId: null,
      capabilities: {},
      clientInfo: { name: "e2e", version: "0" },
      workspaceFolders: [{ uri: pathToFileURL(root).href, name: "corpus" }],
    });
    lsp.notify("initialized", {});

    const docPath = join(root, "docs", "quarter-close.md");
    const text = readFileSync(docPath, "utf8");
    const uri = pathToFileURL(docPath).href;
    lsp.notify("textDocument/didOpen", { textDocument: { uri, languageId: "renown", version: 1, text } });

    const handleIndex = text.indexOf("e_harbor-office");
    if (handleIndex === -1) {
      throw new Error("driveReceipts: '^e_harbor-office' occurrence not found in docs/quarter-close.md");
    }
    const completion = await lsp.request("textDocument/completion", {
      textDocument: { uri },
      position: posOf(text, handleIndex + 2),
    });
    const raw = completion.result as { items?: unknown[] } | unknown[] | null;
    const items = (Array.isArray(raw) ? raw : (raw?.items ?? [])) as {
      label: string;
      command?: { command: string; arguments?: unknown[] };
    }[];
    const item = items.find((candidate) => candidate.label === "e_harbor-office");
    if (item?.command?.arguments === undefined) {
      throw new Error("driveReceipts: no receipt command on the e_harbor-office completion item");
    }

    await lsp.request("workspace/executeCommand", { command: "renown.recordReceipt", arguments: item.command.arguments });
    await lsp.notification("renown/receipt");

    const exit = await lsp.end();
    if (exit !== 0) throw new Error(`driveReceipts: lsp server exited ${String(exit)} on stdin EOF`);
  } catch (error) {
    await lsp.end().catch(() => undefined);
    throw error;
  }
}

/**
 * The MCP leg (r4 §1.5.2 / DESIGN-NOTE §3.1): `check` on `docs/intake-log.md`
 * — the only document with exactly two resolvable declared handles, so the
 * gate rejection's atomic serve writes exactly two receipt lines — then a
 * retry (which must pass) and one proactive `definition` call.
 */
async function driveMcpLeg(root: string, env: Record<string, string | undefined>): Promise<void> {
  const mcp = new McpClient(env);
  try {
    await mcp.request("initialize", {
      protocolVersion: "2025-06-18",
      capabilities: {},
      clientInfo: { name: "e2e", version: "0" },
    });
    mcp.notify("notifications/initialized");

    const docPath = join(root, "docs", "intake-log.md");
    const text = readFileSync(docPath, "utf8");
    const args = { root, path: "docs/intake-log.md", text };

    const rejected = await mcp.request("tools/call", { name: "check", arguments: args });
    const rejectedResult = rejected.result as { content: { text: string }[]; isError?: boolean };
    const rejectedEnvelope = JSON.parse(rejectedResult?.content?.[0]?.text ?? "{}") as { rejection?: string };
    if (rejectedResult?.isError !== true || rejectedEnvelope.rejection !== "serve-before-accept") {
      throw new Error("driveReceipts: expected a serve-before-accept rejection on the first mcp check call");
    }

    const retried = await mcp.request("tools/call", { name: "check", arguments: args });
    const retriedResult = retried.result as { content: { text: string }[]; isError?: boolean };
    if (retriedResult?.isError === true) {
      throw new Error("driveReceipts: the retried mcp check call was still rejected after the gate served the handles");
    }

    const definition = await mcp.request("tools/call", { name: "definition", arguments: { root, handle: "e_harbor-office" } });
    const definitionResult = definition.result as { content: { text: string }[]; isError?: boolean };
    if (definitionResult?.isError === true) {
      throw new Error("driveReceipts: the proactive mcp definition call failed");
    }

    const exit = await mcp.end();
    if (exit !== 0) throw new Error(`driveReceipts: mcp server exited ${String(exit)} on stdin EOF`);
  } catch (error) {
    await mcp.end().catch(() => undefined);
    throw error;
  }
}

function receiptsFile(root: string, channel: "lsp" | "mcp"): string {
  return join(root, ".renown", "receipts", `${channel}.jsonl`);
}

function readReceiptLines(root: string, channel: "lsp" | "mcp"): string[] {
  const file = receiptsFile(root, channel);
  if (!existsSync(file)) return [];
  return readFileSync(file, "utf8")
    .split("\n")
    .filter((line) => line.trim() !== "");
}

export async function driveReceipts(staged: StagedCorpus): Promise<{ lsp: number; mcp: number }> {
  const env: Record<string, string | undefined> = { ...process.env, SOVERAIN_HOME: staged.home };
  await driveLspLeg(staged.root, env);
  await driveMcpLeg(staged.root, env);

  const lspLines = readReceiptLines(staged.root, "lsp");
  const mcpLines = readReceiptLines(staged.root, "mcp");
  const lsp = lspLines.filter((line) => validateReceiptLineStrict(line).ok).length;
  const mcp = mcpLines.filter((line) => validateReceiptLineStrict(line).ok).length;
  return { lsp, mcp };
}

// ─── §1.5 validateReceiptLineStrict — the r3 §5.2 writer-strictness profile ─

const RAG_NAME_PATTERN = /^[a-z]+(?:[-_](?:[a-z]+|[0-9]+))*$/;
const SERVED_AT_PATTERN = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,3})?Z$/;
const CONTEXT_SHA_PATTERN = /^[0-9a-f]{64}$/;
const DEF_VERSION_PATTERN = /^def-v[1-9][0-9]*$/;
const RECEIPT_FIELDS = ["schema", "servedAt", "channel", "writer", "handle", "defVersion", "contextSha256", "document", "span"] as const;

export function validateReceiptLineStrict(line: string): { ok: true } | { ok: false; reason: string } {
  let parsed: unknown;
  try {
    parsed = JSON.parse(line);
  } catch {
    return { ok: false, reason: "line is not valid JSON" };
  }
  if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)) {
    return { ok: false, reason: "line is not a JSON object" };
  }
  const record = parsed as Record<string, unknown>;

  const unknownFields = Object.keys(record).filter((key) => !(RECEIPT_FIELDS as readonly string[]).includes(key));
  if (unknownFields.length > 0) return { ok: false, reason: `unknown field(s): ${unknownFields.join(", ")}` };
  const missingFields = RECEIPT_FIELDS.filter((key) => !(key in record));
  if (missingFields.length > 0) return { ok: false, reason: `missing field(s): ${missingFields.join(", ")}` };

  if (record["schema"] !== "renown-receipt/1") return { ok: false, reason: 'schema must be "renown-receipt/1"' };
  if (typeof record["servedAt"] !== "string" || !SERVED_AT_PATTERN.test(record["servedAt"])) {
    return { ok: false, reason: "servedAt is not ISO-8601 UTC" };
  }
  if (record["channel"] !== "lsp" && record["channel"] !== "mcp") return { ok: false, reason: 'channel must be "lsp" or "mcp"' };
  if (typeof record["writer"] !== "string" || record["writer"].length === 0) {
    return { ok: false, reason: "writer must be a non-empty string" };
  }
  if (typeof record["handle"] !== "string" || !RAG_NAME_PATTERN.test(record["handle"])) {
    return { ok: false, reason: "handle is not a grammar-valid rag name" };
  }
  if (typeof record["defVersion"] !== "string" || !DEF_VERSION_PATTERN.test(record["defVersion"])) {
    return { ok: false, reason: "defVersion is not a valid def-vN atom" };
  }
  if (typeof record["contextSha256"] !== "string" || !CONTEXT_SHA_PATTERN.test(record["contextSha256"])) {
    return { ok: false, reason: "contextSha256 is not 64-char lowercase hex" };
  }
  if (record["document"] !== null && typeof record["document"] !== "string") {
    return { ok: false, reason: "document must be a string or null" };
  }
  const span = record["span"];
  if (span !== null) {
    if (typeof span !== "object" || Array.isArray(span)) return { ok: false, reason: "span must be an object or null" };
    const spanRecord = span as Record<string, unknown>;
    const spanKeys = Object.keys(spanRecord).sort().join(",");
    if (spanKeys !== "endByte,startByte") return { ok: false, reason: "span must have exactly startByte and endByte" };
    if (typeof spanRecord["startByte"] !== "number" || typeof spanRecord["endByte"] !== "number") {
      return { ok: false, reason: "span.startByte/endByte must be numbers" };
    }
  }
  return { ok: true };
}

// ─── CLI mode (for checkpoints/renown-demo.sh) ────────────────────────────

async function mainCli(): Promise<void> {
  const argv = process.argv.slice(2);
  try {
    if (argv.length === 1 && argv[0] === "stage") {
      const staged = await stageCorpus();
      process.stdout.write(`${JSON.stringify({ root: staged.root, home: staged.home })}\n`);
      return;
    }
    if (argv.length === 3 && argv[0] === "drive" && argv[1] !== undefined && argv[2] !== undefined) {
      const staged: StagedCorpus = { root: argv[1], home: argv[2], commits: { stage1: "", stage2: "" } };
      const counts = await driveReceipts(staged);
      process.stdout.write(`${JSON.stringify(counts)}\n`);
      return;
    }
  } catch (error) {
    process.stderr.write(`harness: ${error instanceof Error ? error.message : String(error)}\n`);
    process.exit(1);
  }
  process.stderr.write("usage: harness.ts stage | harness.ts drive <root> <home>\n");
  process.exit(2);
}

if (import.meta.main) {
  await mainCli();
}
