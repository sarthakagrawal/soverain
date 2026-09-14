import type { Direction, Reading } from "./evidence.ts";

/**
 * {<Readings are compared only against their own ledger, latest against the one before.
 * `improved` is null for a single reading — a first measurement has no direction, and a
 * zero delta printed as "no change" would be a claim the ledger cannot make. ^contract ^honesty>}
 */
export interface Delta {
  latest: Reading;
  previous: Reading | null;
  delta: number | null;
  improved: boolean | null;
  /** Both readings were taken over the same inputs digest, so any delta is measurement noise. */
  sameInputs: boolean | null;
}

export function latestDelta(readings: ReadonlyArray<Reading>): Delta | null {
  if (readings.length === 0) return null;
  const latest = readings[readings.length - 1]!;
  const previous = readings.length >= 2 ? readings[readings.length - 2]! : null;
  if (previous === null || !Number.isFinite(latest.value) || !Number.isFinite(previous.value)) {
    return { latest, previous, delta: null, improved: null, sameInputs: previous === null ? null : previous.inputsDigest === latest.inputsDigest };
  }
  const delta = latest.value - previous.value;
  const improved = delta === 0 ? null : latest.direction === "lower" ? delta < 0 : delta > 0;
  return { latest, previous, delta, improved, sameInputs: previous.inputsDigest === latest.inputsDigest };
}

export type BarStatus = "no-bar" | "clear" | "crossed";

/** A reading crosses its bar when it is on the wrong side of it, inclusive of the bar for a "lower" metric with bar 0. */
export function barStatus(value: number, bar: number | null, direction: Direction): BarStatus {
  if (bar === null || !Number.isFinite(value)) return "no-bar";
  if (direction === "lower") return value > bar ? "crossed" : "clear";
  return value < bar ? "crossed" : "clear";
}

export function fmtDelta(d: Delta): string {
  if (d.delta === null) return d.previous === null ? "first reading" : "n/a";
  const sign = d.delta > 0 ? "+" : "";
  const word = d.improved === null ? "unchanged" : d.improved ? "improved" : "worsened";
  return `${sign}${Number.isInteger(d.delta) ? d.delta : d.delta.toFixed(3)} (${word}${d.sameInputs ? ", same inputs" : ""})`;
}
