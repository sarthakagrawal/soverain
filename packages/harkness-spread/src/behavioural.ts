/**
 * {<C3, `behavioural`: differential testing. Run each version's own test suite
 * against every OTHER version's implementation, add a shared input battery, and
 * let the distance be the fraction of observations on which two implementations
 * disagree. INVENTED here — nothing under `dev/` measured behavioural distance
 * and nothing there diffs code as trees, and of the program's ninety-three
 * registered experiments none implements the falsifier this channel exists to
 * answer. ^module ^channel(behavioural) ^invention>}
 *
 * {<This is the most defensible channel for a commercial promise, and the reason
 * is structural rather than rhetorical: it cannot be gamed by style, by renaming
 * or by annotation, because the only thing it reads is what the code DOES. And
 * every disagreement it reports is already a falsifier in the strict sense the
 * vocabulary requires — there is a named observation (a probe id), an agent who
 * is not the measure's author (anyone with a shell), a window (the next run), and
 * a determinate refuting result (the two outcomes, which either differ or do
 * not). A reader re-runs the command in the witness and sees the same two
 * outcomes or catches the measure lying. ^why-defensible ^falsifier ^not-gameable>}
 *
 * {<It only works for code. That is not a limitation smuggled past the reader: the
 * public surface Sarthak ruled for is code, so the one channel that cannot be
 * gamed is also the one whose domain is exactly the product's domain. Where a
 * task has no tests and no battery the channel reports `notApplicable` with
 * `met: null` — an absent instrument is not a failure — and that path is tested.
 * ^scope ^notApplicable>}
 *
 * {<Exact arithmetic. The distance is a count of disagreeing probes over a count
 * of jointly observed probes: two integers, so the value is an exact rational and
 * the floor comparison is exact. No float enters this channel at all — the one
 * float is the PUBLISHED number, converted at the very end from the quantized
 * rational, and the verdict is taken on that quantized rational rather than on
 * the raw fraction so that `met` can never disagree with the `minimum` a reader
 * sees. Every published number in a spread report is a multiple of 10^-9, on all
 * three channels, for exactly that reason. ^exact ^no-float ^verdict-on-the-published-number>}
 */
import type { ChannelReport, MethodIdentity, PairDistance } from "@soverain/harkness-protocol/spread";
import { DEFAULT_FLOOR, channelMet, minimumDistance, pairIndices } from "@soverain/harkness-protocol/spread";
import { methodIdentity, sha256Hex } from "./identity.js";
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

const VERSION = "behavioural/1";
const WITNESS_CAP = 12;
const DIGITS = 9;
/** {<The placeholder a probe's argv carries where the implementation under test goes. ^constant>} */
export const IMPLEMENTATION_TOKEN = "{implementation}";

export type ProbeOrigin =
  | { readonly kind: "suite"; readonly version: number; readonly label: string }
  | { readonly kind: "battery" };

/** {<One check: a stable id and an argv with `{implementation}` standing where the implementation goes. ^input ^probe>} */
export interface ProbeSpec {
  readonly id: string;
  readonly argv: readonly string[];
}

export interface Probe extends ProbeSpec {
  readonly origin: ProbeOrigin;
}

export interface VersionUnderTest {
  readonly label: string;
  /** {<Whatever the argv's placeholder resolves to — a path, a module id, a container name. ^field>} */
  readonly implementation: string;
  /** {<The version's OWN suite, which every other version's implementation will also be run against. ^field ^differential>} */
  readonly suite: readonly ProbeSpec[];
}

export interface ProbeRun {
  readonly status: number | null;
  readonly stdout: string;
  readonly stderr: string;
  /** {<Set when the run could not be performed at all, which makes the channel uncomputable. ^field ^fail-closed>} */
  readonly error?: string;
}

export interface ProbeRunner {
  run(argv: readonly string[]): ProbeRun;
}

export interface Observation {
  readonly probeId: string;
  readonly origin: ProbeOrigin;
  readonly version: number;
  /** {<The canonical comparable: what two versions either agree on or do not. ^field>} */
  readonly outcome: string;
  readonly command: string;
  readonly failed: boolean;
  readonly detail: string;
}

export type OutcomeComparison = "exit" | "exit+stdout" | "exit+stdout+stderr";

export interface BehaviouralPair extends PairDistance {
  readonly exact: Rational;
  readonly disagreeing: readonly string[];
  readonly jointlyObserved: number;
}

export interface BehaviouralResult {
  readonly report: ChannelReport;
  readonly pairs: readonly BehaviouralPair[];
  readonly probes: readonly Probe[];
  /** {<Probes on which EVERY version produced the same outcome — where judgment is not owed. ^field ^agreement>} */
  readonly unanimousProbes: readonly string[];
}

export interface BehaviouralOptions {
  readonly floor?: number;
  readonly floorExact?: Rational;
  readonly comparison?: OutcomeComparison;
  /** {<Probes every version is run against regardless of whose suite they came from. ^option ^battery>} */
  readonly battery?: readonly ProbeSpec[];
}

/** {<The stamp: what counts as the same outcome moves every number, so the comparison policy is digested. ^function ^method-identity>} */
export function behaviouralIdentity(comparison: OutcomeComparison): MethodIdentity {
  return methodIdentity({
    channel: "behavioural",
    version: VERSION,
    algorithm:
      "differential testing: every version's own suite plus a shared battery is run against every version's implementation, and the distance for a pair is the count of probes whose canonical outcomes differ over the count of probes both versions were observed on, in exact rationals",
    parameters: {
      comparison,
      outcomeShape: "exit:<status>|out:<sha256/16>|err:<sha256/16>, truncated to the fields the comparison names",
      implementationToken: IMPLEMENTATION_TOKEN,
      digits: DIGITS,
    },
  });
}

/**
 * {<The plan: every probe from every version's suite, plus the battery, each one
 * labelled with where it came from. Duplicate ids across suites are namespaced by
 * origin rather than silently collapsed, because two versions may both call their
 * check `roundtrip` and mean different things. ^function ^plan ^differential>}
 */
export function planProbes(versions: readonly VersionUnderTest[], battery: readonly ProbeSpec[] = []): readonly Probe[] {
  const out: Probe[] = [];
  versions.forEach((version, index) => {
    for (const probe of version.suite) {
      out.push({ id: `suite:${version.label}/${probe.id}`, argv: probe.argv, origin: { kind: "suite", version: index, label: version.label } });
    }
  });
  for (const probe of battery) out.push({ id: `battery:${probe.id}`, argv: probe.argv, origin: { kind: "battery" } });
  return out;
}

function resolveArgv(argv: readonly string[], implementation: string): readonly string[] {
  return argv.map((token) => token.split(IMPLEMENTATION_TOKEN).join(implementation));
}

function digest16(text: string): string {
  return sha256Hex(text).slice(0, 16);
}

/** {<The canonical outcome, built from exactly the fields the comparison policy names. ^function ^canonical>} */
export function canonicalOutcome(run: ProbeRun, comparison: OutcomeComparison): string {
  const parts = [`exit:${run.status === null ? "null" : String(run.status)}`];
  if (comparison !== "exit") parts.push(`out:${digest16(run.stdout)}`);
  if (comparison === "exit+stdout+stderr") parts.push(`err:${digest16(run.stderr)}`);
  return parts.join("|");
}

/**
 * {<Run the plan: every probe against every implementation. A run that could not
 * be performed is recorded as failed rather than as an outcome, so it can make
 * the channel uncomputable instead of quietly counting as agreement.
 * ^function ^observe ^fail-closed>}
 */
export function observe(
  versions: readonly VersionUnderTest[],
  probes: readonly Probe[],
  runner: ProbeRunner,
  comparison: OutcomeComparison = "exit+stdout",
): readonly Observation[] {
  const out: Observation[] = [];
  versions.forEach((version, index) => {
    for (const probe of probes) {
      const argv = resolveArgv(probe.argv, version.implementation);
      const command = argv.join(" ");
      let run: ProbeRun;
      try {
        run = runner.run(argv);
      } catch (cause) {
        run = { status: null, stdout: "", stderr: "", error: cause instanceof Error ? cause.message : String(cause) };
      }
      const failed = run.error !== undefined;
      out.push({
        probeId: probe.id,
        origin: probe.origin,
        version: index,
        outcome: failed ? `unrun:${run.error ?? ""}` : canonicalOutcome(run, comparison),
        command,
        failed,
        detail: failed ? (run.error ?? "") : `exit ${String(run.status)}, ${String(run.stdout.length)} bytes out`,
      });
    }
  });
  return out;
}

function byVersion(observations: readonly Observation[]): ReadonlyMap<number, ReadonlyMap<string, Observation>> {
  const out = new Map<number, Map<string, Observation>>();
  for (const observation of observations) {
    const existing = out.get(observation.version) ?? new Map<string, Observation>();
    existing.set(observation.probeId, observation);
    out.set(observation.version, existing);
  }
  return out;
}

function witnessesFor(
  left: VersionUnderTest,
  right: VersionUnderTest,
  observedA: ReadonlyMap<string, Observation>,
  observedB: ReadonlyMap<string, Observation>,
  disagreeing: readonly string[],
  joint: readonly string[],
  distance: Rational,
): readonly string[] {
  const fromSuites = joint.filter((id) => id.startsWith("suite:")).length;
  const fromBattery = joint.length - fromSuites;
  const basis = `basis: ${String(joint.length)} probes observed on both (${String(fromSuites)} from version suites, ${String(
    fromBattery,
  )} from the shared battery), ${String(disagreeing.length)} disagreeing; exact ${distance.numerator.toString()}/${distance.denominator.toString()} = ${toDecimalString(distance, DIGITS)}`;
  if (disagreeing.length === 0) {
    return [basis, `no probe disagreed: ${left.label} and ${right.label} behaved identically on all ${String(joint.length)}`];
  }
  const lines = disagreeing.map((id) => {
    const a = observedA.get(id)!;
    const b = observedB.get(id)!;
    return `probe ${id}: ${left.label} ${a.outcome} vs ${right.label} ${b.outcome} — re-run: \`${a.command}\` and \`${b.command}\``;
  });
  const listed = lines.length <= WITNESS_CAP ? lines : [...lines.slice(0, WITNESS_CAP), `and ${String(lines.length - WITNESS_CAP)} further disagreeing probes not listed`];
  return [basis, ...listed];
}

/**
 * {<The channel, over observations already taken — pure, so the arithmetic is
 * testable without a shell. `behaviouralChannel` is the one-call form that plans,
 * runs and reduces. ^function ^pure-core>}
 */
export function behaviouralChannelFrom(
  versions: readonly VersionUnderTest[],
  probes: readonly Probe[],
  observations: readonly Observation[],
  options: BehaviouralOptions = {},
): BehaviouralResult {
  const floor = options.floor ?? DEFAULT_FLOOR;
  const comparison = options.comparison ?? "exit+stdout";
  const floorExact = options.floorExact ?? floorAsRational(floor);
  const method = behaviouralIdentity(comparison);

  if (probes.length === 0) {
    const base = {
      method,
      availability: "notApplicable" as const,
      pairs: [] as readonly PairDistance[],
      minimum: null,
      floor,
      note: "no version ships a test suite and no shared battery was given, so the behavioural instrument does not exist for this task — an absent instrument is not a failure",
    };
    return { report: { ...base, met: channelMet(base) }, pairs: [], probes, unanimousProbes: [] };
  }

  const failed = observations.filter((observation) => observation.failed);
  if (failed.length > 0) {
    const base = {
      method,
      availability: "uncomputable" as const,
      pairs: [] as readonly PairDistance[],
      minimum: null,
      floor,
      note: `${String(failed.length)} probe run${failed.length === 1 ? "" : "s"} could not be performed (first: ${failed[0]!.probeId} on ${versions[failed[0]!.version]?.label ?? "an unknown version"} — ${failed[0]!.detail}); a check that cannot be computed is false, not skipped`,
    };
    return { report: { ...base, met: channelMet(base) }, pairs: [], probes, unanimousProbes: [] };
  }

  const observed = byVersion(observations);
  const pairs: BehaviouralPair[] = [];
  let missingJoint = 0;
  for (const [a, b] of pairIndices(versions.length)) {
    const observedA = observed.get(a) ?? new Map<string, Observation>();
    const observedB = observed.get(b) ?? new Map<string, Observation>();
    const joint = probes.map((probe) => probe.id).filter((id) => observedA.has(id) && observedB.has(id));
    if (joint.length === 0) {
      missingJoint += 1;
      continue;
    }
    const disagreeing = joint.filter((id) => observedA.get(id)!.outcome !== observedB.get(id)!.outcome);
    const distance = rational(disagreeing.length, joint.length);
    pairs.push({
      a,
      b,
      distance: toFloat(quantize(distance, DIGITS)),
      exact: distance,
      disagreeing,
      jointlyObserved: joint.length,
      witnesses: witnessesFor(versions[a]!, versions[b]!, observedA, observedB, disagreeing, joint, distance),
    });
  }

  if (missingJoint > 0) {
    const base = {
      method,
      availability: "uncomputable" as const,
      pairs: [] as readonly PairDistance[],
      minimum: null,
      floor,
      note: `${String(missingJoint)} pair${missingJoint === 1 ? "" : "s"} share no observed probe, so no fraction of disagreeing observations exists for them; a check that cannot be computed is false, not skipped`,
    };
    return { report: { ...base, met: channelMet(base) }, pairs: [], probes, unanimousProbes: [] };
  }

  let minimumExact: Rational | null = null;
  for (const pair of pairs) {
    if (minimumExact === null || compareRational(pair.exact, minimumExact) < 0) minimumExact = pair.exact;
  }
  const unanimousProbes =
    versions.length < 2
      ? []
      : probes
          .map((probe) => probe.id)
          .filter((id) => {
            const outcomes = versions.map((_, index) => observed.get(index)?.get(id)?.outcome);
            if (outcomes.some((outcome) => outcome === undefined)) return false;
            return outcomes.every((outcome) => outcome === outcomes[0]);
          });

  const note =
    minimumExact === null
      ? undefined
      : `minimum over ${String(pairs.length)} pair${pairs.length === 1 ? "" : "s"}, never the mean; each disagreeing probe is a named falsifier with a command a reader can re-run`;
  const base = {
    method,
    availability: "computed" as const,
    pairs: pairs as readonly PairDistance[],
    minimum: minimumDistance(pairs),
    floor,
    ...(note === undefined ? {} : { note }),
  };
  return {
    // The verdict is taken on the published number, which for this channel is
    // the exact fraction rounded to `DIGITS` — both steps exact.
    report: { ...base, met: minimumExact === null ? channelMet(base) : meetsFloor(quantize(minimumExact, DIGITS), floorExact) },
    pairs,
    probes,
    unanimousProbes,
  };
}

/** {<Plan, run, reduce. ^function ^channel>} */
export function behaviouralChannel(
  versions: readonly VersionUnderTest[],
  runner: ProbeRunner,
  options: BehaviouralOptions = {},
): BehaviouralResult {
  const probes = planProbes(versions, options.battery ?? []);
  const observations = probes.length === 0 ? [] : observe(versions, probes, runner, options.comparison ?? "exit+stdout");
  return behaviouralChannelFrom(versions, probes, observations, options);
}
