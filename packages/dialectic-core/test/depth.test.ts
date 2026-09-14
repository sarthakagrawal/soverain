import { spawnSync } from "node:child_process";
import { describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";

const item = (target: string) =>
  `{<record: comprehension-item\nschema: soverain/comprehension-item@1\ntarget: ${target}\nquestion: What is this?\nanswer: a rag\n^comprehension-item>}`;

function corpusDir(): string {
  const dir = mkdtempSync(join(tmpdir(), "dialectic-depth-"));
  const files = {
    root: `#!renown/1.1\n# root\n\n{<Root leads to ^middle>}\n\n${item("Root leads")}`,
    middle: `#!renown/1.1\n# middle\n\n{<Middle leads to ^leaf>}\n\n${item("Middle leads")}`,
    leaf: `#!renown/1.1\n# leaf\n\n{<Leaf is the ground>}\n\n{<Leaf has a later elaboration>}\n\n${item("Leaf is")}`,
  };
  for (const [name, source] of Object.entries(files)) writeFileSync(join(dir, `${name}.rn`), source, "utf8");
  return dir;
}

function duplicateCorpusDir(): string {
  const dir = mkdtempSync(join(tmpdir(), "dialectic-depth-duplicate-"));
  const files = {
    root: `#!renown/1.1\n# root\n\n{<Root leads to ^leaf>}\n\n${item("Root leads")}`,
    leaf: `#!renown/1.1\n# leaf\n\n{<Leaf is the ground {<First detail>} {<Second detail>}>}\n\n${item("Leaf is")}`,
  };
  for (const [name, source] of Object.entries(files)) writeFileSync(join(dir, `${name}.rn`), source, "utf8");
  return dir;
}

async function stagedChain(): Promise<{ readonly checkCorpus: typeof import("../src/chain.ts").checkCorpus; readonly loadCorpus: typeof import("../src/chain.ts").loadCorpus; readonly rootDefinition: typeof import("../src/chain.ts").rootDefinition; readonly root: string }> {
  // Landed form: the module under test is the package's own chain.ts (the staged copy landed at this path);
  // `root` is a scratch directory the tests remove, kept so the staged-form cleanup calls still hold.
  const root = mkdtempSync(join(tmpdir(), "dialectic-depth-module-"));
  const module = await import("../src/chain.ts");
  return { checkCorpus: module.checkCorpus, loadCorpus: module.loadCorpus, rootDefinition: module.rootDefinition, root };
}

describe("DD011 deep-chain", () => {
  test("reports only chains over the registered bound and leaves the default clean", async () => {
    const chain = await stagedChain();
    const corpus = chain.loadCorpus(corpusDir());
    expect(chain.checkCorpus(corpus, "root")).toEqual([]);

    try {
      const registered = { alpha: "0.15", maxHops: 2 };
      const bounded = chain.checkCorpus(corpus, "root", registered).filter((diagnostic) => diagnostic.code === "DD011");
      expect(bounded).toHaveLength(2);
      expect(bounded[0]!.file.endsWith("leaf.rn")).toBe(true);
      expect(bounded[0]!.line).toBe(4);
      expect(bounded[0]!.message).toContain("3 hops");
      expect(bounded[0]!.message).toContain("max 2");

      const elaboration = chain.checkCorpus(corpus, "root", 3).filter((diagnostic) => diagnostic.code === "DD011");
      expect(elaboration).toHaveLength(1);
      expect(elaboration[0]!.line).toBe(6);
    } finally {
      rmSync(chain.root, { recursive: true, force: true });
    }
  });

  test("deduplicates identical notes from nested sequences", async () => {
    const chain = await stagedChain();
    try {
      const corpus = chain.loadCorpus(duplicateCorpusDir());
      const diagnostics = chain.checkCorpus(corpus, "root", { alpha: "0.15", maxHops: 2 }).filter((diagnostic) => diagnostic.code === "DD011");
      expect(diagnostics).toHaveLength(1);
      expect(new Set(diagnostics.map((diagnostic) => JSON.stringify(diagnostic))).size).toBe(diagnostics.length);
    } finally {
      rmSync(chain.root, { recursive: true, force: true });
    }
  });

  test("reports whether the root definition names every corpus rag", async () => {
    const chain = await stagedChain();
    try {
      const complete = chain.loadCorpus(duplicateCorpusDir());
      expect(chain.rootDefinition(complete, "root")).toEqual({ root: "root", declared: ["leaf"], missing: [], unresolved: [], complete: true });

      const incomplete = chain.loadCorpus(corpusDir());
      expect(chain.rootDefinition(incomplete, "root")).toEqual({ root: "root", declared: ["middle"], missing: ["leaf"], unresolved: [], complete: false });
    } finally {
      rmSync(chain.root, { recursive: true, force: true });
    }
  });

  test("the patched check CLI emits DD011 as a note and exits cleanly", () => {
    // Landed form: the CLI under test is the package's own cli.ts; the corpus lives in a scratch directory the test removes.
    const root = mkdtempSync(join(tmpdir(), "depth-cli-"));

    const corpus = join(root, "corpus");
    mkdirSync(corpus, { recursive: true });
    for (const [name, source] of Object.entries({
      root: `#!renown/1.1\n# root\n\n{<Root leads to ^middle>}\n\n${item("Root leads")}`,
      middle: `#!renown/1.1\n# middle\n\n{<Middle leads to ^leaf>}\n\n${item("Middle leads")}`,
      leaf: `#!renown/1.1\n# leaf\n\n{<Leaf is the ground>}\n\n${item("Leaf is")}`,
    })) writeFileSync(join(corpus, `${name}.rn`), source, "utf8");

    try {
      const cli = resolve(import.meta.dir, "../src/cli.ts");
      const run = spawnSync(process.execPath, [cli, "check", corpus, "--root", "root", "--max-hops", "2", "--json"], {
        cwd: root,
        encoding: "utf8",
      });
      expect(run.status, run.stderr).toBe(0);
      const payload = JSON.parse(run.stdout) as {
        readonly diagnostics: readonly { readonly code: string; readonly message: string }[];
      };
      expect(payload.diagnostics.filter((diagnostic) => diagnostic.code === "DD011")).toHaveLength(1);
      expect(payload.diagnostics.find((diagnostic) => diagnostic.code === "DD011")!.message).toContain("max 2");

      const rootCheck = spawnSync(process.execPath, [cli, "check", corpus, "--root", "root", "--require-root-definition", "--json"], {
        cwd: root,
        encoding: "utf8",
      });
      expect(rootCheck.status, rootCheck.stderr).toBe(1);
      const rootPayload = JSON.parse(rootCheck.stdout) as { readonly rootDefinition: { readonly complete: boolean; readonly missing: readonly string[] } };
      expect(rootPayload.rootDefinition.complete).toBe(false);
      expect(rootPayload.rootDefinition.missing).toEqual(["leaf"]);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});
