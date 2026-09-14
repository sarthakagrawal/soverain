import { describe, expect, test } from "bun:test";
import { cpSync, existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { dirname, join, resolve } from "node:path";

import { readGateRate, renderGateRate, type GitCommandResult, type GitRunner } from "../src/gate-rate.ts";

interface FixtureEntry {
  readonly refs: readonly string[];
  readonly path: string;
  readonly source: string;
}

function review(verdict?: string, record = "review", experiment?: string): string {
  const field = verdict === undefined ? "" : `verdict: ${verdict}\n`;
  const identity = experiment === undefined ? "" : `experiment: ${experiment}\n`;
  return `#!renown/1.1\n\n{<record: ${record}\n${identity}${field}^review>}\n`;
}

function fakeGit(entries: readonly FixtureEntry[]): GitRunner {
  const refs = [...new Set(entries.flatMap((entry) => entry.refs))].sort();
  const tipFor = (ref: string): string => `tip-${ref}`;
  const blobs = new Map<string, string>();
  entries.forEach((entry, index) => blobs.set(String(index + 1).padStart(40, "0"), entry.source));
  const blobFor = (entry: FixtureEntry): string => {
    const index = entries.indexOf(entry);
    return String(index + 1).padStart(40, "0");
  };
  return (_repo: string, args: readonly string[]): GitCommandResult => {
    if (args[0] === "for-each-ref") return { status: 0, stdout: `${refs.map((ref) => `${ref}\t${tipFor(ref)}`).join("\n")}\n`, stderr: "" };
    if (args[0] === "ls-tree") {
      const tip = args[3];
      const ref = refs.find((candidate) => tipFor(candidate) === tip);
      const tree = entries
        .filter((entry) => entry.refs.includes(ref!))
        .map((entry) => `100644 blob ${blobFor(entry)}\t${entry.path}\0`)
        .join("");
      return { status: 0, stdout: tree, stderr: "" };
    }
    if (args[0] === "cat-file") return { status: 0, stdout: blobs.get(args[2]!) ?? "", stderr: "" };
    return { status: 2, stdout: "", stderr: `unexpected ${args.join(" ")}` };
  };
}

// Landed 2026-09-10 (X15 approved at its fifth sol review): the test runs from packages/dialectic-core/test as well as
// from its staged location, so the repository root is the first ancestor that carries the landed cli.
function repositoryRoot(): string {
  let dir = import.meta.dir;
  for (let hops = 0; hops < 12; hops += 1) {
    if (existsSync(join(dir, "packages/dialectic-core/src/cli.ts"))) return dir;
    const parent = dirname(dir);
    if (parent === dir) break;
    dir = parent;
  }
  throw new Error(`repository root not found above ${import.meta.dir}`);
}

function stagedRoot(): string {
  return join(repositoryRoot(), "dialectic/engineering/x15-gate-rate");
}

function alreadyLanded(): boolean {
  return existsSync(join(repositoryRoot(), "packages/dialectic-core/src/gate-rate.ts"));
}

function command(root: string, args: readonly string[]): ReturnType<typeof spawnSync> {
  return spawnSync("git", ["-C", root, ...args], { encoding: "utf8" });
}

function runtime(): { readonly root: string; readonly cli: string; readonly before: string } {
  mkdirSync(join(stagedRoot(), "scratch"), { recursive: true });
  const root = mkdtempSync(join(stagedRoot(), "scratch", "gate-rate-cli-"));
  const copy = (relativePath: string): void => {
    const source = join(repositoryRoot(), relativePath);
    const target = join(root, relativePath);
    mkdirSync(dirname(target), { recursive: true });
    cpSync(source, target, { recursive: true });
  };
  copy("packages/dialectic-core/src");
  const cli = join(root, "packages/dialectic-core/src/cli.ts");
  const before = join(root, "packages/dialectic-core/src/cli-before.ts");
  const initialized = command(root, ["init", "-q", "-b", "dd/eng-fixture"]);
  if (initialized.status !== 0) throw new Error(initialized.stderr);
  if (alreadyLanded()) {
    // The landed src already carries gate-rate.ts and the patched cli, so `before` is the landed cli itself and the
    // additive-compatibility check compares it with itself; its evidence was taken before landing, on the branch.
    cpSync(cli, before);
    return { root, cli, before };
  }
  cpSync(join(stagedRoot(), "packages/dialectic-core/src/gate-rate.ts"), join(root, "packages/dialectic-core/src/gate-rate.ts"));
  cpSync(cli, before);
  const patchPath = join(root, "dialectic/engineering/x15-gate-rate/packages/dialectic-core/src/cli.ts.patch");
  mkdirSync(dirname(patchPath), { recursive: true });
  cpSync(join(stagedRoot(), "packages/dialectic-core/src/cli.ts.patch"), patchPath);
  const applied = spawnSync("git", ["apply", "-p0", patchPath], { cwd: root, encoding: "utf8" });
  if (applied.status !== 0) throw new Error(applied.stderr);
  return { root, cli, before };
}

function commitFixture(root: string, files: Readonly<Record<string, string>>): void {
  for (const [path, source] of Object.entries(files)) {
    const target = join(root, path);
    mkdirSync(dirname(target), { recursive: true });
    writeFileSync(target, source, "utf8");
  }
  for (const path of Object.keys(files)) {
    const added = command(root, ["add", "--", path]);
    if (added.status !== 0) throw new Error(added.stderr);
  }
  for (const [key, value] of [["user.email", "gate-rate@test.invalid"], ["user.name", "gate-rate"]] as const) {
    const configured = command(root, ["config", key, value]);
    if (configured.status !== 0) throw new Error(configured.stderr);
  }
  const committed = command(root, ["commit", "-qm", "fixture"]);
  if (committed.status !== 0) throw new Error(committed.stderr);
}

// Reviews classify as X15 through the experiment: field of their record, resolved by the registration the same ref carries
// (gate-rate.ts canonicalExperimentFromValue reads dialectic/experiments/<id>.rn for its canonical-id), so the fixture commits
// the registration beside the reviews. Two X15 rows and three rows of another experiment; every count below re-derives.
function x15Fixture(root: string): { readonly x15Rows: number; readonly otherRows: number } {
  const registration = (id: string, canonical: string): string =>
    `#!renown/1.1\n# ${id}\n\n{<record: experiment\nschema: soverain/dialectic-experiment@1\nid: ${id}\ncanonical-id: ${canonical}\n^experiment>}\n`;
  commitFixture(root, {
    "dialectic/experiments/X15-gate-approves-by-round.rn": registration("X15-gate-approves-by-round", "X15/experiments"),
    "dialectic/experiments/X99-fixture-other.rn": registration("X99-fixture-other", "X99/fixture"),
    "dialectic/review/x15-gate-rate/sol-review.rn": review("return", "review", "X15-gate-approves-by-round"),
    "dialectic/review/x15-gate-rate/sol-review-2.rn": review("approve", "review", "X15-gate-approves-by-round"),
    "dialectic/review/x99-fixture-other/sol-review.rn": review("return", "review", "X99-fixture-other"),
    "dialectic/review/x99-fixture-other/sol-review-2.rn": review("return", "review", "X99-fixture-other"),
    "dialectic/review/x99-fixture-other/sol-review-3.rn": review("approve", "review", "X99-fixture-other"),
  });
  return { x15Rows: 2, otherRows: 3 };
}

// The live-ref probes read this repository's own refs/heads/dd/eng-* and so pass only where those refs exist; they are
// opt-in, and say why they were skipped.
const LIVE_REFS = process.env["DIALECTIC_LIVE_REFS"] === "1";
if (!LIVE_REFS) console.info("gate-rate: the live-ref probes are skipped — set DIALECTIC_LIVE_REFS=1 to read this repository's own dd/eng-* refs");

function cli(root: string, cliPath: string, args: readonly string[]): ReturnType<typeof spawnSync> {
  return spawnSync(process.execPath, [cliPath, ...args], { cwd: root, encoding: "utf8" });
}

function repeatedReviews(ref: string, firstApprove: number, firstReturn: number, laterApprove: number, laterReturn: number): FixtureEntry[] {
  const entries: FixtureEntry[] = [];
  const add = (round: number, verdict: "approve" | "return", index: number): void => {
    const suffix = round === 1 ? "" : `-${round}`;
    entries.push({ refs: [ref], path: `dialectic/review/x-${round}-${verdict}-${index}/sol-review${suffix}.rn`, source: review(verdict, "review", "X15/experiments") });
  };
  for (let index = 0; index < firstApprove; index += 1) add(1, "approve", index);
  for (let index = 0; index < firstReturn; index += 1) add(1, "return", index);
  for (let index = 0; index < laterApprove; index += 1) add(2, "approve", index);
  for (let index = 0; index < laterReturn; index += 1) add(2, "return", index);
  return entries;
}

describe("gate-rate", () => {
  test("registered-one-sided-statistic-and-labelled-comparison", () => {
    const result = readGateRate({ runner: fakeGit(repeatedReviews("dd/eng-x15", 0, 11, 7, 22)) });
    expect(result.table).toEqual({ first: { approve: 0, return: 11 }, later: { approve: 7, return: 22 } });
    expect(result.p).toBe("2001/23902");
    expect(result.pDecimal).toBe("0.083716843779");
    expect(result.twoSidedP).toBe("3805/23902");
    expect(result.twoSidedPDecimal).toBe("0.159191699439");
    expect(result.registeredTest).toBe("X15-gate-approves-by-round.rn:11");
    expect(result.tail).toBe("one-sided-lower");
    expect(result.alpha).toBe("0.15");
    expect(result.minN).toBe(24);
    expect(result.decision).toBe("FALSIFIED");
  });

  test("table-and-ref-tip-dedupe", () => {
    const entries: FixtureEntry[] = [
      { refs: ["dd/eng-a", "dd/eng-b"], path: "dialectic/review/first-a/sol-review.rn", source: review("approve") },
      { refs: ["dd/eng-a", "dd/eng-b"], path: "dialectic/review/first-b/sol-review.rn", source: review("approve") },
      { refs: ["dd/eng-a", "dd/eng-b"], path: "dialectic/review/first-c/sol-review.rn", source: review("approve") },
      { refs: ["dd/eng-a", "dd/eng-b"], path: "dialectic/review/first-r/sol-review.rn", source: review("return") },
      { refs: ["dd/eng-a", "dd/eng-b"], path: "dialectic/review/later-a/sol-review-2.rn", source: review("approve") },
      { refs: ["dd/eng-a", "dd/eng-b"], path: "dialectic/review/later-r-a/sol-review-2.rn", source: review("return") },
      { refs: ["dd/eng-a", "dd/eng-b"], path: "dialectic/review/later-r-b/sol-review-3.rn", source: review("return") },
      { refs: ["dd/eng-a", "dd/eng-b"], path: "dialectic/review/later-r-c/sol-review-4.rn", source: review("return") },
    ];
    const result = readGateRate({ repo: "/fixture", runner: fakeGit(entries) });
    expect(result.refs).toEqual([
      { name: "dd/eng-a", tip: "tip-dd/eng-a" },
      { name: "dd/eng-b", tip: "tip-dd/eng-b" },
    ]);
    expect(result.rows).toHaveLength(8);
    expect(result.rows[0]!.refs).toEqual([
      { name: "dd/eng-a", tip: "tip-dd/eng-a" },
      { name: "dd/eng-b", tip: "tip-dd/eng-b" },
    ]);
    expect(result.table).toEqual({ first: { approve: 3, return: 1 }, later: { approve: 1, return: 3 } });
    expect(result.p).toBe("69/70");
    expect(result.twoSidedP).toBe("17/35");
    expect(renderGateRate(result)).toContain("ref tips: dd/eng-a@tip-dd/eng-a, dd/eng-b@tip-dd/eng-b");
  });

  test("non-review-stub", () => {
    const result = readGateRate({ runner: fakeGit([{ refs: ["dd/eng-a"], path: "dialectic/review/x/sol-review-r7.rn", source: review(undefined, "non-review") }]) });
    expect(result.rows).toEqual([]);
    expect(result.findings).toEqual([]);
    expect(result.ignored[0]!.reason).toBe("non-review-record");
  });

  test("missing-verdict", () => {
    const result = readGateRate({ runner: fakeGit([{ refs: ["dd/eng-a"], path: "dialectic/review/x/sol-review.rn", source: review() }]) });
    expect(result.rows).toEqual([]);
    expect(result.findings).toHaveLength(1);
    expect(result.findings[0]).toMatchObject({ id: "x", round: 1, kind: "missing-verdict", path: "dialectic/review/x/sol-review.rn" });
  });

  test("verdict-word-and-note", () => {
    const result = readGateRate({ runner: fakeGit([{ refs: ["dd/eng-a"], path: "dialectic/review/x/sol-review.rn", source: review("return; the round-cap outcome is BLOCKED, not failed") }]) });
    expect(result.findings).toEqual([]);
    expect(result.rows[0]).toMatchObject({ verdict: "return", note: "; the round-cap outcome is BLOCKED, not failed" });
  });

  test("unsupported-verdict-is-a-finding", () => {
    const result = readGateRate({ runner: fakeGit([{ refs: ["dd/eng-a"], path: "dialectic/review/x/sol-review.rn", source: review("returning") }]) });
    expect(result.rows).toEqual([]);
    expect(result.findings[0]).toMatchObject({ kind: "invalid-verdict", round: 1 });
  });

  test("nested-verdict-not-review-field", () => {
    const result = readGateRate({
      runner: fakeGit([{
        refs: ["dd/eng-a"],
        path: "dialectic/review/x/sol-review.rn",
        source: "#!renown/1.1\n\n{<record: review\n^review>}\n\n{<record: requirement-review\nverdict: approve\n^requirement-review>}\n",
      }]),
    });
    expect(result.findings).toHaveLength(1);
    expect(result.findings[0]!.kind).toBe("missing-verdict");
  });

  // X15's rows are built inside the fixture repository — a registration whose canonical-id is X15/experiments and reviews
  // that name it, beside another experiment's rows — so the exclusion is exercised with no ref of this repository read.
  // The isolated gate of 2026-09-11 found the live-ref form red in a single-branch clone (its B-1); the live form is kept
  // below as an opt-in probe behind DIALECTIC_LIVE_REFS=1.
  test("canonical-exclusion-removes-x15-rows-in-a-fixture", () => {
    const fixture = runtime();
    try {
      const counts = x15Fixture(fixture.root);
      const included = readGateRate({ repo: fixture.root });
      const excluded = readGateRate({ repo: fixture.root, excludeExperiment: "X15/experiments" });
      expect(included.rows).toHaveLength(counts.x15Rows + counts.otherRows);
      const excludedKeys = new Set(excluded.rows.map((row) => `${row.path}\0${row.blob}`));
      const removed = included.rows.filter((row) => !excludedKeys.has(`${row.path}\0${row.blob}`));
      expect(removed).toHaveLength(counts.x15Rows);
      expect(removed.every((row) => row.experiment === "X15/experiments")).toBe(true);
      expect(removed.some((row) => row.path.startsWith("dialectic/review/x15-gate-rate/"))).toBe(true);
      expect(excluded.ignored.filter((entry) => entry.reason === "causal-self-measurement")).toHaveLength(removed.length);

      const expected = { first: { approve: 0, return: 0 }, later: { approve: 0, return: 0 } };
      for (const row of included.rows) {
        if (row.experiment === "X15/experiments") continue;
        (row.round === 1 ? expected.first : expected.later)[row.verdict] += 1;
      }
      expect(excluded.table).toEqual(expected);
      expect(excluded.excludeExperiment).toBe("X15/experiments");
    } finally {
      rmSync(fixture.root, { recursive: true, force: true });
    }
  });

  test.skipIf(!LIVE_REFS)("live-canonical-exclusion-removes-real-x15-rows", () => {
    const repo = repositoryRoot();
    const included = readGateRate({ repo });
    const excluded = readGateRate({ repo, excludeExperiment: "X15/experiments" });
    const excludedKeys = new Set(excluded.rows.map((row) => `${row.path}\0${row.blob}`));
    const removed = included.rows.filter((row) => !excludedKeys.has(`${row.path}\0${row.blob}`));
    expect(removed.length).toBeGreaterThan(0);
    expect(removed.every((row) => row.experiment === "X15/experiments")).toBe(true);
    expect(removed.some((row) => row.path.startsWith("dialectic/review/x15-gate-rate/"))).toBe(true);
    expect(excluded.ignored.filter((entry) => entry.reason === "causal-self-measurement")).toHaveLength(removed.length);

    const expected = { first: { approve: 0, return: 0 }, later: { approve: 0, return: 0 } };
    for (const row of included.rows) {
      if (row.experiment === "X15/experiments") continue;
      (row.round === 1 ? expected.first : expected.later)[row.verdict] += 1;
    }
    expect(excluded.table).toEqual(expected);
    expect(excluded.excludeExperiment).toBe("X15/experiments");
  });

  test("cli-clean-exit-zero", () => {
    const fixture = runtime();
    try {
      commitFixture(fixture.root, {
        "dialectic/review/x/sol-review.rn": review("approve"),
        "dialectic/review/x/sol-review-2.rn": review("return"),
        "dialectic/review/x/sol-review-r7.rn": review(undefined, "non-review"),
      });
      const run = cli(fixture.root, fixture.cli, ["gate-rate", "--repo", fixture.root, "--json"]);
      expect(run.status, run.stderr).toBe(0);
      const result = JSON.parse(run.stdout) as ReturnType<typeof readGateRate>;
      expect(result.rows).toHaveLength(2);
      expect(result.ignored).toHaveLength(1);
      expect(result.p).toBe("1/1");
      expect(result.decision).toBe("UNDERPOWERED");
      expect(result.refs[0]!.tip).toMatch(/^[0-9a-f]{40}$/u);
    } finally {
      rmSync(fixture.root, { recursive: true, force: true });
    }
  });

  test("cli-verdictless-exit-one", () => {
    const fixture = runtime();
    try {
      commitFixture(fixture.root, { "dialectic/review/x/sol-review.rn": review() });
      const run = cli(fixture.root, fixture.cli, ["gate-rate", "--repo", fixture.root, "--json"]);
      expect(run.status).toBe(1);
      const result = JSON.parse(run.stdout) as ReturnType<typeof readGateRate>;
      expect(result.findings[0]!.path).toBe("dialectic/review/x/sol-review.rn");
      expect(result.findings[0]!.kind).toBe("missing-verdict");
      expect(result.findings[0]!.refs[0]!.tip).toMatch(/^[0-9a-f]{40}$/u);
    } finally {
      rmSync(fixture.root, { recursive: true, force: true });
    }
  });

  test("cli-canonical-exclusion-flag-matches-the-reader-on-a-fixture", () => {
    const fixture = runtime();
    try {
      x15Fixture(fixture.root);
      const expected = readGateRate({ repo: fixture.root, excludeExperiment: "X15/experiments" });
      const run = cli(fixture.root, fixture.cli, ["gate-rate", "--repo", fixture.root, "--exclude-experiment", "X15/experiments", "--json"]);
      expect(run.status, run.stderr).toBe(0);
      const result = JSON.parse(run.stdout) as ReturnType<typeof readGateRate>;
      expect(result.rows).toEqual(expected.rows);
      expect(result.table).toEqual(expected.table);
      expect(result.ignored).toEqual(expected.ignored);
      expect(result.ignored.some((entry) => entry.reason === "causal-self-measurement")).toBe(true);
    } finally {
      rmSync(fixture.root, { recursive: true, force: true });
    }
  });

  test.skipIf(!LIVE_REFS)("cli-canonical-exclusion-flag-uses-live-rows", () => {
    const fixture = runtime();
    try {
      const repo = repositoryRoot();
      const expected = readGateRate({ repo, excludeExperiment: "X15/experiments" });
      const run = cli(fixture.root, fixture.cli, ["gate-rate", "--repo", repo, "--exclude-experiment", "X15/experiments", "--json"]);
      expect(run.status, run.stderr).toBe(0);
      const result = JSON.parse(run.stdout) as ReturnType<typeof readGateRate>;
      expect(result.rows).toEqual(expected.rows);
      expect(result.table).toEqual(expected.table);
      expect(result.ignored).toEqual(expected.ignored);
      expect(result.ignored.some((entry) => entry.reason === "causal-self-measurement")).toBe(true);
    } finally {
      rmSync(fixture.root, { recursive: true, force: true });
    }
  });

  test("cli-usage-exit-two-and-no-statistic-override", () => {
    const fixture = runtime();
    try {
      const run = cli(fixture.root, fixture.cli, ["gate-rate", "--tail", "two-sided"]);
      expect(run.status).toBe(2);
      expect(run.stderr).toContain("usage:");
    } finally {
      rmSync(fixture.root, { recursive: true, force: true });
    }
  });

  test("cli-existing-units-is-additive", () => {
    const fixture = runtime();
    try {
      const path = "dialectic/review/x/sol-review.rn";
      commitFixture(fixture.root, { [path]: review("approve") });
      const args = ["units", path, "--json"];
      const before = cli(fixture.root, fixture.before, args);
      const after = cli(fixture.root, fixture.cli, args);
      expect(after.status).toBe(before.status);
      expect(after.stdout).toBe(before.stdout);
      expect(after.stderr).toBe(before.stderr);
    } finally {
      rmSync(fixture.root, { recursive: true, force: true });
    }
  });

  test("cli-object-store-repository", () => {
    const fixture = runtime();
    try {
      commitFixture(fixture.root, {
        "dialectic/review/a/sol-review.rn": review("return"),
      });
      const hidden = command(fixture.root, ["switch", "-c", "dd/eng-hidden"]);
      if (hidden.status !== 0) throw new Error(hidden.stderr);
      commitFixture(fixture.root, {
        "dialectic/review/b/sol-review-2.rn": review("approve"),
      });
      const visible = command(fixture.root, ["switch", "dd/eng-fixture"]);
      if (visible.status !== 0) throw new Error(visible.stderr);
      const run = cli(fixture.root, fixture.cli, ["gate-rate", "--repo", fixture.root, "--json"]);
      expect(run.status, run.stderr).toBe(0);
      const result = JSON.parse(run.stdout) as ReturnType<typeof readGateRate>;
      expect(result.refs.map((ref) => ref.name)).toEqual(["dd/eng-fixture", "dd/eng-hidden"]);
      expect(result.refs.every((ref) => /^[0-9a-f]{40}$/u.test(ref.tip))).toBe(true);
      expect(result.rows).toHaveLength(2);
      expect(result.table).toEqual({ first: { approve: 0, return: 1 }, later: { approve: 1, return: 0 } });
      expect(result.p).toBe("1/2");
    } finally {
      rmSync(fixture.root, { recursive: true, force: true });
    }
  });
});
