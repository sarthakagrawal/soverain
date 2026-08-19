import { decisionDistance, rankedQuestions } from "./decision-distance.ts";
import type { ProposalSet, ReviewDocument, SchellingDimension, SchellingReport } from "./types.ts";
import { DECISION_DIMENSIONS } from "./types.ts";

export function computeSchelling(runId: string, proposals: ProposalSet, review: ReviewDocument | null, now = new Date().toISOString()): SchellingReport {
  const selected = review?.selectedProposalId === null || review?.selectedProposalId === undefined
    ? null
    : proposals.proposals.find((proposal) => proposal.id === review.selectedProposalId) ?? null;
  const baseline = proposals.proposals.find((proposal) => proposal.id === proposals.recommendationId)!;
  const correctionByAssumption = new Map<string, string[]>();
  if (review !== null) {
    for (const answer of review.propositions) {
      if (answer.verdict === "unanswered") continue;
      const proposition = proposals.propositions.find((candidate) => candidate.id === answer.propositionId);
      if (proposition === undefined) continue;
      const list = correctionByAssumption.get(proposition.assumptionId) ?? [];
      list.push(`${answer.verdict}${answer.correction === "" ? "" : `: ${answer.correction}`}`);
      correctionByAssumption.set(proposition.assumptionId, list);
    }
  }
  const dimensions: SchellingDimension[] = DECISION_DIMENSIONS.map((dimension) => {
    const values = [...new Set(proposals.proposals.map((proposal) => proposal.decisionVector[dimension]))];
    const relevantCorrections = proposals.assumptions.flatMap((assumption) => correctionByAssumption.get(assumption.id) ?? []);
    const status = review === null || selected === null
      ? "unknown"
      : values.length === 1 || proposals.proposals.every((proposal) => decisionDistance(selected.decisionVector, proposal.decisionVector) < 0.01 || proposal.decisionVector[dimension] === selected.decisionVector[dimension])
        ? "stable"
        : "contested";
    return Object.freeze({
      dimension,
      status,
      acceptedValue: selected?.decisionVector[dimension] ?? null,
      alternatives: Object.freeze(values.filter((value) => value !== selected?.decisionVector[dimension])),
      evidence: Object.freeze(relevantCorrections),
    });
  });
  const ranked = rankedQuestions(proposals);
  const answered = new Set(review?.propositions.filter((entry) => entry.verdict !== "unanswered").map((entry) => proposals.propositions.find((candidate) => candidate.id === entry.propositionId)?.assumptionId).filter((value): value is string => value !== undefined) ?? []);
  const next = ranked.find((entry) => !answered.has(entry.question.assumptionId)) ?? ranked[0] ?? null;
  const reviewed = review !== null && review.sealed && selected !== null;
  const loadBearingReviewed = proposals.assumptions.filter((assumption) => assumption.loadBearing).every((assumption) => answered.has(assumption.id));
  return Object.freeze({
    schema: "shell-vibes/schelling-report@1",
    runId,
    generatedAt: now,
    reviewRevision: review?.revision ?? null,
    pointIdentified: reviewed && loadBearingReviewed && dimensions.every((entry) => entry.status !== "unknown"),
    status: reviewed ? "reviewed" : "pre-review",
    dimensions: Object.freeze(dimensions),
    nextQuestion: next === null ? null : Object.freeze({ id: next.question.id, prompt: next.question.prompt, score: next.score }),
    nonClaims: Object.freeze([
      "Agent agreement is not user evidence.",
      "A Schelling point is reviewed counterfactual stability, not a universal truth.",
      `Textual difference is telemetry; consequential decision distance governs question selection from baseline ${baseline.id}.`,
      "Background conclusions remain unpromoted candidates and cannot change permission or approval.",
    ]),
  });
}
