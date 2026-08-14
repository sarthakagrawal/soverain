/**
 * `@soverain/renown-mcp` — the public entry point `[ADR-0010]`.
 *
 * Contract: specs/contracts/r3-interfaces.md §3.3.8: re-exports `runCli`,
 * `createMcpServer`, `handleMessage`, `MCP_PROTOCOL_VERSION`, the tool
 * table, and the public types; `runCli(argv, env)` — `argv[0] === "mcp"`,
 * no further args, serves stdio until EOF and resolves `0`; extra args →
 * one usage line on stderr, exit `2` (r1 §2.1.2's launcher law, §0.2's
 * stdout law: stdio carries protocol lines only).
 *
 * Single writer: the identity-tools task (§0.5). Composes the frozen
 * `server.ts` seam with `identity-tools.ts`'s gate + three tools directly
 * (no lazy fallback — that dance is `server.ts`'s self-start concern for the
 * pre-task-6 window; this module is written once both exist).
 */
import { createInterface } from "node:readline";

import {
  MCP_PROTOCOL_VERSION,
  RenownMcpError,
  createMcpServer,
  handleMessage,
  type GateOutcome,
  type McpClientInfo,
  type McpServer,
  type McpServerOptions,
  type McpServerState,
  type McpSessionState,
  type McpTextContent,
  type RmCode,
  type ServeGate,
  type ToolCallResult,
  type ToolContext,
  type ToolDef,
  type ToolInputSchema,
  type ToolJsonSchemaProperty,
} from "./server.js";
import { createIdentityExtension, type IdentityExtension } from "./identity-tools.js";

export {
  MCP_PROTOCOL_VERSION,
  RenownMcpError,
  createMcpServer,
  handleMessage,
  createIdentityExtension,
  type GateOutcome,
  type IdentityExtension,
  type McpClientInfo,
  type McpServer,
  type McpServerOptions,
  type McpServerState,
  type McpSessionState,
  type McpTextContent,
  type RmCode,
  type ServeGate,
  type ToolCallResult,
  type ToolContext,
  type ToolDef,
  type ToolInputSchema,
  type ToolJsonSchemaProperty,
};

/** The seven-tool table (§3.1.5): the four deterministic tools plus the three identity tools, gated. */
export function createFullServer(env: Readonly<Record<string, string | undefined>>): McpServer {
  const state: McpServerState = { env };
  const extension = createIdentityExtension(state);
  return createMcpServer({ state, gate: extension.gate, extraTools: extension.tools });
}

async function serveStdio(server: McpServer): Promise<void> {
  const rl = createInterface({ input: process.stdin, crlfDelay: Infinity });
  for await (const line of rl) {
    const response = await handleMessage(server, line);
    if (response !== null) process.stdout.write(`${response}\n`);
  }
}

/** §3.3.8: `argv[0] === "mcp"`, no further args → serve stdio until EOF, resolve 0; extra args → usage, exit 2. */
export async function runCli(argv: readonly string[], env: Readonly<Record<string, string | undefined>>): Promise<number> {
  if (argv.length !== 1 || argv[0] !== "mcp") {
    process.stderr.write("usage: renown-mcp mcp\n");
    return 2;
  }
  await serveStdio(createFullServer(env));
  return 0;
}

if (import.meta.main) {
  process.exit(await runCli(process.argv.slice(2), process.env));
}
