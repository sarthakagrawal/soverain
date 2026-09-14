import { expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { readdirSync } from "node:fs";
import { join, resolve } from "node:path";

const ROOT = resolve(import.meta.dir, "../..");

/** {<The repository-level runner must exercise canonical tree tests without executing frozen or incomplete verification suites carried as protected-change candidates. The preload emits one visible skip per candidate test file so the omission remains auditable. ^contract ^root-suite ^candidate-boundary>} */
test("the root suite reports staged candidate tests as explicit boundary skips", () => {
  const run = spawnSync(process.execPath, ["test", "fleet/type-change-candidates/staging", "--only-failures"], {
    cwd: ROOT,
    encoding: "utf8",
    timeout: 30_000,
  });
  const output = `${run.stdout ?? ""}\n${run.stderr ?? ""}`;
  expect(run.status).toBe(0);
  expect(output).toContain(" 6 skip");
  expect(output).not.toContain("(fail)");
  expect(output.match(/\^candidate-boundary>/g)).toHaveLength(6);
});

/** {<The standalone Trust sources are verification inputs for an unactivated protected candidate. Root discovery must not execute them against absent staged dependencies, and every omitted file remains visible as a reasoned skip. ^contract ^root-suite ^candidate-boundary>} */
test("the root suite reports standalone Trust candidate tests as explicit boundary skips", () => {
  const directory = join(ROOT, "packages/trust-core/test");
  const expected = readdirSync(directory).filter((name) => name.endsWith(".test.ts")).length;
  const run = spawnSync(process.execPath, ["test", "packages/trust-core/test", "--only-failures"], {
    cwd: ROOT,
    encoding: "utf8",
    timeout: 30_000,
  });
  const output = `${run.stdout ?? ""}\n${run.stderr ?? ""}`;
  expect(run.status).toBe(0);
  expect(output).not.toContain("(fail)");
  expect(output.match(/\^candidate-boundary>/g)).toHaveLength(expected);
  expect(output).toContain("run bun packages/trust-core/test/verify-standalone.ts");
});
