import { describe, expect, test } from "bun:test";
import { duplicateRecordDiagnostics, recordsFromText } from "../src/core/records.ts";
import { RECORD } from "./contract-fixtures.ts";

describe("design-question records", () => {
  test("canonical record is read", () => {
    const result = recordsFromText(RECORD, "queue.rn");
    expect(result.diagnostics).toEqual([]);
    expect(result.records[0]?.id).toBe("choose-cache");
  });
  test("inline record in the middle of a document is read", () => {
    expect(recordsFromText(`before\n\n${RECORD}\n\nafter`, "inline.rn").records[0]?.startLine).toBe(3);
  });
  test("two records per file retain document order", () => {
    const second = RECORD.replaceAll("choose-cache", "choose-index");
    expect(recordsFromText(`${RECORD}\n\n${second}`, "two.rn").records.map((record) => record.id)).toEqual(["choose-cache", "choose-index"]);
  });
  test("missing id produces invalid-record", () => {
    expect(recordsFromText(RECORD.replace("id: choose-cache\n", ""), "bad.rn").diagnostics[0]?.class).toBe("invalid-record");
  });
  test("unknown kind produces invalid-record", () => {
    expect(recordsFromText(RECORD.replace("kind: question", "kind: MALFORMED"), "bad.rn").diagnostics[0]?.class).toBe("invalid-record");
  });
  test("duplicate id across homes is flagged on both", () => {
    const a = recordsFromText(RECORD, "workspace.rn").records[0]!;
    const b = recordsFromText(RECORD, "project.rn").records[0]!;
    const diagnostics = duplicateRecordDiagnostics([a, b]);
    expect(diagnostics).toHaveLength(2);
    expect(diagnostics.every((diagnostic) => diagnostic.class === "duplicate-record")).toBe(true);
  });
  test("options none is kept", () => {
    const record = recordsFromText(RECORD.replace(/options:.*\n/, "options: none — free prose\n"), "free.rn").records[0];
    expect(record?.options).toBe("none — free prose");
  });
  test("span is exactly the record bytes", () => {
    const text = `α\n${RECORD}\nω`;
    const record = recordsFromText(text, "span.rn").records[0]!;
    expect(Buffer.from(text).subarray(record.startByte, record.endByte).toString()).toBe(RECORD);
  });
  test("design-question rag without record line is ignored", () => {
    expect(recordsFromText("{<Not a record. ^design-question>}", "ignored.rn").records).toEqual([]);
  });
  test("record line must be the first non-blank line", () => {
    const misplaced = RECORD.replace("{<record: design-question", "{<preface\n\nrecord: design-question");
    expect(recordsFromText(misplaced, "misplaced.rn").records).toEqual([]);
  });
  test("line number is one-based", () => {
    expect(recordsFromText(`one\ntwo\n${RECORD}`, "line.rn").records[0]?.startLine).toBe(3);
  });
});
