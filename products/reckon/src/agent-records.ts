import { createHash } from "node:crypto";

import { canonicalJson } from "@soverain/private-store";

export const AGENT_TOOLS = [
  "dispatch_child",
  "search_public",
  "query_private",
  "observe_browser",
  "read_calendar",
  "draft_action",
] as const;

export type AgentToolName = typeof AGENT_TOOLS[number];

export const ACTION_KINDS = [
  "purchase",
  "booking",
  "cancellation",
  "refill-request",
  "message",
  "email",
  "calendar",
] as const;

export type ActionKind = typeof ACTION_KINDS[number];

export interface AgentBudget {
  readonly tokens: number;
  readonly elapsedMs: number;
}

export interface AgentEnvelope {
  readonly schema: "soverain/reckon-agent-envelope@1";
  readonly rootTaskId: string;
  readonly nodeId: string;
  readonly parentNodeId: string | null;
  readonly parentGoalDigest: string | null;
  readonly goal: string;
  readonly sourceScopes: readonly string[];
  readonly tools: readonly AgentToolName[];
  readonly deadline: string;
  readonly budget: AgentBudget;
  readonly depth: number;
  readonly maxChildren: number;
}

export interface EvidenceItem {
  readonly sourceId: string;
  readonly sourceUrl: string | null;
  readonly retrievedAt: string;
  readonly contentDigest: string;
  readonly claim: string;
}

export interface EvidenceBundle {
  readonly schema: "soverain/reckon-evidence-bundle@1";
  readonly items: readonly EvidenceItem[];
  readonly unknowns: readonly string[];
  readonly criticNodeId: string | null;
  readonly digest: string;
}

export interface EffectCeiling {
  readonly maxRequests: number;
  readonly maxAmountMinor: number | null;
  readonly currency: string | null;
  readonly allowedOrigins: readonly string[];
}

export interface ActionProposal {
  readonly schema: "soverain/reckon-action-proposal@1";
  readonly proposalId: string;
  readonly taskId: string;
  readonly kind: ActionKind;
  readonly adapter: string;
  readonly exactPayloadBase64: string;
  readonly expectedTerms: Readonly<Record<string, string>>;
  readonly connectorScopes: readonly string[];
  readonly effectCeiling: EffectCeiling;
  readonly idempotencyKey: string;
  readonly preparedAt: string;
  readonly expiresAt: string;
  readonly digest: string;
}

export interface DecisionCard {
  readonly schema: "soverain/reckon-decision-card@1";
  readonly cardId: string;
  readonly taskId: string;
  readonly bullets: readonly string[];
  readonly proposal: ActionProposal | ProcessPatch;
  readonly evidence: EvidenceBundle;
  readonly createdAt: string;
  readonly expiresAt: string;
  readonly digest: string;
}

export interface ProcessRecord {
  readonly schema: "soverain/reckon-process@1";
  readonly processId: string;
  readonly level: "feedback" | "task" | "project" | "context" | "kind" | "global";
  readonly scopeId: string;
  readonly instructions: readonly ProcessInstruction[];
  readonly createdAt: string;
  readonly digest: string;
}

export interface ProcessInstruction {
  readonly id: string;
  readonly text: string;
  readonly supersedes: readonly string[];
}

export interface ProcessPatch {
  readonly schema: "soverain/reckon-process-patch@1";
  readonly patchId: string;
  readonly processId: string;
  readonly baseProcessDigest: string;
  readonly operations: readonly (
    | { readonly op: "add"; readonly instruction: ProcessInstruction }
    | { readonly op: "remove"; readonly instructionId: string }
  )[];
  readonly rationale: string;
  readonly digest: string;
}

export interface DisclosureFact {
  readonly handle: string;
  readonly sourceDigest: string;
  readonly disclosedFields: readonly string[];
  readonly factDigest: string;
}

export interface DisclosureManifest {
  readonly schema: "soverain/reckon-disclosure-manifest@1";
  readonly taskId: string;
  readonly promptDigest: string;
  readonly facts: readonly DisclosureFact[];
  readonly omittedClasses: readonly string[];
  readonly createdAt: string;
  readonly digest: string;
}

export function digestOf(value: unknown): string {
  return createHash("sha256").update(canonicalJson(value), "utf8").digest("hex");
}

function digestRecord<T extends { readonly digest: string }>(record: T): string {
  const { digest: _discarded, ...payload } = record;
  return digestOf(payload);
}

function utc(value: string, label: string): void {
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{3})?Z$/.test(value) || !Number.isFinite(Date.parse(value))) {
    throw new Error(`${label} must be an ISO UTC timestamp`);
  }
}

function nonEmpty(value: string, label: string): void {
  if (value.trim() === "") throw new Error(`${label} must not be empty`);
}

function unique(values: readonly string[], label: string): void {
  if (new Set(values).size !== values.length) throw new Error(`${label} must not contain duplicates`);
}

function canonicalHttpsOrigin(value: string, label: string): void {
  const url = new URL(value);
  if (url.origin !== value || url.protocol !== "https:" || url.username !== "" || url.password !== "") {
    throw new Error(`${label} must be a canonical HTTPS origin`);
  }
}

export function makeEvidenceBundle(input: Omit<EvidenceBundle, "schema" | "digest">): EvidenceBundle {
  for (const [index, item] of input.items.entries()) {
    nonEmpty(item.sourceId, `evidence item ${String(index)} sourceId`);
    nonEmpty(item.claim, `evidence item ${String(index)} claim`);
    utc(item.retrievedAt, `evidence item ${String(index)} retrievedAt`);
    if (!/^[0-9a-f]{64}$/.test(item.contentDigest)) throw new Error("Evidence content digest is invalid");
  }
  const record: EvidenceBundle = { schema: "soverain/reckon-evidence-bundle@1", ...input, digest: "" };
  return { ...record, digest: digestRecord(record) };
}

export function assertEvidenceBundle(record: EvidenceBundle): void {
  const rebuilt = makeEvidenceBundle({ items: record.items, unknowns: record.unknowns, criticNodeId: record.criticNodeId });
  if (rebuilt.digest !== record.digest) throw new Error("Evidence bundle digest does not match its content");
}

export function makeActionProposal(input: Omit<ActionProposal, "schema" | "digest">): ActionProposal {
  if (!ACTION_KINDS.includes(input.kind)) throw new Error("Action kind is unsupported");
  nonEmpty(input.proposalId, "proposalId");
  nonEmpty(input.taskId, "taskId");
  nonEmpty(input.adapter, "adapter");
  nonEmpty(input.idempotencyKey, "idempotencyKey");
  utc(input.preparedAt, "preparedAt");
  utc(input.expiresAt, "expiresAt");
  if (Date.parse(input.expiresAt) <= Date.parse(input.preparedAt)) throw new Error("Action proposal expiry must follow preparation");
  if (!Number.isInteger(input.effectCeiling.maxRequests) || input.effectCeiling.maxRequests < 1) throw new Error("Action proposal requires a positive request ceiling");
  if (input.effectCeiling.maxAmountMinor !== null && (!Number.isInteger(input.effectCeiling.maxAmountMinor) || input.effectCeiling.maxAmountMinor < 0)) {
    throw new Error("Action proposal amount ceiling is invalid");
  }
  if (input.effectCeiling.allowedOrigins.length === 0) throw new Error("Action proposal requires an allowed origin");
  unique(input.connectorScopes, "connectorScopes");
  unique(input.effectCeiling.allowedOrigins, "allowedOrigins");
  for (const origin of input.effectCeiling.allowedOrigins) canonicalHttpsOrigin(origin, "allowed origin");
  if (!Object.values(input.expectedTerms).every((value) => typeof value === "string")) throw new Error("Action proposal expected terms must be strings");
  const record: ActionProposal = { schema: "soverain/reckon-action-proposal@1", ...input, digest: "" };
  return { ...record, digest: digestRecord(record) };
}

export function assertActionProposal(record: ActionProposal): void {
  const rebuilt = makeActionProposal({
    proposalId: record.proposalId,
    taskId: record.taskId,
    kind: record.kind,
    adapter: record.adapter,
    exactPayloadBase64: record.exactPayloadBase64,
    expectedTerms: record.expectedTerms,
    connectorScopes: record.connectorScopes,
    effectCeiling: record.effectCeiling,
    idempotencyKey: record.idempotencyKey,
    preparedAt: record.preparedAt,
    expiresAt: record.expiresAt,
  });
  if (rebuilt.digest !== record.digest) throw new Error("Action proposal digest does not match its content");
}

const SEGMENTER = new Intl.Segmenter("en", { granularity: "word" });

export function wordLikeCount(text: string): number {
  let count = 0;
  for (const segment of SEGMENTER.segment(text)) if (segment.isWordLike) count += 1;
  return count;
}

export function makeDecisionCard(input: Omit<DecisionCard, "schema" | "digest">): DecisionCard {
  if (input.bullets.length < 1 || input.bullets.length > 3) throw new Error("A decision card requires one to three bullets");
  for (const bullet of input.bullets) {
    nonEmpty(bullet, "decision card bullet");
    const words = wordLikeCount(bullet);
    if (words > 15) throw new Error(`Decision card bullet contains ${String(words)} word-like tokens; maximum 15`);
  }
  if (input.proposal.schema === "soverain/reckon-action-proposal@1") assertActionProposal(input.proposal);
  else assertProcessPatch(input.proposal);
  assertEvidenceBundle(input.evidence);
  utc(input.createdAt, "createdAt");
  utc(input.expiresAt, "expiresAt");
  if (input.proposal.schema === "soverain/reckon-action-proposal@1") {
    if (input.taskId !== input.proposal.taskId) throw new Error("Decision card and proposal task ids differ");
    if (input.expiresAt !== input.proposal.expiresAt) throw new Error("Decision card expiry must equal proposal expiry");
  } else if (Date.parse(input.expiresAt) <= Date.parse(input.createdAt)) throw new Error("Process decision card expiry must follow creation");
  const record: DecisionCard = { schema: "soverain/reckon-decision-card@1", ...input, digest: "" };
  return { ...record, digest: digestRecord(record) };
}

export function assertDecisionCard(record: DecisionCard): void {
  const rebuilt = makeDecisionCard({
    cardId: record.cardId,
    taskId: record.taskId,
    bullets: record.bullets,
    proposal: record.proposal,
    evidence: record.evidence,
    createdAt: record.createdAt,
    expiresAt: record.expiresAt,
  });
  if (rebuilt.digest !== record.digest) throw new Error("Decision card digest does not match its content");
}

export function makeAgentEnvelope(input: Omit<AgentEnvelope, "schema">): AgentEnvelope {
  nonEmpty(input.rootTaskId, "rootTaskId");
  nonEmpty(input.nodeId, "nodeId");
  nonEmpty(input.goal, "goal");
  utc(input.deadline, "deadline");
  unique(input.sourceScopes, "sourceScopes");
  unique(input.tools, "tools");
  for (const scope of input.sourceScopes) nonEmpty(scope, "source scope");
  if (input.tools.some((tool) => !AGENT_TOOLS.includes(tool))) throw new Error("Agent envelope names an unsupported tool");
  if (!Number.isInteger(input.depth) || input.depth < 0 || input.depth > 3) throw new Error("Agent depth must be between zero and three");
  if (!Number.isInteger(input.maxChildren) || input.maxChildren < 0 || input.maxChildren > 4) throw new Error("Agent maxChildren must be between zero and four");
  if (!Number.isInteger(input.budget.tokens) || input.budget.tokens < 1) throw new Error("Agent token budget must be positive");
  if (!Number.isInteger(input.budget.elapsedMs) || input.budget.elapsedMs < 1 || input.budget.elapsedMs > 30 * 60_000) throw new Error("Agent elapsed budget is invalid");
  if (input.depth === 0 && (input.parentNodeId !== null || input.parentGoalDigest !== null)) throw new Error("A root envelope cannot name a parent");
  if (input.depth > 0 && (input.parentNodeId === null || input.parentGoalDigest === null)) throw new Error("A child envelope must name its parent and parent goal digest");
  return { ...input, schema: "soverain/reckon-agent-envelope@1" };
}

export function assertChildEnvelope(parent: AgentEnvelope, child: AgentEnvelope): void {
  makeAgentEnvelope(child);
  if (child.rootTaskId !== parent.rootTaskId) throw new Error("Child root task differs from its parent");
  if (child.parentNodeId !== parent.nodeId) throw new Error("Child parent node id does not match");
  if (child.parentGoalDigest !== digestOf(parent.goal)) throw new Error("Child parent goal digest does not match");
  if (child.nodeId === parent.nodeId) throw new Error("Child node id must differ from its parent");
  const childGoalPrefix = `${parent.goal} / `;
  if (!child.goal.startsWith(childGoalPrefix) || child.goal.slice(childGoalPrefix.length).trim() === "") {
    throw new Error("Child goal must be a non-empty path below its parent goal");
  }
  if (child.depth !== parent.depth + 1) throw new Error("Child depth must advance exactly one level");
  if (Date.parse(child.deadline) >= Date.parse(parent.deadline)) throw new Error("Child deadline must be earlier than its parent deadline");
  if (child.budget.tokens >= parent.budget.tokens || child.budget.elapsedMs >= parent.budget.elapsedMs) throw new Error("Child budget must be strictly smaller than its parent budget");
  /** {<Every child has strictly less fanout authority than its parent, including when every other envelope dimension narrows. ^invariant ^recursive-authority>} */
  if (child.maxChildren >= parent.maxChildren) throw new Error("Child fanout must be strictly narrower than its parent fanout");
  if (child.sourceScopes.some((scope) => !parent.sourceScopes.includes(scope)) || child.sourceScopes.length >= parent.sourceScopes.length) {
    throw new Error("Child source scopes must be a strict subset of its parent scopes");
  }
  if (child.tools.some((tool) => !parent.tools.includes(tool)) || child.tools.length >= parent.tools.length) {
    throw new Error("Child tools must be a strict subset of its parent tools");
  }
}

export function makeProcessRecord(input: Omit<ProcessRecord, "schema" | "digest">): ProcessRecord {
  unique(input.instructions.map((instruction) => instruction.id), "process instruction ids");
  utc(input.createdAt, "createdAt");
  const record: ProcessRecord = { schema: "soverain/reckon-process@1", ...input, digest: "" };
  return { ...record, digest: digestRecord(record) };
}

export function assertProcessRecord(record: ProcessRecord): void {
  const rebuilt = makeProcessRecord({
    processId: record.processId,
    level: record.level,
    scopeId: record.scopeId,
    instructions: record.instructions,
    createdAt: record.createdAt,
  });
  if (rebuilt.digest !== record.digest) throw new Error("Process record digest does not match its content");
}

export function makeProcessPatch(input: Omit<ProcessPatch, "schema" | "digest">): ProcessPatch {
  if (input.operations.length === 0) throw new Error("A process patch requires at least one operation");
  nonEmpty(input.patchId, "process patch id");
  nonEmpty(input.processId, "process id");
  if (!/^[0-9a-f]{64}$/.test(input.baseProcessDigest)) throw new Error("Process patch base digest is invalid");
  nonEmpty(input.rationale, "process patch rationale");
  const record: ProcessPatch = { schema: "soverain/reckon-process-patch@1", ...input, digest: "" };
  return { ...record, digest: digestRecord(record) };
}

export function assertProcessPatch(record: ProcessPatch): void {
  const rebuilt = makeProcessPatch({
    patchId: record.patchId,
    processId: record.processId,
    baseProcessDigest: record.baseProcessDigest,
    operations: record.operations,
    rationale: record.rationale,
  });
  if (rebuilt.digest !== record.digest) throw new Error("Process patch digest does not match its content");
}

export function makeDisclosureManifest(input: Omit<DisclosureManifest, "schema" | "digest">): DisclosureManifest {
  nonEmpty(input.taskId, "disclosure task id");
  if (!/^[0-9a-f]{64}$/.test(input.promptDigest)) throw new Error("Disclosure prompt digest is invalid");
  unique(input.facts.map((fact) => fact.handle), "disclosure handles");
  unique(input.omittedClasses, "omitted disclosure classes");
  for (const fact of input.facts) {
    nonEmpty(fact.handle, "disclosure handle");
    if (!/^[0-9a-f]{64}$/.test(fact.sourceDigest) || !/^[0-9a-f]{64}$/.test(fact.factDigest)) throw new Error("Disclosure fact digest is invalid");
    unique(fact.disclosedFields, `disclosed fields for ${fact.handle}`);
  }
  utc(input.createdAt, "createdAt");
  const record: DisclosureManifest = { schema: "soverain/reckon-disclosure-manifest@1", ...input, digest: "" };
  return { ...record, digest: digestRecord(record) };
}

export function assertDisclosureManifest(record: DisclosureManifest): void {
  const rebuilt = makeDisclosureManifest({
    taskId: record.taskId,
    promptDigest: record.promptDigest,
    facts: record.facts,
    omittedClasses: record.omittedClasses,
    createdAt: record.createdAt,
  });
  if (rebuilt.digest !== record.digest) throw new Error("Disclosure manifest digest does not match its content");
}
