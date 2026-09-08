import { describe, expect, test } from "bun:test";
import { mkdtempSync, mkdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { assign, drawArm, promptBlock, readLedger, recordAssignments, variantTextsIn } from "./assign.ts";
import { slotsFromRegistry } from "./flip.ts";
import { parseRecords } from "./records.ts";
import { deriveAll } from "./derive.ts";

const REGISTRY = `#!renown/1.1
# registry

{<record: slot
slot: search-order
active: champion
challengers: so-1-recall-once
target-outcome: rederivation
min-n: 15
^slot>}

{<record: slot
slot: math-check
active: champion
challengers: none
target-outcome: any
^slot>}
`;

const slots = slotsFromRegistry(REGISTRY);
const variants = [{ slot: "search-order", id: "so-1-recall-once", text: "Run recall once, then fall back and record the debt." }];
const noon = new Date("2026-09-09T13:00:00");

describe("variant texts", () => {
  test("the fenced block in an intervention file is the replacement text", () => {
    const dir = mkdtempSync(join(tmpdir(), "pi-iv-"));
    mkdirSync(join(dir, "search-order"));
    writeFileSync(
      join(dir, "search-order", "so-1.rn"),
      "#!renown/1.1\n# v\n\n{<record: variant\nslot: search-order\nid: so-1\n^variant>}\n\n```\nRun recall once.\n```\n",
    );
    const got = variantTextsIn(dir);
    expect(got).toHaveLength(1);
    expect(got[0]!.slot).toBe("search-order");
    expect(got[0]!.text).toBe("Run recall once.");
  });
});

describe("the draw", () => {
  test("a slot with no challenger is never assigned", () => {
    const a = assign(slots, variants, [], "w3", noon);
    expect(a.map((x) => x.slot)).toEqual(["search-order"]);
  });

  test("blocked draw alternates arms rather than flipping independently", () => {
    const ledger: Array<{ at: string; trial: string; slot: string; arm: string; stratum: string }> = [];
    const arms: string[] = [];
    for (let i = 0; i < 20; i++) {
      const [a] = assign(slots, variants, ledger, "w3", noon);
      arms.push(a!.arm);
      ledger.push({ at: "x", trial: "w3", slot: a!.slot, arm: a!.arm, stratum: a!.stratum });
    }
    const champ = arms.filter((x) => x === "champion").length;
    expect(champ).toBe(10);
    expect(arms.filter((x) => x === "so-1-recall-once").length).toBe(10);
  });

  test("strata are balanced independently, so a night-heavy corpus cannot confound the arms", () => {
    const ledger = Array.from({ length: 6 }, () => ({ at: "x", trial: "w3", slot: "search-order", arm: "champion", stratum: "night" }));
    const [night] = assign(slots, variants, ledger, "w3", new Date("2026-09-09T23:00:00"));
    expect(night!.stratum).toBe("night");
    expect(night!.arm).toBe("so-1-recall-once"); // champion already has six night exposures
    const [day] = assign(slots, variants, ledger, "w3", noon);
    expect(day!.stratum).toBe("afternoon");
    expect(["champion", "so-1-recall-once"]).toContain(day!.arm); // fresh stratum, tie broken by seed
  });

  test("the tie-break is deterministic", () => {
    expect(drawArm(slots[0]!, "night", [], "w3")).toBe(drawArm(slots[0]!, "night", [], "w3"));
  });
});

describe("the prompt block and the loop back", () => {
  test("champion arms carry the header lines but no replacement text", () => {
    const block = promptBlock([{ trial: "w3", slot: "search-order", arm: "champion", isChampion: true, stratum: "night", text: "" }]);
    expect(block).toContain("trial: w3");
    expect(block).toContain("variant-search-order: champion");
    expect(block).toContain("Every slot drew the champion");
  });

  test("a challenger arm carries its replacement text", () => {
    const [a] = assign(slots, variants, [{ at: "x", trial: "w3", slot: "search-order", arm: "champion", stratum: "afternoon" }], "w3", noon);
    const block = promptBlock([a!]);
    expect(a!.arm).toBe("so-1-recall-once");
    expect(block).toContain("Run recall once, then fall back");
    expect(block).toContain("variant-search-order: so-1-recall-once");
  });

  test("the header lines a dispatched agent copies are read back out of its log by derive.ts", () => {
    const logs = mkdtempSync(join(tmpdir(), "pi-logs-"));
    const block = promptBlock([{ trial: "w3", slot: "search-order", arm: "so-1-recall-once", isChampion: false, stratum: "night", text: "x" }]);
    const headerLines = block
      .split("\n")
      .filter((l) => l.startsWith("trial:") || l.startsWith("variant-"))
      .join("\n");
    writeFileSync(join(logs, "2026-09-09-2300-opus-5-a.rn"), `#!renown/1.1\n# log\n\n{<record: agent-log\nmodel: Claude Opus 5\n${headerLines}\n^agent-log>}\n`);
    const rows = deriveAll(logs);
    expect(rows[0]!.trial).toBe("w3");
    expect(rows[0]!["variant-search-order"]).toBe("so-1-recall-once");
    const asRecord = parseRecords(`{<record: session\nid: x\ndate: 2026-09-09\ntrial: ${rows[0]!.trial}\n^session>}`);
    expect(asRecord[0]!.fields.trial).toBe("w3");
  });

  test("a session with no assignment stays out of the trial", () => {
    const logs = mkdtempSync(join(tmpdir(), "pi-logs2-"));
    writeFileSync(join(logs, "2026-09-09-2300-opus-5-b.rn"), "#!renown/1.1\n# log\n\n{<record: agent-log\nmodel: Claude Opus 5\n^agent-log>}\n");
    const rows = deriveAll(logs);
    expect(rows[0]!.trial).toBe("");
  });
});

describe("the ledger", () => {
  test("assignments round-trip", () => {
    const dir = mkdtempSync(join(tmpdir(), "pi-led-"));
    const path = join(dir, "assignments.jsonl");
    const a = assign(slots, variants, [], "w3", noon);
    recordAssignments(path, a, noon);
    const back = readLedger(path);
    expect(back).toHaveLength(1);
    expect(back[0]!.slot).toBe("search-order");
    expect(back[0]!.trial).toBe("w3");
  });
});
