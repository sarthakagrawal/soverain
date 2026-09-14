/**
 * {<How far apart the independent versions actually came out. Three channels,
 * each separately contestable, reported as a vector and never fused into one
 * number by a weighted sum of incommensurable units. ^module ^spread>}
 *
 * {<The headline is the MINIMUM over pairs, because the minimum is the binding
 * constraint: a mean lets one wild version disguise a cluster of near-identical
 * ones. ^headline ^minimum-not-mean>}
 *
 * {<The floor is a lower bound and not a target. His own commissioned research
 * concluded that the objective is not maximum disagreement but maximum expected
 * decision-changing information per unit of burden and risk, and a plan of
 * 2026-09-03 already wrote the discipline: report a result that clears the
 * bound and request a separate human decision rather than silently lowering it.
 * Nothing here maximizes. ^floor ^not-a-target ^origin(d8)>}
 */
import { type } from "arktype";

/**
 * {<decisionAxis is a weighted Hamming distance over named axes, so every unit
 * is attributable to an axis a reader can contest. ragBag is over the renown
 * annotations, byte-exact and free. behavioural is differential testing, and it
 * is the only channel a model cannot game by style, renaming or annotation.
 * ^channels>}
 */
export const CHANNELS = ["decisionAxis", "ragBag", "behavioural"] as const;
export type Channel = (typeof CHANNELS)[number];
export const ChannelWire = type("'decisionAxis' | 'ragBag' | 'behavioural'");

/**
 * {<Wherever a measure lands it is an adapter, stamped with its method
 * identity, so a number from one version of a method is never silently compared
 * with a number from another. ^method-identity ^stamped>}
 */
export interface MethodIdentity {
  readonly channel: Channel;
  readonly version: string;
  readonly digest: string;
}

export const MethodIdentityWire = type({
  channel: ChannelWire,
  version: "string > 0",
  digest: /^[0-9a-f]{64}$/,
});

/**
 * {<One pair's distance, with its witnesses. A witness is a pointer at the
 * thing that made the number move — a differing axis, a rag present in one
 * corpus and absent in the other, a test that disagrees. A distance with no
 * witnesses is exactly the unfalsifiable scalar this corpus indicts.
 * ^pair ^witnesses ^falsifiable>}
 */
export interface PairDistance {
  readonly a: number;
  readonly b: number;
  readonly distance: number;
  readonly witnesses: readonly string[];
}

export const PairDistanceWire = type({
  a: "number % 1 >= 0",
  b: "number % 1 >= 0",
  distance: "0 <= number <= 1",
  witnesses: "string[]",
});

/**
 * {<computed means the channel produced a number. notApplicable means the
 * instrument does not exist for this task — a project with no tests has no
 * behavioural distance, and that is an absence rather than a failure.
 * uncomputable means the channel should have produced a number and did not,
 * which is a failed run: a check that cannot be computed is false, not
 * skipped. ^availability ^fail-closed>}
 */
export const AVAILABILITIES = ["computed", "notApplicable", "uncomputable"] as const;
export type Availability = (typeof AVAILABILITIES)[number];
export const AvailabilityWire = type("'computed' | 'notApplicable' | 'uncomputable'");

export interface ChannelReport {
  readonly method: MethodIdentity;
  readonly availability: Availability;
  readonly pairs: readonly PairDistance[];
  /** {<The headline for this channel: the minimum over pairs, or null when there are none. ^field ^minimum>} */
  readonly minimum: number | null;
  readonly floor: number;
  /** {<Null when there was nothing to meet, not true. ^field ^never-vacuous>} */
  readonly met: boolean | null;
  readonly note?: string;
}

/** {<The bound the 2026-09-03 contract named. A lower bound, not a target. ^constant ^floor>} */
export const DEFAULT_FLOOR = 0.1;

export interface SpreadReport {
  readonly runId: string;
  readonly versions: number;
  readonly channels: Readonly<Record<Channel, ChannelReport>>;
  /** {<Null when one version was built, because one version has no spread to have. ^field ^never-vacuous>} */
  readonly met: boolean | null;
  /**
   * {<Where the versions AGREED. The engine's own synthesis prompt calls
   * agreement across a wall the strongest evidence the method produces, and no
   * verb there scores it. Divergence says where to look; agreement says where
   * not to. ^field ^agreement ^product-feature>}
   */
  readonly agreements: readonly string[];
}

/** {<The headline rule, in one function so one mutation test covers it. ^function ^minimum-not-mean>} */
export function minimumDistance(pairs: readonly PairDistance[]): number | null {
  if (pairs.length === 0) return null;
  let least = Number.POSITIVE_INFINITY;
  for (const pair of pairs) {
    if (pair.distance < least) least = pair.distance;
  }
  return least;
}

/** {<Every unordered pair of version indices, which is what the channels measure over. ^function>} */
export function pairIndices(versions: number): readonly (readonly [number, number])[] {
  const out: (readonly [number, number])[] = [];
  for (let a = 0; a < versions; a += 1) {
    for (let b = a + 1; b < versions; b += 1) out.push([a, b]);
  }
  return out;
}

/**
 * {<A channel meets its floor only when it actually computed a minimum and that
 * minimum is at or above the floor. Absence is never satisfaction.
 * ^function ^fail-closed>}
 */
export function channelMet(report: Omit<ChannelReport, "met">): boolean | null {
  if (report.availability === "notApplicable") return null;
  if (report.availability === "uncomputable") return false;
  if (report.minimum === null) return null;
  return report.minimum >= report.floor;
}

/**
 * {<The run meets its floor when every channel that produced a number met its
 * own floor and no channel that should have produced one failed to. A single
 * version reports null rather than true, because there is nothing there to have
 * met. ^function ^fail-closed ^never-vacuous>}
 */
export function spreadMet(versions: number, channels: Readonly<Record<Channel, ChannelReport>>): boolean | null {
  if (versions < 2) return null;
  let sawOne = false;
  for (const channel of CHANNELS) {
    const report = channels[channel];
    if (report.availability === "uncomputable") return false;
    if (report.met === false) return false;
    if (report.met === true) sawOne = true;
  }
  return sawOne ? true : null;
}
