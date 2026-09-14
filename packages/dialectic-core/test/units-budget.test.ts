import { afterAll, describe, expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const CLI = resolve(import.meta.dir, "../src/cli.ts");
const SCRATCH = mkdtempSync(join(tmpdir(), "dialectic-units-budget-"));

afterAll(() => {
  rmSync(SCRATCH, { recursive: true, force: true });
});

function run(args: readonly string[]) {
  return spawnSync(process.execPath, [CLI, ...args], {
    cwd: SCRATCH,
    encoding: "utf8",
  });
}

describe("dialectic units --budget", () => {
  test("prints each prose sequence's remaining word budget without changing default output", () => {
    const file = join(SCRATCH, "sample.rn");
    writeFileSync(file, "#!renown/1.1\n# sample\n\n{<one two three ^fact>}\n", "utf8");

    const ordinary = run(["units", file]);
    expect(ordinary.status).toBe(0);
    expect(ordinary.stderr).toBe("");
    expect(ordinary.stdout).toBe(
      `${file}: 1 prose sequences, max 4 units, 0 over 15\n` +
      "  ok      L   4 depth 0   4 = 3w + 1r + 0s  one two three\n",
    );

    const budget = run(["units", file, "--budget"]);
    expect(budget.status).toBe(0);
    expect(budget.stderr).toBe("");
    expect(budget.stdout).toContain("4 = 3w + 1r + 0s  11w remaining  one two three");
  });

  test("adds remainingWords only when JSON is requested with the flag", () => {
    const file = join(SCRATCH, "json.rn");
    writeFileSync(file, "#!renown/1.1\n# sample\n\n{<one two three ^fact>}\n", "utf8");

    const ordinary = run(["units", file, "--json"]);
    const budget = run(["units", file, "--json", "--budget"]);
    expect(ordinary.status).toBe(0);
    expect(budget.status).toBe(0);
    const ordinaryCount = JSON.parse(String(ordinary.stdout))[0].counts[0];
    const budgetCount = JSON.parse(String(budget.stdout))[0].counts[0];
    expect(ordinaryCount).not.toHaveProperty("remainingWords");
    expect(budgetCount.remainingWords).toBe(11);
  });
});
