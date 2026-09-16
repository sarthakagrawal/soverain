#!/usr/bin/env node
/**
 * Plain-Node smoke of the two R3 write-time-surface packages:
 * `@soverain/renown-lsp`, `@soverain/renown-mcp`.
 *
 * Contract: specs/contracts/r3-interfaces.rn §5.3 — build both with `bunx
 * tsc -b packages/renown-lsp packages/renown-mcp` (project references pull
 * in `renown-core`/`renown-index`/`renown-identity` transitively), import
 * each package's `dist/` root under stock Node, and exercise one pure op
 * per package: `parseReceiptLine(<pinned valid line>).ok === true`
 * (renown-lsp; the line mirrors packages/renown-lsp/test/receipts.test.ts's
 * `validRecord()` literal) and `handleMessage` answering an `initialize`
 * line with `MCP_PROTOCOL_VERSION` (renown-mcp). Same rationale as
 * node-smoke-r1.mjs/r2.mjs: `bun test` always resolves `@soverain/*` to
 * TypeScript source via the `bun` export condition (ADR-0005 §3), so
 * nothing in the suite proves the *shipped* `dist/` artifact loads under a
 * runtime that only sees the `default` condition — that is this file's
 * whole job.
 *
 * Node builtins only, no dependencies, no network, no writes outside `dist/`.
 */
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { fileURLToPath, pathToFileURL } from "node:url";
import { join } from "node:path";

const ROOT = new URL("../", import.meta.url);
const ROOT_DIR = fileURLToPath(ROOT);

// {<The pinned, already-installed TypeScript compiler -- never `bunx tsc`. `bunx`/`bun x` cannot
// resolve its own working directory when an ancestor is execute-only, and the bounded build root is
// deliberately 0710 (measured 2026-09-08: `CouldntReadCurrentDirectory` from the candidate, fine from
// /tmp, while ./node_modules/.bin/tsc works from either). `bunx` also resolves and downloads a
// compiler, which cannot work under the verifier PrivateNetwork=yes and would not be the pinned
// toolchain if it did. ^why>}
const TSC_BIN = join(ROOT_DIR, "node_modules", ".bin", "tsc");
const PACKAGES = ["renown-lsp", "renown-mcp"];

function fail(message) {
  console.error(`✗ ${message}`);
  process.exit(1);
}

function ok(message) {
  console.log(`  ✓ ${message}`);
}

function distEntry(pkg) {
  return fileURLToPath(new URL(`packages/${pkg}/dist/index.js`, ROOT));
}

// ── 1. build: `tsc -b` over both packages' own project references ──────────
// (project references pull renown-core/renown-index/renown-identity in transitively)

const targets = PACKAGES.map((pkg) => `packages/${pkg}`);
const build = spawnSync(TSC_BIN, ["-b", ...targets], { cwd: ROOT_DIR, encoding: "utf8" });
if (build.error) fail(`could not run \`tsc -b ${targets.join(" ")}\`: ${build.error.message}`);
if (build.status !== 0) {
  process.stderr.write((build.stdout ?? "") + (build.stderr ?? ""));
  fail(`\`tsc -b ${targets.join(" ")}\` exited ${build.status} — dist/ is not buildable`);
}
console.log(`renown R3 node-smoke (dist via node ${process.versions.node})`);
ok(`tsc -b ${targets.join(" ")} exited 0`);
for (const pkg of PACKAGES) {
  if (!existsSync(distEntry(pkg))) fail(`the build succeeded but ${distEntry(pkg)} is missing`);
}

// ── 2. both dist/ roots import under stock node ─────────────────────────────

const lsp = await import(pathToFileURL(distEntry("renown-lsp")).href);
const mcp = await import(pathToFileURL(distEntry("renown-mcp")).href);
ok(`both dist/ roots imported: ${PACKAGES.join(", ")}`);

// ── 3. one pure op per package (§5.3) ───────────────────────────────────────

// renown-lsp: parseReceiptLine on a pinned valid line (mirrors receipts.test.ts's validRecord()).
{
  const acmeV2 = "Acme Corporation, the US industrial holding company headquartered in Toledo.";
  const contextSha256 = createHash("sha256").update(acmeV2, "utf8").digest("hex");
  const record = {
    schema: "renown-receipt/1",
    servedAt: "2026-08-14T00:00:00.000Z",
    channel: "lsp",
    writer: "lsp:conformance",
    handle: "e_acme-corp",
    defVersion: "def-v2",
    contextSha256,
    document: "docs/notes.md",
    span: { startByte: 76, endByte: 87 },
  };
  const outcome = lsp.parseReceiptLine(JSON.stringify(record));
  if (outcome.ok !== true) fail(`renown-lsp: parseReceiptLine rejected a pinned-valid receipt line: ${JSON.stringify(outcome)}`);
  ok(`renown-lsp: parseReceiptLine(<pinned valid line>).ok === true`);
}

// renown-mcp: handleMessage answers an `initialize` line with MCP_PROTOCOL_VERSION.
{
  const server = mcp.createMcpServer({ state: { env: process.env } });
  const response = await mcp.handleMessage(
    server,
    JSON.stringify({
      jsonrpc: "2.0",
      id: 1,
      method: "initialize",
      params: { protocolVersion: mcp.MCP_PROTOCOL_VERSION, capabilities: {}, clientInfo: { name: "node-smoke", version: "0" } },
    }),
  );
  if (response === null) fail("renown-mcp: handleMessage returned null for an initialize request");
  const parsed = JSON.parse(response);
  if (parsed.result?.protocolVersion !== mcp.MCP_PROTOCOL_VERSION) {
    fail(`renown-mcp: handleMessage did not answer initialize with MCP_PROTOCOL_VERSION: ${response}`);
  }
  ok(`renown-mcp: handleMessage(initialize) → protocolVersion ${parsed.result.protocolVersion}`);
}

console.log("renown R3 node-smoke: PASS");
