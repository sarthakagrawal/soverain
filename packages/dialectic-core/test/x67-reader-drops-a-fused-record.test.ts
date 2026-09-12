import { afterAll, describe, expect, setDefaultTimeout, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";

import { parseAssignments, readX1, type X1Reading } from "../src/readings.ts";

// Landed form of X67's staged test (dialectic/engineering/x67-reader-drops-a-fused-record/…/x67-reader-drops-a-fused-record.test.staged.ts,
// landed by the x63 verb): the staged copy overlaid its modules and a cli patch onto a copy of the package and compared the
// patched reader against the unpatched one over the live ledger; the landed test reads ../src directly, runs ../src/cli.ts, keeps
// its fixtures under the system tmpdir, and keeps ONE fact about this repository's own ledger — every non-void agent line is
// either a row or a named unread record, and the one unread record is the fused pair the assignment-repair record names.
const REPO = resolve(import.meta.dir, "../../..");
const CLI = resolve(import.meta.dir, "../src/cli.ts");
setDefaultTimeout(60_000);
const SCRATCH = mkdtempSync(join(tmpdir(), "x67-reader-"));

function write(root: string, path: string, source: string): void {
  const target = join(root, path);
  mkdirSync(dirname(target), { recursive: true });
  writeFileSync(target, source, "utf8");
}

function command(cwd: string, args: readonly string[]): { readonly status: number | null; readonly stdout: string; readonly stderr: string } {
  const [program, ...programArgs] = args;
  if (program === undefined) throw new Error("empty command");
  const result = spawnSync(program, programArgs, { cwd, encoding: "utf8" });
  return { status: result.status, stdout: result.stdout ?? "", stderr: result.stderr ?? "" };
}

function complete(agent: string, arm: "A" | "B", firstByte: number, wave = "1"): string {
  return `{<record: assignment\nexperiment: X1\nagent: ${agent}\narm: ${arm}\nfirst-byte: ${firstByte}\nwave: ${wave}\n^assignment>}`;
}

function fixture(ledger: string): string {
  const root = mkdtempSync(join(SCRATCH, "fixture-"));
  const initialized = command(root, ["git", "init", "-q", "-b", "main"]);
  if (initialized.status !== 0) throw new Error(initialized.stderr);
  write(root, "dialectic/experiments/X1-assignments.rn", ledger);
  return root;
}

function assignmentSequences(ledger: string): readonly string[] {
  return [...ledger.matchAll(/\{<record: assignment\r?\n[\s\S]*?\^assignment[^\r\n]*>\}/gu)].map((match) => match[0]!);
}

function voidedIds(ledger: string): ReadonlySet<string> {
  return new Set([...ledger.matchAll(/record: assignment-void\r?\n(?:[^\r\n]*\r?\n)*?agent: ([^\r\n]+)/gu)].map((match) => match[1]!.trim()));
}

function ledgerIds(ledger: string): readonly string[] {
  const voided = voidedIds(ledger);
  const ids: string[] = [];
  for (const sequence of assignmentSequences(ledger)) {
    for (const match of sequence.matchAll(/^agent: ([^\r\n]*)$/gmu)) {
      const id = match[1]!.trim();
      if (id !== "" && !voided.has(id)) ids.push(id);
    }
  }
  return [...new Set(ids)].sort();
}

function unionOfReading(reading: X1Reading): readonly string[] {
  return [...new Set([...reading.rows.map((row) => row.agent), ...reading.unreadRecords.flatMap((record) => record.agentIds)])].sort();
}

const FUSED = "{<record: assignment\nexperiment: X1\nagent: unread-agent\narm: A\nfirst-byte: 2\nagent: carried-agent\narm: B\nfirst-byte: 3\nwave: 1\n^assignment>}\n";

afterAll(() => rmSync(SCRATCH, { recursive: true, force: true }));

describe("X67 reader coverage conservation", () => {
  test("this repository's ledger: every non-void agent line is a row or a named unread record, and the unread record is the fused pair", () => {
    const ledger = readFileSync(join(REPO, "dialectic/experiments/X1-assignments.rn"), "utf8");
    const reading = readX1(REPO, "0.15", 8);
    expect(unionOfReading(reading)).toEqual(ledgerIds(ledger));
    expect(reading.unreadRecords).toHaveLength(1);
    expect(reading.unreadRecords[0]!.agentIds).toEqual(["eng-x12-packet-title-sol-2", "eng-x7-decisional-soul-luna"]);
    expect(reading.rows.some((row) => row.agent === "eng-x12-packet-title-sol-2")).toBe(false);
    expect(reading.rows.some((row) => row.agent === "eng-x7-decisional-soul-luna")).toBe(true);
  });

  test("a synthetic fused sequence is conserved without inventing a row", () => {
    const root = fixture(["#!renown/1.1\n", complete("kept-agent", "A", 4), "\n\n", FUSED].join(""));
    const reading = readX1(root, "0.15", 1);
    expect(unionOfReading(reading)).toEqual(["carried-agent", "kept-agent", "unread-agent"]);
    expect(reading.rows.map((row) => row.agent)).toEqual(["kept-agent", "carried-agent"]);
    expect(reading.unreadRecords).toEqual([{ agentIds: ["unread-agent", "carried-agent"], reason: "assignment sequence yielded 1 of 2 agent lines as complete assignments" }]);
    expect(reading.rows.some((row) => row.agent === "unread-agent")).toBe(false);
  });

  test("the CLI names unread records in text and JSON and keeps exit zero", () => {
    const root = fixture(["#!renown/1.1\n", complete("kept-agent", "A", 4), "\n\n", FUSED].join(""));
    const text = command(REPO, [process.execPath, CLI, "experiment", "X1", "--root", root]);
    expect(text.status).toBe(0);
    expect(text.stdout).toContain("unread records 1 (unread-agent,carried-agent)");
    const json = command(REPO, [process.execPath, CLI, "experiment", "X1", "--root", root, "--json"]);
    expect(json.status).toBe(0);
    const record = JSON.parse(json.stdout) as { readonly rows: readonly { readonly agent: string }[]; readonly unreadRecords: readonly { readonly agentIds: readonly string[]; readonly reason: string }[] };
    expect(record.rows.map((row) => row.agent)).toEqual(["kept-agent", "carried-agent"]);
    expect(record.unreadRecords).toEqual([{ agentIds: ["unread-agent", "carried-agent"], reason: "assignment sequence yielded 1 of 2 agent lines as complete assignments" }]);
  });

  test("parseAssignments keeps complete assignments and excludes the unread half", () => {
    const ledger = ["#!renown/1.1\n", complete("kept-agent", "A", 4), "\n\n", FUSED].join("");
    expect(parseAssignments(ledger).map((assignment) => assignment.agent)).toEqual(["kept-agent", "carried-agent"]);
  });

  test("rejects a later opposite arm after an unread partial segment", () => {
    const ledger = [
      "#!renown/1.1\n",
      "{<record: assignment\nexperiment: X1\nagent: repair-agent\narm: A\nfirst-byte: 10\n^assignment>}\n",
      "\n",
      complete("repair-agent", "B", 10, "2"),
    ].join("");
    expect(() => parseAssignments(ledger)).toThrow("contradictory X1 assignment for repair-agent: A/unknown versus B/2");
  });

  test("allows a same-arm owner append while keeping the partial segment unread", () => {
    const ledger = [
      "#!renown/1.1\n",
      "{<record: assignment\nexperiment: X1\nagent: repair-agent\narm: A\nfirst-byte: 10\n^assignment>}\n",
      "\n",
      complete("repair-agent", "A", 10, "2"),
    ].join("");
    const parsed = parseAssignments(ledger);
    expect(parsed).toEqual([{ agent: "repair-agent", arm: "A", wave: "2" }]);
  });
});
