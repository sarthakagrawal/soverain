/**
 * The `prompts/` dataset's rule, given teeth (ADR-0047 Track F).
 *
 * {<Two independent guarantees, one file: (1) every prompt this repository has
 * actually COMMITTED was captured once and never rewritten — across every
 * commit `git log --follow` shows for the file, its blob is one and the same
 * (a commit COUNT is the wrong proxy: a merge that unions two independent,
 * byte-identical adds of the same capture shows two commits with no edit,
 * which is exactly what happened on merge/writ-all on 2026-09-02, while a
 * rewrite is a second blob whatever the count); (2) every consumer that reads the dataset
 * (`attest`, `lexicon`, `portrait-tide`, `biographer`, `fidelity`, `daring`)
 * leaves its bytes exactly as it found them, proven by running each one over
 * a throwaway COPY, never the real `prompts/`. ^contract ^load-bearing>}
 *
 * {<A discovered historical rewrite remains a failure unless the current path
 * is restored to its first blob and every divergent blob is preserved verbatim
 * after the metadata separator of a separately named correction file. The
 * correction names both blob ids, so repair makes the violation inspectable
 * without pretending it never happened. ^contract ^correction ^append-only>}
 *
 * {<As of this write, most of `prompts/*.md` sit UNTRACKED in this worktree
 * (copied onto disk from a different branch/session so this worktree's
 * agents can read them; the orchestrator commits them at merge) — only a
 * handful plus `README.md` are actually committed here. Guarantee (1) can
 * only be checked against what git has ever recorded, so an untracked or
 * dirty file is SKIPPED (`test.skip`, with the reason in the test name), not
 * failed — "not yet captured" is a true, different state from "captured
 * twice". ^decision ^skip-reason>}
 *
 * {<Guarantee (2)'s six consumers are dynamically imported through a lookup
 * table (`CONSUMER_MODULES`), never a literal `import("../src/x.ts")` in
 * source — mirroring `fleet/src/cli.ts`'s own ONE_SHOT_VERBS dispatch and for
 * the identical reason its header states: a bare literal specifier makes
 * `tsc` resolve the module at COMPILE time, which would fail this whole
 * suite (and this file) the moment any owner's module does not exist yet. A
 * lookup-table value is just a `string` to the type checker. Track F landed
 * before Track A's `lexicon.ts`, so that consumer is `test.skip`ped with the
 * reason recorded — exactly the "run only those whose modules exist, and say
 * so" the brief asks for; the other five exist and are exercised for real.
 * ^decision ^hazard ^load-bearing>}
 *
 * {<A consumer's OWN required inputs beyond `prompts/` (`portraits/wants.rn`,
 * `design-questions/`, the portrait itself) are pointed at the real,
 * already-landed repository files rather than synthetic fixtures — they are
 * read-only here, Track F does not own their shape, and reconstructing valid
 * minimal fixtures for formats this track does not own would risk a false
 * failure of ITS OWN if that track's format evolves. Only `prompts/` (this
 * track's actual subject) is ever pointed at a scratch copy, and the
 * assertion is unconditional on the consumer's exit code — a consumer that
 * fails for an unrelated reason must STILL not have touched the dataset.
 * ^decision ^scope>}
 */
import { afterEach, describe, expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { REPO_ROOT, sha256 } from "../src/util.ts";

const PROMPTS_DIR = join(REPO_ROOT, "prompts");

// ─── guarantee 1: every tracked prompt has exactly one blob across its history ──

function gitPorcelainStatus(relPath: string): string {
  const result = spawnSync("git", ["-C", REPO_ROOT, "status", "--porcelain", "--", relPath], { encoding: "utf8" });
  return result.stdout.trim();
}

const ZERO_BLOB = "0".repeat(40);

interface PromptHistory {
  readonly original: string;
  readonly current: string;
  readonly blobs: readonly string[];
}

function promptHistory(relPath: string): PromptHistory {
  const log = spawnSync("git", ["-C", REPO_ROOT, "log", "--follow", "--format=", "--raw", "--no-abbrev", "--", relPath], { encoding: "utf8" });
  const transitions = log.stdout.split("\n").flatMap((line) => {
    const match = /^:\d{6} \d{6} ([0-9a-f]{40}) ([0-9a-f]{40}) /.exec(line);
    return match === null ? [] : [{ before: match[1]!, after: match[2]! }];
  });
  const oldest = transitions.at(-1);
  if (oldest === undefined || oldest.after === ZERO_BLOB) throw new Error(`no captured blob history for ${relPath}`);
  const current = spawnSync("git", ["-C", REPO_ROOT, "rev-parse", `HEAD:${relPath}`], { encoding: "utf8" });
  if (current.status !== 0) throw new Error(`cannot resolve current prompt blob for ${relPath}`);
  const blobs = new Set<string>();
  for (const transition of transitions) {
    if (transition.before !== ZERO_BLOB) blobs.add(transition.before);
    if (transition.after !== ZERO_BLOB) blobs.add(transition.after);
  }
  return { original: oldest.after, current: current.stdout.trim(), blobs: [...blobs].sort() };
}

interface PromptCorrection {
  readonly path: string;
  readonly target: string;
  readonly originalBlob: string;
  readonly divergentBlob: string;
  readonly body: string;
}

function promptCorrections(): readonly PromptCorrection[] {
  return readdirSync(PROMPTS_DIR).filter((name) => /-correction-\d{4}-\d{2}-\d{2}\.md$/.test(name)).flatMap((name) => {
    const source = readFileSync(join(PROMPTS_DIR, name), "utf8");
    const split = source.indexOf("\n---\n");
    if (split < 0) return [];
    const header = source.slice(0, split);
    const field = (key: string): string => new RegExp(`^${key}: (.+)$`, "m").exec(header)?.[1]?.trim() ?? "";
    return [{
      path: `prompts/${name}`,
      target: field("correction-of"),
      originalBlob: field("original-git-blob"),
      divergentBlob: field("divergent-git-blob"),
      body: source.slice(split + "\n---\n".length),
    }];
  });
}

function promptHistoryViolation(relPath: string): string | null {
  const corrections = promptCorrections();
  const self = corrections.find((correction) => correction.path === relPath);
  if (self !== undefined) {
    const target = promptHistory(self.target);
    if (self.originalBlob !== target.original) return `${relPath}: declared original blob does not equal ${self.target}'s first capture`;
    if (!target.blobs.includes(self.divergentBlob)) return `${relPath}: declared divergent blob is absent from ${self.target}'s history`;
    const historical = spawnSync("git", ["-C", REPO_ROOT, "cat-file", "blob", self.divergentBlob], { encoding: "utf8" });
    if (historical.status !== 0 || self.body !== historical.stdout) return `${relPath}: preserved body does not equal divergent blob ${self.divergentBlob}`;
    return null;
  }
  const history = promptHistory(relPath);
  if (history.blobs.length === 1) return null;
  if (history.current !== history.original) return `${relPath}: current blob is not the original captured blob`;
  for (const blob of history.blobs.filter((candidate) => candidate !== history.original)) {
    const matches = corrections.filter((correction) => correction.target === relPath && correction.originalBlob === history.original && correction.divergentBlob === blob);
    if (matches.length !== 1) return `${relPath}: divergent blob ${blob} has ${matches.length} exact correction records`;
    const historical = spawnSync("git", ["-C", REPO_ROOT, "cat-file", "blob", blob], { encoding: "utf8" });
    if (historical.status !== 0 || matches[0]!.body !== historical.stdout) return `${matches[0]!.path}: preserved body does not equal divergent blob ${blob}`;
  }
  return null;
}

describe("every tracked prompts/*.md is captured once and never rewritten", () => {
  const files = readdirSync(PROMPTS_DIR).filter((name) => name.endsWith(".md")).sort();
  for (const file of files) {
    const relPath = `prompts/${file}`;
    const status = gitPorcelainStatus(relPath);
    const captured = status.length === 0;
    const reason = captured ? "" : ` [not yet captured: ${status.startsWith("??") ? "untracked" : `dirty (${status})`}]`;
    const runner = captured ? test : test.skip;
    runner(`${relPath}${reason}`, () => {
      expect(promptHistoryViolation(relPath)).toBeNull();
    });
  }
});

// ─── guarantee 2: consumers leave prompts/ bytes unchanged ─────────────────

/**
 * {<Computed member access into this table, never a bare string literal
 * inside `import(...)` — see the header note above. ^hazard>}
 */
const CONSUMER_MODULES = {
  attest: "../src/attest.ts",
  lexicon: "../src/lexicon.ts",
  "portrait-tide": "../src/portrait-tide.ts",
  biographer: "../src/biographer.ts",
  fidelity: "../src/fidelity.ts",
  daring: "../src/daring.ts",
} as const;

type ConsumerName = keyof typeof CONSUMER_MODULES;

function consumerExists(name: ConsumerName): boolean {
  return existsSync(join(REPO_ROOT, "fleet/src", `${name}.ts`));
}

async function loadConsumer(name: ConsumerName): Promise<{ run: (argv: readonly string[]) => Promise<number> }> {
  const mod = await import(CONSUMER_MODULES[name]);
  return mod as { run: (argv: readonly string[]) => Promise<number> };
}

const roots: string[] = [];
afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

function scratchDir(prefix: string): string {
  const dir = mkdtempSync(join(tmpdir(), `soverain-fleet-${prefix}-`));
  roots.push(dir);
  return dir;
}

const SAMPLE_PROMPT_FILES = [
  "2026-08-29-0157-commit-reckon-on-its-own-branch.md",
  "2026-09-02-0157-implement-the-portrait-ideas-in-one-shot-and-merge-to-main.md",
] as const;

function git(root: string, args: readonly string[]): void {
  const result = spawnSync("git", ["-C", root, ...args], { encoding: "utf8" });
  if (result.status !== 0) throw new Error(`git ${args.join(" ")} failed: ${result.stderr || result.stdout}`);
}

/** A fresh scratch git repo seeded with byte-for-byte copies of two real,
 * small prompt files — never the real `prompts/` directory itself. */
function scratchRepoWithPrompts(): { readonly root: string; readonly promptsDir: string } {
  const root = scratchDir("prompts-immutable");
  const promptsDir = join(root, "prompts");
  mkdirSync(promptsDir, { recursive: true });
  for (const name of SAMPLE_PROMPT_FILES) {
    writeFileSync(join(promptsDir, name), readFileSync(join(PROMPTS_DIR, name)));
  }
  git(root, ["init", "-q"]);
  git(root, ["config", "user.name", "Fleet Test"]);
  git(root, ["config", "user.email", "fleet@example.invalid"]);
  git(root, ["add", "-A"]);
  git(root, ["commit", "-q", "-m", "feat: seed scratch repo with sample prompts"]);
  return { root, promptsDir };
}

function fingerprint(dir: string): Readonly<Record<string, string>> {
  const out: Record<string, string> = {};
  for (const name of readdirSync(dir).sort()) out[name] = sha256(readFileSync(join(dir, name)));
  return out;
}

/** Runs `run(argv)`, discarding whatever it returns or throws — only the
 * dataset's bytes are under test here, not the consumer's own success — and
 * silencing its stdout/stderr (every consumer here is a reporting tool that
 * prints a table or a JSON/renown document, none of which this test needs
 * to read). */
async function runIgnoringOutcome(run: (argv: readonly string[]) => Promise<number>, argv: readonly string[]): Promise<void> {
  const originalOut = process.stdout.write.bind(process.stdout);
  const originalErr = process.stderr.write.bind(process.stderr);
  const silence = () => true;
  process.stdout.write = silence as typeof process.stdout.write;
  process.stderr.write = silence as typeof process.stderr.write;
  try {
    await run(argv);
  } catch {
    // deliberately ignored — see the doc comment above
  } finally {
    process.stdout.write = originalOut;
    process.stderr.write = originalErr;
  }
}

describe("consumers leave prompts/ bytes unchanged after a run over a temp copy", () => {
  const attestRunner = consumerExists("attest") ? test : test.skip;
  attestRunner("attest leaves prompts/ bytes unchanged", async () => {
    const { root, promptsDir } = scratchRepoWithPrompts();
    const targetPath = join(root, "target.rn");
    writeFileSync(targetPath, "#!renown/1.1\n{<A simple fact with no quotes to attest. ^fact>}\n", "utf8");
    const before = fingerprint(promptsDir);
    const { run } = await loadConsumer("attest");
    await runIgnoringOutcome(run, [targetPath, "--repo", root]);
    expect(fingerprint(promptsDir)).toEqual(before);
  });

  const lexiconRunner = consumerExists("lexicon") ? test : test.skip;
  lexiconRunner("lexicon leaves prompts/ bytes unchanged [skipped: fleet/src/lexicon.ts not present yet]", async () => {
    const { root, promptsDir } = scratchRepoWithPrompts();
    const before = fingerprint(promptsDir);
    const { run } = await loadConsumer("lexicon");
    // {<`--repo` is NOT optional here, unlike the other five: lexicon's
    // default root is `REPO_ROOT` (the real repository), not `process.cwd()`
    // — omitting it would make this test write a real scan of the actual
    // repo over Track A's own `portraits/lexicon/**` deliverable. Caught
    // empirically: an early version of this test omitted `--repo` and did
    // exactly that (harmlessly, only because lexicon's output happens to be
    // deterministic and the inputs hadn't changed — confirmed by re-running
    // it and diffing byte-for-byte). `--out-dir` is scoped into the same
    // scratch root for the same reason. ^decision ^hazard ^load-bearing>}
    await runIgnoringOutcome(run, ["--repo", root, "--out-dir", join(root, "portraits", "lexicon")]);
    expect(fingerprint(promptsDir)).toEqual(before);
  });

  const portraitTideRunner = consumerExists("portrait-tide") ? test : test.skip;
  portraitTideRunner("portrait-tide leaves prompts/ bytes unchanged", async () => {
    const { root, promptsDir } = scratchRepoWithPrompts();
    const before = fingerprint(promptsDir);
    const { run } = await loadConsumer("portrait-tide");
    await runIgnoringOutcome(run, ["--at", "2026-09-02", "--prompts", promptsDir, "--out", join(root, "out", "tide.rn"), "--json"]);
    expect(fingerprint(promptsDir)).toEqual(before);
  });

  const biographerRunner = consumerExists("biographer") ? test : test.skip;
  biographerRunner("biographer leaves prompts/ bytes unchanged", async () => {
    const { root, promptsDir } = scratchRepoWithPrompts();
    const before = fingerprint(promptsDir);
    const { run } = await loadConsumer("biographer");
    await runIgnoringOutcome(run, [
      "--subject", "sarthak", "--at", "2026-09-02", "--prompts", promptsDir, "--out", join(root, "out", "memoir.rn"), "--json",
    ]);
    expect(fingerprint(promptsDir)).toEqual(before);
  });

  const fidelityRunner = consumerExists("fidelity") ? test : test.skip;
  fidelityRunner("fidelity leaves prompts/ bytes unchanged", async () => {
    const { root, promptsDir } = scratchRepoWithPrompts();
    const before = fingerprint(promptsDir);
    const { run } = await loadConsumer("fidelity");
    await runIgnoringOutcome(run, ["--prompts", promptsDir, "--repo", root, "--out", join(root, "out", "fidelity.rn"), "--json"]);
    expect(fingerprint(promptsDir)).toEqual(before);
  });

  const daringRunner = consumerExists("daring") ? test : test.skip;
  daringRunner("daring leaves prompts/ bytes unchanged", async () => {
    const { root, promptsDir } = scratchRepoWithPrompts();
    const proposedPath = join(root, "proposed.rn");
    writeFileSync(proposedPath, "#!renown/1.1\n{<A proposal sentence to compare. ^fact>}\n", "utf8");
    const before = fingerprint(promptsDir);
    const { run } = await loadConsumer("daring");
    await runIgnoringOutcome(run, ["--asked", join(promptsDir, SAMPLE_PROMPT_FILES[0]), "--proposed", proposedPath, "--json"]);
    expect(fingerprint(promptsDir)).toEqual(before);
  });
});
