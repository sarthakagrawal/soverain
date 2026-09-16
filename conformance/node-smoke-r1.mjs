#!/usr/bin/env node
/**
 * {<Plain-Node smoke of `@soverain/renown-profiles-code` (R1).  Contract:
 * specs/contracts/r1-interfaces.rn §5.2.3 — build the package with `tsc -b
 * packages/renown-profiles-code`, import its `dist/` root under stock Node, partition a small TS
 * source, assert regions. ADR-0005 §3: every `@soverain/*` package resolves to TypeScript source under
 * the `bun` condition and to `dist/index.js` everywhere else; `bun test` always takes the first path,
 * so nothing in the suite proves the *shipped* artifact loads — that is this file's whole job,
 * mirroring `node-smoke-m2.mjs`'s pattern for `renown-index`/`soverain-sqlite`.  Node builtins only,
 * no dependencies, no network, no writes outside `dist/`. ^contract>}
 */
import { spawnSync } from "node:child_process";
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
const PACKAGE = "packages/renown-profiles-code";
const DIST_ENTRY = fileURLToPath(new URL(`${PACKAGE}/dist/index.js`, ROOT));

function fail(message) {
  console.error(`✗ ${message}`);
  process.exit(1);
}

function ok(message) {
  console.log(`  ✓ ${message}`);
}

// ── 1. build: `tsc -b` over the package's own project references ────────────

const build = spawnSync(TSC_BIN, ["-b", PACKAGE], { cwd: ROOT_DIR, encoding: "utf8" });
if (build.error) fail(`could not run \`tsc -b ${PACKAGE}\`: ${build.error.message}`);
if (build.status !== 0) {
  process.stderr.write((build.stdout ?? "") + (build.stderr ?? ""));
  fail(`\`tsc -b ${PACKAGE}\` exited ${build.status} — dist/ is not buildable`);
}
console.log(`renown-profiles-code node-smoke (dist via node ${process.versions.node})`);
ok(`tsc -b ${PACKAGE} exited 0`);
if (!existsSync(DIST_ENTRY)) fail(`the build succeeded but ${DIST_ENTRY} is missing`);

// ── 2. the built root imports under stock node ───────────────────────────────

const mod = await import(pathToFileURL(DIST_ENTRY).href);

// r1-interfaces §3.3, flat, and nothing else (§0).
const SURFACE = [
  "RenownProfilesError",
  "codeProfileByName",
  "hostParserFor",
  "parseHostDocument",
  "profileForPathExtended",
  "pythonProfile",
  "stripHostDocument",
  "tsJsProfile",
];
for (const exported of SURFACE) {
  if (mod[exported] === undefined) fail(`renown-profiles-code's dist root does not export ${exported}`);
}
const extra = Object.keys(mod).filter((key) => !SURFACE.includes(key));
if (extra.length > 0) fail(`renown-profiles-code's dist root also exports ${JSON.stringify(extra)}`);
ok(`${SURFACE.length} exports reachable from dist/index.js, and nothing else`);

for (const key of Object.keys(mod)) {
  // §6.3: renown-profiles-code never speaks authority either.
  if (/grant|permission|allow|authority/i.test(key)) fail(`renown-profiles-code exports authority vocabulary: ${key}`);
}

// ── 3. partition a small TS source and assert regions (§3.1, H1 total partition) ─

const source = [
  "// a line comment",
  "const value = 1; // trailing comment",
  "/* a block comment */",
  "const text = `template ${1 + 1} literal`;",
  "",
].join("\n");

const outcome = mod.tsJsProfile.scan(source, "smoke.ts");
if (!outcome.ok) fail(`tsJsProfile.scan failed: ${JSON.stringify(outcome.diagnostics)}`);
if (!Array.isArray(outcome.regions) || outcome.regions.length === 0) fail("tsJsProfile.scan produced no regions");
if (!Array.isArray(outcome.blocks)) fail("tsJsProfile.scan produced no blocks array");

let cursor = 0;
for (const region of outcome.regions) {
  if (region.startByte !== cursor) fail(`regions are not a total partition: expected ${cursor}, got ${region.startByte}`);
  if (region.endByte <= region.startByte) fail(`region ${JSON.stringify(region)} is empty or reversed`);
  cursor = region.endByte;
}
const totalBytes = Buffer.byteLength(source, "utf8");
if (cursor !== totalBytes) fail(`regions do not cover the whole source: covered ${cursor} of ${totalBytes} bytes`);

const proseCount = outcome.regions.filter((r) => r.kind === "prose").length;
if (proseCount === 0) fail("no prose region found among the two comments");
ok(`tsJsProfile.scan("smoke.ts"): ${outcome.regions.length} regions, a total partition, ${proseCount} prose`);

console.log("renown-profiles-code node-smoke: PASS");
