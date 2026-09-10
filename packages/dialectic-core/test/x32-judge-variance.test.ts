import { afterAll, describe, expect, setDefaultTimeout, test } from "bun:test";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

setDefaultTimeout(60_000);

const ANSWER_FILE_ENV = "DIALECTIC_ANSWER_FILE";
const PROMPT_FILE_ENV = "DIALECTIC_PROMPT_FILE";

type JudgeCommand = { readonly shell: string; readonly timeoutMs: number };

let stagedSourceRoot: string | undefined;

function scratchDirectory(prefix: string): string {
  const root = repositoryRoot();
  const grant = join(root, "dialectic/engineering/x32-judge-variance", "scratch");
  mkdirSync(grant, { recursive: true });
  return mkdtempSync(join(grant, prefix));
}

function stagedSource(): string {
  if (stagedSourceRoot !== undefined) return stagedSourceRoot;
  const root = repositoryRoot();
  const scratch = scratchDirectory("runtime-");
  const overlay = join(scratch, "packages/dialectic-core/src");
  mkdirSync(overlay, { recursive: true });
  const source = join(root, "packages/dialectic-core/src");
  for (const name of readdirSync(source)) if (name.endsWith(".ts")) cpSync(join(source, name), join(overlay, name));
  // Landed 2026-09-10 (X32 approved at its fourth sol review): once runs.ts sits in the landed src the overlay
  // exercises the landed modules as they are; before landing, the staged copies were laid over it.
  const alreadyLanded = existsSync(join(source, "runs.ts"));
  if (!alreadyLanded) {
    const staged = join(root, "dialectic/engineering/x32-judge-variance/packages/dialectic-core/src");
    for (const name of ["approval.ts", "index.ts", "runs.ts"]) cpSync(join(staged, name), join(overlay, name));
  }
  stagedSourceRoot = overlay;
  return overlay;
}

async function stagedModules() {
  const source = stagedSource();
  const suffix = `?x32=${Date.now()}`;
  return {
    chain: await import(`${pathToFileURL(join(source, "chain.ts")).href}${suffix}`),
    runs: await import(`${pathToFileURL(join(source, "runs.ts")).href}${suffix}`),
  };
}

afterAll(() => {
  if (stagedSourceRoot !== undefined) rmSync(join(stagedSourceRoot, "../../.."), { recursive: true, force: true });
});

const item = (target: string, question: string, answer: string) =>
  `{<record: comprehension-item\nschema: soverain/comprehension-item@1\ntarget: ${target}\nquestion: ${question}\nanswer: ${answer}\n^comprehension-item>}`;

function corpusDirectory(): string {
  const root = scratchDirectory("corpus-");
  writeFileSync(
    join(root, "root.rn"),
    `#!renown/1.1\n# root\n\n{<Root carries answer>}\n${item("Root carries", "What does root carry?", "answer")}\n`,
    "utf8",
  );
  return root;
}

function shellQuote(value: string): string {
  return `'${value.replaceAll("'", `'"'"'`)}'`;
}

function changingJudge(counter: string): JudgeCommand {
  const quoted = shellQuote(counter);
  return {
    timeoutMs: 5000,
    shell: `count=$(cat ${quoted} 2>/dev/null || printf 0); count=$((count + 1)); printf "%s" "$count" > ${quoted}; if [ "$count" -eq 2 ]; then printf UNKNOWN > "$${ANSWER_FILE_ENV}"; else printf answer > "$${ANSWER_FILE_ENV}"; fi`,
  };
}

function blindOnceJudge(counter: string): JudgeCommand {
  const quoted = shellQuote(counter);
  return {
    timeoutMs: 5000,
    shell: `count=$(cat ${quoted} 2>/dev/null || printf 0); count=$((count + 1)); printf "%s" "$count" > ${quoted}; if grep -q "You have been given no passage." "$${PROMPT_FILE_ENV}"; then printf UNKNOWN > "$${ANSWER_FILE_ENV}"; else printf answer > "$${ANSWER_FILE_ENV}"; fi`,
  };
}

function repositoryRoot(): string {
  const result = Bun.spawnSync(["git", "rev-parse", "--show-toplevel"], { cwd: import.meta.dir, stdout: "pipe" });
  return new TextDecoder().decode(result.stdout).trim();
}

describe("X32 run statistics", () => {
  test("reproduces the frozen fixture's 16 flips over 213 ordered pairs", async () => {
    const root = repositoryRoot();
    const { runs: runCore } = await stagedModules();
    const fixtureRuns = [1, 2, 3].map((number) => JSON.parse(readFileSync(
      join(root, `dialectic/experiments/results/x32-rag-loyal-opposition/run${number}.json`),
      "utf8",
    )) as { readonly correct: number; readonly results: readonly { readonly correct: boolean; readonly packetDigest: string }[] });
    const statistics = runCore.summarizeCorrectness(fixtureRuns.map((run) => run.results.map((result) => result.correct)));
    expect(statistics.scores).toEqual([67, 68, 66]);
    expect(statistics.median).toBe(67);
    expect(statistics.range).toEqual({ min: 66, max: 68 });
    expect(statistics.flips.pairs).toBe(213);
    expect(statistics.flips.flipped).toBe(16);
    expect(statistics.flips.rate).toBe(16 / 213);
    expect(new Set(fixtureRuns.map((run) => run.results.map((result) => result.packetDigest).join("\n"))).size).toBe(1);
  });

  test("plans one packet and varies only the sequential judge outcomes", async () => {
    const corpus = corpusDirectory();
    const counter = scratchDirectory("counter-");
    const rootPath = join(corpus, "root.rn");
    const source = readFileSync(rootPath, "utf8");
    try {
      const { chain, runs } = await stagedModules();
      const record = runs.comprehendCorpusRuns(chain.loadCorpus(corpus), {
        root: "root",
        judge: changingJudge(join(counter, "calls")),
        blind: false,
        runs: 3,
      });
      expect(record.runs).toBe(3);
      expect(record.scores).toEqual([1, 0, 1]);
      expect(record.median).toBe(1);
      expect(record.range).toEqual({ min: 0, max: 1 });
      expect(record.flips).toEqual({ pairs: 3, flipped: 2, rate: 2 / 3 });
      expect(record.durationsMs).toHaveLength(3);
      expect(record.outcomes).toHaveLength(1);
      expect(record.outcomes[0]!.packetDigest).not.toBe("");
      expect(record.outcomes[0]!.outcomes.map((outcome) => outcome.correct)).toEqual([true, false, true]);
      expect(record.outcomes[0]!.outcomes.map((outcome) => outcome.run)).toEqual([1, 2, 3]);
      expect(record.corpusDigest).toMatch(/^[0-9a-f]{64}$/u);
      writeFileSync(rootPath, source.replace("What does root carry?", "What does root carry now?"), "utf8");
      const mutated = runs.comprehendCorpusRuns(chain.loadCorpus(corpus), {
        root: "root",
        judge: { timeoutMs: 5000, shell: `printf answer > "$${ANSWER_FILE_ENV}"` },
        blind: false,
        runs: 1,
      });
      expect(mutated.corpusDigest).not.toBe(record.corpusDigest);
      expect(mutated.outcomes[0]!.question).toBe("What does root carry now?");
      expect(mutated.outcomes[0]!.packetDigest).toBe(record.outcomes[0]!.packetDigest);
      writeFileSync(rootPath, source, "utf8");
      const expectedAnswerSource = source.replace("answer: answer", "answer: result");
      expect(expectedAnswerSource).not.toBe(source);
      writeFileSync(rootPath, expectedAnswerSource, "utf8");
      const expectedAnswerMutation = runs.comprehendCorpusRuns(chain.loadCorpus(corpus), {
        root: "root",
        judge: { timeoutMs: 5000, shell: `printf answer > "$${ANSWER_FILE_ENV}"` },
        blind: false,
        runs: 1,
      });
      expect(expectedAnswerMutation.corpusDigest).not.toBe(record.corpusDigest);
      expect(expectedAnswerMutation.outcomes[0]!.question).toBe(record.outcomes[0]!.question);
      expect(expectedAnswerMutation.outcomes[0]!.expected).toBe("result");
      expect(expectedAnswerMutation.outcomes[0]!.packetDigest).toBe(record.outcomes[0]!.packetDigest);
    } finally {
      writeFileSync(rootPath, source, "utf8");
      rmSync(corpus, { recursive: true, force: true });
      rmSync(counter, { recursive: true, force: true });
    }
  });

  test("runs the blind pretest once per item and records its admissibility", async () => {
    const corpus = corpusDirectory();
    const counter = scratchDirectory("blind-");
    try {
      const { chain, runs } = await stagedModules();
      const record = runs.comprehendCorpusRuns(chain.loadCorpus(corpus), {
        root: "root",
        judge: blindOnceJudge(join(counter, "calls")),
        blind: true,
        runs: 3,
      });
      expect(readFileSync(join(counter, "calls"), "utf8")).toBe("4");
      expect(record.admissibility.scope).toBe("per-item");
      expect(record.outcomes[0]!.admitted).toBe(true);
      expect(record.outcomes[0]!.blindAnswer).toBe("UNKNOWN");
      expect(record.scores).toEqual([1, 1, 1]);
      expect(record.flips.flipped).toBe(0);
    } finally {
      rmSync(corpus, { recursive: true, force: true });
      rmSync(counter, { recursive: true, force: true });
    }
  });
});

describe("X32 CLI patch", () => {
  test("applies the whole patch and exposes both runs and the approval gate", () => {
    const root = repositoryRoot();
    const scratch = scratchDirectory("cli-");
    try {
      const source = join(root, "packages/dialectic-core/src");
      const overlay = join(scratch, "packages/dialectic-core/src");
      mkdirSync(overlay, { recursive: true });
      // Landed 2026-09-10 (X32 approved at its fourth sol review): once the landed cli.ts carries approval-check the
      // overlay is the landed src as it is; before landing, the staged modules and patch were laid over the copy.
      const alreadyLanded = readFileSync(join(source, "cli.ts"), "utf8").includes("approval-check");
      for (const name of readdirSync(source)) if (name.endsWith(".ts")) cpSync(join(source, name), join(overlay, name));
      if (!alreadyLanded) {
        const staged = join(root, "dialectic/engineering/x32-judge-variance/packages/dialectic-core/src");
        for (const name of ["approval.ts", "index.ts", "runs.ts"]) cpSync(join(staged, name), join(overlay, name));
        const patch = join(staged, "cli.ts.patch");
        const applied = Bun.spawnSync(["git", "apply", "--no-index", "--unsafe-paths", "-p0", "--directory", scratch, patch], {
          cwd: root,
          stdout: "pipe",
          stderr: "pipe",
        });
        if (applied.exitCode !== 0) throw new Error(new TextDecoder().decode(applied.stderr));
      }
      const cli = join(overlay, "cli.ts");
      const recordPath = join(scratch, "record.json");
      writeFileSync(recordPath, JSON.stringify({ runs: 1 }), "utf8");
      const refused = Bun.spawnSync([process.execPath, "run", cli, "approval-check", recordPath, "--json"], {
        cwd: root,
        stdout: "pipe",
        stderr: "pipe",
      });
      expect(refused.exitCode).toBe(1);
      expect(JSON.parse(new TextDecoder().decode(refused.stdout))).toMatchObject({ ok: false, runs: 1, minimumRuns: 3 });
      writeFileSync(recordPath, JSON.stringify({ runs: 3 }), "utf8");
      const accepted = Bun.spawnSync([process.execPath, "run", cli, "approval-check", recordPath, "--json"], {
        cwd: root,
        stdout: "pipe",
        stderr: "pipe",
      });
      expect(accepted.exitCode).toBe(0);
      expect(JSON.parse(new TextDecoder().decode(accepted.stdout))).toMatchObject({ ok: true, runs: 3, minimumRuns: 3 });
      const corpus = join(scratch, "corpus");
      mkdirSync(corpus, { recursive: true });
      writeFileSync(join(corpus, "root.rn"), `#!renown/1.1\n# root\n\n{<Root carries answer>}\n${item("Root carries", "What does root carry?", "answer")}\n`, "utf8");
      const judge = `printf answer > "$${ANSWER_FILE_ENV}"`;
      const one = Bun.spawnSync([process.execPath, "run", cli, "comprehend", corpus, "--root", "root", "--judge", judge, "--runs", "1", "--json"], {
        cwd: root,
        stdout: "pipe",
        stderr: "pipe",
      });
      expect(one.exitCode).toBe(0);
      expect(JSON.parse(new TextDecoder().decode(one.stdout))).toMatchObject({ runs: 1, scores: [1], median: 1, range: { min: 1, max: 1 } });
      const human = Bun.spawnSync([process.execPath, "run", cli, "comprehend", corpus, "--root", "root", "--judge", judge, "--runs", "1"], {
        cwd: root,
        stdout: "pipe",
        stderr: "pipe",
      });
      expect(human.exitCode).toBe(0);
      expect(new TextDecoder().decode(human.stdout)).toContain("one run is not a measurement of the corpus (X32)");
    } finally {
      rmSync(scratch, { recursive: true, force: true });
    }
  });
});
