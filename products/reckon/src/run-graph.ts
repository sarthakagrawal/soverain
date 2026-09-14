import { randomUUID } from "node:crypto";

import { openJson, sealJson, type EncryptedEnvelope, type KeyProvider } from "@soverain/private-store";
import { migrate, openDatabase, type SqliteDatabase } from "@soverain/soverain-sqlite";

import { ApprovalAuthority, type ApprovalReceipt } from "./approval.js";
import { assertDecisionCard, digestOf, type AgentEnvelope, type DecisionCard } from "./agent-records.js";
import { assertTransition, rulingState, type HumanRuling, type RunState } from "./agent-state.js";

export interface PrivateRunContent {
  readonly request: string;
  readonly sources: readonly string[];
  readonly checkpoint: unknown;
}

export interface RunSnapshot {
  readonly envelope: AgentEnvelope;
  readonly content: PrivateRunContent;
  readonly state: RunState;
  readonly createdAt: string;
  readonly updatedAt: string;
  readonly payloadDigest: string;
}

export interface RulingOutcome {
  readonly ruling: HumanRuling;
  readonly nodeId: string;
  readonly state: RunState;
  readonly receipt: ApprovalReceipt | null;
}

export interface PersistedFeedback {
  readonly cardId: string;
  readonly feedback: string;
  readonly occurredAt: string;
}

export interface PersistedApprovalReceipt {
  readonly receipt: ApprovalReceipt;
  readonly consumedAt: string | null;
}

export interface PersistedProcessCommit {
  readonly receiptId: string;
  readonly targetProcessDigest: string;
  readonly appliedAt: string;
}

export interface PersistedActionStart {
  readonly receiptId: string;
  readonly proposalDigest: string;
}

export interface PersistedActionCommit extends PersistedActionStart {
  readonly result: unknown;
}

function privateAad(kind: string, id: string, digest: string): Buffer {
  return Buffer.from(`soverain/reckon-private\0${kind}\0${id}\0${digest}`, "utf8");
}

function opaqueProjectionId(kind: "node" | "root" | "card", value: string): string {
  return digestOf({ kind, value });
}

function serializedEnvelope(envelope: EncryptedEnvelope): string {
  return JSON.stringify(envelope);
}

function parsedEnvelope(value: unknown): EncryptedEnvelope {
  if (typeof value !== "string") throw new Error("Encrypted Reckon record is missing");
  return JSON.parse(value) as EncryptedEnvelope;
}

function text(value: unknown, label: string): string {
  if (typeof value !== "string") throw new Error(`${label} is missing from the run graph`);
  return value;
}

export class RunGraph {
  readonly #db: SqliteDatabase;
  readonly #keys: KeyProvider;
  readonly #approval: ApprovalAuthority;

  constructor(path: string, keys: KeyProvider, approval: ApprovalAuthority) {
    this.#db = openDatabase(path);
    this.#keys = keys;
    this.#approval = approval;
    migrate(this.#db, [{
      version: 1,
      statements: [
        "CREATE TABLE runs (node_id TEXT PRIMARY KEY, root_id TEXT NOT NULL, parent_id TEXT, state TEXT NOT NULL, created_at TEXT NOT NULL, updated_at TEXT NOT NULL, payload_digest TEXT NOT NULL, private_envelope TEXT NOT NULL)",
        "CREATE INDEX runs_root_state ON runs(root_id, state, created_at)",
        "CREATE TABLE events (event_id TEXT PRIMARY KEY, node_id TEXT NOT NULL REFERENCES runs(node_id), from_state TEXT, to_state TEXT NOT NULL, occurred_at TEXT NOT NULL, private_digest TEXT, private_envelope TEXT)",
        "CREATE INDEX events_node_time ON events(node_id, occurred_at)",
        "CREATE TABLE cards (card_id TEXT PRIMARY KEY, node_id TEXT NOT NULL REFERENCES runs(node_id), card_digest TEXT NOT NULL, proposal_digest TEXT NOT NULL, status TEXT NOT NULL, created_at TEXT NOT NULL, expires_at TEXT NOT NULL, private_envelope TEXT NOT NULL)",
        "CREATE INDEX cards_status_time ON cards(status, created_at)",
        "CREATE TABLE receipts (receipt_id TEXT PRIMARY KEY, card_id TEXT NOT NULL REFERENCES cards(card_id), proposal_digest TEXT NOT NULL, expires_at TEXT NOT NULL, consumed_at TEXT, private_envelope TEXT NOT NULL)",
        "CREATE UNIQUE INDEX receipts_idempotency ON receipts(proposal_digest, card_id)",
        "CREATE TABLE private_metrics (metric_id TEXT PRIMARY KEY, occurred_at TEXT NOT NULL, metric_digest TEXT NOT NULL, private_envelope TEXT NOT NULL)",
      ],
    }, {
      version: 2,
      statements: [
        "CREATE TABLE agent_outcomes (outcome_id TEXT PRIMARY KEY, node_id TEXT NOT NULL REFERENCES runs(node_id), occurred_at TEXT NOT NULL, outcome_digest TEXT NOT NULL, private_envelope TEXT NOT NULL)",
        "CREATE INDEX agent_outcomes_node_time ON agent_outcomes(node_id, occurred_at)",
      ],
    }]);
  }

  close(): void {
    this.#db.close();
  }

  createRun(envelope: AgentEnvelope, content: PrivateRunContent, at = new Date().toISOString()): RunSnapshot {
    const payload = { envelope, content };
    const payloadDigest = digestOf(payload);
    const nodeId = opaqueProjectionId("node", envelope.nodeId);
    const rootId = opaqueProjectionId("root", envelope.rootTaskId);
    const parentId = envelope.parentNodeId === null ? null : opaqueProjectionId("node", envelope.parentNodeId);
    const sealed = sealJson(this.#keys, payload, privateAad("run", nodeId, payloadDigest));
    this.#db.transaction(() => {
      this.#db.prepare("INSERT INTO runs(node_id, root_id, parent_id, state, created_at, updated_at, payload_digest, private_envelope) VALUES(?, ?, ?, ?, ?, ?, ?, ?)")
        .run(nodeId, rootId, parentId, "queued", at, at, payloadDigest, serializedEnvelope(sealed));
      this.#event(nodeId, null, "queued", at, null);
    });
    return { envelope, content, state: "queued", createdAt: at, updatedAt: at, payloadDigest };
  }

  getRun(nodeId: string): RunSnapshot | null {
    return this.#runFromStorageId(opaqueProjectionId("node", nodeId));
  }

  #runFromStorageId(nodeId: string): RunSnapshot | null {
    const row = this.#db.prepare("SELECT state, created_at, updated_at, payload_digest, private_envelope FROM runs WHERE node_id = ?").get(nodeId);
    if (row === undefined) return null;
    const payloadDigest = text(row.payload_digest, "payload_digest");
    const payload = openJson<{ envelope: AgentEnvelope; content: PrivateRunContent }>(
      this.#keys,
      parsedEnvelope(row.private_envelope),
      privateAad("run", nodeId, payloadDigest),
    );
    return {
      ...payload,
      state: text(row.state, "state") as RunState,
      createdAt: text(row.created_at, "created_at"),
      updatedAt: text(row.updated_at, "updated_at"),
      payloadDigest,
    };
  }

  saveCheckpoint(nodeId: string, checkpoint: unknown, at = new Date().toISOString()): void {
    const current = this.getRun(nodeId);
    if (current === null) throw new Error(`No Reckon run ${nodeId}`);
    const content = { ...current.content, checkpoint };
    const payload = { envelope: current.envelope, content };
    const payloadDigest = digestOf(payload);
    const storageNodeId = opaqueProjectionId("node", nodeId);
    const sealed = sealJson(this.#keys, payload, privateAad("run", storageNodeId, payloadDigest));
    const changed = this.#db.prepare("UPDATE runs SET updated_at = ?, payload_digest = ?, private_envelope = ? WHERE node_id = ? AND payload_digest = ?")
      .run(at, payloadDigest, serializedEnvelope(sealed), storageNodeId, current.payloadDigest);
    if (changed.changes !== 1) throw new Error("Concurrent Reckon checkpoint update lost");
  }

  /** {<A finished agent turn persists its checkpoint, normalized outcome, and optional decision card in one transaction. ^invariant ^durability ^privacy>} */
  completeAgentTurn(nodeId: string, checkpoint: unknown, outcome: unknown, card: DecisionCard | null, at = new Date().toISOString()): void {
    if (typeof outcome !== "object" || outcome === null || Array.isArray(outcome)) throw new Error("Agent outcome must be an object");
    const kind = (outcome as Record<string, unknown>).kind;
    if ((kind === "decision-card") !== (card !== null)) throw new Error("Agent outcome and decision card must be persisted together");
    if (card !== null) {
      assertDecisionCard(card);
      const outcomeCard = (outcome as Record<string, unknown>).card;
      if (digestOf(outcomeCard) !== digestOf(card)) throw new Error("Agent outcome carries another decision card");
    }
    this.#db.transaction(() => {
      const current = this.getRun(nodeId);
      if (current === null) throw new Error(`No Reckon run ${nodeId}`);
      assertTransition(current.state, "verifying");
      const content = { ...current.content, checkpoint };
      const payload = { envelope: current.envelope, content };
      const payloadDigest = digestOf(payload);
      const storageNodeId = opaqueProjectionId("node", nodeId);
      const sealedPayload = sealJson(this.#keys, payload, privateAad("run", storageNodeId, payloadDigest));
      const outcomeId = randomUUID();
      const outcomeDigest = digestOf(outcome);
      const sealedOutcome = sealJson(this.#keys, outcome, privateAad("outcome", outcomeId, outcomeDigest));
      this.#db.prepare("INSERT INTO agent_outcomes(outcome_id, node_id, occurred_at, outcome_digest, private_envelope) VALUES(?, ?, ?, ?, ?)")
        .run(outcomeId, storageNodeId, at, outcomeDigest, serializedEnvelope(sealedOutcome));
      const changed = this.#db.prepare("UPDATE runs SET state = ?, updated_at = ?, payload_digest = ?, private_envelope = ? WHERE node_id = ? AND state = ? AND payload_digest = ?")
        .run("verifying", at, payloadDigest, serializedEnvelope(sealedPayload), storageNodeId, current.state, current.payloadDigest);
      if (changed.changes !== 1) throw new Error("Concurrent Reckon agent-turn completion lost");
      this.#event(storageNodeId, current.state, "verifying", at, { outcomeId, outcomeDigest });
      if (card === null) return;
      const storageCardId = opaqueProjectionId("card", card.cardId);
      const sealedCard = sealJson(this.#keys, card, privateAad("card", storageCardId, card.digest));
      this.#db.prepare("INSERT INTO cards(card_id, node_id, card_digest, proposal_digest, status, created_at, expires_at, private_envelope) VALUES(?, ?, ?, ?, ?, ?, ?, ?)")
        .run(storageCardId, storageNodeId, card.digest, card.proposal.digest, "pending", card.createdAt, card.expiresAt, serializedEnvelope(sealedCard));
      const awaiting = this.#db.prepare("UPDATE runs SET state = ?, updated_at = ? WHERE node_id = ? AND state = ?")
        .run("awaiting-decision", at, storageNodeId, "verifying");
      if (awaiting.changes !== 1) throw new Error("Concurrent Reckon card transition lost");
      this.#event(storageNodeId, "verifying", "awaiting-decision", at, { cardId: card.cardId, cardDigest: card.digest });
    });
  }

  latestAgentOutcome<T = unknown>(nodeId: string): T | null {
    const row = this.#db.prepare("SELECT outcome_id, outcome_digest, private_envelope FROM agent_outcomes WHERE node_id = ? ORDER BY occurred_at DESC, rowid DESC LIMIT 1")
      .get(opaqueProjectionId("node", nodeId));
    if (row === undefined) return null;
    const outcomeId = text(row.outcome_id, "outcome_id");
    const outcomeDigest = text(row.outcome_digest, "outcome_digest");
    return openJson<T>(this.#keys, parsedEnvelope(row.private_envelope), privateAad("outcome", outcomeId, outcomeDigest));
  }

  transition(nodeId: string, to: RunState, privateEvent: unknown = null, at = new Date().toISOString()): void {
    this.#db.transaction(() => {
      const storageNodeId = opaqueProjectionId("node", nodeId);
      const row = this.#db.prepare("SELECT state FROM runs WHERE node_id = ?").get(storageNodeId);
      if (row === undefined) throw new Error(`No Reckon run ${nodeId}`);
      const from = text(row.state, "state") as RunState;
      assertTransition(from, to);
      const changed = this.#db.prepare("UPDATE runs SET state = ?, updated_at = ? WHERE node_id = ? AND state = ?").run(to, at, storageNodeId, from);
      if (changed.changes !== 1) throw new Error("Concurrent Reckon run transition lost");
      this.#event(storageNodeId, from, to, at, privateEvent);
    });
  }

  putDecisionCard(nodeId: string, card: DecisionCard): void {
    assertDecisionCard(card);
    this.#db.transaction(() => {
      const storageNodeId = opaqueProjectionId("node", nodeId);
      const storageCardId = opaqueProjectionId("card", card.cardId);
      const row = this.#db.prepare("SELECT state FROM runs WHERE node_id = ?").get(storageNodeId);
      if (row === undefined) throw new Error(`No Reckon run ${nodeId}`);
      const from = text(row.state, "state") as RunState;
      assertTransition(from, "awaiting-decision");
      const sealed = sealJson(this.#keys, card, privateAad("card", storageCardId, card.digest));
      this.#db.prepare("INSERT INTO cards(card_id, node_id, card_digest, proposal_digest, status, created_at, expires_at, private_envelope) VALUES(?, ?, ?, ?, ?, ?, ?, ?)")
        .run(storageCardId, storageNodeId, card.digest, card.proposal.digest, "pending", card.createdAt, card.expiresAt, serializedEnvelope(sealed));
      const changed = this.#db.prepare("UPDATE runs SET state = ?, updated_at = ? WHERE node_id = ? AND state = ?").run("awaiting-decision", card.createdAt, storageNodeId, from);
      if (changed.changes !== 1) throw new Error("Concurrent Reckon card transition lost");
      this.#event(storageNodeId, from, "awaiting-decision", card.createdAt, { cardId: card.cardId, cardDigest: card.digest });
    });
  }

  getCard(cardId: string): DecisionCard | null {
    return this.#cardFromStorageId(opaqueProjectionId("card", cardId));
  }

  #cardFromStorageId(cardId: string): DecisionCard | null {
    const row = this.#db.prepare("SELECT card_digest, private_envelope FROM cards WHERE card_id = ?").get(cardId);
    if (row === undefined) return null;
    const digest = text(row.card_digest, "card_digest");
    const card = openJson<DecisionCard>(this.#keys, parsedEnvelope(row.private_envelope), privateAad("card", cardId, digest));
    assertDecisionCard(card);
    return card;
  }

  latestCardForNode(nodeId: string): DecisionCard | null {
    const row = this.#db.prepare("SELECT card_id FROM cards WHERE node_id = ? ORDER BY created_at DESC, rowid DESC LIMIT 1")
      .get(opaqueProjectionId("node", nodeId));
    return row === undefined ? null : this.#cardFromStorageId(text(row.card_id, "card_id"));
  }

  awaitingDecision(): readonly DecisionCard[] {
    return this.#db.prepare("SELECT card_id FROM cards WHERE status = ? ORDER BY created_at, card_id").all("pending")
      .map((row) => this.#cardFromStorageId(text(row.card_id, "card_id")))
      .filter((card): card is DecisionCard => card !== null);
  }

  /** {<Feedback is decrypted only for the local resumption controller and never joins the plaintext run projection. ^invariant ^process-learning ^privacy>} */
  latestFeedback(nodeId: string): PersistedFeedback | null {
    const row = this.#db.prepare("SELECT event_id, occurred_at, private_digest, private_envelope FROM events WHERE node_id = ? AND from_state = ? AND to_state = ? ORDER BY occurred_at DESC, rowid DESC LIMIT 1")
      .get(opaqueProjectionId("node", nodeId), "awaiting-decision", "superseded");
    if (row === undefined) return null;
    const eventId = text(row.event_id, "event_id");
    const digest = text(row.private_digest, "private_digest");
    const value = openJson<unknown>(this.#keys, parsedEnvelope(row.private_envelope), privateAad("event", eventId, digest));
    if (typeof value !== "object" || value === null || Array.isArray(value)) throw new Error("Persisted feedback event is invalid");
    const event = value as Record<string, unknown>;
    if (Object.keys(event).sort().join(",") !== "cardId,feedback,ruling" || event.ruling !== "feedback" ||
      typeof event.cardId !== "string" || typeof event.feedback !== "string" || event.feedback.trim() === "") {
      throw new Error("Persisted feedback event is invalid");
    }
    return { cardId: event.cardId, feedback: event.feedback, occurredAt: text(row.occurred_at, "occurred_at") };
  }

  respond(cardId: string, ruling: HumanRuling, feedback: string | null = null, at = new Date().toISOString()): RulingOutcome {
    return this.#db.transaction(() => {
      const storageCardId = opaqueProjectionId("card", cardId);
      const row = this.#db.prepare("SELECT node_id, status, expires_at FROM cards WHERE card_id = ?").get(storageCardId);
      if (row === undefined) throw new Error(`No Reckon decision card ${cardId}`);
      if (row.status !== "pending") throw new Error(`Decision card ${cardId} already has a ruling`);
      const storageNodeId = text(row.node_id, "node_id");
      const run = this.#runFromStorageId(storageNodeId);
      if (run === null) throw new Error("Decision card references a missing run");
      const nodeId = run.envelope.nodeId;
      if (Date.parse(at) >= Date.parse(text(row.expires_at, "expires_at"))) {
        this.#db.prepare("UPDATE cards SET status = ? WHERE card_id = ? AND status = ?").run("stale", storageCardId, "pending");
        this.#moveAwaiting(storageNodeId, "stale", at, { cardId, reason: "expired" });
        return { ruling, nodeId, state: "stale", receipt: null };
      }
      if (ruling === "feedback" && (feedback === null || feedback.trim() === "")) throw new Error("Feedback ruling requires feedback text");
      if (ruling !== "feedback" && feedback !== null) throw new Error("Only a feedback ruling may carry feedback text");
      const state = rulingState(ruling);
      const won = this.#db.prepare("UPDATE cards SET status = ? WHERE card_id = ? AND status = ?").run(ruling, storageCardId, "pending");
      if (won.changes !== 1) throw new Error(`Decision card ${cardId} already has a ruling`);
      this.#moveAwaiting(storageNodeId, state, at, { cardId, ruling, feedback });
      if (ruling !== "yes") return { ruling, nodeId, state, receipt: null };
      const card = this.#cardFromStorageId(storageCardId);
      if (card === null) throw new Error(`No Reckon decision card ${cardId}`);
      const receipt = this.#approval.issue(card, at);
      const sealed = sealJson(this.#keys, receipt, privateAad("receipt", receipt.receiptId, receipt.proposalDigest));
      this.#db.prepare("INSERT INTO receipts(receipt_id, card_id, proposal_digest, expires_at, consumed_at, private_envelope) VALUES(?, ?, ?, ?, NULL, ?)")
        .run(receipt.receiptId, storageCardId, receipt.proposalDigest, receipt.expiresAt, serializedEnvelope(sealed));
      return { ruling, nodeId, state, receipt };
    });
  }

  receiptForCard(card: DecisionCard): PersistedApprovalReceipt | null {
    assertDecisionCard(card);
    const row = this.#db.prepare("SELECT receipt_id, proposal_digest, expires_at, consumed_at, private_envelope FROM receipts WHERE card_id = ? ORDER BY rowid DESC LIMIT 1")
      .get(opaqueProjectionId("card", card.cardId));
    if (row === undefined) return null;
    const receiptId = text(row.receipt_id, "receipt_id");
    const proposalDigest = text(row.proposal_digest, "proposal_digest");
    const receipt = openJson<ApprovalReceipt>(this.#keys, parsedEnvelope(row.private_envelope), privateAad("receipt", receiptId, proposalDigest));
    this.#approval.verify(receipt, card, receipt.issuedAt);
    if (proposalDigest !== card.proposal.digest || row.expires_at !== receipt.expiresAt ||
      !(row.consumed_at === null || typeof row.consumed_at === "string")) {
      throw new Error("Persisted approval receipt projection is invalid");
    }
    return { receipt, consumedAt: row.consumed_at as string | null };
  }

  /** {<The encrypted committing event binds restart reconciliation to the receipt, deterministic process timestamp, and exact target digest chosen before mutation. ^invariant ^process-crash-reconciliation ^durability ^privacy>} */
  latestProcessCommit(nodeId: string): PersistedProcessCommit | null {
    const row = this.#db.prepare("SELECT event_id, private_digest, private_envelope FROM events WHERE node_id = ? AND to_state = ? ORDER BY occurred_at DESC, rowid DESC LIMIT 1")
      .get(opaqueProjectionId("node", nodeId), "committing");
    if (row === undefined) return null;
    const eventId = text(row.event_id, "event_id");
    const digest = text(row.private_digest, "private_digest");
    const value = openJson<unknown>(this.#keys, parsedEnvelope(row.private_envelope), privateAad("event", eventId, digest));
    if (typeof value !== "object" || value === null || Array.isArray(value)) throw new Error("Persisted process commit marker is invalid");
    const marker = value as Record<string, unknown>;
    if (Object.keys(marker).sort().join(",") !== "appliedAt,receiptId,targetProcessDigest" ||
      typeof marker.receiptId !== "string" || marker.receiptId.trim() === "" ||
      typeof marker.targetProcessDigest !== "string" || !/^[0-9a-f]{64}$/.test(marker.targetProcessDigest) ||
      typeof marker.appliedAt !== "string" || !Number.isFinite(Date.parse(marker.appliedAt))) {
      throw new Error("Persisted process commit marker is invalid");
    }
    return marker as unknown as PersistedProcessCommit;
  }

  /** {<Action restart recovery decrypts only the exact pre-request journal and never treats it as authority to repeat the material effect. ^invariant ^action-crash-reconciliation ^durability ^idempotency>} */
  latestActionStart(nodeId: string): PersistedActionStart | null {
    const value = this.#latestEventValue(nodeId, "committing");
    if (value === null) return null;
    if (typeof value !== "object" || value === null || Array.isArray(value)) throw new Error("Persisted action start marker is invalid");
    const marker = value as Record<string, unknown>;
    if (Object.keys(marker).sort().join(",") !== "proposalDigest,receiptId" ||
      typeof marker.receiptId !== "string" || marker.receiptId.trim() === "" ||
      typeof marker.proposalDigest !== "string" || !/^[0-9a-f]{64}$/.test(marker.proposalDigest)) {
      throw new Error("Persisted action start marker is invalid");
    }
    return marker as unknown as PersistedActionStart;
  }

  /** {<Only the encrypted submitted-result journal is recoverable at verifying-effect; the action request itself is never replayed. ^invariant ^action-crash-reconciliation ^post-effect-cleanup ^durability>} */
  latestActionCommit(nodeId: string): PersistedActionCommit | null {
    const value = this.#latestEventValue(nodeId, "verifying-effect");
    if (value === null) return null;
    if (typeof value !== "object" || value === null || Array.isArray(value)) throw new Error("Persisted action commit marker is invalid");
    const marker = value as Record<string, unknown>;
    if (Object.keys(marker).sort().join(",") !== "proposalDigest,receiptId,result" ||
      typeof marker.receiptId !== "string" || marker.receiptId.trim() === "" ||
      typeof marker.proposalDigest !== "string" || !/^[0-9a-f]{64}$/.test(marker.proposalDigest) ||
      typeof marker.result !== "object" || marker.result === null || Array.isArray(marker.result)) {
      throw new Error("Persisted action commit marker is invalid");
    }
    return marker as unknown as PersistedActionCommit;
  }

  consumeReceipt(receiptId: string, card: DecisionCard, at = new Date().toISOString()): ApprovalReceipt {
    return this.#db.transaction(() => {
      const row = this.#db.prepare("SELECT card_id, proposal_digest, expires_at, consumed_at, private_envelope FROM receipts WHERE receipt_id = ?").get(receiptId);
      if (row === undefined) throw new Error(`No approval receipt ${receiptId}`);
      if (row.consumed_at !== null) throw new Error("Approval receipt has already been consumed");
      if (row.card_id !== opaqueProjectionId("card", card.cardId) || row.proposal_digest !== card.proposal.digest) throw new Error("Approval receipt does not address this proposal");
      const proposalDigest = text(row.proposal_digest, "proposal_digest");
      const receipt = openJson<ApprovalReceipt>(this.#keys, parsedEnvelope(row.private_envelope), privateAad("receipt", receiptId, proposalDigest));
      this.#approval.verify(receipt, card, at);
      const changed = this.#db.prepare("UPDATE receipts SET consumed_at = ? WHERE receipt_id = ? AND consumed_at IS NULL").run(at, receiptId);
      if (changed.changes !== 1) throw new Error("Approval receipt has already been consumed");
      return receipt;
    });
  }

  recordPrivateMetric(metric: unknown, at = new Date().toISOString()): void {
    const metricId = randomUUID();
    const digest = digestOf(metric);
    const sealed = sealJson(this.#keys, metric, privateAad("metric", metricId, digest));
    this.#db.prepare("INSERT INTO private_metrics(metric_id, occurred_at, metric_digest, private_envelope) VALUES(?, ?, ?, ?)")
      .run(metricId, at, digest, serializedEnvelope(sealed));
  }

  #moveAwaiting(nodeId: string, to: RunState, at: string, privateEvent: unknown): void {
    const changed = this.#db.prepare("UPDATE runs SET state = ?, updated_at = ? WHERE node_id = ? AND state = ?")
      .run(to, at, nodeId, "awaiting-decision");
    if (changed.changes !== 1) throw new Error("Another terminal ruling already won");
    this.#event(nodeId, "awaiting-decision", to, at, privateEvent);
  }

  #event(nodeId: string, from: RunState | null, to: RunState, at: string, privateValue: unknown): void {
    const eventId = randomUUID();
    if (privateValue === null) {
      this.#db.prepare("INSERT INTO events(event_id, node_id, from_state, to_state, occurred_at, private_digest, private_envelope) VALUES(?, ?, ?, ?, ?, NULL, NULL)")
        .run(eventId, nodeId, from, to, at);
      return;
    }
    const digest = digestOf(privateValue);
    const sealed = sealJson(this.#keys, privateValue, privateAad("event", eventId, digest));
    this.#db.prepare("INSERT INTO events(event_id, node_id, from_state, to_state, occurred_at, private_digest, private_envelope) VALUES(?, ?, ?, ?, ?, ?, ?)")
      .run(eventId, nodeId, from, to, at, digest, serializedEnvelope(sealed));
  }

  #latestEventValue(nodeId: string, to: RunState): unknown | null {
    const row = this.#db.prepare("SELECT event_id, private_digest, private_envelope FROM events WHERE node_id = ? AND to_state = ? ORDER BY occurred_at DESC, rowid DESC LIMIT 1")
      .get(opaqueProjectionId("node", nodeId), to);
    if (row === undefined) return null;
    const eventId = text(row.event_id, "event_id");
    const digest = text(row.private_digest, "private_digest");
    return openJson<unknown>(this.#keys, parsedEnvelope(row.private_envelope), privateAad("event", eventId, digest));
  }
}
