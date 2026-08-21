/**
 * `@soverain/renown-mcp` — the agent-facing definition service (MCP).
 *
 * Contract: specs/contracts/r3-interfaces.rn §3.1–§3.2 — a hand-rolled
 * newline-delimited JSON-RPC 2.0 subset over stdio (no SDK, no transport
 * library): one LF-terminated JSON message per line, stdout carries protocol
 * lines only (§0.2), logs go to stderr. `MCP_PROTOCOL_VERSION` is always
 * counter-offered by `initialize`; `notifications/initialized` is accepted
 * silently; `ping` answers `{}` at any time, including before `initialize`;
 * any other request before `initialize` completes is `-32002`. The dispatch
 * table (§3.1.4): parse failure `-32700` (id null), a JSON value that is not a
 * single request/notification object (arrays included) `-32600` (id null,
 * or the given id when the object carries one but no `method`), unknown
 * request method `-32601`, unknown notification ignored silently,
 * `tools/call` with an unknown name or arktype-invalid arguments `-32602`,
 * handler exceptions `-32603` with the process staying up. `tools/list`
 * answers the registered tools sorted by name with draft-07-style schemas;
 * tool results are one JSON-envelope text block, with `isError: true` and the
 * uniform `{ ok: false, schema, errors }` shape on tool-level failure — tool
 * errors are results, protocol errors are JSON-RPC errors (§3.1.6).
 *
 * The deterministic tools (§3.1.7 plus the Renown 1.1 additions) are
 * in-process library calls only —
 * no subprocess: `check`/`compile` run the M1/M2 parse-validate pipeline
 * against `loadRegistryEnvironment`; `ast` is `astDocument` verbatim, its
 * document id derived exactly as the router's `ast` CLI derives it (r1
 * §2.2's `relative(realpathSync(root), resolve(root, path))`) so the
 * conformance suite's byte cross-check against the frozen router holds; the
 * Exact and scope `query` results are the frozen m2 §2.5 `--json`
 * object verbatim; family queries use their additive Renown 1.1 envelope.
 *
 * The §3.1.9 composition seam: `createMcpServer` accepts an optional
 * `ServeGate` (applied before `check`/`compile` execute) and `extraTools`;
 * `handleMessage(server, line)` is the pure(-ish) per-line entry point both
 * the stdio loop below and the conformance suites drive directly. Self-start
 * (`import.meta.main`) lazily imports `./identity-tools.js` through a
 * computed specifier (never a literal in the `import()` call — mirrors the
 * router's §2.1.2 seam so `tsc -b` never has to resolve a not-yet-installed
 * module) to compose the full gated server once task 6 lands;
 * absent that module, it falls back to the four-tool, gate-less server here.
 */
import { realpathSync } from "node:fs";
import { join, relative, resolve as resolvePath, sep } from "node:path";
import { createInterface } from "node:readline";
import { type, type Type } from "arktype";

import {
  BASE_FAMILY_ALGORITHM,
  RENOWN_SUPPORTED_GRAMMAR_VERSIONS,
  markdownProfile,
  parseDocument,
  profileForPath,
  textProfile,
  validateGraph,
  type DocumentId,
  type GraphViolation,
  type HostProfile,
  type RenownDiagnostic,
} from "@soverain/renown-core";

import {
  astDocument,
  checkDeclarations,
  compileWithMap,
  loadRegistryEnvironment,
  openIndex,
  parseSelector,
  queryFamily,
  queryScope,
  queryWritten,
  type DocumentParser,
  type IndexHandle,
  type RxIssue,
} from "@soverain/renown-index";

// ─── §3.1.2: the protocol version pin ────────────────────────────────────────

export const MCP_PROTOCOL_VERSION = "2025-06-18";

// ─── §4: the RM error class (m1 §0 style) ────────────────────────────────────

export type RmCode = "RM001" | "RM002" | "RM003" | "RM004" | "RM005" | "RM006";

export class RenownMcpError extends Error {
  readonly code: RmCode;
  constructor(code: RmCode, message: string) {
    super(message);
    this.name = "RenownMcpError";
    this.code = code;
  }
}

// ─── §3.1.9: the composition seam's public types ─────────────────────────────

export interface McpTextContent {
  readonly type: "text";
  readonly text: string;
}

export interface ToolCallResult {
  readonly content: readonly McpTextContent[];
  readonly isError?: true;
}

/** The gate's verdict: pass the call through, or hand back the whole tool result (§3.1.9, §3.3.2). */
export type GateOutcome = { readonly ok: true } | { readonly ok: false; readonly result: ToolCallResult };

export interface McpClientInfo {
  readonly name: string;
  readonly version?: string;
}

/** Per-process session state (§3.2): in-process only, one per server. */
export interface McpSessionState {
  initialized: boolean;
  clientInfo: McpClientInfo | null;
}

export interface ServeGate {
  intercept(tool: "check" | "compile", input: unknown, session: McpSessionState): Promise<GateOutcome>;
}

export interface ToolJsonSchemaProperty {
  readonly type: "string" | "boolean" | "object";
  readonly enum?: readonly string[];
}

export interface ToolInputSchema {
  readonly type: "object";
  readonly properties: Readonly<Record<string, ToolJsonSchemaProperty>>;
  readonly required: readonly string[];
  readonly additionalProperties: false;
}

export interface McpServerState {
  readonly env: Readonly<Record<string, string | undefined>>;
}

export interface ToolContext {
  readonly state: McpServerState;
  readonly session: McpSessionState;
  readonly gate?: ServeGate | undefined;
}

export interface ToolDef {
  readonly name: string;
  readonly description: string;
  readonly inputSchema: ToolInputSchema;
  readonly schema: Type<Record<string, unknown>>;
  execute(input: Record<string, unknown>, ctx: ToolContext): Promise<ToolCallResult>;
}

export interface McpServer {
  readonly state: McpServerState;
  readonly gate?: ServeGate | undefined;
  readonly tools: ReadonlyMap<string, ToolDef>;
  readonly toolList: readonly { name: string; description: string; inputSchema: ToolInputSchema }[];
  readonly session: McpSessionState;
}

export interface McpServerOptions {
  readonly state: McpServerState;
  readonly gate?: ServeGate | undefined;
  readonly extraTools?: readonly ToolDef[] | undefined;
}

// ─── Small shared helpers ────────────────────────────────────────────────────

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/** RM001: an outbound message may never embed a newline (§3.1.9's framing law, our side). */
function frame(payload: unknown): string {
  const text = JSON.stringify(payload);
  if (text.includes("\n")) throw new RenownMcpError("RM001", "outbound message would embed a newline");
  return text;
}

function textResult(payload: unknown, isError?: true): ToolCallResult {
  const content: readonly McpTextContent[] = [{ type: "text", text: frame(payload) }];
  return isError === true ? { content, isError: true } : { content };
}

function uniformFailure(schema: string, errors: readonly { readonly code: string; readonly message: string }[]): ToolCallResult {
  return textResult({ ok: false, schema, errors }, true);
}

/** §3.1.7's "no index" / environment-unavailable path: wrap RxIssues as RM005. */
function rm005(schema: string, issues: readonly RxIssue[]): ToolCallResult {
  return uniformFailure(
    schema,
    issues.map((issue) => ({ code: "RM005", message: `${issue.path}: ${issue.message}` })),
  );
}

// ─── §3.1.7's shared profile-resolution rule (markdown/text only — the code-host ──
// profile family is a recorded v1 fence, this package does not depend on
// renown-profiles-code): explicit `profile` wins, else `profileForPath` when a
// `path` is given, else markdown.

const NATIVE_PROFILES: Readonly<Record<"markdown" | "text", HostProfile>> = {
  markdown: markdownProfile,
  text: textProfile,
};

function resolveProfile(path: string | undefined, requested: "markdown" | "text" | undefined): HostProfile {
  if (requested !== undefined) return NATIVE_PROFILES[requested];
  if (path !== undefined) {
    const native = profileForPath(path);
    if (native !== null) return native;
  }
  return markdownProfile;
}

function nativeParser(profile: HostProfile): DocumentParser {
  return {
    profileName: profile.name,
    parse: (source: string, documentId: DocumentId) => parseDocument(source, { documentId, profile }),
  };
}

// ─── deterministic and additive capability tools (§3.1.7) ───────────────────

const TEXT_PATH_PROFILE_PROPERTIES: Readonly<Record<string, ToolJsonSchemaProperty>> = {
  root: { type: "string" },
  text: { type: "string" },
  path: { type: "string" },
  profile: { type: "string", enum: ["markdown", "text"] },
};

const CHECK_SCHEMA = "renown-mcp-check/1";
const COMPILE_SCHEMA = "renown-mcp-compile/1";
const AST_SCHEMA = "renown-ast/1";
const QUERY_SCHEMA = "renown-query/1";
const CAPABILITIES_SCHEMA = "renown-capabilities/1";

const CHECK_INPUT = type({
  "+": "reject",
  root: "string",
  text: "string",
  "path?": "string",
  "profile?": "'markdown'|'text'",
});

const COMPILE_INPUT = type({
  "+": "reject",
  root: "string",
  text: "string",
  "path?": "string",
  "profile?": "'markdown'|'text'",
  "map?": "boolean",
});

const AST_INPUT = type({
  "+": "reject",
  root: "string",
  text: "string",
  "path?": "string",
  "profile?": "'markdown'|'text'",
});

const QUERY_INPUT = type({
  "+": "reject",
  root: "string",
  "db?": "string",
  mode: "'written'|'scope'|'family'",
  selector: "string",
});

const CAPABILITIES_INPUT = type({ "+": "reject" });

interface CheckLikeInput {
  readonly root: string;
  readonly text: string;
  readonly path?: string;
  readonly profile?: "markdown" | "text";
}

interface CompileInput extends CheckLikeInput {
  readonly map?: boolean;
}

interface QueryInput {
  readonly root: string;
  readonly db?: string;
  readonly mode: "written" | "scope" | "family";
  readonly selector: string;
}

async function executeCheck(rawInput: Record<string, unknown>, ctx: ToolContext): Promise<ToolCallResult> {
  const input = rawInput as unknown as CheckLikeInput;
  if (ctx.gate !== undefined) {
    const outcome = await ctx.gate.intercept("check", input, ctx.session);
    if (!outcome.ok) return outcome.result;
  }

  const environmentOutcome = loadRegistryEnvironment(input.root, ctx.state.env);
  if (!environmentOutcome.ok) return rm005(CHECK_SCHEMA, environmentOutcome.errors);

  const profile = resolveProfile(input.path, input.profile);
  const path = input.path ?? "";
  const documentId = path as DocumentId;
  const parsed = parseDocument(input.text, { documentId, profile });
  if (!parsed.ok) {
    return textResult({ ok: false, schema: CHECK_SCHEMA, path, profile: profile.name, diagnostics: parsed.diagnostics });
  }

  const violations = validateGraph(parsed.graph);
  if (violations.length > 0) {
    const diagnostics = violations.map((violation: GraphViolation) => ({
      code: "RN102" as const,
      severity: "error" as const,
      message: `${violation.invariant}: ${violation.message}`,
      span: null,
    }));
    return textResult({ ok: false, schema: CHECK_SCHEMA, path, profile: profile.name, diagnostics });
  }

  const diagnostics = checkDeclarations(parsed.graph, environmentOutcome.environment);
  return textResult({ ok: diagnostics.length === 0, schema: CHECK_SCHEMA, path, profile: profile.name, diagnostics });
}

async function executeCompile(rawInput: Record<string, unknown>, ctx: ToolContext): Promise<ToolCallResult> {
  const input = rawInput as unknown as CompileInput;
  if (ctx.gate !== undefined) {
    const outcome = await ctx.gate.intercept("compile", input, ctx.session);
    if (!outcome.ok) return outcome.result;
  }

  const profile = resolveProfile(input.path, input.profile);
  const path = input.path ?? "";
  const outcome = compileWithMap(input.text, path, nativeParser(profile));
  if (!outcome.ok) {
    return uniformFailure(
      COMPILE_SCHEMA,
      outcome.diagnostics.map((diagnostic: RenownDiagnostic) => ({ code: diagnostic.code, message: diagnostic.message })),
    );
  }

  return textResult({
    ok: true,
    schema: COMPILE_SCHEMA,
    output: outcome.output,
    map: input.map === true ? outcome.map : null,
  });
}

/** §3.1.7: the document id is derived exactly as the router's `ast` CLI derives it. */
function routerDocumentId(root: string, path: string): string {
  const absoluteFile = resolvePath(join(root, path));
  const rootReal = realpathSync(root);
  return relative(rootReal, absoluteFile).split(sep).join("/");
}

async function executeAst(rawInput: Record<string, unknown>, ctx: ToolContext): Promise<ToolCallResult> {
  const input = rawInput as unknown as CheckLikeInput;

  let rootReal: string;
  try {
    rootReal = realpathSync(input.root);
  } catch (error) {
    return rm005(AST_SCHEMA, [{ code: "RX003", path: input.root, message: messageOf(error) }]);
  }

  const environmentOutcome = loadRegistryEnvironment(rootReal, ctx.state.env);
  if (!environmentOutcome.ok) return rm005(AST_SCHEMA, environmentOutcome.errors);

  const profile = resolveProfile(input.path, input.profile);
  const documentId = input.path === undefined ? "" : routerDocumentId(input.root, input.path);
  const outcome = astDocument(input.text, documentId, nativeParser(profile), environmentOutcome.environment);
  if (!outcome.ok) {
    return textResult({ ok: false, schema: AST_SCHEMA, diagnostics: outcome.diagnostics });
  }
  return textResult(outcome.envelope);
}

/** §2.5 (m2-interfaces), reproduced verbatim: the corpus line of the query envelope. */
function corpusCounts(handle: IndexHandle, corpusRoot: string): { readonly documents: number; readonly failed: number } {
  const row = handle.db
    .prepare(
      "SELECT COUNT(*) AS documents, " +
        "COUNT(CASE WHEN d.status = 'failed' THEN 1 END) AS failed " +
        "FROM documents d JOIN corpora c ON c.corpus_id = d.corpus_id WHERE c.root = ?",
    )
    .get(corpusRoot);
  if (row === undefined) return { documents: 0, failed: 0 };
  return { documents: Number(row["documents"]), failed: Number(row["failed"]) };
}

async function executeQuery(rawInput: Record<string, unknown>, ctx: ToolContext): Promise<ToolCallResult> {
  const input = rawInput as unknown as QueryInput;

  let handle: IndexHandle;
  try {
    handle = openIndex(input.db === undefined ? { env: ctx.state.env } : { db: input.db, env: ctx.state.env });
  } catch (error) {
    return rm005(QUERY_SCHEMA, [{ code: "RX002", path: input.db ?? input.root, message: messageOf(error) }]);
  }

  try {
    let rootReal: string;
    try {
      rootReal = realpathSync(input.root);
    } catch (error) {
      return rm005(QUERY_SCHEMA, [{ code: "RX003", path: input.root, message: messageOf(error) }]);
    }

    if (input.mode === "family") {
      const outcome = queryFamily(handle, rootReal, input.selector);
      if (!outcome.ok) return rm005(QUERY_SCHEMA, outcome.errors);
      return textResult({ ok: true, ...outcome.family, corpus: corpusCounts(handle, rootReal) });
    }

    const selectorOutcome = parseSelector(input.selector, { mode: "exact" });
    if (!selectorOutcome.ok) return rm005(QUERY_SCHEMA, selectorOutcome.errors);

    const outcome =
      input.mode === "written"
        ? queryWritten(handle, rootReal, selectorOutcome.selector)
        : queryScope(handle, rootReal, selectorOutcome.selector);
    if (!outcome.ok) return rm005(QUERY_SCHEMA, outcome.errors);

    const corpus = corpusCounts(handle, rootReal);
    return textResult({ ok: true, kind: input.mode, matches: outcome.matches, coverage: outcome.coverage, corpus });
  } finally {
    handle.close();
  }
}

async function executeCapabilities(): Promise<ToolCallResult> {
  return textResult({
    ok: true,
    schema: CAPABILITIES_SCHEMA,
    grammarVersions: RENOWN_SUPPORTED_GRAMMAR_VERSIONS,
    familyAlgorithm: BASE_FAMILY_ALGORITHM,
    familyQuery: true,
  });
}

const AST_TOOL: ToolDef = {
  name: "ast",
  description: "Parse a renown document and return the frozen renown-ast/1 occurrence-graph envelope verbatim.",
  inputSchema: {
    type: "object",
    properties: TEXT_PATH_PROFILE_PROPERTIES,
    required: ["root", "text"],
    additionalProperties: false,
  },
  schema: AST_INPUT as unknown as Type<Record<string, unknown>>,
  execute: executeAst,
};

const CHECK_TOOL: ToolDef = {
  name: "check",
  description:
    "Parse and validate renown text against the corpus registry; returns renown-mcp-check/1 diagnostics. " +
    "Serve-gated: the first session use of an unserved resolvable handle is rejected with renown-mcp-serve/1, " +
    "which carries the definitions.",
  inputSchema: {
    type: "object",
    properties: TEXT_PATH_PROFILE_PROPERTIES,
    required: ["root", "text"],
    additionalProperties: false,
  },
  schema: CHECK_INPUT as unknown as Type<Record<string, unknown>>,
  execute: executeCheck,
};

const COMPILE_TOOL: ToolDef = {
  name: "compile",
  description:
    "Compile renown text to its host document; returns renown-mcp-compile/1 with an optional line map. Serve-gated like check.",
  inputSchema: {
    type: "object",
    properties: { ...TEXT_PATH_PROFILE_PROPERTIES, map: { type: "boolean" } },
    required: ["root", "text"],
    additionalProperties: false,
  },
  schema: COMPILE_INPUT as unknown as Type<Record<string, unknown>>,
  execute: executeCompile,
};

const QUERY_TOOL: ToolDef = {
  name: "query",
  description: "Query the corpus index in written, scope, or additive family mode.",
  inputSchema: {
    type: "object",
    properties: {
      root: { type: "string" },
      db: { type: "string" },
      mode: { type: "string", enum: ["written", "scope", "family"] },
      selector: { type: "string" },
    },
    required: ["root", "mode", "selector"],
    additionalProperties: false,
  },
  schema: QUERY_INPUT as unknown as Type<Record<string, unknown>>,
  execute: executeQuery,
};

const CAPABILITIES_TOOL: ToolDef = {
  name: "capabilities",
  description: "Report supported Renown document grammars and family-projection capabilities.",
  inputSchema: {
    type: "object",
    properties: {},
    required: [],
    additionalProperties: false,
  },
  schema: CAPABILITIES_INPUT as unknown as Type<Record<string, unknown>>,
  execute: executeCapabilities,
};

const BASE_TOOLS: readonly ToolDef[] = [AST_TOOL, CAPABILITIES_TOOL, CHECK_TOOL, COMPILE_TOOL, QUERY_TOOL];

// ─── §3.1.9: the composition seam ─────────────────────────────────────────────

export function createMcpServer(options: McpServerOptions): McpServer {
  const tools = new Map<string, ToolDef>();
  for (const tool of BASE_TOOLS) tools.set(tool.name, tool);
  for (const tool of options.extraTools ?? []) tools.set(tool.name, tool);

  const toolList = [...tools.values()]
    .sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0))
    .map((tool) => ({ name: tool.name, description: tool.description, inputSchema: tool.inputSchema }));

  return {
    state: options.state,
    gate: options.gate,
    tools,
    toolList,
    session: { initialized: false, clientInfo: null },
  };
}

// ─── §3.1.3/.4: lifecycle + the pinned dispatch table ────────────────────────

interface JsonRpcErrorBody {
  readonly code: number;
  readonly message: string;
}

async function dispatchToolsCall(
  server: McpServer,
  params: unknown,
): Promise<{ readonly result: ToolCallResult } | { readonly error: JsonRpcErrorBody }> {
  const name = isPlainObject(params) && typeof params["name"] === "string" ? params["name"] : undefined;
  const tool = name === undefined ? undefined : server.tools.get(name);
  if (tool === undefined) return { error: { code: -32602, message: "Invalid params" } };

  const rawArgs = isPlainObject(params) ? params["arguments"] : undefined;
  const validated = tool.schema(rawArgs);
  if (validated instanceof type.errors) return { error: { code: -32602, message: "Invalid params" } };

  const result = await tool.execute(validated as Record<string, unknown>, {
    state: server.state,
    session: server.session,
    gate: server.gate,
  });
  return { result };
}

/**
 * §3.1.9's pure(-ish) per-line entry point: parses one NDJSON line, applies
 * the §3.1.3/.4 lifecycle and dispatch table, and returns the single response
 * line (no trailing `\n`) or `null` for a notification/silently-ignored
 * message. Never throws for hostile input — the whole method body after
 * framing/shape validation runs under one try/catch so a handler exception
 * surfaces as `-32603` rather than a crash (§3.1.8).
 */
export async function handleMessage(server: McpServer, line: string): Promise<string | null> {
  let parsed: unknown;
  try {
    parsed = JSON.parse(line);
  } catch {
    return frame({ jsonrpc: "2.0", id: null, error: { code: -32700, message: "Parse error" } });
  }

  if (!isPlainObject(parsed)) {
    return frame({ jsonrpc: "2.0", id: null, error: { code: -32600, message: "Invalid Request" } });
  }

  const hasId = Object.prototype.hasOwnProperty.call(parsed, "id");
  const id = hasId ? (parsed["id"] as string | number | null) : null;

  if (typeof parsed["method"] !== "string") {
    return frame({ jsonrpc: "2.0", id, error: { code: -32600, message: "Invalid Request" } });
  }
  const method = parsed["method"];
  const params = parsed["params"];

  try {
    if (method === "ping") {
      return hasId ? frame({ jsonrpc: "2.0", id, result: {} }) : null;
    }

    if (method === "initialize") {
      server.session.initialized = true;
      const clientInfo = isPlainObject(params) && isPlainObject(params["clientInfo"]) ? params["clientInfo"] : null;
      server.session.clientInfo = clientInfo as McpClientInfo | null;
      if (!hasId) return null;
      return frame({
        jsonrpc: "2.0",
        id,
        result: {
          protocolVersion: MCP_PROTOCOL_VERSION,
          capabilities: { tools: {} },
          serverInfo: { name: "renown-mcp", version: "0.1.0" },
        },
      });
    }

    // Every other notification — known (`notifications/initialized`) or not —
    // is accepted/ignored silently: no id, no response (§3.1.3/.4).
    if (!hasId) return null;

    if (!server.session.initialized) {
      return frame({ jsonrpc: "2.0", id, error: { code: -32002, message: "server not initialized" } });
    }

    if (method === "tools/list") {
      return frame({ jsonrpc: "2.0", id, result: { tools: server.toolList } });
    }

    if (method === "tools/call") {
      const outcome = await dispatchToolsCall(server, params);
      return "error" in outcome
        ? frame({ jsonrpc: "2.0", id, error: outcome.error })
        : frame({ jsonrpc: "2.0", id, result: outcome.result });
    }

    return frame({ jsonrpc: "2.0", id, error: { code: -32601, message: "Method not found" } });
  } catch {
    return frame({ jsonrpc: "2.0", id, error: { code: -32603, message: "Internal error" } });
  }
}

// ─── Self-start: stdio lifecycle (§0.2) ──────────────────────────────────────

async function serveStdio(server: McpServer): Promise<void> {
  const rl = createInterface({ input: process.stdin, crlfDelay: Infinity });
  for await (const line of rl) {
    const response = await handleMessage(server, line);
    if (response !== null) process.stdout.write(`${response}\n`);
  }
}

/**
 * Lazy composition (§3.1.9, §3.3): `./identity-tools.js` is resolved through a
 * computed specifier — never a literal in the `import()` call — so `tsc -b`
 * never has to resolve a module that does not exist yet (mirrors the router's
 * §2.1.2 seam). Its expected surface, once task 6 lands: `createIdentityExtension(state)
 * => { gate: ServeGate; tools: readonly ToolDef[] }`. Absent (or failing to
 * load) it, self-start falls back cleanly to the four-tool, gate-less server.
 */
async function bootServer(): Promise<McpServer> {
  const state: McpServerState = { env: process.env };
  const specifier = "./identity-tools.js";
  try {
    const mod = (await import(specifier)) as {
      createIdentityExtension?: (state: McpServerState) => { gate: ServeGate; tools: readonly ToolDef[] };
    };
    if (typeof mod.createIdentityExtension === "function") {
      const extension = mod.createIdentityExtension(state);
      return createMcpServer({ state, gate: extension.gate, extraTools: extension.tools });
    }
  } catch {
    // `./identity-tools.js` is not installed yet (this task merges before
    // task 6) or failed to load: fall back to the four-tool, gate-less server.
  }
  return createMcpServer({ state });
}

if (import.meta.main) {
  const extraArgv = process.argv.slice(2);
  if (extraArgv.length > 0) {
    process.stderr.write("usage: renown-mcp server.ts takes no arguments (stdio only)\n");
    process.exit(2);
  } else {
    const server = await bootServer();
    await serveStdio(server);
    process.exit(0);
  }
}
