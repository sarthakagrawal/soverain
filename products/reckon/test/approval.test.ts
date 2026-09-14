import { describe, expect, test } from "bun:test";

import { ApprovalAuthority } from "../src/approval.ts";
import { makeActionProposal, makeDecisionCard, makeEvidenceBundle } from "../src/agent-records.ts";

function card() {
  const preparedAt = "2026-09-02T14:00:00.000Z";
  const expiresAt = "2026-09-02T14:10:00.000Z";
  const proposal = makeActionProposal({
    proposalId: "proposal-1",
    taskId: "task-1",
    kind: "message",
    adapter: "guarded-browser/message@1",
    exactPayloadBase64: Buffer.from("hello").toString("base64"),
    expectedTerms: { recipient: "person-1" },
    connectorScopes: ["message:example"],
    effectCeiling: { maxRequests: 1, maxAmountMinor: null, currency: null, allowedOrigins: ["https://messages.example"] },
    idempotencyKey: "message-1",
    preparedAt,
    expiresAt,
  });
  const evidence = makeEvidenceBundle({ items: [], unknowns: [], criticNodeId: null });
  return makeDecisionCard({ cardId: "card-1", taskId: "task-1", bullets: ["Send hello to the selected recipient."], proposal, evidence, createdAt: preparedAt, expiresAt });
}

describe("signed exact-payload approval receipts", () => {
  test("verifies only against the card, scopes, ceiling, and idempotency key it binds", () => {
    const authority = ApprovalAuthority.generate();
    const decision = card();
    const receipt = authority.issue(decision, "2026-09-02T14:01:00.000Z");
    expect(() => authority.verify(receipt, decision, "2026-09-02T14:02:00.000Z")).not.toThrow();
    expect(() => authority.verify({ ...receipt, idempotencyKey: "changed" }, decision, "2026-09-02T14:02:00.000Z")).toThrow();
  });

  test("rejects expiration, changed cards, and signatures from another authority", () => {
    const authority = ApprovalAuthority.generate();
    const decision = card();
    const receipt = authority.issue(decision, "2026-09-02T14:01:00.000Z");
    expect(() => authority.verify(receipt, decision, "2026-09-02T14:10:00.000Z")).toThrow("expired");
    expect(() => authority.verify(receipt, { ...decision, digest: "b".repeat(64) }, "2026-09-02T14:02:00.000Z")).toThrow();
    expect(() => ApprovalAuthority.generate("other").verify(receipt, decision, "2026-09-02T14:02:00.000Z")).toThrow("key id");
  });

  test("rejects a tampered signature even when the key id and card match exactly", () => {
    // A receipt from another authority (different keyId) is rejected by the
    // keyId check before the signature is ever compared, so it cannot prove
    // the cryptographic check itself does anything. This test keeps the key
    // id, card, scopes, ceiling, and idempotency key all identical to the
    // issuing authority and corrupts only the signature bytes, so only the
    // `verify(...)` call can be the thing that rejects it.
    const authority = ApprovalAuthority.generate();
    const decision = card();
    const receipt = authority.issue(decision, "2026-09-02T14:01:00.000Z");
    const signatureBytes = Buffer.from(receipt.signature, "base64");
    signatureBytes[0] = signatureBytes[0] ^ 0xff;
    const tampered = { ...receipt, signature: signatureBytes.toString("base64") };
    expect(() => authority.verify(tampered, decision, "2026-09-02T14:02:00.000Z")).toThrow("signature is invalid");
  });

  test("exports a verify-only authority without sharing signing authority", () => {
    const authority = ApprovalAuthority.generate();
    const verifier = ApprovalAuthority.import(authority.export(), true);
    const decision = card();
    const receipt = authority.issue(decision, "2026-09-02T14:01:00.000Z");
    expect(() => verifier.verify(receipt, decision, "2026-09-02T14:02:00.000Z")).not.toThrow();
    expect(() => verifier.issue(decision, "2026-09-02T14:01:00.000Z")).toThrow("verify-only");
  });
});
