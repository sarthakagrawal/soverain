import { afterEach, describe, expect, test } from "bun:test";
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { spawnSync } from "node:child_process";
import { renderStatusLine, run, type MaturityRegistryEntry } from "../src/maturity.ts";
import { compileEqual } from "../../scripts/compile-equal.ts";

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

function oldEntry(path: string, commit: string): MaturityRegistryEntry {
  return {
    path,
    level: "experiment",
    evidence: {
      suite: { pass: 0, fail: 1, skip: 0, seconds: 1, command: `bun test ${path}` },
      gates: [],
      consumers: [],
      readme: true,
    },
    "survey-row": path,
    "measured-at": { commit, time: "2026-09-13T00:00:00.000Z" },
    "one-fact-that-moves-it-up": "A green suite.",
  };
}

function fixture(): { root: string; survey: string; measured: string } {
  const root = mkdtempSync(join(tmpdir(), "soverain-maturity-refresh-"));
  roots.push(root);
  git(root, "init", "-q");
  git(root, "config", "user.email", "maturity@example.invalid");
  git(root, "config", "user.name", "Maturity Fixture");
  write(join(root, "rn-project/source.ts"), "export const rn = true;\n");
  write(join(root, "packages/md-project/source.ts"), "export const md = true;\n");
  git(root, "add", "rn-project", "packages/md-project");
  git(root, "commit", "-qm", "fixture: measured state");
  const measured = git(root, "rev-parse", "HEAD");

  const rnOld = oldEntry("rn-project", measured);
  const mdOld = oldEntry("packages/md-project", measured);
  write(join(root, "rn-project/README.rn"), `#!renown/1.1\n# RN project\n\n{<RN definition stays byte-identical. ^definition>}\n\n${renderStatusLine(rnOld, ".rn")}\n\n{<RN body stays byte-identical. ^fact>}\n`);
  write(join(root, "packages/md-project/README.rn"), `#!renown/1.1\n# Markdown project\n\n{<Markdown introduction stays byte-identical. ^definition>}\n\n{<${renderStatusLine(mdOld, ".md")} ^maturity ^status-line>}\n\n{<Markdown body stays byte-identical. ^fact>}\n`);
  write(join(root, "packages/md-project/README.md"), `# Markdown project\n\nMarkdown introduction stays byte-identical.\n\n${renderStatusLine(mdOld, ".md")}\n\nMarkdown body stays byte-identical.\n`);
  write(join(root, "maturity.json"), `${JSON.stringify({
    $schema: "fleet/schemas/maturity.schema.json",
    schema: "soverain/maturity-registry@1",
    projects: [rnOld, mdOld],
  }, null, 2)}\n`);

  const measuredAt = { commit: measured, time: "2026-09-14T02:38:00.000Z" };
  const rows = [
    {
      path: "rn-project",
      level: "beta",
      suite: { pass: 7, fail: 0, skip: 1, seconds: 2.5, command: "bun test rn-project" },
      gates: ["reviews/gates/rn.rn"],
      consumers: ["consumer/rn.ts"],
      readme: true,
      readmePath: "rn-project/README.rn",
      moveUp: "A settled governing ADR.",
      measuredAt,
    },
    {
      path: "packages/md-project",
      level: "alpha",
      suite: { pass: 3, fail: 1, skip: 0, seconds: 1.25, command: "bun test packages/md-project" },
      gates: [],
      consumers: ["consumer/md.ts", "consumer/md-2.ts"],
      readme: true,
      readmePath: "packages/md-project/README.md",
      moveUp: "A green owned suite and approving gate.",
      measuredAt,
    },
  ];
  const survey = join(root, "fixture-survey.json");
  write(survey, `${JSON.stringify({ schema: "soverain/maturity-survey@1", measuredAt, rows }, null, 2)}\n`);
  return { root, survey, measured };
}

afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

describe("fleet maturity refresh", () => {
  test("a two-project survey previews and writes the registry plus both README status shapes", async () => {
    const { root, survey } = fixture();
    const beforeRegistry = readFileSync(join(root, "maturity.json"), "utf8");
    const beforeRn = readFileSync(join(root, "rn-project/README.rn"), "utf8");
    const beforeMd = readFileSync(join(root, "packages/md-project/README.md"), "utf8");
    const preview: string[] = [];

    expect(await run(["refresh", "--survey", survey], { root, write: (text) => preview.push(text) })).toBe(0);
    expect(readFileSync(join(root, "maturity.json"), "utf8")).toBe(beforeRegistry);
    expect(readFileSync(join(root, "rn-project/README.rn"), "utf8")).toBe(beforeRn);
    expect(readFileSync(join(root, "packages/md-project/README.md"), "utf8")).toBe(beforeMd);
    expect(preview.join("")).toContain("diff --git a/maturity.json b/maturity.json");
    expect(preview.join("")).toContain("diff --git a/rn-project/README.rn b/rn-project/README.rn");
    expect(preview.join("")).toContain("diff --git a/packages/md-project/README.rn b/packages/md-project/README.rn");
    expect(preview.join("")).toContain("diff --git a/packages/md-project/README.md b/packages/md-project/README.md");

    const written: string[] = [];
    expect(await run(["refresh", "--survey", survey, "--write"], { root, write: (text) => written.push(text) })).toBe(0);
    expect(written.join("")).toBe("maturity refresh: WROTE (2 projects, 4 files)\n");

    const registry = JSON.parse(readFileSync(join(root, "maturity.json"), "utf8")) as { projects: MaturityRegistryEntry[] };
    expect(registry.projects.map((entry) => entry.level)).toEqual(["beta", "alpha"]);
    expect(registry.projects[0]?.evidence).toEqual({
      suite: { pass: 7, fail: 0, skip: 1, seconds: 2.5, command: "bun test rn-project" },
      gates: ["reviews/gates/rn.rn"],
      consumers: ["consumer/rn.ts"],
      readme: true,
    });
    expect(registry.projects[0]?.["survey-row"]).toBe("rn-project");
    expect(registry.projects[0]?.["one-fact-that-moves-it-up"]).toBe("A settled governing ADR.");
    const rnReadme = readFileSync(join(root, "rn-project/README.rn"), "utf8");
    expect(rnReadme).toContain("7 pass / 0 fail / 1 skip");
    expect(rnReadme).toContain("{<RN definition stays byte-identical. ^definition>}");
    expect(rnReadme.match(/\^status-line/g)).toHaveLength(1);
    expect(rnReadme).toEndWith("\n\n{<RN body stays byte-identical. ^fact>}\n");
    const mdReadme = readFileSync(join(root, "packages/md-project/README.md"), "utf8");
    expect(mdReadme).toContain("3 pass / 1 fail / 0 skip");
    expect(mdReadme).toContain("Markdown introduction stays byte-identical.");
    expect(mdReadme.match(/^\*\*Status:\*\*/gm)).toHaveLength(1);
    expect(mdReadme).toEndWith("\n\nMarkdown body stays byte-identical.\n");
    const pairedRn = readFileSync(join(root, "packages/md-project/README.rn"), "utf8");
    expect(pairedRn.indexOf("^status-line")).toBeLessThan(pairedRn.indexOf("Markdown introduction stays byte-identical."));
    expect(compileEqual(join(root, "packages/md-project/README.rn"), join(root, "packages/md-project/README.md"), "markdown").kind).toBe("equal");
  });

  test("refresh preserves a status-line exemption that the survey does not carry", async () => {
    const { root, survey } = fixture();
    const registryPath = join(root, "maturity.json");
    const registry = JSON.parse(readFileSync(registryPath, "utf8")) as { projects: Array<Record<string, unknown>> };
    registry.projects[1]!["status-line"] = { exempt: true, reason: "This README is governed outside the projection." };
    registry.projects[1]!["freshness-excludes"] = {
      pathspecs: ["packages/md-project/entries/*.rn"],
      reason: "Captured entries do not change this project's measured tools.",
    };
    write(registryPath, `${JSON.stringify(registry, null, 2)}\n`);
    const beforeReadme = readFileSync(join(root, "packages/md-project/README.md"), "utf8");

    expect(await run(["refresh", "--survey", survey, "--write"], { root, write: () => {} })).toBe(0);
    const refreshed = JSON.parse(readFileSync(registryPath, "utf8")) as { projects: Array<Record<string, unknown>> };
    expect(refreshed.projects[1]?.["status-line"]).toEqual({
      exempt: true,
      reason: "This README is governed outside the projection.",
    });
    expect(refreshed.projects[1]?.["freshness-excludes"]).toEqual({
      pathspecs: ["packages/md-project/entries/*.rn"],
      reason: "Captured entries do not change this project's measured tools.",
    });
    expect(readFileSync(join(root, "packages/md-project/README.md"), "utf8")).toBe(beforeReadme);
  });
});
