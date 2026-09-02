/** Flat public surface for non-authoritative Goodwill analytics. No deep imports. */
export { canonicalJson, goodwillDigest, isSha256, isUtcTimestamp } from "./canonical.js";
export type { Rational } from "./rational.js";
export { ZERO, ONE, rational, parseRational, add, subtract, multiply, divide, negate, compare, minimum, maximum, rationalToNumber } from "./rational.js";
export type { Materiality, InfluenceRelation, EvidenceClass, ValueKind, Sensitivity, WorkRef, PrincipleRef, InfluenceTarget, SourceReceiptRef, EvidenceVisibility, GoodwillInfluenceEvent, GoodwillValueEvent, GoodwillEvidenceEvent, GoodwillPolicy, GoodwillSnapshot } from "./schema.js";
export { GOODWILL_SCHEMAS, REQUIRED_GOODWILL_PROHIBITED_USES, GoodwillValidationError, validateGoodwillEvent, validateGoodwillPolicy, validateGoodwillSnapshot, policyDigest } from "./schema.js";
export type { GoodwillEvaluationInput, BoundGoodwillEvaluationInput, GoodwillEvaluator } from "./evaluator.js";
export { evaluateGoodwill, createGoodwillEvaluator } from "./evaluator.js";
export type { ExperimentDisposition, GoodwillExperimentPlan, GoodwillExperimentObservation, GoodwillExperimentVerdict } from "./experiments.js";
export { validateExperimentPlan, validateExperimentObservation, holmRejects, evaluateExperiment } from "./experiments.js";
export type { GoodwillWeightGridPoint, GoodwillWeightSweep } from "./sensitivity.js";
export { evaluateGoodwillWeightGrid } from "./sensitivity.js";
export type { AgentInfluenceDeclaration } from "./agent-policy.js";
export { GOODWILL_AGENT_POLICY_VERSION, renderGoodwillAgentPolicy, influenceDeclarationEvent } from "./agent-policy.js";
export type { GoodwillEvidenceQuery, GoodwillAppendResult, GoodwillLedger } from "./ledger.js";
export { validateGoodwillEvidenceQuery, canonicalGoodwillEvidence } from "./ledger.js";
