#!/usr/bin/env node
/**
 * Plain-Node smoke of the R4 program close: the frozen audit publication, the
 * frozen e2e expectation, and the router under Node's `dist/` build.
 *
 * Contract: specs/contracts/r4-interfaces.rn §3.5 — stock Node, no TS imports,
 * hand-rolled structural checks: (a) `renown/docs/identity-audit.json` —
 * `schema` pinned, `claim.informedUseRate` a number in (0,1),
 * `channels.lsp >= 1`, `channels.mcp >= 1`, `review.checkpoint === "C5"`,
 * `repoCorpus.informedUseRate === null`; (b) `conformance/fixtures/renown-e2e/
 * demo-corpus-expected.json` — `schema` pinned, `catalog` exactly the §1.3 id
 * list, every catalog id present in `steps`; (c) one router op under Node
 * dist: `node packages/renown-index/dist/cli.js` with no verb -> exit 2 and
 * the seventeen-verb usage on stderr (r1 §2.1.7).
 *
 * Node builtins only, no dependencies, no network, no writes outside `dist/`.
 */
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const ROOT = new URL("../", import.meta.url);
const ROOT_DIR = fileURLToPath(ROOT);

function fail(message) {
  console.error(`✗ ${message}`);
  process.exit(1);
}

function ok(message) {
  console.log(`  ✓ ${message}`);
}

console.log(`renown R4 node-smoke (node ${process.versions.node})`);

// ── (a) renown/docs/identity-audit.json ─────────────────────────────────────

const PUBLICATION_PATH = fileURLToPath(new URL("renown/docs/identity-audit.json", ROOT));
if (!existsSync(PUBLICATION_PATH)) fail(`missing: ${PUBLICATION_PATH}`);
let publication;
try {
  publication = JSON.parse(readFileSync(PUBLICATION_PATH, "utf8"));
} catch (error) {
  fail(`renown/docs/identity-audit.json did not parse as JSON: ${error instanceof Error ? error.message : String(error)}`);
}

if (publication.schema !== "renown-audit-publication/1") {
  fail(`renown/docs/identity-audit.json: schema is ${JSON.stringify(publication.schema)}, expected "renown-audit-publication/1"`);
}
const rate = publication?.claim?.informedUseRate;
if (typeof rate !== "number" || !(rate > 0 && rate < 1)) {
  fail(`renown/docs/identity-audit.json: claim.informedUseRate is not a number strictly inside (0,1): ${JSON.stringify(rate)}`);
}
const lspCount = publication?.channels?.lsp;
const mcpCount = publication?.channels?.mcp;
if (typeof lspCount !== "number" || lspCount < 1) fail(`renown/docs/identity-audit.json: channels.lsp is not >= 1: ${JSON.stringify(lspCount)}`);
if (typeof mcpCount !== "number" || mcpCount < 1) fail(`renown/docs/identity-audit.json: channels.mcp is not >= 1: ${JSON.stringify(mcpCount)}`);
if (publication?.review?.checkpoint !== "C5") {
  fail(`renown/docs/identity-audit.json: review.checkpoint is ${JSON.stringify(publication?.review?.checkpoint)}, expected "C5"`);
}
if (publication?.repoCorpus?.informedUseRate !== null) {
  fail(`renown/docs/identity-audit.json: repoCorpus.informedUseRate is ${JSON.stringify(publication?.repoCorpus?.informedUseRate)}, expected null`);
}
ok(`renown/docs/identity-audit.json: schema, informedUseRate ${rate} in (0,1), channels {lsp:${lspCount},mcp:${mcpCount}}, checkpoint C5, repoCorpus null`);

// ── (b) conformance/fixtures/renown-e2e/demo-corpus-expected.json ──────────

const CATALOG = [
  "index",
  "query-written",
  "ast-code",
  "compile-map",
  "adopt-scan",
  "export",
  "algebra-monotone",
  "algebra-terminal",
  "entities-list",
  "entities-refresh",
  "entities-report",
  "audit-preflight",
  "judge-drift",
  "reindex",
  "calibrate",
  "report-segments",
  "pool",
  "review-queue",
  "similar-hybrid",
  "near-atoms",
  "expand",
  "audit-informed",
];

const EXPECTED_PATH = fileURLToPath(new URL("conformance/fixtures/renown-e2e/demo-corpus-expected.json", ROOT));
if (!existsSync(EXPECTED_PATH)) fail(`missing: ${EXPECTED_PATH}`);
let expected;
try {
  expected = JSON.parse(readFileSync(EXPECTED_PATH, "utf8"));
} catch (error) {
  fail(`demo-corpus-expected.json did not parse as JSON: ${error instanceof Error ? error.message : String(error)}`);
}

if (expected.schema !== "renown-e2e-expected/1") {
  fail(`demo-corpus-expected.json: schema is ${JSON.stringify(expected.schema)}, expected "renown-e2e-expected/1"`);
}
if (!Array.isArray(expected.catalog) || JSON.stringify(expected.catalog) !== JSON.stringify(CATALOG)) {
  fail(`demo-corpus-expected.json: catalog does not exactly equal the pinned §1.3 id list: ${JSON.stringify(expected.catalog)}`);
}
const stepsKeys = new Set(Object.keys(expected.steps ?? {}));
for (const id of CATALOG) {
  if (!stepsKeys.has(id)) fail(`demo-corpus-expected.json: catalog id ${JSON.stringify(id)} is missing from steps`);
}
ok(`demo-corpus-expected.json: schema, catalog exactly the ${CATALOG.length}-id §1.3 list, every id present in steps`);

// ── (c) one router op under Node dist: no verb -> exit 2, seventeen-verb usage ─

const CLI_DIST = fileURLToPath(new URL("packages/renown-index/dist/cli.js", ROOT));
if (!existsSync(CLI_DIST)) fail(`missing: ${CLI_DIST} (build with \`./node_modules/.bin/tsc -b packages/renown-index\` first)`);

const VERBS = [
  "check", "strip", "index", "query", "compile", "ast", "adopt", "export",
  "algebra", "entities", "judge", "calibrate", "pool", "report", "similar",
  "lsp", "mcp",
];
if (VERBS.length !== 17) fail(`node-smoke-r4.mjs's own verb list is not seventeen entries (${VERBS.length}) — fix the smoke, not the router`);

const run = spawnSync(process.execPath, [CLI_DIST], { cwd: ROOT_DIR, encoding: "utf8" });
if (run.error) fail(`could not run \`node packages/renown-index/dist/cli.js\`: ${run.error.message}`);
if (run.status !== 2) {
  process.stderr.write((run.stdout ?? "") + (run.stderr ?? ""));
  fail(`\`node packages/renown-index/dist/cli.js\` with no verb exited ${run.status}, expected 2`);
}
const stderr = run.stderr ?? "";
const missingVerbs = VERBS.filter((verb) => !stderr.includes(verb));
if (missingVerbs.length > 0) {
  fail(`the no-verb usage on stderr does not name every verb — missing: ${missingVerbs.join(", ")}\nstderr=${stderr}`);
}
ok(`node packages/renown-index/dist/cli.js (no verb) -> exit 2, stderr names all ${VERBS.length} verbs`);

console.log("renown R4 node-smoke: PASS");
