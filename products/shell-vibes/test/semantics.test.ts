import { describe, expect, test } from "bun:test";

import { decisionDistance, rankedQuestions, textualJaccardDistance } from "../src/decision-distance.ts";
import { extractProposalSet } from "../src/proposal-markup.ts";
import { expandTerms } from "../src/renown-context.ts";
import { loadRoles } from "../src/roles.ts";
import { fixtureProposalSet, repositoryRoot } from "./helpers.ts";

describe("Renown context compiler", () => {
  test("keeps exact, case-family, and authored affects channels distinguishable", () => {
    const expanded = expandTerms(
      ["monochrome", "Monochrome"],
      [
        { name: "monochrome", sense: "visual", definition: "black and white", source: "accepted.rn" },
        { name: "Monochrome", sense: "named-method", definition: "a case-distinct named method", source: "accepted.rn" },
        { name: "review", sense: "workflow", definition: "judgment", source: "accepted.rn" },
      ],
      [{ from: "monochrome", to: "review", relation: "affects", provenance: "human-authored" }],
    );
    expect(expanded.hops.some((hop) => hop.term === "monochrome" && hop.via === "exact")).toBeTrue();
    expect(expanded.hops.some((hop) => hop.term === "Monochrome" && hop.via === "exact")).toBeTrue();
    expect(expanded.hops.some((hop) => hop.term === "review" && hop.via === "authored-affects")).toBeTrue();
    expect(expanded.hops.some((hop) => hop.via === "embedding-candidate")).toBeFalse();
  });

  test("detects cycles and honors deterministic node bounds", () => {
    const records = ["one", "two", "three"].map((name) => ({ name, sense: "test", definition: name, source: "fixture" }));
    const edges = [
      { from: "one", to: "two", relation: "affects" as const, provenance: "fixture" },
      { from: "two", to: "one", relation: "affects" as const, provenance: "fixture" },
      { from: "two", to: "three", relation: "affects" as const, provenance: "fixture" },
    ];
    const cycled = expandTerms(["one"], records, edges, { maxDepth: 4, maxNodes: 8, maxBytes: 4096 });
    expect(cycled.cycles).toContain("two->one");
    const bounded = expandTerms(["one"], records, edges, { maxDepth: 4, maxNodes: 1, maxBytes: 4096 });
    expect(bounded.truncated).toBeTrue();
    expect(bounded.hops).toHaveLength(1);
  });
});

describe("consequential proposal diversity", () => {
  test("cosmetic prose changes score near zero while assumption flips score highly", () => {
    const set = fixtureProposalSet();
    const baseline = set.proposals.find((proposal) => proposal.id === set.recommendationId)!;
    const cosmetic = { ...baseline, summary: "Words utterly unlike the baseline but the same decisions." };
    const alternative = set.proposals.find((proposal) => proposal.id !== baseline.id && proposal.changedAssumptions.length >= 2)!;
    expect(textualJaccardDistance(baseline.summary, cosmetic.summary)).toBeGreaterThan(0.5);
    expect(decisionDistance(baseline.decisionVector, cosmetic.decisionVector)).toBe(0);
    expect(decisionDistance(baseline.decisionVector, alternative.decisionVector)).toBeGreaterThan(0.2);
    expect(rankedQuestions(set)[0]?.score).toBeGreaterThan(rankedQuestions(set).at(-1)?.score ?? Number.NEGATIVE_INFINITY);
  });

  test("asks about the reachable recommendation before a more distant future branch", () => {
    const set = fixtureProposalSet();
    const recommendation = set.proposals.find((proposal) => proposal.id === set.recommendationId)!;
    const alternatives = set.proposals.filter((proposal) => proposal.id !== recommendation.id);
    expect(alternatives.length).toBeGreaterThanOrEqual(2);
    const reachable = { id: "reachable", prompt: "Keep or reverse now?", assumptionId: set.assumptions[0]!.id, plausibleAnswers: [{ answer: "keep", probability: 0.5, proposalId: recommendation.id }, { answer: "reverse", probability: 0.5, proposalId: alternatives[0]!.id }], burden: 0.05, risk: 0.02 };
    const future = { id: "future", prompt: "Which future branch?", assumptionId: set.assumptions[1]!.id, plausibleAnswers: [{ answer: "one", probability: 0.5, proposalId: alternatives[0]!.id }, { answer: "two", probability: 0.5, proposalId: alternatives[1]!.id }], burden: 0.01, risk: 0.01 };
    const ranked = rankedQuestions({ ...set, questions: [future, reachable] });
    expect(ranked[0]?.question.id).toBe("reachable");
  });

  test("rejects model prose without the sealed machine-readable proposal record", () => {
    expect(() => extractProposalSet("## Influence and acknowledgments\nNone.")).toThrow("proposal-set-v1");
  });
});

describe("role separation receipts", () => {
  test("bind seven unique branches and soul digests without repository-local Skills", () => {
    const roles = loadRoles(repositoryRoot, "rewrite-loop/designs/shell-vibes-propose-review-schelling/roles.json");
    const records = Object.values(roles.roles);
    expect(records).toHaveLength(7);
    expect(new Set(records.map((role) => role.branch)).size).toBe(7);
    expect(new Set(records.flatMap((role) => [role.soulMdSha256, role.soulRnSha256])).size).toBe(14);
  });
});
