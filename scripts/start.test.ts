import { describe, expect, test } from "bun:test";
import { existsSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";

const REPO_ROOT = resolve(import.meta.dir, "..");
const START_PATH = join(REPO_ROOT, "START.rn");

interface RunResult {
  readonly exitCode: number;
  readonly output: string;
}

function run(args: readonly string[]): RunResult {
  const result = Bun.spawnSync({
    cmd: ["bun", ...args],
    cwd: REPO_ROOT,
    stdout: "pipe",
    stderr: "pipe",
  });
  const output = `${result.stdout.toString()}${result.stderr.toString()}`;
  return { exitCode: result.exitCode, output };
}

function extractPathTokens(source: string): readonly string[] {
  const withoutPragma = source.split("\n").slice(1).join("\n");
  const matches = withoutPragma.match(
    /(?<![\w.-])(?:[A-Za-z0-9._-]+\/)+(?:[A-Za-z0-9._-]+)?|(?<![\w/.-])[A-Za-z0-9_-]+\.(?:rn|md|json|ts)(?![\w/.-])/g,
  ) ?? [];
  const indexPaths = [...withoutPragma.matchAll(/\^index\(([A-Za-z0-9_-]+)\((rn|md)\)\)/g)]
    .map((match) => `${match[1]}.${match[2]}`);
  return [...new Set([...matches, ...indexPaths])].sort();
}

describe("START.rn", () => {
  test("is one screen and every named path exists", () => {
    const source = readFileSync(START_PATH, "utf8");
    const paths = extractPathTokens(source);
    const missing = paths.filter((path) => !existsSync(join(REPO_ROOT, path)));

    expect(source.trimEnd().split("\n").length).toBeLessThan(60);
    expect(paths.length).toBeGreaterThan(0);
    expect(missing).toEqual([]);
  });

  test("passes Renown validation", () => {
    const result = run([
      "run",
      "packages/renown-index/src/cli.ts",
      "check",
      "START.rn",
      "--profile",
      "markdown",
    ]);

    expect(result.exitCode, result.output).toBe(0);
  });

  test("has zero fifteen-unit violations", () => {
    const result = run([
      "run",
      "packages/dialectic-core/src/cli.ts",
      "units",
      "START.rn",
    ]);

    expect(result.exitCode, result.output).toBe(0);
    expect(result.output).not.toContain("DD001");
  });
});
