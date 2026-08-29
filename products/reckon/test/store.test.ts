/**
 * The store's read path: what one unreadable record does to the other twenty.
 *
 * {<These write the bytes directly rather than going through `saveTask`,
 * because the whole point is a file the serializer would now refuse — a record
 * an older reckon wrote, or a hand edit. The store has to survive meeting one.
 * ^decision ^broken-records-are-written-by-hand-in-tests>}
 */
import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { openStore, readAllTasks, readStore, readTask } from "../src/store.ts";

let root = "";

const GOOD = `{<record: reckon
schema: soverain/reckon-task@1
id: buy-mouthwash
title: buy mouthwash
kind: task
created: 2026-08-29

^reckon ^completion0>}
`;

/** `^DC` is the real shape of the bug: renown 1.0 has no uppercase rag letters. */
const BROKEN = GOOD.replace("id: buy-mouthwash", "id: dance-schedule")
  .replace("title: buy mouthwash", "title: dance schedule")
  .replace("^completion0>}", "^completion0 ^DC>}");

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "reckon-store-"));
  mkdirSync(join(root, "tasks"), { recursive: true });
  writeFileSync(join(root, "tasks", "buy-mouthwash.rn"), GOOD, "utf8");
  writeFileSync(join(root, "tasks", "dance-schedule.rn"), BROKEN, "utf8");
});

afterEach(() => {
  rmSync(root, { recursive: true, force: true });
});

describe("one unreadable record is not the store", () => {
  test("the readable tasks still come back", () => {
    const read = readStore(openStore(root));
    expect(read.tasks.map((t) => t.id)).toEqual(["buy-mouthwash"]);
  });

  test("the unreadable one is reported, with its path and the reader's complaint", () => {
    const read = readStore(openStore(root));
    expect(read.broken).toHaveLength(1);
    expect(read.broken[0]?.id).toBe("dance-schedule");
    expect(read.broken[0]?.path).toBe("tasks/dance-schedule.rn");
    expect(read.broken[0]?.why).toContain("RK003");
    expect(read.broken[0]?.why).toContain("tasks/dance-schedule.rn");
  });

  /**
   * {<The REPL died at startup over exactly this call. It must not throw again.
   * ^invariant ^one-bad-record-is-not-the-store>}
   */
  test("reading everything does not throw", () => {
    expect(() => readAllTasks(openStore(root))).not.toThrow();
    expect(readAllTasks(openStore(root))).toHaveLength(1);
  });

  test("asking for the broken record BY NAME still throws — that read was about it", () => {
    expect(() => readTask(openStore(root), "dance-schedule")).toThrow(/does not parse as renown/);
  });
});
