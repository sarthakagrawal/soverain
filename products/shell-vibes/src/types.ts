export const WORKFLOW_SCHEMA = "shell-vibes/workflow@1" as const;

export type WorkflowStatus =
  | "initializing"
  | "proposing"
  | "awaiting-review"
  | "reviewed"
  | "schelling"
  | "ready-to-closeout"
  | "closed-out"
  | "refused";

export type DecisionDimension =
  | "scope"
  | "authority"
  | "architecture"
  | "privacy"
  | "data"
  | "cost"
  | "risk"
  | "workflow"
  | "outcome";

export const DECISION_DIMENSIONS: readonly DecisionDimension[] = Object.freeze([
  "scope",
  "authority",
  "architecture",
  "privacy",
  "data",
  "cost",
  "risk",
  "workflow",
  "outcome",
]);

export const DECISION_WEIGHTS: Readonly<Record<DecisionDimension, number>> = Object.freeze({
  scope: 3,
  authority: 5,
  architecture: 3,
  privacy: 5,
  data: 3,
  cost: 2,
  risk: 5,
  workflow: 2,
  outcome: 3,
});

export interface DecisionVector {
  readonly scope: string;
  readonly authority: string;
  readonly architecture: string;
  readonly privacy: string;
  readonly data: string;
  readonly cost: string;
  readonly risk: string;
  readonly workflow: string;
  readonly outcome: string;
}

export interface Assumption {
  readonly id: string;
  readonly text: string;
  readonly loadBearing: boolean;
  readonly weight: number;
  readonly alternatives: readonly string[];
  readonly provenance: readonly string[];
}

export interface Proposal {
  readonly id: string;
  readonly title: string;
  readonly summary: string;
  readonly changedAssumptions: readonly string[];
  readonly decisionVector: DecisionVector;
}

export interface ReviewProposition {
  readonly id: string;
  readonly text: string;
  readonly confidence: number;
  readonly assumptionId: string;
  readonly sources: readonly string[];
}

export interface QuestionCandidate {
  readonly id: string;
  readonly prompt: string;
  readonly assumptionId: string;
  readonly plausibleAnswers: readonly {
    readonly answer: string;
    readonly probability: number;
    readonly proposalId: string;
  }[];
  readonly burden: number;
  readonly risk: number;
}

export interface ProposalSet {
  readonly schema: "shell-vibes/proposal-set@1";
  readonly recommendationId: string;
  readonly assumptions: readonly Assumption[];
  readonly proposals: readonly Proposal[];
  readonly propositions: readonly ReviewProposition[];
  readonly questions: readonly QuestionCandidate[];
}

export type ReviewVerdict = "true" | "partly" | "wrong" | "unanswered";

export interface PropositionReview {
  readonly propositionId: string;
  readonly verdict: ReviewVerdict;
  readonly correction: string;
  readonly note: string;
  readonly revealedConfidence: boolean;
}

export interface ReviewDocument {
  readonly schema: "shell-vibes/review@1";
  readonly runId: string;
  readonly revision: number;
  readonly predecessorDigest: string | null;
  readonly requestDigest: string;
  readonly proposalSetDigest: string;
  readonly contextManifestDigest: string;
  readonly baseTree: string;
  readonly selectedProposalId: string | null;
  readonly propositions: readonly PropositionReview[];
  readonly generalNote: string;
  readonly sealed: boolean;
  readonly actor: "human-user";
  readonly updatedAt: string;
}

export interface WorkflowState {
  readonly schema: typeof WORKFLOW_SCHEMA;
  readonly runId: string;
  readonly status: WorkflowStatus;
  readonly revision: number;
  readonly createdAt: string;
  readonly updatedAt: string;
  readonly baseHead: string;
  readonly baseTree: string;
  readonly requestDigest: string;
  readonly proposalSetDigest: string | null;
  readonly contextManifestDigest: string | null;
  readonly privacyStatus:
    | "advisory"
    | "privacy-not-certified"
    | "native-candidate-unratified"
    | "native-certified-linux";
  readonly limitations: readonly string[];
}

export interface SchellingDimension {
  readonly dimension: DecisionDimension;
  readonly status: "stable" | "contested" | "unknown";
  readonly acceptedValue: string | null;
  readonly alternatives: readonly string[];
  readonly evidence: readonly string[];
}

export interface SchellingReport {
  readonly schema: "shell-vibes/schelling-report@1";
  readonly runId: string;
  readonly generatedAt: string;
  readonly reviewRevision: number | null;
  readonly pointIdentified: boolean;
  readonly status: "pre-review" | "reviewed";
  readonly dimensions: readonly SchellingDimension[];
  readonly nextQuestion: { readonly id: string; readonly prompt: string; readonly score: number } | null;
  readonly nonClaims: readonly string[];
}

function record(value: unknown, label: string): Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) throw new Error(`${label} must be an object`);
  return value as Record<string, unknown>;
}

function stringField(value: Record<string, unknown>, key: string, label: string): string {
  if (typeof value[key] !== "string" || value[key] === "") throw new Error(`${label}.${key} must be a non-empty string`);
  return value[key];
}

function stringArray(value: unknown, label: string): readonly string[] {
  if (!Array.isArray(value) || value.some((item) => typeof item !== "string")) throw new Error(`${label} must be a string array`);
  return Object.freeze([...value]);
}

export function parseProposalSet(value: unknown): ProposalSet {
  const root = record(value, "proposal set");
  if (root.schema !== "shell-vibes/proposal-set@1") throw new Error("proposal set has the wrong schema");
  const recommendationId = stringField(root, "recommendationId", "proposal set");
  if (!Array.isArray(root.assumptions) || !Array.isArray(root.proposals) || !Array.isArray(root.propositions) || !Array.isArray(root.questions)) {
    throw new Error("proposal set arrays are missing");
  }
  const assumptions = root.assumptions.map((raw, index): Assumption => {
    const item = record(raw, `assumptions[${index}]`);
    const weight = item.weight;
    if (typeof item.loadBearing !== "boolean" || typeof weight !== "number" || !Number.isFinite(weight) || weight < 0) {
      throw new Error(`assumptions[${index}] has invalid loadBearing or weight`);
    }
    return Object.freeze({
      id: stringField(item, "id", `assumptions[${index}]`),
      text: stringField(item, "text", `assumptions[${index}]`),
      loadBearing: item.loadBearing,
      weight,
      alternatives: stringArray(item.alternatives, `assumptions[${index}].alternatives`),
      provenance: stringArray(item.provenance, `assumptions[${index}].provenance`),
    });
  });
  const proposals = root.proposals.map((raw, index): Proposal => {
    const item = record(raw, `proposals[${index}]`);
    const vectorRaw = record(item.decisionVector, `proposals[${index}].decisionVector`);
    const decisionVector = Object.fromEntries(DECISION_DIMENSIONS.map((dimension) => [
      dimension,
      stringField(vectorRaw, dimension, `proposals[${index}].decisionVector`),
    ])) as unknown as DecisionVector;
    return Object.freeze({
      id: stringField(item, "id", `proposals[${index}]`),
      title: stringField(item, "title", `proposals[${index}]`),
      summary: stringField(item, "summary", `proposals[${index}]`),
      changedAssumptions: stringArray(item.changedAssumptions, `proposals[${index}].changedAssumptions`),
      decisionVector: Object.freeze(decisionVector),
    });
  });
  if (proposals.length < 2 || proposals.length > 4) throw new Error("proposal set must contain two to four proposals");
  if (!proposals.some((proposal) => proposal.id === recommendationId)) throw new Error("recommendationId does not name a proposal");
  const assumptionIds = new Set(assumptions.map((item) => item.id));
  const proposalIds = new Set(proposals.map((item) => item.id));
  if (assumptionIds.size !== assumptions.length || proposalIds.size !== proposals.length) throw new Error("proposal or assumption ids are not unique");
  for (const proposal of proposals) for (const id of proposal.changedAssumptions) if (!assumptionIds.has(id)) throw new Error(`unknown changed assumption ${id}`);
  const propositions = root.propositions.map((raw, index): ReviewProposition => {
    const item = record(raw, `propositions[${index}]`);
    if (typeof item.confidence !== "number" || item.confidence < 0 || item.confidence > 1) throw new Error(`propositions[${index}].confidence is invalid`);
    const assumptionId = stringField(item, "assumptionId", `propositions[${index}]`);
    if (!assumptionIds.has(assumptionId)) throw new Error(`unknown proposition assumption ${assumptionId}`);
    return Object.freeze({
      id: stringField(item, "id", `propositions[${index}]`),
      text: stringField(item, "text", `propositions[${index}]`),
      confidence: item.confidence,
      assumptionId,
      sources: stringArray(item.sources, `propositions[${index}].sources`),
    });
  });
  const propositionIds = new Set(propositions.map((item) => item.id));
  if (propositionIds.size !== propositions.length) throw new Error("proposition ids are not unique");
  const questions = root.questions.map((raw, index): QuestionCandidate => {
    const item = record(raw, `questions[${index}]`);
    const assumptionId = stringField(item, "assumptionId", `questions[${index}]`);
    if (!assumptionIds.has(assumptionId)) throw new Error(`unknown question assumption ${assumptionId}`);
    if (!Array.isArray(item.plausibleAnswers) || item.plausibleAnswers.length < 2) throw new Error(`questions[${index}] needs plausible answers`);
    const plausibleAnswers = item.plausibleAnswers.map((rawAnswer, answerIndex) => {
      const answer = record(rawAnswer, `questions[${index}].plausibleAnswers[${answerIndex}]`);
      if (typeof answer.probability !== "number" || answer.probability < 0 || answer.probability > 1) throw new Error("question probability is invalid");
      const proposalId = stringField(answer, "proposalId", "plausible answer");
      if (!proposalIds.has(proposalId)) throw new Error(`unknown answer proposal ${proposalId}`);
      return Object.freeze({ answer: stringField(answer, "answer", "plausible answer"), probability: answer.probability, proposalId });
    });
    const total = plausibleAnswers.reduce((sum, answer) => sum + answer.probability, 0);
    if (Math.abs(total - 1) > 1e-6) throw new Error(`questions[${index}] probabilities must sum to one`);
    if (typeof item.burden !== "number" || typeof item.risk !== "number") throw new Error(`questions[${index}] burden and risk must be numbers`);
    return Object.freeze({
      id: stringField(item, "id", `questions[${index}]`),
      prompt: stringField(item, "prompt", `questions[${index}]`),
      assumptionId,
      plausibleAnswers: Object.freeze(plausibleAnswers),
      burden: item.burden,
      risk: item.risk,
    });
  });
  return Object.freeze({ schema: "shell-vibes/proposal-set@1", recommendationId, assumptions: Object.freeze(assumptions), proposals: Object.freeze(proposals), propositions: Object.freeze(propositions), questions: Object.freeze(questions) });
}
