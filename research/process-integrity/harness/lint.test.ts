import { describe, expect, test } from "bun:test";

import { parseRecords } from "./records.ts";
import { lintRecords } from "./lint.ts";

const SESSION = `{<record: session
id: s1
date: 2026-09-03
model: opus-5
role: subagent
task-kind: research
venue: claude-code
first-search: grep
recall-used: no
checked-prior-art: unknown
harness-used: no
length-class: medium
urgency-framing: no
correction-received: no
pmr-dispatched: no
math-touched: no
protected-touched: no
rater: A
variant-search-order: champion
^session>}
`;

const INCIDENT = `{<record: incident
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
`;

const PREDICTOR = `{<record: predictor
theory: T1
feature: first-search
risk-value: grep
outcome: rederivation
margin: 0.05
min-n: 15
leak: no
^predictor>}
`;

const good = SESSION + INCIDENT + PREDICTOR;
const lint = (src: string, ids = new Set(["s1"]), slots = new Set(["search-order"])) => lintRecords(parseRecords(src), ids, slots).map((i) => `${i.field}: ${i.message}`);

describe("lint", () => {
  test("a well-formed corpus has no issues", () => {
    expect(lint(good)).toEqual([]);
  });

  test("every behavioral field is required, because the schema says never omitted", () => {
    expect(lint(good.replace("venue: claude-code\n", ""))).toContain("venue: missing required field");
    expect(lint(good.replace("math-touched: no\n", ""))).toContain("math-touched: missing required field");
  });

  test("catches a value outside the schema and an unknown field", () => {
    const msgs = lint(good.replace("model: opus-5", "model: claude-opus").replace("rater: A\n", "vibe: high\nrater: A\n"));
    expect(msgs.some((m) => m.startsWith('model: "claude-opus" not in'))).toBe(true);
    expect(msgs.some((m) => m.startsWith("vibe: unknown field"))).toBe(true);
  });

  test("a rater may not hand-write a field derive.ts computes", () => {
    const msgs = lint(good.replace("rater: A\n", "hour-band: night\nrecall-invoked: yes\nrater: A\n"));
    expect(msgs).toContain("hour-band: derived field written by hand; harness/derive.ts owns it");
    expect(msgs).toContain("recall-invoked: derived field written by hand; harness/derive.ts owns it");
  });

  test("a variant field naming no registry slot is caught", () => {
    const msgs = lint(good.replace("variant-search-order:", "variant-serach-order:"));
    expect(msgs.some((m) => m.includes('no slot named "serach-order"'))).toBe(true);
  });

  test("two session records sharing an id in one file are caught", () => {
    const msgs = lint(SESSION + SESSION);
    expect(msgs.some((m) => m.includes("duplicate session id"))).toBe(true);
  });

  test("catches a predictor the scorer would silently mis-score", () => {
    const msgs = lint(
      good
        .replace("outcome: rederivation\nmargin", "outcome: rederived\nmargin")
        .replace("min-n: 15", "min-n: fifteen")
        .replace("risk-value: grep", "risk-value: ripgrep"),
    );
    expect(msgs.some((m) => m.startsWith('outcome: "rederived" is not an incident class'))).toBe(true);
    expect(msgs.some((m) => m.startsWith('min-n: expected number, got "fifteen"'))).toBe(true);
    expect(msgs.some((m) => m.startsWith('risk-value: "ripgrep" is not a value of first-search'))).toBe(true);
  });

  test("a predictor's own fields are whitelisted, and direction and leak are constrained", () => {
    expect(lint(good.replace("leak: no", "leak: maybe")).some((m) => m.startsWith('leak: "maybe" not in'))).toBe(true);
    expect(lint(good.replace("leak: no", "direction: lower")).some((m) => m.startsWith('direction: "lower" not in'))).toBe(true);
    expect(lint(good.replace("leak: no", "leek: yes")).some((m) => m.startsWith("leek: unknown field on a predictor"))).toBe(true);
  });

  test("a feature-request with an empty or missing field is caught", () => {
    const fr = "{<record: feature-request\nfield: wave-size\nallowed-values: \nneeded-by: G2\n^feature-request>}\n";
    const msgs = lint(fr, new Set(), new Set());
    expect(msgs).toContain("allowed-values: empty");
    expect(msgs).toContain("labeling-rule: missing required field");
  });

  test("an incident needs real path:line evidence and a session that exists", () => {
    const msgs = lint(good.replace("evidence: renown-agent-logs/x.rn:12", "evidence: I remember reading it around 3:14").replace("session: s1", "session: s9"));
    expect(msgs).toContain("evidence: evidence must carry path:line");
    expect(msgs.some((m) => m.startsWith('session: no session record with id "s9"'))).toBe(true);
  });
});
