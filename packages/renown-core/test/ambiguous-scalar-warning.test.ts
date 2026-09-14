import { describe, expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const CORE_CLI = fileURLToPath(new URL("../src/cli.ts", import.meta.url));
const INDEX_CLI = fileURLToPath(new URL("../../renown-index/src/cli.ts", import.meta.url));

function check(cli: string, file: string, json = false) {
  const result = spawnSync(process.execPath, [cli, "check", file, ...(json ? ["--json"] : [])], {
    encoding: "utf8",
  });
  return { code: result.status, stdout: result.stdout ?? "", stderr: result.stderr ?? "" };
}

const directory = mkdtempSync(join(tmpdir(), "renown-rnw01-"));

function fixture(name: string, rag: string): string {
  const file = join(directory, name);
  writeFileSync(file, `#!renown/1.1\n{<A named law. ^${rag}>}\n`);
  return file;
}

describe("RNW01 ambiguous bare scalar warning", () => {
  test("both check front doors warn without changing stdout or the success exit", () => {
    const file = fixture("ambiguous.rn", "lf-w3");
    for (const cli of [CORE_CLI, INDEX_CLI]) {
      const human = check(cli, file);
      expect(human.code).toBe(0);
      expect(human.stdout).toBe("");
      expect(human.stderr).toContain("warning RNW01");
      expect(human.stderr).toContain("^lf-w3");
      expect(human.stderr).toContain("^lf-w[3]");

      const json = check(cli, file, true);
      expect(json.code).toBe(0);
      expect(JSON.parse(json.stdout)).toEqual({ ok: true, diagnostics: [] });
      expect(json.stderr).toContain("warning RNW01");
    }
  });

  test("explicit scalars, digit name segments, and bare names stay warning-free", () => {
    for (const [name, rag] of [
      ["explicit.rn", "lf-w[3]"],
      ["segment.rn", "lf-w-3"],
      ["bare.rn", "lf-w"],
    ] as const) {
      const result = check(INDEX_CLI, fixture(name, rag));
      expect(result.code).toBe(0);
      expect(result.stderr).toBe("");
    }
  });
});
