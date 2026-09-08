import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";

import { checkValue, lintProgram, lintRecords, loadFieldSpecs } from "./lint.ts";
import { parseRecords } from "./records.ts";

const REPO = resolve(import.meta.dir, "..", "..", "..");
const SCHEMA = join(REPO, "research", "stack-sprints", "schema.rn");

describe("the schema is the linter", () => {
  test("field specs load from schema.rn and cover every record kind the program writes", () => {
    const specs = loadFieldSpecs(readFileSync(SCHEMA, "utf8"), SCHEMA);
    expect(specs.length).toBeGreaterThanOrEqual(30);
    for (const kind of ["sprint", "reading", "commission", "result", "ratchet-candidate"]) expect(specs.some((s) => s.kind === kind)).toBe(true);
    expect(specs.find((s) => s.kind === "reading" && s.field === "inputs-digest")!.values).toBe("sha256");
    expect(specs.find((s) => s.kind === "sprint" && s.field === "direction")!.values).toBe("lower | higher");
    // the schema-close count is a claim the file makes about itself
    const claimed = /field-specs:\s*(\d+)/.exec(readFileSync(SCHEMA, "utf8"))![1];
    expect(String(specs.length)).toBe(claimed);
  });

  test("a violating record is caught field by field, and a spine-specific reading field is allowed if kebab", () => {
    const specs = loadFieldSpecs(readFileSync(SCHEMA, "utf8"));
    const bad = parseRecords("{<record: sprint\nnoun: Bad\nspine: x\ntissue: y\nmetric: m\nunit: u\ndirection: sideways\nbar: 0\ncadence: daily\nexample: e\nstatus: live\nextra: 1\n^sprint>}");
    const issues = lintRecords(bad, specs, REPO);
    expect(issues.map((i) => `${i.field}: ${i.message}`)).toEqual(
      expect.arrayContaining([
        "timeout-ms: missing required field",
        'noun: "Bad" is not a compound noun',
        'direction: "sideways" not in {lower | higher}',
        "extra: unknown field; append a field-spec to schema.rn",
      ]),
    );
    const reading = parseRecords(
      "{<record: reading\nsprint: probe\nat: 2026-09-08T18:00:00Z\nmetric: m\nvalue: 1.5\nunit: u\ndirection: lower\ninputs-digest: " +
        "a".repeat(64) +
        "\nmy-field: 3\nBadField: 4\nevidence: measured\n^reading>}",
    );
    const rIssues = lintRecords(reading, specs, REPO);
    expect(rIssues.map((i) => i.field)).toEqual(["BadField"]);
  });

  test("value shapes", () => {
    expect(checkValue("2026-09-08T18:00:00Z", "iso-time", REPO)).toBeNull();
    expect(checkValue("2026-09-08 18:00", "iso-time", REPO)).not.toBeNull();
    expect(checkValue("12", "int", REPO)).toBeNull();
    expect(checkValue("-1", "int", REPO)).not.toBeNull();
    expect(checkValue("1e3", "num", REPO)).toBeNull();
    expect(checkValue("n/a", "num", REPO)).not.toBeNull();
    expect(checkValue("research/stack-sprints/schema.rn", "path", REPO)).toBeNull();
    expect(checkValue("nope/nothing.rn", "path", REPO)).not.toBeNull();
    expect(checkValue("b".repeat(64), "sha256", REPO)).toBeNull();
  });

  test("the program's own records lint clean", () => {
    const { issues, records, specs } = lintProgram(REPO);
    expect(specs).toBeGreaterThanOrEqual(30);
    expect(records).toBeGreaterThanOrEqual(8);
    expect(issues).toEqual([]);
  });
});
