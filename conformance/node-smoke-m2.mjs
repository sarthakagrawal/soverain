#!/usr/bin/env node
/**
 * Plain-Node smoke of `@soverain/soverain-sqlite` + `@soverain/renown-index` (M2).
 *
 * Contract: specs/contracts/m2-interfaces.rn §5.2 — build both packages with
 * `tsc -b`, import both `dist/` roots under stock Node, and open a temp database
 * through the `node:sqlite` side of the §1.2 seam. Architecture §4 addendum 6
 * freezes `conformance/node-smoke.mjs` for Wave B, so the M2 stream gets this
 * file of its own rather than editing that one; addendum 6 also keeps the root
 * `tsconfig.json` untouched until the Wave-B gate, so the build is scoped to the
 * two packages' own projects rather than to the root solution. `tsc -b` walks
 * their references, which is how `renown-core` and `soverain-ir` get built too.
 *
 * ADR-0005 §3: every `@soverain/*` package resolves to TypeScript source under
 * the `bun` condition and to `dist/index.js` everywhere else. `bun test` takes
 * the first path, so nothing in the suite proves the *shipped* artifact loads —
 * that is this file's whole job, and a missing `dist/` is a reason to build
 * rather than to fall back.
 *
 * The seam is the point of this smoke. Under Bun the index runs on
 * `bun:sqlite`; every M2 test therefore exercises one driver only. Here the same
 * schema is migrated, the same corpus indexed and the same query answered
 * through `node:sqlite`'s `DatabaseSync`, so a divergence between the two
 * drivers surfaces as a failure rather than as a surprise in production.
 *
 * Node builtins only, no dependencies, no network, and no writes outside
 * `dist/` and a fresh `mkdtemp` scratch corpus (§6.1: never `~/.renown`, never
 * the development repo).
 */
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const ROOT = new URL("../", import.meta.url);
const ROOT_DIR = fileURLToPath(ROOT);

// {<The pinned, already-installed TypeScript compiler -- never `bunx tsc`. `bunx`/`bun x` cannot
// resolve its own working directory when an ancestor is execute-only, and the bounded build root is
// deliberately 0710 (measured 2026-09-08: `CouldntReadCurrentDirectory` from the candidate, fine from
// /tmp, while ./node_modules/.bin/tsc works from either). `bunx` also resolves and downloads a
// compiler, which cannot work under the verifier PrivateNetwork=yes and would not be the pinned
// toolchain if it did. ^why>}
const TSC_BIN = join(ROOT_DIR, "node_modules", ".bin", "tsc");
const PACKAGES = ["packages/soverain-sqlite", "packages/renown-index"];
const DIST_ENTRIES = PACKAGES.map((name) => fileURLToPath(new URL(`${name}/dist/index.js`, ROOT)));

function fail(message) {
  console.error(`✗ ${message}`);
  process.exit(1);
}

function ok(message) {
  console.log(`  ✓ ${message}`);
}

// ── 1. build: `tsc -b` over the two packages' own project references ─────────

const build = spawnSync(TSC_BIN, ["-b", ...PACKAGES], { cwd: ROOT_DIR, encoding: "utf8" });
if (build.error) fail(`could not run \`tsc -b ${PACKAGES.join(" ")}\`: ${build.error.message}`);
if (build.status !== 0) {
  process.stderr.write((build.stdout ?? "") + (build.stderr ?? ""));
  fail(`\`tsc -b ${PACKAGES.join(" ")}\` exited ${build.status} — dist/ is not buildable`);
}
console.log(`renown-index node-smoke (dist via node ${process.versions.node})`);
ok(`tsc -b ${PACKAGES.join(" ")} exited 0`);
for (const entry of DIST_ENTRIES) {
  if (!existsSync(entry)) fail(`the build succeeded but ${entry} is missing`);
}

// ── 2. both built roots import under stock node ──────────────────────────────

const [sqlite, index] = await Promise.all(
  DIST_ENTRIES.map((entry) => import(pathToFileURL(entry).href)),
);

// m2 §1.1 and §2.1–§2.4, flat, and nothing else (§0). Neither cli is API.
const SQLITE_SURFACE = [
  "openDatabase",
  "migrate",
  "resolveDataDir",
  "resolveDatabasePath",
  "SqliteError",
];
const INDEX_SURFACE = [
  "RenownIndexError",
  "INDEX_SCHEMA_VERSION",
  "INDEX_MIGRATIONS",
  "openIndex",
  "parseRegistryFile",
  "mergeRegistryLayers",
  "loadRegistryEnvironment",
  "environmentDigest",
  "checkDeclarations",
  "EMPTY_ENVIRONMENT",
  "indexCorpus",
  "parseSelector",
  "queryWritten",
  "queryScope",
  "inspectOccurrence",
  "inspectReverse",
  // r1 §0.5 added five names under [ADR-0007]; the exact-set sweep tracks the sanctioned surface.
  "astDocument",
  "adoptScan",
  "adoptRewrite",
  "compileWithMap",
  "exportDataset",
];

for (const [module, surface, name] of [
  [sqlite, SQLITE_SURFACE, "soverain-sqlite"],
  [index, INDEX_SURFACE, "renown-index"],
]) {
  for (const exported of surface) {
    if (module[exported] === undefined) fail(`${name}'s dist root does not export ${exported}`);
  }
  const extra = Object.keys(module).filter((key) => !surface.includes(key));
  if (extra.length > 0) fail(`${name}'s dist root also exports ${JSON.stringify(extra)}`);
  ok(`${name}: ${surface.length} exports reachable from dist/index.js, and nothing else`);
}

for (const key of Object.keys(index)) {
  if (/^(cli|main|runCli)$/i.test(key)) fail(`renown-index re-exports the cli (${key})`);
  // §6.3: renown-index never speaks authority. The lift lives in harkness land.
  if (/grant|permission|allow|authority/i.test(key)) fail(`renown-index exports authority vocabulary: ${key}`);
}
ok("the unified cli is not part of the surface, and no authority vocabulary is");

// ── 3. a temp database through the node:sqlite side of the seam ──────────────

const holder = mkdtempSync(join(tmpdir(), "soverain-smoke-m2-"));
const home = join(holder, "home");
const corpusRoot = join(holder, "corpus");
mkdirSync(corpusRoot, { recursive: true });

// §1.4 resolution is pure string arithmetic, so the expected path is computed
// through soverain-sqlite's own resolver rather than spelled out here.
const env = { SOVERAIN_HOME: home };
const expectedDb = sqlite.resolveDatabasePath("renown", "index.db", env);

const handle = index.openIndex({ env });
if (handle.db.runtime !== "node") {
  fail(`the seam picked the ${handle.db.runtime} driver under node — §1.2.1 detection is broken`);
}
if (handle.db.path !== expectedDb) fail(`the index opened ${handle.db.path}, not ${expectedDb}`);
if (handle.db.userVersion() !== index.INDEX_SCHEMA_VERSION) {
  fail(`migrate left user_version at ${handle.db.userVersion()}`);
}
ok(`openIndex migrated ${handle.db.path} to schema v${handle.db.userVersion()} on node:sqlite`);

// ── 4. index a scratch corpus and answer a query, all under node ─────────────

// renown-spec §6.7's shape in miniature: a maximal sequence holding two nested
// ones, a modifier on each, and a meta-tag on the first.
writeFileSync(
  join(corpusRoot, "worked.rn"),
  "{<They have won {<forever ^deadpan(confidence[0.7])>} and {<to a writing life ^deadpan,posh>} now.>}\n",
  "utf8",
);
writeFileSync(join(corpusRoot, "modifiers.rn"), "{<Beta reads ^wink[4,6]>}\n", "utf8");

const indexed = index.indexCorpus(handle, corpusRoot, env);
if (!indexed.ok) fail(`indexCorpus refused the scratch corpus: ${JSON.stringify(indexed.errors)}`);
const report = indexed.report;
if (report.scanned !== 2 || report.parsed !== 2 || report.failed !== 0) {
  fail(`unexpected first-run report: ${JSON.stringify(report)}`);
}
if (!/^[0-9a-f]{64}$/.test(report.registryDigest)) {
  fail(`the registry digest is not lowercase sha256 hex: ${report.registryDigest}`);
}
ok(`indexed ${report.scanned} documents (registry digest ${report.registryDigest.slice(0, 12)}…)`);

const selector = index.parseSelector("^deadpan");
if (!selector.ok) fail(`parseSelector('^deadpan') failed: ${JSON.stringify(selector.errors)}`);

const written = index.queryWritten(handle, report.corpusRoot, selector.selector);
if (!written.ok) fail(`queryWritten failed: ${JSON.stringify(written.errors)}`);
const lexemes = written.matches.flatMap((match) => match.occurrences.map((hit) => hit.lexeme));
if (lexemes.length !== 2 || lexemes.some((lexeme) => lexeme !== "deadpan")) {
  fail(`written ^deadpan answered ${JSON.stringify(lexemes)}`);
}
ok(`written ^deadpan → ${written.matches.length} sequences, ${lexemes.length} occurrences`);

// §6.2: a scope search answers with the *maximal* sequence the tag governs, not
// with the two it was written on.
const scope = index.queryScope(handle, report.corpusRoot, selector.selector);
if (!scope.ok) fail(`queryScope failed: ${JSON.stringify(scope.errors)}`);
if (scope.matches.length !== 1 || scope.matches[0].contributions.length !== 2) {
  fail(`scope ^deadpan answered ${JSON.stringify(scope.matches.map((m) => m.sequenceId))}`);
}
ok("scope ^deadpan → one maximal sequence with two contributions");

// §6.3: inspection walks the meta-tree of one occurrence.
const first = written.matches[0].occurrences[0];
const tree = index.inspectOccurrence(handle, report.corpusRoot, first.ragId);
if (!tree.ok) fail(`inspectOccurrence failed: ${JSON.stringify(tree.errors)}`);
const children = tree.matches[0]?.children ?? [];
if (children.length !== 1 || children[0].occurrence.lexeme !== "confidence[0.7]") {
  fail(`inspecting ${first.ragId} answered ${JSON.stringify(children.map((c) => c.occurrence.lexeme))}`);
}
ok(`--inspect ${first.ragId} → ^confidence[0.7]`);

// ── 5. §2.3.4 idempotence holds on this driver too ───────────────────────────

const again = index.indexCorpus(handle, corpusRoot, env);
if (!again.ok) fail(`the second indexCorpus failed: ${JSON.stringify(again.errors)}`);
if (again.report.parsed !== 0 || again.report.failed !== 0 || again.report.removed !== 0) {
  fail(`re-indexing an unchanged corpus was not a no-op: ${JSON.stringify(again.report)}`);
}
if (again.report.skipped !== again.report.scanned) {
  fail(`re-index skipped ${again.report.skipped} of ${again.report.scanned}`);
}
ok("re-indexing an unchanged corpus is a no-op (parsed 0, failed 0, removed 0)");

handle.close();
handle.close(); // §1.1: closing twice is not an error.
ok("the handle closes idempotently");

console.log("renown-index node-smoke: PASS");
