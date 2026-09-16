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
 * The dist path is the ONLY default path. A missing `dist/` is not a reason to
 * fall back — it is a reason to build: this smoke runs `bunx tsc -b` first and
 * refuses to continue if that build does not exit 0. The previous bun+source
 * fallback silently substituted a green source run for a red build (merge-gate
 * observation 1), so it now lives behind an explicit `--source` flag that
 * nothing invokes by default.
 *
 * Node builtins only, no dependencies, no network, no writes outside `dist/`.
 */
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath, pathToFileURL } from "node:url";
import { join } from "node:path";

const SELF = fileURLToPath(import.meta.url);
const ROOT = new URL("../", import.meta.url);
const ROOT_DIR = fileURLToPath(ROOT);

// {<The pinned, already-installed TypeScript compiler -- never `bunx tsc`. `bunx`/`bun x` cannot
// resolve its own working directory when an ancestor is execute-only, and the bounded build root is
// deliberately 0710 (measured 2026-09-08: `CouldntReadCurrentDirectory` from the candidate, fine from
// /tmp, while ./node_modules/.bin/tsc works from either). `bunx` also resolves and downloads a
// compiler, which cannot work under the verifier PrivateNetwork=yes and would not be the pinned
// toolchain if it did. ^why>}
const TSC_BIN = join(ROOT_DIR, "node_modules", ".bin", "tsc");
const DIST_ENTRY = fileURLToPath(new URL("packages/renown-core/dist/index.js", ROOT));
const SRC_ENTRY = new URL("packages/renown-core/src/index.ts", ROOT);
const FIXTURE_RN = new URL("fixtures/renown/rag-as-rule.rn", import.meta.url);
const FIXTURE_MD = new URL("fixtures/renown/rag-as-rule.md", import.meta.url);

// `--source` (or the relay env var it sets) is the escape hatch, never the
// default: it skips the build and reads TypeScript through the `bun` condition.
const FROM_SOURCE = process.argv.includes("--source") || process.env.RENOWN_SMOKE_SOURCE === "1";

function fail(message) {
  console.error(`✗ ${message}`);
  process.exit(1);
}

function ok(message) {
  console.log(`  ✓ ${message}`);
}

// ── Module resolution: build, then dist under node (--source opts out) ───────

let core;
let mode;
if (FROM_SOURCE) {
  if (typeof Bun === "undefined") {
    // `--source` means "read the TypeScript"; only bun can, so relay to it.
    const relay = spawnSync("bun", [SELF, "--source"], {
      stdio: "inherit",
      env: { ...process.env, RENOWN_SMOKE_SOURCE: "1" },
    });
    if (relay.error) fail(`--source relay could not start bun: ${relay.error.message}`);
    process.exit(relay.status ?? 1);
  }
  mode = `source via bun ${Bun.version} (--source escape hatch)`;
  core = await import(SRC_ENTRY.href);
} else {
  const build = spawnSync(TSC_BIN, ["-b"], { cwd: ROOT_DIR, encoding: "utf8" });
  if (build.error) fail(`could not run \`tsc -b\`: ${build.error.message}`);
  if (build.status !== 0) {
    process.stderr.write((build.stdout ?? "") + (build.stderr ?? ""));
    fail(`\`tsc -b\` exited ${build.status} — dist is not buildable`);
  }
  ok("tsc -b (project references) exited 0");
  if (!existsSync(DIST_ENTRY)) fail(`build succeeded but ${DIST_ENTRY} is missing`);
  mode = `dist via node ${process.versions.node}`;
  core = await import(pathToFileURL(DIST_ENTRY).href);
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
