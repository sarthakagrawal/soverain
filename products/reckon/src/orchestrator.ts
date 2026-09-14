import { randomUUID } from "node:crypto";

import { ACTION_KINDS, AGENT_TOOLS, assertDecisionCard, assertChildEnvelope, assertEvidenceBundle, digestOf, makeAgentEnvelope, makeDecisionCard, makeEvidenceBundle, type AgentEnvelope, type DecisionCard, type DisclosureManifest, type EvidenceBundle, type EvidenceItem } from "./agent-records.js";
import type { AgentRuntime, AgentRuntimeRequest, RuntimeTool } from "./agent-runtime.js";
import type { PrivateRunContent, RunGraph } from "./run-graph.js";

export interface MissingAccessFinding {
  readonly capability: string;
  readonly reason: string;
  readonly attempted: readonly string[];
  readonly exhausted: true;
}

export type AgentOutcome =
  | { readonly kind: "decision-card"; readonly card: DecisionCard }
  | { readonly kind: "critique"; readonly critique: AgentCritique }
  | { readonly kind: "missing-access"; readonly finding: MissingAccessFinding };

export interface AgentCritique {
  readonly nodeId: string;
  readonly proposalDigest: string;
  readonly evidence: EvidenceBundle;
  readonly digest: string;
}

export interface NodeMaterial {
  readonly prompt: string;
  readonly disclosure: DisclosureManifest;
  readonly content: PrivateRunContent;
  readonly restartCheckpoint?: boolean;
}

export interface AgentToolHost {
  childMaterial(parent: AgentEnvelope, child: AgentEnvelope): Promise<NodeMaterial>;
  searchPublic(envelope: AgentEnvelope, input: unknown): Promise<unknown>;
  queryPrivate(envelope: AgentEnvelope, input: unknown): Promise<unknown>;
  observeBrowser(envelope: AgentEnvelope, input: unknown): Promise<unknown>;
  readCalendar(envelope: AgentEnvelope, input: unknown): Promise<unknown>;
  draftAction(envelope: AgentEnvelope, input: unknown): Promise<unknown>;
}

export interface OrchestratorLimits {
  readonly maxDepth: number;
  readonly maxChildrenPerNode: number;
  readonly maxChildRuns: number;
  readonly rootElapsedMs: number;
}

export const DEFAULT_ORCHESTRATOR_LIMITS: OrchestratorLimits = {
  maxDepth: 3,
  maxChildrenPerNode: 4,
  maxChildRuns: 12,
  rootElapsedMs: 30 * 60_000,
};

export interface RootAgentRequest extends NodeMaterial {
  readonly envelope: AgentEnvelope;
  readonly riskClass: "ordinary" | "medical-administration" | "purchase" | "time-sensitive-booking";
}

interface RootContext {
  readonly startedAt: number;
  readonly limits: OrchestratorLimits;
  childRuns: number;
  readonly childrenByNode: Map<string, number>;
  readonly critiques: Map<string, AgentCritique>;
  readonly riskClass: RootAgentRequest["riskClass"];
}

function record(value: unknown, label: string): Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) throw new Error(`${label} must be an object`);
  return value as Record<string, unknown>;
}

function exactKeys(value: Record<string, unknown>, keys: readonly string[], label: string): void {
  const actual = Object.keys(value).sort();
  const expected = [...keys].sort();
  if (actual.length !== expected.length || actual.some((key, index) => key !== expected[index])) throw new Error(`${label} has unexpected fields`);
}

export function validateAgentOutcome(value: unknown, envelope: AgentEnvelope): AgentOutcome {
  const result = record(value, "agent outcome");
  if (result.kind === "decision-card") {
    exactKeys(result, ["kind", "card"], "agent decision-card outcome");
    const card = result.card as DecisionCard;
    assertDecisionCard(card);
    if (card.taskId !== envelope.rootTaskId) throw new Error("Agent decision card addresses another root task");
    return { kind: "decision-card", card };
  }
  if (result.kind === "critique") {
    exactKeys(result, ["kind", "critique"], "agent critique outcome");
    const critique = record(result.critique, "agent critique");
    exactKeys(critique, ["nodeId", "proposalDigest", "evidence", "digest"], "agent critique");
    if (critique.nodeId !== envelope.nodeId || typeof critique.proposalDigest !== "string" || !/^[0-9a-f]{64}$/.test(critique.proposalDigest) ||
      typeof critique.digest !== "string") throw new Error("Agent critique identity is invalid");
    assertEvidenceBundle(critique.evidence as EvidenceBundle);
    const unsigned = { nodeId: critique.nodeId, proposalDigest: critique.proposalDigest, evidence: critique.evidence };
    if (digestOf(unsigned) !== critique.digest) throw new Error("Agent critique digest does not match its content");
    return { kind: "critique", critique: critique as unknown as AgentCritique };
  }
  if (result.kind === "missing-access") {
    exactKeys(result, ["kind", "finding"], "agent missing-access outcome");
    const finding = record(result.finding, "missing-access finding");
    exactKeys(finding, ["capability", "reason", "attempted", "exhausted"], "missing-access finding");
    if (typeof finding.capability !== "string" || finding.capability.trim() === "" || typeof finding.reason !== "string" || finding.reason.trim() === "" ||
      !Array.isArray(finding.attempted) || !finding.attempted.every((item) => typeof item === "string") || finding.attempted.length === 0 || finding.exhausted !== true) {
      throw new Error("Agent missing-access finding is not precise or does not show exhausted attempts");
    }
    return { kind: "missing-access", finding: finding as unknown as MissingAccessFinding };
  }
  throw new Error("Agent runtime returned neither a decision card nor a missing-access finding");
}

function parseOutcome(text: string, envelope: AgentEnvelope): AgentOutcome {
  let value: unknown;
  try { value = JSON.parse(text); } catch { throw new Error("Agent runtime did not return a JSON outcome"); }
  const result = record(value, "agent outcome");
  if (result.kind === "decision-card") {
    const validated = validateAgentOutcome(result, envelope);
    if (validated.kind !== "decision-card") throw new Error("Agent decision card normalization failed");
    /** {<A model-supplied card label is private input; only a fresh host-generated opaque identifier reaches the durable plaintext projection. ^invariant ^opaque-identifier ^privacy>} */
    const card = makeDecisionCard({
      cardId: `card-${randomUUID()}`,
      taskId: validated.card.taskId,
      bullets: validated.card.bullets,
      proposal: validated.card.proposal,
      evidence: validated.card.evidence,
      createdAt: validated.card.createdAt,
      expiresAt: validated.card.expiresAt,
    });
    return { kind: "decision-card", card };
  }
  if (result.kind === "critique") {
    if (Object.keys(result).sort().join(",") !== "evidence,kind,proposalDigest" ||
      typeof result.proposalDigest !== "string" || !/^[0-9a-f]{64}$/.test(result.proposalDigest)) {
      throw new Error("Agent critique proposal digest is invalid");
    }
    const source = record(result.evidence, "agent critique evidence");
    if (Object.keys(source).sort().join(",") !== "items,unknowns" || !Array.isArray(source.items) || !Array.isArray(source.unknowns) ||
      !source.unknowns.every((unknown) => typeof unknown === "string")) {
      throw new Error("Agent critique evidence is invalid");
    }
    const evidence = makeEvidenceBundle({ items: source.items as EvidenceItem[], unknowns: source.unknowns as string[], criticNodeId: null });
    if (evidence.items.length + evidence.unknowns.length === 0) {
      throw new Error("Agent critique must carry attributed evidence or explicit unknowns");
    }
    const unsigned = { nodeId: envelope.nodeId, proposalDigest: result.proposalDigest, evidence };
    return validateAgentOutcome({ kind: "critique", critique: { ...unsigned, digest: digestOf(unsigned) } }, envelope);
  }
  if (result.kind === "missing-access") {
    return validateAgentOutcome(result, envelope);
  }
  throw new Error("Agent runtime returned neither a decision card nor a missing-access finding");
}

const STRING = { type: "string" } as const;
const STRING_ARRAY = { type: "array", items: STRING } as const;
const RECORD = { type: "object", additionalProperties: true } as const;
const REQUEST = {
  type: "object",
  additionalProperties: false,
  required: ["method", "url", "bodyDigest"],
  properties: { method: STRING, url: STRING, bodyDigest: { type: ["string", "null"] } },
} as const;
const EVIDENCE_ITEM = {
  type: "object",
  additionalProperties: false,
  required: ["sourceId", "sourceUrl", "retrievedAt", "contentDigest", "claim"],
  properties: { sourceId: STRING, sourceUrl: { type: ["string", "null"] }, retrievedAt: STRING, contentDigest: STRING, claim: STRING },
} as const;

const TOOL_SCHEMAS: Readonly<Record<AgentEnvelope["tools"][number], Readonly<Record<string, unknown>>>> = {
  dispatch_child: {
    type: "object",
    additionalProperties: false,
    required: ["schema", "rootTaskId", "nodeId", "parentNodeId", "parentGoalDigest", "goal", "sourceScopes", "tools", "deadline", "budget", "depth", "maxChildren"],
    properties: {
      schema: { const: "soverain/reckon-agent-envelope@1" },
      rootTaskId: STRING,
      nodeId: STRING,
      parentNodeId: STRING,
      parentGoalDigest: STRING,
      goal: STRING,
      sourceScopes: STRING_ARRAY,
      tools: { type: "array", items: { type: "string", enum: AGENT_TOOLS } },
      deadline: STRING,
      budget: {
        type: "object",
        additionalProperties: false,
        required: ["tokens", "elapsedMs"],
        properties: { tokens: { type: "integer", minimum: 1 }, elapsedMs: { type: "integer", minimum: 1 } },
      },
      depth: { type: "integer", minimum: 1, maximum: 3 },
      maxChildren: { type: "integer", minimum: 0, maximum: 4 },
    },
  },
  search_public: {
    type: "object", additionalProperties: false, required: ["url"], properties: { url: STRING },
  },
  query_private: {
    type: "object", additionalProperties: false, required: ["handle"], properties: { handle: STRING },
  },
  observe_browser: {
    type: "object",
    additionalProperties: false,
    required: ["schema", "recipeId", "origin", "selectors", "payload", "commitRequests"],
    properties: {
      schema: { const: "soverain/guarded-browser-recipe@1" },
      recipeId: STRING,
      origin: STRING,
      selectors: { type: "object", additionalProperties: STRING },
      payload: RECORD,
      commitRequests: { type: "array", items: REQUEST },
    },
  },
  read_calendar: {
    type: "object", additionalProperties: false, required: ["handle"], properties: { handle: STRING },
  },
  draft_action: {
    type: "object",
    additionalProperties: false,
    required: ["draft", "card"],
    properties: {
      draft: {
        type: "object",
        additionalProperties: false,
        required: ["proposalId", "taskId", "kind", "origin", "selectors", "payload", "commitRequests", "connectorScopes", "effectCeiling", "idempotencyKey", "preparedAt", "expiresAt"],
        properties: {
          proposalId: STRING,
          taskId: STRING,
          kind: { type: "string", enum: ACTION_KINDS },
          origin: STRING,
          selectors: { type: "object", additionalProperties: STRING },
          payload: RECORD,
          commitRequests: { type: "array", items: REQUEST },
          connectorScopes: STRING_ARRAY,
          effectCeiling: {
            type: "object",
            additionalProperties: false,
            required: ["maxRequests", "maxAmountMinor", "currency", "allowedOrigins"],
            properties: {
              maxRequests: { type: "integer", minimum: 1 },
              maxAmountMinor: { type: ["integer", "null"], minimum: 0 },
              currency: { type: ["string", "null"] },
              allowedOrigins: STRING_ARRAY,
            },
          },
          idempotencyKey: STRING,
          preparedAt: STRING,
          expiresAt: STRING,
        },
      },
      card: {
        type: "object",
        additionalProperties: false,
        required: ["cardId", "bullets", "evidence"],
        properties: {
          cardId: STRING,
          bullets: { type: "array", minItems: 1, maxItems: 3, items: STRING },
          evidence: {
            type: "object",
            additionalProperties: false,
            required: ["items", "unknowns", "criticNodeId"],
            properties: {
              items: { type: "array", items: EVIDENCE_ITEM },
              unknowns: STRING_ARRAY,
              criticNodeId: { type: ["string", "null"] },
            },
          },
        },
      },
    },
  },
};

function tool(name: AgentEnvelope["tools"][number], description: string, invoke: RuntimeTool["invoke"]): RuntimeTool {
  return {
    name,
    description,
    inputSchema: TOOL_SCHEMAS[name],
    invoke,
  };
}

export class RecursiveAgentOrchestrator {
  readonly #runtime: AgentRuntime;
  readonly #host: AgentToolHost;
  readonly #graph: RunGraph | null;
  readonly #limits: OrchestratorLimits;

  constructor(runtime: AgentRuntime, host: AgentToolHost, graph: RunGraph | null = null, limits: OrchestratorLimits = DEFAULT_ORCHESTRATOR_LIMITS) {
    this.#runtime = runtime;
    this.#host = host;
    this.#graph = graph;
    this.#limits = limits;
  }

  run(request: RootAgentRequest): Promise<AgentOutcome> {
    const limits = this.#limits;
    if (request.envelope.depth !== 0) throw new Error("A root orchestration request requires a depth-zero envelope");
    if (request.envelope.budget.elapsedMs > limits.rootElapsedMs) throw new Error("Root envelope exceeds the orchestrator elapsed-time ceiling");
    const context: RootContext = {
      startedAt: Date.now(),
      limits,
      childRuns: 0,
      childrenByNode: new Map(),
      critiques: new Map(),
      riskClass: request.riskClass,
    };
    return this.#runNode(request.envelope, request, context, true);
  }

  async #runNode(envelope: AgentEnvelope, material: NodeMaterial, context: RootContext, root: boolean): Promise<AgentOutcome> {
    if (Date.now() - context.startedAt >= context.limits.rootElapsedMs) throw new Error("Root orchestration deadline expired");
    if (envelope.depth > context.limits.maxDepth) throw new Error("Agent recursion depth exceeded");
    if (!root) context.childRuns += 1;
    if (context.childRuns > context.limits.maxChildRuns) throw new Error("Root child-run budget exceeded");
    let runtimeMaterial = material;
    if (this.#graph !== null) {
      const existing = this.#graph.getRun(envelope.nodeId);
      if (existing === null) {
        this.#graph.createRun(envelope, material.content);
        this.#graph.transition(envelope.nodeId, "researching");
      } else {
        if (digestOf(existing.envelope) !== digestOf(envelope)) {
          throw new Error("Persisted run envelope does not match this resumption");
        }
        if (existing.state === "queued" || existing.state === "verifying" || existing.state === "superseded" || existing.state === "stale") {
          this.#graph.transition(envelope.nodeId, "researching", { resumedFrom: existing.state });
        } else if (existing.state !== "researching") {
          throw new Error(`Run ${envelope.nodeId} cannot resume from ${existing.state}`);
        }
        runtimeMaterial = material.restartCheckpoint === true
          ? { ...material, content: { ...material.content, checkpoint: null } }
          : { ...material, content: { ...material.content, checkpoint: existing.content.checkpoint } };
      }
    }

    const callbacks: Readonly<Record<string, (input: unknown) => Promise<unknown>>> = {
      dispatch_child: async (input) => {
        const childInput = record(input, "dispatch_child input");
        exactKeys(childInput, ["schema", "rootTaskId", "nodeId", "parentNodeId", "parentGoalDigest", "goal", "sourceScopes", "tools", "deadline", "budget", "depth", "maxChildren"], "dispatch_child input");
        if (childInput.schema !== "soverain/reckon-agent-envelope@1") throw new Error("dispatch_child input has an invalid schema");
        const requestedChild = makeAgentEnvelope(childInput as unknown as Omit<AgentEnvelope, "schema">);
        assertChildEnvelope(envelope, requestedChild);
        /** {<Child labels proposed by a model are not storage identities; the host allocates the durable opaque node identifier. ^invariant ^opaque-identifier ^recursive-authority ^privacy>} */
        const child = makeAgentEnvelope({ ...requestedChild, nodeId: `node-${randomUUID()}` });
        assertChildEnvelope(envelope, child);
        const count = (context.childrenByNode.get(envelope.nodeId) ?? 0) + 1;
        const ceiling = Math.min(context.limits.maxChildrenPerNode, envelope.maxChildren);
        if (count > ceiling) throw new Error("Agent child fanout exceeded");
        context.childrenByNode.set(envelope.nodeId, count);
        if (context.childRuns >= context.limits.maxChildRuns) throw new Error("Root child-run budget exceeded");
        const childMaterial = await this.#host.childMaterial(envelope, child);
        return this.#runNode(child, childMaterial, context, false);
      },
      search_public: (input) => this.#host.searchPublic(envelope, input),
      query_private: (input) => this.#host.queryPrivate(envelope, input),
      observe_browser: (input) => this.#host.observeBrowser(envelope, input),
      read_calendar: (input) => this.#host.readCalendar(envelope, input),
      draft_action: (input) => this.#host.draftAction(envelope, input),
    };
    const tools = envelope.tools.map((name) => tool(name, {
      dispatch_child: "Dispatch a strictly narrower child agent envelope.",
      search_public: "Search permitted public sources and return attributed evidence.",
      query_private: "Query locally minimized private facts by pseudonymous handle.",
      observe_browser: "Observe a guarded browser site without remote mutation.",
      read_calendar: "Read calendar availability without writing it.",
      draft_action: "Draft an exact action proposal without committing it.",
    }[name], callbacks[name]!));
    const runtimeRequest: AgentRuntimeRequest = {
      envelope,
      prompt: runtimeMaterial.prompt,
      disclosure: runtimeMaterial.disclosure,
      checkpoint: runtimeMaterial.content.checkpoint,
      tools,
    };
    const result = await this.#runtime.run(runtimeRequest);
    const outcome = parseOutcome(result.text, envelope);
    if (root && outcome.kind === "missing-access" && result.permittedToolAttempts < 1) {
      throw new Error("A root missing-access finding must follow an attempted permitted connector");
    }
    if (root && outcome.kind === "critique") throw new Error("A root agent must return a decision card or a missing-access finding");
    if (!root && outcome.kind === "critique") context.critiques.set(envelope.nodeId, outcome.critique);
    const proposalKind = outcome.kind === "decision-card" && outcome.card.proposal.schema === "soverain/reckon-action-proposal@1"
      ? outcome.card.proposal.kind
      : null;
    const requiresCritic = context.riskClass !== "ordinary" || proposalKind === "purchase" || proposalKind === "booking" || proposalKind === "refill-request";
    if (root && outcome.kind === "decision-card" && requiresCritic) {
      const critic = outcome.card.evidence.criticNodeId;
      const critique = critic === null ? undefined : context.critiques.get(critic);
      if (critic === null || critic === envelope.nodeId || critique === undefined || critique.proposalDigest !== outcome.card.proposal.digest) {
        throw new Error("This action requires an independent critique bound to its exact proposal");
      }
      const cardItems = new Set(outcome.card.evidence.items.map((item) => digestOf(item)));
      if (critique.evidence.items.some((item) => !cardItems.has(digestOf(item))) ||
        critique.evidence.unknowns.some((unknown) => !outcome.card.evidence.unknowns.includes(unknown))) {
        throw new Error("Decision card evidence omits findings from its independent critique");
      }
    }
    if (this.#graph !== null) {
      this.#graph.completeAgentTurn(envelope.nodeId, result.checkpoint, outcome, outcome.kind === "decision-card" ? outcome.card : null);
    }
    return outcome;
  }
}
