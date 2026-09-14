/**
 * {<The assembled `SpreadReport`: three channels, each separately contestable,
 * reported as a vector and never fused into one number. The run's verdict comes
 * from the protocol's own `spreadMet`, so the fail-closed rules live in exactly
 * one place and this module cannot soften them. ^module ^report ^one-place>}
 *
 * {<Nothing here maximizes anything. The floor is a lower bound: the report says
 * whether the minimum over pairs cleared it, names which decisions the versions
 * disagree about, names where they agreed, and stops. A caller that wants more
 * divergence raises the heat and builds more versions; no code path here searches
 * for a larger number. ^floor ^not-a-target>}
 *
 * {<One rule about the behavioural channel is decided here rather than in the
 * channel, and it is decided fail-closed: if any version ships a suite or a
 * battery was given but no runner was supplied, the channel is UNCOMPUTABLE and
 * `met: false` — not `notApplicable`. A caller declining to run the probes it has
 * is a check that was not computed, and this package's whole discipline is that
 * such a check is false rather than skipped. `notApplicable` is reserved for a
 * task that genuinely has no tests to run. ^decision ^fail-closed ^no-opt-out>}
 */
import type { Channel, ChannelReport, SpreadReport } from "@soverain/harkness-protocol/spread";
import { DEFAULT_FLOOR, channelMet, spreadMet } from "@soverain/harkness-protocol/spread";
import type { EmbedManifest, InheritedPairRow } from "@soverain/renown-embed";
import type { RegistryEnvironment } from "@soverain/renown-index";
import { agreementsFor } from "./agreements.js";
import {
  behaviouralChannel,
  behaviouralChannelFrom,
  behaviouralIdentity,
  planProbes,
  type BehaviouralResult,
  type OutcomeComparison,
  type ProbeRunner,
  type ProbeSpec,
} from "./behavioural.js";
import { decisionAxisChannel, type DecisionAxisResult, type DecisionVector } from "./decision-axis.js";
import { ragBagChannel, type RagBagResult } from "./rag-bag.js";
import type { Rational } from "./rational.js";

/** {<One built version, as the three channels between them need to see it. ^input>} */
export interface SpreadVersion {
  readonly label: string;
  /** {<Coordinates on the nine named axes, or null when the version did not produce them. ^field>} */
  readonly decisionVector: DecisionVector | null;
  /** {<The version's rag multiset in `full_pairs` shape, or null when it carries no annotations. ^field>} */
  readonly ragPairs: readonly InheritedPairRow[] | null;
  /** {<What a probe's `{implementation}` token resolves to for this version. ^field>} */
  readonly implementation: string;
  /** {<The version's own test suite, which every other version's implementation is run against. ^field>} */
  readonly suite: readonly ProbeSpec[];
}

export interface SpreadInput {
  readonly runId: string;
  readonly versions: readonly SpreadVersion[];
  readonly floor?: number;
  readonly floorExact?: Rational;
  /** {<Absent when the caller cannot run probes — which makes a task that HAS probes uncomputable, never notApplicable. ^option>} */
  readonly runner?: ProbeRunner;
  readonly battery?: readonly ProbeSpec[];
  readonly comparison?: OutcomeComparison;
  readonly manifest?: EmbedManifest;
  readonly environment?: RegistryEnvironment;
}

export interface SpreadResult {
  readonly report: SpreadReport;
  readonly decisionAxis: DecisionAxisResult;
  readonly ragBag: RagBagResult;
  readonly behavioural: BehaviouralResult;
}

function unrunnableBehavioural(
  comparison: OutcomeComparison,
  floor: number,
  probeCount: number,
): BehaviouralResult {
  const base = {
    method: behaviouralIdentity(comparison),
    availability: "uncomputable" as const,
    pairs: [] as readonly never[],
    minimum: null,
    floor,
    note: `${String(probeCount)} probe${probeCount === 1 ? "" : "s"} exist and no runner was supplied, so the behavioural channel was not computed; a check that cannot be computed is false, not skipped`,
  };
  return { report: { ...base, met: channelMet(base) }, pairs: [], probes: [], unanimousProbes: [] };
}

/**
 * {<Build the whole report. Every channel is asked; none is skipped; the headline
 * per channel is the minimum over pairs; the run's verdict is the protocol's.
 * ^function ^report>}
 */
export function buildSpreadReport(input: SpreadInput): SpreadResult {
  const floor = input.floor ?? DEFAULT_FLOOR;
  const comparison = input.comparison ?? "exit+stdout";
  const exact = input.floorExact === undefined ? {} : { floorExact: input.floorExact };

  const decisionAxis = decisionAxisChannel(
    input.versions.map((version) => ({ label: version.label, vector: version.decisionVector })),
    { floor, ...exact },
  );

  const ragBag = ragBagChannel(
    input.versions.map((version) => ({ label: version.label, pairs: version.ragPairs })),
    {
      floor,
      ...exact,
      ...(input.manifest === undefined ? {} : { manifest: input.manifest }),
      ...(input.environment === undefined ? {} : { environment: input.environment }),
    },
  );

  const underTest = input.versions.map((version) => ({
    label: version.label,
    implementation: version.implementation,
    suite: version.suite,
  }));
  const battery = input.battery ?? [];
  const behaviouralOptions = { floor, ...exact, comparison, battery };
  const behavioural =
    input.runner === undefined
      ? (() => {
          const probes = planProbes(underTest, battery);
          return probes.length === 0
            ? behaviouralChannelFrom(underTest, probes, [], behaviouralOptions)
            : unrunnableBehavioural(comparison, floor, probes.length);
        })()
      : behaviouralChannel(underTest, input.runner, behaviouralOptions);

  const channels: Readonly<Record<Channel, ChannelReport>> = {
    decisionAxis: decisionAxis.report,
    ragBag: ragBag.report,
    behavioural: behavioural.report,
  };

  const report: SpreadReport = {
    runId: input.runId,
    versions: input.versions.length,
    channels,
    met: spreadMet(input.versions.length, channels),
    agreements: agreementsFor({
      versions: input.versions,
      decisionAxis,
      decisionVectors: input.versions.map((version) => ({ label: version.label, vector: version.decisionVector })),
      ragBag,
      behavioural,
    }),
  };

  return { report, decisionAxis, ragBag, behavioural };
}
