/**
 * {<Heat is the one dial a harkness user turns, and this module is the whole of
 * what a client is permitted to know about it: the name, and how many
 * independent versions that name buys. ^module ^heat ^wire-contract>}
 *
 * {<What heat ALSO expands into — spread pressure, which divergence seed goes to
 * which version, how deep the bar runs, how many rounds, which tier referees
 * and which judges, the spend caps — is the schedule, and the schedule is
 * proprietary and lives conductor-side. It is deliberately absent from this
 * file rather than merely unexported. ^boundary ^proprietary ^origin(d1)>}
 *
 * {<He named the reason the dial is not called temperature: temperature is a
 * mechanical condition and heat is how it feels. Nothing here reaches a
 * decoding parameter. ^rationale ^quote(sarthak) ^source(prompt-2026-09-12-1345)>}
 */
import { type } from "arktype";

/** {<The visible ladder, coldest first. ^ladder ^user-facing>} */
export const HEAT_NAMES = ["cold", "cool", "warm", "hot", "searing"] as const;

export type HeatName = (typeof HEAT_NAMES)[number];

/**
 * {<Version counts per rung. Cold is one version and therefore no dialectic at
 * all: one careful build cleared by the deterministic gate. ^ladder ^counts>}
 *
 * {<The gap between rungs widens because the marginal value of one more
 * independent version falls as the versions accumulate, so a rung that adds one
 * arm at the cold end must add three at the hot end to feel like a step.
 * ^ladder ^rationale ^judgment(confidence[0.7])>}
 */
export const HEAT_VERSIONS: Readonly<Record<HeatName, number>> = Object.freeze({
  cold: 1,
  cool: 2,
  warm: 3,
  hot: 5,
  searing: 8,
});

/** {<The highest rung whose machinery is native today; see ADR-0055 on phasing. ^ladder ^phasing>} */
export const HEAT_SHIPPING_CEILING: HeatName = "warm";

export const MIN_VERSIONS = 1;
export const MAX_VERSIONS = 8;

export interface Heat {
  /** {<The rung named, or the nearest rung at or below an explicit count. ^field>} */
  readonly name: HeatName;
  /** {<How many independent versions this run builds. ^field ^the-only-number>} */
  readonly versions: number;
  /** {<True when the count came from an explicit override rather than a rung. ^field ^provenance>} */
  readonly explicit: boolean;
}

export const HeatWire = type({
  name: "'cold' | 'cool' | 'warm' | 'hot' | 'searing'",
  versions: "1 <= number % 1 <= 8",
  explicit: "boolean",
});

export type HeatIssueCode =
  /** {<An unknown rung name. ^code>} */
  | "HP001"
  /** {<A version count outside one through eight. ^code>} */
  | "HP002"
  /** {<A version count that is not an integer. ^code>} */
  | "HP003";

export interface HeatIssue {
  readonly code: HeatIssueCode;
  readonly message: string;
}

export type HeatOutcome =
  | { readonly ok: true; readonly heat: Heat }
  | { readonly ok: false; readonly issue: HeatIssue };

export function isHeatName(value: string): value is HeatName {
  return (HEAT_NAMES as readonly string[]).includes(value);
}

/** {<A rung by name. Total over HeatName, so it cannot fail. ^function>} */
export function heatByName(name: HeatName): Heat {
  return { name, versions: HEAT_VERSIONS[name], explicit: false };
}

/**
 * {<A count, labelled with the nearest rung AT OR BELOW it, so that a run at
 * four versions reports as warm rather than as hot — a label must never
 * overstate what was bought. ^function ^never-overstate>}
 */
export function heatByVersions(versions: number): HeatOutcome {
  if (!Number.isInteger(versions)) {
    return { ok: false, issue: { code: "HP003", message: `versions must be an integer, got ${versions}` } };
  }
  if (versions < MIN_VERSIONS || versions > MAX_VERSIONS) {
    return {
      ok: false,
      issue: { code: "HP002", message: `versions must be between ${MIN_VERSIONS} and ${MAX_VERSIONS}, got ${versions}` },
    };
  }
  let name: HeatName = "cold";
  for (const candidate of HEAT_NAMES) {
    if (HEAT_VERSIONS[candidate] <= versions) name = candidate;
  }
  return { ok: true, heat: { name, versions, explicit: true } };
}

/**
 * {<One entry point for a command line: a rung name, or a bare integer for the
 * expert override he asked to keep available. ^function ^cli-seam>}
 */
export function parseHeat(input: string): HeatOutcome {
  const trimmed = input.trim().toLowerCase();
  if (isHeatName(trimmed)) return { ok: true, heat: heatByName(trimmed) };
  if (/^[0-9]+$/.test(trimmed)) return heatByVersions(Number.parseInt(trimmed, 10));
  return {
    ok: false,
    issue: {
      code: "HP001",
      message: `unknown heat '${input}'; expected one of ${HEAT_NAMES.join(", ")} or an integer ${MIN_VERSIONS}-${MAX_VERSIONS}`,
    },
  };
}
