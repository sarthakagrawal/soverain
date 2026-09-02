/**
 * `fleet writer` over a scratch repository holding a poem in four versions at
 * four (deliberately NON-monotonic) completions — the brief's own fixture —
 * plus direct unit coverage of the pure `completionOf`/`repoRelativePath`
 * helpers that do not need git at all.
 */
import { afterEach, describe, expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

import { systemGitRunner } from "../../packages/writ-core/src/index.ts";
import { completionOf, repoRelativePath, run } from "../src/writer.ts";

const dirs: string[] = [];
function scratchDir(): string {
  const dir = mkdtempSync(join(tmpdir(), "soverain-fleet-writer-"));
  dirs.push(dir);
  return realpathSync(dir); // see galley.test.ts: git reports realpaths on macOS
}
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function git(cwd: string, ...args: string[]): { readonly exitCode: number; readonly stdout: string; readonly stderr: string } {
  return systemGitRunner.run({ cwd, args });
}
function gitOk(cwd: string, ...args: string[]): string {
  const result = git(cwd, ...args);
  if (result.exitCode !== 0) throw new Error(`git ${args.join(" ")} failed in ${cwd}: ${result.stderr}`);
  return result.stdout;
}
function initRepo(root: string): void {
  mkdirSync(root, { recursive: true });
  gitOk(root, "init", "-q", "-b", "main");
}
function commitAll(root: string, subject: string): string {
  gitOk(root, "add", "-A");
  gitOk(root, "-c", "user.name=test", "-c", "user.email=test@example.invalid", "-c", "commit.gpgsign=false", "commit", "-q", "-m", subject);
  return gitOk(root, "rev-parse", "HEAD").trim();
}

async function captureOutput(fn: () => Promise<number>): Promise<{ readonly code: number; readonly out: string; readonly err: string }> {
  const originalOut = process.stdout.write.bind(process.stdout);
  const originalErr = process.stderr.write.bind(process.stderr);
  let out = "";
  let err = "";
  process.stdout.write = ((chunk: string | Uint8Array) => {
    out += typeof chunk === "string" ? chunk : Buffer.from(chunk).toString("utf8");
    return true;
  }) as typeof process.stdout.write;
  process.stderr.write = ((chunk: string | Uint8Array) => {
    err += typeof chunk === "string" ? chunk : Buffer.from(chunk).toString("utf8");
    return true;
  }) as typeof process.stderr.write;
  try {
    const code = await fn();
    return { code, out, err };
  } finally {
    process.stdout.write = originalOut;
    process.stderr.write = originalErr;
  }
}

// ─── pure helpers, no git ───────────────────────────────────────────────────

describe("completionOf", () => {
  test("reads the first sequence's scalar ^completion[x]", () => {
    expect(completionOf("{<half done. ^completion[0.5]>}\n\nbody\n", "x.rn")).toBe(0.5);
  });

  test("skips a completion rag with no modifier at all and keeps scanning", () => {
    const text = "{<a marker, no reading. ^completion>}\n\n{<half done. ^completion[0.5]>}\n";
    expect(completionOf(text, "x.rn")).toBe(0.5);
  });

  test("skips an interval modifier — a range is not a completion reading", () => {
    const text = "{<a range, not a reading. ^completion[0,1]>}\n\n{<half done. ^completion[0.5]>}\n";
    expect(completionOf(text, "x.rn")).toBe(0.5);
  });

  test("returns null when no sequence carries a completion rag", () => {
    expect(completionOf("{<just a fact. ^fact>}\n", "x.rn")).toBeNull();
  });

  test("returns null when the text does not parse as renown", () => {
    expect(completionOf("{<unterminated", "x.rn")).toBeNull();
  });
});

describe("repoRelativePath", () => {
  test("treats a relative path as already repository-relative", () => {
    expect(repoRelativePath("/repo", "poem.rn")).toBe("poem.rn");
    expect(repoRelativePath("/repo", "./poem.rn")).toBe("poem.rn");
  });

  test("makes an absolute path repository-relative", () => {
    expect(repoRelativePath("/repo", "/repo/sub/poem.rn")).toBe("sub/poem.rn");
  });

  test("refuses an absolute path outside the repository", () => {
    expect(() => repoRelativePath("/repo", "/elsewhere/poem.rn")).toThrow();
  });
});

// ─── the poem fixture: four versions, four NON-monotonic completions ───────

function poem(note: string, completion: string, body: string): string {
  return `# a poem\n\n{<${note} ^completion[${completion}]>}\n\n${body}\n`;
}

/**
 * Deliberately non-monotonic (0.3, 0.9, 0.5, 0.8) so "the LATEST version
 * whose completion is at least x" is distinguishable from "the version with
 * the HIGHEST completion" or "the FIRST version to cross x" — three readings
 * the brief's one sentence does not by itself rule out. See writer.ts's
 * header ^decision ^cursor-direction / the module's `open` implementation.
 */
const V1 = poem("draft one", "0.3", "Roses are red,\nviolets are blue,");
const V2 = poem("draft two, ahead of schedule", "0.9", "Roses are red,\nviolets are blue,\nrenown compiles clean,\nand the poem is nearly through.");
const V3 = poem("draft three, cut back after review", "0.5", "Roses are red,\nviolets are blue,");
const V4 = poem("draft four, polish pass", "0.8", "Roses are red,\nviolets are blue,\nrenown compiles clean,\nthe tests pass too.");

function poemRepo(): { readonly root: string; readonly commits: readonly string[] } {
  // Nested one level below the scratch dir (not `root = scratchDir()` itself)
  // so `dirname(root)` is exclusive to THIS repo, never the shared OS tmpdir
  // every other test's scratch dir also lives directly under.
  const root = join(scratchDir(), "repo");
  initRepo(root);
  const commits: string[] = [];
  for (const [subject, text] of [
    ["v1: draft one", V1],
    ["v2: draft two, ahead of schedule", V2],
    ["v3: draft three, cut back after review", V3],
    ["v4: draft four, polish pass", V4],
  ] as const) {
    writeFileSync(join(root, "poem.rn"), text, "utf8");
    commits.push(commitAll(root, subject));
  }
  return { root, commits };
}

describe("fleet writer list", () => {
  test("lists all four versions, newest first, with their completions", async () => {
    const { root, commits } = poemRepo();
    const { code, out } = await captureOutput(() => run(["poem.rn", "--repo", root, "list", "--json"]));
    expect(code).toBe(0);
    const result = JSON.parse(out) as { path: string; cursorIndex: number | null; versions: { commitId: string; completion: number | null; subject: string }[] };
    expect(result.path).toBe("poem.rn");
    expect(result.cursorIndex).toBeNull();
    expect(result.versions.map((v) => v.completion)).toEqual([0.8, 0.5, 0.9, 0.3]);
    expect(result.versions.map((v) => v.commitId)).toEqual([...commits].reverse());
    expect(result.versions[0]?.subject).toBe("v4: draft four, polish pass");
  });

  test("table mode renders one row per version plus a header", async () => {
    const { root } = poemRepo();
    const { code, out } = await captureOutput(() => run(["poem.rn", "--repo", root, "list"]));
    expect(code).toBe(0);
    expect(out.trim().split("\n").length).toBe(5); // header + 4 versions
    expect(out).toContain("0.80");
    expect(out).toContain("0.30");
  });

  test("excludes a version that deleted the file — no fifth entry, no crash", async () => {
    const { root } = poemRepo();
    gitOk(root, "rm", "-q", "poem.rn");
    commitAll(root, "v5: retract the poem");

    const { code, out } = await captureOutput(() => run(["poem.rn", "--repo", root, "list", "--json"]));
    expect(code).toBe(0);
    const result = JSON.parse(out) as { versions: unknown[] };
    expect(result.versions.length).toBe(4);
  });

  test("an absolute --file path resolves the same as a repo-relative one", async () => {
    const { root } = poemRepo();
    const { code, out } = await captureOutput(() => run([join(root, "poem.rn"), "--repo", root, "list", "--json"]));
    expect(code).toBe(0);
    const result = JSON.parse(out) as { versions: unknown[] };
    expect(result.versions.length).toBe(4);
  });
});

describe("fleet writer open --completion", () => {
  test("returns the LATEST version meeting the threshold, not the one with the highest completion", async () => {
    const { root, commits } = poemRepo();
    // v4 (0.8) is newer than v2 (0.9); both clear 0.6, so the latest — v4 — wins.
    const { code, out } = await captureOutput(() => run(["poem.rn", "--repo", root, "open", "--completion", "0.6", "--json"]));
    expect(code).toBe(0);
    const result = JSON.parse(out) as { commitId: string; completion: number; content: string };
    expect(result.commitId).toBe(commits[3] as string);
    expect(result.completion).toBe(0.8);
    expect(result.content).toBe(V4);
  });

  test("walks back past newer non-qualifying versions to find an older one that qualifies", async () => {
    const { root, commits } = poemRepo();
    // only v2 (0.9) clears 0.85; v4 (0.8) and v3 (0.5), the newer versions, do not.
    const { code, out } = await captureOutput(() => run(["poem.rn", "--repo", root, "open", "--completion", "0.85", "--json"]));
    expect(code).toBe(0);
    const result = JSON.parse(out) as { commitId: string; completion: number };
    expect(result.commitId).toBe(commits[1] as string);
    expect(result.completion).toBe(0.9);
  });

  test("fails when no version reaches the threshold", async () => {
    const { root } = poemRepo();
    const { code, err } = await captureOutput(() => run(["poem.rn", "--repo", root, "open", "--completion", "0.95"]));
    expect(code).toBe(1);
    expect(err).toContain("0.95");
  });

  test("prints raw content in text mode, preceded by a metadata header", async () => {
    const { root } = poemRepo();
    const { code, out } = await captureOutput(() => run(["poem.rn", "--repo", root, "open", "--completion", "0.3"]));
    expect(code).toBe(0);
    expect(out).toContain("completion 0.80");
    expect(out).toContain(V4);
  });

  test("sets the cursor, visible to a subsequent list", async () => {
    const { root, commits } = poemRepo();
    await captureOutput(() => run(["poem.rn", "--repo", root, "open", "--completion", "0.85"]));
    const { out } = await captureOutput(() => run(["poem.rn", "--repo", root, "list", "--json"]));
    const result = JSON.parse(out) as { cursorIndex: number; versions: { commitId: string }[] };
    expect(result.versions[result.cursorIndex]?.commitId).toBe(commits[1] as string);
  });
});

describe("fleet writer rewind / forward", () => {
  test("rewind without a prior cursor starts from the newest version", async () => {
    const { root, commits } = poemRepo();
    const { code, out } = await captureOutput(() => run(["poem.rn", "--repo", root, "rewind", "1", "--json"]));
    expect(code).toBe(0);
    const result = JSON.parse(out) as { commitId: string; index: number };
    expect(result.index).toBe(1);
    expect(result.commitId).toBe(commits[2] as string); // v3, one before v4
  });

  test("rewind then forward by the same amount returns to the start", async () => {
    const { root, commits } = poemRepo();
    await captureOutput(() => run(["poem.rn", "--repo", root, "rewind", "2"]));
    const { out } = await captureOutput(() => run(["poem.rn", "--repo", root, "forward", "2", "--json"]));
    const result = JSON.parse(out) as { commitId: string };
    expect(result.commitId).toBe(commits[3] as string); // back to v4, the newest
  });

  test("rewind clamps at the oldest version rather than erroring", async () => {
    const { root, commits } = poemRepo();
    const { code, out } = await captureOutput(() => run(["poem.rn", "--repo", root, "rewind", "99", "--json"]));
    expect(code).toBe(0);
    const result = JSON.parse(out) as { commitId: string; index: number };
    expect(result.index).toBe(3);
    expect(result.commitId).toBe(commits[0] as string); // v1, the oldest
  });

  test("forward with no prior cursor clamps at the newest version", async () => {
    const { root, commits } = poemRepo();
    const { code, out } = await captureOutput(() => run(["poem.rn", "--repo", root, "forward", "1", "--json"]));
    expect(code).toBe(0);
    const result = JSON.parse(out) as { commitId: string; index: number };
    expect(result.index).toBe(0);
    expect(result.commitId).toBe(commits[3] as string);
  });

  test("rewind with no explicit <n> defaults to 1", async () => {
    const { root, commits } = poemRepo();
    const { out } = await captureOutput(() => run(["poem.rn", "--repo", root, "rewind", "--json"]));
    const result = JSON.parse(out) as { commitId: string };
    expect(result.commitId).toBe(commits[2] as string);
  });

  test("the cursor file lives beside the repository, never inside its tracked history", async () => {
    const { root } = poemRepo();
    await captureOutput(() => run(["poem.rn", "--repo", root, "rewind", "1"]));

    const status = gitOk(root, "status", "--porcelain");
    expect(status.trim()).toBe(""); // rewind left the repository's working tree untouched

    const sibling = dirname(root);
    const cursorDirs = readdirSync(sibling).filter((name) => name.includes("writer-cursor"));
    expect(cursorDirs.length).toBe(1);
    expect(existsSync(join(root, cursorDirs[0] as string))).toBe(false); // not inside the repo either
  });
});

describe("fleet writer usage", () => {
  test("--help prints usage and exits 0", async () => {
    const { code, out } = await captureOutput(() => run(["--help"]));
    expect(code).toBe(0);
    expect(out).toContain("fleet writer");
  });

  test("exits 2 when --repo is missing", async () => {
    const { code, err } = await captureOutput(() => run(["poem.rn", "list"]));
    expect(code).toBe(2);
    expect(err).toContain("--repo");
  });

  test("exits 2 on an unknown subcommand", async () => {
    const { root } = poemRepo();
    const { code, err } = await captureOutput(() => run(["poem.rn", "--repo", root, "nonsense"]));
    expect(code).toBe(2);
    expect(err).toContain("unknown subcommand");
  });

  test("exits 2 when open is missing --completion", async () => {
    const { root } = poemRepo();
    const { code, err } = await captureOutput(() => run(["poem.rn", "--repo", root, "open"]));
    expect(code).toBe(2);
    expect(err).toContain("--completion");
  });
});
