import { isUtcTimestamp } from "./canonical.js";
import { validateGoodwillEvent, type EvidenceVisibility, type GoodwillEvidenceEvent, type Sensitivity } from "./schema.js";

export interface GoodwillEvidenceQuery {
  readonly evaluatorPrincipal: string;
  readonly cutoff: string;
  readonly permittedVisibility: readonly EvidenceVisibility[];
}

export interface GoodwillAppendResult {
  readonly disposition: "appended" | "duplicate";
  readonly eventDigest: string;
}

export function validateGoodwillEvidenceQuery(query: GoodwillEvidenceQuery): GoodwillEvidenceQuery {
  if (query.evaluatorPrincipal.trim().length === 0) throw new Error("evaluatorPrincipal must be non-empty");
  if (!isUtcTimestamp(query.cutoff)) throw new Error("cutoff must be an RFC3339 UTC timestamp");
  for (const [index, visibility] of query.permittedVisibility.entries()) {
    if (visibility.scope.trim().length === 0) throw new Error(`permittedVisibility[${String(index)}].scope must be non-empty`);
    if (!(new Set<Sensitivity>(["public", "internal", "restricted"])).has(visibility.sensitivity)) {
      throw new Error(`permittedVisibility[${String(index)}].sensitivity is invalid`);
    }
  }
  return Object.freeze({ ...query, permittedVisibility: Object.freeze([...query.permittedVisibility].map((item) => Object.freeze({ ...item }))) });
}

function textOrder(left: string, right: string): number {
  return left < right ? -1 : left > right ? 1 : 0;
}

/** Validate, deeply freeze, and canonically order evidence for a ledger read. */
export function canonicalGoodwillEvidence(events: readonly GoodwillEvidenceEvent[]): readonly GoodwillEvidenceEvent[] {
  return Object.freeze([...events].map(validateGoodwillEvent).sort((left, right) =>
    textOrder(left.emitter, right.emitter) || left.sequence - right.sequence || textOrder(left.eventId, right.eventId)));
}

/** Storage-neutral evidence port. Implementations must fail closed on ACLs. */
export interface GoodwillLedger {
  appendEvidence(event: GoodwillEvidenceEvent): Promise<GoodwillAppendResult>;
  readEvidence(query: GoodwillEvidenceQuery): Promise<readonly GoodwillEvidenceEvent[]>;
}
