import { canonicalJson, goodwillDigest, isSha256 } from "./canonical.js";
import {
  policyDigest,
  validateGoodwillEvent,
  validateGoodwillPolicy,
  validateGoodwillSnapshot,
  type GoodwillEvidenceEvent,
  type GoodwillInfluenceEvent,
  type GoodwillPolicy,
  type GoodwillSnapshot,
  type GoodwillValueEvent,
  type Materiality,
  type PrincipleRef,
  type ValueKind,
  type WorkRef,
} from "./schema.js";
import { add, compare, divide, maximum, multiply, negate, rational, ZERO, type Rational } from "./rational.js";

type ValueVector = Partial<Record<ValueKind, Rational>>;

function lexical(left: string, right: string): -1 | 0 | 1 {
  return left < right ? -1 : left > right ? 1 : 0;
}

export interface GoodwillEvaluationInput {
  readonly evaluatorPrincipal: string;
  readonly principle: PrincipleRef;
  readonly policy: GoodwillPolicy;
  readonly events: readonly GoodwillEvidenceEvent[];
  readonly scorerDigest: string;
}

export type BoundGoodwillEvaluationInput = Omit<GoodwillEvaluationInput, "scorerDigest">;

export interface GoodwillEvaluator {
  readonly scorerDigest: string;
  evaluate(input: BoundGoodwillEvaluationInput): GoodwillSnapshot;
}

export function createGoodwillEvaluator(options: { readonly scorerDigest: string }): GoodwillEvaluator {
  if (!isSha256(options.scorerDigest)) throw new Error("scorerDigest must be sha256");
  return Object.freeze({
    scorerDigest: options.scorerDigest,
    evaluate: (input: BoundGoodwillEvaluationInput) => evaluateGoodwill({ ...input, scorerDigest: options.scorerDigest }),
  });
}

interface PreparedEvents {
  readonly events: readonly GoodwillEvidenceEvent[];
  readonly exclusions: readonly string[];
  readonly missingness: readonly string[];
  readonly frontier: Readonly<Record<string, number>>;
}

function workKey(work: WorkRef): string {
  return `${work.workId}\0${String(work.revision)}\0${work.digest}`;
}

function targetKey(event: GoodwillInfluenceEvent): string {
  return event.target.kind === "principle"
    ? `principle:${event.target.principle.principleId}:${event.target.principle.revision}:${event.target.principle.digest}`
    : `work:${workKey(event.target.work)}`;
}

function samePrinciple(left: PrincipleRef, right: PrincipleRef): boolean {
  return left.principleId === right.principleId && left.revision === right.revision && left.digest === right.digest;
}

function addComponent(vector: ValueVector, kind: ValueKind, value: Rational): void {
  vector[kind] = add(vector[kind] ?? ZERO, value);
}

function addVector(target: ValueVector, source: ValueVector, scale: Rational): void {
  for (const [kind, value] of Object.entries(source) as [ValueKind, Rational][]) addComponent(target, kind, multiply(value, scale));
}

function prepare(input: GoodwillEvaluationInput): PreparedEvents {
  const validated = input.events.map(validateGoodwillEvent).sort((left, right) =>
    lexical(left.emitter, right.emitter)
    || left.sequence - right.sequence
    || lexical(left.eventId, right.eventId)
    || lexical(canonicalJson(left), canonicalJson(right)));
  const exclusions: string[] = [];
  const missingness: string[] = [];
  const byIdempotency = new Map<string, GoodwillEvidenceEvent>();
  const byEventId = new Map<string, GoodwillEvidenceEvent>();
  const corrected = new Set<string>();

  for (const event of validated) {
    const sameKey = byIdempotency.get(event.idempotencyKey);
    if (sameKey) {
      if (canonicalJson(sameKey) !== canonicalJson(event)) missingness.push(`conflicting idempotency key ${event.idempotencyKey}`);
      else exclusions.push(`duplicate event ${event.eventId}`);
      continue;
    }
    if (byEventId.has(event.eventId)) {
      missingness.push(`duplicate event id ${event.eventId}`);
      continue;
    }
    byIdempotency.set(event.idempotencyKey, event);
    byEventId.set(event.eventId, event);
  }

  for (const event of byEventId.values()) {
    if (!event.correctsEventId) continue;
    const prior = byEventId.get(event.correctsEventId);
    if (!prior) missingness.push(`correction ${event.eventId} targets missing event ${event.correctsEventId}`);
    else if (prior.evaluatorPrincipal !== event.evaluatorPrincipal) missingness.push(`correction ${event.eventId} crosses evaluator principals`);
    else if (prior.schema !== event.schema) missingness.push(`correction ${event.eventId} changes evidence schema`);
    else if (Date.parse(event.observedAt) < Date.parse(prior.observedAt)) missingness.push(`correction ${event.eventId} predates its target`);
    else {
      const sensitivity = { public: 0, internal: 1, restricted: 2 } as const;
      if (sensitivity[event.visibility.sensitivity] < sensitivity[prior.visibility.sensitivity]) missingness.push(`correction ${event.eventId} weakens source sensitivity`);
      else corrected.add(prior.eventId);
    }
  }

  const eligible = [...byEventId.values()]
    .filter((event) => {
      if (event.evaluatorPrincipal !== input.evaluatorPrincipal) {
        exclusions.push(`event ${event.eventId} belongs to another principal`);
        return false;
      }
      if (Date.parse(event.observedAt) > Date.parse(input.policy.cutoff)) {
        exclusions.push(`event ${event.eventId} is after the policy cutoff`);
        return false;
      }
      if (event.schema === "goodwill-value-event@1" && !input.policy.eligibleEvidenceClasses.includes(event.evidenceClass)) {
        exclusions.push(`event ${event.eventId} has ineligible evidence class ${event.evidenceClass}`);
        return false;
      }
      return true;
    })
    .sort((left, right) => lexical(left.emitter, right.emitter) || left.sequence - right.sequence || lexical(left.eventId, right.eventId));

  const frontier: Record<string, number> = {};
  for (const event of eligible) {
    const expected = (frontier[event.emitter] ?? 0) + 1;
    if (event.sequence !== expected) missingness.push(`emitter ${event.emitter} expected sequence ${String(expected)} but observed ${String(event.sequence)}`);
    frontier[event.emitter] = Math.max(frontier[event.emitter] ?? 0, event.sequence);
  }

  const selected = eligible.filter((event) => {
    if (!corrected.has(event.eventId)) return true;
    exclusions.push(`event ${event.eventId} was superseded by a correction`);
    return false;
  });

  return { events: Object.freeze(selected), exclusions: Object.freeze(exclusions), missingness: Object.freeze(missingness), frontier: Object.freeze(frontier) };
}

function attributionWeights(events: readonly GoodwillInfluenceEvent[], policy: GoodwillPolicy, exclusions: string[]): ReadonlyMap<string, Rational> {
  const strongest = new Map<string, GoodwillInfluenceEvent>();
  const order: Readonly<Record<Materiality, number>> = { primary: 3, substantial: 2, supporting: 1 };
  for (const event of events) {
    const key = targetKey(event);
    const prior = strongest.get(key);
    if (!prior) strongest.set(key, event);
    else {
      exclusions.push(`repeated citation ${event.eventId} did not multiply attribution`);
      if (order[event.materiality] > order[prior.materiality]) strongest.set(key, event);
    }
  }
  let denominator = ZERO;
  for (const event of strongest.values()) denominator = add(denominator, policy.materialityWeights[event.materiality]);
  const externalInfluences = new Set<string>();
  for (const event of strongest.values()) {
    for (const influence of event.otherInfluences) externalInfluences.add(influence);
  }
  for (const ignored of externalInfluences) { void ignored; denominator = add(denominator, policy.materialityWeights.supporting); }
  if (compare(denominator, ZERO) <= 0) return new Map();
  return new Map([...strongest.entries()].map(([key, event]) => [key, multiply(policy.attributionBudget, divide(policy.materialityWeights[event.materiality], denominator))]));
}

export function evaluateGoodwill(raw: GoodwillEvaluationInput): GoodwillSnapshot {
  if (!isSha256(raw.scorerDigest)) throw new Error("scorerDigest must be sha256");
  const policy = validateGoodwillPolicy(raw.policy);
  const prepared = prepare({ ...raw, policy });
  const exclusions = [...prepared.exclusions];
  const missingness = [...prepared.missingness];
  const values = prepared.events.filter((event): event is GoodwillValueEvent => event.schema === "goodwill-value-event@1");
  const influences = prepared.events.filter((event): event is GoodwillInfluenceEvent => event.schema === "goodwill-event@1");
  const workRefs = new Map<string, WorkRef>();
  const directValues = new Map<string, ValueVector>();

  for (const event of values) {
    const scale = policy.unitScales[event.unit];
    if (!scale) {
      missingness.push(`event ${event.eventId} uses unconfigured unit ${event.unit}`);
      continue;
    }
    const key = workKey(event.work);
    workRefs.set(key, event.work);
    const vector = directValues.get(key) ?? {};
    addComponent(vector, event.kind, multiply(event.value, scale));
    directValues.set(key, vector);
  }
  for (const event of influences) {
    workRefs.set(workKey(event.work), event.work);
    if (event.target.kind === "work") {
      workRefs.set(workKey(event.target.work), event.target.work);
      if (event.target.work.revision >= event.work.revision) {
        missingness.push(`event ${event.eventId} is not revision-ordered`);
      }
    }
  }

  const outgoing = new Map<string, GoodwillInfluenceEvent[]>();
  for (const event of influences) {
    if (event.target.kind === "work" && event.target.work.revision >= event.work.revision) continue;
    const key = workKey(event.work);
    const group = outgoing.get(key) ?? [];
    group.push(event);
    outgoing.set(key, group);
  }

  const propagated = new Map<string, Map<number, ValueVector>>();
  const principleComponents: ValueVector = {};
  const orderedWorks = [...workRefs.entries()].sort(([, left], [, right]) => right.revision - left.revision || lexical(left.workId, right.workId) || lexical(left.digest, right.digest));

  for (const [key] of orderedWorks) {
    const vectorsByDepth = new Map<number, ValueVector>();
    vectorsByDepth.set(0, directValues.get(key) ?? {});
    for (const [depth, propagatedVector] of propagated.get(key) ?? []) {
      const vector = vectorsByDepth.get(depth) ?? {};
      addVector(vector, propagatedVector, rational(1));
      vectorsByDepth.set(depth, vector);
    }
    const edges = outgoing.get(key) ?? [];
    const weights = attributionWeights(edges, policy, exclusions);
    for (const event of edges) {
      const allocation = weights.get(targetKey(event));
      if (!allocation) continue;
      if (event.target.kind === "principle") {
        if (samePrinciple(event.target.principle, raw.principle)) {
          for (const vector of vectorsByDepth.values()) addVector(principleComponents, vector, allocation);
        }
        continue;
      }
      const target = workKey(event.target.work);
      const targetDepths = propagated.get(target) ?? new Map<number, ValueVector>();
      for (const [depth, vector] of vectorsByDepth) {
        if (depth >= policy.maxDepth) continue;
        const targetVector = targetDepths.get(depth + 1) ?? {};
        addVector(targetVector, vector, multiply(allocation, policy.hopAttenuation));
        targetDepths.set(depth + 1, targetVector);
      }
      propagated.set(target, targetDepths);
    }
  }

  const status = missingness.length === 0 ? "complete" : "insufficient";
  let scalar = policy.sourceSeed;
  const reversals: string[] = [];
  for (const [kind, component] of Object.entries(principleComponents) as [ValueKind, Rational][]) {
    const cap = policy.componentCaps[kind];
    const capped = cap === undefined ? component : compare(component, cap) > 0 ? cap : compare(component, negate(cap)) < 0 ? negate(cap) : component;
    const weighted = multiply(capped, policy.signalWeights[kind]);
    scalar = add(scalar, weighted);
    if (compare(weighted, ZERO) < 0) reversals.push(kind);
  }
  scalar = maximum(policy.sourceSeed, scalar);
  const classes = new Set(values.map((event) => event.evidenceClass));
  const uncertainty = classes.size === 1 && classes.has("causally-identified")
    ? "causally-identified"
    : classes.has("causally-identified") ? "mixed" : "observational";
  const inputDigest = goodwillDigest(prepared.events);

  return validateGoodwillSnapshot({
    schema: "goodwill-snapshot@1",
    evaluatorPrincipal: raw.evaluatorPrincipal,
    principle: raw.principle,
    policyDigest: policyDigest(policy),
    scorerDigest: raw.scorerDigest,
    inputDigest,
    sourceSeed: policy.sourceSeed,
    components: Object.freeze(principleComponents),
    goodwill: status === "complete" ? scalar : null,
    status,
    exclusions: Object.freeze(exclusions.sort()),
    missingness: Object.freeze(missingness.sort()),
    reversals: Object.freeze(reversals.sort()),
    frontier: prepared.frontier,
    uncertainty,
    prohibitedUses: Object.freeze([...policy.prohibitedUses]),
  });
}
