/**
 * `@soverain/renown-mcp` — serve-before-accept and the three identity tools.
 *
 * Contract: specs/contracts/r3-interfaces.md §3.3 (definition resolution,
 * §1.3.2 restated structurally: lock-active version else card-active; frozen
 * or card-less → unresolvable; the serve gate implementing §3.1.9's
 * `ServeGate`; `renown-mcp-serve/1`; the `definition`/`entities`/`judge`
 * tools), §0.6 (the router subprocess seam — declared structurally here too,
 * no cross-import from `renown-lsp`: the `DocumentParser` precedent), r2 §2.7
 * (the `renown-receipt/1` shape, arktype-validated pre-write here with
 * writer strictness).
 *
 * `createIdentityExtension(state)` is the seam `server.ts`'s self-start
 * lazily imports: it returns the gate plus the three tools, closing over one
 * `served` set for the lifetime of the calling process (§3.2: in-process
 * only, one per server — a fresh process starts unserved).
 */
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { appendFileSync, mkdirSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { type, type Type } from "arktype";

import {
  markdownProfile,
  occurrenceLexeme,
  parseDocument,
  profileForPath,
  isRagNameForVersion,
  textProfile,
  type DocumentId,
  type HostProfile,
  type RagName,
} from "@soverain/renown-core";
import { loadRegistryEnvironment, type RegistryEnvironment } from "@soverain/renown-index";
import { readCard, readLockFile } from "@soverain/renown-identity";

import {
  RenownMcpError,
  type GateOutcome,
  type McpClientInfo,
  type McpServerState,
  type McpSessionState,
  type ServeGate,
  type ToolCallResult,
  type ToolContext,
  type ToolDef,
  type ToolInputSchema,
  type ToolJsonSchemaProperty,
} from "./server.js";

// ─── §0.6 the router subprocess seam (this package's only spawn site) ────────

export interface RouterResult {
  readonly exitCode: number;
  readonly stdout: string;
  readonly stderr: string;
}

/**
 * The ROOT export resolves to `src/index.ts` under bun, `dist/index.js` under
 * node — both exactly one level below the package dir (§0.6 pin).
 */
export function routerEntry(): string {
  const require = createRequire(import.meta.url);
  const packageDir = dirname(dirname(require.resolve("@soverain/renown-index")));
  return typeof process.versions.bun === "string" ? join(packageDir, "src", "cli.ts") : join(packageDir, "dist", "cli.js");
}

export function runRouter(args: readonly string[], env: Readonly<Record<string, string | undefined>>): Promise<RouterResult> {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [routerEntry(), ...args], { stdio: ["ignore", "pipe", "pipe"], env });
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (chunk: Buffer) => {
      stdout += chunk.toString("utf8");
    });
    child.stderr.on("data", (chunk: Buffer) => {
      stderr += chunk.toString("utf8");
    });
    child.once("error", (error) => reject(error));
    child.once("close", (code) => resolve({ exitCode: code ?? 0, stdout, stderr }));
  });
}

// ─── small shared helpers (declared locally — `server.ts`'s equivalents are private) ──

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function textResult(payload: unknown, isError?: true): ToolCallResult {
  const content = [{ type: "text" as const, text: JSON.stringify(payload) }];
  return isError === true ? { content, isError: true } : { content };
}

function uniformFailure(schema: string, errors: readonly { readonly code: string; readonly message: string }[]): ToolCallResult {
  return textResult({ ok: false, schema, errors }, true);
}

function sha256Hex(text: string): string {
  return createHash("sha256").update(text, "utf8").digest("hex");
}

/** Recursively sorts object keys so the encoding is canonical at every level (r2 §2.1/§2.7 precedent). */
function canonicalize(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonicalize);
  if (value !== null && typeof value === "object") {
    const sorted: Record<string, unknown> = {};
    for (const key of Object.keys(value as Record<string, unknown>).sort()) {
      sorted[key] = canonicalize((value as Record<string, unknown>)[key]);
    }
    return sorted;
  }
  return value;
}

// ─── r2 §2.7's `renown-receipt/1`, declared structurally here (writer strictness) ──

const ISO_UTC_PATTERN = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,3})?Z$/;
const SHA256_HEX_PATTERN = /^[0-9a-f]{64}$/;

const isoUtcSchema = type("string").narrow(
  (value, ctx) => ISO_UTC_PATTERN.test(value) || ctx.reject({ expected: "an ISO-8601 UTC timestamp", actual: value }),
);
const sha256HexSchema = type("string").narrow(
  (value, ctx) => SHA256_HEX_PATTERN.test(value) || ctx.reject({ expected: "a lowercase-hex-64 sha256", actual: value }),
);
const receiptHandleSchema = type("string").narrow(
  (value, ctx) =>
    isRagNameForVersion(value, "renown/1.1") ||
    ctx.reject({ expected: "a Renown 1.1 rag name", actual: value }),
);
const receiptSpanSchema = type({ "+": "reject", startByte: "number", endByte: "number" });

const RECEIPT_SCHEMA = type({
  "+": "reject",
  schema: "'renown-receipt/1'",
  servedAt: isoUtcSchema,
  channel: "'mcp'",
  writer: "string",
  handle: receiptHandleSchema,
  defVersion: "string",
  contextSha256: sha256HexSchema,
  document: "string | null",
  span: receiptSpanSchema.or(type("null")),
});

interface ReceiptRecord {
  readonly schema: "renown-receipt/1";
  readonly servedAt: string;
  readonly channel: "mcp";
  readonly writer: string;
  readonly handle: string;
  readonly defVersion: string;
  readonly contextSha256: string;
  readonly document: string | null;
  readonly span: { readonly startByte: number; readonly endByte: number } | null;
}

/** One JSONL line per receipt, canonical sorted-keys bytes, arktype-validated before the append (§2.7, RM006 on a bug). */
function appendReceipt(root: string, receipt: ReceiptRecord): void {
  const validated = RECEIPT_SCHEMA(receipt);
  if (validated instanceof type.errors) {
    throw new RenownMcpError("RM006", `receipt failed pre-write validation: ${validated.summary}`);
  }
  const dir = join(root, ".renown", "receipts");
  mkdirSync(dir, { recursive: true });
  appendFileSync(join(dir, "mcp.jsonl"), `${JSON.stringify(canonicalize(receipt))}\n`, "utf8");
}

function writerOf(clientInfo: McpClientInfo | null): string {
  return `mcp:${clientInfo?.name ?? "unknown"}`;
}

/** The byte span of `handle`'s first textual occurrence — UTF-8 offsets, not UTF-16 code units (r2 §2.7, §1.3.4 precedent). */
function firstOccurrenceSpan(text: string, handle: string): { readonly startByte: number; readonly endByte: number } | null {
  const charIndex = text.indexOf(handle);
  if (charIndex === -1) return null;
  const startByte = Buffer.byteLength(text.slice(0, charIndex), "utf8");
  return { startByte, endByte: startByte + Buffer.byteLength(handle, "utf8") };
}

// ─── §3.3.1 definition resolution (same rule as §1.3.2, declared structurally here) ──

interface ResolvedDefinition {
  readonly handle: string;
  readonly version: string;
  readonly card: string;
  readonly definition: string;
}

/** Lock-active version else card-active; frozen or card-less → `null` (unresolvable). */
function resolveDefinition(root: string, handle: RagName, environment: RegistryEnvironment): ResolvedDefinition | null {
  const declaredCard = environment.entities.get(handle)?.card ?? environment.propositions.get(handle)?.card ?? null;
  if (declaredCard === null) return null;

  let source: string;
  try {
    source = readFileSync(join(root, declaredCard), "utf8");
  } catch {
    return null;
  }

  const outcome = readCard(source, declaredCard, handle, environment);
  if (!outcome.ok || outcome.card.frozen) return null;

  const lockOutcome = readLockFile(root);
  const lockActiveAtom = lockOutcome !== null && lockOutcome.ok ? (lockOutcome.lock.handles[handle]?.activeVersion ?? null) : null;
  const version =
    lockActiveAtom !== null
      ? (outcome.card.versions.find((candidate) => candidate.atom === lockActiveAtom) ?? null)
      : (outcome.card.versions.find((candidate) => candidate.active) ?? null);
  if (version === null) return null;

  return { handle, version: version.atom, card: declaredCard, definition: version.text };
}

// ─── §3.3.2–.4 the serve gate ─────────────────────────────────────────────────

const NATIVE_PROFILES: Readonly<Record<"markdown" | "text", HostProfile>> = { markdown: markdownProfile, text: textProfile };

function resolveProfile(path: string | undefined, requested: "markdown" | "text" | undefined): HostProfile {
  if (requested !== undefined) return NATIVE_PROFILES[requested];
  if (path !== undefined) {
    const native = profileForPath(path);
    if (native !== null) return native;
  }
  return markdownProfile;
}

const SERVE_NOTE =
  "first use of a handle in a session must follow definition service (renown-implementation-plan §1.2.2); the definition(s) above are now served — retry the call";

interface GatedInput {
  readonly root: string;
  readonly text: string;
  readonly path?: string;
  readonly profile?: "markdown" | "text";
}

function servedKey(root: string, handle: string): string {
  return `${root}\u0000${handle}`;
}

async function serveGateIntercept(
  tool: "check" | "compile",
  rawInput: unknown,
  session: McpSessionState,
  env: Readonly<Record<string, string | undefined>>,
  served: Set<string>,
): Promise<GateOutcome> {
  const input = rawInput as GatedInput;

  const profile = resolveProfile(input.path, input.profile);
  const documentId = (input.path ?? "") as DocumentId;
  const parsed = parseDocument(input.text, { documentId, profile });
  // m2 fail-closed: a failed parse has no occurrences, so the gate passes through.
  if (!parsed.ok) return { ok: true };

  const environmentOutcome = loadRegistryEnvironment(input.root, env);
  if (!environmentOutcome.ok) return { ok: true };
  const environment = environmentOutcome.environment;

  const occurrenceNames = new Set<RagName>();
  for (const id of parsed.graph.ragIds) occurrenceNames.add(occurrenceLexeme(parsed.graph, id).name);

  const declaredHandles = [...occurrenceNames].filter(
    (name) => environment.entities.has(name) || environment.propositions.has(name),
  );

  const toServe: ResolvedDefinition[] = [];
  for (const handle of declaredHandles) {
    if (served.has(servedKey(input.root, handle))) continue;
    // Unresolvable handles never gate — nothing exists to serve.
    const resolved = resolveDefinition(input.root, handle, environment);
    if (resolved !== null) toServe.push(resolved);
  }
  if (toServe.length === 0) return { ok: true };

  toServe.sort((a, b) => (a.handle < b.handle ? -1 : a.handle > b.handle ? 1 : 0));

  const servedAt = new Date().toISOString();
  const writer = writerOf(session.clientInfo);
  const servedEntries = toServe.map((entry) => ({
    handle: entry.handle,
    version: entry.version,
    card: entry.card,
    definition: entry.definition,
    contextSha256: sha256Hex(entry.definition),
  }));

  for (const entry of servedEntries) {
    appendReceipt(input.root, {
      schema: "renown-receipt/1",
      servedAt,
      channel: "mcp",
      writer,
      handle: entry.handle,
      defVersion: entry.version,
      contextSha256: entry.contextSha256,
      document: input.path ?? null,
      span: input.path !== undefined ? firstOccurrenceSpan(input.text, entry.handle) : null,
    });
    served.add(servedKey(input.root, entry.handle));
  }

  return {
    ok: false,
    result: textResult(
      { ok: false, schema: "renown-mcp-serve/1", rejection: "serve-before-accept", tool, served: servedEntries, note: SERVE_NOTE },
      true,
    ),
  };
}

// ─── §3.3.5 `definition` — proactive serving ──────────────────────────────────

const DEFINITION_SCHEMA = "renown-mcp-definition/1";

const DEFINITION_INPUT = type({ "+": "reject", root: "string", handle: "string" });

function definitionTool(served: Set<string>): ToolDef {
  return {
    name: "definition",
    description: "Proactively serve a handle's active definition (renown-mcp-definition/1); the polite path before writing.",
    inputSchema: {
      type: "object",
      properties: { root: { type: "string" }, handle: { type: "string" } },
      required: ["root", "handle"],
      additionalProperties: false,
    },
    schema: DEFINITION_INPUT as unknown as Type<Record<string, unknown>>,
    execute: async (rawInput: Record<string, unknown>, ctx: ToolContext): Promise<ToolCallResult> => {
      const input = rawInput as unknown as { readonly root: string; readonly handle: string };
      const environmentOutcome = loadRegistryEnvironment(input.root, ctx.state.env);
      if (!environmentOutcome.ok) {
        return uniformFailure(
          DEFINITION_SCHEMA,
          environmentOutcome.errors.map((issue) => ({ code: "RM005", message: `${issue.path}: ${issue.message}` })),
        );
      }

      const resolved = resolveDefinition(input.root, input.handle as RagName, environmentOutcome.environment);
      if (resolved === null) {
        return uniformFailure(DEFINITION_SCHEMA, [
          { code: "RM005", message: `handle '${input.handle}' is unresolvable (card-less or frozen)` },
        ]);
      }

      const contextSha256 = sha256Hex(resolved.definition);
      appendReceipt(input.root, {
        schema: "renown-receipt/1",
        servedAt: new Date().toISOString(),
        channel: "mcp",
        writer: writerOf(ctx.session.clientInfo),
        handle: resolved.handle,
        defVersion: resolved.version,
        contextSha256,
        document: null,
        span: null,
      });
      served.add(servedKey(input.root, resolved.handle));

      return textResult({
        ok: true,
        schema: DEFINITION_SCHEMA,
        handle: resolved.handle,
        version: resolved.version,
        card: resolved.card,
        definition: resolved.definition,
        contextSha256,
        receiptRecorded: true,
      });
    },
  };
}

// ─── §3.3.6/.7 `entities` and `judge` — the §0.6 router seam ─────────────────

async function runRouterEnvelope(
  failureSchema: string,
  args: readonly string[],
  env: Readonly<Record<string, string | undefined>>,
): Promise<ToolCallResult> {
  let result: RouterResult;
  try {
    result = await runRouter(args, env);
  } catch (error) {
    return uniformFailure(failureSchema, [{ code: "RM004", message: messageOf(error) }]);
  }
  if (result.exitCode === 2) {
    return uniformFailure(failureSchema, [
      { code: "RM004", message: result.stderr.trim() === "" ? "router exited with a usage error" : result.stderr.trim() },
    ]);
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(result.stdout.trim());
  } catch {
    return uniformFailure(failureSchema, [{ code: "RM004", message: "router produced non-JSON stdout" }]);
  }
  // Exit 1 (findings, e.g. `entities audit`) still carries a valid envelope and is not `isError` — findings are results.
  return textResult(parsed);
}

const ENTITIES_SCHEMA = "renown-mcp-entities/1";

const ENTITIES_INPUT = type({
  "+": "reject",
  root: "string",
  action: "'list'|'report'|'audit'|'refresh'",
  "handle?": "string",
});

const ENTITIES_TOOL: ToolDef = {
  name: "entities",
  description: "List, report, audit, or refresh the corpus's identity cards via the frozen router seam (§0.6). No `scaffold`.",
  inputSchema: {
    type: "object",
    properties: {
      root: { type: "string" },
      action: { type: "string", enum: ["list", "report", "audit", "refresh"] },
      handle: { type: "string" },
    },
    required: ["root", "action"],
    additionalProperties: false,
  },
  schema: ENTITIES_INPUT as unknown as Type<Record<string, unknown>>,
  execute: async (rawInput: Record<string, unknown>, ctx: ToolContext): Promise<ToolCallResult> => {
    const input = rawInput as unknown as { readonly root: string; readonly action: string; readonly handle?: string };
    const args = [
      "entities",
      input.action,
      ...(input.handle !== undefined ? ["--handle", input.handle] : []),
      "--root",
      input.root,
      "--json",
    ];
    return runRouterEnvelope(ENTITIES_SCHEMA, args, ctx.state.env);
  },
};

const JUDGE_SCHEMA = "renown-mcp-judge/1";

const JUDGE_INPUT = type({
  "+": "reject",
  root: "string",
  handle: "string",
  kind: "'edit-drift'|'raw-use-binds'|'same-as'",
  "against?": "string",
  "provider?": "'recorded'|'claude'",
  "fixtures?": "string",
  "write?": "boolean",
});

const JUDGE_TOOL: ToolDef = {
  name: "judge",
  description: "Run a drift/binds/same-as judgment via the frozen router seam (§0.6); returns renown-judge/1 verbatim.",
  inputSchema: {
    type: "object",
    properties: {
      root: { type: "string" },
      handle: { type: "string" },
      kind: { type: "string", enum: ["edit-drift", "raw-use-binds", "same-as"] },
      against: { type: "string" },
      provider: { type: "string", enum: ["recorded", "claude"] },
      fixtures: { type: "string" },
      write: { type: "boolean" },
    },
    required: ["root", "handle", "kind"],
    additionalProperties: false,
  },
  schema: JUDGE_INPUT as unknown as Type<Record<string, unknown>>,
  execute: async (rawInput: Record<string, unknown>, ctx: ToolContext): Promise<ToolCallResult> => {
    const input = rawInput as unknown as {
      readonly root: string;
      readonly handle: string;
      readonly kind: string;
      readonly against?: string;
      readonly provider?: string;
      readonly fixtures?: string;
      readonly write?: boolean;
    };
    const args = [
      "judge",
      input.handle,
      "--kind",
      input.kind,
      "--root",
      input.root,
      ...(input.against !== undefined ? ["--against", input.against] : []),
      ...(input.provider !== undefined ? ["--provider", input.provider] : []),
      ...(input.fixtures !== undefined ? ["--fixtures", input.fixtures] : []),
      ...(input.write === true ? ["--write"] : []),
      "--json",
    ];
    return runRouterEnvelope(JUDGE_SCHEMA, args, ctx.state.env);
  },
};

// ─── the §3.1.9 extension: gate + the three identity tools, one `served` set per process ──

export interface IdentityExtension {
  readonly gate: ServeGate;
  readonly tools: readonly ToolDef[];
}

/** One `served` set closes over every tool this extension returns — §3.2's in-process session state. */
export function createIdentityExtension(state: McpServerState): IdentityExtension {
  const served = new Set<string>();
  const gate: ServeGate = {
    intercept: (tool, input, session) => serveGateIntercept(tool, input, session, state.env, served),
  };
  return { gate, tools: [definitionTool(served), ENTITIES_TOOL, JUDGE_TOOL] };
}

export type { ToolJsonSchemaProperty, ToolInputSchema };
