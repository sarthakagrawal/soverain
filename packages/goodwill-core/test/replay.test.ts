import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { join } from "node:path";
import { canonicalJson, evaluateGoodwill, type GoodwillEvaluationInput } from "../src/index.ts";

const root = join(import.meta.dir, "../../..");
const fixture = join(root, "fleet/examples/goodwill/evaluation.json");
const runner = join(root, "packages/goodwill-core/test/replay-runner.mjs");

describe("Goodwill deterministic replay", () => {
  test("is byte-identical across Bun and Node", () => {
    const build = spawnSync("bunx", ["tsc", "-b", "packages/goodwill-core"], { cwd: root, encoding: "utf8" });
    expect(build.status).toBe(0);
    const bun = spawnSync("bun", [runner, fixture], { cwd: root, encoding: "utf8" });
    const node = spawnSync("node", ["--no-warnings", runner, fixture], { cwd: root, encoding: "utf8" });
    expect(bun.status).toBe(0); expect(node.status).toBe(0); expect(node.stdout).toBe(bun.stdout);
  });

  test("is invariant to input order", () => {
    const input = JSON.parse(readFileSync(fixture, "utf8")) as GoodwillEvaluationInput;
    const forward = canonicalJson(evaluateGoodwill(input));
    const reverse = canonicalJson(evaluateGoodwill({ ...input, events: [...input.events].reverse() }));
    expect(reverse).toBe(forward);
  });

  test("conflicting idempotency evidence is fail-closed and order-independent", () => {
    const input = JSON.parse(readFileSync(fixture, "utf8")) as GoodwillEvaluationInput;
    const first = input.events[0]!;
    const conflict = { ...first, eventId: `${first.eventId}:conflict`, rationale: "A conflicting replay must not win by arrival order." } as typeof first;
    const forward = canonicalJson(evaluateGoodwill({ ...input, events: [first, conflict, ...input.events.slice(1)] }));
    const reverse = canonicalJson(evaluateGoodwill({ ...input, events: [...input.events.slice(1).reverse(), conflict, first] }));
    expect(JSON.parse(forward).status).toBe("insufficient"); expect(reverse).toBe(forward);
  });
});
