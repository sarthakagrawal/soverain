import { describe, expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";

import { partitionDiagnostics, type ReachabilityCorpus } from "../src/check-reachability.ts";

const engineeringRoot = resolve(import.meta.dir, "../../..");
const repositoryRoot = findRepositoryRoot();
// Landed form: scratch lives under the OS temp dir, never inside the repository.
const scratchRoot = join(tmpdir(), "x37-only-reachable");

function findRepositoryRoot(): string {
  let directory = import.meta.dir;
  for (let hops = 0; hops < 12; hops += 1) {
    if (existsSync(join(directory, "packages/dialectic-core/src/cli.ts"))) return directory;
    const parent = dirname(directory);
    if (parent === directory) break;
    directory = parent;
  }
  throw new Error("repository root not found");
}

function item(target: string, question: string, answer: string): string {
  return `{<record: comprehension-item\nschema: soverain/comprehension-item@1\ntarget: ${target}\nquestion: ${question}\nanswer: ${answer}\n^comprehension-item>}`;
}

function rag(name: string, prose: string): string {
  return `#!renown/1.1\n# ${name}\n\n{<${prose}>}\n\n${item(name, `What is ${name}?`, "answer")}\n`;
}

function writeCorpus(directory: string, files: Readonly<Record<string, string>>): string {
  mkdirSync(directory, { recursive: true });
  for (const [name, source] of Object.entries(files)) writeFileSync(join(directory, `${name}.rn`), source, "utf8");
  return directory;
}

function scratchDirectory(prefix: string): string {
  mkdirSync(scratchRoot, { recursive: true });
  return mkdtempSync(join(scratchRoot, prefix));
}

function cliOverlay(): { readonly root: string; readonly cli: string } {
  const root = scratchDirectory("x37-cli-");
  // Landed: cli.ts already carries --only-reachable and the patch is not shipped, so the overlay is the repository itself.
  const landedCli = join(repositoryRoot, "packages/dialectic-core/src/cli.ts");
  if (readFileSync(landedCli, "utf8").includes("--only-reachable")) return { root, cli: landedCli };
  const source = join(repositoryRoot, "packages/dialectic-core/src");
  const target = join(root, "packages/dialectic-core/src");
  mkdirSync(target, { recursive: true });
  for (const name of readdirSync(source).filter((entry) => entry.endsWith(".ts"))) {
    writeFileSync(join(target, name), readFileSync(join(source, name)));
  }
  writeFileSync(
    join(target, "check-reachability.ts"),
    readFileSync(join(engineeringRoot, "packages/dialectic-core/src/check-reachability.ts")),
  );
  const patch = join(engineeringRoot, "packages/dialectic-core/src/cli.ts.patch");
  const applied = Bun.spawnSync(["git", "apply", "--no-index", "--unsafe-paths", "-p0", "--directory", root, patch], {
    cwd: repositoryRoot,
    stdout: "pipe",
    stderr: "pipe",
  });
  if (applied.exitCode !== 0) throw new Error(new TextDecoder().decode(applied.stderr));
  return { root, cli: join(root, "packages/dialectic-core/src/cli.ts") };
}

function runCli(cli: string, args: readonly string[]): { readonly exitCode: number; readonly stdout: string; readonly stderr: string } {
  const result = Bun.spawnSync(["bun", "run", cli, ...args], { cwd: repositoryRoot, stdout: "pipe", stderr: "pipe" });
  return {
    exitCode: result.exitCode,
    stdout: new TextDecoder().decode(result.stdout),
    stderr: new TextDecoder().decode(result.stderr),
  };
}

function withoutReachabilityAnnotations(output: string): string {
  const lines = output.split("\n");
  const header = lines.shift();
  if (header === undefined) throw new Error("CLI output has no header");
  const stableHeader = header.replace(/; directory exit [01], reachable exit [01], selected reachable$/u, "");
  return [stableHeader, ...lines.map((line) => line.replace(/^  note /u, "  "))].join("\n");
}

describe("x37 only reachable", () => {
  test("partitions root diagnostics by reachable file", () => {
    const directory = scratchDirectory("x37-partition-");
    try {
      const corpus: ReachabilityCorpus = {
        files: new Map([
          ["root", { name: "root", path: join(directory, "root.rn") }],
          ["orphan", { name: "orphan", path: join(directory, "orphan.rn") }],
        ]),
      };
      const parts = partitionDiagnostics(corpus, [
        { code: "DD008", file: join(directory, "orphan.rn"), line: null, message: "orphan" },
        { code: "DD002", file: join(directory, "orphan.rn"), line: 4, message: "missing" },
      ]);
      expect(parts.reachable).toEqual([]);
      expect(parts.unreachable.map((diagnostic) => diagnostic.code).sort()).toEqual(["DD002", "DD008"]);
    } finally {
      rmSync(directory, { recursive: true, force: true });
    }
  });

  test("preserves diagnostics while selecting the reachable verdict", () => {
    const overlay = cliOverlay();
    const corpus = writeCorpus(join(overlay.root, "corpus"), {
      root: rag("root", "Root is clean"),
      orphan: rag("orphan", "Orphan points to ^missing"),
    });
    try {
      const directory = runCli(overlay.cli, ["check", corpus, "--root", "root", "--json"]);
      expect(directory.exitCode).toBe(1);
      const selected = runCli(overlay.cli, ["check", corpus, "--root", "root", "--only-reachable", "--json"]);
      expect(selected.exitCode).toBe(0);
      const report = JSON.parse(selected.stdout) as {
        readonly diagnostics: readonly { readonly code: string }[];
        readonly reachableDiagnostics: readonly { readonly code: string }[];
        readonly notes: readonly { readonly code: string }[];
        readonly verdicts: { readonly directory: number; readonly reachable: number; readonly selected: string };
      };
      expect(report.diagnostics).toHaveLength(2);
      expect(report.reachableDiagnostics).toEqual([]);
      expect(report.notes.map((diagnostic) => diagnostic.code).sort()).toEqual(["DD002", "DD008"]);
      expect(report.verdicts).toEqual({ directory: 1, reachable: 0, selected: "reachable" });
      const humanDirectory = runCli(overlay.cli, ["check", corpus, "--root", "root"]);
      const humanReachable = runCli(overlay.cli, ["check", corpus, "--root", "root", "--only-reachable"]);
      expect(humanDirectory.exitCode).toBe(1);
      expect(humanReachable.exitCode).toBe(0);
      expect(withoutReachabilityAnnotations(humanReachable.stdout)).toBe(humanDirectory.stdout);
      expect(humanReachable.stdout).toContain("note DD002");
      expect(humanReachable.stdout).toContain("note DD008");
    } finally {
      rmSync(overlay.root, { recursive: true, force: true });
    }
  });

  test("reachable failures still return one and the flag requires a root", () => {
    const overlay = cliOverlay();
    const corpus = writeCorpus(join(overlay.root, "bad-corpus"), {
      root: rag("root", "Root points to ^missing"),
      orphan: rag("orphan", "Orphan is clean"),
    });
    try {
      const selected = runCli(overlay.cli, ["check", corpus, "--root", "root", "--only-reachable", "--json"]);
      expect(selected.exitCode).toBe(1);
      const report = JSON.parse(selected.stdout) as { readonly verdicts: { readonly directory: number; readonly reachable: number; readonly selected: string } };
      expect(report.verdicts).toEqual({ directory: 1, reachable: 1, selected: "reachable" });
      const usage = runCli(overlay.cli, ["check", corpus, "--only-reachable"]);
      expect(usage.exitCode).toBe(2);
      expect(usage.stderr).toContain("--only-reachable needs --root");
    } finally {
      rmSync(overlay.root, { recursive: true, force: true });
    }
  });

  test("keeps an aliased H1 unit failure reachable", () => {
    const overlay = cliOverlay();
    const over = Array.from({ length: 16 }, (_, index) => `w${index}`).join(" ");
    const corpus = writeCorpus(join(overlay.root, "aliased-corpus"), {
      root: rag("root", "Root points to ^soul-x"),
      SOUL: `#!renown/1.1\n# soul-x\n\n{<${over}>}\n\n${item("soul-x", "What is soul-x?", "answer")}\n`,
      orphan: rag("orphan", "Orphan is clean"),
    });
    try {
      const selected = runCli(overlay.cli, ["check", corpus, "--root", "root", "--only-reachable", "--json"]);
      expect(selected.exitCode).toBe(1);
      const report = JSON.parse(selected.stdout) as {
        readonly reachableDiagnostics: readonly { readonly code: string; readonly file: string; readonly line: number | null; readonly message: string }[];
        readonly notes: readonly { readonly code: string }[];
      };
      expect(report.reachableDiagnostics).toEqual([{ code: "DD001", file: join(corpus, "SOUL.rn"), line: 4, message: expect.any(String) }]);
      expect(report.notes.map((diagnostic) => diagnostic.code)).toEqual(["DD008"]);
    } finally {
      rmSync(overlay.root, { recursive: true, force: true });
    }
  });
});
