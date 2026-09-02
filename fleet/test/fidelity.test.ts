/**
 * Tests for `fleet fidelity` (ADR-0047 Track F).
 *
 * {<Every git-backed test builds its own scratch repository (never this
 * development repo — the standing rule `test-preload.ts` enforces) and, when
 * a commit's AUTHOR DATE needs to be pinned (to exercise window boundaries
 * precisely), passes an explicit `env` built by `hermeticGitEnv` — filtered
 * the same way the preload filters the ambient environment, then extended
 * with `GIT_AUTHOR_DATE`/`GIT_COMMITTER_DATE`. Passing a caller-supplied
 * `env` opts a spawn OUT of the preload's own sanitization (its own doc
 * comment: "callers that pass their own env are left completely alone"), so
 * skipping this filter here would reintroduce the exact `GIT_DIR` hazard the
 * preload exists to prevent. ^decision ^hazard ^load-bearing>}
 *
 * {<Commit author dates are written in mixed, explicit UTC offsets
 * (`+00:00`, `-04:00`) on purpose — the module under test compares them
 * against prompt receipt times computed from EDT (a fixed UTC-4 offset), and
 * the only way to prove that comparison is offset-agnostic is to feed it
 * offsets that actually differ. ^decision ^why>}
 */
import { afterEach, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { parseDocument, markdownProfile } from "../../packages/renown-core/src/index.ts";
import {
  computeFidelity,
  gitLogAll,
  loadPrompts,
  proxyJudge,
  run,
  type CommitRecord,
} from "../src/fidelity.ts";

const roots: string[] = [];
afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

function scratchDir(prefix: string): string {
  const dir = mkdtempSync(join(tmpdir(), `soverain-fleet-${prefix}-`));
  roots.push(dir);
  return dir;
}

function git(root: string, args: readonly string[], env?: Record<string, string>) {
  const result = spawnSync("git", ["-C", root, ...args], { encoding: "utf8", ...(env ? { env } : {}) });
  if (result.status !== 0) throw new Error(`git ${args.join(" ")} failed: ${result.stderr || result.stdout}`);
  return result.stdout.trim();
}

/** {<Mirrors test-preload.ts's own filter, then layers in the caller's
 * extra vars — needed whenever a test must pin GIT_AUTHOR_DATE, because
 * supplying ANY explicit `env` opts a spawn out of the preload's automatic
 * sanitization. ^decision ^hazard>} */
function hermeticGitEnv(extra: Record<string, string> = {}): Record<string, string> {
  const base: Record<string, string> = {};
  for (const [key, value] of Object.entries(process.env)) {
    if (value === undefined) continue;
    if (key.startsWith("GIT_") && key !== "GIT_EXEC_PATH") continue;
    base[key] = value;
  }
  return { ...base, ...extra };
}

function initRepo(root: string): void {
  git(root, ["init", "-q"]);
  git(root, ["config", "user.name", "Fleet Test"]);
  git(root, ["config", "user.email", "fleet@example.invalid"]);
}

function commitAt(root: string, message: string, isoDate: string, touchedFile: string): void {
  mkdirSync(join(root, touchedFile, ".."), { recursive: true });
  writeFileSync(join(root, touchedFile), `${message}\n`, "utf8");
  git(root, ["add", touchedFile]);
  git(root, ["commit", "-q", "-m", message], hermeticGitEnv({ GIT_AUTHOR_DATE: isoDate, GIT_COMMITTER_DATE: isoDate }));
}

async function captureStdout(fn: () => Promise<number>): Promise<{ code: number; out: string }> {
  const original = process.stdout.write.bind(process.stdout);
  let out = "";
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  (process.stdout as any).write = (chunk: unknown): boolean => {
    out += typeof chunk === "string" ? chunk : String(chunk);
    return true;
  };
  try {
    const code = await fn();
    return { code, out };
  } finally {
    process.stdout.write = original;
  }
}

async function captureStderr(fn: () => Promise<number>): Promise<{ code: number; err: string }> {
  const original = process.stderr.write.bind(process.stderr);
  let err = "";
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  (process.stderr as any).write = (chunk: unknown): boolean => {
    err += typeof chunk === "string" ? chunk : String(chunk);
    return true;
  };
  try {
    const code = await fn();
    return { code, err };
  } finally {
    process.stderr.write = original;
  }
}

// ─── loadPrompts ─────────────────────────────────────────────────────────────

describe("loadPrompts", () => {
  test("reads receipt time from the filename as EDT (UTC-4) converted to an absolute instant", () => {
    const dir = scratchDir("fidelity-prompts-time");
    writeFileSync(join(dir, "2026-08-01-1000-first-thing.md"), "received: x\n\n---\n\nFix the login bug.\n", "utf8");
    const [prompt] = loadPrompts(dir, "prompts");
    expect(prompt?.receiptAt.toISOString()).toBe("2026-08-01T14:00:00.000Z");
  });

  test("extracts the title line after --- byte for byte, with headed and headerless files both handled", () => {
    const dir = scratchDir("fidelity-prompts-title");
    writeFileSync(join(dir, "2026-08-01-1000-headed.md"), "received: x\nsession: y\n\n---\n\nFix the login bug.\nmore text\n", "utf8");
    writeFileSync(join(dir, "2026-08-02-1000-headerless.md"), "Add telemetry to checkout.\nmore text\n", "utf8");
    const prompts = loadPrompts(dir, "prompts");
    expect(prompts[0]?.titleLine).toBe("Fix the login bug.");
    expect(prompts[1]?.titleLine).toBe("Add telemetry to checkout.");
  });

  test("skips README.md and any file that does not match the dataset's filename grammar", () => {
    const dir = scratchDir("fidelity-prompts-skip");
    writeFileSync(join(dir, "README.md"), "not a prompt\n", "utf8");
    writeFileSync(join(dir, "not-dated.md"), "also not a prompt\n", "utf8");
    writeFileSync(join(dir, "2026-08-01-1000-real.md"), "A real prompt.\n", "utf8");
    const prompts = loadPrompts(dir, "prompts");
    expect(prompts.length).toBe(1);
    expect(prompts[0]?.filename).toBe("2026-08-01-1000-real.md");
  });

  test("sorts by receipt instant, breaking ties on filename", () => {
    const dir = scratchDir("fidelity-prompts-sort");
    writeFileSync(join(dir, "2026-08-02-1000-second.md"), "second\n", "utf8");
    writeFileSync(join(dir, "2026-08-01-1000-first.md"), "first\n", "utf8");
    writeFileSync(join(dir, "2026-08-01-0900-earliest.md"), "earliest\n", "utf8");
    const prompts = loadPrompts(dir, "prompts");
    expect(prompts.map((p) => p.filename)).toEqual([
      "2026-08-01-0900-earliest.md",
      "2026-08-01-1000-first.md",
      "2026-08-02-1000-second.md",
    ]);
  });
});

// ─── gitLogAll ───────────────────────────────────────────────────────────────

describe("gitLogAll", () => {
  test("reads sha, author date, author name, subject, and touched paths from a scratch repo", () => {
    const dir = scratchDir("fidelity-gitlog");
    initRepo(dir);
    commitAt(dir, "feat: add login", "2026-08-01T10:00:00-04:00", "src/login.ts");
    const commits = gitLogAll(dir);
    expect(commits.length).toBe(1);
    expect(commits[0]?.subject).toBe("feat: add login");
    expect(commits[0]?.paths).toEqual(["src/login.ts"]);
    expect(commits[0]?.authorDate.toISOString()).toBe("2026-08-01T14:00:00.000Z");
  });

  test("handles multiple commits with mixed UTC offsets consistently as absolute instants", () => {
    const dir = scratchDir("fidelity-gitlog-offsets");
    initRepo(dir);
    commitAt(dir, "feat: one", "2026-08-01T00:00:00+00:00", "a.txt");
    commitAt(dir, "feat: two", "2026-08-01T00:00:00-04:00", "b.txt");
    const commits = [...gitLogAll(dir)].sort((a, b) => a.authorDate.getTime() - b.authorDate.getTime());
    expect(commits.map((c) => c.subject)).toEqual(["feat: one", "feat: two"]);
    expect(commits[1]!.authorDate.getTime() - commits[0]!.authorDate.getTime()).toBe(4 * 60 * 60 * 1000);
  });
});

// ─── proxyJudge / computeFidelity ────────────────────────────────────────────

describe("proxyJudge", () => {
  const commit = (subject: string, paths: readonly string[]): CommitRecord => ({
    sha: "deadbeef", authorDate: new Date("2026-08-01T00:00:00Z"), authorName: "x", subject, paths,
  });

  test("full coverage by commit subject terms scores 1 with no misses", () => {
    const result = proxyJudge.assess("Fix the login bug.", [commit("fix: login bug patched", [])]);
    expect(result.score).toBe(1);
    expect(result.misses).toEqual([]);
  });

  test("coverage can come from touched paths, not only the subject", () => {
    const result = proxyJudge.assess("Update the daring module.", [commit("chore: unrelated cleanup", ["fleet/src/daring.ts"])]);
    // "daring" is absent from the subject but present in the touched path's
    // terms, so it must not show up as a miss even though most of the
    // subject's own words share nothing with the prompt.
    expect(result.misses).not.toContain("daring");
    expect(result.score).toBeGreaterThan(0);
    expect(result.score).toBeLessThan(1);
  });

  test("zero commits in the window is a real, reportable zero — not vacuous", () => {
    const result = proxyJudge.assess("Add telemetry to checkout.", []);
    expect(result.score).toBe(0);
    expect(result.misses).toEqual(["add", "telemetry", "checkout"]);
  });

  test("a prompt with no content words after stopword removal is unscored (null), not a perfect 1", () => {
    const result = proxyJudge.assess("It is the and of a.", []);
    expect(result.score).toBeNull();
    expect(result.misses).toEqual([]);
  });
});

describe("computeFidelity windowing", () => {
  function prompt(filename: string, rawText: string) {
    const [p] = loadPromptsFromMemory(filename, rawText);
    return p!;
  }
  function loadPromptsFromMemory(filename: string, rawText: string) {
    const dir = scratchDir("fidelity-window-fixture");
    writeFileSync(join(dir, filename), rawText, "utf8");
    return loadPrompts(dir, "prompts");
  }

  test("commits before the first prompt are counted, not silently dropped", () => {
    const a = prompt("2026-08-01-1000-a.md", "Fix the login bug.");
    const commits: CommitRecord[] = [
      { sha: "1", authorDate: new Date("2026-08-01T13:00:00Z"), authorName: "x", subject: "before everything", paths: [] },
    ];
    const computation = computeFidelity([a], commits, proxyJudge);
    expect(computation.beforeFirst).toBe(1);
    expect(computation.results[0]?.commits.length).toBe(0);
  });

  test("the last prompt's window is open-ended", () => {
    const a = prompt("2026-08-01-1000-a.md", "Fix the login bug.");
    const farFuture: CommitRecord = { sha: "2", authorDate: new Date("2030-01-01T00:00:00Z"), authorName: "x", subject: "fix login bug", paths: [] };
    const computation = computeFidelity([a], [farFuture], proxyJudge);
    expect(computation.results[0]?.commits.length).toBe(1);
    expect(computation.results[0]?.assessment.score).toBe(1);
  });
});

// ─── CLI ─────────────────────────────────────────────────────────────────────

describe("fleet fidelity CLI", () => {
  test("--help prints usage and exits 0", async () => {
    const { code, out } = await captureStdout(() => run(["--help"]));
    expect(code).toBe(0);
    expect(out).toContain("usage: fleet fidelity");
  });

  test("a missing --prompts directory is a failure (exit 1)", async () => {
    const dir = scratchDir("fidelity-missing-prompts");
    const { code } = await captureStderr(() => run(["--prompts", join(dir, "nope"), "--repo", dir]));
    expect(code).toBe(1);
  });

  test("a missing --repo directory is a failure (exit 1)", async () => {
    const dir = scratchDir("fidelity-missing-repo");
    mkdirSync(join(dir, "prompts"));
    const { code } = await captureStderr(() => run(["--prompts", join(dir, "prompts"), "--repo", join(dir, "nope")]));
    expect(code).toBe(1);
  });

  test("end to end: windows, scores, and a byte-verbatim title needing the fenced fallback", async () => {
    const dir = scratchDir("fidelity-e2e");
    const promptsDir = join(dir, "prompts");
    mkdirSync(promptsDir, { recursive: true });
    initRepo(dir);

    writeFileSync(join(promptsDir, "2026-08-01-1000-first.md"), "received: x\n\n---\n\nFix the login bug.\n", "utf8");
    writeFileSync(join(promptsDir, "2026-08-02-1000-second.md"), "Add telemetry to checkout.\n", "utf8");
    // Deliberately contains a literal "{<" — the renown sequence opener — to
    // exercise the fenced-block fallback rather than inline quoting.
    writeFileSync(join(promptsDir, "2026-08-03-1000-third.md"), "received: x\n\n---\n\nUse {< markers carefully.\n", "utf8");

    commitAt(dir, "before: unrelated setup", "2026-08-01T13:00:00+00:00", "setup.txt");
    commitAt(dir, "fix: login bug patched", "2026-08-01T20:00:00+00:00", "src/login.ts");
    commitAt(dir, "feat: use markers carefully in the renderer", "2026-08-10T00:00:00+00:00", "fleet/src/render.ts");

    const outPath = join(dir, "out", "fidelity.rn");
    const { code, out } = await captureStdout(() =>
      run(["--prompts", promptsDir, "--repo", dir, "--out", outPath, "--json"]),
    );
    expect(code).toBe(0);
    const parsed = JSON.parse(out) as {
      prompts: number;
      beforeFirst: number;
      results: { filename: string; commits: number; score: number | null; misses: readonly string[] }[];
    };
    expect(parsed.prompts).toBe(3);
    expect(parsed.beforeFirst).toBe(1);
    const [first, second, third] = parsed.results;
    expect(first?.score).toBe(1);
    expect(second?.score).toBe(0);
    expect(second?.misses).toEqual(["add", "telemetry", "checkout"]);
    expect(third?.score).toBe(1);

    const written = readFileSync(outPath, "utf8");
    expect(written.startsWith("#!renown/1.1")).toBe(true);
    expect(written).toContain("provenance: derived");
    // The dangerous title reaches the report byte for byte, inside a fence.
    expect(written).toContain("Use {< markers carefully.");
    expect(written).toContain("```text");

    const outcome = parseDocument(written, { documentId: "fidelity-report.rn" as never, profile: markdownProfile });
    expect(outcome.ok).toBe(true);
  });

  test("a title with no dangerous bytes is carried inline in its sequence, quoted", async () => {
    const dir = scratchDir("fidelity-inline-title");
    const promptsDir = join(dir, "prompts");
    mkdirSync(promptsDir, { recursive: true });
    initRepo(dir);
    writeFileSync(join(promptsDir, "2026-08-01-1000-only.md"), "A perfectly ordinary title.\n", "utf8");
    commitAt(dir, "feat: ordinary work", "2026-08-01T15:00:00+00:00", "a.txt");
    const outPath = join(dir, "out.rn");
    const { code } = await captureStdout(() => run(["--prompts", promptsDir, "--repo", dir, "--out", outPath]));
    expect(code).toBe(0);
    const written = readFileSync(outPath, "utf8");
    expect(written).toContain('title: "A perfectly ordinary title."');
  });

  test("the default --out path is fleet/reports/fidelity/<last-prompt-date>.rn, resolved from cwd", async () => {
    const dir = scratchDir("fidelity-default-out");
    const promptsDir = join(dir, "prompts");
    mkdirSync(promptsDir, { recursive: true });
    initRepo(dir);
    writeFileSync(join(promptsDir, "2026-08-05-0900-only.md"), "Only one prompt here.\n", "utf8");
    commitAt(dir, "feat: only commit", "2026-08-05T13:00:00+00:00", "a.txt");
    const previousCwd = process.cwd();
    process.chdir(dir);
    try {
      const { code, out } = await captureStdout(() => run(["--prompts", "prompts", "--repo", "."]));
      expect(code).toBe(0);
      expect(out).toContain("fleet/reports/fidelity/2026-08-05.rn");
      const written = readFileSync(join(dir, "fleet/reports/fidelity/2026-08-05.rn"), "utf8");
      expect(written.startsWith("#!renown/1.1")).toBe(true);
    } finally {
      process.chdir(previousCwd);
    }
  });
});
