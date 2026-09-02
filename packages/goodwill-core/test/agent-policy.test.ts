import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { goodwillDigest, influenceDeclarationEvent, renderGoodwillAgentPolicy, validateGoodwillEvent, type PrincipleRef } from "../src/index.ts";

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

  test("validates this extraction's exact influence receipt", () => {
    const path = join(import.meta.dir, "../influences/goodwill-core-extraction.json");
    const event = validateGoodwillEvent(JSON.parse(readFileSync(path, "utf8")));
    expect(event.schema).toBe("goodwill-event@1");
    expect(event.target.kind).toBe("principle");
    if (event.target.kind === "principle") {
      expect(event.target.principle).toMatchObject({ displayLabel: "b&w-thinking", handle: "b-and-w-thinking", revision: "def-v4", digest: "2ff39e613c6ca89dd6575f64e4203a612d93fc67b0ba3fbc56b8cb1261099827" });
    }
    expect(event.actorPrincipal).toBe("codex/root/goodwill-core-extraction");
    expect(event.work.workId).toBe("change:goodwill-core-extraction");
    expect(event.rationale).toContain("Edit direction: clarify.");
    expect(event.otherInfluences.length).toBeGreaterThan(5);
  });
});
