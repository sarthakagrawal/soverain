import { canonicalGoodwillEvidence, validateGoodwillEvent, validateGoodwillEvidenceQuery, type GoodwillEvidenceEvent, type GoodwillLedger, type GoodwillEvidenceQuery, type GoodwillAppendResult } from "@soverain/goodwill-core";
import { GoodwillStore } from "./store.ts";

function visibilityKey(scope: string, sensitivity: string): string {
  return `${scope}\0${sensitivity}`;
}

/** Fleet's private Bun/SQLite implementation of the public storage-neutral port. */
export class FleetGoodwillLedger implements GoodwillLedger {
  readonly #store: GoodwillStore;

  constructor(store: GoodwillStore) {
    this.#store = store;
  }

  async appendEvidence(event: GoodwillEvidenceEvent): Promise<GoodwillAppendResult> {
    const outcome = this.#store.append(validateGoodwillEvent(event));
    return Object.freeze({ disposition: outcome.created ? "appended" : "duplicate", eventDigest: outcome.payloadDigest });
  }

  async readEvidence(query: GoodwillEvidenceQuery): Promise<readonly GoodwillEvidenceEvent[]> {
    const valid = validateGoodwillEvidenceQuery(query);
    const permitted = new Set(valid.permittedVisibility.map((item) => visibilityKey(item.scope, item.sensitivity)));
    return canonicalGoodwillEvidence(this.#store.events({ evaluatorPrincipal: valid.evaluatorPrincipal }).filter((event) =>
      Date.parse(event.observedAt) <= Date.parse(valid.cutoff)
      && permitted.has(visibilityKey(event.visibility.scope, event.visibility.sensitivity))));
  }
}
