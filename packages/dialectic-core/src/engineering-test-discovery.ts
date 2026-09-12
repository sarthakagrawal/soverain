import { existsSync, lstatSync, readdirSync, renameSync } from "node:fs";
import { basename, relative, resolve, sep } from "node:path";

export const STAGED_TEST_SUFFIX = ".test.staged.ts";
export const LANDED_TEST_SUFFIX = ".test.ts";
export const RUNNER_TEST_FILE = /[._](?:test|spec)\.(?:[cm]?[jt]sx?)$/u;
export const RUNNER_TEST_PATTERN = "[._](?:test|spec)\\.(?:[cm]?[jt]sx?)$";

export interface EngineeringTestGuardRecord {
  readonly schema: "soverain/dialectic-engineering-test-guard@1";
  readonly root: string;
  readonly pattern: string;
  readonly scanned: number;
  readonly violations: readonly string[];
  readonly ok: boolean;
}

export interface EngineeringTestLandingRecord {
  readonly schema: "soverain/dialectic-engineering-test-land@1";
  readonly staged: string;
  readonly landed: string;
}

function filesUnder(root: string): readonly string[] {
  const files: string[] = [];
  const visit = (directory: string): void => {
    for (const entry of readdirSync(directory, { withFileTypes: true }).sort((left, right) => left.name.localeCompare(right.name))) {
      const path = resolve(directory, entry.name);
      if (entry.isDirectory()) {
        visit(path);
      } else if (entry.isFile() || entry.isSymbolicLink()) {
        files.push(path);
      }
    }
  };
  const directory = resolve(root);
  if (!lstatSync(directory).isDirectory()) throw new Error(`engineering test guard needs a directory: ${directory}`);
  visit(directory);
  return files;
}

export function isRunnerDiscoverableTestFile(path: string): boolean {
  return RUNNER_TEST_FILE.test(basename(path));
}

export function checkEngineeringTestDiscovery(root: string): EngineeringTestGuardRecord {
  const directory = resolve(root);
  const files = filesUnder(directory);
  const violations = files
    .filter(isRunnerDiscoverableTestFile)
    .map((path) => relative(directory, path).split(sep).join("/"));
  return {
    schema: "soverain/dialectic-engineering-test-guard@1",
    root: directory,
    pattern: RUNNER_TEST_PATTERN,
    scanned: files.length,
    violations,
    ok: violations.length === 0,
  };
}

export function landingTestPath(stagedPath: string): string {
  const staged = resolve(stagedPath);
  if (!staged.endsWith(STAGED_TEST_SUFFIX)) {
    throw new Error(`staged test must end with ${STAGED_TEST_SUFFIX}: ${staged}`);
  }
  return `${staged.slice(0, -STAGED_TEST_SUFFIX.length)}${LANDED_TEST_SUFFIX}`;
}

export function landEngineeringTest(stagedPath: string): EngineeringTestLandingRecord {
  const staged = resolve(stagedPath);
  const landed = landingTestPath(staged);
  if (!existsSync(staged)) throw new Error(`staged test does not exist: ${staged}`);
  if (!lstatSync(staged).isFile()) throw new Error(`staged test is not a file: ${staged}`);
  if (existsSync(landed)) throw new Error(`landing destination already exists: ${landed}`);
  renameSync(staged, landed);
  return { schema: "soverain/dialectic-engineering-test-land@1", staged, landed };
}
