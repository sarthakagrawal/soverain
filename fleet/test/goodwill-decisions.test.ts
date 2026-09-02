import { describe, expect, test } from "bun:test";
import { goodwillDigest } from "@soverain/goodwill-core";
import { createDecisionPacket, createDecisionReceipt, protectedControllerHandoff, validateDecisionPacket } from "../src/goodwill/decisions.ts";

const digest = goodwillDigest("x");
function packet(protection: "unprotected" | "receipt-gated" | "governance" = "unprotected") {
  return createDecisionPacket({ schema: "fleet-decision-packet@2", packetId: "packet:one", question: "Should Fleet accept this exact shadow adapter change?", recommendation: "approve", expectedBenefit: "Adds deterministic evidence without changing authority.", summary: "The candidate adds one shadow-only evidence adapter and its tests. It cannot grant authority or invoke promotion.", evidence: ["All structural tests pass."], counterarguments: ["No real revenue data exists yet."], uncertainty: "Observational only", sensitivity: "Stable across the approved grid", baseCommit: digest, candidateDigest: digest, exactPaths: ["fleet/src/goodwill/example.ts"], displayPaths: ["fleet/src/goodwill"], novelChangedLines: 42, relocatedLines: 1000, relocationEvidenceDigest: digest, exactChangeManifestDigest: digest, proposalDigest: digest, auditDigest: digest, gateEvidenceDigest: digest, nonce: "nonce:one", enforcement: "not-applicable", protection, ...(protection === "receipt-gated" ? { protectedChangeId: "goodwill-public" } : {}), rollback: "Remove the shadow adapter.", createdAt: "2026-08-19T10:00:00Z", expiresAt: "2026-08-19T11:00:00Z" });
}
describe("Fleet Goodwill decision contract", () => {
  test("records an exact unprotected decision within one minute", () => { const item = packet(); const receipt = createDecisionReceipt({ packet: item, requestedDecision: "approve", principal: "primary-superuser", reason: "Evidence is sufficient.", decisionDurationMs: 12_000, decidedAt: "2026-08-19T10:00:12Z" }); expect(receipt.decision).toBe("approve"); expect(receipt.packetDigest).toBe(item.packetDigest); });
  test("fails slow, governance, and unsigned protected approval closed", () => {
    expect(createDecisionReceipt({ packet: packet(), requestedDecision: "approve", principal: "user", reason: "slow", decisionDurationMs: 60_000, decidedAt: "2026-08-19T10:01:00Z" }).decision).toBe("insufficient");
    expect(createDecisionReceipt({ packet: packet("governance"), requestedDecision: "approve", principal: "user", reason: "governance", decisionDurationMs: 1, decidedAt: "2026-08-19T10:00:01Z" }).decision).toBe("insufficient");
    expect(createDecisionReceipt({ packet: packet("receipt-gated"), requestedDecision: "approve", principal: "user", reason: "unsigned", decisionDurationMs: 1, decidedAt: "2026-08-19T10:00:01Z" }).decision).toBe("insufficient");
  });
  test("handoff can only verify an exact signed receipt-gated approval", () => { const item = packet("receipt-gated"); const receipt = createDecisionReceipt({ packet: item, requestedDecision: "approve", principal: "user", reason: "signed", decisionDurationMs: 1, decidedAt: "2026-08-19T10:00:01Z", signature: { algorithm: "ssh-ed25519", namespace: "test", signature: "-----BEGIN SSH SIGNATURE-----\nfixture\n-----END SSH SIGNATURE-----\n" } }); expect(protectedControllerHandoff(item, receipt)).toEqual(["bun", "run", "fleet:protected-change", "--", "verify", "--change", "goodwill-public"]); });
  test("rejects broadened paths and unknown packet fields", () => {
    const { packetDigest: ignored, ...base } = packet(); void ignored;
    expect(() => createDecisionPacket({ ...base, exactPaths: ["../AGENTS.md"] })).toThrow("repository-relative");
    const body = { ...packet() } as Record<string, unknown>; delete body["packetDigest"]; body["surprise"] = true;
    expect(() => createDecisionPacket(body as never)).toThrow("is not allowed");
  });

  test("accepts an exact v1 packet read-only while emitting v2", () => {
    const current = packet();
    const legacyBody = { ...current, schema: "fleet-decision-packet@1", changedLines: 42 } as Record<string, unknown>;
    for (const key of ["packetDigest", "displayPaths", "novelChangedLines", "relocatedLines", "relocationEvidenceDigest", "exactChangeManifestDigest"]) delete legacyBody[key];
    const legacy = { ...legacyBody, packetDigest: goodwillDigest(legacyBody) };
    const validated = validateDecisionPacket(legacy as never);
    expect(validated.schema).toBe("fleet-decision-packet@1");
    expect(createDecisionReceipt({ packet: validated, requestedDecision: "approve", principal: "user", reason: "legacy", decisionDurationMs: 1, decidedAt: "2026-08-19T10:00:01Z" }).decision).toBe("insufficient");
    expect(current.schema).toBe("fleet-decision-packet@2");
  });
});
