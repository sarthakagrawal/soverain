import { willDigest } from "./canonical.ts";
import type { WillInfluenceEvent, PrincipleRef, WorkRef } from "./contracts.ts";

export const WILL_AGENT_POLICY_VERSION = "will-agent-policy@1";

export interface AgentInfluenceDeclaration {
  readonly actorPrincipal: string;
  readonly evaluatorPrincipal: string;
  readonly work: WorkRef;
  readonly principle: PrincipleRef;
  readonly relation: WillInfluenceEvent["relation"];
  readonly materiality: WillInfluenceEvent["materiality"];
  readonly rationale: string;
  readonly otherInfluences: readonly string[];
  readonly sourceReceiptDigest: string;
}

export function renderWillAgentPolicy(principles: readonly PrincipleRef[]): string {
  return `# ${WILL_AGENT_POLICY_VERSION}\n\nWill measures design-principle value for an evaluator; it never measures a person's or agent's moral worth and never grants authority.\n\nBefore completing work, disclose every materially influential principle and other material influence. Missing influence evidence makes the result incomplete; never invent it.\n\nPrinciples in scope:\n${principles.map((principle) => `- ${principle.displayLabel} (${principle.handle}) revision ${principle.revision}; digest ${principle.digest}; clauses ${principle.clauses.join(", ")}`).join("\n")}\n`;
}

export function influenceDeclarationEvent(input: AgentInfluenceDeclaration & { readonly emitter: string; readonly sequence: number; readonly observedAt: string }): WillInfluenceEvent {
  if (input.rationale.trim().length === 0) throw new Error("agent influence rationale is required");
  if (input.otherInfluences.some((item) => item.trim().length === 0)) throw new Error("other influence names must be non-empty");
  const identity = { policy: WILL_AGENT_POLICY_VERSION, actor: input.actorPrincipal, work: input.work, principle: input.principle, relation: input.relation, observedAt: input.observedAt };
  return Object.freeze({
    schema: "will-event@1",
    eventId: `agent-influence:${willDigest(identity)}`,
    evaluatorPrincipal: input.evaluatorPrincipal,
    actorPrincipal: input.actorPrincipal,
    work: input.work,
    target: { kind: "principle" as const, principle: input.principle },
    relation: input.relation,
    materiality: input.materiality,
    rationale: input.rationale,
    otherInfluences: Object.freeze([...input.otherInfluences]),
    sourceReceipt: { scheme: WILL_AGENT_POLICY_VERSION, digest: input.sourceReceiptDigest },
    visibility: { scope: input.work.workId, sensitivity: "internal" as const },
    emitter: input.emitter,
    sequence: input.sequence,
    observedAt: input.observedAt,
    idempotencyKey: `agent-influence:${input.actorPrincipal}:${input.work.digest}:${input.principle.digest}`,
  });
}
