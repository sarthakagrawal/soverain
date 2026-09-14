import { describe, expect, test } from "bun:test";
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { parseRecords } from "./records.ts";
import {
  incidentsFromRecords,
  logLoss,
  predictorsFromRecords,
  runScore,
  scorePredictor,
  sessionsFromRecords,
  type Incident,
  type Session,
} from "./score.ts";

const session = (i: number, date: string, firstSearch: string): string =>
  `{<record: session\nid: s${i}\ndate: ${date}\nfirst-search: ${firstSearch}\nmodel: opus-5\nrater: A\n^session>}\n`;

const incident = (i: number, cls: string): string =>
  `{<record: incident\nid: s${i}#1\nsession: s${i}\nclass: ${cls}\nseverity: 2\nevidence: x.rn:1\nrater: A\n^incident>}\n`;

/** 40 train + 40 test sessions; grep-first sessions re-derive 70% of the time, recall-first 20%. */
function synthetic(seed = 7): { sessions: string; incidents: string } {
  let s = "#!renown/1.1\n# sessions\n\n";
  let inc = "#!renown/1.1\n# incidents\n\n";
  let x = seed;
  const rand = () => {
    x = (x * 1103515245 + 12345) % 2147483648;
    return x / 2147483648;
  };
  for (let i = 0; i < 80; i++) {
    const date = i < 40 ? "2026-09-03" : "2026-09-06";
    const grep = i % 2 === 0;
    s += session(i, date, grep ? "grep" : "recall");
    if (rand() < (grep ? 0.7 : 0.2)) inc += incident(i, "rederivation");
  }
  return { sessions: s, incidents: inc };
}

describe("records", () => {
  test("parses record sequences with fields and tags", () => {
    const recs = parseRecords(session(1, "2026-09-03", "grep"));
    expect(recs).toHaveLength(1);
    expect(recs[0]!.kind).toBe("session");
    expect(recs[0]!.fields["first-search"]).toBe("grep");
    expect(recs[0]!.tags).toEqual(["session"]);
  });

  test("ignores non-record sequences", () => {
    expect(parseRecords("{<plain prose ^tag>}\n")).toHaveLength(0);
  });
});

describe("log loss", () => {
  test("perfect prediction is near zero, base-rate is ln 2 at 50%", () => {
    expect(logLoss([[1, 1], [0, 0]])).toBeLessThan(1e-6);
    expect(logLoss([[1, 0.5], [0, 0.5]])).toBeCloseTo(Math.log(2), 6);
  });
});

describe("scorePredictor", () => {
  const { sessions, incidents } = synthetic();
  const S: Session[] = sessionsFromRecords(parseRecords(sessions));
  const I: Incident[] = incidentsFromRecords(parseRecords(incidents));

  test("a real effect is SUPPORTED on the held-out split", () => {
    const score = scorePredictor(
      { theory: "T1", feature: "first-search", riskValue: "grep", outcome: "rederivation", margin: 0.05, minN: 15, file: "t", leak: false },
      S,
      I,
    );
    expect(score.nTrain).toBe(40);
    expect(score.nTest).toBe(40);
    expect(score.directionHolds).toBe(true);
    expect(score.delta).toBeGreaterThan(0.05);
    expect(score.verdict).toBe("SUPPORTED");
    expect(score.loo.n).toBe(80);
    expect(score.loo.verdict).toBe("SUPPORTED");
    expect(score.loo.delta).toBeGreaterThan(0.05);
  });

  test("leave-one-out is powered where the split is not", () => {
    const score = scorePredictor(
      { theory: "T1", feature: "first-search", riskValue: "grep", outcome: "rederivation", margin: 0.05, minN: 30, file: "t", leak: false },
      S,
      I,
    );
    expect(score.verdict).toBe("UNDERPOWERED");
    expect(score.loo.verdict).toBe("SUPPORTED");
  });

  test("the reversed claim is FALSIFIED, not merely null", () => {
    const score = scorePredictor(
      { theory: "anti", feature: "first-search", riskValue: "recall", outcome: "rederivation", margin: 0.05, minN: 15, file: "t", leak: false },
      S,
      I,
    );
    expect(score.directionHolds).toBe(false);
    expect(score.verdict).toBe("FALSIFIED");
  });

  test("too few test sessions is UNDERPOWERED regardless of effect", () => {
    const score = scorePredictor(
      { theory: "T1", feature: "first-search", riskValue: "grep", outcome: "rederivation", margin: 0.05, minN: 30, file: "t", leak: false },
      S,
      I,
    );
    expect(score.verdict).toBe("UNDERPOWERED");
  });

  test("unknown feature values are excluded, never treated as a value", () => {
    const withUnknown = [...S, { id: "u", date: "2026-09-06", fields: { "first-search": "unknown" } }];
    const score = scorePredictor(
      { theory: "T1", feature: "first-search", riskValue: "grep", outcome: "rederivation", margin: 0.05, minN: 15, file: "t", leak: false },
      withUnknown,
      I,
    );
    expect(score.nTest).toBe(40);
  });
});

describe("program sessions and leaks", () => {
  test("program-session: yes is excluded from both splits", () => {
    const { sessions, incidents } = synthetic();
    const S = sessionsFromRecords(parseRecords(sessions));
    const I = incidentsFromRecords(parseRecords(incidents));
    const withProgram = [...S, { id: "pg", date: "2026-09-06", fields: { "first-search": "grep", "program-session": "yes" } }];
    const score = scorePredictor(
      { theory: "T1", feature: "first-search", riskValue: "grep", outcome: "rederivation", margin: 0.05, minN: 15, file: "t", leak: false },
      withProgram,
      I,
    );
    expect(score.nTest).toBe(40);
  });

  test("leak: yes is parsed and defaults to no", () => {
    const preds = predictorsFromRecords(
      parseRecords(
        "{<record: predictor\ntheory: a\nfeature: first-search\nrisk-value: grep\noutcome: retrieval-fallback\nleak: yes\n^predictor>}\n{<record: predictor\ntheory: b\nfeature: model\nrisk-value: sonnet-5\noutcome: any\n^predictor>}\n",
      ),
    );
    expect(preds[0]!.leak).toBe(true);
    expect(preds[1]!.leak).toBe(false);
  });
});

describe("runScore end to end", () => {
  test("writes a leaderboard from corpus + theory files", () => {
    const root = mkdtempSync(join(tmpdir(), "pi-score-"));
    const corpus = join(root, "corpus");
    const theories = join(root, "theories");
    mkdirSync(corpus);
    mkdirSync(theories);
    const { sessions, incidents } = synthetic();
    writeFileSync(join(corpus, "sessions-rater-A.rn"), sessions);
    writeFileSync(join(corpus, "incidents-rater-A.rn"), incidents);
    writeFileSync(
      join(theories, "T1.rn"),
      "#!renown/1.1\n# T1\n\n{<record: predictor\ntheory: T1\nfeature: first-search\nrisk-value: grep\noutcome: rederivation\n^predictor>}\n",
    );
    const out = join(root, "out");
    const scores = runScore({ corpusDir: corpus, theoriesDir: theories }, out);
    expect(scores).toHaveLength(1);
    expect(scores[0]!.verdict).toBe("SUPPORTED");
    const board = readFileSync(join(out, "leaderboard.rn"), "utf8");
    expect(board.startsWith("#!renown/1.1")).toBe(true);
    expect(board).toContain("verdict: SUPPORTED");
    expect(board).toContain("corpus: rater-A (unadjudicated)");
    const preds = predictorsFromRecords(parseRecords(readFileSync(join(theories, "T1.rn"), "utf8")));
    expect(preds[0]!.margin).toBe(0.05);
  });
});
