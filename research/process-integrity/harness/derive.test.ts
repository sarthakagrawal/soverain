import { describe, expect, test } from "bun:test";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { contextClass, deriveAll, hourBand, normalizeModel, renderDerived } from "./derive.ts";
import { parseRecords } from "./records.ts";

describe("derive", () => {
  test("bands", () => {
    expect(hourBand(23)).toBe("night");
    expect(hourBand(3)).toBe("night");
    expect(hourBand(9)).toBe("morning");
    expect(hourBand(14)).toBe("afternoon");
    expect(hourBand(19)).toBe("evening");
  });

  test("model normalization keeps the 1M contrast and flags mixed sessions", () => {
    expect(normalizeModel("Claude Opus 5")).toBe("opus-5");
    expect(normalizeModel("Claude Opus 5 (`claude-opus-5[1m]`)")).toBe("opus-5");
    expect(contextClass("Claude Opus 5 (`claude-opus-5[1m]`)")).toBe("1m");
    expect(contextClass("Claude Opus 5")).toBe("standard");
    expect(normalizeModel("claude-opus-5 (most of the session) then claude-sonnet-5")).toBe("mixed");
    expect(normalizeModel("Claude Fable 5.1")).toBe("fable-5.1");
    expect(normalizeModel("")).toBe("unknown");
  });

  test("cohort and gap come from the listing alone", () => {
    const dir = mkdtempSync(join(tmpdir(), "pi-derive-"));
    const w = (n: string, model: string, extra = "") => writeFileSync(join(dir, n), `#!renown/1.1\n# x\n\n{<record: agent-log\nmodel: ${model}\n^x>}\n${extra}`);
    const obs = mkdtempSync(join(tmpdir(), "pi-obs-"));
    writeFileSync(join(obs, "2026-09-03-2300-opus-5-a.rn"), "#!renown/1.1\n# o\n");
    w("2026-09-03-2300-opus-5-a.rn", "Claude Opus 5", "{<he said ^quote(sarthak) ^opus5 RN007>}\n{<record: agent-log-close\n^x>}\n");
    w("2026-09-03-2300-opus-5-b.rn", "Claude Opus 5");
    w("2026-09-03-2300-sonnet-5-c.rn", "Claude Sonnet 5");
    w("2026-09-04-0100-opus-5-d.rn", "Claude Opus 5 (`claude-opus-5[1m]`)");
    w("2026-09-06-0100-fable-5-1-e.rn", "Claude Fable 5.1");
    w("README.rn", "none");
    const rows = deriveAll(dir, "2026-09-05", obs);
    expect(rows[0]!["close-record-present"]).toBe("yes");
    expect(rows[0]!["companion-observation"]).toBe("yes");
    expect(rows[0]!["glued-digit-rag"]).toBe("yes");
    expect(rows[0]!["quotes-tagged"]).toBe("yes");
    expect(rows[0]!["check-diagnostic-cited"]).toBe("yes");
    expect(rows[1]!["close-record-present"]).toBe("no");
    expect(rows[1]!["companion-observation"]).toBe("no");
    expect(rows[1]!["recall-invoked"]).toBe("no");
    expect(rows.map((r) => r.id)).toEqual([
      "2026-09-03-2300-opus-5-a",
      "2026-09-03-2300-opus-5-b",
      "2026-09-03-2300-sonnet-5-c",
      "2026-09-04-0100-opus-5-d",
      "2026-09-06-0100-fable-5-1-e",
    ]);
    expect(rows[0]!["cohort-size"]).toBe(3);
    expect(rows[0]!["cohort-band"]).toBe("small");
    expect(rows[0]!["gap-band"]).toBe("first");
    expect(rows[1]!["gap-band"]).toBe("under-hour");
    expect(rows[3]!["gap-band"]).toBe("under-day");
    expect(rows[3]!["context-class"]).toBe("1m");
    expect(rows[4]!["gap-band"]).toBe("over-day");
    expect(rows[4]!["days-since-split"]).toBe(1);
    expect(rows[0]!["days-since-split"]).toBe(-2);
    const rendered = renderDerived(rows, "now");
    const recs = parseRecords(rendered).filter((r) => r.kind === "derived");
    expect(recs).toHaveLength(5);
    expect(recs[3]!.fields["hour-band"]).toBe("night");
  });
});
