import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { join } from "node:path";
import { canonicalJson } from "../src/will/canonical.ts";
import { evaluateWill, type WillEvaluationInput } from "../src/will/evaluator.ts";

const root = join(import.meta.dir, "../..");
const fixture = join(root, "fleet/examples/will/evaluation.json");
const runner = join(root, "fleet/src/will/replay.ts");

describe("Will deterministic replay", () => {
  test("is byte-identical across Bun and Node", () => {
    const bun = spawnSync("bun", [runner, fixture], { cwd: root, encoding: "utf8" });
    const node = spawnSync("node", ["--no-warnings", runner, fixture], { cwd: root, encoding: "utf8" });
    expect(bun.status).toBe(0); expect(node.status).toBe(0); expect(node.stdout).toBe(bun.stdout);
  });

  test("is invariant to input order", () => {
    const input = JSON.parse(readFileSync(fixture, "utf8")) as WillEvaluationInput;
    const forward = canonicalJson(evaluateWill(input));
    const reverse = canonicalJson(evaluateWill({ ...input, events: [...input.events].reverse() }));
    expect(reverse).toBe(forward);
  });
});
