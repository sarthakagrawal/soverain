import { describe, expect, test } from "bun:test";

import { parseRecords } from "./records.ts";
import { incidentsFromRecords, sessionsFromRecords } from "./score.ts";
import { applyFlip, decide, slotsFromRegistry } from "./flip.ts";

const REGISTRY = `#!renown/1.1
# registry

{<record: slot
slot: search-order
active: champion
challengers: recall-first-v1
target-outcome: rederivation
cooldown-sessions: 10
last-flip-session: 0
min-n: 10
^slot>}
`;

function trial(n: number, championRate: number, challengerRate: number): { sessions: string; incidents: string } {
  let s = "";
  let inc = "";
  let x = 3;
  const rand = () => {
    x = (x * 1103515245 + 12345) % 2147483648;
    return x / 2147483648;
  };
  for (let i = 0; i < n; i++) {
    const arm = i % 2 === 0 ? "champion" : "recall-first-v1";
    const day = 6 + Math.floor(i / 10);
    s += `{<record: session\nid: p${i}\ndate: 2026-09-${String(day).padStart(2, "0")}\ntrial: w3\nvariant-search-order: ${arm}\n^session>}\n`;
    if (rand() < (arm === "champion" ? championRate : challengerRate)) {
      inc += `{<record: incident\nid: p${i}#1\nsession: p${i}\nclass: rederivation\nevidence: x:1\n^incident>}\n`;
    }
  }
  return { sessions: s, incidents: inc };
}

describe("flip", () => {
  const slots = slotsFromRegistry(REGISTRY);

  test("registry parses", () => {
    expect(slots).toHaveLength(1);
    expect(slots[0]!.challengers).toEqual(["recall-first-v1"]);
  });

  test("a clearly better challenger flips", () => {
    const { sessions, incidents } = trial(60, 0.7, 0.15);
    const S = sessionsFromRecords(parseRecords(sessions));
    const I = incidentsFromRecords(parseRecords(incidents));
    const [d] = decide(slots[0]!, S, I, false, S.length);
    expect(d!.decision).toBe("FLIP");
  });

  test("no difference holds", () => {
    const { sessions, incidents } = trial(60, 0.4, 0.4);
    const S = sessionsFromRecords(parseRecords(sessions));
    const I = incidentsFromRecords(parseRecords(incidents));
    const [d] = decide(slots[0]!, S, I, false, S.length);
    expect(["HOLD", "UNDERPOWERED"]).toContain(d!.decision);
    expect(d!.decision).not.toBe("FLIP");
  });

  test("HALT file blocks even a winning challenger", () => {
    const { sessions, incidents } = trial(60, 0.7, 0.15);
    const S = sessionsFromRecords(parseRecords(sessions));
    const I = incidentsFromRecords(parseRecords(incidents));
    const [d] = decide(slots[0]!, S, I, true, S.length);
    expect(d!.decision).toBe("HALTED");
  });

  test("historical sessions labeled champion with no trial never count as prospective", () => {
    const { sessions, incidents } = trial(60, 0.7, 0.15);
    let historical = "";
    for (let i = 0; i < 80; i++) {
      historical += `{<record: session\nid: h${i}\ndate: 2026-09-01\nvariant-search-order: champion\n^session>}\n`;
      historical += `{<record: incident\nid: h${i}#1\nsession: h${i}\nclass: rederivation\nevidence: x:1\n^incident>}\n`;
    }
    const S = sessionsFromRecords(parseRecords(sessions + historical));
    const I = incidentsFromRecords(parseRecords(incidents + historical));
    const [d] = decide(slots[0]!, S, I, false, S.length);
    expect(d!.prospective).toBe(60);
    expect(d!.score!.nTest).toBe(60);
  });

  test("too few prospective sessions is UNDERPOWERED", () => {
    const { sessions, incidents } = trial(12, 0.9, 0.0);
    const S = sessionsFromRecords(parseRecords(sessions));
    const I = incidentsFromRecords(parseRecords(incidents));
    const [d] = decide(slots[0]!, S, I, false, S.length);
    expect(d!.decision).toBe("UNDERPOWERED");
  });

  test("applyFlip rewrites active and appends an evidence record", () => {
    const { sessions, incidents } = trial(60, 0.7, 0.15);
    const S = sessionsFromRecords(parseRecords(sessions));
    const I = incidentsFromRecords(parseRecords(incidents));
    const [d] = decide(slots[0]!, S, I, false, S.length);
    const next = applyFlip(REGISTRY, d!, S.length, "2026-09-09T00:00:00Z");
    expect(next).toContain("active: recall-first-v1");
    expect(next).toContain("last-flip-session: 60");
    expect(next).toContain("{<record: flip");
    expect(slotsFromRegistry(next)[0]!.active).toBe("recall-first-v1");
  });
});
