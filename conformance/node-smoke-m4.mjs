#!/usr/bin/env node
/**
 * {<Plain-Node smoke of `@soverain/writ-core` (M4).  Contract: specs/contracts/m4-interfaces.rn §8.2 —
 * `tsc -b` the package, import the built `dist/` root under stock Node, and snapshot a scratch repo
 * through `systemGitRunner`. Architecture §4 addendum 6 freezes `conformance/node-smoke.mjs` for Wave
 * B, so the M4 stream gets this file of its own rather than editing that one; addendum 8 keeps the
 * root `tsconfig.json` untouched, so the build is scoped to the package's own project (`tsc -b
 * packages/writ-core`) rather than the root solution.  ADR-0005 §3: every `@soverain/*` package
 * resolves to TypeScript source under the `bun` condition and to `dist/index.js` everywhere else. `bun
 * test` takes the first path, so nothing in the suite proves the *shipped* artifact loads. That is
 * this file's whole job, and a missing `dist/` is a reason to build rather than to fall back — an
 * unbuildable package fails here, loudly.  Node builtins only, no dependencies, no network, and no
 * writes outside `dist/` and a fresh `mkdtemp` scratch repository (§9.1: never the development repo).
 * ^contract>}
 */
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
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
const PACKAGE = "packages/writ-core";
const DIST_ENTRY = fileURLToPath(new URL(`${PACKAGE}/dist/index.js`, ROOT));

function fail(message) {
  console.error(`✗ ${message}`);
  process.exit(1);
}

function ok(message) {
  console.log(`  ✓ ${message}`);
}

// ── 1. build: `tsc -b` over the package's own project references ─────────────

const build = spawnSync(TSC_BIN, ["-b", PACKAGE], { cwd: ROOT_DIR, encoding: "utf8" });
if (build.error) fail(`could not run \`tsc -b ${PACKAGE}\`: ${build.error.message}`);
if (build.status !== 0) {
  process.stderr.write((build.stdout ?? "") + (build.stderr ?? ""));
  fail(`\`tsc -b ${PACKAGE}\` exited ${build.status} — dist/ is not buildable`);
}
console.log(`writ node-smoke (dist via node ${process.versions.node})`);
ok(`tsc -b ${PACKAGE} exited 0`);
if (!existsSync(DIST_ENTRY)) fail(`the build succeeded but ${DIST_ENTRY} is missing`);

// ── 2. the built root imports under stock node ───────────────────────────────

const writ = await import(pathToFileURL(DIST_ENTRY).href);

// The m4 §1–§5 surface, flat, and nothing else (§0). The cli is a bin, not API.
const SURFACE = [
  "WritError",
  "systemGitRunner",
  "openLibrary",
  "initLibrary",
  "libraryState",
  "parseTrackRules",
  "planTracking",
  "applyTracking",
  "renderMessage",
  "parseMessage",
  "desk",
  "deskDefinitionDigest",
  "snapshotDesk",
  "fileAtom",
  "DESK_STORE_PATH",
  "DESKS_MODULE_PATH",
  "readDeskStore",
  "writeDeskStore",
  "upsertDesk",
  "generateDesksModule",
  "planDeskCommit",
  "applyDeskCommit",
];

for (const name of SURFACE) {
  if (writ[name] === undefined) fail(`dist/index.js does not export ${name}`);
}
const extra = Object.keys(writ).filter((name) => !SURFACE.includes(name));
if (extra.length > 0) fail(`dist/index.js exports ${JSON.stringify(extra)}, which m4 §1–§5 does not declare`);
ok(`${SURFACE.length} exports reachable from the dist root, and nothing else`);

for (const name of Object.keys(writ)) {
  if (/allow|ground|grant|scope|permit/i.test(name)) fail(`dist root exports authority vocabulary: ${name}`);
}
ok("no authority vocabulary on the shipped surface (desks never grant)");

// ── 3. a scratch repo, snapshotted through systemGitRunner ───────────────────

const { desk, initLibrary, snapshotDesk, systemGitRunner, deskDefinitionDigest } = writ;

const holder = mkdtempSync(join(tmpdir(), "writ-smoke-m4-"));
const root = join(holder, "repo");
mkdirSync(root, { recursive: true });

const opened = initLibrary(root, systemGitRunner);
if (!opened.ok) fail(`initLibrary refused ${root}: ${JSON.stringify(opened.errors)}`);
ok(`initLibrary created a scratch library at ${root}`);

const FILES = {
  "README.md": "# smoke\n",
  "docs/README.md": "# nested\n",
  "src/code.ts": "export const a = 1;\n",
};
for (const [path, contents] of Object.entries(FILES)) {
  const target = join(root, path);
  mkdirSync(dirname(target), { recursive: true });
  writeFileSync(target, contents, "utf8");
}

// Every git effect goes through the injected runner — the smoke never shells
// out to git of its own accord (§0 purity, §1 pin 2's minimal environment).
const git = (...args) => {
  const result = systemGitRunner.run({ args, cwd: root });
  if (result.exitCode !== 0) fail(`git ${args.join(" ")} failed: ${result.stderr.trim()}`);
  return result;
};
git("add", "-A");
git(
  "-c",
  "user.name=smoke",
  "-c",
  "user.email=smoke@soverain.invalid",
  "-c",
  "commit.gpgsign=false",
  "commit",
  "-m",
  "seed",
);
ok("systemGitRunner staged and committed the scratch tree");

const definition = desk({ name: "readmes", pattern: "**/README.md", guidance: "Files of desk readmes." });
if (!/^[0-9a-f]{64}$/.test(deskDefinitionDigest(definition))) fail("deskDefinitionDigest is not lowercase sha256 hex");

const outcome = snapshotDesk(opened.library, definition);
if (!outcome.ok) fail(`snapshotDesk failed: ${JSON.stringify(outcome.errors)}`);
const snapshot = outcome.snapshot;

if (snapshot.schemaVersion !== "writ/snapshot@1") fail(`unexpected schemaVersion ${snapshot.schemaVersion}`);
if (!/^[0-9a-f]{64}$/.test(snapshot.digest)) fail(`digest is not lowercase sha256 hex: ${snapshot.digest}`);
const members = snapshot.members.map((member) => member.path);
const expected = ["README.md", "docs/README.md"];
if (JSON.stringify(members) !== JSON.stringify(expected)) {
  fail(`members ${JSON.stringify(members)} !== ${JSON.stringify(expected)}`);
}
ok(`snapshot ${snapshot.digest} over ${members.length} members (tree ${snapshot.treeRef})`);

// The digest is a function of the tree, not of the run: taking it twice against
// the same HEAD is the same 64 hex characters (§3.3).
const again = snapshotDesk(opened.library, definition);
if (!again.ok || again.snapshot.digest !== snapshot.digest) fail("re-snapshotting the same HEAD changed the digest");
ok("re-snapshotting the same HEAD is byte-identical");

// ── 4. the structured message survives the dist boundary ─────────────────────

const message = writ.renderMessage({ verb: "desk-commit", subject: "smoke", meta: { desk: "readmes" } });
const parsed = writ.parseMessage(message);
if (parsed === null || parsed.verb !== "desk-commit" || parsed.meta.desk !== "readmes") {
  fail("parseMessage ∘ renderMessage is not the identity under node");
}
if (writ.parseMessage("chore: an ordinary commit\n") !== null) fail("parseMessage accepted a non-writ message");
ok("parseMessage ∘ renderMessage = identity; non-writ messages are null");

console.log("writ node-smoke: PASS");
