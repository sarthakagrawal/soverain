import { canonicalGoodwillEvidence, canonicalJson, goodwillDigest, validateGoodwillEvidenceQuery, validateGoodwillEvent, type GoodwillAppendResult, type GoodwillEvidenceEvent, type GoodwillEvidenceQuery, type GoodwillLedger } from "../src/index.ts";
import { ledgerContract } from "./ledger-contract.ts";

class InMemoryLedger implements GoodwillLedger {
  readonly #byKey = new Map<string, GoodwillEvidenceEvent>();
  readonly #byId = new Map<string, GoodwillEvidenceEvent>();
  readonly #frontier = new Map<string, number>();

  async appendEvidence(input: GoodwillEvidenceEvent): Promise<GoodwillAppendResult> {
    const event = validateGoodwillEvent(input);
    const prior = this.#byKey.get(event.idempotencyKey);
    if (prior && canonicalJson(prior) !== canonicalJson(event)) throw new Error(`conflicting idempotency key ${event.idempotencyKey}`);
    if (prior) return { disposition: "duplicate", eventDigest: goodwillDigest(event) };
    const expected = (this.#frontier.get(event.emitter) ?? 0) + 1;
    if (event.sequence !== expected) throw new Error(`expected sequence ${String(expected)}`);
    if (event.correctsEventId) {
      const corrected = this.#byId.get(event.correctsEventId);
      if (!corrected) throw new Error(`correction targets missing event ${event.correctsEventId}`);
      const sensitivity = { public: 0, internal: 1, restricted: 2 } as const;
      if (corrected.evaluatorPrincipal !== event.evaluatorPrincipal || corrected.schema !== event.schema) throw new Error("correction cannot cross principal or schema");
      if (sensitivity[event.visibility.sensitivity] < sensitivity[corrected.visibility.sensitivity]) throw new Error("correction cannot weaken source sensitivity");
    }
    this.#byKey.set(event.idempotencyKey, event);
    this.#byId.set(event.eventId, event);
    this.#frontier.set(event.emitter, event.sequence);
    return { disposition: "appended", eventDigest: goodwillDigest(event) };
  }

  async readEvidence(query: GoodwillEvidenceQuery): Promise<readonly GoodwillEvidenceEvent[]> {
    const valid = validateGoodwillEvidenceQuery(query);
    const permitted = new Set(valid.permittedVisibility.map((item) => `${item.scope}\0${item.sensitivity}`));
    return canonicalGoodwillEvidence([...this.#byKey.values()].filter((event) => event.evaluatorPrincipal === valid.evaluatorPrincipal
      && Date.parse(event.observedAt) <= Date.parse(valid.cutoff) && permitted.has(`${event.visibility.scope}\0${event.visibility.sensitivity}`)));
  }
}

ledgerContract("storage-neutral Goodwill ledger port", () => new InMemoryLedger());
