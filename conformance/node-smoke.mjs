#!/usr/bin/env node
/**
 * Plain-Node smoke of `@soverain/renown-core`.
 *
 * ADR-0005 §3: every `@soverain/*` package ships
 * `"exports": { ".": { "bun": "./src/index.ts", "default": "./dist/index.js" } }`
 * — the pre-commit hook's `bun test` hits TypeScript source through the `bun`
 * condition, while this smoke and the products consume `dist/` built by
 * `tsc -b` at merge gates and demos. So the primary path here is: import the
 * built `dist/index.js` with a stock `node`, and prove the shipped artifact
 * actually loads and works outside Bun.
 *
 * Fallback (same ADR §3): when `dist/` has not been built yet — a fresh
 * checkout, or a merge gate that runs before `nx`/`tsc -b` — re-exec this same
 * file under `bun`, which resolves the `bun` condition straight to the
 * TypeScript source. The assertions are identical either way; only the module
 * resolution differs. `bun run checkpoints/m1-demo.sh` therefore stays green
 * both before and after a build.
 *
 * Node builtins only, no dependencies, no network, no writes.
 */
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath, pathToFileURL } from "node:url";

const SELF = fileURLToPath(import.meta.url);
const ROOT = new URL("../", import.meta.url);
const DIST_ENTRY = fileURLToPath(new URL("packages/renown-core/dist/index.js", ROOT));
const SRC_ENTRY = new URL("packages/renown-core/src/index.ts", ROOT);
const FIXTURE_RN = new URL("fixtures/renown/rag-as-rule.rn", import.meta.url);
const FIXTURE_MD = new URL("fixtures/renown/rag-as-rule.md", import.meta.url);

const FROM_SOURCE = process.env.RENOWN_SMOKE_SOURCE === "1";

function fail(message) {
  console.error(`✗ ${message}`);
  process.exit(1);
}

function ok(message) {
  console.log(`  ✓ ${message}`);
}

// ── Module resolution: dist under node, source under bun ─────────────────────

let core;
let mode;
if (FROM_SOURCE) {
  mode = `source via ${typeof Bun === "undefined" ? "unknown runtime" : `bun ${Bun.version}`}`;
  core = await import(SRC_ENTRY.href);
} else if (existsSync(DIST_ENTRY)) {
  mode = `dist via node ${process.versions.node}`;
  core = await import(pathToFileURL(DIST_ENTRY).href);
} else {
  console.log("renown node-smoke: no dist/ yet — falling back to bun + source (ADR-0005 §3)");
  const relay = spawnSync("bun", [SELF], {
    stdio: "inherit",
    env: { ...process.env, RENOWN_SMOKE_SOURCE: "1" },
  });
  if (relay.error) fail(`bun fallback could not start: ${relay.error.message}`);
  process.exit(relay.status ?? 1);
}

console.log(`renown node-smoke (${mode})`);

// ── 1. the §1.8 manifest is actually reachable from the entry point ──────────

const REQUIRED_FUNCTIONS = [
  "parseDocument",
  "stripDocument",
  "validateGraph",
  "writtenTags",
  "fullTags",
  "metaTree",
  "occurrenceLexeme",
  "canonicalizeModifier",
  "exactEquals",
  "exactKey",
  "canonicalDecimal",
  "compareDecimal",
  "parseRagLexeme",
  "profileForPath",
];

for (const name of REQUIRED_FUNCTIONS) {
  if (typeof core[name] !== "function") fail(`index.ts does not export function ${name}`);
}
ok(`${REQUIRED_FUNCTIONS.length} functions exported (§1.1–§1.6)`);

for (const name of ["markdownProfile", "textProfile", "ragNamePattern", "sequenceId", "ragId", "ragName", "ragLexeme", "sequence", "rag"]) {
  if (core[name] === undefined) fail(`index.ts does not export ${name}`);
}
ok("profiles, pattern and boundary validators exported");

for (const name of Object.keys(core)) {
  if (/^(cli|main|runCli)$/i.test(name)) fail(`index.ts must not re-export the cli (${name})`);
}
ok("the cli is not part of the public surface (§1.7)");

// ── 2. dispatch and partition behave outside Bun ─────────────────────────────

if (core.profileForPath("a.rn")?.name !== "markdown") fail("profileForPath('a.rn') is not the markdown profile");
if (core.profileForPath("a.txt")?.name !== "text") fail("profileForPath('a.txt') is not the text profile");
if (core.profileForPath("a.xyz") !== null) fail("profileForPath('a.xyz') should be null (H10)");
ok("profileForPath dispatch (H10)");

// ── 3. fixture #1 parses, validates, and strips to its Markdown twin ─────────

const source = readFileSync(fileURLToPath(FIXTURE_RN), "utf8");
const expected = readFileSync(fileURLToPath(FIXTURE_MD), "utf8");
const options = { documentId: "conformance/fixtures/renown/rag-as-rule.rn", profile: core.markdownProfile };

const parsed = core.parseDocument(source, options);
if (!parsed.ok) fail(`fixture #1 did not parse: ${JSON.stringify(parsed.diagnostics)}`);
ok(`fixture #1 parsed (${parsed.graph.sequences.size} sequences)`);

const violations = core.validateGraph(parsed.graph);
if (violations.length > 0) fail(`fixture #1 graph violates ${violations.map((v) => v.invariant).join(", ")}`);
ok("fixture #1 graph satisfies GI1–GI10");

const stripped = core.stripDocument(source, options);
if (!stripped.ok) fail(`fixture #1 did not strip: ${JSON.stringify(stripped.diagnostics)}`);
if (stripped.output !== expected) fail("fixture #1 strip output is not byte-identical to the .md twin");
ok("fixture #1 strips byte-identically to rag-as-rule.md");

console.log("renown node-smoke: PASS");
