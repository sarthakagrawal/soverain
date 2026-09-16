#!/usr/bin/env node
/**
 * {<Plain-Node smoke of the four R2 packages: `@soverain/renown-algebra`, `@soverain/renown-identity`,
 * `@soverain/renown-calibrate`, `@soverain/renown-embed`.  Contract: specs/contracts/r2-interfaces.rn
 * §6.3 — build all four with `tsc -b packages/renown-{algebra,identity,calibrate,embed}` (project
 * references pull in `renown-core`/`renown-index` transitively), import each package's `dist/` root
 * under stock Node, and exercise one pure op per package. Same rationale as `node-smoke-r1.mjs`: `bun
 * test` always resolves `@soverain/*` to TypeScript source via the `bun` export condition (ADR-0005
 * §3), so nothing in the suite proves the *shipped* `dist/` artifact loads under a runtime that only
 * sees the `default` condition — that is this file's whole job.  Node builtins only, no dependencies,
 * no network, no writes outside `dist/`. ^contract>}
 */
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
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
const PACKAGES = ["renown-algebra", "renown-identity", "renown-calibrate", "renown-embed"];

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

// ── 1. build: `tsc -b` over all four packages' own project references ──────
// (project references pull `renown-core`/`renown-index` in transitively)

const targets = PACKAGES.map((pkg) => `packages/${pkg}`);
const build = spawnSync(TSC_BIN, ["-b", ...targets], { cwd: ROOT_DIR, encoding: "utf8" });
if (build.error) fail(`could not run \`tsc -b ${targets.join(" ")}\`: ${build.error.message}`);
if (build.status !== 0) {
  process.stderr.write((build.stdout ?? "") + (build.stderr ?? ""));
  fail(`\`tsc -b ${targets.join(" ")}\` exited ${build.status} — dist/ is not buildable`);
}
console.log(`renown R2 node-smoke (dist via node ${process.versions.node})`);
ok(`tsc -b ${targets.join(" ")} exited 0`);
for (const pkg of PACKAGES) {
  if (!existsSync(distEntry(pkg))) fail(`the build succeeded but ${distEntry(pkg)} is missing`);
}

// ── 2. every package's dist root imports under stock node ──────────────────

const algebra = await import(pathToFileURL(distEntry("renown-algebra")).href);
const identity = await import(pathToFileURL(distEntry("renown-identity")).href);
const calibrate = await import(pathToFileURL(distEntry("renown-calibrate")).href);
const embed = await import(pathToFileURL(distEntry("renown-embed")).href);
const renownIndex = await import(pathToFileURL(distEntry("renown-index")).href);
ok(`all four dist/ roots imported: ${PACKAGES.join(", ")}`);

// ── 3. one pure op per package (§6.3) ───────────────────────────────────────

// renown-algebra: parse an infix expression.
{
  const outcome = algebra.parseInfix("written(deadpan)");
  if (!outcome.ok) fail(`renown-algebra: parseInfix failed: ${JSON.stringify(outcome.errors)}`);
  if (outcome.ast.schema !== "renown-algebra/1") fail("renown-algebra: parseInfix did not produce a renown-algebra/1 AST");
  if (outcome.ast.expr.op !== "written") fail("renown-algebra: parseInfix did not parse the written() expression");
  ok(`renown-algebra: parseInfix("written(deadpan)") → ${outcome.ast.schema}`);
}

// renown-identity: read a card fixture (the acme card, three versions).
{
  const CORPUS = new URL("fixtures/renown-identity/entity-corpus/", import.meta.url);
  const registryText = readFileSync(fileURLToPath(new URL("renown-registry.json", CORPUS)), "utf8");
  const layer = renownIndex.parseRegistryFile(registryText);
  if (!layer.ok) fail(`renown-identity: the entity-corpus registry fixture did not parse: ${JSON.stringify(layer.errors)}`);
  const merged = renownIndex.mergeRegistryLayers([layer.layer]);
  if (!merged.ok) fail(`renown-identity: the entity-corpus registry fixture did not merge: ${JSON.stringify(merged.errors)}`);
  const cardPath = "entities/e_acme-corp.rn";
  const cardSource = readFileSync(fileURLToPath(new URL(cardPath, CORPUS)), "utf8");
  const outcome = identity.readCard(cardSource, cardPath, "e_acme-corp", merged.environment);
  if (!outcome.ok) fail(`renown-identity: readCard failed on the acme card fixture: ${JSON.stringify(outcome.findings)}`);
  if (outcome.card.versions.length !== 3) fail(`renown-identity: expected 3 versions on the acme card, got ${outcome.card.versions.length}`);
  ok(`renown-identity: readCard(${cardPath}) → ${outcome.card.versions.length} versions`);
}

// renown-calibrate: compute a Brier block from literal rows.
{
  const envOutcome = renownIndex.mergeRegistryLayers([
    {
      dimensions: [
        { name: "confidence", scale: "probability", encoding: "unit", domain: { lo: "0", hi: "1", loClosed: true, hiClosed: true } },
      ],
      tags: [],
      entities: [],
      propositions: [{ handle: "prop_smoke", card: null }],
      adapters: [],
      poolPolicies: [],
    },
  ]);
  if (!envOutcome.ok) fail(`renown-calibrate: literal registry layer did not merge: ${JSON.stringify(envOutcome.errors)}`);
  const rows = {
    documents: [],
    sequences: [],
    fullPairs: [],
    occurrences: [
      { occ_id: "o1", doc_id: "d1", seq_id: "s1", carrier_occ: null, name: "prop_smoke", depth: 0, modifier_kind: null, lo: null, dimension: null, source_lo: 0 },
      { occ_id: "o2", doc_id: "d1", seq_id: "s1", carrier_occ: null, name: "confidence", depth: 0, modifier_kind: "scalar", lo: "0.7", dimension: "confidence", source_lo: 1 },
      { occ_id: "o3", doc_id: "d1", seq_id: "s1", carrier_occ: null, name: "outcome", depth: 0, modifier_kind: "scalar", lo: "1", dimension: "outcome", source_lo: 2 },
    ],
  };
  const outcome = calibrate.calibrate(rows, envOutcome.environment, { dimension: "confidence", outcome: "outcome" });
  if (!outcome.ok) fail(`renown-calibrate: calibrate() failed on literal rows: ${JSON.stringify(outcome.errors)}`);
  if (outcome.result.samples !== 1) fail(`renown-calibrate: expected 1 sample, got ${outcome.result.samples}`);
  const expectedBrier = (0.7 - 1) * (0.7 - 1);
  if (Math.abs(outcome.result.brier - expectedBrier) > 1e-12) fail(`renown-calibrate: brier ${outcome.result.brier} !== ${expectedBrier}`);
  ok(`renown-calibrate: calibrate() on 1 literal sample → brier ${outcome.result.brier}`);
}

// renown-embed: compute a reference vector and cosine.
{
  const near = embed.charNgramVector("the annual emissions review", 64);
  const far = embed.charNgramVector("a recipe for lemon cake", 64);
  const same = embed.cosine(near, near);
  const distinct = embed.cosine(near, far);
  if (Math.abs(same - 1) > 1e-9) fail(`renown-embed: cosine(v, v) should be 1, got ${same}`);
  if (!(distinct < same)) fail("renown-embed: an unrelated text scored no lower than the identical one");
  ok(`renown-embed: charNgramVector + cosine(v, v) = ${same}, cosine(v, w) = ${distinct.toFixed(4)}`);
}

console.log("renown R2 node-smoke: PASS");
