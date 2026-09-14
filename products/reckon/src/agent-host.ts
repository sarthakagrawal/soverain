import { createHash, randomUUID } from "node:crypto";

import { canonicalJson, type EncryptedRecordStore } from "@soverain/private-store";

import { GuardedBrowserAdapter, type ActionDraft, type BrowserRecipe, type GuardedBrowserPort } from "./actions.js";
import {
  digestOf,
  makeAgentEnvelope,
  makeDecisionCard,
  makeDisclosureManifest,
  makeEvidenceBundle,
  makeProcessPatch,
  type AgentEnvelope,
  type AgentToolName,
  type DisclosureManifest,
  type EvidenceItem,
  type ProcessInstruction,
} from "./agent-records.js";
import { PermittedToolExhaustedError, type AgentRuntime } from "./agent-runtime.js";
import { RecursiveAgentOrchestrator, type AgentOutcome, type AgentToolHost, type NodeMaterial, type RootAgentRequest } from "./orchestrator.js";
import { composeProcesses, feedbackProcess, type ComposedProcess, type EncryptedProcessStore, type ProcessConflict, type ProcessSelection } from "./process.js";
import { assertPseudonymizedFact } from "./privacy.js";
import type { RunGraph } from "./run-graph.js";

const PUBLIC_BYTE_LIMIT = 256 * 1024;

interface FetchResponse {
  readonly status: number;
  readonly url: string;
  arrayBuffer(): Promise<ArrayBuffer>;
}

export interface ProductionAgentToolHostOptions {
  readonly records: EncryptedRecordStore;
  readonly browser: GuardedBrowserPort;
  readonly process?: ComposedProcess;
  readonly fetchPublic?: (url: string, init: { readonly method: "GET"; readonly redirect: "manual" }) => Promise<FetchResponse>;
  readonly now?: () => string;
}

export interface ProductionAgentRunOptions extends ProductionAgentToolHostOptions {
  readonly graph: RunGraph;
  readonly runtime: AgentRuntime;
  readonly rootTaskId: string;
  readonly nodeId: string;
  readonly goal: string;
  readonly sourceScopes: readonly string[];
  readonly tools: readonly AgentToolName[];
  readonly riskClass: RootAgentRequest["riskClass"];
  readonly startedAt?: string;
  readonly processes?: EncryptedProcessStore;
  readonly processSelection?: ProcessSelection;
  readonly feedback?: FeedbackDirective;
  readonly feedbackOverrides?: readonly TaskProcessOverride[];
}

export interface FeedbackDirective {
  readonly text: string;
  readonly observedAt: string;
  readonly instructionId?: string;
}

export interface TaskProcessOverride {
  readonly text: string;
  readonly observedAt: string;
  readonly instructionId: string;
}

export interface ProductionAgentResumeOptions extends ProductionAgentToolHostOptions {
  readonly graph: RunGraph;
  readonly runtime: AgentRuntime;
  readonly nodeId: string;
  readonly riskClass: RootAgentRequest["riskClass"];
  readonly processes: EncryptedProcessStore;
  readonly processSelection: ProcessSelection;
  readonly feedback: FeedbackDirective;
  readonly feedbackOverrides?: readonly TaskProcessOverride[];
}

export interface ProductionAgentContinuationOptions extends ProductionAgentToolHostOptions {
  readonly graph: RunGraph;
  readonly runtime: AgentRuntime;
  readonly nodeId: string;
  readonly riskClass: RootAgentRequest["riskClass"];
  readonly processes: EncryptedProcessStore;
  readonly processSelection: ProcessSelection;
  readonly feedback?: FeedbackDirective;
  readonly feedbackOverrides?: readonly TaskProcessOverride[];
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

function canonicalOrigin(value: string): string {
  const url = new URL(value);
  if (url.protocol !== "https:" || url.username !== "" || url.password !== "") throw new Error("Agent host accepts only credential-free HTTPS URLs");
  return url.origin;
}

function requireScope(envelope: AgentEnvelope, candidates: readonly string[], label: string): void {
  if (!candidates.some((candidate) => envelope.sourceScopes.includes(candidate))) throw new Error(`${label} exceeds the agent source scopes`);
}

function browserRecipe(input: unknown): BrowserRecipe {
  const value = record(input, "observe_browser input");
  exactKeys(value, ["schema", "recipeId", "origin", "selectors", "payload", "commitRequests"], "observe_browser input");
  if (value.schema !== "soverain/guarded-browser-recipe@1" || typeof value.recipeId !== "string" || typeof value.origin !== "string" ||
    typeof value.selectors !== "object" || value.selectors === null || Array.isArray(value.selectors) ||
    typeof value.payload !== "object" || value.payload === null || Array.isArray(value.payload) || !Array.isArray(value.commitRequests)) {
    throw new Error("observe_browser input is not a guarded browser recipe");
  }
  return value as unknown as BrowserRecipe;
}

function actionDraft(input: unknown): ActionDraft {
  const value = record(input, "draft_action input");
  exactKeys(value, [
    "proposalId", "taskId", "kind", "origin", "selectors", "payload", "commitRequests",
    "connectorScopes", "effectCeiling", "idempotencyKey", "preparedAt", "expiresAt",
  ], "draft_action input");
  return value as unknown as ActionDraft;
}

export function agentPrompt(envelope: AgentEnvelope, instructions: readonly ProcessInstruction[] = []): string {
  return [
    `Goal: ${envelope.goal}`,
    `Agent envelope: ${canonicalJson(envelope)}`,
    `Applicable process instructions: ${canonicalJson(instructions)}`,
    "Use only the supplied tools and exhaust permitted connectors before reporting missing access.",
    "For an action, return the exact card from draft_action as {\"kind\":\"decision-card\",\"card\":...}.",
    "For a critique child, return {\"kind\":\"critique\",\"proposalDigest\":\"...\",\"evidence\":{\"items\":[...],\"unknowns\":[...]}}.",
    "Otherwise return {\"kind\":\"missing-access\",\"finding\":{\"capability\":\"...\",\"reason\":\"...\",\"attempted\":[\"...\"],\"exhausted\":true}}.",
  ].join("\n");
}

/**
 * {<Every production tool call is checked against the current node envelope;
 * the host offers observation and drafting but has no action-commit method.
 * ^invariant ^recursive-authority ^human-boundary>}
 */
export class ProductionAgentToolHost implements AgentToolHost {
  readonly #records: EncryptedRecordStore;
  readonly #browser: GuardedBrowserPort;
  readonly #fetch: NonNullable<ProductionAgentToolHostOptions["fetchPublic"]>;
  readonly #now: () => string;
  readonly #process: ComposedProcess;
  readonly #disclosedFacts = new Map<string, ReadonlyMap<string, string>>();

  constructor(options: ProductionAgentToolHostOptions) {
    this.#records = options.records;
    this.#browser = options.browser;
    this.#fetch = options.fetchPublic ?? ((url, init) => fetch(url, init));
    this.#now = options.now ?? (() => new Date().toISOString());
    this.#process = options.process ?? { instructions: [], conflicts: [], sourceDigests: [] };
  }

  material(envelope: AgentEnvelope): NodeMaterial {
    const prompt = agentPrompt(envelope, this.#process.instructions);
    const facts: DisclosureManifest["facts"][number][] = [];
    const bound = new Map<string, string>();
    for (const scope of envelope.sourceScopes) {
      const [prefix, handle] = scope.split(":", 2);
      if (handle === undefined || (prefix !== "private" && prefix !== "calendar")) continue;
      const id = prefix === "private" ? `agent-fact-${handle}` : `agent-calendar-${handle}`;
      const value = this.#records.getJson<unknown>(id);
      if (value === null) continue;
      if (prefix === "private") assertPseudonymizedFact(value, handle);
      else this.#assertCalendar(value, handle);
      const factDigest = digestOf(value);
      const disclosedFields = prefix === "private"
        ? Object.keys((value as { readonly fields: Readonly<Record<string, unknown>> }).fields).sort()
        : ["intervals"];
      facts.push({ handle: scope, sourceDigest: digestOf(scope), disclosedFields, factDigest });
      bound.set(scope, factDigest);
    }
    if (this.#process.instructions.length > 0) {
      facts.push({
        handle: "process-guidance",
        sourceDigest: digestOf(this.#process.sourceDigests),
        disclosedFields: ["instructions"],
        factDigest: digestOf(this.#process.instructions),
      });
    }
    this.#disclosedFacts.set(envelope.nodeId, bound);
    const disclosure = makeDisclosureManifest({
      taskId: envelope.rootTaskId,
      promptDigest: digestOf(prompt),
      facts,
      omittedClasses: ["direct-identifiers", "account-identifiers", "contact-details", "record-bytes"],
      createdAt: this.#now(),
    });
    return {
      prompt,
      disclosure,
      content: { request: envelope.nodeId, sources: envelope.sourceScopes, checkpoint: null },
    };
  }

  childMaterial(_parent: AgentEnvelope, child: AgentEnvelope): Promise<NodeMaterial> {
    return Promise.resolve(this.material(child));
  }

  async searchPublic(envelope: AgentEnvelope, input: unknown): Promise<unknown> {
    const value = record(input, "search_public input");
    exactKeys(value, ["url"], "search_public input");
    if (typeof value.url !== "string") throw new Error("search_public requires a URL");
    const canonicalUrl = new URL(value.url).href;
    const origin = canonicalOrigin(canonicalUrl);
    requireScope(envelope, ["public:web", `public:${origin}`, `public:${canonicalUrl}`], "Public search");
    let response: FetchResponse;
    try {
      response = await this.#fetch(canonicalUrl, { method: "GET", redirect: "manual" });
    } catch (error) {
      throw new PermittedToolExhaustedError(`Public source connector failed: ${error instanceof Error ? error.message : String(error)}`);
    }
    if (response.status < 200 || response.status >= 300 || response.url !== canonicalUrl) throw new PermittedToolExhaustedError("Public source redirected or returned a non-success status");
    /** {<A public source that is actually reached but fails to yield readable bytes is a permitted-connector exhaustion, not an unattempted or invalid call. ^invariant ^permitted-tool-attempt>} */
    let content: { readonly bytes: Uint8Array; readonly text: string };
    try {
      const bytes = new Uint8Array(await response.arrayBuffer());
      if (bytes.byteLength > PUBLIC_BYTE_LIMIT) throw new PermittedToolExhaustedError("Public source exceeds the response byte ceiling");
      content = { bytes, text: new TextDecoder("utf-8", { fatal: true }).decode(bytes) };
    } catch (error) {
      if (error instanceof PermittedToolExhaustedError) throw error;
      throw new PermittedToolExhaustedError(`Public source connector failed: ${error instanceof Error ? error.message : String(error)}`);
    }
    const retrievedAt = this.#now();
    return {
      sourceId: canonicalUrl,
      sourceUrl: canonicalUrl,
      retrievedAt,
      contentDigest: createHash("sha256").update(content.bytes).digest("hex"),
      content: content.text,
    };
  }

  async queryPrivate(envelope: AgentEnvelope, input: unknown): Promise<unknown> {
    const value = record(input, "query_private input");
    exactKeys(value, ["handle"], "query_private input");
    if (typeof value.handle !== "string" || !/^[A-Za-z0-9][A-Za-z0-9._-]{0,120}$/.test(value.handle)) throw new Error("query_private handle is invalid");
    requireScope(envelope, [`private:${value.handle}`], "Private query");
    const fact = this.#records.getJson<unknown>(`agent-fact-${value.handle}`);
    if (fact === null) throw new PermittedToolExhaustedError(`No minimized private fact connector exists for ${value.handle}`);
    assertPseudonymizedFact(fact, value.handle);
    this.#assertDisclosed(envelope, `private:${value.handle}`, fact);
    return Promise.resolve(fact);
  }

  async observeBrowser(envelope: AgentEnvelope, input: unknown): Promise<unknown> {
    const recipe = browserRecipe(input);
    const origin = canonicalOrigin(recipe.origin);
    requireScope(envelope, [`browser:${origin}`], "Browser observation");
    return this.#browser.observe(recipe).catch((error) => {
      throw new PermittedToolExhaustedError(`Guarded browser observation failed: ${error instanceof Error ? error.message : String(error)}`);
    });
  }

  async readCalendar(envelope: AgentEnvelope, input: unknown): Promise<unknown> {
    const value = record(input, "read_calendar input");
    exactKeys(value, ["handle"], "read_calendar input");
    if (typeof value.handle !== "string" || !/^[A-Za-z0-9][A-Za-z0-9._-]{0,120}$/.test(value.handle)) throw new Error("read_calendar handle is invalid");
    requireScope(envelope, [`calendar:${value.handle}`], "Calendar read");
    const snapshot = this.#records.getJson<unknown>(`agent-calendar-${value.handle}`);
    if (snapshot === null) throw new PermittedToolExhaustedError(`No minimized calendar connector exists for ${value.handle}`);
    this.#assertCalendar(snapshot, value.handle);
    this.#assertDisclosed(envelope, `calendar:${value.handle}`, snapshot);
    return Promise.resolve(snapshot);
  }

  async draftAction(envelope: AgentEnvelope, input: unknown): Promise<unknown> {
    const value = record(input, "draft_action input");
    exactKeys(value, ["draft", "card"], "draft_action input");
    const draft = actionDraft(value.draft);
    if (draft.taskId !== envelope.rootTaskId) throw new Error("Action draft addresses another root task");
    const origin = canonicalOrigin(draft.origin);
    requireScope(envelope, [`browser:${origin}`], "Action drafting");
    const adapter = new GuardedBrowserAdapter(draft.kind, this.#browser);
    const cardInput = record(value.card, "draft_action card");
    exactKeys(cardInput, ["cardId", "bullets", "evidence"], "draft_action card");
    if (typeof cardInput.cardId !== "string" || !Array.isArray(cardInput.bullets) || !cardInput.bullets.every((bullet) => typeof bullet === "string")) {
      throw new Error("draft_action card identity or bullets are invalid");
    }
    const evidenceInput = record(cardInput.evidence, "draft_action evidence");
    exactKeys(evidenceInput, ["items", "unknowns", "criticNodeId"], "draft_action evidence");
    if (!Array.isArray(evidenceInput.items) || !Array.isArray(evidenceInput.unknowns) ||
      !evidenceInput.unknowns.every((unknown) => typeof unknown === "string") ||
      (evidenceInput.criticNodeId !== null && typeof evidenceInput.criticNodeId !== "string")) {
      throw new Error("draft_action evidence is invalid");
    }
    return adapter.prepare(draft).then((prepared) => {
      const evidence = makeEvidenceBundle({
        items: evidenceInput.items as EvidenceItem[],
        unknowns: evidenceInput.unknowns as string[],
        criticNodeId: evidenceInput.criticNodeId as string | null,
      });
      const card = makeDecisionCard({
        cardId: cardInput.cardId as string,
        taskId: envelope.rootTaskId,
        bullets: cardInput.bullets as string[],
        proposal: prepared.proposal,
        evidence,
        createdAt: draft.preparedAt,
        expiresAt: draft.expiresAt,
      });
      return { prepared, card };
    });
  }

  #assertDisclosed(envelope: AgentEnvelope, scope: string, value: unknown): void {
    const expected = this.#disclosedFacts.get(envelope.nodeId)?.get(scope);
    if (expected === undefined || expected !== digestOf(value)) throw new Error("Private tool result is not bound by this node's disclosure manifest");
  }

  #assertCalendar(value: unknown, handle: string): void {
    const source = record(value, "Minimized calendar snapshot");
    exactKeys(source, ["handle", "intervals"], "Minimized calendar snapshot");
    if (source.handle !== handle || !Array.isArray(source.intervals)) throw new Error("Minimized calendar snapshot has an invalid shape");
    for (const interval of source.intervals) {
      const candidate = record(interval, "Calendar interval");
      exactKeys(candidate, ["start", "end", "busy"], "Calendar interval");
      if (typeof candidate.start !== "string" || typeof candidate.end !== "string" || typeof candidate.busy !== "boolean" ||
        !Number.isFinite(Date.parse(candidate.start)) || !Number.isFinite(Date.parse(candidate.end)) || Date.parse(candidate.end) <= Date.parse(candidate.start)) {
        throw new Error("Minimized calendar interval is invalid");
      }
    }
  }
}

function processFor(options: {
  readonly process?: ComposedProcess;
  readonly processes?: EncryptedProcessStore;
  readonly processSelection?: ProcessSelection;
  readonly feedback?: FeedbackDirective;
  readonly feedbackOverrides?: readonly TaskProcessOverride[];
}): ComposedProcess {
  if (options.processes === undefined && options.processSelection === undefined) {
    if (options.feedback !== undefined || (options.feedbackOverrides?.length ?? 0) > 0) throw new Error("Feedback resumption requires a local process selection");
    return options.process ?? { instructions: [], conflicts: [], sourceDigests: [] };
  }
  if (options.processes === undefined || options.processSelection === undefined) {
    throw new Error("Production process store and selection must be supplied together");
  }
  const records = [...options.processes.select(options.processSelection)];
  const overrides = new Map<string, TaskProcessOverride>();
  for (const override of options.feedbackOverrides ?? []) {
    if (overrides.has(override.instructionId)) throw new Error("Task-local process overrides must have distinct instruction ids");
    overrides.set(override.instructionId, override);
  }
  if (options.feedback?.instructionId !== undefined) {
    overrides.set(options.feedback.instructionId, { ...options.feedback, instructionId: options.feedback.instructionId });
  }
  const feedbackRecords = [...overrides.values()]
    .sort((left, right) => left.instructionId.localeCompare(right.instructionId))
    .map((override) => feedbackProcess(options.processSelection!.taskId, override.text, override.observedAt, override.instructionId));
  if (options.feedback !== undefined && options.feedback.instructionId === undefined) {
    feedbackRecords.push(feedbackProcess(options.processSelection.taskId, options.feedback.text, options.feedback.observedAt));
  }
  records.unshift(...feedbackRecords);
  return composeProcesses(records);
}

const PROCESS_CONFLICT_CONTEXT_SCHEMA = "soverain/reckon-process-conflict-context@1";

interface ProcessConflictContext {
  readonly schema: typeof PROCESS_CONFLICT_CONTEXT_SCHEMA;
  readonly cardId: string;
  readonly instructionId: string;
}

function processConflictContextId(nodeId: string): string {
  return `agent-process-conflict-${createHash("sha256").update(nodeId, "utf8").digest("hex")}`;
}

/** {<Only Feedback answering the exact encrypted process-conflict card identifies a durable task-local override for that conflict. ^invariant ^process-learning ^privacy>} */
export function feedbackDirectiveForCard(
  records: EncryptedRecordStore,
  nodeId: string,
  feedback: { readonly cardId: string; readonly text: string; readonly observedAt: string },
): FeedbackDirective {
  const value = records.getJson<unknown>(processConflictContextId(nodeId));
  if (value === null) return { text: feedback.text, observedAt: feedback.observedAt };
  const context = record(value, "Process conflict context");
  exactKeys(context, ["schema", "cardId", "instructionId"], "Process conflict context");
  if (context.schema !== PROCESS_CONFLICT_CONTEXT_SCHEMA || typeof context.cardId !== "string" || typeof context.instructionId !== "string" || context.instructionId.trim() === "") {
    throw new Error("Process conflict context is invalid");
  }
  return context.cardId === feedback.cardId
    ? { text: feedback.text, observedAt: feedback.observedAt, instructionId: context.instructionId }
    : { text: feedback.text, observedAt: feedback.observedAt };
}

function processConflictCard(envelope: AgentEnvelope, conflict: ProcessConflict, at: string) {
  const candidates = [...conflict.candidates].sort((left, right) =>
    left.processId.localeCompare(right.processId) || left.instruction.text.localeCompare(right.instruction.text));
  const keep = candidates[0];
  const remove = candidates.at(-1);
  if (keep === undefined || remove === undefined || keep.processId === remove.processId) {
    throw new Error("Process conflict does not identify two independent process records");
  }
  const conflictDigest = digestOf(conflict);
  const proposal = makeProcessPatch({
    patchId: `resolve-${conflictDigest.slice(0, 24)}`,
    processId: remove.processId,
    baseProcessDigest: remove.processDigest,
    operations: [{ op: "remove", instructionId: remove.instruction.id }],
    rationale: `Keep ${keep.processId} and remove conflicting ${remove.processId} for ${conflict.instructionId}.`,
  });
  const expiresAt = new Date(Math.min(Date.parse(envelope.deadline), Date.parse(at) + 10 * 60_000)).toISOString();
  if (Date.parse(expiresAt) <= Date.parse(at)) throw new Error("Process conflict decision would already be expired");
  return makeDecisionCard({
    cardId: `process-conflict-${randomUUID()}`,
    taskId: envelope.rootTaskId,
    bullets: [
      `Resolve conflicting ${conflict.level} guidance before agent work.`,
      "Keep the first instruction; remove the conflicting duplicate.",
      "Inspect exact process bytes before approving.",
    ],
    proposal,
    evidence: makeEvidenceBundle({
      items: [],
      unknowns: [`Process conflict ${conflictDigest} requires a human ruling.`],
      criticNodeId: null,
    }),
    createdAt: at,
    expiresAt,
  });
}

function presentProcessConflict(records: EncryptedRecordStore, graph: RunGraph, envelope: AgentEnvelope, material: NodeMaterial, conflict: ProcessConflict, at: string): AgentOutcome {
  const existing = graph.getRun(envelope.nodeId);
  if (existing === null) graph.createRun(envelope, material.content, at);
  const state = graph.getRun(envelope.nodeId)?.state;
  if (state === "queued" || state === "superseded" || state === "stale") graph.transition(envelope.nodeId, "researching", { reason: "process-conflict" }, at);
  else if (state !== "researching") throw new Error(`Run ${envelope.nodeId} cannot present a process conflict from ${state ?? "missing"}`);
  const card = processConflictCard(envelope, conflict, at);
  records.putJson(processConflictContextId(envelope.nodeId), {
    schema: PROCESS_CONFLICT_CONTEXT_SCHEMA,
    cardId: card.cardId,
    instructionId: conflict.instructionId,
  } satisfies ProcessConflictContext);
  const outcome = { kind: "decision-card" as const, card };
  graph.completeAgentTurn(envelope.nodeId, material.content.checkpoint, outcome, card, at);
  return outcome;
}

export async function runProductionAgent(options: ProductionAgentRunOptions): Promise<AgentOutcome> {
  const startedAt = options.startedAt ?? new Date().toISOString();
  const envelope = makeAgentEnvelope({
    rootTaskId: options.rootTaskId,
    nodeId: options.nodeId,
    parentNodeId: null,
    parentGoalDigest: null,
    goal: options.goal,
    sourceScopes: options.sourceScopes,
    tools: options.tools,
    deadline: new Date(Date.parse(startedAt) + 30 * 60_000).toISOString(),
    budget: { tokens: 20_000, elapsedMs: 30 * 60_000 },
    depth: 0,
    maxChildren: options.tools.includes("dispatch_child") ? 4 : 0,
  });
  const process = processFor(options);
  const host = new ProductionAgentToolHost({ ...options, process });
  const material = host.material(envelope);
  const conflict = process.conflicts[0];
  if (conflict !== undefined) return presentProcessConflict(options.records, options.graph, envelope, material, conflict, startedAt);
  return new RecursiveAgentOrchestrator(options.runtime, host, options.graph).run({
    envelope,
    ...material,
    riskClass: options.riskClass,
  });
}

/** {<A Feedback turn reuses the exact run envelope and node but starts a fresh disclosure-bound checkpoint lineage. ^invariant ^process-learning ^privacy>} */
export async function resumeProductionAgent(options: ProductionAgentResumeOptions): Promise<AgentOutcome> {
  const run = options.graph.getRun(options.nodeId);
  if (run === null) throw new Error(`No persisted agent run ${options.nodeId}`);
  if (run.state !== "superseded" && run.state !== "researching") throw new Error(`Agent feedback cannot resume run ${options.nodeId} from ${run.state}`);
  const process = processFor(options);
  const host = new ProductionAgentToolHost({ ...options, process });
  const material = { ...host.material(run.envelope), restartCheckpoint: true };
  const conflict = process.conflicts[0];
  if (conflict !== undefined) return presentProcessConflict(options.records, options.graph, run.envelope, material, conflict, options.feedback.observedAt);
  return new RecursiveAgentOrchestrator(options.runtime, host, options.graph).run({
    envelope: run.envelope,
    ...material,
    riskClass: options.riskClass,
  });
}

/** {<A deterministic post-process node resumes its persisted checkpoint without replaying the approved process effect. ^invariant ^durability ^process-learning>} */
export async function resumeProductionContinuation(options: ProductionAgentContinuationOptions): Promise<AgentOutcome> {
  const run = options.graph.getRun(options.nodeId);
  if (run === null) throw new Error(`No persisted agent run ${options.nodeId}`);
  if (run.state !== "queued" && run.state !== "researching") throw new Error(`Agent continuation cannot resume run ${options.nodeId} from ${run.state}`);
  const process = processFor(options);
  const host = new ProductionAgentToolHost({ ...options, process });
  const material = host.material(run.envelope);
  const conflict = process.conflicts[0];
  if (conflict !== undefined) return presentProcessConflict(options.records, options.graph, run.envelope, material, conflict, options.now?.() ?? new Date().toISOString());
  return new RecursiveAgentOrchestrator(options.runtime, host, options.graph).run({
    envelope: run.envelope,
    ...material,
    riskClass: options.riskClass,
  });
}
