import { Database } from "./_scratch_bun_sqlite_shim.mjs";
import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { canonicalJson, willDigest } from "./canonical.ts";
import { validateWillEvent, type WillEvidenceEvent } from "./contracts.ts";
import { validateAttentionEvent, type AttentionEvent } from "./attention.ts";

const WILL_SCHEMA: readonly string[] = [
    `CREATE TABLE evidence_events (
      rowid INTEGER PRIMARY KEY,
      event_id TEXT NOT NULL UNIQUE,
      schema_name TEXT NOT NULL,
      evaluator_principal TEXT NOT NULL,
      emitter TEXT NOT NULL,
      emitter_sequence INTEGER NOT NULL,
      idempotency_key TEXT NOT NULL UNIQUE,
      observed_at TEXT NOT NULL,
      sensitivity TEXT NOT NULL,
      payload_json TEXT NOT NULL,
      payload_digest TEXT NOT NULL,
      UNIQUE(emitter, emitter_sequence)
    )`,
    `CREATE TABLE outbox_events (
      rowid INTEGER PRIMARY KEY,
      outbox_id TEXT NOT NULL UNIQUE,
      topic TEXT NOT NULL,
      payload_digest TEXT NOT NULL,
      created_at TEXT NOT NULL
    )`,
    `CREATE TABLE outbox_deliveries (
      rowid INTEGER PRIMARY KEY,
      delivery_id TEXT NOT NULL UNIQUE,
      outbox_id TEXT NOT NULL,
      delivered_at TEXT NOT NULL,
      FOREIGN KEY(outbox_id) REFERENCES outbox_events(outbox_id)
    )`,
    `CREATE TABLE checkpoints (
      rowid INTEGER PRIMARY KEY,
      checkpoint_id TEXT NOT NULL UNIQUE,
      evaluator_principal TEXT NOT NULL,
      frontier_json TEXT NOT NULL,
      evidence_digest TEXT NOT NULL,
      created_at TEXT NOT NULL
    )`,
    `CREATE TABLE decision_packets (
      rowid INTEGER PRIMARY KEY,
      packet_digest TEXT NOT NULL UNIQUE,
      candidate_digest TEXT NOT NULL,
      expires_at TEXT NOT NULL,
      payload_json TEXT NOT NULL,
      created_at TEXT NOT NULL
    )`,
    `CREATE TABLE decision_receipts (
      rowid INTEGER PRIMARY KEY,
      receipt_digest TEXT NOT NULL UNIQUE,
      packet_digest TEXT NOT NULL,
      decision TEXT NOT NULL,
      payload_json TEXT NOT NULL,
      decided_at TEXT NOT NULL,
      FOREIGN KEY(packet_digest) REFERENCES decision_packets(packet_digest)
    )`,
    `CREATE TABLE decision_presentations (
      rowid INTEGER PRIMARY KEY,
      presentation_id TEXT NOT NULL UNIQUE,
      packet_digest TEXT NOT NULL UNIQUE,
      presented_at TEXT NOT NULL,
      FOREIGN KEY(packet_digest) REFERENCES decision_packets(packet_digest)
    )`,
    `CREATE TABLE definition_receipts (
      rowid INTEGER PRIMARY KEY,
      receipt_id TEXT NOT NULL UNIQUE,
      receipt_digest TEXT NOT NULL UNIQUE,
      principal TEXT NOT NULL,
      emitter TEXT NOT NULL,
      emitter_sequence INTEGER NOT NULL,
      served_at TEXT NOT NULL,
      sensitivity TEXT NOT NULL,
      payload_json TEXT NOT NULL,
      UNIQUE(emitter, emitter_sequence)
    )`,
    `CREATE TABLE tides (
      rowid INTEGER PRIMARY KEY,
      tide_id TEXT NOT NULL UNIQUE,
      evaluator_principal TEXT NOT NULL,
      as_of TEXT NOT NULL,
      tide_index INTEGER NOT NULL,
      payload_json TEXT NOT NULL,
      payload_digest TEXT NOT NULL,
      created_at TEXT NOT NULL,
      UNIQUE(evaluator_principal, as_of),
      UNIQUE(evaluator_principal, tide_index)
    )`,
    `CREATE TABLE contact_sheet (
      rowid INTEGER PRIMARY KEY,
      evaluator_principal TEXT NOT NULL,
      subject TEXT NOT NULL,
      tier TEXT NOT NULL,
      weight_numerator TEXT NOT NULL,
      weight_denominator TEXT NOT NULL,
      first_touched_at TEXT NOT NULL,
      last_reinforced_at TEXT NOT NULL,
      tide_id TEXT NOT NULL,
      UNIQUE(evaluator_principal, subject)
    )`,
    // "Two tables, not one" (attention.ts module doc): a view is anonymous
    // and never writes the contact sheet, so it gets its own table rather
    // than reusing evidence_events or contact_sheet.
    `CREATE TABLE attention_events (
      rowid INTEGER PRIMARY KEY,
      evaluator_principal TEXT NOT NULL,
      work_id TEXT NOT NULL,
      work_revision INTEGER NOT NULL,
      work_digest TEXT NOT NULL,
      observed_at TEXT NOT NULL,
      emitter TEXT NOT NULL,
      emitter_sequence INTEGER NOT NULL,
      idempotency_key TEXT NOT NULL UNIQUE,
      payload_json TEXT NOT NULL,
      UNIQUE(emitter, emitter_sequence)
    )`,
];

/** First WILL_SCHEMA index each historical user_version is missing. */
const MIGRATION_START: Readonly<Record<number, number>> = Object.freeze({ 0: 0, 1: 6, 2: 7, 3: 8, 4: 9 });
const CURRENT_VERSION = 5;

export interface AppendOutcome {
  readonly created: boolean;
  readonly event: WillEvidenceEvent;
  readonly payloadDigest: string;
}

function parseEvent(row: Readonly<Record<string, unknown>>): WillEvidenceEvent {
  return validateWillEvent(JSON.parse(String(row["payload_json"])));
}

export class WillStore {
  readonly #db: Database;

  constructor(path: string) {
    if (path !== ":memory:") mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
    this.#db = new Database(path, { create: true, readwrite: true });
    this.#db.exec("PRAGMA foreign_keys = ON");
    this.#db.exec("PRAGMA busy_timeout = 5000");
    const version = Number((this.#db.prepare("PRAGMA user_version").get() as Record<string, unknown> | null)?.["user_version"] ?? 0);
    const start = version === CURRENT_VERSION ? WILL_SCHEMA.length : MIGRATION_START[version];
    if (start === undefined) throw new Error(`Unsupported Will database version ${String(version)}`);
    if (start < WILL_SCHEMA.length) this.#db.transaction(() => {
      for (const statement of WILL_SCHEMA.slice(start)) this.#db.exec(statement);
      this.#db.exec(`PRAGMA user_version = ${String(CURRENT_VERSION)}`);
    })();
  }

  append(eventInput: WillEvidenceEvent): AppendOutcome {
    const event = validateWillEvent(eventInput);
    const payloadJson = canonicalJson(event);
    const payloadDigest = willDigest(event);
    const existing = this.#db.prepare("SELECT payload_json FROM evidence_events WHERE idempotency_key = ?").get(event.idempotencyKey) as Record<string, unknown> | null;
    if (existing) {
      if (String(existing["payload_json"]) !== payloadJson) throw new Error(`Will idempotency key ${event.idempotencyKey} conflicts with stored evidence`);
      return { created: false, event, payloadDigest };
    }
    if (event.correctsEventId) {
      const priorRow = this.#db.prepare("SELECT payload_json FROM evidence_events WHERE event_id = ?").get(event.correctsEventId) as Record<string, unknown> | null;
      if (!priorRow) throw new Error(`Will correction ${event.eventId} targets missing event ${event.correctsEventId}`);
      const prior = parseEvent(priorRow);
      if (prior.evaluatorPrincipal !== event.evaluatorPrincipal || prior.schema !== event.schema) throw new Error("Will correction cannot cross principal or evidence schema");
      if (Date.parse(event.observedAt) < Date.parse(prior.observedAt)) throw new Error("Will correction cannot predate its target");
      const sensitivity = { public: 0, internal: 1, restricted: 2 } as const;
      if (sensitivity[event.visibility.sensitivity] < sensitivity[prior.visibility.sensitivity]) throw new Error("Will correction cannot weaken source sensitivity");
    }
    const frontier = this.#db.prepare("SELECT MAX(emitter_sequence) AS sequence FROM evidence_events WHERE emitter = ?").get(event.emitter) as Record<string, unknown> | null;
    const expected = Number(frontier?.["sequence"] ?? 0) + 1;
    if (event.sequence !== expected) throw new Error(`Will emitter ${event.emitter} expected sequence ${String(expected)}, received ${String(event.sequence)}`);
    const outboxBase = { topic: "will.evidence.appended", payloadDigest, createdAt: event.observedAt };
    const outboxId = `outbox:${willDigest(outboxBase)}`;
    this.#db.transaction(() => {
      this.#db.prepare(`INSERT INTO evidence_events
        (event_id, schema_name, evaluator_principal, emitter, emitter_sequence, idempotency_key, observed_at, sensitivity, payload_json, payload_digest)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
        .run(event.eventId, event.schema, event.evaluatorPrincipal, event.emitter, event.sequence, event.idempotencyKey, event.observedAt, event.visibility.sensitivity, payloadJson, payloadDigest);
      this.#db.prepare("INSERT INTO outbox_events (outbox_id, topic, payload_digest, created_at) VALUES (?, ?, ?, ?)")
        .run(outboxId, outboxBase.topic, payloadDigest, event.observedAt);
    })();
    return { created: true, event, payloadDigest };
  }

  events(filter: { readonly evaluatorPrincipal?: string; readonly maximumSensitivity?: "public" | "internal" | "restricted" } = {}): readonly WillEvidenceEvent[] {
    const clauses: string[] = [];
    const params: string[] = [];
    if (filter.evaluatorPrincipal) {
      clauses.push("evaluator_principal = ?");
      params.push(filter.evaluatorPrincipal);
    }
    if (filter.maximumSensitivity) {
      const permitted = filter.maximumSensitivity === "public" ? ["public"] : filter.maximumSensitivity === "internal" ? ["public", "internal"] : ["public", "internal", "restricted"];
      clauses.push(`sensitivity IN (${permitted.map(() => "?").join(",")})`);
      params.push(...permitted);
    }
    const where = clauses.length > 0 ? ` WHERE ${clauses.join(" AND ")}` : "";
    return Object.freeze((this.#db.prepare(`SELECT payload_json FROM evidence_events${where} ORDER BY emitter, emitter_sequence, event_id`).all(...params) as Readonly<Record<string, unknown>>[]).map(parseEvent));
  }

  pendingOutbox(): readonly { readonly outboxId: string; readonly topic: string; readonly payloadDigest: string; readonly createdAt: string }[] {
    const rows = this.#db.prepare(`SELECT o.outbox_id, o.topic, o.payload_digest, o.created_at
      FROM outbox_events o LEFT JOIN outbox_deliveries d ON d.outbox_id = o.outbox_id
      WHERE d.outbox_id IS NULL ORDER BY o.rowid`).all() as Record<string, unknown>[];
    return Object.freeze(rows.map((row) => ({
        outboxId: String(row["outbox_id"]), topic: String(row["topic"]), payloadDigest: String(row["payload_digest"]), createdAt: String(row["created_at"]),
      })));
  }

  recordDelivery(outboxId: string, deliveredAt: string): void {
    const source = this.#db.prepare("SELECT outbox_id FROM outbox_events WHERE outbox_id = ?").get(outboxId);
    if (!source) throw new Error(`Unknown Will outbox event ${outboxId}`);
    const deliveryId = `delivery:${willDigest({ outboxId, deliveredAt })}`;
    this.#db.prepare("INSERT INTO outbox_deliveries (delivery_id, outbox_id, delivered_at) VALUES (?, ?, ?)").run(deliveryId, outboxId, deliveredAt);
  }

  checkpoint(evaluatorPrincipal: string, createdAt: string): { readonly checkpointId: string; readonly frontier: Readonly<Record<string, number>>; readonly evidenceDigest: string } {
    const rows = this.#db.prepare("SELECT emitter, emitter_sequence, payload_digest FROM evidence_events WHERE evaluator_principal = ? ORDER BY emitter, emitter_sequence, event_id").all(evaluatorPrincipal) as Record<string, unknown>[];
    const frontier: Record<string, number> = {};
    const digests: string[] = [];
    for (const row of rows) {
      const emitter = String(row["emitter"]);
      frontier[emitter] = Math.max(frontier[emitter] ?? 0, Number(row["emitter_sequence"]));
      digests.push(String(row["payload_digest"]));
    }
    const evidenceDigest = willDigest(digests);
    const base = { evaluatorPrincipal, frontier, evidenceDigest, createdAt };
    const checkpointId = `checkpoint:${willDigest(base)}`;
    this.#db.prepare("INSERT INTO checkpoints (checkpoint_id, evaluator_principal, frontier_json, evidence_digest, created_at) VALUES (?, ?, ?, ?, ?)")
      .run(checkpointId, evaluatorPrincipal, canonicalJson(frontier), evidenceDigest, createdAt);
    return Object.freeze({ checkpointId, frontier: Object.freeze(frontier), evidenceDigest });
  }

  appendDecisionPacket(packet: { readonly packetDigest: string; readonly candidateDigest: string; readonly expiresAt: string; readonly createdAt: string }): boolean {
    const payload = canonicalJson(packet);
    const existing = this.#db.prepare("SELECT payload_json FROM decision_packets WHERE packet_digest = ?").get(packet.packetDigest) as Record<string, unknown> | null;
    if (existing) {
      if (String(existing["payload_json"]) !== payload) throw new Error(`Decision packet ${packet.packetDigest} is immutable`);
      return false;
    }
    this.#db.prepare("INSERT INTO decision_packets (packet_digest, candidate_digest, expires_at, payload_json, created_at) VALUES (?, ?, ?, ?, ?)")
      .run(packet.packetDigest, packet.candidateDigest, packet.expiresAt, payload, packet.createdAt);
    return true;
  }

  decisionPackets(): readonly Record<string, unknown>[] {
    const rows = this.#db.prepare(`SELECT p.payload_json FROM decision_packets p
      LEFT JOIN decision_receipts r ON r.packet_digest = p.packet_digest
      WHERE r.packet_digest IS NULL ORDER BY p.rowid`).all() as Record<string, unknown>[];
    return Object.freeze(rows.map((row) => Object.freeze(JSON.parse(String(row["payload_json"])) as Record<string, unknown>)));
  }

  presentDecisionPacket(packetDigest: string, presentedAt: string): { readonly presentationId: string; readonly presentedAt: string } {
    const pending = this.#db.prepare(`SELECT p.packet_digest FROM decision_packets p
      LEFT JOIN decision_receipts r ON r.packet_digest = p.packet_digest
      WHERE p.packet_digest = ? AND r.packet_digest IS NULL`).get(packetDigest);
    if (!pending) throw new Error(`Decision packet ${packetDigest} is not pending`);
    const existing = this.#db.prepare("SELECT presentation_id, presented_at FROM decision_presentations WHERE packet_digest = ?").get(packetDigest) as Record<string, unknown> | null;
    if (existing) return Object.freeze({ presentationId: String(existing["presentation_id"]), presentedAt: String(existing["presented_at"]) });
    const presentationId = `presentation:${willDigest({ packetDigest, presentedAt })}`;
    this.#db.prepare("INSERT INTO decision_presentations (presentation_id, packet_digest, presented_at) VALUES (?, ?, ?)").run(presentationId, packetDigest, presentedAt);
    return Object.freeze({ presentationId, presentedAt });
  }

  decisionPresentation(packetDigest: string): { readonly presentationId: string; readonly presentedAt: string } | null {
    const row = this.#db.prepare("SELECT presentation_id, presented_at FROM decision_presentations WHERE packet_digest = ?").get(packetDigest) as Record<string, unknown> | null;
    return row ? Object.freeze({ presentationId: String(row["presentation_id"]), presentedAt: String(row["presented_at"]) }) : null;
  }

  appendDefinitionReceipt(receipt: { readonly receiptId: string; readonly receiptDigest: string; readonly principal: string; readonly emitter: string; readonly sequence: number; readonly servedAt: string; readonly sensitivity: string }): boolean {
    const { receiptDigest, ...body } = receipt;
    if (willDigest(body) !== receiptDigest) throw new Error("Definition receipt digest mismatch");
    const payload = canonicalJson(receipt);
    const existing = this.#db.prepare("SELECT payload_json FROM definition_receipts WHERE receipt_id = ?").get(receipt.receiptId) as Record<string, unknown> | null;
    if (existing) {
      if (String(existing["payload_json"]) !== payload) throw new Error(`Definition receipt ${receipt.receiptId} is immutable`);
      return false;
    }
    const frontier = this.#db.prepare("SELECT MAX(emitter_sequence) AS sequence FROM definition_receipts WHERE emitter = ?").get(receipt.emitter) as Record<string, unknown> | null;
    const expected = Number(frontier?.["sequence"] ?? 0) + 1;
    if (receipt.sequence !== expected) throw new Error(`Definition receipt emitter ${receipt.emitter} expected sequence ${String(expected)}`);
    this.#db.prepare("INSERT INTO definition_receipts (receipt_id, receipt_digest, principal, emitter, emitter_sequence, served_at, sensitivity, payload_json) VALUES (?, ?, ?, ?, ?, ?, ?, ?)")
      .run(receipt.receiptId, receipt.receiptDigest, receipt.principal, receipt.emitter, receipt.sequence, receipt.servedAt, receipt.sensitivity, payload);
    return true;
  }

  definitionSequence(emitter: string): number {
    const row = this.#db.prepare("SELECT MAX(emitter_sequence) AS sequence FROM definition_receipts WHERE emitter = ?").get(emitter) as Record<string, unknown> | null;
    return Number(row?.["sequence"] ?? 0);
  }

  appendDecisionReceipt(receipt: { readonly receiptDigest: string; readonly packetDigest: string; readonly decision: string; readonly decidedAt: string }): boolean {
    const payload = canonicalJson(receipt);
    const existing = this.#db.prepare("SELECT payload_json FROM decision_receipts WHERE packet_digest = ?").get(receipt.packetDigest) as Record<string, unknown> | null;
    if (existing) {
      if (String(existing["payload_json"]) !== payload) throw new Error(`Decision packet ${receipt.packetDigest} already has an immutable receipt`);
      return false;
    }
    this.#db.prepare("INSERT INTO decision_receipts (receipt_digest, packet_digest, decision, payload_json, decided_at) VALUES (?, ?, ?, ?, ?)")
      .run(receipt.receiptDigest, receipt.packetDigest, receipt.decision, payload, receipt.decidedAt);
    return true;
  }

  /**
   * Persist one tide record (canonical JSON). Immutable-idempotent like
   * decision packets: replaying the identical record returns false, a
   * conflicting record for the same tide id throws.
   */
  appendTide(tide: { readonly tideId: string; readonly evaluatorPrincipal: string; readonly asOf: string; readonly tideIndex: number; readonly payloadJson: string; readonly payloadDigest: string }, createdAt: string): boolean {
    const existing = this.#db.prepare("SELECT payload_json FROM tides WHERE tide_id = ?").get(tide.tideId) as Record<string, unknown> | null;
    if (existing) {
      if (String(existing["payload_json"]) !== tide.payloadJson) throw new Error(`Will tide ${tide.tideId} is immutable`);
      return false;
    }
    this.#db.prepare("INSERT INTO tides (tide_id, evaluator_principal, as_of, tide_index, payload_json, payload_digest, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)")
      .run(tide.tideId, tide.evaluatorPrincipal, tide.asOf, tide.tideIndex, tide.payloadJson, tide.payloadDigest, createdAt);
    return true;
  }

  tideById(tideId: string): string | null {
    const row = this.#db.prepare("SELECT payload_json FROM tides WHERE tide_id = ?").get(tideId) as Record<string, unknown> | null;
    return row ? String(row["payload_json"]) : null;
  }

  tideByAsOf(evaluatorPrincipal: string, asOf: string): string | null {
    const row = this.#db.prepare("SELECT payload_json FROM tides WHERE evaluator_principal = ? AND as_of = ?").get(evaluatorPrincipal, asOf) as Record<string, unknown> | null;
    return row ? String(row["payload_json"]) : null;
  }

  latestTide(evaluatorPrincipal: string): string | null {
    const row = this.#db.prepare("SELECT payload_json FROM tides WHERE evaluator_principal = ? ORDER BY tide_index DESC LIMIT 1").get(evaluatorPrincipal) as Record<string, unknown> | null;
    return row ? String(row["payload_json"]) : null;
  }

  tides(evaluatorPrincipal: string): readonly string[] {
    const rows = this.#db.prepare("SELECT payload_json FROM tides WHERE evaluator_principal = ? ORDER BY tide_index").all(evaluatorPrincipal) as Record<string, unknown>[];
    return Object.freeze(rows.map((row) => String(row["payload_json"])));
  }

  /** Materialize the principal's current contact sheet (the tide loop's write path). */
  replaceContactSheet(evaluatorPrincipal: string, tideId: string, entries: readonly { readonly subject: string; readonly tier: string; readonly weightNumerator: string; readonly weightDenominator: string; readonly firstTouchedAt: string; readonly lastReinforcedAt: string }[]): void {
    this.#db.transaction(() => {
      this.#db.prepare("DELETE FROM contact_sheet WHERE evaluator_principal = ?").run(evaluatorPrincipal);
      const insert = this.#db.prepare("INSERT INTO contact_sheet (evaluator_principal, subject, tier, weight_numerator, weight_denominator, first_touched_at, last_reinforced_at, tide_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?)");
      for (const entry of entries) insert.run(evaluatorPrincipal, entry.subject, entry.tier, entry.weightNumerator, entry.weightDenominator, entry.firstTouchedAt, entry.lastReinforcedAt, tideId);
    })();
  }

  contactSheet(evaluatorPrincipal: string): readonly { readonly subject: string; readonly tier: string; readonly weightNumerator: string; readonly weightDenominator: string; readonly firstTouchedAt: string; readonly lastReinforcedAt: string; readonly tideId: string }[] {
    const rows = this.#db.prepare("SELECT subject, tier, weight_numerator, weight_denominator, first_touched_at, last_reinforced_at, tide_id FROM contact_sheet WHERE evaluator_principal = ? ORDER BY subject").all(evaluatorPrincipal) as Record<string, unknown>[];
    return Object.freeze(rows.map((row) => ({
      subject: String(row["subject"]), tier: String(row["tier"]), weightNumerator: String(row["weight_numerator"]), weightDenominator: String(row["weight_denominator"]),
      firstTouchedAt: String(row["first_touched_at"]), lastReinforcedAt: String(row["last_reinforced_at"]), tideId: String(row["tide_id"]),
    })));
  }

  /** Append one attention (page-view) event. Idempotent on idempotencyKey, like evidence_events. */
  appendAttention(eventInput: AttentionEvent): { readonly created: boolean; readonly event: AttentionEvent } {
    const event = validateAttentionEvent(eventInput);
    const payloadJson = canonicalJson(event);
    const existing = this.#db.prepare("SELECT payload_json FROM attention_events WHERE idempotency_key = ?").get(event.idempotencyKey) as Record<string, unknown> | null;
    if (existing) {
      if (String(existing["payload_json"]) !== payloadJson) throw new Error(`Attention idempotency key ${event.idempotencyKey} conflicts with stored event`);
      return { created: false, event };
    }
    const frontier = this.#db.prepare("SELECT MAX(emitter_sequence) AS sequence FROM attention_events WHERE emitter = ?").get(event.emitter) as Record<string, unknown> | null;
    const expected = Number(frontier?.["sequence"] ?? 0) + 1;
    if (event.sequence !== expected) throw new Error(`Attention emitter ${event.emitter} expected sequence ${String(expected)}, received ${String(event.sequence)}`);
    this.#db.prepare(`INSERT INTO attention_events
      (evaluator_principal, work_id, work_revision, work_digest, observed_at, emitter, emitter_sequence, idempotency_key, payload_json)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`)
      .run(event.evaluatorPrincipal, event.work.workId, event.work.revision, event.work.digest, event.observedAt, event.emitter, event.sequence, event.idempotencyKey, payloadJson);
    return { created: true, event };
  }

  /** All attention events for a principal, oldest first -- the raw stream attentionPools() folds into a per-tide pool. */
  attentionEvents(evaluatorPrincipal: string): readonly AttentionEvent[] {
    const rows = this.#db.prepare("SELECT payload_json FROM attention_events WHERE evaluator_principal = ? ORDER BY observed_at, emitter, emitter_sequence").all(evaluatorPrincipal) as Record<string, unknown>[];
    return Object.freeze(rows.map((row) => validateAttentionEvent(JSON.parse(String(row["payload_json"])))));
  }

  close(): void {
    this.#db.close();
  }
}
