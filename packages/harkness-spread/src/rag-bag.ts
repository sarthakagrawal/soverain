/**
 * {<C2, `ragBag`: divergence over the renown annotations. WIRED, not written.
 * `@soverain/renown-embed` already ships the dual-channel similarity engine this
 * needs — the `bag` channel over a sequence's rag multiset under omega
 * (`bagWeights`), a frozen `renown-embed/1` manifest, a byte-pinned char-n-gram
 * embedder (`charNgramVector`) and a content-addressed cache. This module calls
 * that surface and adds nothing to it. ^module ^channel(rag-bag) ^wired>}
 *
 * {<THE SIGN IS INVERTED relative to the loop this is modelled on.
 * `packages/renown-embed/src/similar.ts` near line 766 runs the identical
 * all-pairs loop — `1 - cosine` over every unordered pair with an epsilon — and
 * keeps the pairs whose distance is at or BELOW the epsilon, because
 * `near-atoms` hunts rag names that are too CLOSE and might be duplicates. An
 * N-way divergence objective wants the opposite tail: pairs at or ABOVE a floor.
 * The loop is the same; the comparison is reversed. `renown-embed` is not edited
 * to say so. ^sign-inversion ^origin(renown-embed-similar) ^stated>}
 *
 * {<This channel is a FLOOR ON DIVERGENCE, not a measure of it, and the report
 * says so in its note. Two versions can differ deeply — different architecture,
 * different behaviour, opposite calls on every decision axis — and still carry
 * near-identical rag multisets, because the annotation vocabulary describes HOW a
 * document argues rather than WHAT it decides. A high rag-bag distance is
 * therefore strong evidence of divergence and a low one is weak evidence of
 * agreement. Its compensating virtue is that it is by far the cheapest of the
 * three: no model call, byte-exact, cached. ^floor-not-measure ^cheapest ^asymmetric-evidence>}
 *
 * {<Where the float lives. `charNgramVector` and `cosine` accumulate in float64,
 * so this is the one channel whose raw number is not exact. It is deterministic —
 * the spec pins the embedder byte for byte, and the accumulation order here is
 * fixed by the sorted atom order — and it is converted LOSSLESSLY to a rational
 * and then quantized to nine decimals, so the floor comparison and everything
 * downstream of it are exact. What the float can still move is the ninth decimal
 * on a platform whose libm rounds a square root differently; what it cannot move
 * is a verdict taken on the quantized value. ^float ^where-and-why ^bounded>}
 */
import type { ChannelReport, MethodIdentity, PairDistance } from "@soverain/harkness-protocol/spread";
import { DEFAULT_FLOOR, channelMet, minimumDistance, pairIndices } from "@soverain/harkness-protocol/spread";
import {
  CHAR_NGRAM_MODEL_ID,
  bagWeights,
  charNgramVector,
  cosine,
  parseManifest,
  type EmbedManifest,
  type InheritedPairRow,
} from "@soverain/renown-embed";
import { mergeRegistryLayers, type RegistryEnvironment } from "@soverain/renown-index";
import { methodIdentity } from "./identity.js";
import {
  ZERO,
  compareRational,
  floorAsRational,
  fromFloat,
  meetsFloor,
  quantize,
  rational,
  toDecimalString,
  toFloat,
  type Rational,
} from "./rational.js";

const DIGITS = 9;
const VERSION = "ragBag/1";
const WITNESS_CAP = 12;

/** {<One version's rag multiset in the shape `bagWeights` consumes verbatim, or the fact that it has none. ^input>} */
export interface VersionRagBag {
  readonly label: string;
  readonly pairs: readonly InheritedPairRow[] | null;
}

export interface RagBagPair extends PairDistance {
  /** {<The quantized exact value the floor was compared against. ^field ^exact>} */
  readonly exact: Rational;
  readonly cosine: number;
}

export interface RagBagResult {
  readonly report: ChannelReport;
  readonly pairs: readonly RagBagPair[];
  /** {<Rags carried by EVERY version, which is where the versions agreed. ^field ^agreement>} */
  readonly unanimousRags: readonly string[];
}

export interface RagBagOptions {
  readonly floor?: number;
  readonly floorExact?: Rational;
  readonly digits?: number;
  readonly manifest?: EmbedManifest;
  readonly environment?: RegistryEnvironment;
}

/**
 * {<The default `renown-embed/1` manifest: presence weights, intervals and sets
 * excluded, meta-trees ignored, RRF fusion, the char-n-gram reference model at
 * 256 dimensions. Parsed through `renown-embed`'s own frozen schema rather than
 * hand-built, so a manifest this package would accept and that package would
 * reject cannot exist. ^function ^default-manifest ^frozen>}
 */
export function defaultRagBagManifest(): EmbedManifest {
  const outcome = parseManifest(
    JSON.stringify({
      adapter: "renown-embed/1",
      name: "harkness-spread-ragbag",
      model: { id: CHAR_NGRAM_MODEL_ID, version: "1", dim: 256 },
      atom_text: "verbatim",
      weights: { default: "presence" },
      intervals: "exclude",
      sets: "exclude",
      meta_trees: "ignore",
      fusion: "rrf",
    }),
  );
  if (!outcome.ok) throw new Error(`the default rag-bag manifest does not parse: ${JSON.stringify(outcome.errors)}`);
  return outcome.manifest;
}

/** {<An environment with nothing declared, which is what `presence` weighting needs and all it needs. ^function>} */
export function emptyRegistryEnvironment(): RegistryEnvironment {
  const merged = mergeRegistryLayers([]);
  if (!merged.ok) throw new Error("an empty registry environment does not merge");
  return merged.environment;
}

/** {<The stamp: the manifest, the model, the weighting mode and the registry digest all move the number, so all four are digested. ^function ^method-identity>} */
export function ragBagIdentity(manifest: EmbedManifest, environment: RegistryEnvironment): MethodIdentity {
  return methodIdentity({
    channel: "ragBag",
    version: VERSION,
    algorithm:
      "one minus the cosine of two omega-weighted sums of char-n-gram atom vectors, clamped into the unit interval and quantized; the same all-pairs loop renown-embed's near-atoms runs, with the comparison against the bound reversed",
    parameters: {
      manifest,
      registryDigest: environment.digest,
      digits: DIGITS,
      origin: "packages/renown-embed/src/similar.ts near line 766",
      signRelativeToOrigin: "inverted: near-atoms keeps pairs at or below its epsilon; this floor keeps pairs at or above",
    },
  });
}

/** {<A convenience for callers holding rag names rather than index rows: presence-weighted bare rags, repeats preserved. ^function>} */
export function ragBagFromNames(seqId: string, names: readonly string[]): readonly InheritedPairRow[] {
  return names.map((name, index) => ({
    seq_id: seqId,
    name,
    modifier_kind: null,
    lo: null,
    hi: null,
    lo_open: null,
    hi_open: null,
    set_json: null,
    provenance_occ: `${seqId}#${String(index)}`,
  }));
}

function multiset(pairs: readonly InheritedPairRow[]): ReadonlyMap<string, number> {
  const out = new Map<string, number>();
  for (const row of pairs) out.set(row.name, (out.get(row.name) ?? 0) + 1);
  return out;
}

/**
 * {<Omega, then the embedder, then the sum — the bag channel's vector. Atoms are
 * summed in sorted order so the float accumulation is the same on every run.
 * ^function ^bag-vector ^fixed-order>}
 */
export function bagVector(
  pairs: readonly InheritedPairRow[],
  manifest: EmbedManifest,
  environment: RegistryEnvironment,
): Float64Array {
  const dim = manifest.model.dim;
  const weighted = [...bagWeights(pairs, manifest, environment)].sort((left, right) =>
    left.atom < right.atom ? -1 : left.atom > right.atom ? 1 : left.weight - right.weight,
  );
  const out = new Float64Array(dim);
  for (const { atom, weight } of weighted) {
    const vector = charNgramVector(atom, dim);
    for (let i = 0; i < dim; i += 1) out[i] = out[i]! + weight * vector[i]!;
  }
  return out;
}

function norm(vector: Float64Array): number {
  let sum = 0;
  for (let i = 0; i < vector.length; i += 1) sum += vector[i]! * vector[i]!;
  return Math.sqrt(sum);
}

function capped(lines: readonly string[]): readonly string[] {
  if (lines.length <= WITNESS_CAP) return lines;
  return [...lines.slice(0, WITNESS_CAP), `and ${String(lines.length - WITNESS_CAP)} further rag differences not listed`];
}

function witnessesFor(
  left: VersionRagBag,
  right: VersionRagBag,
  bagA: ReadonlyMap<string, number>,
  bagB: ReadonlyMap<string, number>,
  cosineValue: number,
  distance: Rational,
  clamped: boolean,
): readonly string[] {
  const names = [...new Set([...bagA.keys(), ...bagB.keys()])].sort((x, y) => (x < y ? -1 : x > y ? 1 : 0));
  const differences: string[] = [];
  for (const name of names) {
    const countA = bagA.get(name) ?? 0;
    const countB = bagB.get(name) ?? 0;
    if (countA === countB) continue;
    if (countA === 0) differences.push(`only in ${right.label}: ^${name} ×${String(countB)}`);
    else if (countB === 0) differences.push(`only in ${left.label}: ^${name} ×${String(countA)}`);
    else differences.push(`count differs: ^${name} ${left.label}×${String(countA)} vs ${right.label}×${String(countB)}`);
  }
  const shared = names.filter((name) => (bagA.get(name) ?? 0) > 0 && (bagB.get(name) ?? 0) > 0).length;
  const basis = `basis: ${String(bagA.size)} distinct rags in ${left.label}, ${String(bagB.size)} in ${right.label}, ${String(shared)} shared; cosine ${cosineValue.toFixed(9)}; distance ${toDecimalString(distance, DIGITS)}${clamped ? " (clamped into the unit interval from a negative cosine)" : ""}`;
  if (differences.length === 0) {
    return [basis, `no rag differs: ${left.label} and ${right.label} carry identical rag multisets`];
  }
  return [basis, ...capped(differences)];
}

const FLOOR_NOTE =
  "a FLOOR on divergence and not a measure of it: two versions can differ deeply and still agree on their rags, so a high number is strong evidence of divergence and a low one is weak evidence of agreement";

/**
 * {<The channel. Every version with no rags at all makes the instrument absent —
 * `notApplicable`, `met: null`, because a task with no renown annotations has no
 * rag-bag distance and an absent instrument is not a failure. SOME versions
 * without rags is different and is `uncomputable` with `met: false`: the channel
 * should have measured and could not, and a check that cannot be computed is
 * false rather than skipped. ^function ^channel ^fail-closed>}
 */
export function ragBagChannel(versions: readonly VersionRagBag[], options: RagBagOptions = {}): RagBagResult {
  const floor = options.floor ?? DEFAULT_FLOOR;
  const digits = options.digits ?? DIGITS;
  const manifest = options.manifest ?? defaultRagBagManifest();
  const environment = options.environment ?? emptyRegistryEnvironment();
  const floorExact = options.floorExact ?? floorAsRational(floor);
  const method = ragBagIdentity(manifest, environment);

  const bags = versions.map((version) => (version.pairs === null ? null : multiset(version.pairs)));
  const empty = versions.filter((_, index) => {
    const bag = bags[index];
    return bag === null || bag === undefined || bag.size === 0;
  });

  if (versions.length > 0 && empty.length === versions.length) {
    const base = {
      method,
      availability: "notApplicable" as const,
      pairs: [] as readonly PairDistance[],
      minimum: null,
      floor,
      note: "no version carries any renown annotation, so the rag-bag instrument does not exist for this task — an absent instrument is not a failure",
    };
    return { report: { ...base, met: channelMet(base) }, pairs: [], unanimousRags: [] };
  }

  if (empty.length > 0) {
    const base = {
      method,
      availability: "uncomputable" as const,
      pairs: [] as readonly PairDistance[],
      minimum: null,
      floor,
      note: `no rag annotations for ${empty.map((version) => version.label).join(", ")} while other versions carry them — rag-bag divergence against an unannotated version cannot be computed, and a check that cannot be computed is false, not skipped`,
    };
    return { report: { ...base, met: channelMet(base) }, pairs: [], unanimousRags: [] };
  }

  const vectors = versions.map((version) => bagVector(version.pairs!, manifest, environment));
  const degenerate = versions.filter((_, index) => norm(vectors[index]!) === 0);
  if (degenerate.length > 0) {
    const base = {
      method,
      availability: "uncomputable" as const,
      pairs: [] as readonly PairDistance[],
      minimum: null,
      floor,
      note: `the omega-weighted bag vector is all zeros for ${degenerate.map((version) => version.label).join(", ")}, so no cosine is defined against it`,
    };
    return { report: { ...base, met: channelMet(base) }, pairs: [], unanimousRags: [] };
  }

  const pairs: RagBagPair[] = [];
  for (const [a, b] of pairIndices(versions.length)) {
    const cosineValue = cosine(vectors[a]!, vectors[b]!);
    const raw = quantize(fromFloat(1 - cosineValue), digits);
    const clamped = compareRational(raw, rational(1)) > 0;
    const distance = clamped ? rational(1) : compareRational(raw, ZERO) < 0 ? ZERO : raw;
    pairs.push({
      a,
      b,
      distance: toFloat(distance),
      exact: distance,
      cosine: cosineValue,
      witnesses: witnessesFor(versions[a]!, versions[b]!, bags[a]!, bags[b]!, cosineValue, distance, clamped),
    });
  }

  let minimumExact: Rational | null = null;
  for (const pair of pairs) {
    if (minimumExact === null || compareRational(pair.exact, minimumExact) < 0) minimumExact = pair.exact;
  }
  const unanimousRags =
    pairs.length === 0
      ? []
      : [...bags[0]!.keys()].filter((name) => bags.every((bag) => (bag?.get(name) ?? 0) > 0)).sort((x, y) => (x < y ? -1 : x > y ? 1 : 0));

  const note =
    minimumExact === null
      ? FLOOR_NOTE
      : `minimum over ${String(pairs.length)} pair${pairs.length === 1 ? "" : "s"}, never the mean; ${FLOOR_NOTE}`;
  const base = {
    method,
    availability: "computed" as const,
    pairs: pairs as readonly PairDistance[],
    minimum: minimumDistance(pairs),
    floor,
    note,
  };
  return {
    // `pair.exact` is already the quantized, published value here, so the
    // verdict and the headline are taken on the same number by construction.
    report: { ...base, met: minimumExact === null ? channelMet(base) : meetsFloor(quantize(minimumExact, digits), floorExact) },
    pairs,
    unanimousRags,
  };
}
