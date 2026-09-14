/**
 * {<What actually answered a move. The record names the TIER it ran at and the
 * provenance names the model that served it, so a corpus of runs stays
 * comparable across providers while remaining auditable per call.
 * ^module ^provenance>}
 *
 * {<The shape is sprint-core's JudgmentProvenance, which is the closest thing
 * this repository already had to a provider record, kept deliberately rather
 * than reinvented. ^reuse ^source(sprint-core-judge-ts)>}
 */
import { type } from "arktype";
import { TierWire } from "./tier.js";

export interface Provenance {
  /** {<Which adapter served the call — an adapter identifier, not a vendor's brand. ^field>} */
  readonly adapter: string;
  /** {<The concrete model the adapter chose for the tier. ^field>} */
  readonly modelId: string;
  /** {<The tier the move asked for. ^field ^comparability>} */
  readonly tier: string;
  /** {<Digest of the exact prompt bytes sent, so a run can be audited without storing them. ^field ^audit>} */
  readonly promptDigest: string;
  /** {<Which version of the move template produced those bytes. ^field>} */
  readonly promptVersion: string;
  /** {<When the call returned, in UTC. ^field>} */
  readonly at: string;
  /** {<Tokens and cost if the adapter reported them; absent is honest, zero is a lie. ^field ^honest-absence>} */
  readonly usage?: { readonly tokens?: number; readonly costMicroUsd?: number };
}

export const ProvenanceWire = type({
  adapter: "string > 0",
  modelId: "string > 0",
  tier: TierWire,
  promptDigest: /^[0-9a-f]{64}$/,
  promptVersion: "string > 0",
  at: "string > 0",
  "usage?": {
    "tokens?": "number % 1 >= 0",
    "costMicroUsd?": "number % 1 >= 0",
  },
});
