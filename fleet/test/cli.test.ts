import { describe, expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { resolve } from "node:path";

const ROOT = resolve(import.meta.dir, "../..");
const CLI = resolve(ROOT, "fleet/src/cli.ts");

function run(...args: string[]) {
  return spawnSync("bun", [CLI, ...args], { cwd: ROOT, encoding: "utf8" });
}

describe("fleet help", () => {
  test("help and --help print the generated one-shot verb table", () => {
    const command = run("help");
    const flag = run("--help");

    expect(command.status).toBe(0);
    expect(flag.status).toBe(0);
    expect(flag.stderr).toBe("");
    expect(flag.stdout).toBe(command.stdout);

    const lines = command.stdout.trimEnd().split("\n");
    const heading = lines.indexOf("one-shot verbs (ADR-0047):");
    const commands = lines.findIndex((line) => line.startsWith("fleet commands:"));
    const verbs = lines.slice(heading + 1, commands);

    expect(heading).toBe(0);
    expect(commands).toBeGreaterThan(heading + 1);
    expect(verbs.length).toBeGreaterThan(1);
    expect(new Set(verbs).size).toBe(verbs.length);
    expect(verbs.every((line) => /^  \S+$/.test(line))).toBe(true);
    expect(verbs).toContain("  attest");
    expect(verbs).toContain("  findability");
  });
});
