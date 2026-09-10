import { readFileSync } from "node:fs";

export const DEFAULT_MINIMUM_RUNS = 3;

export type ComprehensionGateResult =
  | {
      readonly ok: true;
      readonly accepted: true;
      readonly record: string;
      readonly runs: number;
      readonly minimumRuns: number;
      readonly reason: string;
    }
  | {
      readonly ok: false;
      readonly accepted: false;
      readonly record: string;
      readonly runs: number | null;
      readonly minimumRuns: number;
      readonly reason: string;
    };

function minimum(value: number): number {
  if (!Number.isSafeInteger(value) || value < 1) throw new RangeError("minimum runs must be a positive integer");
  return value;
}

function object(value: unknown): Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    throw new TypeError("comprehension record must be a JSON object");
  }
  return value as Record<string, unknown>;
}

export function checkComprehensionRecordValue(
  record: unknown,
  recordPath: string,
  minimumRuns = DEFAULT_MINIMUM_RUNS,
): ComprehensionGateResult {
  const floor = minimum(minimumRuns);
  const parsed = object(record);
  const runs = typeof parsed["runs"] === "number" && Number.isSafeInteger(parsed["runs"])
    ? parsed["runs"]
    : null;
  if (runs === null) {
    return {
      ok: false,
      accepted: false,
      record: recordPath,
      runs: null,
      minimumRuns: floor,
      reason: "record does not carry an integer runs field",
    };
  }
  if (runs < floor) {
    return {
      ok: false,
      accepted: false,
      record: recordPath,
      runs,
      minimumRuns: floor,
      reason: `runs ${runs} is below the minimum ${floor}`,
    };
  }
  return {
    ok: true,
    accepted: true,
    record: recordPath,
    runs,
    minimumRuns: floor,
    reason: `runs ${runs} meets the minimum ${floor}`,
  };
}

export function checkComprehensionRecord(
  recordPath: string,
  minimumRuns = DEFAULT_MINIMUM_RUNS,
): ComprehensionGateResult {
  const source = readFileSync(recordPath, "utf8");
  return checkComprehensionRecordValue(JSON.parse(source) as unknown, recordPath, minimumRuns);
}
