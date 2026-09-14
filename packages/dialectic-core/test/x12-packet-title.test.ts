import { describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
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
      named: `#!renown/1.1\n\`\`\`markdown\n# not-a-section\n\`\`\`\n\n# named-only\n\n## Named section\n\n{<The named concept carries the answer>}\n${item("The named concept", "What does the concept carry?", "answer")}\n`,
    }));
    expect(checkCorpus(corpus, "root")).toEqual([]);
    const target = corpus.files.get("named-only")!;
    const hops = chainFor(corpus, "root", target, target.definition!)!;
    expect(hops.flatMap((hop) => hop.headingHops ?? []).map((hop) => hop.prose)).toEqual(["root", "named-only", "Named section"]);
    expect(renderPacket(hops, "prose")).toBe("Root points to\n\nThe named concept carries the answer");
    expect(renderPacket(hops, "headed")).toBe("# root\n\nRoot points to\n\n# named-only\n\n## Named section\n\nThe named concept carries the answer");
    expect(renderPacket(hops, "headed")).not.toContain("not-a-section");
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

  test("the CLI patch runs chain and comprehend in both arms and defaults to headed", () => {
    const repoRoot = new TextDecoder().decode(Bun.spawnSync(["git", "rev-parse", "--show-toplevel"], { cwd: import.meta.dir, stdout: "pipe" }).stdout).trim();
    const scratchRoot = join(repoRoot, "dialectic/engineering/x12-packet-title/scratch/x12-cli-test");
    mkdirSync(scratchRoot, { recursive: true });
    const scratch = mkdtempSync(join(scratchRoot, "cli-"));
    try {
    const sourceDir = join(repoRoot, "packages/dialectic-core/src");
    const overlaySource = join(scratch, "packages/dialectic-core/src");
    mkdirSync(overlaySource, { recursive: true });
    for (const name of readdirSync(sourceDir)) {
      if (name.endsWith(".ts")) writeFileSync(join(overlaySource, name), readFileSync(join(sourceDir, name)));
    }
    const stagedSource = join(repoRoot, "dialectic/engineering/x12-packet-title/packages/dialectic-core/src");
    const patchPath = join(stagedSource, "cli.ts.patch");
    // Once the staged change has LANDED (the root applied it to packages/dialectic-core on 2026-09-10 after the
    // third sol review approved it), the worktree's cli.ts already carries --packet and the patch no longer applies;
    // the overlay then exercises the landed CLI as it is. Before landing, the patch is applied as before.
    const alreadyLanded = readFileSync(join(sourceDir, "cli.ts"), "utf8").includes("--packet");
    if (!alreadyLanded) {
      // The staged modules overlay the copy only before landing; after it, the landed src is the whole overlay (a later
      // landing may move cli.ts past the staged chain.ts, as x5-chain-depth did).
      for (const name of ["chain.ts", "comprehend.ts", "index.ts", "units.ts"]) writeFileSync(join(overlaySource, name), readFileSync(join(stagedSource, name)));
      const applied = Bun.spawnSync(["git", "apply", "--no-index", "--unsafe-paths", "-p0", "--directory", scratch, patchPath], { cwd: repoRoot, stdout: "pipe", stderr: "pipe" });
      if (applied.exitCode !== 0) throw new Error(new TextDecoder().decode(applied.stderr));
      expect(applied.exitCode).toBe(0);
    }
    const corpus = join(scratch, "corpus");
    mkdirSync(corpus, { recursive: true });
    writeFileSync(join(corpus, "root.rn"), `#!renown/1.1\n# root\n\n{<Root points to ^named-only>}\n${item("Root points", "What does root point to?", "named-only")}\n`);
    writeFileSync(join(corpus, "named.rn"), `#!renown/1.1\n# named-only\n\n{<The named concept carries the answer>}\n${item("The named concept", "What does the concept carry?", "answer")}\n`);
    const cli = join(scratch, "packages/dialectic-core/src/cli.ts");
    const judge = 'if grep -q "What does root point to?" "$DIALECTIC_PROMPT_FILE"; then printf "named-only" > "$DIALECTIC_ANSWER_FILE"; else printf "answer" > "$DIALECTIC_ANSWER_FILE"; fi';
    const run = (args: readonly string[]) => {
      const result = Bun.spawnSync(["bun", "run", cli, ...args], { cwd: repoRoot, stdout: "pipe", stderr: "pipe" });
      const stdout = new TextDecoder().decode(result.stdout);
      if (result.exitCode !== 0) throw new Error(`${stdout}\n${new TextDecoder().decode(result.stderr)}`);
      expect(result.exitCode).toBe(0);
      return JSON.parse(stdout) as { readonly packet: string; readonly chains?: readonly { readonly rag: string; readonly packet: string }[]; readonly results?: readonly { readonly file: string; readonly packetMode: string; readonly packet: string | null }[] };
    };
      for (const mode of ["prose", "headed"] as const) {
        const summary = run(["chain", corpus, "--root", "root", "--packet", mode, "--json"]);
        const named = summary.chains!.find((chain) => chain.rag === "named-only")!;
        expect(summary.packet).toBe(mode);
        expect(named.packet).toContain(mode === "headed" ? "# named-only" : "The named concept");
        if (mode === "prose") expect(named.packet).not.toContain("# named-only");
      }
      const defaultChain = run(["chain", corpus, "--root", "root", "--json"]);
      expect(defaultChain.packet).toBe("headed");
      expect(defaultChain.chains!.find((chain) => chain.rag === "named-only")!.packet).toContain("# named-only");
      for (const mode of ["prose", "headed"] as const) {
        const summary = run(["comprehend", corpus, "--root", "root", "--judge", judge, "--packet", mode, "--json"]);
        const named = summary.results!.find((result) => result.file.endsWith("named.rn"))!;
        expect(summary.packet).toBe(mode);
        expect(named.packetMode).toBe(mode);
        expect(named.packet).toContain(mode === "headed" ? "# named-only" : "The named concept");
      }
      const defaultComprehend = run(["comprehend", corpus, "--root", "root", "--judge", judge, "--json"]);
      expect(defaultComprehend.packet).toBe("headed");
      expect(defaultComprehend.results!.find((result) => result.file.endsWith("named.rn"))!.packetMode).toBe("headed");
    } finally {
      rmSync(scratch, { recursive: true, force: true });
      rmSync(scratchRoot, { recursive: true, force: true });
    }
  });
});
