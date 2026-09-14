import { afterAll, describe, expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const CLI = fileURLToPath(new URL("../src/cli.ts", import.meta.url));
const SCRATCH = mkdtempSync(join(tmpdir(), "renown-check-summary-"));

afterAll(() => {
  rmSync(SCRATCH, { recursive: true, force: true });
});

function run(args: readonly string[]) {
  return spawnSync(process.execPath, [CLI, ...args], { encoding: "utf8" });
}

describe("renown check --summary", () => {
  test("prints the file, source sequence count, and resolved profile only when requested", () => {
    const file = join(SCRATCH, "sample.rn");
    const proseSequenceCount = 3;
    writeFileSync(
      file,
      "#!renown/1.1\n{<first ^fact>}\n{<outer {<inner ^detail>} ^fact>}\n",
    );

    const ordinary = run(["check", file]);
    expect(ordinary.status).toBe(0);
    expect(ordinary.stdout).toBe("");

    const summary = run(["check", file, "--summary"]);
    expect(summary.status).toBe(0);
    expect(summary.stderr).toBe("");
    expect(summary.stdout).toBe(
      `${file}: ok; ${String(proseSequenceCount)} sequences; profile markdown\n`,
    );
  });

  test("keeps JSON one-line and includes summary data only on successful opt-in", () => {
    const file = join(SCRATCH, "json.rn");
    writeFileSync(file, "#!renown/1.1\n{<one ^fact>}\n");

    const ordinary = run(["check", file, "--json"]);
    const summarized = run(["check", file, "--json", "--summary"]);
    expect(ordinary.status).toBe(0);
    expect(summarized.status).toBe(0);
    expect(ordinary.stdout.split("\n")).toHaveLength(2);
    expect(summarized.stdout.split("\n")).toHaveLength(2);
    expect(JSON.parse(String(ordinary.stdout))).not.toHaveProperty("summary");
    expect(JSON.parse(String(summarized.stdout)).summary).toEqual({
      file,
      sequences: 1,
      profile: "markdown",
    });
  });

  test("does not print a success summary for an invalid document", () => {
    const file = join(SCRATCH, "broken.rn");
    writeFileSync(file, "#!renown/1.1\n{<unclosed\n");

    const result = run(["check", file, "--summary"]);
    expect(result.status).toBe(1);
    expect(result.stdout).toBe("");
    expect(result.stderr).toContain("error RN001");
    expect(result.stderr).not.toContain(": ok;");
  });
});
