/**
 * {<`SpreadReport.agreements`: where the independent versions AGREED. The
 * engine's own synthesis prompt calls agreement across a wall "the strongest
 * evidence this method produces" and no verb in the engine scores it, so this is
 * the missing half. Divergence says where to look; agreement says where not to.
 * ^module ^agreement ^product-feature>}
 *
 * {<The order is by how hard the agreement is to reach by accident, strongest
 * first, and each line is prefixed with its channel so a consumer can filter
 * rather than trust the ordering. BEHAVIOURAL agreement comes first: two
 * independently built implementations producing the same outcome on a battery of
 * probes is the hardest of the three to reach without both being right.
 * DECISION-AXIS agreement comes second: it is the most interpretable — a named
 * decision, with the coordinate both versions chose — but a shared axis
 * vocabulary makes coincidence cheaper. RAG-BAG agreement comes last and is the
 * weakest evidence of all, because the annotation vocabulary describes how a
 * document argues rather than what it decides and versions built from one prompt
 * will share most of it whatever they did. ^ordering ^weakest-last>}
 *
 * {<One version produces NO agreements, ever. Agreement across a wall requires a
 * wall, and a single version agreeing with itself is the vacuous pass this
 * package exists to refuse. ^never-vacuous>}
 */
import type { BehaviouralResult } from "./behavioural.js";
import type { DecisionAxisResult, VersionDecisionVector } from "./decision-axis.js";
import type { RagBagResult } from "./rag-bag.js";

const PER_CHANNEL_CAP = 24;

export interface AgreementInput {
  readonly versions: readonly { readonly label: string }[];
  readonly decisionAxis?: DecisionAxisResult;
  readonly decisionVectors?: readonly VersionDecisionVector[];
  readonly ragBag?: RagBagResult;
  readonly behavioural?: BehaviouralResult;
}

function capped(lines: readonly string[], what: string): readonly string[] {
  if (lines.length <= PER_CHANNEL_CAP) return lines;
  return [...lines.slice(0, PER_CHANNEL_CAP), `and ${String(lines.length - PER_CHANNEL_CAP)} further ${what} not listed`];
}

/**
 * {<The producer. Every line names its channel, what was agreed, and — where the
 * channel can supply it — the shared value, so an agreement is as contestable as
 * a divergence. ^function ^agreements>}
 */
export function agreementsFor(input: AgreementInput): readonly string[] {
  if (input.versions.length < 2) return [];
  const out: string[] = [];

  const behavioural = input.behavioural;
  if (behavioural !== undefined && behavioural.report.availability === "computed" && behavioural.unanimousProbes.length > 0) {
    out.push(
      ...capped(
        behavioural.unanimousProbes.map(
          (id) => `behavioural: every version behaved identically on probe ${id} — no judgment is owed here`,
        ),
        "agreeing probes",
      ),
    );
  }

  const decisionAxis = input.decisionAxis;
  if (decisionAxis !== undefined && decisionAxis.report.availability === "computed" && decisionAxis.unanimousAxes.length > 0) {
    const vectors = input.decisionVectors;
    out.push(
      ...capped(
        decisionAxis.unanimousAxes.map((axis) => {
          const first = vectors?.[0]?.vector ?? null;
          const value = first === null ? null : first[axis];
          return value === null
            ? `decisionAxis: every version chose the same coordinate on ${axis}`
            : `decisionAxis: every version chose the same coordinate on ${axis} — "${value}"`;
        }),
        "agreeing axes",
      ),
    );
  }

  const ragBag = input.ragBag;
  if (ragBag !== undefined && ragBag.report.availability === "computed" && ragBag.unanimousRags.length > 0) {
    out.push(
      ...capped(
        ragBag.unanimousRags.map(
          (name) => `ragBag: every version carries ^${name} — weak evidence, since the annotation vocabulary is shared`,
        ),
        "shared rags",
      ),
    );
  }

  return out;
}
