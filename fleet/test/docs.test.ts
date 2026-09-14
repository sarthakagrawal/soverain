import { afterEach, describe, expect, test } from "bun:test";
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, join } from "node:path";
import { markdownProfile, metaTree, parseDocument, writtenTags } from "@soverain/renown-core";
import { decodeIndexTree, encodeIndexPath, inspectDocumentation, run } from "../src/docs.ts";

const roots: string[] = [];
const ALL_CODES = [
  "DD100",
  "DD101",
  "DD102",
  "DD103",
  "DD104",
  "DD105",
  "DD106",
  "DD107",
  "DD108",
  "DD109",
  "DD110",
  "DD111",
  "DD112",
  "DD113",
  "DD114",
] as const;
const EXPECTED_DIAGNOSTICS = [
  { code: "DD100", meaning: "required project or repository root lacks README.rn" },
  { code: "DD101", meaning: "index edge is malformed, repository-escaping, mismatched, duplicated, or unresolved" },
  { code: "DD102", meaning: "index graph contains a cycle" },
  { code: "DD103", meaning: "canonical project is unreachable from repository-root README.rn" },
  { code: "DD104", meaning: "retained README.md is not compile-equal to adjacent README.rn" },
  { code: "DD105", meaning: "project README lacks exactly one dated maturity sequence with evidence" },
  { code: "DD106", meaning: "project README lacks one legal unique H1 matching its registered title, or lacks a first prose definition" },
  { code: "DD107", meaning: "project README lacks exactly one purpose sequence" },
  { code: "DD108", meaning: "project README lacks exactly one entry sequence naming its start and proof command" },
  { code: "DD109", meaning: "project README lacks exactly one contract sequence" },
  { code: "DD110", meaning: "project README lacks exactly one how-to-verify sequence" },
  { code: "DD111", meaning: "project README lacks exactly one owner sequence" },
  { code: "DD112", meaning: "project README lacks complete direct-child index sequences or an explicit leaf sequence" },
  { code: "DD113", meaning: "project README lacks exactly one visible status-line sequence" },
  { code: "DD114", meaning: "definition, purpose, status line, entry path, or first proof command falls outside the first screen" },
] as const;

interface ReadmeOptions {
  readonly title: string;
  readonly indexes?: readonly string[];
  readonly definition?: boolean;
  readonly purpose?: boolean;
  readonly maturity?: boolean;
  readonly status?: boolean;
  readonly entry?: "first-screen" | "missing" | "after-h2";
  readonly contract?: boolean;
  readonly verification?: boolean;
  readonly owner?: boolean;
  readonly index?: boolean;
  readonly extra?: string;
}

function decodeEncodedPath(encoded: string, documentId = "index-fixture"): string | null {
  const parsed = parseDocument(`#!renown/1.1\n\n{<Index fixture. ^index(${encoded})>}\n`, {
    documentId: documentId as never,
    profile: markdownProfile,
  });
  expect(parsed.ok).toBe(true);
  if (!parsed.ok) return null;
  const occurrence = [...parsed.graph.sequences.keys()]
    .flatMap((id) => parsed.graph.ragIds.has(id as never) ? [] : writtenTags(parsed.graph, id))
    .find((pair) => pair.name === "index")?.occurrence;
  expect(occurrence).toBeDefined();
  return occurrence === undefined ? null : decodeIndexTree(metaTree(parsed.graph, occurrence));
}

function write(path: string, content: string): void {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, content, "utf8");
}

function projectReadme(options: ReadmeOptions): string {
  const indexes = options.indexes ?? [];
  const maturityTags = [
    options.maturity === false ? "" : "^maturity",
    options.status === false ? "" : "^status-line",
  ].filter(Boolean).join(" ");
  const edgeLines = indexes.map((path) => `{<Child project at ${path}. ^index(${encodeIndexPath(path)})>}`);
  const indexLines = options.index === false
    ? []
    : edgeLines.length > 0
      ? edgeLines
      : ["{<This fixture has no child projects. ^index>}"];
  const entry = "{<Start with `README.rn`; `bun test` is the first proof command. ^entry>}";
  return [
    "#!renown/1.1",
    `# ${options.title}`,
    options.definition === false ? "" : `{<${options.title} is a fixture project. ^project-readme>}`,
    options.purpose === false ? "" : "{<This fixture proves one documentation contract. ^purpose>}",
    maturityTags === "" ? "" : `{<Status: alpha, measured 2026-09-14 by this fixture. ${maturityTags}>}`,
    options.entry === "missing" || options.entry === "after-h2" ? "" : entry,
    "## Details",
    options.entry === "after-h2" ? entry : "",
    options.contract === false ? "" : "{<The fixture promises deterministic bytes. ^contract>}",
    options.verification === false ? "" : "{<Run `bun test`; zero failures prove it. ^how-to-verify>}",
    options.owner === false ? "" : "{<The fixture owns itself. ^owner>}",
    ...indexLines,
    options.extra ?? "",
    "",
  ].filter((line, index, lines) => line !== "" || (index > 0 && lines[index - 1] !== "")).join("\n");
}

function writeVocabulary(root: string): void {
  write(join(root, "rags/README.rn"), "#!renown/1.1\n# rags\n\n{<record: meta-vocabulary\nrags: definition fact judgment confidence source\n^closed>}\n");
  for (const rag of [
    "documentation",
    "compile-equal",
    "contract",
    "entry",
    "evidence",
    "findability",
    "first-screen",
    "how-to-verify",
    "index",
    "inventory",
    "maturity",
    "orphan",
    "owner",
    "project-readme",
    "purpose",
    "status-line",
  ]) {
    write(join(root, `rags/${rag}.rn`), `#!renown/1.1\n# ${rag}\n\n{<${rag} fixture. ^definition>}\n`);
  }
}

function emptyFixture(projects: readonly string[]): string {
  const root = mkdtempSync(join(tmpdir(), "soverain-docs-"));
  roots.push(root);
  write(join(root, "maturity.json"), `${JSON.stringify({ projects: projects.map((path) => ({ path })) }, null, 2)}\n`);
  writeVocabulary(root);
  return root;
}

function validFixture(projectPath = "child", childOptions: Partial<ReadmeOptions> = {}): string {
  const root = emptyFixture([projectPath]);
  write(join(root, "README.rn"), projectReadme({ title: "soverain", indexes: [`${projectPath}/README.rn`] }));
  write(join(root, projectPath, "README.rn"), projectReadme({
    title: basename(projectPath),
    ...childOptions,
  }));
  return root;
}

function fixtureFor(code: typeof ALL_CODES[number]): string {
  switch (code) {
    case "DD100": {
      const root = emptyFixture(["missing"]);
      write(join(root, "README.rn"), projectReadme({ title: "soverain", indexes: ["missing/README.rn"] }));
      return root;
    }
    case "DD101":
      return validFixture("child", {
        extra: "{<Broken edge for child/README.rn. ^index(ghost(README(rn)))>}",
      });
    case "DD102":
      return validFixture("child", { indexes: ["README.rn"] });
    case "DD103": {
      const root = emptyFixture(["orphan"]);
      write(join(root, "README.rn"), projectReadme({ title: "soverain" }));
      write(join(root, "orphan/README.rn"), projectReadme({ title: "orphan" }));
      return root;
    }
    case "DD104": {
      const root = validFixture("packages/unequal");
      write(join(root, "packages/unequal/README.md"), "# Unequal projection\n");
      return root;
    }
    case "DD105":
      return validFixture("child", { maturity: false });
    case "DD106":
      return validFixture("child", { title: "wrong title", definition: false });
    case "DD107":
      return validFixture("child", { purpose: false });
    case "DD108":
      return validFixture("child", { entry: "missing" });
    case "DD109":
      return validFixture("child", { contract: false });
    case "DD110":
      return validFixture("child", { verification: false });
    case "DD111":
      return validFixture("child", { owner: false });
    case "DD112":
      return validFixture("child", { index: false });
    case "DD113":
      return validFixture("child", { status: false });
    case "DD114":
      return validFixture("child", { entry: "after-h2" });
  }
}

afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

describe("fleet documentation spine", () => {
  test("round-trips every approved index-codec sweep path byte-exactly", () => {
    const sweep = readFileSync(join(import.meta.dir, "../../dialectic/synthesis/rag-documentation/index-codec-sweep.rn"), "utf8");
    const rows = [...sweep.matchAll(/^row-[0-9]+: path (.+?) \| encoded \^index\((.+)\) \| decoded /gm)];

    expect(rows).toHaveLength(63);
    for (const row of rows) {
      const path = row[1]!;
      const encoded = row[2]!;

      expect(encodeIndexPath(path)).toBe(encoded);
      expect(decodeEncodedPath(encoded, path)).toBe(path);
    }
  });

  test("reserves bytes-prefixed literals and rejects malformed payloads", () => {
    const path = "bytes-name/README.rn";
    const encoded = encodeIndexPath(path);

    expect(encoded).not.toBe("bytes-name(README(rn))");
    expect(decodeEncodedPath(encoded)).toBe(path);
    expect(decodeEncodedPath("bytes-a(README(rn))")).toBeNull();
    expect(decodeEncodedPath("bytes-pp(README(rn))")).toBeNull();
  });

  test("a conforming fixture has no findings", () => {
    expect(inspectDocumentation(validFixture()).findings).toEqual([]);
  });

  test("uses the two approved semantic title aliases", () => {
    for (const [path, title] of [
      ["5.6-sol_analysis", "arrow-guardd-arrow-view-analysis"],
      ["d2f", "days-to-frontier"],
    ] as const) {
      expect(inspectDocumentation(validFixture(path, { title })).findings.some((finding) => finding.code === "DD106")).toBe(false);
      expect(inspectDocumentation(validFixture(path)).findings.some((finding) => finding.code === "DD106")).toBe(true);
    }
  });

  test("keeps the closed vocabulary README under its governed rag-file format", () => {
    const root = emptyFixture(["rags"]);
    write(join(root, "README.rn"), projectReadme({ title: "soverain", indexes: ["rags/README.rn"] }));
    write(join(root, "rags/README.rn"), [
      "#!renown/1.1",
      "# rags/ — governed vocabulary",
      "{<Status: beta, measured 2026-09-14 by this fixture. ^maturity ^status-line>}",
      "{<record: meta-vocabulary",
      "rags: definition fact judgment confidence source",
      "^closed>}",
      "",
    ].join("\n"));

    expect(inspectDocumentation(root).findings).toEqual([]);
  });

  for (const code of ALL_CODES) {
    test(`${code} has its own failing fixture`, () => {
      const report = inspectDocumentation(fixtureFor(code));

      expect(report.findings.map((finding) => finding.code)).toContain(code);
    });
  }

  test("check fails, report succeeds, and JSON carries the approved diagnostic registry", async () => {
    const root = fixtureFor("DD107");
    const checkOutput: string[] = [];
    const reportOutput: string[] = [];
    const jsonOutput: string[] = [];

    expect(await run(["check"], { root, write: (text) => checkOutput.push(text) })).toBe(1);
    expect(await run(["check", "--report"], { root, write: (text) => reportOutput.push(text) })).toBe(0);
    expect(await run(["check", "--json"], { root, write: (text) => jsonOutput.push(text) })).toBe(1);
    expect(checkOutput.join("")).toContain("DD107");
    expect(reportOutput.join("")).toContain("documentation report:");
    expect(JSON.parse(jsonOutput.join(""))).toMatchObject({ ok: false });
    expect(JSON.parse(jsonOutput.join("")).diagnostics).toEqual(EXPECTED_DIAGNOSTICS);
  });

  test("protects root README.md and prompts README.md as explicit exemptions", () => {
    const root = emptyFixture(["prompts"]);
    write(join(root, "README.rn"), projectReadme({ title: "soverain", indexes: ["prompts/README.rn"] }));
    write(join(root, "README.md"), "His protected root bytes.\n");
    write(join(root, "prompts/README.md"), "His protected prompt index bytes.\n");

    const report = inspectDocumentation(root);

    expect(report.findings).toEqual([]);
    expect(report.exemptions).toContain("README.md is protected input; compile equality is not checked");
    expect(report.exemptions).toContain("prompts/README.md remains authoritative; prompts/README.rn is not required");
  });
});
