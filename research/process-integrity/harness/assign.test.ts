import { describe, expect, test } from "bun:test";
import { existsSync, mkdtempSync, mkdirSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

import { assign, drawArm, newSeed, promptBlock, readLedger, recordAssignments, seededIndex, variantTextsIn, type LedgerRow } from "./assign.ts";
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
const night = new Date("2026-09-09T23:00:00");
const row = (over: Partial<LedgerRow>): LedgerRow => ({ at: "x", session: "s", trial: "w3", slot: "search-order", arm: "champion", stratum: "night", seed: "z", ...over });

describe("variant texts", () => {
  test("the fenced block in an intervention file is the replacement text", () => {
    const dir = mkdtempSync(join(tmpdir(), "pi-iv-"));
    mkdirSync(join(dir, "search-order"));
    writeFileSync(
      join(dir, "search-order", "so-1.rn"),
      "#!renown/1.1\n# v\n\n{<record: variant\nslot: search-order\nid: so-1\ntext: a decoy in a field\n^variant>}\n\n```\nRun recall once.\n```\n",
    );
    const got = variantTextsIn(dir);
    expect(got).toHaveLength(1);
    expect(got[0]!.text).toBe("Run recall once."); // the fence, never the field
  });

  test("a file whose fence count disagrees with its variant count yields no text for either", () => {
    const dir = mkdtempSync(join(tmpdir(), "pi-iv2-"));
    mkdirSync(join(dir, "s"));
    writeFileSync(
      join(dir, "s", "two.rn"),
      "#!renown/1.1\n# v\n\n{<record: variant\nslot: s\nid: a\n^variant>}\n\n```\nonly one fence\n```\n\n{<record: variant\nslot: s\nid: b\n^variant>}\n",
    );
    expect(variantTextsIn(dir).map((v) => v.text)).toEqual(["", ""]);
  });

  test("two variants with two fences are paired in order", () => {
    const dir = mkdtempSync(join(tmpdir(), "pi-iv3-"));
    mkdirSync(join(dir, "s"));
    writeFileSync(
      join(dir, "s", "two.rn"),
      "#!renown/1.1\n# v\n\n{<record: variant\nslot: s\nid: a\n^variant>}\n\n```\nfirst\n```\n\n{<record: variant\nslot: s\nid: b\n^variant>}\n\n```\nsecond\n```\n",
    );
    expect(variantTextsIn(dir).map((v) => v.text)).toEqual(["first", "second"]);
  });
});

describe("the draw", () => {
  test("a slot with no challenger is never assigned", () => {
    expect(assign(slots, variants, [], "w3", noon, "sess", "seed").map((x) => x.slot)).toEqual(["search-order"]);
  });

  test("blocked draw alternates arms rather than flipping independently", () => {
    const ledger: LedgerRow[] = [];
    const arms: string[] = [];
    for (let i = 0; i < 20; i++) {
      const [a] = assign(slots, variants, ledger, "w3", noon, `s${i}`, newSeed());
      arms.push(a!.arm);
      ledger.push(row({ session: `s${i}`, slot: a!.slot, arm: a!.arm, stratum: a!.stratum }));
    }
    expect(arms.filter((x) => x === "champion").length).toBe(10);
    expect(arms.filter((x) => x === "so-1-recall-once").length).toBe(10);
  });

  test("the tie-break consumes real entropy: a fresh stratum reaches both arms across seeds", () => {
    // Kills two mutations at once. A constant tie-break gives one arm forever; dropping the
    // stratum filter makes the night exposures decide the afternoon draw deterministically.
    const nightLedger = Array.from({ length: 6 }, (_, i) => row({ session: `n${i}` }));
    const drawn = new Set(Array.from({ length: 50 }, () => drawArm(slots[0]!, "afternoon", nightLedger, newSeed())));
    expect(drawn.has("champion")).toBe(true);
    expect(drawn.has("so-1-recall-once")).toBe(true);
    // The night stratum, where the champion is already six exposures ahead, is not a coin flip.
    expect(new Set(Array.from({ length: 50 }, () => drawArm(slots[0]!, "night", nightLedger, newSeed())))).toEqual(new Set(["so-1-recall-once"]));
  });

  test("a given seed replays exactly", () => {
    const seed = newSeed();
    expect(drawArm(slots[0]!, "night", [], seed)).toBe(drawArm(slots[0]!, "night", [], seed));
  });

  test("seededIndex reaches every arm of a three-way tie", () => {
    const hit = new Set(Array.from({ length: 200 }, () => seededIndex(newSeed(), 3)));
    expect(hit).toEqual(new Set([0, 1, 2]));
  });

  test("a challenger equal to the champion is not a second arm", () => {
    const same = slotsFromRegistry(REGISTRY.replace("challengers: so-1-recall-once", "challengers: champion"));
    expect(drawArm(same[0]!, "night", [], newSeed())).toBe("champion");
  });

  test("a challenger with no text on disk is refused, not shipped as a placeholder", () => {
    const ledger = [row({ session: "prior", stratum: "afternoon" })];
    expect(() => assign(slots, [], ledger, "w3", noon, "sess", "seed")).toThrow(/no replacement text on disk/);
  });
});

describe("one session, one assignment", () => {
  test("re-running for the same session replays its arms instead of re-randomizing", () => {
    const first = assign(slots, variants, [], "w3", noon, "sess-a", newSeed());
    const ledger = first.map((a) => row({ session: a.session, arm: a.arm, stratum: a.stratum, seed: a.seed }));
    for (let i = 0; i < 20; i++) {
      const again = assign(slots, variants, ledger, "w3", night, "sess-a", newSeed());
      expect(again[0]!.arm).toBe(first[0]!.arm);
      expect(again[0]!.stratum).toBe(first[0]!.stratum); // the original stratum, not tonight's
    }
  });

  test("a ledger row joins to a session and carries the seed that drew it", () => {
    const dir = mkdtempSync(join(tmpdir(), "pi-led-"));
    const path = join(dir, "assignments.jsonl");
    const a = assign(slots, variants, [], "w3", noon, "2026-09-09-1300-opus-5-x", "seed-7");
    recordAssignments(path, a, noon);
    const back = readLedger(path);
    expect(back).toHaveLength(1);
    expect(back[0]!.session).toBe("2026-09-09-1300-opus-5-x");
    expect(back[0]!.seed).toBe("seed-7");
    expect(back[0]!.stratum).toBe("afternoon"); // the draw's own stratum, not a constant
  });
});

describe("the prompt block and the loop back", () => {
  test("champion arms carry the header lines and the filename that joins them", () => {
    const block = promptBlock(assign(slots, variants, [row({ session: "p", stratum: "afternoon", arm: "so-1-recall-once" })], "w3", noon, "2026-x-stem", "s"));
    expect(block).toContain("trial: w3");
    expect(block).toContain("`2026-x-stem.rn`");
  });

  test("a challenger arm carries its replacement text", () => {
    const [a] = assign(slots, variants, [row({ session: "prior", stratum: "afternoon" })], "w3", noon, "sess", "seed");
    expect(a!.arm).toBe("so-1-recall-once");
    expect(promptBlock([a!])).toContain("Run recall once, then fall back");
  });

  test("the header lines a dispatched agent copies are read back out of its log by derive.ts", () => {
    const logs = mkdtempSync(join(tmpdir(), "pi-logs-"));
    const [a] = assign(slots, variants, [row({ session: "prior", stratum: "afternoon" })], "w3", noon, "2026-09-09-2300-opus-5-a", "seed");
    const headerLines = promptBlock([a!])
      .split("\n")
      .filter((l) => l.startsWith("trial:") || l.startsWith("variant-"))
      .join("\n");
    writeFileSync(join(logs, "2026-09-09-2300-opus-5-a.rn"), `#!renown/1.1\n# log\n\n{<record: agent-log\nmodel: Claude Opus 5\n${headerLines}\n^agent-log>}\n`);
    const rows = deriveAll(logs);
    expect(rows[0]!.trial).toBe("w3");
    expect(rows[0]!["variant-search-order"]).toBe("so-1-recall-once");
    expect(parseRecords(`{<record: session\nid: x\ntrial: ${rows[0]!.trial}\n^session>}`)[0]!.fields.trial).toBe("w3");
  });

  test("a session with no assignment stays out of the trial", () => {
    const logs = mkdtempSync(join(tmpdir(), "pi-logs2-"));
    writeFileSync(join(logs, "2026-09-09-2300-opus-5-b.rn"), "#!renown/1.1\n# log\n\n{<record: agent-log\nmodel: Claude Opus 5\n^agent-log>}\n");
    expect(deriveAll(logs)[0]!.trial).toBe("");
  });
});

describe("the CLI does not assign by accident", () => {
  test("--help prints usage, exits 0, and books no exposure", () => {
    const cli = resolve(import.meta.dir, "assign.ts");
    const ledgerPath = resolve(import.meta.dir, "assignments.jsonl");
    const before = existsSync(ledgerPath) ? statSync(ledgerPath).size : -1;
    const proc = Bun.spawnSync(["bun", "run", cli, "--help"]);
    const after = existsSync(ledgerPath) ? statSync(ledgerPath).size : -1;
    expect(proc.exitCode).toBe(0);
    expect(new TextDecoder().decode(proc.stdout)).toContain("--session");
    expect(after).toBe(before);
  });

  test("without --session it refuses and books no exposure", () => {
    const cli = resolve(import.meta.dir, "assign.ts");
    const ledgerPath = resolve(import.meta.dir, "assignments.jsonl");
    const before = existsSync(ledgerPath) ? statSync(ledgerPath).size : -1;
    const proc = Bun.spawnSync(["bun", "run", cli, "--trial", "w3"]);
    const after = existsSync(ledgerPath) ? statSync(ledgerPath).size : -1;
    expect(proc.exitCode).toBe(1);
    expect(after).toBe(before);
  });
});
