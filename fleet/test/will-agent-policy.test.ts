import { describe, expect, test } from "bun:test";
import { influenceDeclarationEvent, renderWillAgentPolicy } from "../src/will/agent-policy.ts";
import { willDigest } from "../src/will/canonical.ts";
import { validateWillEvent, type PrincipleRef } from "../src/will/contracts.ts";

const principle: PrincipleRef = { principleId: "principle:b-and-w-thinking", displayLabel: "b&w-thinking", handle: "b-and-w-thinking", revision: "proposed-1", digest: willDigest("principle"), clauses: ["theme-duality", "influence-honesty"] };

describe("Will agent influence policy", () => {
  test("renders the exact principle identity before work starts", () => {
    const policy = renderWillAgentPolicy([principle]);
    expect(policy).toContain("will-agent-policy@1"); expect(policy).toContain("b&w-thinking (b-and-w-thinking)"); expect(policy).toContain("never invent it");
  });

  test("creates a closed, provenance-bearing completion receipt", () => {
    const event = influenceDeclarationEvent({ actorPrincipal: "agent:codex", evaluatorPrincipal: "primary-superuser", work: { workId: "fleet:will", revision: 1, digest: willDigest("work") }, principle, relation: "applied", materiality: "primary", rationale: "The modes and influence disclosure materially shaped the build.", otherInfluences: ["WCAG 2.2"], sourceReceiptDigest: willDigest("direct-human-plan"), emitter: "agent:codex", sequence: 1, observedAt: "2026-08-19T12:00:00Z" });
    expect(validateWillEvent(event)).toEqual(event); expect(event.sourceReceipt.scheme).toBe("will-agent-policy@1"); expect(event.otherInfluences).toEqual(["WCAG 2.2"]);
  });
});
