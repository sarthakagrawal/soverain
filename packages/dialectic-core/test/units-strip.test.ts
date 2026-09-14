import { afterAll, describe, expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const CLI = resolve(import.meta.dir, "../src/cli.ts");
const SCRATCH = mkdtempSync(join(tmpdir(), "dialectic-units-strip-"));

afterAll(() => {
  rmSync(SCRATCH, { recursive: true, force: true });
});

function run(args: readonly string[]) {
  return spawnSync(process.execPath, [CLI, ...args], {
    cwd: SCRATCH,
    encoding: "utf8",
  });
}

describe("dialectic units --strip", () => {
  test("shows the prose projection beside each count without changing default output", () => {
    const file = join(SCRATCH, "sample.rn");
    writeFileSync(
      file,
      "#!renown/1.1\n# sample\n\n{<outer before {<inner words ^inner>} outer after ^outer>}\n",
      "utf8",
    );

    const ordinary = run(["units", file]);
    expect(ordinary.status).toBe(0);
    expect(ordinary.stderr).toBe("");
    expect(ordinary.stdout).toContain("outer before outer after");
    expect(ordinary.stdout).not.toContain("outer before inner words outer after");

    const strip = run(["units", file, "--strip"]);
    expect(strip.status).toBe(0);
    expect(strip.stderr).toBe("");
    expect(strip.stdout).toContain("outer before inner words outer after");

    const projection = run(["units", file, "--projection"]);
    expect(strip.stdout).toBe(projection.stdout);
  });
});
