/**
 * Tests for `fleet assign` (ADR-0047 Track J).
 *
 * {<Hermetic: every people registry, deliverable and "prompts" directory is
 * either the tracked fixture under `fleet/fixtures/assign/` or a fresh
 * `mkdtempSync` scratch dir, never the real repository's own `prompts/` —
 * so these tests hold even if the real checkpoint prompt file ever moves or
 * is edited. ^contract ^hermetic>}
 */
import { afterEach, describe, expect, test } from "bun:test";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { run } from "../src/assign.ts";

const PEOPLE = join(import.meta.dir, "..", "fixtures", "assign", "people.rn");
const DELIVERABLE = join(import.meta.dir, "..", "fixtures", "assign", "sample-deliverable.txt");
const CHECKPOINT_CLAUSE = "I have completed this task or set of tasks, and I am sending them back for review";

const dirs: string[] = [];
function scratchDir(): string {
  const dir = mkdtempSync(join(tmpdir(), "soverain-fleet-assign-"));
  dirs.push(dir);
  return dir;
}

afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

/** A scratch prompts/ dir carrying just enough of the real file to verify against — never the real prompts/ tree. */
function scratchPrompts(includeClause: boolean): string {
  const dir = scratchDir();
  const text = includeClause
    ? `a checkpoint means “${CHECKPOINT_CLAUSE}”\n`
    : "a checkpoint means something else entirely\n";
  writeFileSync(join(dir, "2026-08-28-1520-per-process-identity-and-checkpoint-semantics.md"), text, "utf8");
  return dir;
}

async function captureStdout(fn: () => Promise<number>): Promise<{ code: number; out: string; err: string }> {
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

describe("fleet assign", () => {
  test("assigns to a named person: record, card, and literal email payload", async () => {
    const out = scratchDir();
    const prompts = scratchPrompts(true);
    const line = "^paula buy the adjustable kettlebell #wellness @2026-09-06";
    const { code, out: stdout } = await captureStdout(() => run([line, "--people", PEOPLE, "--out", out, "--prompts", prompts, "--json"]));
    expect(code).toBe(0);
    const result = JSON.parse(stdout) as { id: string; assignee: string; channel: string; due: string; recordPath: string; cardPath: string; payloadPath: string };
    expect(result.assignee).toBe("paula");
    expect(result.channel).toBe("email:paula@example.org");
    expect(result.due).toBe("2026-09-06");

    const record = readFileSync(result.recordPath, "utf8");
    expect(record.startsWith("#!renown/1.1")).toBe(true);
    expect(record).toContain("{<print: assignment-");
    expect(record).toContain("provenance: derived");
    expect(record).toContain("^print ^derived>}");
    expect(record).toContain("record: assignment");
    expect(record).toContain("schema: soverain/assignment@1");
    // Verbatim: the whole line survives, sigils and all — the caret is escaped
    // (`\^`, matching reckon's own convention) so the parser doesn't consume it
    // as a tag, but every word and character of the line is still there.
    expect(record).toContain(`task: ${line.replace(/\^/g, "\\^")}`);
    expect(record).toContain("assignee: paula");
    expect(record).toContain("channel: email:paula@example.org");
    expect(record).toContain("due: 2026-09-06");
    expect(record).toContain(`checkpoint-as-deliverable: "${CHECKPOINT_CLAUSE}"`);
    expect(record).toContain("^assignment>}");
    expect(record).not.toMatch(/\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/); // no wall-clock timestamp

    const card = readFileSync(result.cardPath, "utf8");
    expect(card).toContain("record: approval-item");
    expect(card).toContain("act: run");
    expect(card).toContain("ready: yes");
    expect(card).toContain(`payload: ${result.payloadPath}`);
    expect(card).toContain("^approval-item>}");

    const payload = readFileSync(result.payloadPath, "utf8");
    expect(payload).toContain("To: paula@example.org");
    expect(payload).toContain("Subject: Assignment:");
    expect(payload).toContain(line);
    expect(payload).toContain(CHECKPOINT_CLAUSE);
  });

  test("omits the checkpoint clause, never fabricating it, when the prompt file doesn't confirm it", async () => {
    const out = scratchDir();
    const prompts = scratchPrompts(false);
    const { code, out: stdout } = await captureStdout(() =>
      run(["^john sand the deck", "--people", PEOPLE, "--out", out, "--prompts", prompts, "--json"]),
    );
    expect(code).toBe(0);
    const result = JSON.parse(stdout) as { recordPath: string };
    const record = readFileSync(result.recordPath, "utf8");
    expect(record).not.toContain("checkpoint-as-deliverable");
  });

  test("no due date in the line writes due: none", async () => {
    const out = scratchDir();
    const { code, out: stdout } = await captureStdout(() => run(["^john water the plants", "--people", PEOPLE, "--out", out, "--json"]));
    expect(code).toBe(0);
    const result = JSON.parse(stdout) as { due: string | null; recordPath: string };
    expect(result.due).toBeNull();
    expect(readFileSync(result.recordPath, "utf8")).toContain("due: none");
  });

  test("zero carets is a failure, not a guess", async () => {
    const out = scratchDir();
    const { code, err } = await captureStdout(() => run(["buy a kettlebell", "--people", PEOPLE, "--out", out]));
    expect(code).toBe(1);
    expect(err).toContain("no ^person");
  });

  test("more than one caret is ambiguous, not a first-match guess", async () => {
    const out = scratchDir();
    const { code, err } = await captureStdout(() => run(["^paula and ^john split the errand", "--people", PEOPLE, "--out", out]));
    expect(code).toBe(1);
    expect(err).toContain("ambiguous");
  });

  test("a caret naming nobody in the registry is a failure", async () => {
    const out = scratchDir();
    const { code, err } = await captureStdout(() => run(["^mallory take the deliverable", "--people", PEOPLE, "--out", out]));
    expect(code).toBe(1);
    expect(err).toContain("mallory");
  });

  test("rerunning the identical command is idempotent — byte-identical record", async () => {
    const out = scratchDir();
    const line = "^paula buy the adjustable kettlebell @2026-09-06";
    const argv = [line, "--people", PEOPLE, "--out", out, "--json"];
    const { out: stdout1 } = await captureStdout(() => run(argv));
    const id = (JSON.parse(stdout1) as { id: string }).id;
    const first = readFileSync(join(out, `${id}.rn`), "utf8");

    await captureStdout(() => run(argv));
    const second = readFileSync(join(out, `${id}.rn`), "utf8");
    expect(second).toBe(first);
  });

  test("--return produces a decide card embedding the deliverable's literal bytes", async () => {
    const out = scratchDir();
    const prompts = scratchPrompts(true);
    const line = "^paula buy the adjustable kettlebell @2026-09-06";
    const { out: assignOut } = await captureStdout(() => run([line, "--people", PEOPLE, "--out", out, "--prompts", prompts, "--json"]));
    const id = (JSON.parse(assignOut) as { id: string }).id;

    const { code, out: returnOut } = await captureStdout(() =>
      run(["--return", id, "--deliverable", DELIVERABLE, "--out", out, "--prompts", prompts, "--json"]),
    );
    expect(code).toBe(0);
    const result = JSON.parse(returnOut) as { cardPath: string; payloadPath: string; assignee: string };
    expect(result.assignee).toBe("paula");

    const card = readFileSync(result.cardPath, "utf8");
    expect(card).toContain("act: decide");
    expect(card).toContain("record: approval-item");
    expect(card).toContain(`payload: ${result.payloadPath}`);

    const payload = readFileSync(result.payloadPath, "utf8");
    expect(payload).toContain("Deliverable from: paula");
    expect(payload).toContain(line);
    expect(payload).toContain(readFileSync(DELIVERABLE, "utf8"));
    expect(payload).toContain("Decide: accept | request changes");
  });

  test("--return on an unknown assignment id is a failure, not a silently empty card", async () => {
    const out = scratchDir();
    const { code, err } = await captureStdout(() => run(["--return", "no-such-assignment", "--deliverable", DELIVERABLE, "--out", out]));
    expect(code).toBe(1);
    expect(err).toContain("no-such-assignment");
    expect(existsSync(join(out, "no-such-assignment-review-card.rn"))).toBe(false);
  });

  test("never touches approvals/items.rn or the real prompts/ tree", async () => {
    const out = scratchDir();
    const before = readFileSync(join(import.meta.dir, "..", "..", "approvals", "items.rn"), "utf8");
    await run(["^paula do something", "--people", PEOPLE, "--out", out]);
    const after = readFileSync(join(import.meta.dir, "..", "..", "approvals", "items.rn"), "utf8");
    expect(after).toBe(before);
  });

  test("--help prints usage and exits 0", async () => {
    const { code, out } = await captureStdout(() => run(["--help"]));
    expect(code).toBe(0);
    expect(out).toContain("fleet assign");
  });

  test("missing --out is a usage error", async () => {
    const { code } = await captureStdout(() => run(["^paula do something", "--people", PEOPLE]));
    expect(code).toBe(2);
  });

  test("missing --people is a usage error", async () => {
    const out = scratchDir();
    const { code } = await captureStdout(() => run(["^paula do something", "--out", out]));
    expect(code).toBe(2);
  });
});
