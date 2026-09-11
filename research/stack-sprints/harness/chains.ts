import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";

import { all, has, not, type Rule } from "../../../packages/soverain-kernel/src/index.ts";
import { canonicalChain, parseSprintChain, sprintChain, sprintStep, type SprintChain } from "../../../packages/sprint-core/src/index.ts";
import { loadRegistry, type SprintEntry } from "./registry.ts";

/**
 * {<A chain is sprint-core's own definition, one step per sprint: the spine pinned by
 * the sha256 of its bytes, the gate `has(evidence, measured)`, the tissue file's text as
 * the tissue. The chain file is generated from the registry and the spine; it is never
 * edited, and a spine whose bytes moved since the chain was built is DRIFT — cycle.ts
 * refuses to run it until this script runs again. That refusal is the pin working, not a
 * defect: an unpinned probe is a probe whose readings cannot be attributed. ^contract ^pin ^drift>}
 */
export const READINGS_DIR = "research/stack-sprints/readings";
export const CHAINS_DIR = "research/stack-sprints/chains";

export function digestFile(path: string): string {
  return createHash("sha256").update(readFileSync(path)).digest("hex");
}

/**
 * {<The spine SDK every spine imports at run time. sprint-core's pin covers one artifact — the
 * spine file — and nothing it imports, so a change to evidence.ts would change every spine's
 * output with no drift anywhere. The SDK's digest therefore rides in the chain args: a changed
 * SDK is a changed arg, a changed arg is drift, and drift is refused until chains.ts runs again.
 * Spines ignore the arg. A root without a harness (a test fixture) digests to `none`. ^contract ^pin-the-imports>}
 */
export const SDK_FILES = ["research/stack-sprints/harness/evidence.ts", "research/stack-sprints/harness/records.ts"];

export function sdkDigest(root: string): string {
  const h = createHash("sha256");
  let any = false;
  for (const rel of SDK_FILES) {
    const p = join(root, rel);
    if (!existsSync(p)) continue;
    any = true;
    h.update(rel).update("\u0000").update(readFileSync(p)).update("\u0000");
  }
  return any ? h.digest("hex") : "none";
}

export function chainArgs(noun: string, root: string): string[] {
  return ["--root", ".", "--ledger", `${READINGS_DIR}/${noun}.rn`, "--sdk-digest", sdkDigest(root)];
}

/**
 * {<The gate. `measured` must be present, and the `fail-on` set must not be present in full.
 * `fail-on` names one evidence SET, not a list of alternatives: the gate fails only when every
 * tag in it is present together, because that conjunction is exactly what a standing FAIL was
 * judged on. A single tag is the common case and reads the same either way. That is Klint's
 * conversion, one evidence set at a time. ^contract ^gate ^ratchet ^conjunction>}
 */
export function gateRule(entry: SprintEntry): Rule {
  const measured = has("evidence", "measured");
  if (entry.failOn.length === 0) return measured;
  const tags = entry.failOn.map((t) => has("evidence", t));
  return all(measured, not(tags.length === 1 ? tags[0]! : all(...tags)));
}

export function buildChain(root: string, entry: SprintEntry): SprintChain {
  const digest = digestFile(join(root, entry.spine));
  const tissue = readFileSync(join(root, entry.tissue), "utf8");
  const step = sprintStep({
    noun: entry.noun,
    spine: { artifact: entry.spine, digest, args: chainArgs(entry.noun, root) },
    tissue,
    print: gateRule(entry),
    guidance: `${entry.metric} (${entry.unit}, ${entry.direction} is better)`,
  });
  return sprintChain(entry.noun, [step]);
}

export interface Drift {
  noun: string;
  reason: string;
}

export function readChain(root: string, noun: string, chainsDir = join(root, CHAINS_DIR)): SprintChain | null {
  const path = join(chainsDir, `${noun}.sprint.json`);
  if (!existsSync(path)) return null;
  const parsed = parseSprintChain(JSON.parse(readFileSync(path, "utf8")));
  if (!parsed.ok) throw new Error(`${path}: ${parsed.errors.map((e) => `${e.code} ${e.message}`).join("; ")}`);
  return parsed.chain;
}

/** Why a stored chain no longer describes its spine, tissue or args — or null when it does. */
export function chainDrift(root: string, entry: SprintEntry, chainsDir = join(root, CHAINS_DIR)): Drift | null {
  const chain = readChain(root, entry.noun, chainsDir);
  if (chain === null) return { noun: entry.noun, reason: "no chain file; run chains.ts" };
  const step = chain.steps[0]!;
  const spinePath = join(root, entry.spine);
  if (!existsSync(spinePath)) return { noun: entry.noun, reason: `spine ${entry.spine} missing` };
  if (step.spine.artifact !== entry.spine) return { noun: entry.noun, reason: `chain pins ${step.spine.artifact}, registry names ${entry.spine}` };
  if (step.spine.digest !== digestFile(spinePath)) return { noun: entry.noun, reason: "spine bytes changed since the chain was built" };
  const tissue = readFileSync(join(root, entry.tissue), "utf8");
  if (step.tissue !== tissue) return { noun: entry.noun, reason: "tissue text changed since the chain was built" };
  const expected = chainArgs(entry.noun, root);
  const actual = [...step.spine.args];
  if (JSON.stringify(actual) !== JSON.stringify(expected)) {
    const sdkMoved = actual.length === expected.length && actual.every((a, i) => a === expected[i] || (i > 0 && actual[i - 1] === "--sdk-digest"));
    return { noun: entry.noun, reason: sdkMoved ? "spine SDK (harness/evidence.ts or records.ts) changed since the chain was built" : "chain args differ from the harness convention" };
  }
  if (canonicalChain(chain) !== canonicalChain(buildChain(root, entry))) return { noun: entry.noun, reason: "gate rule (fail-on) changed since the chain was built" };
  return null;
}

export function writeChains(root: string, registryPath?: string, chainsDir = join(root, CHAINS_DIR)): { written: string[]; skipped: string[]; issues: string[] } {
  const { entries, issues } = loadRegistry(root, registryPath);
  mkdirSync(chainsDir, { recursive: true });
  const written: string[] = [];
  const skipped: string[] = [];
  for (const entry of entries) {
    if (entry.status !== "live") {
      skipped.push(entry.noun);
      continue;
    }
    const chain = buildChain(root, entry);
    writeFileSync(join(chainsDir, `${entry.noun}.sprint.json`), `${canonicalChain(chain)}\n`, "utf8");
    written.push(entry.noun);
  }
  return { written, skipped, issues: issues.map((i) => `${i.noun}: ${i.message}`) };
}

export function checkChains(root: string, registryPath?: string, chainsDir = join(root, CHAINS_DIR)): { drift: Drift[]; issues: string[] } {
  const { entries, issues } = loadRegistry(root, registryPath);
  const drift: Drift[] = [];
  for (const entry of entries) {
    if (entry.status !== "live") continue;
    const d = chainDrift(root, entry, chainsDir);
    if (d !== null) drift.push(d);
  }
  return { drift, issues: issues.map((i) => `${i.noun}: ${i.message}`) };
}

if (import.meta.main) {
  const root = resolve(import.meta.dir, "..", "..", "..");
  if (process.argv.includes("--check")) {
    const { drift, issues } = checkChains(root);
    for (const i of issues) console.error(`registry: ${i}`);
    for (const d of drift) console.log(`DRIFT ${d.noun}: ${d.reason}`);
    if (drift.length === 0 && issues.length === 0) console.log("every live chain is current");
    process.exit(drift.length + issues.length > 0 ? 1 : 0);
  }
  const { written, skipped, issues } = writeChains(root);
  for (const i of issues) console.error(`registry: ${i}`);
  console.log(`pinned ${written.length} chain(s): ${written.join(", ")}${skipped.length ? `; owed, not pinned: ${skipped.join(", ")}` : ""}`);
  process.exit(issues.length > 0 ? 1 : 0);
}
