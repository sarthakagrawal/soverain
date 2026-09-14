import { mkdirSync } from "node:fs";
import { join, resolve } from "node:path";

import { EncryptedRecordStore, InjectedKeyProvider, MacOsKeychainProvider, type KeyProvider } from "@soverain/private-store";
import { resolveDataDir } from "@soverain/soverain-sqlite";

import { ActionController, decodePreparedActionPayload, GuardedBrowserAdapter, type ActionExecution, type BrowserCommitResult, type GuardedBrowserPort, type PreparedAction } from "./actions.js";
import type { DecisionCard } from "./agent-records.js";
import { ApprovalAuthority, type ExportedApprovalKeys } from "./approval.js";
import { ConnectorGrantRegistry } from "./connector-grants.js";
import type { HumanRuling } from "./agent-state.js";
import type { AgentOutcome } from "./orchestrator.js";
import { EncryptedProcessStore } from "./process.js";
import { RunGraph, type RulingOutcome } from "./run-graph.js";

const APPROVAL_KEYS_RECORD = "approval-authority";

export interface ControlPlane {
  readonly stateDir: string;
  readonly records: EncryptedRecordStore;
  readonly graph: RunGraph;
  readonly approval: ApprovalAuthority;
  readonly grants: ConnectorGrantRegistry;
  readonly processes: EncryptedProcessStore;
  close(): void;
}

export interface OpenControlPlaneOptions {
  readonly stateDir?: string;
  readonly keys?: KeyProvider;
  readonly env?: Readonly<Record<string, string | undefined>>;
}

export interface TaskCompletionPort {
  complete(taskId: string, outcome: "rejected" | "verified"): void;
}

export interface AgentResumptionPort {
  ready(): Promise<void>;
  resume(nodeId: string, feedback: { readonly cardId: string; readonly text: string; readonly observedAt: string }): Promise<AgentOutcome>;
  continueAfterProcess(nodeId: string): Promise<AgentOutcome>;
}

export function defaultReckonStateDir(env: Readonly<Record<string, string | undefined>> = process.env): string {
  return resolveDataDir("reckon", env);
}

export function injectedKeysFromEnvironment(env: Readonly<Record<string, string | undefined>>): KeyProvider | null {
  const secret = env.RECKON_PRIVATE_KEY_BASE64;
  if (secret === undefined) return null;
  const bytes = Buffer.from(secret, "base64");
  if (bytes.length !== 32) throw new Error("RECKON_PRIVATE_KEY_BASE64 must encode exactly 32 bytes");
  return new InjectedKeyProvider({ id: env.RECKON_PRIVATE_KEY_ID ?? "reckon-injected-v1", bytes });
}

export function openControlPlane(options: OpenControlPlaneOptions = {}): ControlPlane {
  const env = options.env ?? process.env;
  const stateDir = resolve(options.stateDir ?? defaultReckonStateDir(env));
  mkdirSync(stateDir, { recursive: true, mode: 0o700 });
  const keys = options.keys ?? injectedKeysFromEnvironment(env) ?? new MacOsKeychainProvider("dev.soverain.reckon.private-store");
  const records = new EncryptedRecordStore(join(stateDir, "private"), keys);
  let exported = records.getJson<ExportedApprovalKeys>(APPROVAL_KEYS_RECORD);
  if (exported === null) {
    const authority = ApprovalAuthority.generate();
    exported = authority.export();
    records.putJson(APPROVAL_KEYS_RECORD, exported);
  }
  const approval = ApprovalAuthority.import(exported);
  const graph = new RunGraph(join(stateDir, "runs.sqlite"), keys, approval);
  const grants = new ConnectorGrantRegistry(records);
  const processes = new EncryptedProcessStore(records);
  return {
    stateDir,
    records,
    graph,
    approval,
    grants,
    processes,
    close: () => graph.close(),
  };
}

export function preparedActionFromCardPayload(exactPayloadBase64: string, proposal: PreparedAction["proposal"]): PreparedAction {
  return decodePreparedActionPayload(exactPayloadBase64, proposal);
}

export class DecisionService {
  readonly #plane: ControlPlane;
  readonly #port: GuardedBrowserPort;
  readonly #tasks: TaskCompletionPort | null;
  readonly #resumption: AgentResumptionPort | null;

  constructor(plane: ControlPlane, port: GuardedBrowserPort, tasks: TaskCompletionPort | null = null, resumption: AgentResumptionPort | null = null) {
    this.#plane = plane;
    this.#port = port;
    this.#tasks = tasks;
    this.#resumption = resumption;
  }

  async respond(cardId: string, ruling: HumanRuling, feedback: string | null = null, at = new Date().toISOString()): Promise<{ readonly ruling: RulingOutcome; readonly action: ActionExecution | null; readonly agent: AgentOutcome | null }> {
    const card = this.#plane.graph.getCard(cardId);
    if (card === null) throw new Error(`No Reckon decision card ${cardId}`);
    if (ruling === "feedback" && this.#resumption === null) throw new Error("Feedback requires a configured durable agent resumption port");
    if (ruling === "feedback") await this.#resumption!.ready();
    if (ruling === "yes" && card.proposal.schema === "soverain/reckon-process-patch@1" && this.#resumption !== null) await this.#resumption.ready();
    if (ruling === "yes" && card.proposal.schema === "soverain/reckon-process-patch@1") {
      const committed = this.#plane.processes.commitPatch(card.proposal, at, (apply, target) => {
        const outcome = this.#plane.graph.respond(cardId, ruling, feedback, at);
        if (outcome.receipt === null) return { ruling: outcome, action: null };
        this.#plane.graph.consumeReceipt(outcome.receipt.receiptId, card, at);
        this.#plane.graph.transition(outcome.nodeId, "committing", {
          receiptId: outcome.receipt.receiptId,
          targetProcessDigest: target.digest,
          appliedAt: at,
        }, at);
        let process;
        try {
          process = apply();
        } catch (error) {
          this.#plane.graph.transition(outcome.nodeId, "uncertain", { reason: error instanceof Error ? error.message : String(error) }, at);
          return { ruling: outcome, action: { state: "uncertain" as const, verification: null } };
        }
        if (process.digest !== target.digest) throw new Error("Applied process differs from its persisted commit target");
        this.#plane.graph.transition(outcome.nodeId, "verifying-effect", { processDigest: process.digest }, at);
        const verified = this.#plane.processes.get(process.processId);
        if (verified === null || verified.digest !== process.digest) {
          this.#plane.graph.transition(outcome.nodeId, "uncertain", { processId: process.processId }, at);
          return { ruling: outcome, action: { state: "uncertain" as const, verification: { outcome: "ambiguous" as const, evidence: { processId: process.processId } } } };
        }
        const verification = { outcome: "verified" as const, evidence: { processId: process.processId, processDigest: process.digest } };
        this.#plane.graph.transition(outcome.nodeId, "completed", verification, at);
        return { ruling: outcome, action: { state: "completed" as const, verification } };
      });
      const agent = committed.action?.state === "completed" && this.#resumption !== null
        ? await this.#resumption.continueAfterProcess(committed.ruling.nodeId)
        : null;
      return { ...committed, agent };
    }
    let prepared: PreparedAction | null = null;
    let adapter: GuardedBrowserAdapter | null = null;
    if (ruling === "yes" && card.proposal.schema === "soverain/reckon-action-proposal@1") {
      this.#plane.grants.assertAllows(card.proposal, at);
      prepared = preparedActionFromCardPayload(card.proposal.exactPayloadBase64, card.proposal);
      adapter = new GuardedBrowserAdapter(card.proposal.kind, this.#port);
      if (adapter.name !== card.proposal.adapter) throw new Error("Approved proposal names an unsupported adapter version");
    }
    const outcome = this.#plane.graph.respond(cardId, ruling, feedback, at);
    if (outcome.receipt === null) {
      if (outcome.state === "closed-rejected") this.#tasks?.complete(card.taskId, "rejected");
      if (outcome.state === "superseded") {
        // {<Feedback cannot stop at superseded: the controller reads its encrypted event and invokes the durable resumption port. ^invariant ^process-learning>}
        const persisted = this.#plane.graph.latestFeedback(outcome.nodeId);
        if (persisted === null || persisted.cardId !== cardId || this.#resumption === null) throw new Error("Persisted feedback cannot be resumed");
        const agent = await this.#resumption.resume(outcome.nodeId, { cardId: persisted.cardId, text: persisted.feedback, observedAt: persisted.occurredAt });
        return { ruling: outcome, action: null, agent };
      }
      return { ruling: outcome, action: null, agent: null };
    }
    if (prepared === null || adapter === null) throw new Error("Approved action was not validated before its ruling");
    const action = await new ActionController().execute({
      nodeId: outcome.nodeId,
      card,
      receiptId: outcome.receipt.receiptId,
      prepared,
      adapter,
      control: this.#plane.graph,
      at,
    });
    if (action.state === "completed") this.#tasks?.complete(card.taskId, "verified");
    return { ruling: outcome, action, agent: null };
  }

  /** {<The single restart command reconciles persisted Feedback, process patches, and action phases without another human ruling; an action request is never replayed after its receipt was consumed. ^invariant ^durability ^process-learning ^action-crash-reconciliation ^idempotency>} */
  async resumeFeedback(nodeId: string): Promise<AgentOutcome | ActionExecution> {
    const run = this.#plane.graph.getRun(nodeId);
    if (run === null) throw new Error(`No persisted agent run ${nodeId}`);
    const card = this.#plane.graph.latestCardForNode(nodeId);
    if ((run.state === "approved" || run.state === "committing" || run.state === "verifying-effect") &&
      card?.proposal.schema === "soverain/reckon-action-proposal@1") {
      return this.#reconcileActionDecision(nodeId, card, new Date().toISOString());
    }
    if (run.state === "uncertain" && card?.proposal.schema === "soverain/reckon-action-proposal@1") {
      throw new Error("Action effect cannot be retried from uncertain");
    }
    if (this.#resumption === null) throw new Error("Agent retry requires a configured durable resumption port");
    await this.#resumption.ready();
    if (run.state === "completed") {
      if (card === null || card.proposal.schema !== "soverain/reckon-process-patch@1") {
        throw new Error("Only a completed process decision may resume agent work");
      }
      return this.#resumption.continueAfterProcess(nodeId);
    }
    if (run.state === "approved" || run.state === "committing" || run.state === "verifying-effect") {
      if (card === null || card.proposal.schema !== "soverain/reckon-process-patch@1") {
        throw new Error("Only an interrupted action or process decision may use effect reconciliation");
      }
      const action = this.#reconcileProcessDecision(nodeId, card, new Date().toISOString());
      if (action.state !== "completed") throw new Error(`Interrupted process decision reconciled as ${action.state}`);
      return this.#resumption.continueAfterProcess(nodeId);
    }
    if (run.state !== "superseded" && run.state !== "researching") {
      throw new Error(`Agent feedback cannot be retried from ${run.state}`);
    }
    const persisted = this.#plane.graph.latestFeedback(nodeId);
    if (persisted === null) throw new Error(`No persisted Feedback event for ${nodeId}`);
    return this.#resumption.resume(nodeId, { cardId: persisted.cardId, text: persisted.feedback, observedAt: persisted.occurredAt });
  }

  async #reconcileActionDecision(nodeId: string, card: DecisionCard, at: string): Promise<ActionExecution> {
    if (card.proposal.schema !== "soverain/reckon-action-proposal@1") throw new Error("Action reconciliation requires an action proposal card");
    const persisted = this.#plane.graph.receiptForCard(card);
    if (persisted === null) throw new Error("Interrupted action decision has no approval receipt");
    const prepared = preparedActionFromCardPayload(card.proposal.exactPayloadBase64, card.proposal);
    const adapter = new GuardedBrowserAdapter(card.proposal.kind, this.#port);
    if (adapter.name !== card.proposal.adapter) throw new Error("Approved proposal names an unsupported adapter version");
    const run = this.#plane.graph.getRun(nodeId);
    if (run === null) throw new Error(`No persisted agent run ${nodeId}`);

    if (run.state === "approved") {
      if (persisted.consumedAt !== null) {
        this.#plane.graph.transition(nodeId, "uncertain", { reason: "action receipt was consumed before its durable commit journal" }, at);
        return { state: "uncertain", verification: null };
      }
      if (Date.parse(at) >= Date.parse(persisted.receipt.expiresAt)) {
        this.#plane.graph.transition(nodeId, "stale", { reason: "unconsumed action approval expired during restart" }, at);
        return { state: "stale", verification: null };
      }
      try {
        this.#plane.grants.assertAllows(card.proposal, at);
      } catch (error) {
        this.#plane.graph.transition(nodeId, "stale", { reason: error instanceof Error ? error.message : String(error) }, at);
        return { state: "stale", verification: null };
      }
      const action = await new ActionController().execute({
        nodeId,
        card,
        receiptId: persisted.receipt.receiptId,
        prepared,
        adapter,
        control: this.#plane.graph,
        at,
      });
      if (action.state === "completed") this.#tasks?.complete(card.taskId, "verified");
      return action;
    }

    if (run.state === "committing") {
      let marker;
      try {
        marker = this.#plane.graph.latestActionStart(nodeId);
      } catch (error) {
        this.#plane.graph.transition(nodeId, "uncertain", { reason: error instanceof Error ? error.message : String(error) }, at);
        return { state: "uncertain", verification: null };
      }
      const reason = persisted.consumedAt === null || marker === null || marker.receiptId !== persisted.receipt.receiptId || marker.proposalDigest !== card.proposal.digest
        ? "action commit journal or consumed receipt is inconsistent after restart"
        : "approved material action may have reached the external system before restart";
      /** {<A consumed receipt stranded at committing is terminal uncertainty: the controller never invokes commit again because the external effect may already exist. ^invariant ^action-crash-reconciliation ^post-effect-cleanup ^durability ^idempotency>} */
      this.#plane.graph.transition(nodeId, "uncertain", { reason, receiptId: persisted.receipt.receiptId }, at);
      return { state: "uncertain", verification: null };
    }

    if (run.state !== "verifying-effect") throw new Error(`Action reconciliation cannot continue from ${run.state}`);
    let marker;
    try {
      marker = this.#plane.graph.latestActionCommit(nodeId);
    } catch (error) {
      this.#plane.graph.transition(nodeId, "uncertain", { reason: error instanceof Error ? error.message : String(error) }, at);
      return { state: "uncertain", verification: null };
    }
    if (persisted.consumedAt === null || marker === null || marker.receiptId !== persisted.receipt.receiptId || marker.proposalDigest !== card.proposal.digest) {
      this.#plane.graph.transition(nodeId, "uncertain", { reason: "submitted action result or consumed receipt is missing after restart" }, at);
      return { state: "uncertain", verification: null };
    }
    let verification;
    try {
      verification = await adapter.verify(prepared, marker.result as BrowserCommitResult);
    } catch (error) {
      this.#plane.graph.transition(nodeId, "uncertain", { reason: error instanceof Error ? error.message : String(error) }, at);
      return { state: "uncertain", verification: null };
    }
    if (verification.outcome !== "verified") {
      this.#plane.graph.transition(nodeId, "uncertain", { verification, reconciled: true }, at);
      return { state: "uncertain", verification };
    }
    this.#plane.graph.transition(nodeId, "completed", { verification, reconciled: true }, at);
    this.#tasks?.complete(card.taskId, "verified");
    return { state: "completed", verification };
  }

  #reconcileProcessDecision(nodeId: string, card: DecisionCard, at: string): ActionExecution {
    if (card.proposal.schema !== "soverain/reckon-process-patch@1") throw new Error("Process reconciliation requires a process patch card");
    const patch = card.proposal;
    const persisted = this.#plane.graph.receiptForCard(card);
    if (persisted === null) throw new Error("Interrupted process decision has no approval receipt");
    return this.#plane.processes.withPatchLock(patch, (locked) => {
      let receiptConsumed = persisted.consumedAt !== null;
      let run = this.#plane.graph.getRun(nodeId);
      if (run === null) throw new Error(`No persisted agent run ${nodeId}`);
      let process = locked.current;
      let marker = this.#plane.graph.latestProcessCommit(nodeId);
      if (run.state === "approved") {
        if (persisted.consumedAt === null) {
          if (Date.parse(at) >= Date.parse(persisted.receipt.expiresAt)) {
            this.#plane.graph.transition(nodeId, "stale", { reason: "unconsumed process approval expired during restart" }, at);
            return { state: "stale", verification: null };
          }
          this.#plane.graph.consumeReceipt(persisted.receipt.receiptId, card, at);
          receiptConsumed = true;
        }
        if (process.digest !== patch.baseProcessDigest) {
          this.#plane.graph.transition(nodeId, "stale", { reason: "standing process changed before restart reconciliation" }, at);
          return { state: "stale", verification: null };
        }
        const target = locked.preview(persisted.receipt.issuedAt);
        marker = {
          receiptId: persisted.receipt.receiptId,
          targetProcessDigest: target.digest,
          appliedAt: persisted.receipt.issuedAt,
        };
        this.#plane.graph.transition(nodeId, "committing", marker, at);
        run = this.#plane.graph.getRun(nodeId)!;
      }
      if (run.state === "committing") {
        marker ??= this.#plane.graph.latestProcessCommit(nodeId);
        if (marker === null || marker.receiptId !== persisted.receipt.receiptId || !receiptConsumed) {
          this.#plane.graph.transition(nodeId, "uncertain", { reason: "process commit marker or consumed receipt is missing" }, at);
          return { state: "uncertain", verification: null };
        }
        if (process.digest === patch.baseProcessDigest) {
          const target = locked.preview(marker.appliedAt);
          if (target.digest !== marker.targetProcessDigest) {
            this.#plane.graph.transition(nodeId, "uncertain", { reason: "process commit target cannot be reproduced" }, at);
            return { state: "uncertain", verification: null };
          }
          process = locked.apply(marker.appliedAt);
        } else if (process.digest !== marker.targetProcessDigest) {
          this.#plane.graph.transition(nodeId, "uncertain", { reason: "standing process differs from both reviewed base and commit target" }, at);
          return { state: "uncertain", verification: null };
        }
        this.#plane.graph.transition(nodeId, "verifying-effect", { processDigest: process.digest, reconciled: true }, at);
        run = this.#plane.graph.getRun(nodeId)!;
      }
      if (run.state !== "verifying-effect") throw new Error(`Process reconciliation cannot continue from ${run.state}`);
      marker ??= this.#plane.graph.latestProcessCommit(nodeId);
      if (marker === null || process.digest !== marker.targetProcessDigest) {
        this.#plane.graph.transition(nodeId, "uncertain", { reason: "reconciled process effect is ambiguous" }, at);
        return { state: "uncertain", verification: null };
      }
      const verification = { outcome: "verified" as const, evidence: { processId: process.processId, processDigest: process.digest, reconciled: true } };
      this.#plane.graph.transition(nodeId, "completed", verification, at);
      return { state: "completed", verification };
    });
  }
}
