import { DECISION_DIMENSIONS, DECISION_WEIGHTS, type DecisionVector, type ProposalSet, type QuestionCandidate } from "./types.ts";

function tokens(value: string): Set<string> {
  return new Set(value.toLocaleLowerCase("en-US").match(/[a-z0-9]+/g) ?? []);
}

export function textualJaccardDistance(left: string, right: string): number {
  const a = tokens(left);
  const b = tokens(right);
  const union = new Set([...a, ...b]);
  if (union.size === 0) return 0;
  let intersection = 0;
  for (const token of a) if (b.has(token)) intersection += 1;
  return 1 - intersection / union.size;
}

export function decisionDistance(left: DecisionVector, right: DecisionVector): number {
  let numerator = 0;
  let denominator = 0;
  for (const dimension of DECISION_DIMENSIONS) {
    const weight = DECISION_WEIGHTS[dimension];
    denominator += weight;
    if (left[dimension].trim().toLocaleLowerCase("en-US") !== right[dimension].trim().toLocaleLowerCase("en-US")) numerator += weight;
  }
  return denominator === 0 ? 0 : numerator / denominator;
}

export function scoreQuestion(question: QuestionCandidate, proposals: ProposalSet): number {
  const baseline = proposals.proposals.find((proposal) => proposal.id === proposals.recommendationId);
  if (baseline === undefined) throw new Error("recommendation is missing");
  const expectedDistance = question.plausibleAnswers.reduce((total, answer) => {
    const candidate = proposals.proposals.find((proposal) => proposal.id === answer.proposalId);
    if (candidate === undefined) throw new Error(`question references unknown proposal ${answer.proposalId}`);
    return total + answer.probability * decisionDistance(baseline.decisionVector, candidate.decisionVector);
  }, 0);
  // A question that cannot preserve or reverse the currently recommended
  // branch is a future-branch question. Keep its signal for power users, but
  // do not let large downstream differences crowd out the reachable choice.
  const reachableNow = question.plausibleAnswers.some((answer) => answer.proposalId === proposals.recommendationId);
  const reachability = reachableNow ? 1 : 0.2;
  return expectedDistance * reachability - 0.08 * question.burden - 0.12 * question.risk;
}

export function rankedQuestions(proposals: ProposalSet): readonly { readonly question: QuestionCandidate; readonly score: number }[] {
  return Object.freeze(proposals.questions.map((question) => ({ question, score: scoreQuestion(question, proposals) })).sort((left, right) => right.score - left.score || left.question.id.localeCompare(right.question.id)));
}
