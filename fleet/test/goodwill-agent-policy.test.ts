import { describe, expect, test } from "bun:test";
import { influenceDeclarationEvent, renderGoodwillAgentPolicy } from "../src/goodwill/agent-policy.ts";
import { goodwillDigest } from "../src/goodwill/canonical.ts";
import { validateGoodwillEvent, type PrincipleRef } from "../src/goodwill/contracts.ts";

const principle: PrincipleRef = { principleId: "principle:b-and-w-thinking", displayLabel: "b&w-thinking", handle: "b-and-w-thinking", revision: "proposed-1", digest: goodwillDigest("principle"), clauses: ["theme-duality", "influence-honesty"] };

describe("Goodwill agent influence policy", () => {
  test("renders the exact principle identity before work starts", () => {
    const policy = renderGoodwillAgentPolicy([principle]);
    expect(policy).toContain("goodwill-agent-policy@1"); expect(policy).toContain("b&w-thinking (b-and-w-thinking)"); expect(policy).toContain("never invent it");
  });

  test("creates a closed, provenance-bearing completion receipt", () => {
    const event = influenceDeclarationEvent({ actorPrincipal: "agent:codex", evaluatorPrincipal: "primary-superuser", work: { workId: "fleet:goodwill", revision: 1, digest: goodwillDigest("work") }, principle, relation: "applied", materiality: "primary", rationale: "The modes and influence disclosure materially shaped the build.", otherInfluences: ["WCAG 2.2"], sourceReceiptDigest: goodwillDigest("direct-human-plan"), emitter: "agent:codex", sequence: 1, observedAt: "2026-08-19T12:00:00Z" });
    expect(validateGoodwillEvent(event)).toEqual(event); expect(event.sourceReceipt.scheme).toBe("goodwill-agent-policy@1"); expect(event.otherInfluences).toEqual(["WCAG 2.2"]);
  });
});
