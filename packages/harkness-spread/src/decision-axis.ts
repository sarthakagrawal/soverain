/**
 * {<C1, `decisionAxis`: a weighted Hamming distance over named axes, returning
 * the weighted fraction of axes on which two versions DISAGREE. First of the
 * three channels in honesty, because every unit of the number is attributable to
 * a named axis — so the axis set, the weights, and one version's coordinate on
 * one axis are each separately contestable by a reader who is not the measure's
 * author. ^module ^channel(decision-axis) ^contestable>}
 *
 * {<PORTED, not invented. The formula, the nine axes and the weights come from
 * `products/shell-vibes/src/decision-distance.ts` at the tag
 * `archive/codex-shell-vibes-propose-review-schelling`, where they have never
 * been on main. Two things are added: the pair is generalized to N versions by
 * taking every unordered pair and reporting the MINIMUM plus a per-axis table,
 * and the arithmetic is exact — numerator and denominator are integer weights,
 * so nothing here is decided by a float. ^origin ^port ^extension>}
 *
 * {<The verdict is taken on the number the report PUBLISHES: the exact ratio
 * rounded to nine decimals, still as a rational. Both steps are exact, and the
 * gain is that `met` can never disagree with the `minimum` a reader sees — a seam
 * that existed until a consistency suite found it. ^verdict-on-the-published-number>}
 *
 * {<`textualJaccardDistance` is ported with it and ranks NOTHING. In the archive
 * it sat beside the decision distance and never fed a score; that subordination
 * is preserved deliberately, because prose distance is the exact quantity his own
 * commissioned research found a model can game with style. It is exported for
 * inspection and a test asserts that two versions with identical coordinates and
 * wildly different prose measure zero. ^subordination ^jaccard ^ranks-nothing>}
 */
import type { ChannelReport, MethodIdentity, PairDistance } from "@soverain/harkness-protocol/spread";
import { DEFAULT_FLOOR, channelMet, minimumDistance, pairIndices } from "@soverain/harkness-protocol/spread";
import { methodIdentity } from "./identity.js";
import {
  compareRational,
  floorAsRational,
  meetsFloor,
  quantize,
  rational,
  toDecimalString,
  toFloat,
  type Rational,
} from "./rational.js";

/** {<The nine axes, in the archive's order, which is the order the per-axis table is reported in. ^constant ^axes>} */
export const DECISION_AXES = [
  "scope",
  "authority",
  "architecture",
  "privacy",
  "data",
  "cost",
  "risk",
  "workflow",
  "outcome",
] as const;
export type DecisionAxis = (typeof DECISION_AXES)[number];

/** {<The archive's weights, byte for byte: authority, privacy and risk carry five; cost and workflow carry two. ^constant ^weights ^contestable>} */
export const DECISION_WEIGHTS: Readonly<Record<DecisionAxis, number>> = Object.freeze({
  scope: 3,
  authority: 5,
  architecture: 3,
  privacy: 5,
  data: 3,
  cost: 2,
  risk: 5,
  workflow: 2,
  outcome: 3,
});

export type DecisionVector = Readonly<Record<DecisionAxis, string>>;

/** {<A version's coordinates, or the fact that it has none — which is a failed run, not an absence. ^input>} */
export interface VersionDecisionVector {
  readonly label: string;
  readonly vector: DecisionVector | null;
}

export interface AxisDisagreement {
  readonly axis: DecisionAxis;
  readonly weight: number;
  /** {<How many pairs disagreed on this axis, of how many pairs compared. ^field>} */
  readonly pairsDisagreeing: number;
  readonly pairsCompared: number;
}

export interface DecisionAxisPair extends PairDistance {
  /** {<The exact value the published `distance` was rounded from, and what the floor was compared against. ^field ^exact>} */
  readonly exact: Rational;
  readonly disagreeing: readonly DecisionAxis[];
}

export interface DecisionAxisResult {
  readonly report: ChannelReport;
  readonly pairs: readonly DecisionAxisPair[];
  readonly axisTable: readonly AxisDisagreement[];
  /** {<Axes on which EVERY version holds the same coordinate — the agreement half of the vector. ^field ^agreement>} */
  readonly unanimousAxes: readonly DecisionAxis[];
}

export interface DecisionAxisOptions {
  readonly floor?: number;
  /**
   * {<The floor as an exact rational, for a caller whose bound is a ratio rather
   * than a decimal. A float floor is itself only the nearest dyadic to what the
   * caller meant — 5/31 has no float — so a caller who needs the boundary case
   * decided their way states it exactly. `floor` is still what the report
   * publishes. ^option ^exact-floor>}
   */
  readonly floorExact?: Rational;
  /** {<Decimal places the published float is quantized to. The exact value decides the verdict. ^option>} */
  readonly digits?: number;
}

const DIGITS = 9;
const VERSION = "decisionAxis/1";

/** {<The stamp for this channel, digesting the axis set, the weights and the normalization rule. ^function ^method-identity>} */
export function decisionAxisIdentity(): MethodIdentity {
  return methodIdentity({
    channel: "decisionAxis",
    version: VERSION,
    algorithm:
      "weighted Hamming over named axes: sum of weights of disagreeing axes over the sum of all weights, compared case-insensitively on trimmed values, in exact rationals",
    parameters: {
      axes: [...DECISION_AXES],
      weights: { ...DECISION_WEIGHTS },
      comparison: "trim then toLocaleLowerCase('en-US')",
      digits: DIGITS,
      origin: "archive/codex-shell-vibes-propose-review-schelling:products/shell-vibes/src/decision-distance.ts",
    },
  });
}

function normalize(value: string): string {
  return value.trim().toLocaleLowerCase("en-US");
}

/**
 * {<The archive's formula, exactly, in exact arithmetic: the weighted fraction of
 * axes on which the two vectors disagree. An empty axis set would give zero over
 * zero, which the archive returned as 0 and which is impossible here because
 * `DECISION_AXES` is a frozen nine. ^function ^ported>}
 */
export function decisionDistanceExact(
  left: DecisionVector,
  right: DecisionVector,
): { readonly distance: Rational; readonly disagreeing: readonly DecisionAxis[] } {
  let numerator = 0;
  let denominator = 0;
  const disagreeing: DecisionAxis[] = [];
  for (const axis of DECISION_AXES) {
    const weight = DECISION_WEIGHTS[axis];
    denominator += weight;
    if (normalize(left[axis]) !== normalize(right[axis])) {
      numerator += weight;
      disagreeing.push(axis);
    }
  }
  return { distance: rational(numerator, denominator), disagreeing };
}

/**
 * {<Token Jaccard over prose, ported from the archive and deliberately
 * subordinate: it appears in no distance, no minimum and no verdict. A caller may
 * read it; nothing here ranks by it. ^function ^ranks-nothing>}
 */
export function textualJaccardDistance(left: string, right: string): number {
  const a = new Set(left.toLocaleLowerCase("en-US").match(/[a-z0-9]+/g) ?? []);
  const b = new Set(right.toLocaleLowerCase("en-US").match(/[a-z0-9]+/g) ?? []);
  const union = new Set([...a, ...b]);
  if (union.size === 0) return 0;
  let intersection = 0;
  for (const token of a) if (b.has(token)) intersection += 1;
  return 1 - intersection / union.size;
}

/** {<The exact minimum over pairs. Not the mean, not the maximum — the binding constraint. ^function ^minimum-not-mean>} */
function leastExact(pairs: readonly DecisionAxisPair[]): Rational | null {
  let least: Rational | null = null;
  for (const pair of pairs) {
    if (least === null || compareRational(pair.exact, least) < 0) least = pair.exact;
  }
  return least;
}

function witnessesFor(
  left: VersionDecisionVector,
  right: VersionDecisionVector,
  disagreeing: readonly DecisionAxis[],
  distance: Rational,
): readonly string[] {
  const vectorA = left.vector;
  const vectorB = right.vector;
  const out: string[] = [];
  const totalWeight = DECISION_AXES.reduce((sum, axis) => sum + DECISION_WEIGHTS[axis], 0);
  out.push(
    `basis: ${String(DECISION_AXES.length)} axes, total weight ${String(totalWeight)}, disagreeing weight ${String(
      disagreeing.reduce((sum, axis) => sum + DECISION_WEIGHTS[axis], 0),
    )}, exact ${distance.numerator.toString()}/${distance.denominator.toString()} = ${toDecimalString(distance, DIGITS)}`,
  );
  for (const axis of disagreeing) {
    const a = vectorA === null ? "" : vectorA[axis];
    const b = vectorB === null ? "" : vectorB[axis];
    out.push(`axis ${axis} (weight ${String(DECISION_WEIGHTS[axis])}): ${left.label}="${a}" vs ${right.label}="${b}"`);
  }
  if (disagreeing.length === 0) {
    out.push(`no axis disagreed: ${left.label} and ${right.label} hold identical coordinates on all nine axes`);
  }
  return out;
}

/**
 * {<The channel. Every unordered pair, the minimum over them as the headline, a
 * per-axis table beside it, and the floor met only when a minimum was actually
 * computed and clears the floor exactly. A version with no decision vector makes
 * the channel `uncomputable` and `met: false` — it SHOULD have been computed and
 * was not, and a check that cannot be computed is false rather than skipped.
 * ^function ^channel ^fail-closed>}
 */
export function decisionAxisChannel(
  versions: readonly VersionDecisionVector[],
  options: DecisionAxisOptions = {},
): DecisionAxisResult {
  const floor = options.floor ?? DEFAULT_FLOOR;
  const digits = options.digits ?? DIGITS;
  const method = decisionAxisIdentity();
  const floorExact = options.floorExact ?? floorAsRational(floor);
  const missing = versions.filter((version) => version.vector === null);

  if (missing.length > 0) {
    const base = {
      method,
      availability: "uncomputable" as const,
      pairs: [] as readonly PairDistance[],
      minimum: null,
      floor,
      note: `no decision vector for ${missing.map((version) => version.label).join(", ")} — a check that cannot be computed is false, not skipped`,
    };
    return {
      report: { ...base, met: channelMet(base) },
      pairs: [],
      axisTable: [],
      unanimousAxes: [],
    };
  }

  const pairs: DecisionAxisPair[] = [];
  const disagreementCount = new Map<DecisionAxis, number>(DECISION_AXES.map((axis) => [axis, 0]));
  for (const [a, b] of pairIndices(versions.length)) {
    const left = versions[a]!;
    const right = versions[b]!;
    const { distance, disagreeing } = decisionDistanceExact(left.vector!, right.vector!);
    const published = quantize(distance, digits);
    for (const axis of disagreeing) disagreementCount.set(axis, (disagreementCount.get(axis) ?? 0) + 1);
    pairs.push({
      a,
      b,
      distance: toFloat(published),
      exact: distance,
      disagreeing,
      witnesses: witnessesFor(left, right, disagreeing, distance),
    });
  }

  const pairCount = pairs.length;
  const axisTable: readonly AxisDisagreement[] = DECISION_AXES.map((axis) => ({
    axis,
    weight: DECISION_WEIGHTS[axis],
    pairsDisagreeing: disagreementCount.get(axis) ?? 0,
    pairsCompared: pairCount,
  }));
  const unanimousAxes = pairCount === 0 ? [] : axisTable.filter((row) => row.pairsDisagreeing === 0).map((row) => row.axis);

  const minimumPublished = minimumDistance(pairs);
  const minimumExact = leastExact(pairs);
  const note =
    minimumExact === null
      ? undefined
      : `minimum over ${String(pairCount)} pair${pairCount === 1 ? "" : "s"}, never the mean; exact ${minimumExact.numerator.toString()}/${minimumExact.denominator.toString()}; every unit of it is attributable to a named axis`;
  const base = {
    method,
    availability: "computed" as const,
    pairs: pairs as readonly PairDistance[],
    minimum: minimumPublished,
    floor,
    ...(note === undefined ? {} : { note }),
  };
  // The verdict is taken on the number the report PUBLISHES, not on the
  // unrounded value behind it. Both are exact — `quantize` rounds a rational to
  // a rational — so nothing here is decided by a float; what this buys is that
  // `met` can never disagree with `minimum`, which a reader can check.
  const met = minimumExact === null ? null : meetsFloor(quantize(minimumExact, digits), floorExact);
  return {
    report: { ...base, met: pairCount === 0 ? channelMet(base) : met },
    pairs,
    axisTable,
    unanimousAxes,
  };
}
