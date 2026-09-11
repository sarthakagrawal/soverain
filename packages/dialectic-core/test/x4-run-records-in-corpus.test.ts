import { describe, expect, setDefaultTimeout, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

import { checkCorpus, loadCorpus } from "../src/chain.ts";

// x4-run-records-in-corpus, landed form: the staged tests carried into the package. The four unit tests are the
// engineer's bytes; the CLI test runs the landed cli.ts directly instead of overlaying the staged patch.

setDefaultTimeout(120_000);

const item = (target: string, question: string, answer: string) =>
  `{<record: comprehension-item\nschema: soverain/comprehension-item@1\ntarget: ${target}\nquestion: ${question}\nanswer: ${answer}\n^comprehension-item>}`;

const record = (name: string, schema: string, fields = "") =>
  `{<record: ${name}\nschema: ${schema}\n${fields}^${name}>}`;

function corpusDir(files: Record<string, string>): string {
  const dir = mkdtempSync(join(tmpdir(), "dialectic-corpus-x4-"));
  for (const [name, body] of Object.entries(files)) writeFileSync(join(dir, `${name}.rn`), body, "utf8");
  return dir;
}

function rootFile(): string {
  return `#!renown/1.1\n# root\n\n{<Root points to {<the child ^child>} and {<the soul ^soul-meta>}>}\n\n${item("Root points", "Which two things does the root name?", "child soul-meta")}\n`;
}

function childFile(): string {
  return `#!renown/1.1\n# child\n\n{<Child is a reachable rag>}\n\n${item("Child is", "What is child?", "reachable rag")}\n`;
}

function soulFile(): string {
  return `#!renown/1.1\n# soul-meta\n\n${record("soul", "soverain/soul@1", "rag: soul-meta\n")}\n\n{<Soul metadata leaves a definition>}\n\n${item("Soul metadata", "What does soul metadata leave?", "definition")}\n`;
}

function nonRagRecordFile(name: string, recordName: string, schema: string): string {
  return `#!renown/1.1\n# ${name}\n\n${record(recordName, schema, "run: x\n")}\n\n{<The ${name} description names {<a missing ^not-a-rag>} after its data>}\n\n${item("Never read", "What should not be read?", "nothing")}\n`;
}

function proseBeforeNonRagRecordFile(name: string, recordName: string, schema: string): string {
  return `#!renown/1.1\n# ${name}\n\n{<The ${name} description names {<a missing ^not-a-rag>} before its data>}\n\n${record(recordName, schema, "run: x\n")}\n\n${item("Read this item", "What should be read?", "this item")}\n`;
}

describe("record declarations in a corpus", () => {
  test("excludes a non-rag record when it is the first top-level sequence", () => {
    const dir = corpusDir({
      root: rootFile(),
      child: childFile(),
      "soul-meta": soulFile(),
      "build-record": nonRagRecordFile("build-record", "build", "soverain/dialectic-build@1"),
      features: nonRagRecordFile("features", "features", "soverain/dialectic-features@1"),
      analysis: nonRagRecordFile("analysis", "analysis", "soverain/custom-data@1"),
    });
    const corpus = loadCorpus(dir);

    expect([...corpus.files.keys()].sort()).toEqual(["child", "root", "soul-meta"]);
    expect(corpus.excluded.map((entry) => ({
      name: entry.path.slice(entry.path.lastIndexOf("/") + 1),
      record: entry.record,
      schema: entry.schema,
    }))).toEqual([
      { name: "analysis.rn", record: "analysis", schema: "soverain/custom-data@1" },
      { name: "build-record.rn", record: "build", schema: "soverain/dialectic-build@1" },
      { name: "features.rn", record: "features", schema: "soverain/dialectic-features@1" },
    ]);
    expect(corpus.files.get("soul-meta")?.items).toHaveLength(1);
    expect(checkCorpus(corpus, "root")).toEqual([]);
  });

  test("does not exclude a later non-rag record after a prose first top-level sequence", () => {
    const dir = corpusDir({
      root: rootFile(),
      child: childFile(),
      "soul-meta": soulFile(),
      later: proseBeforeNonRagRecordFile("later", "analysis", "soverain/custom-data@1"),
    });
    const corpus = loadCorpus(dir);

    expect(corpus.excluded).toEqual([]);
    expect(corpus.files.get("later")?.items).toHaveLength(1);
    expect(checkCorpus(corpus).some((diagnostic) => diagnostic.code === "DD002" && diagnostic.file.endsWith("later.rn"))).toBe(true);
  });

  test("does not turn a rag-native first record into an exclusion", () => {
    const dir = corpusDir({
      root: rootFile(),
      child: childFile(),
      "soul-meta": soulFile(),
    });
    const corpus = loadCorpus(dir);

    expect(corpus.excluded).toEqual([]);
    expect(corpus.files.get("soul-meta")?.definition?.value).toBe("Soul metadata leaves a definition");
  });

  test("keeps a record without a schema on the existing rag diagnostic path", () => {
    const dir = corpusDir({
      empty: `#!renown/1.1\n# empty\n\n{<record: only\nfield: value\n^only>}`,
    });
    const corpus = loadCorpus(dir);

    expect(corpus.excluded).toEqual([]);
    expect(checkCorpus(corpus).map((diagnostic) => diagnostic.code).sort()).toEqual(["DD005", "DD006"]);
  });
});

describe("the landed check surface", () => {
  test("names all excluded records on one line and carries them in the JSON", () => {
    const root = mkdtempSync(join(tmpdir(), "x4-cli-"));
    try {
      const corpus = join(root, "corpus");
      mkdirSync(corpus, { recursive: true });
      writeFileSync(join(corpus, "root.rn"), rootFile(), "utf8");
      writeFileSync(join(corpus, "child.rn"), childFile(), "utf8");
      writeFileSync(join(corpus, "soul-meta.rn"), soulFile(), "utf8");
      writeFileSync(join(corpus, "build-record.rn"), nonRagRecordFile("build-record", "build", "soverain/dialectic-build@1"), "utf8");
      writeFileSync(join(corpus, "features.rn"), nonRagRecordFile("features", "features", "soverain/dialectic-features@1"), "utf8");

      const cliPath = resolve(import.meta.dir, "../src/cli.ts");
      const run = spawnSync(process.execPath, [cliPath, "check", corpus, "--root", "root"], { cwd: root, encoding: "utf8" });
      expect(run.status, run.stderr).toBe(0);
      const exclusionLines = run.stdout.split("\n").filter((line) => line.includes("excluded"));
      expect(exclusionLines).toHaveLength(1);
      expect(exclusionLines[0]).toContain("build-record.rn");
      expect(exclusionLines[0]).toContain("features.rn");

      const json = spawnSync(process.execPath, [cliPath, "check", corpus, "--root", "root", "--json"], { cwd: root, encoding: "utf8" });
      expect(json.status, json.stderr).toBe(0);
      const payload = JSON.parse(json.stdout) as {
        readonly diagnostics: readonly unknown[];
        readonly excluded: readonly { readonly path: string; readonly schema: string }[];
      };
      expect(payload.diagnostics).toEqual([]);
      expect(payload.excluded).toHaveLength(2);
      expect(payload.excluded.map((entry) => entry.schema)).toEqual([
        "soverain/dialectic-build@1",
        "soverain/dialectic-features@1",
      ]);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});
