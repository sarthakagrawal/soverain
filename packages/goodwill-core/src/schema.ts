import { goodwillDigest, isSha256, isUtcTimestamp } from "./canonical.js";
import { compare, parseRational, ZERO, type Rational } from "./rational.js";

export const GOODWILL_SCHEMAS = Object.freeze({
  influence: "goodwill-event@1",
  value: "goodwill-value-event@1",
  policy: "goodwill-policy@1",
  snapshot: "goodwill-snapshot@1",
  experiment: "goodwill-experiment@1",
} as const);

export type Materiality = "primary" | "substantial" | "supporting";
export type InfluenceRelation = "applied" | "adapted" | "consulted" | "waived" | "contradicted";
export type EvidenceClass = "observed" | "asserted" | "predicted" | "causally-identified";
export type ValueKind = "realized-net-revenue" | "qualified-usage" | "explicit-acceptance" | "verified-reuse" | "deployment" | "downstream-citation" | "refund" | "revert" | "correction";
export type Sensitivity = "public" | "internal" | "restricted";

export const REQUIRED_GOODWILL_PROHIBITED_USES = Object.freeze([
  "person or agent evaluation",
  "project authority",
  "runtime authority",
  "fleet activation",
] as const);

export interface WorkRef {
  readonly workId: string;
  readonly revision: number;
  readonly digest: string;
}

export interface PrincipleRef {
  readonly principleId: string;
  readonly displayLabel: string;
  readonly handle: string;
  readonly revision: string;
  readonly digest: string;
  readonly clauses: readonly string[];
}

export type InfluenceTarget =
  | { readonly kind: "principle"; readonly principle: PrincipleRef }
  | { readonly kind: "work"; readonly work: WorkRef };

export interface SourceReceiptRef {
  readonly scheme: string;
  readonly digest: string;
}

export interface EvidenceVisibility {
  readonly scope: string;
  readonly sensitivity: Sensitivity;
}

interface EvidenceEnvelope {
  readonly eventId: string;
  readonly evaluatorPrincipal: string;
  readonly sourceReceipt: SourceReceiptRef;
  readonly visibility: EvidenceVisibility;
  readonly emitter: string;
  readonly sequence: number;
  readonly observedAt: string;
  readonly idempotencyKey: string;
  readonly correctsEventId?: string;
}

export interface GoodwillInfluenceEvent extends EvidenceEnvelope {
  readonly schema: "goodwill-event@1";
  readonly actorPrincipal: string;
  readonly work: WorkRef;
  readonly target: InfluenceTarget;
  readonly relation: InfluenceRelation;
  readonly materiality: Materiality;
  readonly rationale: string;
  readonly otherInfluences: readonly string[];
}

export interface GoodwillValueEvent extends EvidenceEnvelope {
  readonly schema: "goodwill-value-event@1";
  readonly work: WorkRef;
  readonly kind: ValueKind;
  readonly evidenceClass: EvidenceClass;
  readonly value: Rational;
  readonly unit: string;
}

export type GoodwillEvidenceEvent = GoodwillInfluenceEvent | GoodwillValueEvent;

export interface GoodwillPolicy {
  readonly schema: "goodwill-policy@1";
  readonly policyId: string;
  readonly version: string;
  readonly sourceSeed: Rational;
  readonly attributionBudget: Rational;
  readonly materialityWeights: Readonly<Record<Materiality, Rational>>;
  readonly signalWeights: Readonly<Record<ValueKind, Rational>>;
  readonly componentCaps: Readonly<Partial<Record<ValueKind, Rational>>>;
  readonly unitScales: Readonly<Record<string, Rational>>;
  readonly hopAttenuation: Rational;
  readonly maxDepth: number;
  readonly cutoff: string;
  readonly eligibleEvidenceClasses: readonly EvidenceClass[];
  readonly prohibitedUses: readonly string[];
}

export interface GoodwillSnapshot {
  readonly schema: "goodwill-snapshot@1";
  readonly evaluatorPrincipal: string;
  readonly principle: PrincipleRef;
  readonly policyDigest: string;
  readonly scorerDigest: string;
  readonly inputDigest: string;
  readonly sourceSeed: Rational;
  readonly components: Readonly<Partial<Record<ValueKind, Rational>>>;
  readonly goodwill: Rational | null;
  readonly status: "complete" | "insufficient";
  readonly exclusions: readonly string[];
  readonly missingness: readonly string[];
  readonly reversals: readonly string[];
  readonly frontier: Readonly<Record<string, number>>;
  readonly uncertainty: "observational" | "mixed" | "causally-identified";
  readonly prohibitedUses: readonly string[];
}

export class GoodwillValidationError extends Error {
  readonly issues: readonly string[];

  constructor(issues: readonly string[]) {
    super(`Invalid Goodwill record: ${issues.join("; ")}`);
    this.name = "GoodwillValidationError";
    this.issues = Object.freeze([...issues]);
  }
}

function immutable<T>(value: T): T {
  if (typeof value !== "object" || value === null) return value;
  for (const item of Object.values(value as Readonly<Record<string, unknown>>)) immutable(item);
  return Object.isFrozen(value) ? value : Object.freeze(value);
}

function record(value: unknown, path: string, issues: string[]): Readonly<Record<string, unknown>> | null {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    issues.push(`${path} must be an object`);
    return null;
  }
  return value as Readonly<Record<string, unknown>>;
}

function exactKeys(value: Readonly<Record<string, unknown>>, required: readonly string[], optional: readonly string[], path: string, issues: string[]): void {
  const allowed = new Set([...required, ...optional]);
  for (const key of required) if (!(key in value)) issues.push(`${path}.${key} is required`);
  for (const key of Object.keys(value)) if (!allowed.has(key)) issues.push(`${path}.${key} is not allowed`);
}

function text(value: unknown, path: string, issues: string[]): value is string {
  if (typeof value !== "string" || value.trim().length === 0) {
    issues.push(`${path} must be a non-empty string`);
    return false;
  }
  return true;
}

function stringList(value: unknown, path: string, issues: string[], allowEmpty = true): value is readonly string[] {
  if (!Array.isArray(value) || (!allowEmpty && value.length === 0) || value.some((item) => typeof item !== "string" || item.trim().length === 0)) {
    issues.push(`${path} must be ${allowEmpty ? "a" : "a non-empty"} string array`);
    return false;
  }
  return true;
}

function validateWork(value: unknown, path: string, issues: string[]): void {
  const item = record(value, path, issues);
  if (!item) return;
  exactKeys(item, ["workId", "revision", "digest"], [], path, issues);
  text(item["workId"], `${path}.workId`, issues);
  if (!Number.isInteger(item["revision"]) || Number(item["revision"]) < 0) issues.push(`${path}.revision must be a non-negative integer`);
  if (!isSha256(item["digest"])) issues.push(`${path}.digest must be sha256`);
}

function validatePrinciple(value: unknown, path: string, issues: string[]): void {
  const item = record(value, path, issues);
  if (!item) return;
  exactKeys(item, ["principleId", "displayLabel", "handle", "revision", "digest", "clauses"], [], path, issues);
  for (const key of ["principleId", "displayLabel", "handle", "revision"] as const) text(item[key], `${path}.${key}`, issues);
  if (!isSha256(item["digest"])) issues.push(`${path}.digest must be sha256`);
  stringList(item["clauses"], `${path}.clauses`, issues, false);
  if (item["displayLabel"] === "b&w-thinking" && item["handle"] !== "b-and-w-thinking") {
    issues.push(`${path}.handle must bind b&w-thinking to b-and-w-thinking`);
  }
}

function validateEnvelope(value: Readonly<Record<string, unknown>>, issues: string[]): void {
  for (const key of ["eventId", "evaluatorPrincipal", "emitter", "idempotencyKey"] as const) text(value[key], key, issues);
  if (!Number.isInteger(value["sequence"]) || Number(value["sequence"]) <= 0) issues.push("sequence must be a positive integer");
  if (!isUtcTimestamp(value["observedAt"])) issues.push("observedAt must be an RFC3339 UTC timestamp");
  if (value["correctsEventId"] !== undefined) text(value["correctsEventId"], "correctsEventId", issues);
  const receipt = record(value["sourceReceipt"], "sourceReceipt", issues);
  if (receipt) {
    exactKeys(receipt, ["scheme", "digest"], [], "sourceReceipt", issues);
    text(receipt["scheme"], "sourceReceipt.scheme", issues);
    if (!isSha256(receipt["digest"])) issues.push("sourceReceipt.digest must be sha256");
  }
  const visibility = record(value["visibility"], "visibility", issues);
  if (visibility) {
    exactKeys(visibility, ["scope", "sensitivity"], [], "visibility", issues);
    text(visibility["scope"], "visibility.scope", issues);
    if (!(["public", "internal", "restricted"] as const).includes(visibility["sensitivity"] as Sensitivity)) issues.push("visibility.sensitivity is invalid");
  }
}

export function validateGoodwillEvent(value: unknown): GoodwillEvidenceEvent {
  const issues: string[] = [];
  const item = record(value, "event", issues);
  if (!item) throw new GoodwillValidationError(issues);
  const common = ["schema", "eventId", "evaluatorPrincipal", "work", "sourceReceipt", "visibility", "emitter", "sequence", "observedAt", "idempotencyKey"];
  if (item["schema"] === GOODWILL_SCHEMAS.influence) {
    exactKeys(item, [...common, "actorPrincipal", "target", "relation", "materiality", "rationale", "otherInfluences"], ["correctsEventId"], "event", issues);
    validateEnvelope(item, issues);
    validateWork(item["work"], "work", issues);
    text(item["actorPrincipal"], "actorPrincipal", issues);
    text(item["rationale"], "rationale", issues);
    stringList(item["otherInfluences"], "otherInfluences", issues);
    if (!(["applied", "adapted", "consulted", "waived", "contradicted"] as const).includes(item["relation"] as InfluenceRelation)) issues.push("relation is invalid");
    if (!(["primary", "substantial", "supporting"] as const).includes(item["materiality"] as Materiality)) issues.push("materiality is invalid");
    const target = record(item["target"], "target", issues);
    if (target?.["kind"] === "principle") {
      exactKeys(target, ["kind", "principle"], [], "target", issues);
      validatePrinciple(target["principle"], "target.principle", issues);
    } else if (target?.["kind"] === "work") {
      exactKeys(target, ["kind", "work"], [], "target", issues);
      validateWork(target["work"], "target.work", issues);
    } else if (target) issues.push("target.kind must be principle or work");
  } else if (item["schema"] === GOODWILL_SCHEMAS.value) {
    exactKeys(item, [...common, "kind", "evidenceClass", "value", "unit"], ["correctsEventId"], "event", issues);
    validateEnvelope(item, issues);
    validateWork(item["work"], "work", issues);
    text(item["unit"], "unit", issues);
    if (!(["realized-net-revenue", "qualified-usage", "explicit-acceptance", "verified-reuse", "deployment", "downstream-citation", "refund", "revert", "correction"] as const).includes(item["kind"] as ValueKind)) issues.push("kind is invalid");
    if (!(["observed", "asserted", "predicted", "causally-identified"] as const).includes(item["evidenceClass"] as EvidenceClass)) issues.push("evidenceClass is invalid");
    try { parseRational(item["value"] as Rational); } catch (error) { issues.push(error instanceof Error ? error.message : String(error)); }
  } else issues.push(`schema must be ${GOODWILL_SCHEMAS.influence} or ${GOODWILL_SCHEMAS.value}`);
  if (issues.length > 0) throw new GoodwillValidationError(issues);
  return immutable(value as GoodwillEvidenceEvent);
}

export function validateGoodwillPolicy(value: unknown): GoodwillPolicy {
  const issues: string[] = [];
  const item = record(value, "policy", issues);
  if (!item) throw new GoodwillValidationError(issues);
  exactKeys(item, ["schema", "policyId", "version", "sourceSeed", "attributionBudget", "materialityWeights", "signalWeights", "componentCaps", "unitScales", "hopAttenuation", "maxDepth", "cutoff", "eligibleEvidenceClasses", "prohibitedUses"], [], "policy", issues);
  if (item["schema"] !== GOODWILL_SCHEMAS.policy) issues.push(`policy.schema must be ${GOODWILL_SCHEMAS.policy}`);
  text(item["policyId"], "policyId", issues);
  text(item["version"], "version", issues);
  if (!Number.isInteger(item["maxDepth"]) || Number(item["maxDepth"]) < 0) issues.push("maxDepth must be a non-negative integer");
  if (!isUtcTimestamp(item["cutoff"])) issues.push("cutoff must be an RFC3339 UTC timestamp");
  stringList(item["prohibitedUses"], "prohibitedUses", issues, false);
  stringList(item["eligibleEvidenceClasses"], "eligibleEvidenceClasses", issues, false);
  const parsedScalars = new Map<string, Rational>();
  for (const [path, candidate] of [["sourceSeed", item["sourceSeed"]], ["attributionBudget", item["attributionBudget"]], ["hopAttenuation", item["hopAttenuation"]]] as const) {
    try { parsedScalars.set(path, parseRational(candidate as Rational)); } catch (error) { issues.push(`${path}: ${error instanceof Error ? error.message : String(error)}`); }
  }
  if (parsedScalars.get("sourceSeed") && compare(parsedScalars.get("sourceSeed")!, ZERO) < 0) issues.push("sourceSeed must be non-negative");
  if (parsedScalars.get("attributionBudget") && (compare(parsedScalars.get("attributionBudget")!, ZERO) <= 0 || compare(parsedScalars.get("attributionBudget")!, { numerator: "1", denominator: "1" }) > 0)) issues.push("attributionBudget must be greater than zero and at most one");
  if (parsedScalars.get("hopAttenuation") && (compare(parsedScalars.get("hopAttenuation")!, ZERO) < 0 || compare(parsedScalars.get("hopAttenuation")!, { numerator: "1", denominator: "1" }) > 0)) issues.push("hopAttenuation must be between zero and one");
  const parsedWeights = new Map<string, Rational>();
  for (const [path, keys] of [["materialityWeights", ["primary", "substantial", "supporting"]], ["signalWeights", ["realized-net-revenue", "qualified-usage", "explicit-acceptance", "verified-reuse", "deployment", "downstream-citation", "refund", "revert", "correction"]]] as const) {
    const weights = record(item[path], path, issues);
    if (!weights) continue;
    exactKeys(weights, keys, [], path, issues);
    for (const key of keys) try { parsedWeights.set(`${path}.${key}`, parseRational(weights[key] as Rational)); } catch (error) { issues.push(`${path}.${key}: ${error instanceof Error ? error.message : String(error)}`); }
  }
  const primary = parsedWeights.get("materialityWeights.primary");
  const substantial = parsedWeights.get("materialityWeights.substantial");
  const supporting = parsedWeights.get("materialityWeights.supporting");
  if (primary && substantial && supporting && (compare(primary, substantial) < 0 || compare(substantial, supporting) < 0 || compare(supporting, ZERO) <= 0)) issues.push("materiality weights must satisfy primary >= substantial >= supporting > 0");
  const revenue = parsedWeights.get("signalWeights.realized-net-revenue");
  const usage = parsedWeights.get("signalWeights.qualified-usage");
  if (revenue && usage && (compare(usage, ZERO) < 0 || compare(revenue, usage) <= 0)) issues.push("signal weights must satisfy realized-net-revenue > qualified-usage >= 0");
  for (const kind of ["refund", "revert"] as const) {
    const weight = parsedWeights.get(`signalWeights.${kind}`);
    if (weight && compare(weight, ZERO) > 0) issues.push(`signalWeights.${kind} must be non-positive`);
  }
  const capKinds = ["realized-net-revenue", "qualified-usage", "explicit-acceptance", "verified-reuse", "deployment", "downstream-citation", "refund", "revert", "correction"] as const;
  const caps = record(item["componentCaps"], "componentCaps", issues);
  if (caps) {
    exactKeys(caps, [], capKinds, "componentCaps", issues);
    for (const [key, candidate] of Object.entries(caps)) {
      try { if (compare(parseRational(candidate as Rational), ZERO) < 0) issues.push(`componentCaps.${key} must be non-negative`); }
      catch (error) { issues.push(`componentCaps.${key}: ${error instanceof Error ? error.message : String(error)}`); }
    }
  }
  const scales = record(item["unitScales"], "unitScales", issues);
  if (scales) for (const [key, candidate] of Object.entries(scales)) {
    if (key.length === 0) issues.push("unitScales keys must be non-empty");
    try { parseRational(candidate as Rational); } catch (error) { issues.push(`unitScales.${key}: ${error instanceof Error ? error.message : String(error)}`); }
  }
  const eligible = item["eligibleEvidenceClasses"] as readonly string[] | undefined;
  if (eligible && eligible.some((entry) => !(["observed", "asserted", "predicted", "causally-identified"] as const).includes(entry as EvidenceClass))) issues.push("eligibleEvidenceClasses contains an invalid value");
  const prohibited = new Set(item["prohibitedUses"] as readonly string[] | undefined);
  for (const required of REQUIRED_GOODWILL_PROHIBITED_USES) if (!prohibited.has(required)) issues.push(`prohibitedUses must include ${required}`);
  if (issues.length > 0) throw new GoodwillValidationError(issues);
  return immutable(value as GoodwillPolicy);
}

export function validateGoodwillSnapshot(value: unknown): GoodwillSnapshot {
  const issues: string[] = [];
  const item = record(value, "snapshot", issues);
  if (!item) throw new GoodwillValidationError(issues);
  exactKeys(item, ["schema", "evaluatorPrincipal", "principle", "policyDigest", "scorerDigest", "inputDigest", "sourceSeed", "components", "goodwill", "status", "exclusions", "missingness", "reversals", "frontier", "uncertainty", "prohibitedUses"], [], "snapshot", issues);
  if (item["schema"] !== GOODWILL_SCHEMAS.snapshot) issues.push(`snapshot.schema must be ${GOODWILL_SCHEMAS.snapshot}`);
  text(item["evaluatorPrincipal"], "snapshot.evaluatorPrincipal", issues);
  validatePrinciple(item["principle"], "snapshot.principle", issues);
  for (const key of ["policyDigest", "scorerDigest", "inputDigest"] as const) if (!isSha256(item[key])) issues.push(`snapshot.${key} must be sha256`);
  try { parseRational(item["sourceSeed"] as Rational); } catch (error) { issues.push(`snapshot.sourceSeed: ${error instanceof Error ? error.message : String(error)}`); }
  const kinds = ["realized-net-revenue", "qualified-usage", "explicit-acceptance", "verified-reuse", "deployment", "downstream-citation", "refund", "revert", "correction"] as const;
  const components = record(item["components"], "snapshot.components", issues);
  if (components) {
    exactKeys(components, [], kinds, "snapshot.components", issues);
    for (const [kind, component] of Object.entries(components)) {
      try { parseRational(component as Rational); } catch (error) { issues.push(`snapshot.components.${kind}: ${error instanceof Error ? error.message : String(error)}`); }
    }
  }
  if (item["goodwill"] !== null) {
    try { parseRational(item["goodwill"] as Rational); } catch (error) { issues.push(`snapshot.goodwill: ${error instanceof Error ? error.message : String(error)}`); }
  }
  if (!(item["status"] === "complete" || item["status"] === "insufficient")) issues.push("snapshot.status is invalid");
  for (const key of ["exclusions", "missingness", "reversals", "prohibitedUses"] as const) stringList(item[key], `snapshot.${key}`, issues);
  const frontier = record(item["frontier"], "snapshot.frontier", issues);
  if (frontier) for (const [emitter, sequence] of Object.entries(frontier)) {
    if (emitter.length === 0 || !Number.isSafeInteger(sequence) || Number(sequence) < 0) issues.push(`snapshot.frontier.${emitter} must be a non-negative safe integer`);
  }
  if (!(item["uncertainty"] === "observational" || item["uncertainty"] === "mixed" || item["uncertainty"] === "causally-identified")) issues.push("snapshot.uncertainty is invalid");
  const prohibited = new Set(item["prohibitedUses"] as readonly string[] | undefined);
  for (const required of REQUIRED_GOODWILL_PROHIBITED_USES) if (!prohibited.has(required)) issues.push(`snapshot.prohibitedUses must include ${required}`);
  if (item["status"] === "complete" && item["goodwill"] === null) issues.push("complete snapshot must contain goodwill");
  if (item["status"] === "insufficient" && item["goodwill"] !== null) issues.push("insufficient snapshot must not contain goodwill");
  if (issues.length > 0) throw new GoodwillValidationError(issues);
  return immutable(value as GoodwillSnapshot);
}

export function policyDigest(policy: GoodwillPolicy): string {
  return goodwillDigest(validateGoodwillPolicy(policy));
}
