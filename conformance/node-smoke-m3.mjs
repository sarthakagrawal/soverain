#!/usr/bin/env node
/**
 * Plain-Node smoke of `@soverain/harkness-core` + `@soverain/harkness-run` (M3).
 *
 * Contract: specs/contracts/m3-interfaces.rn §5.2 — build both packages with
 * `tsc -b`, import both `dist/` roots under stock Node, and take one `LocalBroker`
 * grounding plus one denied decision with the audit trail going through
 * `node:sqlite`. architecture.rn §4 addendum 6 freezes `conformance/node-smoke.mjs`
 * for Wave B, so the M3 stream gets this file of its own rather than editing that
 * one; addendum 8 keeps the root `tsconfig.json` untouched until the Wave-B gate,
 * so the build is scoped to the two packages' own projects. `tsc -b` walks their
 * references, which is how `soverain-kernel`, `soverain-ir` and `soverain-sqlite`
 * get built too.
 *
 * ADR-0005 §3: every `@soverain/*` package resolves to TypeScript source under the
 * `bun` condition and to `dist/index.js` everywhere else. `bun test` takes the
 * first path, so nothing in the M3 suite proves the *shipped* artifact loads —
 * that is this file's whole job, and a missing `dist/` is a reason to build rather
 * than to fall back.
 *
 * Two seams are the point. The audit sink runs on `bun:sqlite` in every test and
 * on `node:sqlite` here, so a divergence between the drivers surfaces as a failure
 * rather than as a surprise in production. And the decision path is exercised in
 * both directions — an allow and a deny — because a smoke that only ever grounds
 * would pass against an implementation that grants everything.
 *
 * Node builtins only, no dependencies, no network, and no writes outside `dist/`
 * and a fresh `mkdtemp` scratch tree: never `~/.hark`, never `~/.renown`, never
 * the development repo (§6 note 1).
 */
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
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

/** The two packages §5.2 names; `tsc -b` builds their references along the way. */
const PACKAGES = ["packages/harkness-core", "packages/harkness-run"];

/** The built roots this smoke imports — plus the sqlite seam, to name the driver. */
const CORE_DIST = fileURLToPath(new URL("packages/harkness-core/dist/index.js", ROOT));
const RUN_DIST = fileURLToPath(new URL("packages/harkness-run/dist/index.js", ROOT));
const SQLITE_DIST = fileURLToPath(new URL("packages/soverain-sqlite/dist/index.js", ROOT));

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
console.log(`harkness node-smoke (dist via node ${process.versions.node})`);
ok(`tsc -b ${PACKAGES.join(" ")} exited 0`);
for (const entry of [CORE_DIST, RUN_DIST, SQLITE_DIST]) {
  if (!existsSync(entry)) fail(`the build succeeded but ${entry} is missing`);
}

// ── 2. both built roots import under stock node ──────────────────────────────

const [core, run, sqlite] = await Promise.all(
  [CORE_DIST, RUN_DIST, SQLITE_DIST].map((entry) => import(pathToFileURL(entry).href)),
);

// The §1.2–§1.4 and §2.1–§2.4 values, flat (§0). Types carry no runtime key, and
// neither package's `cli` is API.
const CORE_SURFACE = [
  "UNGROUNDED_SCOPE_ERROR",
  "KNOWN_OPERATIONS",
  "CREATION_OPERATIONS",
  "HarknessError",
  "scope",
  "andScope",
  "orScope",
  "excludeScope",
  "neutralScope",
  "containsNeutral",
  "matches",
  "templateAllows",
  "parseScopeTemplate",
  "compileTemplate",
  "ground",
  "validateAuditRecord",
  "memorySink",
];
const RUN_SURFACE = [
  "validateRepresentable",
  "globHasWildcard",
  "isSubtreeGlob",
  "admitsCreation",
  "planFromUniverse",
  "LocalBroker",
  "AUDIT_MIGRATIONS",
  "SqliteAuditStore",
  "ENV_ALLOWLIST",
  "spawnScoped",
  "superviseAgent",
  "isShadow",
];

for (const [module, surface, name] of [
  [core, CORE_SURFACE, "harkness-core"],
  [run, RUN_SURFACE, "harkness-run"],
]) {
  for (const exported of surface) {
    if (module[exported] === undefined) fail(`${name}'s dist root does not export ${exported}`);
  }
  const extra = Object.keys(module).filter((key) => !surface.includes(key));
  if (extra.length > 0) fail(`${name}'s dist root also exports ${JSON.stringify(extra)}`);
  ok(`${name}: ${surface.length} exports reachable from dist/index.js, and nothing else`);
}

// §3 rows 5 and 8, restated against the shipped artifact rather than the source:
// no lift, no rebranding, no sequencing, no cli.
for (const [module, name] of [
  [core, "harkness-core"],
  [run, "harkness-run"],
]) {
  for (const key of Object.keys(module)) {
    if (/^(cli|main|runCli)$/i.test(key)) fail(`${name} re-exports the cli (${key})`);
    if (/lift|rebrand|desk|spectacle|sprint/i.test(key)) fail(`${name} exports a lifting surface: ${key}`);
    if (/^then|sequence|pipeline/i.test(key)) fail(`${name} exports a sequencing surface: ${key}`);
  }
}
ok("neither dist root ships a cli, a lift or a sequencing surface");

// ── 3. a scratch workspace and a scratch data home ───────────────────────────

const holder = mkdtempSync(join(tmpdir(), "soverain-smoke-m3-"));
const home = join(holder, "home");
const workspace = join(holder, "workspace");

/** The §5.1 skeleton in miniature: a source tree, a doc, a secret, a symlink. */
for (const directory of ["src", "src/lib", "docs", "secrets"]) {
  mkdirSync(join(workspace, directory), { recursive: true });
}
for (const [path, contents] of [
  ["src/app.ts", "export const app = 1;\n"],
  ["src/lib/util.ts", "export const util = 2;\n"],
  ["docs/readme.md", "# workspace\n"],
  ["secrets/key.txt", "do-not-read\n"],
]) {
  const target = join(workspace, path);
  mkdirSync(dirname(target), { recursive: true });
  writeFileSync(target, contents, "utf8");
}
symlinkSync("secrets/key.txt", join(workspace, "link-to-secret"));

// §1.4 resolution is pure string arithmetic, so the expected path is computed
// through soverain-sqlite's own resolver rather than spelled out here.
const env = { SOVERAIN_HOME: home };
const expectedDb = sqlite.resolveDatabasePath("hark", "audit.db", env);

// ── 4. the audit sink, on the node:sqlite side of the seam ───────────────────

const store = new run.SqliteAuditStore({ env });

const probe = sqlite.openDatabase(expectedDb);
if (probe.runtime !== "node") {
  fail(`the seam picked the ${probe.runtime} driver under node — the §1.2.1 detection is broken`);
}
if (probe.userVersion() !== run.AUDIT_MIGRATIONS.length) {
  fail(`the audit store left user_version at ${probe.userVersion()}`);
}
probe.close();
ok(`SqliteAuditStore migrated ${expectedDb} to schema v${run.AUDIT_MIGRATIONS.length} on node:sqlite`);

// ── 5. one LocalBroker grounding, through the real authority transition ──────

const clock = { now: () => "2026-07-27T00:00:00Z" };
const principal = { principal: "node-smoke", tool: "node-smoke-m3" };
const broker = new run.LocalBroker({ clock, sink: store });

// The `builder` shape of §5.1: read and list everything, write under src/ only.
const template = core.orScope(
  core.scope({
    noun: "smoke-read",
    guidance: "Read and list the whole workspace.",
    operations: ["fs.read", "fs.list"],
    resources: { op: "always" },
  }),
  core.scope({
    noun: "smoke-write",
    guidance: "Write and create only under src/.",
    operations: ["fs.write", "fs.create"],
    resources: { op: "glob", field: "resource", pattern: "src/**" },
  }),
);

// §1.2.3: the template decides nothing until `ground()` says otherwise.
let threw = null;
try {
  core.templateAllows(template);
} catch (error) {
  threw = error;
}
if (threw === null) fail("an ungrounded template answered instead of throwing");
if (threw.code !== "HK001") fail(`the ungrounded template threw ${threw.code}, not HK001`);
if (threw.message !== core.UNGROUNDED_SCOPE_ERROR) {
  fail(`the ungrounded template threw ${JSON.stringify(threw.message)}, not the contractual string`);
}
ok("an ungrounded template throws HK001 with the contractual message");

const grounded = core.ground(template, { root: workspace }, broker, { clock, sink: store, principal });
if (!grounded.ok) {
  fail(`LocalBroker refused to ground the workspace: ${JSON.stringify(grounded.errors)}`);
}
const { manifest } = grounded.scope;
if (!/^[0-9a-f]{64}$/.test(manifest.policyDigest)) {
  fail(`the policy digest is not lowercase sha256 hex: ${manifest.policyDigest}`);
}
if (!/^[0-9a-f]{64}$/.test(manifest.plan.planDigest)) {
  fail(`the plan digest is not lowercase sha256 hex: ${manifest.plan.planDigest}`);
}
if (manifest.enforcement !== "advisory") fail(`M3 stamped ${manifest.enforcement}, not "advisory"`);
if (!Object.isFrozen(manifest)) fail("the ProtectedManifest is not frozen");
ok(
  `grounded at revision ${manifest.groundingRevision}: ${manifest.plan.decisions.length} decisions, ` +
    `plan ${manifest.plan.planDigest.slice(0, 12)}…`,
);

// ── 6. one allowed and one denied decision ───────────────────────────────────

const allowed = grounded.scope.allows({ operation: "fs.read", resource: "src/app.ts" });
if (!allowed.allowed || allowed.reason !== "rule-allow") {
  fail(`fs.read src/app.ts decided ${allowed.allowed ? "allow" : "deny"}/${allowed.reason}`);
}
ok(`fs.read src/app.ts → allow (${allowed.reason}, ${allowed.enforcement})`);

const denied = grounded.scope.allows({ operation: "fs.write", resource: "docs/readme.md" });
if (denied.allowed || denied.reason !== "rule-deny") {
  fail(`fs.write docs/readme.md decided ${denied.allowed ? "allow" : "deny"}/${denied.reason}`);
}
if (denied.policyDigest !== manifest.policyDigest || denied.workspaceId !== manifest.workspace.id) {
  fail("the denial does not carry the triple binding of the manifest that took it");
}
ok(`fs.write docs/readme.md → deny (${denied.reason}) — fail-closed under stock node`);

const symlinked = grounded.scope.allows({ operation: "fs.read", resource: "link-to-secret" });
if (symlinked.allowed || symlinked.reason !== "symlink-denied") {
  fail(`fs.read link-to-secret decided ${symlinked.allowed ? "allow" : "deny"}/${symlinked.reason}`);
}
ok("fs.read link-to-secret → deny (symlink-denied) — the link is never a resource");

// ── 7. the trail reads back through node:sqlite ──────────────────────────────

const tail = store.tail(20);
const kinds = tail.map((record) => record.kind);
if (!kinds.includes("grounding")) fail(`the trail holds ${JSON.stringify(kinds)} and no grounding`);
const decisions = tail.filter((record) => record.kind === "decision");
if (decisions.length < 3) fail(`the trail holds ${decisions.length} decision records, not the three taken`);
for (const record of tail) {
  const outcome = core.validateAuditRecord(record);
  if (!outcome.ok) fail(`a persisted record does not validate: ${JSON.stringify(outcome.errors)}`);
  if (record.enforcement !== "advisory") fail(`a persisted record is stamped ${record.enforcement}`);
}
ok(`${tail.length} records round-tripped through node:sqlite, all advisory and all well-formed`);

// §2.3: append-only — the store offers no update and no delete.
for (const method of ["update", "delete", "remove", "truncate", "purge"]) {
  if (typeof store[method] === "function") fail(`SqliteAuditStore exposes ${method}() — the trail is not append-only`);
}
ok("SqliteAuditStore exposes no update or delete");

store.close();
rmSync(holder, { recursive: true, force: true });

console.log("harkness node-smoke: PASS");
