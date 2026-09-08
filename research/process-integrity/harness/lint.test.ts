import { describe, expect, test } from "bun:test";

import { parseRecords } from "./records.ts";
import { lintRecords } from "./lint.ts";

const good = `{<record: session
id: s1
date: 2026-09-03
model: opus-5
role: subagent
task-kind: research
first-search: grep
recall-used: no
rater: A
variant-search-order: champion
^session>}
{<record: incident
id: s1#1
session: s1
class: rederivation
severity: 2
detected-by: self
detection-lag: same-session
recurrence-of: none
evidence: renown-agent-logs/x.rn:12
rater: A
^incident>}
{<record: predictor
theory: T1
feature: first-search
risk-value: grep
outcome: rederivation
margin: 0.05
min-n: 15
^predictor>}
`;

describe("lint", () => {
  test("a well-formed corpus has no issues", () => {
    expect(lintRecords(parseRecords(good), new Set(["s1"]))).toEqual([]);
  });

  test("catches a value outside the schema, a missing field, and an unknown field", () => {
    const bad = good.replace("model: opus-5", "model: claude-opus").replace("role: subagent\n", "").replace("rater: A\nvariant", "vibe: high\nrater: A\nvariant");
    const msgs = lintRecords(parseRecords(bad)).map((i) => `${i.field}: ${i.message}`);
    expect(msgs.some((m) => m.startsWith('model: "claude-opus" not in'))).toBe(true);
    expect(msgs).toContain("role: missing required field");
    expect(msgs.some((m) => m.startsWith("vibe: unknown field"))).toBe(true);
  });

  test("catches a predictor that the scorer would silently mis-score", () => {
    const bad = good
      .replace("outcome: rederivation\nmargin", "outcome: rederived\nmargin")
      .replace("min-n: 15", "min-n: fifteen")
      .replace("risk-value: grep", "risk-value: ripgrep");
    const msgs = lintRecords(parseRecords(bad)).map((i) => `${i.field}: ${i.message}`);
    expect(msgs.some((m) => m.startsWith('outcome: "rederived" is not an incident class'))).toBe(true);
    expect(msgs.some((m) => m.startsWith('min-n: expected number, got "fifteen"'))).toBe(true);
    expect(msgs.some((m) => m.startsWith('risk-value: "ripgrep" is not a value of first-search'))).toBe(true);
  });

  test("an incident needs path:line evidence and a session that exists", () => {
    const bad = good.replace("evidence: renown-agent-logs/x.rn:12", "evidence: somewhere").replace("session: s1", "session: s9");
    const msgs = lintRecords(parseRecords(bad), new Set(["s1"])).map((i) => `${i.field}: ${i.message}`);
    expect(msgs).toContain("evidence: evidence must carry path:line");
    expect(msgs.some((m) => m.startsWith('session: no session record with id "s9"'))).toBe(true);
  });
});
