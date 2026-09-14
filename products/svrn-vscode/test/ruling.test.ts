import { describe, expect, test } from "bun:test";
import fc from "fast-check";
import { applyRuling } from "../src/core/ruling.ts";
import { recordsFromText } from "../src/core/records.ts";
import { RECORD, replacementOnly } from "./contract-fixtures.ts";

function rule(text: string, verdict: "yes" | "no" | "alternative" | "answer", words = "") {
  const record = recordsFromText(text, "decision.rn").records[0]!;
  return applyRuling({ text, record, verdict, words, decider: "Sarthak", date: "2026-08-21" });
}

describe("rulings", () => {
  for (const verdict of ["yes", "no", "alternative"] as const) {
    test(`${verdict} changes exactly status and answer`, () => {
      const result = rule(RECORD, verdict, verdict === "alternative" ? "Use a queue." : "Because it is right.");
      expect(result.ok).toBe(true);
      if (!result.ok) return;
      expect(replacementOnly(RECORD, result.text, "status: answered", `answer: ${verdict} — (Sarthak, 2026-08-21) ${verdict === "alternative" ? "Use a queue." : "Because it is right."}`)).toBe(true);
    });
  }
  test("not-open refuses an answered record", () => {
    const result = rule(RECORD.replace("status: open", "status: answered"), "yes");
    expect(!result.ok && result.diagnostic.class).toBe("not-open");
  });
  test("no-recommendation refuses yes", () => {
    const result = rule(RECORD.replace("recommendation: Keep it.", "recommendation: none"), "yes");
    expect(!result.ok && result.diagnostic.class).toBe("no-recommendation");
  });
  test("empty-alternative refuses blank words", () => {
    const result = rule(RECORD, "alternative", "   ");
    expect(!result.ok && result.diagnostic.class).toBe("empty-alternative");
  });
  test("stale refuses changed source bytes", () => {
    const record = recordsFromText(RECORD, "decision.rn").records[0]!;
    const result = applyRuling({ text: `${RECORD}\nchanged`, record, verdict: "no", decider: "Sarthak", date: "2026-08-21", expectedSource: RECORD });
    expect(!result.ok && result.diagnostic.class).toBe("stale");
  });
  test("untrusted refuses before mutation", () => {
    const record = recordsFromText(RECORD, "decision.rn").records[0]!;
    const result = applyRuling({ text: RECORD, record, verdict: "no", decider: "Sarthak", date: "2026-08-21", trusted: false });
    expect(!result.ok && result.diagnostic.class).toBe("untrusted");
  });
  test("free format writes attributed answer without verdict", () => {
    const result = rule(RECORD, "answer", "Use the cache.");
    expect(result.ok && result.text).toContain("answer: (Sarthak, 2026-08-21) Use the cache.");
  });
  test("second ruling is not-open", () => {
    const first = rule(RECORD, "no");
    expect(first.ok).toBe(true);
    if (!first.ok) return;
    const second = rule(first.text, "yes");
    expect(!second.ok && second.diagnostic.class).toBe("not-open");
  });
  test("backtick-wrapped ruling remains inert", () => {
    const result = recordsFromText("`" + RECORD + "`", "decision.rn");
    expect(result.diagnostics).toEqual([]);
    expect(result.records).toEqual([]);
  });
  test("recognized ruling amid arbitrary surrounding bytes preserves every other byte", () => {
    fc.assert(fc.property(fc.string(), fc.string(), (before, after) => {
      const text = `${before}${RECORD}${after}`;
      const startByte = Buffer.byteLength(before);
      const record = recordsFromText(text, "decision.rn").records.find((entry) =>
        entry.startByte === startByte && entry.source === RECORD
      );
      fc.pre(record !== undefined);
      const result = applyRuling({ text, record, verdict: "no", words: "No.", decider: "Sarthak", date: "2026-08-21" });
      const ruled = RECORD.replace(/^status: open$/m, "status: answered").replace(/^answer:.*$/m, "answer: no — (Sarthak, 2026-08-21) No.");
      return result.ok && result.text === `${before}${ruled}${after}`;
    }), { numRuns: 40, seed: 1548827243 });
  });
  test("ruled document reparses with one status flipped", () => {
    const result = rule(RECORD, "yes", "Yes.");
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(recordsFromText(result.text, "decision.rn").records.map((record) => record.status)).toEqual(["answered"]);
  });
});
