import { describe, expect, test } from "bun:test";

import { parseRecords } from "./records.ts";
import { incidentsFromRecords, sessionsFromRecords, type Incident, type Session } from "./score.ts";
import { applyFlip, decide, scoreTrial, slotsFromRegistry } from "./flip.ts";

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
margin: 0.05
^slot>}
`;

const slots = slotsFromRegistry(REGISTRY);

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
      inc += `{<record: incident\nid: p${i}#1\nsession: p${i}\nclass: rederivation\nevidence: x.rn:1\n^incident>}\n`;
    }
  }
  return { sessions: s, incidents: inc };
}

const load = (t: { sessions: string; incidents: string }): [Session[], Incident[]] => [
  sessionsFromRecords(parseRecords(t.sessions)),
  incidentsFromRecords(parseRecords(t.incidents)),
];

/** Four sessions whose leave-one-out delta is computable by hand: 0.03344 nats. */
function handComputable(): [Session[], Incident[], ReturnType<typeof slotsFromRegistry>[number]] {
  const S: Session[] = [
    { id: "c1", date: "2026-09-06", fields: { trial: "w3", "variant-search-order": "champion" } },
    { id: "c2", date: "2026-09-06", fields: { trial: "w3", "variant-search-order": "champion" } },
    { id: "v1", date: "2026-09-06", fields: { trial: "w3", "variant-search-order": "recall-first-v1" } },
    { id: "v2", date: "2026-09-06", fields: { trial: "w3", "variant-search-order": "recall-first-v1" } },
  ];
  const I: Incident[] = [{ id: "c1#1", session: "c1", class: "rederivation", fields: {} }];
  return [S, I, { ...slots[0]!, minN: 2 }];
}

describe("the trial's arithmetic", () => {
  test("leave-one-out delta matches the hand computation to four places", () => {
    const [S, I, slot] = handComputable();
    const score = scoreTrial(slot, "recall-first-v1", S, new Set(I.map((i) => i.session)));
    // model 0.752039, null 0.785479 — drop the `- y` or the `- 1` and this number moves.
    expect(score.modelLogLoss).toBeCloseTo(0.752039, 5);
    expect(score.nullLogLoss).toBeCloseTo(0.785479, 5);
    expect(score.delta).toBeCloseTo(0.03344, 5);
    expect(score.directionHolds).toBe(true);
  });

  test("a delta below the margin is NULL, not SUPPORTED", () => {
    const [S, I, slot] = handComputable();
    expect(scoreTrial({ ...slot, margin: 0.05 }, "recall-first-v1", S, new Set(I.map((i) => i.session))).verdict).toBe("NULL");
    expect(scoreTrial({ ...slot, margin: 0.02 }, "recall-first-v1", S, new Set(I.map((i) => i.session))).verdict).toBe("SUPPORTED");
  });

  test("every simultaneous comparison raises the bar for all of them", () => {
    const [S, I, slot] = handComputable();
    const pos = new Set(I.map((i) => i.session));
    expect(scoreTrial({ ...slot, margin: 0.02 }, "recall-first-v1", S, pos, 1).verdict).toBe("SUPPORTED");
    expect(scoreTrial({ ...slot, margin: 0.02 }, "recall-first-v1", S, pos, 2).verdict).toBe("NULL");
    expect(scoreTrial({ ...slot, margin: 0.02 }, "recall-first-v1", S, pos, 2).predictor.margin).toBeCloseTo(0.04, 6);
  });

  test("the Score it returns is a Score, with its exploratory column attached", () => {
    const [S, I, slot] = handComputable();
    const score = scoreTrial(slot, "recall-first-v1", S, new Set(I.map((i) => i.session)));
    expect(score.loo.delta).toBeCloseTo(score.delta, 12);
    expect(score.predictor.leak).toBe(false);
  });
});

describe("decide", () => {
  test("registry parses", () => {
    expect(slots).toHaveLength(1);
    expect(slots[0]!.challengers).toEqual(["recall-first-v1"]);
  });

  test("a clearly better challenger flips", () => {
    const [S, I] = load(trial(60, 0.7, 0.15));
    expect(decide(slots[0]!, S, I, false, S.length)[0]!.decision).toBe("FLIP");
  });

  test("no difference holds", () => {
    const [S, I] = load(trial(60, 0.4, 0.4));
    const [d] = decide(slots[0]!, S, I, false, S.length);
    expect(d!.decision).not.toBe("FLIP");
  });

  test("HALT blocks even a winning challenger", () => {
    const [S, I] = load(trial(60, 0.7, 0.15));
    expect(decide(slots[0]!, S, I, true, S.length)[0]!.decision).toBe("HALTED");
  });

  test("the cooldown blocks a winning challenger that arrives too soon after the last flip", () => {
    const [S, I] = load(trial(60, 0.7, 0.15));
    const recent = { ...slots[0]!, lastFlipSession: S.length - 3, cooldownSessions: 10 };
    expect(decide(recent, S, I, false, S.length)[0]!.decision).toBe("COOLDOWN");
    const old = { ...slots[0]!, lastFlipSession: S.length - 50, cooldownSessions: 10 };
    expect(decide(old, S, I, false, S.length)[0]!.decision).toBe("FLIP");
  });

  test("historical sessions labeled champion with no trial never count as prospective", () => {
    const t = trial(60, 0.7, 0.15);
    let historical = "";
    for (let i = 0; i < 80; i++) {
      historical += `{<record: session\nid: h${i}\ndate: 2026-09-01\nvariant-search-order: champion\n^session>}\n`;
      historical += `{<record: incident\nid: h${i}#1\nsession: h${i}\nclass: rederivation\nevidence: x:1\n^incident>}\n`;
    }
    const [S, I] = load({ sessions: t.sessions + historical, incidents: t.incidents + historical });
    const [d] = decide(slots[0]!, S, I, false, S.length);
    expect(d!.prospective).toBe(60);
    expect(d!.score!.nTest).toBe(60);
  });

  test("too few prospective sessions is UNDERPOWERED", () => {
    const [S, I] = load(trial(12, 0.9, 0.0));
    expect(decide(slots[0]!, S, I, false, S.length)[0]!.decision).toBe("UNDERPOWERED");
  });

  test("a slot flips at most once per run, even when two challengers both win", () => {
    const two = slotsFromRegistry(REGISTRY.replace("challengers: recall-first-v1", "challengers: v1 | v2").replace("min-n: 10", "min-n: 2"));
    let s = "";
    let inc = "";
    const push = (id: string, arm: string, positive: boolean) => {
      s += `{<record: session\nid: ${id}\ndate: 2026-09-06\ntrial: w3\nvariant-search-order: ${arm}\n^session>}\n`;
      if (positive) inc += `{<record: incident\nid: ${id}#1\nsession: ${id}\nclass: rederivation\nevidence: x:1\n^incident>}\n`;
    };
    for (let i = 0; i < 5; i++) push(`c${i}`, "champion", true);
    for (let i = 0; i < 5; i++) push(`a${i}`, "v1", false);
    for (let i = 0; i < 5; i++) push(`b${i}`, "v2", false);
    const [S, I] = load({ sessions: s, incidents: inc });
    const decisions = decide(two[0]!, S, I, false, 100);
    expect(decisions.filter((d) => d.decision === "FLIP")).toHaveLength(1);
    expect(decisions.filter((d) => d.decision === "HOLD")).toHaveLength(1);
    expect(decisions.find((d) => d.decision === "HOLD")!.reason).toContain("stronger challenger");
  });
});

describe("applyFlip refuses rather than half-applying", () => {
  const winning = () => {
    const [S, I] = load(trial(60, 0.7, 0.15));
    return decide(slots[0]!, S, I, false, S.length)[0]!;
  };

  test("it rewrites active, arms the cooldown, and appends an evidence record", () => {
    const edit = applyFlip(REGISTRY, winning(), 60, "2026-09-09T00:00:00Z");
    expect(edit.rewrote).toBe(true);
    expect(edit.next).toContain("active: recall-first-v1");
    expect(edit.next).toContain("last-flip-session: 60");
    expect(edit.next).toContain("{<record: flip");
    expect(edit.next).toContain("family-corrected-margin:");
    expect(slotsFromRegistry(edit.next)[0]!.active).toBe("recall-first-v1");
  });

  test("a slot with no active: line is refused, and no flip record is appended", () => {
    const edit = applyFlip(REGISTRY.replace("active: champion\n", ""), winning(), 60, "t");
    expect(edit.rewrote).toBe(false);
    expect(edit.problem).toContain("no `active:` line");
    expect(edit.next).not.toContain("{<record: flip");
  });

  test("two slot records of the same name are refused rather than both repointed", () => {
    const doubled = REGISTRY + REGISTRY.slice(REGISTRY.indexOf("{<record: slot"));
    const edit = applyFlip(doubled, winning(), 60, "t");
    expect(edit.rewrote).toBe(false);
    expect(edit.problem).toContain("2 slot records named search-order");
    expect(edit.next).toBe(doubled);
  });

  test("a decision for a slot the registry does not have is refused", () => {
    const edit = applyFlip(REGISTRY, { ...winning(), slot: "not-a-slot" }, 60, "t");
    expect(edit.rewrote).toBe(false);
    expect(edit.next).toBe(REGISTRY);
  });

  test("only the named slot moves when another slot's fields sit beside it", () => {
    const twoSlots = REGISTRY + "\n{<record: slot\nslot: cleanup\nactive: champion\nchallengers: none\nlast-flip-session: 0\n^slot>}\n";
    const edit = applyFlip(twoSlots, winning(), 60, "t");
    expect(edit.rewrote).toBe(true);
    const after = slotsFromRegistry(edit.next);
    expect(after.find((s) => s.slot === "search-order")!.active).toBe("recall-first-v1");
    expect(after.find((s) => s.slot === "cleanup")!.active).toBe("champion");
    expect(after.find((s) => s.slot === "cleanup")!.lastFlipSession).toBe(0);
  });
});
