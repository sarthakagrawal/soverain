/**
 * The CLI's own contract: what `reckon add` writes to disk for a given set of
 * flags, and what it refuses.
 *
 * {<These run the bin as a SUBPROCESS rather than calling `run` in-process. The
 * CLI reports a bad flag by writing to stderr and exiting non-zero — `fail`
 * calls `process.exit` — so an in-process test of a refusal would take the test
 * runner down with it. Spawning also means the exit code, the stderr text and
 * the bytes on disk are all asserted on the same path a human uses.
 * ^decision ^cli-tested-as-a-process>}
 */
import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const CLI = join(import.meta.dir, "..", "src", "cli.ts");

let root = "";

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "reckon-cli-"));
});

afterEach(() => {
  rmSync(root, { recursive: true, force: true });
});

interface Ran {
  readonly code: number;
  readonly out: string;
  readonly err: string;
}

function reckon(...args: readonly string[]): Ran {
  const result = Bun.spawnSync(["bun", CLI, "--root", root, ...args], { stdout: "pipe", stderr: "pipe" });
  return {
    code: result.exitCode,
    out: new TextDecoder().decode(result.stdout),
    err: new TextDecoder().decode(result.stderr),
  };
}

function add(...args: readonly string[]): Ran {
  const ran = reckon("add", ...args);
  expect(ran.err).toBe("");
  expect(ran.code).toBe(0);
  return ran;
}

function record(id: string): string {
  return readFileSync(join(root, "tasks", `${id}.rn`), "utf8");
}

describe("a record the reader cannot read", () => {
  /** An uppercase rag: what renown 1.0 rejects, and what reckon used to write. */
  function writeBroken(): void {
    mkdirSync(join(root, "tasks"), { recursive: true });
    writeFileSync(
      join(root, "tasks", "dance-schedule.rn"),
      `{<record: reckon\nschema: soverain/reckon-task@1\nid: dance-schedule\ntitle: dance schedule\nkind: task\ncreated: 2026-08-29\n\n^reckon ^completion0 ^DC>}\n`,
      "utf8",
    );
  }

  /**
   * {<`list` used to exit non-zero with a stack trace and print nothing at all.
   * ^invariant ^one-bad-record-is-not-the-store>}
   */
  test("list still lists everything else, and exits 0", () => {
    add("buy mouthwash");
    writeBroken();
    const ran = reckon("list");
    expect(ran.code).toBe(0);
    expect(ran.out).toContain("buy mouthwash");
  });

  test("the file is named on stderr, with why", () => {
    add("buy mouthwash");
    writeBroken();
    const ran = reckon("list");
    expect(ran.err).toContain("tasks/dance-schedule.rn");
    expect(ran.err).toContain("RK003");
  });

  /** `--json | jq` has to keep working while the file is being fixed. */
  test("the JSON on stdout is still only the tasks", () => {
    add("buy mouthwash");
    writeBroken();
    const ran = reckon("list", "--json");
    const data = JSON.parse(ran.out) as { id: string }[];
    expect(data.map((t) => t.id)).toEqual(["buy-mouthwash"]);
  });
});

describe("reckon add", () => {
  test("a word priority becomes a real, never a bare word in the modifier", () => {
    // Regression: `--prio high` used to write `^prio[high]`, a modifier that is
    // not a number, so every numeric `renown query` over `^prio` skipped it.
    add("water the plants", "--prio", "high");
    const text = record("water-the-plants");
    expect(text).toContain("^prio[0.8]");
    expect(text).not.toContain("high");
  });

  test("a capitalised tag is written lowercase, and the record parses", () => {
    add("dance schedule", "--tag", "DC");
    const text = record("dance-schedule");
    expect(text).toContain("^dc");
    expect(text).not.toContain("^DC");
    expect(reckon("list", "--tag", "DC").out).toContain("dance schedule");
  });

  test("a numeric priority passes through unchanged", () => {
    add("water the plants", "--prio", "0.35");
    expect(record("water-the-plants")).toContain("^prio[0.35]");
  });

  test("a priority outside the unit interval is refused, and writes nothing", () => {
    const ran = reckon("add", "t", "--prio", "7");
    expect(ran.code).not.toBe(0);
    expect(ran.err).toContain("RK001");
    expect(() => record("t")).toThrow();
  });

  test("a relative due date resolves to an ISO date and an epoch day", () => {
    const today = new Date().toISOString().slice(0, 10);
    add("book the room", "--due", "today");
    const text = record("book-the-room");
    expect(text).toContain(`due: ${today}`);
    expect(text).toMatch(/\^due\d+/);
  });

  test("an unparseable due date is refused, and writes nothing", () => {
    const ran = reckon("add", "t", "--due", "someday");
    expect(ran.code).not.toBe(0);
    expect(ran.err).toContain("RK001");
    expect(() => record("t")).toThrow();
  });

  test("tags land as free rags and the record stays a single sequence", () => {
    add("call the optometrist", "--tag", "health", "--tag", "eyes");
    const text = record("call-the-optometrist");
    expect(text).toContain("^health ^eyes");
    expect(text.match(/\{</g)?.length).toBe(1);
  });

  test("a save outside a library still writes, and says it was not versioned", () => {
    expect(add("a task with no repo").out).toContain("not a Writ library");
  });

  test("a second task with the same title gets its own id", () => {
    add("same title");
    add("same title");
    expect(record("same-title")).toContain("id: same-title");
    expect(record("same-title-2")).toContain("id: same-title-2");
  });
});

describe("reckon repl", () => {
  test("without a terminal it explains itself instead of hanging or crashing", () => {
    const ran = reckon("repl");
    expect(ran.code).toBe(2);
    expect(ran.err).toContain("interactive terminal");
    expect(ran.err).toContain("reckon add");
  });
});

/**
 * {<The bug this closes: a long title slugged to 60 characters, `reckon: open
 * <id>` came to 73, Writ refused the version — and the record had already been
 * written. A task on disk with no history behind it is the one outcome reckon
 * exists to prevent, so the assertion here is not that the id is short, it is
 * that the SAVE IS VERSIONED. ^regression ^budget-not-guess>}
 */
describe("a long title still gets a version", () => {
  // Under the old 60-character cap this title slugged to exactly 60, so
  // `reckon: open <id>` came to 73 — one over the pin — and the version was
  // refused after the record had already been written.
  /**
   * {<This one runs in a real LIBRARY — `git init` and nothing else — because
   * in a plain directory every save reports `not a Writ library` and an
   * assertion about refusals would pass against a subject Writ hates. The
   * proof that the budget works is a commit id coming back. ^decision ^library-or-it-proves-nothing>}
   */
  function library(): void {
    for (const args of [
      ["init", "-q"],
      ["config", "user.email", "test@example.com"],
      ["config", "user.name", "Reckon Test"],
    ]) {
      const ran = Bun.spawnSync(["git", "-C", root, ...args], { stdout: "pipe", stderr: "pipe" });
      expect(ran.exitCode).toBe(0);
    }
  }

  test("the id is capped on a word boundary and the title is kept whole", () => {
    const title = "get eye appointment and photo-sensitive lens tint glasses in juneau";
    const ran = add(title);
    expect(ran.out).toContain("get-eye-appointment-and-photo-sensitive");
    expect(record("get-eye-appointment-and-photo-sensitive")).toContain(title);
  });

  test("the save is VERSIONED, where it used to be refused for one character over", () => {
    library();
    const ran = add("get eye appointment and photo-sensitive lens tint glasses in juneau");
    expect(ran.out).not.toContain("Writ refused");
    expect(ran.out).toMatch(/version [0-9a-f]{40}/);
  });

  test("the subject Writ actually stored fits the pin, with the id whole", () => {
    library();
    add("get eye appointment and photo-sensitive lens tint glasses in juneau");
    const log = Bun.spawnSync(["git", "-C", root, "log", "-1", "--pretty=%s"], { stdout: "pipe" });
    const subject = new TextDecoder().decode(log.stdout).trim();
    expect(subject).toBe(
      "writ(track): reckon: open get-eye-appointment-and-photo-sensitive",
    );
    // The pin is on reckon's half of it; `writ(track): ` is Writ's own frame.
    expect(subject.replace("writ(track): ", "").length).toBeLessThanOrEqual(72);
  });

  test("a second task with the same long title still fits, suffix and all", () => {
    const title = "get eye appointment and photo-sensitive lens tint glasses in juneau";
    add(title);
    const ran = add(title);
    expect(ran.out).toContain("get-eye-appointment-and-photo-sensitive-2");
    expect(ran.err).toBe("");
  });

  test("`@` in the line survives the trip through the CLI", () => {
    add("renew the passport @ally-home @in 2 weeks");
    const text = record("renew-the-passport");
    expect(text).toContain("^ally-home");
    expect(text).not.toContain("@ally-home");
  });
});

describe("a note outlives the subject that cannot hold it", () => {
  test("`--note` is on the version even when the subject had to drop it", () => {
    for (const args of [
      ["init", "-q"],
      ["config", "user.email", "test@example.com"],
      ["config", "user.name", "Reckon Test"],
    ]) {
      Bun.spawnSync(["git", "-C", root, ...args], { stdout: "pipe", stderr: "pipe" });
    }
    add("get eye appointment and photo-sensitive lens tint glasses in juneau");
    const set = reckon(
      "set",
      "get-eye-appointment-and-photo-sensitive",
      "--completion",
      "[0,0.5)",
      "--note",
      "started clearing the closet first",
    );
    expect(set.err).toBe("");

    const log = Bun.spawnSync(["git", "-C", root, "log", "-1", "--pretty=%B"], { stdout: "pipe" });
    const message = new TextDecoder().decode(log.stdout);
    const subject = message.split("\n")[0] ?? "";
    // The subject gave up the note to fit the pin …
    expect(subject.replace("writ(track): ", "").length).toBeLessThanOrEqual(72);
    expect(subject).not.toContain("closet");
    // … and the meta kept it, exactly.
    expect(message).toContain('"note":"started clearing the closet first"');
  });
});
