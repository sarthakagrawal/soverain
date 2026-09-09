import { describe, expect, test } from "bun:test";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { chainFor, checkCorpus, loadCorpus, renderPacket } from "../src/chain.ts";
import { comprehendCorpus } from "../src/comprehend.ts";

function corpusDir(files: Record<string, string>): string {
  const dir = mkdtempSync(join(tmpdir(), "dialectic-x12-"));
  for (const [name, body] of Object.entries(files)) writeFileSync(join(dir, `${name}.rn`), body, "utf8");
  return dir;
}

const item = (target: string, question: string, answer: string) =>
  `{<record: comprehension-item\nschema: soverain/comprehension-item@1\ntarget: ${target}\nquestion: ${question}\nanswer: ${answer}\n^comprehension-item>}`;

describe("X12 headed packet", () => {
  test("emits each file H1 before prose and preserves intervening headings", () => {
    const corpus = loadCorpus(corpusDir({
      root: `#!renown/1.1\n# root\n\n{<Root points to ^named-only>}\n${item("Root points", "What does root point to?", "named-only")}\n`,
      named: `#!renown/1.1\n# named-only\n\n## Named section\n\n{<The named concept carries the answer>}\n${item("The named concept", "What does the concept carry?", "answer")}\n`,
    }));
    expect(checkCorpus(corpus, "root")).toEqual([]);
    const target = corpus.files.get("named-only")!;
    const hops = chainFor(corpus, "root", target, target.definition!)!;
    expect(hops.filter((hop) => hop.kind === "heading").map((hop) => hop.prose)).toEqual(["root", "named-only", "Named section"]);
    expect(renderPacket(hops, "prose")).toBe("Root points to\n\nThe named concept carries the answer");
    expect(renderPacket(hops)).toBe("# root\n\nRoot points to\n\n# named-only\n\n## Named section\n\nThe named concept carries the answer");
  });

  test("headed and prose comprehension arms carry distinct packets and digests", () => {
    const corpus = loadCorpus(corpusDir({
      root: `#!renown/1.1\n# root\n\n{<Root points to ^named-only>}\n${item("Root points", "What does root point to?", "named-only")}\n`,
      named: `#!renown/1.1\n# named-only\n\n{<The named concept carries the answer>}\n${item("The named concept", "What does the concept carry?", "answer")}\n`,
    }));
    const judge = { shell: 'printf "answer" > "$DIALECTIC_ANSWER_FILE"', timeoutMs: 5000 };
    const prose = comprehendCorpus(corpus, { root: "root", judge, blind: false, packet: "prose" });
    const headed = comprehendCorpus(corpus, { root: "root", judge, blind: false, packet: "headed" });
    expect(prose).toHaveLength(2);
    expect(headed).toHaveLength(2);
    const proseTarget = prose.find((result) => result.file.endsWith("named.rn"))!;
    const headedTarget = headed.find((result) => result.file.endsWith("named.rn"))!;
    expect(proseTarget.packetMode).toBe("prose");
    expect(headedTarget.packetMode).toBe("headed");
    expect(proseTarget.packet).not.toContain("# named-only");
    expect(headedTarget.packet).toContain("# named-only");
    expect(headedTarget.packetDigest).not.toBe(proseTarget.packetDigest);
  });

  test("omitting packet mode uses headed packets", () => {
    const corpus = loadCorpus(corpusDir({
      root: `#!renown/1.1\n# root\n\n{<Root points to ^named-only>}\n${item("Root points", "What does root point to?", "named-only")}\n`,
      named: `#!renown/1.1\n# named-only\n\n{<The named concept carries the answer>}\n${item("The named concept", "What does the concept carry?", "answer")}\n`,
    }));
    const results = comprehendCorpus(corpus, {
      root: "root",
      judge: { shell: 'printf "answer" > "$DIALECTIC_ANSWER_FILE"', timeoutMs: 5000 },
      blind: false,
    });
    const target = results.find((result) => result.file.endsWith("named.rn"))!;
    expect(target.packetMode).toBe("headed");
    expect(target.packet).toContain("# named-only");
  });
});
