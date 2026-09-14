import { afterAll, describe, expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";

import { markdownHeadings } from "../src/chain.ts";
import { countHeadings } from "../src/headings.ts";

// Landed form of x22's staged test (dialectic/engineering/x22-unpriced-heading/…/test/headings.test.ts): the staged
// copy overlaid its chain.ts, headings.ts and a cli patch onto a copy of the package under the staged tree; the landed
// test runs ../src/cli.ts in the scratch directory it is given and keeps its fixtures under the system tmpdir. The arms
// test reads the two frozen build corpora from the repository tree — files a clone carries, not refs.
const REPOSITORY_ROOT = resolve(import.meta.dir, "../../..");
const CLI = resolve(import.meta.dir, "../src/cli.ts");
const SCRATCH_ROOT = mkdtempSync(join(tmpdir(), "x22-headings-"));
const MAX_CAPTURE_BYTES = 16 * 1024 * 1024;
afterAll(() => {
  rmSync(SCRATCH_ROOT, { recursive: true, force: true });
});

function headingWords(count: number): string {
  return Array.from({ length: count }, (_, index) => "word" + index).join(" ");
}

function document(headingCount: number, sequence = "{<one>}"): string {
  return ["#!renown/1.1", "# root", "## " + headingWords(headingCount), "", sequence, ""].join("\n");
}

function withScratch<T>(run: (root: string) => T): T {
  const root = mkdtempSync(join(SCRATCH_ROOT, "run-"));
  try {
    return run(root);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

function git(root: string, args: readonly string[]): string {
  const result = spawnSync("git", [...args], { cwd: root, encoding: "utf8" });
  if (result.status !== 0) throw new Error("git failed: " + String(result.stderr ?? ""));
  return String(result.stdout ?? "");
}

function stage(root: string, path: string, source: string): void {
  const target = join(root, path);
  mkdirSync(dirname(target), { recursive: true });
  writeFileSync(target, source, "utf8");
  git(root, ["add", "--", path]);
}

/** The landed CLI runs where it is told to; the staged copy built an overlaid runtime here. */
function runtimeAt(root: string): string {
  return root;
}

function runCli(runtime: string, args: readonly string[], maxBuffer = MAX_CAPTURE_BYTES) {
  return spawnSync(process.execPath, [CLI, ...args], {
    cwd: runtime,
    encoding: "utf8",
    maxBuffer,
  });
}

function shellQuote(value: string): string {
  return "'" + value.replaceAll("'", "'\\''") + "'";
}

function runCliPiped(runtime: string, args: readonly string[], maxBuffer = MAX_CAPTURE_BYTES): Promise<{ readonly status: number | null; readonly stdout: Buffer; readonly stderr: Buffer; readonly error: Error | undefined }> {
  const command = [
    shellQuote(process.execPath),
    shellQuote(CLI),
    ...args.map(shellQuote),
    "|",
    "cat",
  ].join(" ");
  const result = spawnSync("sh", ["-c", command], { cwd: runtime, maxBuffer });
  return Promise.resolve({
    status: result.status,
    stdout: Buffer.from(result.stdout ?? ""),
    stderr: Buffer.from(result.stderr ?? ""),
    error: result.error,
  });
}

async function withScratchAsync<T>(run: (root: string) => Promise<T>): Promise<T> {
  const root = mkdtempSync(join(SCRATCH_ROOT, "run-"));
  try {
    return await run(root);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

function scratchRepository(base: string): { root: string; runtime: string } {
  const root = mkdtempSync(join(base, "repository-"));
  git(root, ["init", "--quiet"]);
  git(root, ["config", "user.email", "test@example.invalid"]);
  git(root, ["config", "user.name", "Dialectic Test"]);
  writeFileSync(join(root, "seed.txt"), "seed\n", "utf8");
  git(root, ["add", "seed.txt"]);
  git(root, ["commit", "--quiet", "-m", "seed"]);
  return { root, runtime: runtimeAt(root) };
}

function headingWordsFromCli(result: ReturnType<typeof runCli>): number {
  const reports = JSON.parse(String(result.stdout)) as readonly { readonly headingWords: number }[];
  return reports.reduce((total, report) => total + report.headingWords, 0);
}

describe("heading measurements", () => {
  test("a heading carrying a whole sentence emits DD028", () => {
    const result = countHeadings("# " + headingWords(16) + "\n");
    expect(result.headingCount).toBe(1);
    expect(result.headingWords).toBe(16);
    expect(result.notes).toHaveLength(1);
    expect(result.notes[0]).toMatchObject({ code: "DD028", line: 1 });
  });

  test("a short heading is silent", () => {
    const result = countHeadings("# short title\n");
    expect(result.headingCount).toBe(1);
    expect(result.headingWords).toBe(2);
    expect(result.notes).toEqual([]);
  });

  test("a hash inside a fenced code block is not a heading", () => {
    const source = ["~~~markdown", "# hidden", "~~~", ""].join("\n");
    expect(markdownHeadings(source)).toEqual([]);
    expect(countHeadings(source).headingCount).toBe(0);
  });

  test("an H1 is counted separately", () => {
    const result = countHeadings("# root title\n\n## child section\n");
    expect(result.headings.map((heading) => heading.level)).toEqual([1, 2]);
    expect(result.headingCount).toBe(2);
    expect(result.headingWords).toBe(4);
  });

  test("exactly fifteen heading units is silent and sixteen fires", () => {
    const result = countHeadings("# " + headingWords(15) + "\n\n## " + headingWords(16) + "\n");
    expect(result.headings.map((heading) => heading.units)).toEqual([15, 16]);
    expect(result.notes).toHaveLength(1);
    expect(result.notes[0]!.line).toBe(3);
  });

  test("heading measurement reuses the chain markdown parser", () => {
    const source = "~~~markdown\n# hidden\n~~~\n\n# visible heading\n";
    expect(countHeadings(source).headings.map((heading) => heading.text)).toEqual(
      markdownHeadings(source).map((heading) => heading.text),
    );
  });

  test("the CLI JSON carries heading details and DD028 without failing", () => withScratch((scratch) => {
    const runtime = runtimeAt(scratch);
    const file = join(scratch, "sample.rn");
    writeFileSync(file, document(16), "utf8");
    const result = runCli(runtime, ["units", file, "--headings", "--json"]);
    expect(result.status).toBe(0);
    const report = (JSON.parse(String(result.stdout)) as readonly {
      readonly headingCount: number;
      readonly headingWords: number;
      readonly headings: readonly { readonly level: number; readonly words: number }[];
      readonly headingNotes: readonly { readonly code: string }[];
    }[])[0]!;
    expect(report.headingCount).toBe(2);
    expect(report.headingWords).toBe(17);
    expect(report.headings.map((heading) => heading.level)).toEqual([1, 2]);
    expect(report.headings[1]!.words).toBe(16);
    expect(report.headingNotes.map((note) => note.code)).toEqual(["DD028"]);
  }));

  test("piped directory JSON reaches the reader byte-for-byte", () => withScratchAsync(async (scratch) => {
    const runtime = runtimeAt(scratch);
    const corpus = join(scratch, "corpus");
    const fileCount = 220;
    mkdirSync(corpus, { recursive: true });
    for (let index = 0; index < fileCount; index += 1) {
      writeFileSync(join(corpus, `file-${String(index).padStart(3, "0")}.rn`), document(16), "utf8");
    }
    const args = ["units", corpus, "--headings", "--json"];
    const produced = runCli(runtime, args);
    expect(produced.status).toBe(0);
    expect(produced.error).toBeUndefined();
    const producedBytes = Buffer.from(String(produced.stdout), "utf8");
    const received = await runCliPiped(runtime, args);
    expect(received.status).toBe(0);
    expect(received.error).toBeUndefined();
    expect(received.stderr.toString("utf8")).toBe("");
    expect(received.stdout).toEqual(producedBytes);
    expect(JSON.parse(received.stdout.toString("utf8"))).toHaveLength(fileCount);
    expect(received.stdout.byteLength).toBeGreaterThan(65536);
  }));

  test("a piped capture error is reported", () => withScratchAsync(async (scratch) => {
    const runtime = runtimeAt(scratch);
    const file = join(scratch, "sample.rn");
    writeFileSync(file, document(16), "utf8");
    const result = await runCliPiped(runtime, ["units", file, "--headings", "--json"], 1);
    expect(result.status).toBeNull();
    expect(result.error).toMatchObject({ code: "ENOBUFS" });
  }));

  test("repaired arms remain distinguishable", () => withScratch((scratch) => {
    const runtime = runtimeAt(scratch);
    const armA = join(REPOSITORY_ROOT, "dialectic/build-a/rag-hegelian-dialectic");
    const armB = join(REPOSITORY_ROOT, "dialectic/build-b/rag-hegelian-dialectic");
    const resultA = runCli(runtime, ["units", armA, "--headings", "--json"]);
    const resultB = runCli(runtime, ["units", armB, "--headings", "--json"]);
    expect(resultA.status).toBe(0);
    expect(resultB.status).toBe(0);
    const wordsA = headingWordsFromCli(resultA);
    const wordsB = headingWordsFromCli(resultB);
    expect(wordsA).not.toBe(wordsB);
    process.stdout.write("arms-after-repair: build-a headingWords=" + wordsA + "; build-b headingWords=" + wordsB + "; distinguishable\n");
  }));

  test("staged mode reports DD028 beside an over-limit sequence without making the note blocking", () => withScratch((scratch) => {
    const repository = scratchRepository(scratch);
    const legal = document(16);
    stage(repository.root, "rags/sample.rn", legal);
    const note = runCli(repository.runtime, ["units", "--staged"]);
    expect(note.status).toBe(0);
    expect(note.stdout).toContain("NOTE DD028");

    stage(repository.root, "rags/sample.rn", document(16, "{<" + headingWords(16) + ">}"));
    const over = runCli(repository.runtime, ["units", "--staged"]);
    expect(over.status).toBe(1);
    expect(over.stdout).toContain("OVER");
    expect(over.stdout).toContain("NOTE DD028");
    const json = runCli(repository.runtime, ["units", "--staged", "--json"]);
    expect(json.status).toBe(1);
    const report = (JSON.parse(String(json.stdout)) as readonly {
      readonly headingCount: number;
      readonly headingNotes: readonly { readonly code: string }[];
      readonly violations: readonly { readonly code: string }[];
    }[])[0]!;
    expect(report.headingCount).toBe(2);
    expect(report.headingNotes.map((note) => note.code)).toEqual(["DD028"]);
    expect(report.violations.map((violation) => violation.code)).toEqual(["DD001"]);
  }));
});
