import { describe, expect, test } from "bun:test";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { chainFor, checkCorpus, loadCorpus, pathBetween, renderPacket } from "../src/chain.ts";
import { answerMatches, findTarget, readingPrompt, runJudge } from "../src/comprehend.ts";

function corpusDir(files: Record<string, string>): string {
  const dir = mkdtempSync(join(tmpdir(), "dialectic-corpus-"));
  for (const [name, body] of Object.entries(files)) writeFileSync(join(dir, `${name}.rn`), body, "utf8");
  return dir;
}

const item = (target: string, question: string, answer: string) =>
  `{<record: comprehension-item\nschema: soverain/comprehension-item@1\ntarget: ${target}\nquestion: ${question}\nanswer: ${answer}\n^comprehension-item>}`;

const good = {
  root: `#!renown/1.1\n# root\n\n{<The root names {<a first idea ^alpha>} and a second ^beta>}\n\n${item("The root names", "How many ideas does the root name?", "two")}\n`,
  alpha: `#!renown/1.1\n# alpha\n\n{<Alpha is the first idea and it rests on ^gamma>}\n\n{<Alpha also has an elaboration ^example>}\n\n${item("Alpha is the first", "What does alpha rest on?", "gamma")}\n`,
  beta: `#!renown/1.1\n# beta\n\n{<Beta is the second idea>}\n\n${item("Beta is", "Which idea is beta?", "second")}\n`,
  gamma: `#!renown/1.1\n# gamma\n\n{<Gamma is the ground of alpha>}\n\n${item("Gamma is", "What is gamma the ground of?", "alpha")}\n`,
};

describe("the rag-file corpus", () => {
  test("a clean corpus has no diagnostics and resolves every edge", () => {
    const corpus = loadCorpus(corpusDir(good));
    expect(corpus.files.size).toBe(4);
    expect(checkCorpus(corpus)).toEqual([]);
    expect(corpus.files.get("root")!.definitionEdges).toEqual(["alpha", "beta"]);
    expect(corpus.files.get("alpha")!.definitionEdges).toEqual(["gamma"]);
    expect(corpus.files.get("alpha")!.references).toEqual(["gamma"]);
  });

  test("DD002 unresolved, DD004 title, DD005 untested, DD006 no definition", () => {
    const dir = corpusDir({
      root: `#!renown/1.1\n# root\n\n{<Points at ^missing>}\n`,
      wrong: `#!renown/1.1\n# Wrong Title\n\n{<Has a definition>}\n${item("Has", "q", "a")}\n`,
      empty: `#!renown/1.1\n# empty\n\n{<record: only\nfield: value\n^only>}\n`,
    });
    const codes = checkCorpus(loadCorpus(dir)).map((d) => d.code).sort();
    expect(codes).toEqual(["DD002", "DD004", "DD005", "DD005", "DD006"]);
  });

  test("DD003 reports a definition cycle once", () => {
    const dir = corpusDir({
      a: `#!renown/1.1\n# a\n\n{<A needs ^b>}\n${item("A needs", "q", "b")}\n`,
      b: `#!renown/1.1\n# b\n\n{<B needs ^a>}\n${item("B needs", "q", "a")}\n`,
    });
    const cycles = checkCorpus(loadCorpus(dir)).filter((d) => d.code === "DD003");
    expect(cycles).toHaveLength(1);
    expect(cycles[0]!.message).toContain("a -> b -> a");
  });

  test("the chain to a nested definition is root definition, carrier, intermediate definition, carrier, target definition", () => {
    const corpus = loadCorpus(corpusDir(good));
    expect(pathBetween(corpus, "root", "gamma")).toEqual(["root", "alpha", "gamma"]);
    const gamma = corpus.files.get("gamma")!;
    const hops = chainFor(corpus, "root", gamma, gamma.definition!)!;
    expect(hops.map((h) => h.kind)).toEqual(["definition", "carrier", "definition", "definition"]);
    expect(hops[1]!.prose).toBe("a first idea");
    expect(renderPacket(hops)).toBe("The root names a first idea and a second\n\na first idea\n\nAlpha is the first idea and it rests on\n\nGamma is the ground of alpha");
  });

  test("an elaboration sequence's chain ends with the target after its file's definition", () => {
    const corpus = loadCorpus(corpusDir(good));
    const alpha = corpus.files.get("alpha")!;
    const elaboration = alpha.counts.find((c) => c.value.startsWith("Alpha also"))!;
    const hops = chainFor(corpus, "root", alpha, elaboration)!;
    expect(hops.map((h) => h.kind)).toEqual(["definition", "carrier", "definition", "target"]);
    expect(pathBetween(corpus, "beta", "gamma")).toBeNull();
  });
});

describe("the comprehension spine", () => {
  test("answers match by normalized word containment", () => {
    expect(answerMatches("two", "It names two ideas.")).toBe(true);
    expect(answerMatches("the second idea", "Beta is the SECOND idea")).toBe(true);
    expect(answerMatches("gamma", "UNKNOWN")).toBe(false);
    expect(answerMatches("", "anything")).toBe(false);
  });

  test("targets are found by opening words on the projection", () => {
    const corpus = loadCorpus(corpusDir(good));
    const root = corpus.files.get("root")!;
    expect(findTarget(root, "The root names")!.value).toBe("The root names a first idea and a second");
    expect(findTarget(root, "nothing here")).toBeUndefined();
  });

  test("the judge protocol: prompt file in, answer file out; stdout accepted as a fallback", () => {
    const viaFile = runJudge({ shell: 'printf "two ideas" > "$DIALECTIC_ANSWER_FILE"', timeoutMs: 5000 }, readingPrompt("The root names two.", "How many?"));
    expect(viaFile).toEqual({ answer: "two ideas", error: null });
    const viaStdout = runJudge({ shell: 'cat "$DIALECTIC_PROMPT_FILE" | grep -c Question', timeoutMs: 5000 }, readingPrompt(null, "q"));
    expect(viaStdout.answer).toBe("1");
    const broken = runJudge({ shell: "exit 3", timeoutMs: 5000 }, "p");
    expect(broken.answer).toBeNull();
    expect(broken.error).toContain("exited 3");
  });
});

describe("the title is the name; reachability scopes the checks", () => {
  test("a SOUL.rn whose H1 is soul-x is the rag soul-x, and its basename is only reported", () => {
    const dir = corpusDir({
      SOUL: `#!renown/1.1\nA preface paragraph before the title.\n\n# soul-x\n\n{<The soul rests on ^pillar>}\n${item("The soul rests", "What does the soul rest on?", "pillar")}\n`,
      pillar: `#!renown/1.1\n# pillar\n\n{<A pillar holds the roof>}\n${item("A pillar holds", "What does a pillar hold?", "roof")}\n`,
    });
    const corpus = loadCorpus(dir);
    expect([...corpus.files.keys()].sort()).toEqual(["pillar", "soul-x"]);
    expect(corpus.files.get("soul-x")!.basename).toBe("SOUL");
    expect(checkCorpus(corpus, "soul-x")).toEqual([]);
  });

  test("two files claiming one H1 is DD004 on the second", () => {
    const dir = corpusDir({
      a: `#!renown/1.1\n# same\n\n{<First claimant>}\n${item("First", "q", "a")}\n`,
      b: `#!renown/1.1\n# same\n\n{<Second claimant>}\n${item("Second", "q", "b")}\n`,
    });
    const diagnostics = checkCorpus(loadCorpus(dir), "same");
    expect(diagnostics.filter((d) => d.code === "DD004")).toHaveLength(1);
    expect(diagnostics.find((d) => d.code === "DD004")!.file.endsWith("b.rn")).toBe(true);
  });

  test("a working file unreachable from the root is DD008 and not DD005/DD006; without a root every file is held", () => {
    const dir = corpusDir({
      root: `#!renown/1.1\n# root\n\n{<The root stands alone>}\n${item("The root", "q", "alone")}\n`,
      "build-record": `#!renown/1.1\n# build-record\n\n{<record: build\nrun: x\n^build>}\n`,
    });
    const scoped = checkCorpus(loadCorpus(dir), "root");
    expect(scoped.map((d) => d.code)).toEqual(["DD008"]);
    const unscoped = checkCorpus(loadCorpus(dir));
    expect(unscoped.map((d) => d.code).sort()).toEqual(["DD005", "DD006"]);
  });

  test("the prose projection drops record sequences and keeps the preface and headings", () => {
    const dir = corpusDir({
      SOUL: `#!renown/1.1\nPreface kept.\n\n# soul-y\n\n{<The definition ^kept>}\n\n${item("The definition", "q", "a")}\n`,
    });
    const out = Bun.spawnSync(["bun", "run", `${import.meta.dir}/../src/cli.ts`, "project", join(dir, "SOUL.rn")], { stdout: "pipe", stderr: "pipe" });
    const text = new TextDecoder().decode(out.stdout);
    expect(out.exitCode).toBe(0);
    expect(text).toContain("Preface kept.");
    expect(text).toContain("# soul-y");
    expect(text).toContain("The definition");
    expect(text).not.toContain("record:");
    expect(text).not.toContain("^kept");
  });
});

describe("reference edges are the reader's path", () => {
  test("a rag introduced only in an elaboration is reachable, and the reader is handed the file down to that elaboration", () => {
    const dir = corpusDir({
      root: `#!renown/1.1\n# root\n\n{<The root defines nothing else here>}\n\n{<A later thought mentions the ^leaf>}\n${item("The root", "q", "a")}\n`,
      leaf: `#!renown/1.1\n# leaf\n\n{<A leaf is reached from an elaboration>}\n${item("A leaf", "q", "b")}\n`,
    });
    const corpus = loadCorpus(dir);
    expect(checkCorpus(corpus, "root").filter((d) => d.code === "DD008")).toEqual([]);
    expect(pathBetween(corpus, "root", "leaf")).toEqual(["root", "leaf"]);
    const leaf = corpus.files.get("leaf")!;
    const hops = chainFor(corpus, "root", leaf, leaf.definition!)!;
    expect(hops.map((h) => h.kind)).toEqual(["definition", "carrier", "definition"]);
    expect(hops[1]!.prose).toBe("A later thought mentions the");
    expect(corpus.files.get("root")!.definitionEdges).toEqual([]);
    expect(corpus.files.get("root")!.references).toEqual(["leaf"]);
  });
});
