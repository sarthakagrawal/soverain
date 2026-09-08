import { describe, expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

import { chainArgs, checkChains, digestFile, readChain, writeChains } from "./chains.ts";
import { loadRegistry, parseRegistry } from "./registry.ts";

const REPO = resolve(import.meta.dir, "..", "..", "..");

/** The fixture spine reads its number from .local/probe-value when that file exists, so a test can move the reading without moving the bytes the chain pins. */
export const FIXTURE_SPINE = `const v = (() => { try { return require("node:fs").readFileSync("research/stack-sprints/.local/probe-value", "utf8").trim(); } catch { return "1"; } })();\nprocess.stdout.write("SPRINT-EVIDENCE: measured\\n{<record: reading-summary\\nsprint: probe\\nvalue: " + v + "\\n^reading-summary>}\\n");\n`;
export function setProbeValue(root: string, value: string): void {
  mkdirSync(join(root, "research", "stack-sprints", ".local"), { recursive: true });
  writeFileSync(join(root, "research", "stack-sprints", ".local", "probe-value"), value);
}

export function fixtureRoot(spineSource = FIXTURE_SPINE, probeExtra = ""): string {
  const root = mkdtempSync(join(tmpdir(), "ss-root-"));
  mkdirSync(join(root, "research", "stack-sprints", "spines"), { recursive: true });
  mkdirSync(join(root, "research", "stack-sprints", "tissues"), { recursive: true });
  writeFileSync(join(root, "research", "stack-sprints", "spines", "probe.ts"), spineSource);
  writeFileSync(join(root, "research", "stack-sprints", "tissues", "probe.rn"), "#!renown/1.1\n# Tissue\n\n{<Fail when value is above zero. ^bar>}\n");
  writeFileSync(
    join(root, "research", "stack-sprints", "registry.rn"),
    [
      "#!renown/1.1",
      "# Registry",
      "",
      "{<record: sprint",
      "noun: probe",
      "spine: research/stack-sprints/spines/probe.ts",
      "tissue: research/stack-sprints/tissues/probe.rn",
      "metric: things",
      "unit: count",
      "direction: lower",
      "bar: 0",
      "cadence: daily",
      "timeout-ms: 20000",
      "example: fixture",
      "status: live",
      ...(probeExtra ? [probeExtra.trimEnd()] : []),
      "^sprint>}",
      "",
      "{<record: sprint",
      "noun: later",
      "spine: research/stack-sprints/spines/later.ts",
      "tissue: research/stack-sprints/tissues/later.rn",
      "metric: things",
      "unit: count",
      "direction: higher",
      "bar: none",
      "cadence: weekly",
      "timeout-ms: 20000",
      "example: fixture",
      "status: owed",
      "^sprint>}",
      "",
    ].join("\n"),
  );
  return root;
}

describe("the registry", () => {
  test("parses live and owed entries and checks paths only for live ones", () => {
    const root = fixtureRoot();
    const { entries, issues } = loadRegistry(root);
    expect(issues).toEqual([]);
    expect(entries.map((e) => [e.noun, e.status, e.bar])).toEqual([
      ["probe", "live", 0],
      ["later", "owed", null],
    ]);
    expect(entries[0]!.timeoutMs).toBe(20000);
  });

  test("a bad noun, a bad direction, a missing spine and a duplicate are issues, not silent skips", () => {
    const src = [
      "{<record: sprint\nnoun: Bad Noun\nspine: x\ntissue: y\nmetric: m\nunit: u\ndirection: lower\nbar: 0\ncadence: daily\ntimeout-ms: 1\nexample: e\nstatus: live\n^sprint>}",
      "{<record: sprint\nnoun: sideways\nspine: research/stack-sprints/spines/probe.ts\ntissue: research/stack-sprints/tissues/probe.rn\nmetric: m\nunit: u\ndirection: sideways\nbar: 0\ncadence: daily\ntimeout-ms: 1\nexample: e\nstatus: live\n^sprint>}",
      "{<record: sprint\nnoun: ghost\nspine: research/stack-sprints/spines/ghost.ts\ntissue: research/stack-sprints/tissues/probe.rn\nmetric: m\nunit: u\ndirection: lower\nbar: 0\ncadence: daily\ntimeout-ms: 1\nexample: e\nstatus: live\n^sprint>}",
      "{<record: sprint\nnoun: twin\nspine: research/stack-sprints/spines/probe.ts\ntissue: research/stack-sprints/tissues/probe.rn\nmetric: m\nunit: u\ndirection: lower\nbar: 0\ncadence: daily\ntimeout-ms: 1\nexample: e\nstatus: live\n^sprint>}",
      "{<record: sprint\nnoun: twin\nspine: research/stack-sprints/spines/probe.ts\ntissue: research/stack-sprints/tissues/probe.rn\nmetric: m\nunit: u\ndirection: lower\nbar: 0\ncadence: daily\ntimeout-ms: 1\nexample: e\nstatus: live\n^sprint>}",
    ].join("\n\n");
    const { entries, issues } = parseRegistry(src, fixtureRoot());
    expect(issues.map((i) => i.noun)).toEqual(expect.arrayContaining(["Bad Noun", "sideways", "ghost", "twin"]));
    expect(issues.find((i) => i.noun === "ghost")!.message).toContain("does not exist");
    expect(entries.map((e) => e.noun)).toEqual([]);
  });

  test("the real registry parses clean against this repository", () => {
    const { entries, issues } = loadRegistry(REPO);
    expect(issues).toEqual([]);
    expect(entries.filter((e) => e.status === "live").length).toBeGreaterThanOrEqual(1);
    expect(entries.some((e) => e.noun === "duplicate-shapes" && e.status === "owed")).toBe(true);
  });
});

describe("chains", () => {
  test("a chain pins the spine's bytes, carries the tissue and the harness args, and skips owed entries", () => {
    const root = fixtureRoot();
    const { written, skipped } = writeChains(root);
    expect(written).toEqual(["probe"]);
    expect(skipped).toEqual(["later"]);
    const chain = readChain(root, "probe")!;
    const step = chain.steps[0]!;
    expect(String(step.spine.digest)).toBe(createHash("sha256").update(FIXTURE_SPINE).digest("hex"));
    expect(String(step.spine.digest)).toBe(digestFile(join(root, "research", "stack-sprints", "spines", "probe.ts")));
    expect([...step.spine.args]).toEqual(chainArgs("probe", root));
    expect([...step.spine.args]).toContain("--sdk-digest");
    expect([...step.spine.args][5]).toBe("none"); // a fixture root carries no harness
    expect(step.tissue).toContain("Fail when value is above zero");
    expect(readFileSync(join(root, "research", "stack-sprints", "chains", "probe.sprint.json"), "utf8")).toContain('"schema":"sprint/definition@1"');
    expect(checkChains(root).drift).toEqual([]);
  });

  test("changing the spine or the tissue after pinning is drift the check reports", () => {
    const root = fixtureRoot();
    writeChains(root);
    writeFileSync(join(root, "research", "stack-sprints", "spines", "probe.ts"), FIXTURE_SPINE + "// changed\n");
    expect(checkChains(root).drift.map((d) => d.reason)).toEqual(["spine bytes changed since the chain was built"]);
    writeChains(root);
    writeFileSync(join(root, "research", "stack-sprints", "tissues", "probe.rn"), "#!renown/1.1\n# T\n\n{<Different. ^bar>}\n");
    expect(checkChains(root).drift.map((d) => d.reason)).toEqual(["tissue text changed since the chain was built"]);
  });

  test("a change to the spine SDK is drift, because every spine imports it at run time", () => {
    const root = fixtureRoot();
    writeChains(root);
    expect(checkChains(root).drift).toEqual([]);
    mkdirSync(join(root, "research", "stack-sprints", "harness"), { recursive: true });
    writeFileSync(join(root, "research", "stack-sprints", "harness", "evidence.ts"), "export const changed = 1;\n");
    expect(checkChains(root).drift.map((d) => d.reason)).toEqual(["spine SDK (harness/evidence.ts or records.ts) changed since the chain was built"]);
    writeChains(root);
    expect(checkChains(root).drift).toEqual([]);
    expect(readChain(root, "probe")!.steps[0]!.spine.args[5]).not.toBe("none");
  });

  test("a fail-on line in the registry becomes part of the gate, and changing it is drift", () => {
    const root = fixtureRoot(FIXTURE_SPINE, "fail-on: bar-crossed\n");
    writeChains(root);
    expect(checkChains(root).drift).toEqual([]);
    const chainText = readFileSync(join(root, "research", "stack-sprints", "chains", "probe.sprint.json"), "utf8");
    expect(chainText).toContain("bar-crossed");
    const reg = join(root, "research", "stack-sprints", "registry.rn");
    writeFileSync(reg, readFileSync(reg, "utf8").replace("fail-on: bar-crossed\n", ""));
    expect(checkChains(root).drift.map((d) => d.reason)).toEqual(["gate rule (fail-on) changed since the chain was built"]);
    writeFileSync(reg, readFileSync(reg, "utf8").replace("status: live\n^sprint>}", "status: live\nfail-on: measured\n^sprint>}"));
    expect(loadRegistry(root).issues.map((i) => i.message)).toEqual(expect.arrayContaining([expect.stringContaining("not a promotable evidence tag")]));
  });

  test("a missing chain file is drift with the fix named", () => {
    const root = fixtureRoot();
    expect(checkChains(root).drift[0]!.reason).toContain("run chains.ts");
  });
});
