import { afterEach, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { findAdrNumberCollisions } from "./check-adr";

const REPO_ROOT = resolve(import.meta.dir, "../..");
const ADR_DIRECTORY = join(REPO_ROOT, "adr");
const INDEX_PATH = join(ADR_DIRECTORY, "INDEX.rn");
const CHECK = resolve(import.meta.dir, "check-adr.ts");
const roots: string[] = [];

function adrFiles(directory: string): string[] {
  return readdirSync(directory, { withFileTypes: true })
    .filter((entry) => entry.isFile() && entry.name.endsWith(".rn"))
    .map((entry) => `adr/${entry.name}`)
    .sort((left, right) => left.localeCompare(right));
}

function missingIndexRows(files: readonly string[], index: string): string[] {
  const indexed = new Set(
    [...index.matchAll(/^file:\s+(adr\/\S+)\s*$/gm)].map((match) => match[1]!),
  );
  return files.filter((file) => !indexed.has(file)).sort((left, right) => left.localeCompare(right));
}

function git(root: string, ...args: string[]): void {
  const result = Bun.spawnSync(["git", ...args], { cwd: root });
  if (result.exitCode !== 0) throw new Error(result.stderr.toString());
}

function repositoryWithIndex(): string {
  const root = mkdtempSync(join(tmpdir(), "adr-index-"));
  roots.push(root);
  git(root, "init", "-q", "-b", "main");
  mkdirSync(join(root, "adr"));
  writeFileSync(join(root, "adr/INDEX.rn"), "#!renown/1.1\n");
  git(root, "add", "adr/INDEX.rn");
  return root;
}

afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

describe("ADR index invariants", () => {
  test("the repository tree has unique four-digit ADR numbers", () => {
    expect(findAdrNumberCollisions(adrFiles(ADR_DIRECTORY))).toEqual([]);
  });

  test("adr/INDEX.rn names every Renown file under adr/", () => {
    expect(missingIndexRows(adrFiles(ADR_DIRECTORY), readFileSync(INDEX_PATH, "utf8"))).toEqual([]);
  });

  test("a fixture with an added ADR and no index row is rejected", () => {
    const fixtureFiles = ["adr/0001-one.rn", "adr/0002-two.rn"];
    const fixtureIndex = `{<record: adr
file: adr/0001-one.rn
status: Proposed
^adr ^index>}`;
    expect(missingIndexRows(fixtureFiles, fixtureIndex)).toEqual(["adr/0002-two.rn"]);
  });

  test("the ADR hook treats adr/INDEX.rn as the registry, not a numbered ADR", () => {
    const result = Bun.spawnSync(["bun", CHECK], { cwd: repositoryWithIndex() });
    expect(result.exitCode).toBe(0);
  });
});
