#!/usr/bin/env bun
/**
 * Diff-scoped test runner with SQLite cache.
 *
 * 1. Computes deps_hash from package.json + bun.lock + tsconfig.json
 * 2. Gets staged .ts files
 * 3. Maps source files → test files (convention + manifest overrides)
 * 4. Checks cache for passing results
 * 5. Runs only uncached/failed tests
 * 6. Caches passing results
 * 7. Outputs structured JSON
 */

import { Database } from "bun:sqlite";
import type { TaskId } from "../schema";
import { createDb } from "../db";
import { getCurrentSubtask } from "../repository";

export interface ScopedTestResult {
  passing_tests: number;
  total_tests: number;
  cached_files: string[];
  ran_files: string[];
  test_output: string;
  all_passed: boolean;
}

export interface TestManifest {
  overrides: Record<string, string[]>;
}

// ─── Cache Database ──────────────────────────────────────────────────────────

export function createTestCacheDb(path = ".test-cache.sqlite"): Database {
  const db = new Database(path, { create: true });
  db.run("PRAGMA journal_mode = WAL");
  db.run(`
    CREATE TABLE IF NOT EXISTS test_results (
      test_file TEXT NOT NULL,
      source_hash TEXT NOT NULL,
      deps_hash TEXT NOT NULL,
      passed INTEGER NOT NULL,
      total INTEGER NOT NULL,
      ran_at TEXT NOT NULL,
      PRIMARY KEY (test_file, source_hash, deps_hash)
    )
  `);
  return db;
}

// ─── Hash Utilities ──────────────────────────────────────────────────────────

export async function computeFileHash(filePath: string): Promise<string> {
  const file = Bun.file(filePath);
  if (!(await file.exists())) return "";
  const content = await file.arrayBuffer();
  const hasher = new Bun.CryptoHasher("sha256");
  hasher.update(new Uint8Array(content));
  return hasher.digest("hex");
}

export async function computeDepsHash(repoRoot: string): Promise<string> {
  const files = ["package.json", "bun.lock", "tsconfig.json"];
  const hasher = new Bun.CryptoHasher("sha256");
  for (const file of files) {
    const f = Bun.file(`${repoRoot}/${file}`);
    if (await f.exists()) {
      hasher.update(new Uint8Array(await f.arrayBuffer()));
    }
  }
  return hasher.digest("hex");
}

export async function computeSourceHash(files: string[]): Promise<string> {
  const hasher = new Bun.CryptoHasher("sha256");
  for (const file of files.sort()) {
    const f = Bun.file(file);
    if (await f.exists()) {
      hasher.update(new Uint8Array(await f.arrayBuffer()));
    }
  }
  return hasher.digest("hex");
}

// ─── Source-to-Test Mapping ──────────────────────────────────────────────────

export function mapSourceToTests(
  sourceFile: string,
  manifest?: TestManifest,
): string[] {
  // Check manifest overrides first
  if (manifest?.overrides[sourceFile]) {
    return manifest.overrides[sourceFile];
  }

  // Skip test files themselves
  if (sourceFile.endsWith(".test.ts")) {
    return [sourceFile];
  }

  // Convention: foo.ts → foo.test.ts
  const testFile = sourceFile.replace(/\.ts$/, ".test.ts");
  return [testFile];
}

export function getTestFilesForStagedFiles(
  stagedFiles: string[],
  repoRoot: string,
  manifest?: TestManifest,
): string[] {
  const testFiles = new Set<string>();

  for (const file of stagedFiles) {
    if (!file.endsWith(".ts")) continue;

    const mapped = mapSourceToTests(file, manifest);
    for (const testFile of mapped) {
      testFiles.add(`${repoRoot}/${testFile}`);
    }
  }

  return [...testFiles];
}

// ─── Cache Operations ────────────────────────────────────────────────────────

export function getCachedResult(
  db: Database,
  testFile: string,
  sourceHash: string,
  depsHash: string,
): { passed: number; total: number } | null {
  const row = db
    .query(
      "SELECT passed, total FROM test_results WHERE test_file = ? AND source_hash = ? AND deps_hash = ?",
    )
    .get(testFile, sourceHash, depsHash) as { passed: number; total: number } | null;
  return row;
}

export function cacheResult(
  db: Database,
  testFile: string,
  sourceHash: string,
  depsHash: string,
  passed: number,
  total: number,
): void {
  db.run(
    `INSERT OR REPLACE INTO test_results (test_file, source_hash, deps_hash, passed, total, ran_at)
     VALUES (?, ?, ?, ?, ?, ?)`,
    [testFile, sourceHash, depsHash, passed, total, new Date().toISOString()],
  );
}

export function wipeCacheForDepsChange(db: Database): void {
  db.run("DELETE FROM test_results");
}

// ─── Parse bun test output ───────────────────────────────────────────────────

export function parseTestOutput(output: string): { pass: number; fail: number; total: number } {
  const passMatch = output.match(/(\d+)\s+pass/);
  const failMatch = output.match(/(\d+)\s+fail/);
  const expectMatch = output.match(/(\d+)\s+expect/);

  const pass = passMatch ? parseInt(passMatch[1]!, 10) : 0;
  const fail = failMatch ? parseInt(failMatch[1]!, 10) : 0;
  const total = expectMatch ? parseInt(expectMatch[1]!, 10) : pass + fail;

  return { pass, fail, total: total || 1 };
}

// ─── Declared-Suite Runner (managed worktrees) ───────────────────────────────

/**
 * Run exactly the current subtask's declared test_suite and count passes from
 * it. This is the gate for managed worktrees: counting whatever staged tests
 * happen to run would let a subagent inflate the pass count with unrelated
 * (or self-authored trivial) tests.
 */
export async function runDeclaredSuite(
  repoRoot: string,
  taskId: string,
): Promise<ScopedTestResult> {
  const db = createDb();
  const subtask = getCurrentSubtask(db, taskId as TaskId);
  if (subtask.isErr()) {
    return {
      passing_tests: 0,
      total_tests: 1,
      cached_files: [],
      ran_files: [],
      test_output: `Could not load current subtask: ${subtask.error}`,
      all_passed: false,
    };
  }

  const suiteRel = subtask.value.test_suite;
  const suitePath = `${repoRoot}/${suiteRel}`;
  if (!(await Bun.file(suitePath).exists())) {
    return {
      passing_tests: 0,
      total_tests: subtask.value.number_of_tests,
      cached_files: [],
      ran_files: [],
      test_output: `Declared test suite not found: ${suiteRel}`,
      all_passed: false,
    };
  }

  const proc = Bun.spawnSync(["bun", "test", suitePath], { cwd: repoRoot });
  const output =
    new TextDecoder().decode(proc.stdout) + new TextDecoder().decode(proc.stderr);
  const parsed = parseTestOutput(output);

  return {
    passing_tests: parsed.pass,
    total_tests: parsed.total,
    cached_files: [],
    ran_files: [suiteRel],
    test_output: output,
    all_passed: parsed.fail === 0 && parsed.pass > 0,
  };
}

// ─── Main Runner ─────────────────────────────────────────────────────────────

export async function runScopedTests(repoRoot: string): Promise<ScopedTestResult> {
  const cacheDb = createTestCacheDb(`${repoRoot}/.test-cache.sqlite`);
  const depsHash = await computeDepsHash(repoRoot);

  // Check if deps changed — wipe cache
  const existingEntry = cacheDb
    .query("SELECT deps_hash FROM test_results LIMIT 1")
    .get() as { deps_hash: string } | null;

  if (existingEntry && existingEntry.deps_hash !== depsHash) {
    wipeCacheForDepsChange(cacheDb);
  }

  // Get staged files
  const stagedOutput = new TextDecoder().decode(
    Bun.spawnSync(["git", "diff", "--cached", "--name-only", "--diff-filter=ACMR"]).stdout,
  ).trim();

  const stagedFiles = stagedOutput ? stagedOutput.split("\n").filter(Boolean) : [];

  // Load manifest if exists
  let manifest: TestManifest | undefined;
  const manifestFile = Bun.file(`${repoRoot}/test-manifest.json`);
  if (await manifestFile.exists()) {
    try {
      manifest = await manifestFile.json();
    } catch {
      // Ignore malformed manifest
    }
  }

  // Map to test files
  const testFiles = getTestFilesForStagedFiles(stagedFiles, repoRoot, manifest);

  // Filter to only existing test files
  const existingTestFiles: string[] = [];
  for (const tf of testFiles) {
    if (await Bun.file(tf).exists()) {
      existingTestFiles.push(tf);
    }
  }

  if (existingTestFiles.length === 0) {
    // No test files to run — run full suite as fallback
    const proc = Bun.spawnSync(["bun", "test"], { cwd: repoRoot });
    const output = new TextDecoder().decode(proc.stdout) + new TextDecoder().decode(proc.stderr);
    const parsed = parseTestOutput(output);

    return {
      passing_tests: parsed.pass,
      total_tests: parsed.total,
      cached_files: [],
      ran_files: ["(full suite)"],
      test_output: output,
      all_passed: parsed.fail === 0 && parsed.pass > 0,
    };
  }

  const cachedFiles: string[] = [];
  const toRun: string[] = [];
  let cachedPassing = 0;
  let cachedTotal = 0;

  for (const testFile of existingTestFiles) {
    // Compute source hash: test file + the source files it tests
    const relPath = testFile.replace(`${repoRoot}/`, "");
    const sourceFile = relPath.replace(/\.test\.ts$/, ".ts");
    const hashFiles = [testFile];
    if (await Bun.file(`${repoRoot}/${sourceFile}`).exists()) {
      hashFiles.push(`${repoRoot}/${sourceFile}`);
    }
    const sourceHash = await computeSourceHash(hashFiles);

    const cached = getCachedResult(cacheDb, relPath, sourceHash, depsHash);
    if (cached && cached.passed === cached.total && cached.total > 0) {
      cachedFiles.push(relPath);
      cachedPassing += cached.passed;
      cachedTotal += cached.total;
    } else {
      toRun.push(testFile);
    }
  }

  let testOutput = "";
  let ranPassing = 0;
  let ranTotal = 0;

  if (toRun.length > 0) {
    const proc = Bun.spawnSync(["bun", "test", ...toRun], { cwd: repoRoot });
    testOutput = new TextDecoder().decode(proc.stdout) + new TextDecoder().decode(proc.stderr);
    const parsed = parseTestOutput(testOutput);
    ranPassing = parsed.pass;
    ranTotal = parsed.total;

    // Cache results per test file (simplified: if all passed, cache each)
    if (parsed.fail === 0 && parsed.pass > 0) {
      for (const testFile of toRun) {
        const relPath = testFile.replace(`${repoRoot}/`, "");
        const sourceFile = relPath.replace(/\.test\.ts$/, ".ts");
        const hashFiles = [testFile];
        if (await Bun.file(`${repoRoot}/${sourceFile}`).exists()) {
          hashFiles.push(`${repoRoot}/${sourceFile}`);
        }
        const sourceHash = await computeSourceHash(hashFiles);
        // Approximate: distribute evenly (not perfect but functional)
        cacheResult(cacheDb, relPath, sourceHash, depsHash, ranPassing, ranTotal);
      }
    }
  }

  const totalPassing = cachedPassing + ranPassing;
  const totalTests = cachedTotal + ranTotal;
  const allPassed = totalPassing >= totalTests && totalTests > 0;

  if (cachedFiles.length > 0) {
    testOutput = `[Cached: ${cachedFiles.length} file(s) with ${cachedPassing}/${cachedTotal} tests]\n` + testOutput;
  }

  cacheDb.close();

  return {
    passing_tests: totalPassing,
    total_tests: totalTests,
    cached_files: cachedFiles,
    ran_files: toRun.map((f) => f.replace(`${repoRoot}/`, "")),
    test_output: testOutput,
    all_passed: allPassed,
  };
}

// ─── CLI entry point ─────────────────────────────────────────────────────────

if (import.meta.main) {
  const repoRoot = new TextDecoder().decode(
    Bun.spawnSync(["git", "rev-parse", "--show-toplevel"]).stdout,
  ).trim();

  const argv = process.argv;
  const taskIdIdx = argv.indexOf("--task-id");
  const taskId = taskIdIdx !== -1 ? argv[taskIdIdx + 1] : null;
  const outIdx = argv.indexOf("--out");
  const outFile = outIdx !== -1 ? argv[outIdx + 1] : null;

  const result = taskId
    ? await runDeclaredSuite(repoRoot, taskId)
    : await runScopedTests(repoRoot);

  // Structured JSON for the pre-commit hook: to a file when --out is given
  // (immune to stray stdout/stderr noise), always echoed to stdout
  if (outFile) {
    await Bun.write(outFile, JSON.stringify(result));
  }
  console.log(JSON.stringify(result));

  if (!result.all_passed) {
    process.exit(1);
  }
}
