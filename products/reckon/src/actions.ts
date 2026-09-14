import { canonicalJson } from "@soverain/private-store";

import type { ApprovalReceipt } from "./approval.js";
import { assertActionProposal, digestOf, makeActionProposal, type ActionKind, type ActionProposal, type DecisionCard, type EffectCeiling } from "./agent-records.js";
import type { RunState } from "./agent-state.js";

export interface BrowserRequest {
  readonly method: string;
  readonly url: string;
  readonly bodyDigest: string | null;
}

export interface BrowserRecipe {
  readonly schema: "soverain/guarded-browser-recipe@1";
  readonly recipeId: string;
  readonly origin: string;
  readonly selectors: Readonly<Record<string, string>>;
  readonly payload: Readonly<Record<string, unknown>>;
  readonly commitRequests: readonly BrowserRequest[];
}

export interface BrowserObservation {
  readonly origin: string;
  readonly selectors: Readonly<Record<string, string>>;
  readonly terms: Readonly<Record<string, string>>;
  readonly availability: string;
  readonly observedRequests: readonly BrowserRequest[];
  readonly mutationCount: number;
}

export interface BrowserCommitResult {
  readonly outcome: "submitted" | "ambiguous";
  readonly effectId: string | null;
  readonly requests: readonly BrowserRequest[];
  readonly evidence: unknown;
}

export function decodeBrowserCommitResult(value: unknown): BrowserCommitResult {
  const record = objectRecord(value, "Browser commit result");
  exactKeys(record, ["outcome", "effectId", "requests", "evidence"], "Browser commit result");
  if (record.outcome !== "submitted" && record.outcome !== "ambiguous") throw new Error("Browser commit outcome is invalid");
  if (record.effectId !== null && (typeof record.effectId !== "string" || record.effectId.trim() === "")) throw new Error("Browser commit effect identifier is invalid");
  if (!Array.isArray(record.requests)) throw new Error("Browser commit requests are invalid");
  const requests = record.requests.map((request, index) => decodeBrowserRequest(request, `Browser commit request ${String(index)}`));
  return {
    outcome: record.outcome,
    effectId: record.effectId as string | null,
    requests,
    evidence: record.evidence,
  };
}

export class BrowserCommitUncertainError extends Error {
  readonly result: BrowserCommitResult;

  constructor(result: BrowserCommitResult, cleanupError: unknown) {
    super(`Browser post-effect cleanup failed: ${cleanupError instanceof Error ? cleanupError.message : String(cleanupError)}`);
    this.name = "BrowserCommitUncertainError";
    this.result = result;
  }
}

export interface BrowserVerification {
  readonly outcome: "verified" | "absent" | "ambiguous";
  readonly evidence: unknown;
}

export interface GuardedBrowserPort {
  observe(recipe: BrowserRecipe): Promise<BrowserObservation>;
  commit(recipe: BrowserRecipe, receipt: ApprovalReceipt): Promise<BrowserCommitResult>;
  verify(recipe: BrowserRecipe, result: BrowserCommitResult): Promise<BrowserVerification>;
}

export interface ActionDraft {
  readonly proposalId: string;
  readonly taskId: string;
  readonly kind: ActionKind;
  readonly origin: string;
  readonly selectors: Readonly<Record<string, string>>;
  readonly payload: Readonly<Record<string, unknown>>;
  readonly commitRequests: readonly BrowserRequest[];
  readonly connectorScopes: readonly string[];
  readonly effectCeiling: EffectCeiling;
  readonly idempotencyKey: string;
  readonly preparedAt: string;
  readonly expiresAt: string;
}

export interface PreparedAction {
  readonly proposal: ActionProposal;
  readonly recipe: BrowserRecipe;
  readonly observationDigest: string;
}

export interface CommitOutcome {
  readonly state: "submitted" | "stale" | "uncertain";
  readonly result: BrowserCommitResult | null;
  readonly reason: string | null;
}

export interface ActionAdapter {
  readonly name: string;
  readonly kind: ActionKind;
  prepare(draft: ActionDraft): Promise<PreparedAction>;
  commit(prepared: PreparedAction, receipt: ApprovalReceipt): Promise<CommitOutcome>;
  verify(prepared: PreparedAction, result: BrowserCommitResult): Promise<BrowserVerification>;
}

function normalizedOrigin(value: string): string {
  const url = new URL(value);
  if (url.protocol !== "https:") throw new Error("Guarded browser origins must use HTTPS");
  if (url.username !== "" || url.password !== "") throw new Error("Guarded browser origins cannot contain credentials");
  return url.origin;
}

function validateRequestOrigin(request: BrowserRequest, origin: string): void {
  if (normalizedOrigin(request.url) !== origin) throw new Error(`Guarded browser request crossed origin: ${request.url}`);
}

function exactKeys(value: Record<string, unknown>, expected: readonly string[], label: string): void {
  const actual = Object.keys(value).sort();
  const wanted = [...expected].sort();
  if (actual.length !== wanted.length || actual.some((key, index) => key !== wanted[index])) throw new Error(`${label} has unexpected fields`);
}

function objectRecord(value: unknown, label: string): Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) throw new Error(`${label} must be an object`);
  return value as Record<string, unknown>;
}

function decodeBrowserRequest(value: unknown, label: string): BrowserRequest {
  const record = objectRecord(value, label);
  exactKeys(record, ["method", "url", "bodyDigest"], label);
  if (typeof record.method !== "string" || !/^[A-Z]+$/.test(record.method) || ["GET", "HEAD", "OPTIONS"].includes(record.method)) {
    throw new Error(`${label} must name an uppercase material method`);
  }
  if (typeof record.url !== "string") throw new Error(`${label} URL is invalid`);
  normalizedOrigin(record.url);
  if (record.bodyDigest !== null && (typeof record.bodyDigest !== "string" || !/^[0-9a-f]{64}$/.test(record.bodyDigest))) {
    throw new Error(`${label} body digest is invalid`);
  }
  return { method: record.method, url: record.url, bodyDigest: record.bodyDigest as string | null };
}

/**
 * {<A reconstructed browser recipe is valid only when its origin, selectors,
 * request shapes, observation, and identity remain inside the digest-bound
 * proposal and receipt authority. ^invariant ^human-boundary ^guarded-browser>}
 */
export function decodePreparedActionPayload(exactPayloadBase64: string, proposal: ActionProposal): PreparedAction {
  assertActionProposal(proposal);
  if (exactPayloadBase64 !== proposal.exactPayloadBase64) throw new Error("Decision card action payload differs from its proposal");
  const bytes = Buffer.from(exactPayloadBase64, "base64");
  if (bytes.length === 0 || bytes.toString("base64") !== exactPayloadBase64) throw new Error("Decision card action payload is not canonical base64");
  const value = objectRecord(JSON.parse(bytes.toString("utf8")) as unknown, "Decision card action payload");
  exactKeys(value, ["recipe", "observationDigest"], "Decision card action payload");
  if (typeof value.observationDigest !== "string" || !/^[0-9a-f]{64}$/.test(value.observationDigest)) {
    throw new Error("Decision card observation digest is invalid");
  }
  const source = objectRecord(value.recipe, "Guarded browser recipe");
  exactKeys(source, ["schema", "recipeId", "origin", "selectors", "payload", "commitRequests"], "Guarded browser recipe");
  if (source.schema !== "soverain/guarded-browser-recipe@1" || source.recipeId !== proposal.proposalId || typeof source.origin !== "string") {
    throw new Error("Decision card guarded browser recipe identity is invalid");
  }
  const origin = normalizedOrigin(source.origin);
  if (!proposal.effectCeiling.allowedOrigins.includes(origin)) throw new Error("Decision card guarded browser origin exceeds its effect ceiling");
  const selectorSource = objectRecord(source.selectors, "Guarded browser selectors");
  if (!Object.values(selectorSource).every((selector) => typeof selector === "string")) throw new Error("Guarded browser selectors must be strings");
  const selectors = selectorSource as Readonly<Record<string, string>>;
  const payload = objectRecord(source.payload, "Guarded browser payload");
  if (!Array.isArray(source.commitRequests) || source.commitRequests.length === 0 || source.commitRequests.length > proposal.effectCeiling.maxRequests) {
    throw new Error("Decision card guarded browser requests exceed its effect ceiling");
  }
  const commitRequests = source.commitRequests.map((request, index) => decodeBrowserRequest(request, `Guarded browser request ${String(index)}`));
  for (const request of commitRequests) validateRequestOrigin(request, origin);
  const recipe: BrowserRecipe = {
    schema: "soverain/guarded-browser-recipe@1",
    recipeId: source.recipeId as string,
    origin,
    selectors,
    payload,
    commitRequests,
  };
  if (proposal.expectedTerms.origin !== origin ||
    proposal.expectedTerms.selectorDigest !== digestOf(selectors) ||
    proposal.expectedTerms.requestShapeDigest !== digestOf(commitRequests) ||
    proposal.expectedTerms.observationDigest !== value.observationDigest) {
    throw new Error("Decision card guarded browser recipe differs from its approved terms");
  }
  return { proposal, recipe, observationDigest: value.observationDigest };
}

function assertPreparedActionAuthority(prepared: PreparedAction, receipt: ApprovalReceipt): void {
  const decoded = decodePreparedActionPayload(prepared.proposal.exactPayloadBase64, prepared.proposal);
  if (canonicalJson(decoded.recipe) !== canonicalJson(prepared.recipe) || decoded.observationDigest !== prepared.observationDigest) {
    throw new Error("Prepared browser action differs from its digest-bound payload");
  }
  if (receipt.proposalDigest !== prepared.proposal.digest ||
    canonicalJson(receipt.connectorScopes) !== canonicalJson(prepared.proposal.connectorScopes) ||
    canonicalJson(receipt.effectCeiling) !== canonicalJson(prepared.proposal.effectCeiling) ||
    receipt.idempotencyKey !== prepared.proposal.idempotencyKey) {
    throw new Error("Approval receipt authority differs from the prepared browser action");
  }
}

function observationBoundValue(observation: BrowserObservation): unknown {
  return {
    origin: observation.origin,
    selectors: observation.selectors,
    terms: observation.terms,
    availability: observation.availability,
    requests: observation.observedRequests,
  };
}

export class GuardedBrowserAdapter implements ActionAdapter {
  readonly name: string;
  readonly kind: ActionKind;
  readonly #port: GuardedBrowserPort;

  constructor(kind: ActionKind, port: GuardedBrowserPort) {
    this.kind = kind;
    this.name = `guarded-browser/${kind}@1`;
    this.#port = port;
  }

  async prepare(draft: ActionDraft): Promise<PreparedAction> {
    if (draft.kind !== this.kind) throw new Error(`Adapter ${this.name} cannot prepare ${draft.kind}`);
    const origin = normalizedOrigin(draft.origin);
    if (!draft.effectCeiling.allowedOrigins.includes(origin)) throw new Error("Draft origin exceeds its effect ceiling");
    for (const request of draft.commitRequests) {
      validateRequestOrigin(request, origin);
      if (["GET", "HEAD", "OPTIONS"].includes(request.method.toUpperCase())) throw new Error("A commit recipe must name a material request");
    }
    const recipe: BrowserRecipe = {
      schema: "soverain/guarded-browser-recipe@1",
      recipeId: draft.proposalId,
      origin,
      selectors: draft.selectors,
      payload: draft.payload,
      commitRequests: draft.commitRequests,
    };
    const observation = await this.#port.observe(recipe);
    this.#validateObservation(recipe, observation);
    const observationDigest = digestOf(observationBoundValue(observation));
    const exactPayloadBase64 = Buffer.from(canonicalJson({ recipe, observationDigest }), "utf8").toString("base64");
    const proposal = makeActionProposal({
      proposalId: draft.proposalId,
      taskId: draft.taskId,
      kind: draft.kind,
      adapter: this.name,
      exactPayloadBase64,
      expectedTerms: {
        ...observation.terms,
        origin,
        availability: observation.availability,
        selectorDigest: digestOf(observation.selectors),
        requestShapeDigest: digestOf(draft.commitRequests),
        observationDigest,
      },
      connectorScopes: draft.connectorScopes,
      effectCeiling: draft.effectCeiling,
      idempotencyKey: draft.idempotencyKey,
      preparedAt: draft.preparedAt,
      expiresAt: draft.expiresAt,
    });
    return decodePreparedActionPayload(exactPayloadBase64, proposal);
  }

  async commit(prepared: PreparedAction, receipt: ApprovalReceipt): Promise<CommitOutcome> {
    assertPreparedActionAuthority(prepared, receipt);
    let fresh: BrowserObservation;
    try {
      fresh = await this.#port.observe(prepared.recipe);
      this.#validateObservation(prepared.recipe, fresh);
    } catch (error) {
      return { state: "stale", result: null, reason: error instanceof Error ? error.message : String(error) };
    }
    if (digestOf(observationBoundValue(fresh)) !== prepared.observationDigest) return { state: "stale", result: null, reason: "Prepared browser terms drifted" };
    let result: BrowserCommitResult;
    try {
      result = decodeBrowserCommitResult(await this.#port.commit(prepared.recipe, receipt));
    } catch (error) {
      if (error instanceof BrowserCommitUncertainError) return { state: "uncertain", result: error.result, reason: error.message };
      return { state: "stale", result: null, reason: error instanceof Error ? error.message : String(error) };
    }
    if (result.requests.length > prepared.proposal.effectCeiling.maxRequests) {
      return { state: "uncertain", result, reason: "Browser commit exceeded its request ceiling" };
    }
    try {
      for (const request of result.requests) validateRequestOrigin(request, prepared.recipe.origin);
    } catch (error) {
      return { state: "uncertain", result, reason: error instanceof Error ? error.message : String(error) };
    }
    if (digestOf(result.requests) !== digestOf(prepared.recipe.commitRequests)) {
      return { state: "uncertain", result, reason: "Browser commit request shape differed from the approved recipe" };
    }
    if (result.outcome === "ambiguous") return { state: "uncertain", result, reason: "The external outcome is ambiguous" };
    return { state: "submitted", result, reason: null };
  }

  verify(prepared: PreparedAction, result: BrowserCommitResult): Promise<BrowserVerification> {
    const persisted = decodeBrowserCommitResult(result);
    if (persisted.outcome !== "submitted") throw new Error("Only a submitted browser result may be verified");
    if (persisted.requests.length > prepared.proposal.effectCeiling.maxRequests) throw new Error("Persisted browser result exceeds its request ceiling");
    for (const request of persisted.requests) validateRequestOrigin(request, prepared.recipe.origin);
    if (digestOf(persisted.requests) !== digestOf(prepared.recipe.commitRequests)) throw new Error("Persisted browser result differs from the approved request shape");
    return this.#port.verify(prepared.recipe, persisted);
  }

  #validateObservation(recipe: BrowserRecipe, observation: BrowserObservation): void {
    if (normalizedOrigin(observation.origin) !== recipe.origin) throw new Error("Browser observation origin drifted");
    if (observation.mutationCount !== 0) throw new Error("Browser preparation attempted a remote mutation");
    for (const request of observation.observedRequests) {
      validateRequestOrigin(request, recipe.origin);
      if (!["GET", "HEAD", "OPTIONS"].includes(request.method.toUpperCase())) throw new Error("Browser preparation made a material request");
    }
    if (canonicalJson(observation.selectors) !== canonicalJson(recipe.selectors)) throw new Error("Browser selector boundary drifted during preparation");
  }
}

export interface ActionRunControl {
  consumeReceipt(receiptId: string, card: DecisionCard, at?: string): ApprovalReceipt;
  transition(nodeId: string, state: RunState, privateEvent?: unknown, at?: string): void;
}

export interface ActionExecution {
  readonly state: "completed" | "stale" | "uncertain";
  readonly verification: BrowserVerification | null;
}

export class ActionController {
  async execute(options: {
    readonly nodeId: string;
    readonly card: DecisionCard;
    readonly receiptId: string;
    readonly prepared: PreparedAction;
    readonly adapter: ActionAdapter;
    readonly control: ActionRunControl;
    readonly at?: string;
  }): Promise<ActionExecution> {
    const at = options.at ?? new Date().toISOString();
    if (options.card.proposal.digest !== options.prepared.proposal.digest) throw new Error("Decision card does not bind the prepared action");
    const receipt = options.control.consumeReceipt(options.receiptId, options.card, at);
    /** {<The committing event is the durable no-retry journal written before the material request; after restart, a consumed receipt at this phase can only become uncertain. ^invariant ^action-crash-reconciliation ^durability ^idempotency>} */
    options.control.transition(options.nodeId, "committing", { receiptId: receipt.receiptId, proposalDigest: options.card.proposal.digest }, at);
    const committed = await options.adapter.commit(options.prepared, receipt);
    if (committed.state === "stale") {
      options.control.transition(options.nodeId, "stale", { reason: committed.reason }, at);
      return { state: "stale", verification: null };
    }
    if (committed.state === "uncertain" || committed.result === null) {
      options.control.transition(options.nodeId, "uncertain", { reason: committed.reason }, at);
      return { state: "uncertain", verification: null };
    }
    /** {<The exact submitted result is encrypted before effect verification so restart may repeat only read-only verification, never the material request. ^invariant ^action-crash-reconciliation ^post-effect-cleanup ^durability>} */
    options.control.transition(options.nodeId, "verifying-effect", {
      receiptId: receipt.receiptId,
      proposalDigest: options.card.proposal.digest,
      result: committed.result,
    }, at);
    let verification: BrowserVerification;
    try {
      verification = await options.adapter.verify(options.prepared, committed.result);
    } catch (error) {
      options.control.transition(options.nodeId, "uncertain", { reason: error instanceof Error ? error.message : String(error) }, at);
      return { state: "uncertain", verification: null };
    }
    if (verification.outcome !== "verified") {
      options.control.transition(options.nodeId, "uncertain", { verification }, at);
      return { state: "uncertain", verification };
    }
    options.control.transition(options.nodeId, "completed", { verification }, at);
    return { state: "completed", verification };
  }
}

export function guardedBrowserAdapters(port: GuardedBrowserPort): ReadonlyMap<ActionKind, ActionAdapter> {
  return new Map(([
    "purchase",
    "booking",
    "cancellation",
    "refill-request",
    "message",
    "email",
    "calendar",
  ] as const).map((kind) => [kind, new GuardedBrowserAdapter(kind, port)]));
}
