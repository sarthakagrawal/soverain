import { describe, expect, test } from "bun:test";
import * as goodwill from "@soverain/goodwill-core";

const PUBLIC_VALUES = [
  "GOODWILL_AGENT_POLICY_VERSION", "GOODWILL_SCHEMAS", "GoodwillValidationError", "ONE",
  "REQUIRED_GOODWILL_PROHIBITED_USES", "ZERO", "add", "canonicalJson", "compare",
  "canonicalGoodwillEvidence", "createGoodwillEvaluator", "divide", "evaluateExperiment", "evaluateGoodwill",
  "evaluateGoodwillWeightGrid", "goodwillDigest", "holmRejects", "influenceDeclarationEvent",
  "isSha256", "isUtcTimestamp", "maximum", "minimum", "multiply", "negate", "parseRational",
  "policyDigest", "rational", "rationalToNumber", "renderGoodwillAgentPolicy", "subtract",
  "validateExperimentObservation", "validateExperimentPlan", "validateGoodwillEvent",
  "validateGoodwillEvidenceQuery", "validateGoodwillPolicy", "validateGoodwillSnapshot",
] as const;

describe("Goodwill public contract", () => {
  test("exports its complete flat surface and no Fleet authority", () => {
    expect(Object.keys(goodwill).sort()).toEqual([...PUBLIC_VALUES].sort());
    for (const forbidden of ["ground", "grant", "promote", "activate", "deploy", "FleetDecisionPacket"]) expect(goodwill).not.toHaveProperty(forbidden);
  });

  test("pins locale-independent canonical bytes", () => {
    const value = { "é": 1, z: 2, a: 3, "😀": 4 };
    expect(goodwill.canonicalJson(value)).toBe('{"a":3,"z":2,"é":1,"😀":4}');
    expect(goodwill.goodwillDigest(value)).toBe("f63d3965ad6e7a50c1728cd19e9187725fb702cb7ff7b9df20abfee1204e8dbd");
  });
});
