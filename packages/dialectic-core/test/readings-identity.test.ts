import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

import { afterAll, describe, expect, test } from "bun:test";

import { parseAssignments, readX1 } from "../src/readings";

// Landed form of X60's staged test (dialectic/engineering/x60-x1-reader-identity/…/test/readings-identity.test.ts):
// the staged copy overlaid its readings.ts and a cli patch onto a copy of the package and compared the round-one
// reader out of commit 54e09d0 under X60_READER=round-one; the landed test reads ../src directly, keeps its
// fixtures under the system tmpdir, and carries no comparison against a commit this branch does not hold.
const CORE = join(import.meta.dir, "..");
const REPO = join(CORE, "../..");
const SCRATCH = mkdtempSync(join(tmpdir(), "x60-readings-identity-")).replace(/\\/gu, "/");

function write(root: string, path: string, source: string): void {
  const target = join(root, path);
  mkdirSync(dirname(target), { recursive: true });
  writeFileSync(target, source, "utf8");
}

function sh(cwd: string, args: string[]): void {
  const [command, ...commandArgs] = args;
  if (command === undefined) throw new Error("empty command");
  const result = spawnSync(command, commandArgs, { cwd, encoding: "utf8" });
  if (result.status !== 0) throw new Error(`${args.join(" ")}: ${result.stderr}`);
}

function standing(kind: "observation" | "agent-log", id: string, field: "agent" | "session", payloadBytes = 0): string {
  const payload = payloadBytes === 0 ? "" : `payload: ${"x".repeat(payloadBytes)}\n`;
  return `#!renown/1.1\n\n{<record: ${kind}\nschema: soverain/${kind === "observation" ? "portrait-observation" : "renown-agent-log"}@1\n${field}: ${kind === "observation" && id === "eng-x5-chain-depth-luna-2" ? "gpt-5.6-luna, " : ""}${id}\n${payload}^${kind}>}\n`;
}

function ledger(): string {
  return assignmentLedger([
    ["eng-x5-chain-depth-luna", "A"],
    ["eng-x5-chain-depth-luna-2", "A"],
    ["orch-gandhi", "B"],
    ["orch-gandhi-2", "B"],
  ]);
}

function assignmentLedger(rows: readonly (readonly [string, "A" | "B"])[]): string {
  return `#!renown/1.1\n\n${rows.map(([agent, arm], index) => `{<record: assignment\nexperiment: X1\nagent: ${agent}\narm: ${arm}\nfirst-byte: ${index + 1}\nwave: 1\n^assignment>}`).join("\n\n")}\n`;
}

function fixture(ledgerSource: string): string {
  const root = mkdtempSync(join(SCRATCH, "fixture-")).replace(/\\/gu, "/");
  const initialized = spawnSync("git", ["init", "-q", "-b", "main"], { cwd: root });
  if (initialized.status !== 0) throw new Error("could not initialize fixture repository");
  write(root, "dialectic/experiments/X1-assignments.rn", ledgerSource);
  return root;
}

function prompt(root: string, id: string): void {
  write(root, `dialectic/prompts/rendered/${id}.md`, `prompt for ${id}\n`);
}

function pair(root: string, id: string): void {
  write(root, `portraits/observations/standing-${id}.rn`, standing("observation", id, "agent"));
  write(root, `renown-agent-logs/standing-${id}.rn`, standing("agent-log", id, "session"));
}

function identityFixture(): string {
  const root = fixture(ledger());
  for (const id of ["eng-x5-chain-depth-luna", "eng-x5-chain-depth-luna-2", "orch-gandhi", "orch-gandhi-2"]) {
    prompt(root, id);
  }
  write(root, "portraits/observations/2026-09-09-0600-gpt-5-6-luna-2.rn", standing("observation", "eng-x5-chain-depth-luna-2", "agent"));
  write(root, "renown-agent-logs/2026-09-09-0600-gpt-5-6-luna-2.rn", standing("agent-log", "eng-x5-chain-depth-luna-2", "session"));
  write(root, "portraits/observations/2026-09-09-0830-claude-opus-5-run-2.rn", standing("observation", "orch-gandhi-2", "agent"));
  write(root, "renown-agent-logs/2026-09-09-0830-claude-opus-5-run-2.rn", standing("agent-log", "orch-gandhi-2", "session"));
  return root;
}

afterAll(() => {
  rmSync(SCRATCH, { recursive: true, force: true });
});

const REF_ONLY_AGENT_COUNT = 32;
const REF_ONLY_PAYLOAD_BYTES = 20_000;

function refOnlyFixture(): string {
  const ids = Array.from({ length: REF_ONLY_AGENT_COUNT }, (_, index) => `ref-only-agent-${String(index).padStart(2, "0")}`);
  const root = fixture(assignmentLedger(ids.map((id, index) => [id, index % 2 === 0 ? "A" : "B"] as const)));
  for (const id of ids) prompt(root, id);
  sh(root, ["git", "config", "user.email", "t@example.com"]);
  sh(root, ["git", "config", "user.name", "t"]);
  sh(root, ["git", "add", "."]);
  sh(root, ["git", "commit", "-q", "-m", "base"]);
  sh(root, ["git", "checkout", "-q", "-b", "standing-ref"]);
  for (const id of ids) {
    write(root, `portraits/observations/ref-${id}.rn`, standing("observation", id, "agent", REF_ONLY_PAYLOAD_BYTES));
    write(root, `renown-agent-logs/ref-${id}.rn`, standing("agent-log", id, "session", REF_ONLY_PAYLOAD_BYTES));
  }
  sh(root, ["git", "add", "."]);
  sh(root, ["git", "commit", "-q", "-m", "standing files on ref"]);
  sh(root, ["git", "checkout", "-q", "main"]);
  return root;
}

describe("X1 identity resolution", () => {
  test("prefix agents do not borrow a longer agent's header-identified files", () => {
    const root = identityFixture();
    try {
      const reading = readX1(root, "0.15", 1);
      const shortEng = reading.rows.find((row) => row.agent === "eng-x5-chain-depth-luna");
      const longEng = reading.rows.find((row) => row.agent === "eng-x5-chain-depth-luna-2");
      const shortGandhi = reading.rows.find((row) => row.agent === "orch-gandhi");
      const longGandhi = reading.rows.find((row) => row.agent === "orch-gandhi-2");
      expect(shortEng?.complied).toBe(false);
      expect(shortGandhi?.complied).toBe(false);
      expect(longEng?.complied).toBe(true);
      expect(longGandhi?.complied).toBe(true);
      expect(reading.table).toEqual([1, 1, 1, 1]);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  test("deduplicates same-arm rows and reports the dropped count", () => {
    const root = fixture(assignmentLedger([["dup-agent", "A"], ["dup-agent", "A"], ["other-agent", "B"]]));
    try {
      for (const id of ["dup-agent", "other-agent"]) {
        prompt(root, id);
        pair(root, id);
      }
      const reading = readX1(root, "0.15", 1);
      expect(reading.rows.map((row) => row.agent)).toEqual(["dup-agent", "other-agent"]);
      expect(reading.droppedDuplicateRows).toBe(1);
      expect(reading.table).toEqual([1, 0, 1, 0]);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  test("refuses a repeated id whose arm or wave contradicts the first row", () => {
    const contradictory = assignmentLedger([["same-agent", "A"], ["same-agent", "B"]]);
    expect(() => parseAssignments(contradictory)).toThrow("contradictory X1 assignment for same-agent");
  });

  test("records in-flight input and excludes in-flight and undispatched rows from the table", () => {
    const root = fixture(assignmentLedger([
      ["flight-agent", "A"],
      ["missing-agent", "A"],
      ["unrendered-agent", "B"],
      ["complete-agent", "B"],
    ]));
    try {
      for (const id of ["flight-agent", "missing-agent", "complete-agent"]) prompt(root, id);
      pair(root, "flight-agent");
      pair(root, "complete-agent");
      const inFlight = new Set(["flight-agent"]);
      const first = readX1(root, "0.15", 1, undefined, inFlight);
      const second = readX1(root, "0.15", 1, undefined, inFlight);
      expect(first.inFlight).toEqual(["flight-agent"]);
      expect(first.rows.find((row) => row.agent === "flight-agent")).toMatchObject({ state: "in-flight", complied: false });
      expect(first.rows.find((row) => row.agent === "unrendered-agent")).toMatchObject({ state: "not-a-unit", complied: false });
      expect(first.rows.find((row) => row.agent === "missing-agent")).toMatchObject({ state: "miss", complied: false });
      expect(first.rows.find((row) => row.agent === "complete-agent")).toMatchObject({ state: "complied", complied: true });
      expect(first.table).toEqual([0, 1, 1, 0]);
      expect(first.perArm).toEqual({ A: 1, B: 1 });
      expect(first.counts).toEqual({ units: 2, complied: 1, misses: 1, inFlight: 1, notAUnit: 1 });
      expect(second).toEqual(first);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  test("finds ref-only standing files when their total batch exceeds the transport buffer", () => {
    const root = refOnlyFixture();
    try {
      expect(REF_ONLY_AGENT_COUNT * 2 * REF_ONLY_PAYLOAD_BYTES).toBeGreaterThan(1_048_576);
      expect(existsSync(join(root, "portraits/observations"))).toBe(false);
      const reading = readX1(root, "0.15", 1);
      expect(reading.rows).toHaveLength(REF_ONLY_AGENT_COUNT);
      expect(reading.rows.every((row) => row.complied)).toBe(true);
      expect(reading.perArm).toEqual({ A: REF_ONLY_AGENT_COUNT / 2, B: REF_ONLY_AGENT_COUNT / 2 });
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  test("surfaces Git transport failures instead of returning an empty reading", () => {
    const root = mkdtempSync(join(SCRATCH, "not-a-repository-"));
    try {
      write(root, "dialectic/experiments/X1-assignments.rn", assignmentLedger([["git-failure-agent", "A"]]));
      write(root, ".git", "gitdir: nowhere\n");
      expect(() => readX1(root, "0.15", 1)).toThrow(/git .* failed/u);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  test("the CLI round-trips the caller-supplied in-flight set", () => {
    const root = fixture(assignmentLedger([["flight-agent", "A"], ["complete-agent", "B"]]));
    try {
      for (const id of ["flight-agent", "complete-agent"]) prompt(root, id);
      pair(root, "complete-agent");
      const result = spawnSync(process.execPath, [join(CORE, "src/cli.ts"), "experiment", "X1", "--root", root, "--in-flight", "flight-agent", "--json"], { cwd: REPO, encoding: "utf8" });
      expect(result.status).toBe(0);
      const record = JSON.parse(result.stdout) as { inFlight: string[]; rows: Array<{ agent: string; state: string }>; droppedDuplicateRows: number };
      expect(record.inFlight).toEqual(["flight-agent"]);
      expect(record.rows.find((row) => row.agent === "flight-agent")?.state).toBe("in-flight");
      expect(record.droppedDuplicateRows).toBe(0);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});
