import { describe, expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

import {
  checkEngineeringTestDiscovery,
  isRunnerDiscoverableTestFile,
  landEngineeringTest,
  landingTestPath,
  RUNNER_TEST_FILE,
  STAGED_TEST_SUFFIX,
} from "../src/engineering-test-discovery.ts";

// Landed form of x63's staged test (dialectic/engineering/x63-staged-test-discovery/…/engineering-test-discovery.test.staged.ts,
// landed by the verb it tests): the staged copy overlaid its module and a cli patch onto a copy of the package and ran the
// runner over its own staged tree; the landed test runs ../src/cli.ts directly, keeps its fixtures under the system tmpdir,
// and asks the repository's own engineering tree to be clean — the guard the root runs before every landing, kept as a test.
const REPOSITORY_ROOT = resolve(import.meta.dir, "../../..");
const CLI = resolve(import.meta.dir, "../src/cli.ts");
const SCRATCH_ROOT = mkdtempSync(join(tmpdir(), "x63-engineering-test-discovery-"));

function scratchDirectory(name: string): string {
  const directory = join(SCRATCH_ROOT, name);
  rmSync(directory, { recursive: true, force: true });
  mkdirSync(directory, { recursive: true });
  return directory;
}

function runCli(args: readonly string[]): { readonly status: number | null; readonly stdout: string; readonly stderr: string } {
  const result = spawnSync(process.execPath, ["run", CLI, ...args], { cwd: REPOSITORY_ROOT, encoding: "utf8" });
  return { status: result.status, stdout: result.stdout, stderr: result.stderr };
}

describe("staged engineering test discovery", () => {
  test("matches the measured terminal runner names only", () => {
    expect(RUNNER_TEST_FILE.test("a.test.ts")).toBe(true);
    expect(isRunnerDiscoverableTestFile("e_test.ts")).toBe(true);
    expect(isRunnerDiscoverableTestFile("f.spec.ts")).toBe(true);
    expect(isRunnerDiscoverableTestFile("h_spec.ts")).toBe(true);
    expect(isRunnerDiscoverableTestFile("test.ts")).toBe(false);
    expect(isRunnerDiscoverableTestFile("b.staged-test.ts")).toBe(false);
    expect(isRunnerDiscoverableTestFile("c.test.staged.ts")).toBe(false);
    expect(isRunnerDiscoverableTestFile("d.test-staged.ts")).toBe(false);
    expect(isRunnerDiscoverableTestFile("g.tested.ts")).toBe(false);
  });

  test("guard reports a discoverable file and leaves the staged suffix clean", () => {
    const fixture = scratchDirectory("guard-fixture");
    try {
      writeFileSync(join(fixture, "visible.test.ts"), "export {}\n", "utf8");
      writeFileSync(join(fixture, "hidden.test.staged.ts"), "export {}\n", "utf8");
      writeFileSync(join(fixture, "other.ts"), "export {}\n", "utf8");

      const blocked = checkEngineeringTestDiscovery(fixture);
      expect(blocked.ok).toBe(false);
      expect(blocked.violations).toEqual(["visible.test.ts"]);

      rmSync(join(fixture, "visible.test.ts"));
      const clean = checkEngineeringTestDiscovery(fixture);
      expect(clean.ok).toBe(true);
      expect(clean.violations).toEqual([]);
    } finally {
      rmSync(fixture, { recursive: true, force: true });
    }
  });

  test("landing renames only the terminal staged suffix and preserves bytes", () => {
    const fixture = scratchDirectory("landing-fixture");
    try {
      const staged = join(fixture, `sample${STAGED_TEST_SUFFIX}`);
      const bytes = "export const preserved = 'bytes'\n";
      writeFileSync(staged, bytes, "utf8");

      expect(landingTestPath(staged)).toBe(join(fixture, "sample.test.ts"));
      const landed = landEngineeringTest(staged);
      expect(landed.landed).toBe(join(fixture, "sample.test.ts"));
      expect(existsSync(staged)).toBe(false);
      expect(readFileSync(landed.landed, "utf8")).toBe(bytes);
    } finally {
      rmSync(fixture, { recursive: true, force: true });
    }
  });

  test("landing refuses to overwrite an existing destination", () => {
    const fixture = scratchDirectory("landing-conflict");
    try {
      const staged = join(fixture, "sample.test.staged.ts");
      const landed = join(fixture, "sample.test.ts");
      writeFileSync(staged, "staged\n", "utf8");
      writeFileSync(landed, "existing\n", "utf8");

      expect(() => landEngineeringTest(staged)).toThrow("landing destination already exists");
      expect(readFileSync(staged, "utf8")).toBe("staged\n");
      expect(readFileSync(landed, "utf8")).toBe("existing\n");
    } finally {
      rmSync(fixture, { recursive: true, force: true });
    }
  });

  test("CLI guard and landing verbs preserve exit and JSON records", () => {
    const root = scratchDirectory("cli-fixture");
    try {
      const engineering = join(root, "dialectic/engineering");
      mkdirSync(join(engineering, "fixture"), { recursive: true });
      const visible = join(engineering, "fixture/visible.test.ts");
      writeFileSync(visible, "export {}\n", "utf8");

      const blocked = runCli(["engineering-test-guard", engineering, "--json"]);
      expect(blocked.status, blocked.stderr).toBe(1);
      expect(JSON.parse(blocked.stdout)).toMatchObject({ ok: false, violations: ["fixture/visible.test.ts"] });

      rmSync(visible);
      const clean = runCli(["engineering-test-guard", engineering, "--json"]);
      expect(clean.status, clean.stderr).toBe(0);
      expect(JSON.parse(clean.stdout)).toMatchObject({ ok: true, violations: [] });

      const staged = join(engineering, "fixture/landing.test.staged.ts");
      writeFileSync(staged, "export const landed = true\n", "utf8");
      const landed = runCli(["engineering-test-land", staged, "--json"]);
      expect(landed.status, landed.stderr).toBe(0);
      expect(JSON.parse(landed.stdout)).toMatchObject({ landed: join(engineering, "fixture/landing.test.ts") });
      expect(existsSync(join(engineering, "fixture/landing.test.ts"))).toBe(true);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  test("the repository's engineering tree carries no runner-discoverable test", () => {
    const report = checkEngineeringTestDiscovery(join(REPOSITORY_ROOT, "dialectic/engineering"));
    expect(report.violations).toEqual([]);
    expect(report.ok).toBe(true);
  });
});
