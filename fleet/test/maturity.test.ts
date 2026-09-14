import { afterEach, describe, expect, test } from "bun:test";
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { spawnSync } from "node:child_process";
import {
  checkMaturity,
  renderStatusLine,
  run,
  type MaturityRegistryEntry,
} from "../src/maturity.ts";

const roots: string[] = [];

function write(path: string, content: string): void {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, content, "utf8");
}

function git(root: string, ...args: string[]): string {
  const result = spawnSync("git", args, { cwd: root, encoding: "utf8" });
  if (result.status !== 0) throw new Error(result.stderr);
  return result.stdout.trim();
}

function entry(path: string, level: "alpha" | "beta", commit: string, surveyRow = path): MaturityRegistryEntry {
  return {
    path,
    level,
    evidence: {
      suite: { pass: 1, fail: 0, skip: 0, seconds: 0.01, command: `bun test ${path}` },
      gates: [],
      consumers: [],
      readme: true,
    },
    "survey-row": surveyRow,
    "measured-at": { commit, time: "2026-09-13T22:04:08.064Z" },
    "one-fact-that-moves-it-up": "An approving gate.",
  };
}

function exemptEntry(path: string, level: "alpha" | "beta", commit: string): MaturityRegistryEntry & {
  readonly "status-line": { readonly exempt: true; readonly reason: string };
} {
  return {
    ...entry(path, level, commit),
    "status-line": {
      exempt: true,
      reason: "The fixture README is a governed contract outside the maturity projection.",
    },
  };
}

function fixture(): string {
  const root = mkdtempSync(join(tmpdir(), "soverain-maturity-"));
  roots.push(root);
  git(root, "init", "-q");
  git(root, "config", "user.email", "maturity@example.invalid");
  git(root, "config", "user.name", "Maturity Fixture");

  write(join(root, "missing/source.ts"), "export const value = 1;\n");
  write(join(root, "disagreeing/source.ts"), "export const value = 1;\n");
  write(join(root, "stale/source.ts"), "export const value = 1;\n");
  write(join(root, "no-readme/source.ts"), "export const value = 1;\n");
  write(join(root, "clean/source.ts"), "export const value = 1;\n");
  write(join(root, "readme-only/source.ts"), "export const value = 1;\n");
  write(join(root, "exempt/source.ts"), "export const value = 1;\n");
  write(join(root, "orphan/source.ts"), "export const value = 1;\n");
  git(root, "add", "missing", "disagreeing", "stale", "no-readme", "clean", "readme-only", "exempt", "orphan");
  git(root, "commit", "-qm", "fixture: measured state");
  const measured = git(root, "rev-parse", "HEAD");

  const disagreeing = entry("disagreeing", "alpha", measured);
  const stale = entry("stale", "alpha", measured);
  const noReadme = entry("no-readme", "alpha", measured);
  const clean = entry("clean", "beta", measured);
  const readmeOnly = entry("readme-only", "alpha", measured);
  const exempt = exemptEntry("exempt", "alpha", measured);
  const orphan = entry("orphan", "alpha", measured, "");
  write(join(root, "missing/README.md"), `# Missing\n\n${renderStatusLine(entry("missing", "alpha", measured), ".md")}\n`);
  write(join(root, "disagreeing/README.md"), `# Disagreeing\n\n${renderStatusLine(entry("disagreeing", "beta", measured), ".md")}\n`);
  write(join(root, "stale/README.md"), `# Stale\n\n${renderStatusLine(stale, ".md")}\n`);
  write(join(root, "clean/README.rn"), `#!renown/1.1\n# Clean\n\n${renderStatusLine(clean, ".rn")}\n`);
  write(join(root, "readme-only/README.md"), `# README only\n\n${renderStatusLine(readmeOnly, ".md")}\n`);
  write(join(root, "exempt/README.md"), "# Exempt\n\nDataset contract.\n");
  write(join(root, "orphan/README.md"), `# Orphan\n\n${renderStatusLine(orphan, ".md")}\n`);

  const rows = [
    { path: "missing", level: "alpha", readmePath: "missing/README.md" },
    { path: "disagreeing", level: "alpha", readmePath: "disagreeing/README.md" },
    { path: "stale", level: "alpha", readmePath: "stale/README.md" },
    { path: "no-readme", level: "alpha", readmePath: null },
    { path: "clean", level: "beta", readmePath: "clean/README.rn" },
    { path: "readme-only", level: "alpha", readmePath: "readme-only/README.md" },
    { path: "exempt", level: "alpha", readmePath: "exempt/README.md" },
  ];
  write(join(root, "reviews/clean-main/maturity-survey.json"), `${JSON.stringify({ rows }, null, 2)}\n`);
  write(join(root, "maturity.json"), `${JSON.stringify({
    schema: "soverain/maturity-registry@1",
    projects: [
      disagreeing,
      stale,
      noReadme,
      clean,
      readmeOnly,
      exempt,
      orphan,
    ],
  }, null, 2)}\n`);

  write(join(root, "stale/source.ts"), "export const value = 2;\n");
  write(join(root, "readme-only/child/README.rn"), "#!renown/1.1\n# Child README\n");
  git(root, "add", "stale/source.ts", "readme-only/README.md", "readme-only/child/README.rn");
  git(root, "commit", "-qm", "fixture: add source and README-only changes after measurement");
  return root;
}

afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

describe("fleet maturity", () => {
  test("reports one missing entry, one disagreement, one stale project, a missing README, and an uncited entry", () => {
    const issues = checkMaturity(fixture());

    expect(issues.map((issue) => `${issue.kind}:${issue.path}`)).toEqual([
      "status-disagreement:disagreeing",
      "missing-entry:missing",
      "missing-readme:no-readme",
      "missing-survey-row:orphan",
      "stale:stale",
    ]);
  });

  test("check exits one and emits one line per defect", async () => {
    const output: string[] = [];
    const exitCode = await run(["check"], { root: fixture(), write: (text) => output.push(text) });

    expect(exitCode).toBe(1);
    expect(output.join("").trim().split("\n")).toHaveLength(5);
  });

  test("later root and nested README changes stay fresh while a later source commit is stale", async () => {
    const root = fixture();
    const output: string[] = [];
    const exitCode = await run(["check", "--report"], { root, write: (text) => output.push(text) });
    const rendered = output.join("");
    const measured = git(root, "rev-list", "--max-parents=0", "HEAD");
    const latest = git(root, "rev-parse", "HEAD");

    expect(exitCode).toBe(0);
    expect(rendered).toContain(`readme-only\talpha\tfresh\tmeasured-at=${measured}\tlatest-without-readmes=${measured}\t`);
    expect(rendered).toContain(`stale\talpha\tstale\tmeasured-at=${measured}\tlatest-without-readmes=${latest}\t`);
  });

  test("a justified status-line exemption accepts the governed README", () => {
    const issues = checkMaturity(fixture());

    expect(issues.filter((issue) => issue.path === "exempt")).toEqual([]);
  });

  test("report lists every surveyed project and never fails", async () => {
    const output: string[] = [];
    const exitCode = await run(["check", "--report"], { root: fixture(), write: (text) => output.push(text) });
    const rendered = output.join("");

    expect(exitCode).toBe(0);
    for (const path of ["missing", "disagreeing", "stale", "no-readme", "clean", "readme-only", "exempt"]) {
      expect(rendered).toContain(`${path}\t`);
    }
  });

  test("an appended dataset entry is excluded from freshness while a tool change is not", async () => {
    const root = mkdtempSync(join(tmpdir(), "soverain-maturity-append-only-"));
    roots.push(root);
    git(root, "init", "-q");
    git(root, "config", "user.email", "maturity@example.invalid");
    git(root, "config", "user.name", "Maturity Fixture");
    write(join(root, "dataset/runner.ts"), "export const runner = 1;\n");
    git(root, "add", "dataset/runner.ts");
    git(root, "commit", "-qm", "fixture: measured dataset tools");
    const measured = git(root, "rev-parse", "HEAD");
    const dataset = {
      ...entry("dataset", "alpha", measured),
      "freshness-excludes": {
        pathspecs: ["dataset/entries/*.rn"],
        reason: "Appending a captured entry does not change the measured tool suite.",
      },
    };
    write(join(root, "dataset/README.rn"), `#!renown/1.1\n# Dataset\n\n${renderStatusLine(dataset, ".rn")}\n`);
    write(join(root, "reviews/clean-main/maturity-survey.json"), `${JSON.stringify({
      rows: [{ path: "dataset", level: "alpha", readmePath: "dataset/README.rn" }],
    }, null, 2)}\n`);
    write(join(root, "maturity.json"), `${JSON.stringify({
      schema: "soverain/maturity-registry@1",
      projects: [dataset],
    }, null, 2)}\n`);
    write(join(root, "dataset/entries/first.rn"), "#!renown/1.1\n# First entry\n");
    git(root, "add", "dataset/entries/first.rn");
    git(root, "commit", "-qm", "fixture: append captured entry");

    expect(checkMaturity(root)).toEqual([]);
    const output: string[] = [];
    expect(await run(["check", "--report"], { root, write: (text) => output.push(text) })).toBe(0);
    expect(output.join("")).toContain("freshness-excludes=dataset/entries/*.rn");
    expect(output.join("")).toContain("freshness-reason=Appending a captured entry does not change the measured tool suite.");

    write(join(root, "dataset/runner.ts"), "export const runner = 2;\n");
    git(root, "add", "dataset/runner.ts");
    git(root, "commit", "-qm", "fixture: change measured dataset tools");
    expect(checkMaturity(root).map((issue) => `${issue.kind}:${issue.path}`)).toEqual(["stale:dataset"]);
  });
});
