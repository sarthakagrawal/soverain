import { afterEach, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const CHECK = resolve(import.meta.dir, "check-adr.ts");
const roots: string[] = [];

function git(root: string, ...args: string[]): void {
  const result = Bun.spawnSync(["git", ...args], { cwd: root });
  if (result.exitCode !== 0) throw new Error(result.stderr.toString());
}

function adr(number: string, title: string): string {
  return `#!renown/1.1
# ADR-${number}: ${title}

## Status

Proposed

## Context

{<Context. ^context>}

## Decision

{<Decision. ^decision>}

## Consequences

{<Consequences. ^consequence>}
`;
}

function repository(): string {
  const root = mkdtempSync(join(tmpdir(), "adr-collision-"));
  roots.push(root);
  git(root, "init", "-q", "-b", "main");
  mkdirSync(join(root, "adr"));
  writeFileSync(join(root, "adr/0050-one.rn"), adr("0050", "one"));
  writeFileSync(join(root, "adr/0050-two.rn"), adr("0050", "two"));
  git(root, "add", "adr/0050-one.rn", "adr/0050-two.rn");
  return root;
}

afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

describe("ADR number collisions in the staged tree", () => {
  test("the hook blocks two files with one four-digit prefix", () => {
    const result = Bun.spawnSync(["bun", CHECK], { cwd: repository() });
    expect(result.exitCode).toBe(1);
    expect(result.stderr.toString()).toContain("ADR number 0050");
    expect(result.stderr.toString()).toContain("adr/0050-one.rn");
    expect(result.stderr.toString()).toContain("adr/0050-two.rn");
  });

  test("ADR_COLLISION_ALLOW=1 skips only the collision rule", () => {
    const result = Bun.spawnSync(["bun", CHECK], {
      cwd: repository(),
      env: { ...process.env, ADR_COLLISION_ALLOW: "1" },
    });
    expect(result.exitCode).toBe(0);
  });
});
