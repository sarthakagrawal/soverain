import { afterEach, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, realpathSync, renameSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import {
  HYGIENE_STEP_NAMES,
  inspectAdrUnique,
  inspectUntrackedAge,
  inspectWorktrees,
  measureSprint,
  run,
  type HygieneMeasurement,
  type HygieneStepName,
} from "../src/hygiene.ts";

const containers: string[] = [];

function git(root: string, ...args: string[]): string {
  const result = Bun.spawnSync(["git", ...args], { cwd: root });
  if (result.exitCode !== 0) throw new Error(result.stderr.toString());
  return result.stdout.toString().trim();
}

function write(path: string, content: string): void {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, content, "utf8");
}

function repository(): { root: string; container: string } {
  const container = mkdtempSync(join(tmpdir(), "fleet-hygiene-"));
  containers.push(container);
  const root = join(container, "repo");
  mkdirSync(root);
  git(root, "init", "-q", "-b", "main");
  git(root, "config", "user.name", "Fleet Hygiene Test");
  git(root, "config", "user.email", "hygiene@example.invalid");
  write(join(root, "tracked.txt"), "fixture\n");
  git(root, "add", "tracked.txt");
  git(root, "commit", "-qm", "fixture: initial state");
  return { root, container };
}

function adrIndex(files: readonly string[]): string {
  return [
    "#!renown/1.1",
    "# ADR index fixture",
    "",
    ...files.map((file) => `{<record: adr\nfile: ${file}\nstatus: Proposed\n^adr ^index>}`),
    "",
  ].join("\n");
}

function measurement(name: HygieneStepName, value = 0): HygieneMeasurement {
  return {
    value,
    unit: "count",
    summary: `${value} ${name} findings`,
    findings: value === 0 ? [] : [{ kind: "fixture", path: name, detail: "red" }],
  };
}

afterEach(() => {
  for (const container of containers.splice(0)) rmSync(container, { recursive: true, force: true });
});

describe("fleet hygiene", () => {
  test("untracked-age is red for a path older than the bar and green after its mtime is current", () => {
    const { root } = repository();
    const now = Date.parse("2026-09-14T04:10:00Z");
    const path = join(root, "stale.txt");
    write(path, "untracked\n");
    utimesSync(path, (now - 61 * 60_000) / 1000, (now - 61 * 60_000) / 1000);

    expect(inspectUntrackedAge(root, 60, now)).toEqual([
      expect.objectContaining({ kind: "stale-untracked", path: "stale.txt" }),
    ]);

    utimesSync(path, now / 1000, now / 1000);
    expect(inspectUntrackedAge(root, 60, now)).toEqual([]);
  });

  test("adr-unique is red for a number collision and green after the numbers are unique", () => {
    const { root } = repository();
    write(join(root, "adr/0001-one.rn"), "#!renown/1.1\n");
    write(join(root, "adr/0001-two.rn"), "#!renown/1.1\n");
    write(join(root, "adr/INDEX.rn"), adrIndex(["adr/0001-one.rn", "adr/0001-two.rn"]));

    expect(inspectAdrUnique(root).collisions).toEqual([
      { number: "0001", files: ["adr/0001-one.rn", "adr/0001-two.rn"] },
    ]);

    renameSync(join(root, "adr/0001-two.rn"), join(root, "adr/0002-two.rn"));
    write(join(root, "adr/INDEX.rn"), adrIndex(["adr/0001-one.rn", "adr/0002-two.rn"]));
    expect(inspectAdrUnique(root).collisions).toEqual([]);
  });

  test("adr-unique is red for a missing index row and green after the row is present", () => {
    const { root } = repository();
    write(join(root, "adr/0001-one.rn"), "#!renown/1.1\n");
    write(join(root, "adr/0002-two.rn"), "#!renown/1.1\n");
    write(join(root, "adr/INDEX.rn"), adrIndex(["adr/0001-one.rn"]));

    expect(inspectAdrUnique(root).unindexed).toEqual(["adr/0002-two.rn"]);

    write(join(root, "adr/INDEX.rn"), adrIndex(["adr/0001-one.rn", "adr/0002-two.rn"]));
    expect(inspectAdrUnique(root).unindexed).toEqual([]);
  });

  test("worktrees is red for an unreachable detached worktree and green when a tag reaches it", () => {
    const { root, container } = repository();
    const tree = git(root, "rev-parse", "HEAD^{tree}");
    const parent = git(root, "rev-parse", "HEAD");
    const orphan = git(root, "commit-tree", tree, "-p", parent, "-m", "fixture orphan");
    const detached = join(container, "detached");
    git(root, "worktree", "add", "-q", "--detach", detached, orphan);

    expect(inspectWorktrees(root)).toEqual([
      expect.objectContaining({ kind: "unreachable-detached", path: realpathSync(detached) }),
    ]);

    git(root, "tag", "fixture-reachable", orphan);
    expect(inspectWorktrees(root)).toEqual([]);
  });

  test("worktrees is red when its recorded branch no longer exists and green when the ref returns", () => {
    const { root, container } = repository();
    const linked = join(container, "linked");
    git(root, "worktree", "add", "-q", "-b", "fixture-linked", linked);
    const head = git(linked, "rev-parse", "HEAD");
    git(root, "update-ref", "-d", "refs/heads/fixture-linked");

    expect(inspectWorktrees(root)).toEqual([
      expect.objectContaining({ kind: "missing-worktree-branch", path: realpathSync(linked) }),
    ]);

    git(root, "update-ref", "refs/heads/fixture-linked", head);
    expect(inspectWorktrees(root)).toEqual([]);
  });

  test("runs the six named steps in order, reports seconds and exits, and report mode never fails", async () => {
    const { root } = repository();
    const seen: HygieneStepName[] = [];
    let clock = 0;
    let output = "";
    const executeStep = async (name: HygieneStepName): Promise<HygieneMeasurement> => {
      seen.push(name);
      return measurement(name, name === "streams" ? 1 : 0);
    };

    expect(await run(["check"], {
      root,
      executeStep,
      now: () => { clock += 1_000; return clock; },
      write: (text) => { output += text; },
    })).toBe(1);
    expect(seen).toEqual([...HYGIENE_STEP_NAMES]);
    expect(output).toContain("FAIL streams 1.00s — exit 1");
    expect(output).toContain("rerun: bun run fleet streams check");
    expect(output).toContain("SPRINT-EVIDENCE: measured\n");
    expect(output).toContain("streams-value: 1\n");
    expect(output).toContain("hygiene check: FAIL — 5 passed, 1 failed\n");

    seen.length = 0;
    clock = 0;
    output = "";
    expect(await run(["check", "--report", "--json"], {
      root,
      executeStep,
      now: () => { clock += 1_000; return clock; },
      write: (text) => { output += text; },
    })).toBe(0);
    const parsed = JSON.parse(output);
    expect(parsed.ok).toBe(false);
    expect(parsed.steps.map((step: { name: string }) => step.name)).toEqual([...HYGIENE_STEP_NAMES]);
    expect(parsed.steps.find((step: { name: string }) => step.name === "streams")).toMatchObject({ exit: 1, seconds: 1 });
  });

  test("stack-sprint mode selects its noun from the pinned ledger path", async () => {
    const { root } = repository();
    const now = "2026-09-14T04:10:00Z";
    const path = join(root, "stale.txt");
    write(path, "untracked\n");
    const nowMs = Date.parse(now);
    utimesSync(path, (nowMs - 61 * 60_000) / 1000, (nowMs - 61 * 60_000) / 1000);

    const report = await measureSprint({
      root,
      ledger: null,
      now,
      json: false,
      rest: { ledger: "research/stack-sprints/readings/untracked-age.rn" },
    });

    expect(report).toMatchObject({
      sprint: "untracked-age",
      metric: "stale-untracked-paths",
      value: 1,
      unit: "paths",
    });
    expect(report.evidence).toContain("stale-untracked-paths-present");
  });
});
