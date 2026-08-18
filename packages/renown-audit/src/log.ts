import {
  constants,
  closeSync,
  existsSync,
  fchmodSync,
  fstatSync,
  fsyncSync,
  lstatSync,
  mkdirSync,
  openSync,
  readFileSync,
  writeSync,
} from "node:fs";
import { createHash, createHmac, sign, verify, type KeyLike } from "node:crypto";
import { dirname } from "node:path";

const HEX_64 = /^[0-9a-f]{64}$/u;
const ID = /^[a-zA-Z0-9][a-zA-Z0-9._:-]{0,127}$/u;
const ZERO_HASH = "0".repeat(64);
const MAX_LOG_BYTES = 256 * 1024 * 1024;
const MAX_LINE_BYTES = 64 * 1024;

export type AuditAction = "fragment-release" | "proposal" | "apply" | "checkpoint" | "revocation";
export type AuditOutcome = "success" | "denied" | "failure";

export interface AuditBinding {
  readonly sessionId: string;
  readonly policyDigest: string;
  readonly scopeRevision: string;
  readonly inputCommitment: string;
  readonly writReceiptDigest: string | null;
  readonly checkpointDigest: string;
  readonly resourceDigest: string;
}

export interface AuditIntentInput extends AuditBinding {
  readonly action: AuditAction;
  readonly timestamp: string;
}

export interface AuditResultInput {
  readonly intentHash: string;
  readonly timestamp: string;
  readonly outcome: AuditOutcome;
  readonly detailsDigest: string;
}

interface AuditRecordBody extends AuditBinding {
  readonly schemaVersion: "renown/audit-record@2";
  readonly logId: string;
  readonly sequence: number;
  readonly previousHash: string;
  readonly phase: "intent" | "result";
  readonly action: AuditAction;
  readonly intentHash: string | null;
  readonly timestamp: string;
  readonly outcome: AuditOutcome | null;
  readonly detailsDigest: string | null;
}

export interface AuditRecord extends AuditRecordBody {
  readonly recordHash: string;
  readonly signature: string;
}

interface WitnessAckBody {
  readonly schemaVersion: "renown/audit-witness@1";
  readonly witnessId: string;
  readonly logId: string;
  readonly sequence: number;
  readonly recordHash: string;
  readonly previousAckHash: string;
  readonly timestamp: string;
}

export interface WitnessAck extends WitnessAckBody {
  readonly ackHash: string;
  readonly signature: string;
}

export interface Witness {
  acknowledge(record: AuditRecord): WitnessAck;
  verify(ack: WitnessAck): boolean;
}

export type WitnessAcknowledger = (record: AuditRecord) => WitnessAck;

interface RecordEvent { readonly type: "record"; readonly record: AuditRecord }
interface WitnessEvent { readonly type: "witness"; readonly ack: WitnessAck }
type LogEvent = RecordEvent | WitnessEvent;

export interface AuditStatus {
  readonly schemaVersion: "renown/audit-status@2";
  readonly logId: string;
  readonly records: number;
  readonly latestRecordHash: string;
  readonly latestWitnessedSequence: number;
  readonly pendingIntentHashes: readonly string[];
  readonly healthy: true;
}

export class AuditLogError extends Error {
  readonly code: "RA001" | "RA002" | "RA003" | "RA004";

  constructor(code: AuditLogError["code"], message: string, options?: ErrorOptions) {
    super(message, options);
    this.name = "AuditLogError";
    this.code = code;
  }
}

function canonicalJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(",")}]`;
  if (value !== null && typeof value === "object") {
    return `{${Object.entries(value as Record<string, unknown>)
      .sort(([left], [right]) => left.localeCompare(right))
      .map(([key, entry]) => `${JSON.stringify(key)}:${canonicalJson(entry)}`)
      .join(",")}}`;
  }
  const encoded = JSON.stringify(value);
  if (encoded === undefined) throw new AuditLogError("RA001", "canonical audit values cannot contain undefined");
  return encoded;
}

function sha256(value: string | Buffer): string {
  return createHash("sha256").update(value).digest("hex");
}

function hmac(key: Buffer, value: string | Buffer): string {
  return createHmac("sha256", key).update(value).digest("hex");
}

export function commitInput(key: Buffer, domain: string, parts: readonly (string | Buffer)[]): string {
  if (key.length < 32) throw new AuditLogError("RA001", "commitment keys must contain at least 32 bytes");
  if (!ID.test(domain)) throw new AuditLogError("RA001", "commitment domain is invalid");
  const mac = createHmac("sha256", key);
  mac.update(Buffer.from(`${domain}\0`, "utf8"));
  for (const part of parts) {
    const bytes = typeof part === "string" ? Buffer.from(part, "utf8") : part;
    const length = Buffer.alloc(8);
    length.writeBigUInt64BE(BigInt(bytes.length));
    mac.update(length);
    mac.update(bytes);
  }
  return mac.digest("hex");
}

function exactKeys(value: Readonly<Record<string, unknown>>, expected: readonly string[]): boolean {
  const actual = Object.keys(value).sort();
  const wanted = [...expected].sort();
  return actual.length === wanted.length && actual.every((key, index) => key === wanted[index]);
}

function validTimestamp(value: unknown): value is string {
  if (typeof value !== "string" || value.length > 40) return false;
  const parsed = Date.parse(value);
  return Number.isFinite(parsed) && new Date(parsed).toISOString() === value;
}

function validBinding(value: Readonly<Record<string, unknown>>): boolean {
  return typeof value["sessionId"] === "string" && ID.test(value["sessionId"])
    && typeof value["policyDigest"] === "string" && HEX_64.test(value["policyDigest"])
    && typeof value["scopeRevision"] === "string" && ID.test(value["scopeRevision"])
    && typeof value["inputCommitment"] === "string" && HEX_64.test(value["inputCommitment"])
    && (value["writReceiptDigest"] === null || (typeof value["writReceiptDigest"] === "string" && HEX_64.test(value["writReceiptDigest"])))
    && typeof value["checkpointDigest"] === "string" && HEX_64.test(value["checkpointDigest"])
    && typeof value["resourceDigest"] === "string" && HEX_64.test(value["resourceDigest"]);
}

const BINDING_KEYS = [
  "sessionId", "policyDigest", "scopeRevision", "inputCommitment",
  "writReceiptDigest", "checkpointDigest", "resourceDigest",
] as const;
const BODY_KEYS = [
  "schemaVersion", "logId", "sequence", "previousHash", "phase", "action",
  "intentHash", "timestamp", "outcome", "detailsDigest", ...BINDING_KEYS,
] as const;

function validBody(value: unknown): value is AuditRecordBody {
  if (value === null || typeof value !== "object" || Array.isArray(value)) return false;
  const node = value as Readonly<Record<string, unknown>>;
  if (!exactKeys(node, BODY_KEYS) || !validBinding(node)) return false;
  if (node["schemaVersion"] !== "renown/audit-record@2"
    || typeof node["logId"] !== "string" || !ID.test(node["logId"])
    || !Number.isSafeInteger(node["sequence"]) || (node["sequence"] as number) < 1
    || typeof node["previousHash"] !== "string" || !HEX_64.test(node["previousHash"])
    || (node["phase"] !== "intent" && node["phase"] !== "result")
    || !(["fragment-release", "proposal", "apply", "checkpoint", "revocation"] as readonly unknown[]).includes(node["action"])
    || !validTimestamp(node["timestamp"])) return false;
  if (node["phase"] === "intent") {
    return node["intentHash"] === null && node["outcome"] === null && node["detailsDigest"] === null;
  }
  return typeof node["intentHash"] === "string" && HEX_64.test(node["intentHash"])
    && (node["outcome"] === "success" || node["outcome"] === "denied" || node["outcome"] === "failure")
    && typeof node["detailsDigest"] === "string" && HEX_64.test(node["detailsDigest"]);
}

function bodyOf(record: AuditRecord): AuditRecordBody {
  const { recordHash: _recordHash, signature: _signature, ...body } = record;
  return body;
}

function validRecord(value: unknown, key: Buffer): value is AuditRecord {
  if (value === null || typeof value !== "object" || Array.isArray(value)) return false;
  const node = value as Readonly<Record<string, unknown>>;
  if (!exactKeys(node, [...BODY_KEYS, "recordHash", "signature"])) return false;
  const body = Object.fromEntries(BODY_KEYS.map((keyName) => [keyName, node[keyName]]));
  if (!validBody(body) || typeof node["recordHash"] !== "string" || typeof node["signature"] !== "string") return false;
  const encoded = canonicalJson(body);
  return node["recordHash"] === sha256(encoded)
    && node["signature"] === hmac(key, canonicalJson({ body, recordHash: node["recordHash"] }));
}

function ackBodyOf(ack: WitnessAck): WitnessAckBody {
  const { ackHash: _ackHash, signature: _signature, ...body } = ack;
  return body;
}

function validAckShape(value: unknown): value is WitnessAck {
  if (value === null || typeof value !== "object" || Array.isArray(value)) return false;
  const node = value as Readonly<Record<string, unknown>>;
  const keys = ["schemaVersion", "witnessId", "logId", "sequence", "recordHash", "previousAckHash", "timestamp", "ackHash", "signature"];
  return exactKeys(node, keys)
    && node["schemaVersion"] === "renown/audit-witness@1"
    && typeof node["witnessId"] === "string" && ID.test(node["witnessId"])
    && typeof node["logId"] === "string" && ID.test(node["logId"])
    && Number.isSafeInteger(node["sequence"]) && (node["sequence"] as number) >= 1
    && typeof node["recordHash"] === "string" && HEX_64.test(node["recordHash"])
    && typeof node["previousAckHash"] === "string" && HEX_64.test(node["previousAckHash"])
    && validTimestamp(node["timestamp"])
    && typeof node["ackHash"] === "string" && HEX_64.test(node["ackHash"])
    && typeof node["signature"] === "string" && /^[A-Za-z0-9+/]+={0,2}$/u.test(node["signature"]);
}

function secureAppend(path: string, line: string): void {
  const bytes = Buffer.from(`${line}\n`, "utf8");
  if (bytes.length > MAX_LINE_BYTES) throw new AuditLogError("RA001", "audit event exceeds the maximum line size");
  const parent = dirname(path);
  mkdirSync(parent, { recursive: true, mode: 0o700 });
  const parentInfo = lstatSync(parent);
  if (!parentInfo.isDirectory() || parentInfo.isSymbolicLink() || (parentInfo.mode & 0o077) !== 0
    || (typeof process.getuid === "function" && parentInfo.uid !== process.getuid())) {
    throw new AuditLogError("RA002", "audit storage directory must be owner-only, owned, and non-symlink");
  }
  const fd = openSync(path, constants.O_WRONLY | constants.O_CREAT | constants.O_APPEND | constants.O_NOFOLLOW, 0o600);
  try {
    fchmodSync(fd, 0o600);
    const info = fstatSync(fd);
    if (!info.isFile() || (typeof process.getuid === "function" && info.uid !== process.getuid())) {
      throw new AuditLogError("RA002", "audit path is not an owner-controlled regular file");
    }
    let offset = 0;
    while (offset < bytes.length) {
      const count = writeSync(fd, bytes, offset, bytes.length - offset);
      if (count <= 0) throw new AuditLogError("RA002", "audit append made no forward progress");
      offset += count;
    }
    fsyncSync(fd);
  } finally {
    closeSync(fd);
  }
}

function readEvents(path: string): readonly unknown[] {
  if (!existsSync(path)) return [];
  const info = lstatSync(path);
  if (!info.isFile() || info.isSymbolicLink()) throw new AuditLogError("RA002", "audit path must be a regular non-symlink file");
  if ((info.mode & 0o077) !== 0) throw new AuditLogError("RA002", "audit log permissions must exclude group and other access");
  if (typeof process.getuid === "function" && info.uid !== process.getuid()) throw new AuditLogError("RA002", "audit log must be owned by the audit service UID");
  if (info.size > MAX_LOG_BYTES) throw new AuditLogError("RA002", "audit log exceeds the verification size limit");
  const text = readFileSync(path, "utf8");
  if (text !== "" && !text.endsWith("\n")) throw new AuditLogError("RA002", "audit log ends in a partial event");
  return text.split("\n").filter((line) => line !== "").map((line) => {
    if (Buffer.byteLength(line, "utf8") > MAX_LINE_BYTES) throw new AuditLogError("RA002", "audit event exceeds the verification size limit");
    try { return JSON.parse(line) as unknown; } catch (cause) { throw new AuditLogError("RA002", "audit log contains malformed JSON", { cause }); }
  });
}

interface VerifiedState {
  readonly records: readonly AuditRecord[];
  readonly pending: ReadonlyMap<string, AuditRecord>;
  readonly latestHash: string;
  readonly latestAckHash: string;
  readonly latestWitnessedSequence: number;
}

function verifyEvents(events: readonly unknown[], logId: string, key: Buffer, witness: Witness): VerifiedState {
  const records: AuditRecord[] = [];
  const pending = new Map<string, AuditRecord>();
  let latestHash = ZERO_HASH;
  let latestAckHash = ZERO_HASH;
  let latestWitnessedSequence = 0;
  let awaiting: AuditRecord | null = null;
  for (const [index, value] of events.entries()) {
    if (value === null || typeof value !== "object" || Array.isArray(value)) throw new AuditLogError("RA002", `invalid audit event at line ${String(index + 1)}`);
    const event = value as Readonly<Record<string, unknown>>;
    if (event["type"] === "record" && exactKeys(event, ["type", "record"])) {
      if (awaiting !== null) throw new AuditLogError("RA003", "an audit record lacks its immediately following witness acknowledgement");
      if (!validRecord(event["record"], key)) throw new AuditLogError("RA002", `invalid signed audit record at line ${String(index + 1)}`);
      const record = event["record"];
      if (record.logId !== logId || record.sequence !== records.length + 1 || record.previousHash !== latestHash) {
        throw new AuditLogError("RA002", `broken audit chain at sequence ${String(record.sequence)}`);
      }
      if (record.phase === "intent") {
        pending.set(record.recordHash, record);
      } else {
        const intent = record.intentHash === null ? undefined : pending.get(record.intentHash);
        if (intent === undefined || intent.action !== record.action) throw new AuditLogError("RA002", "audit result does not close a live matching intent");
        for (const keyName of BINDING_KEYS) if (record[keyName] !== intent[keyName]) throw new AuditLogError("RA002", `audit result changed intent binding ${keyName}`);
        pending.delete(intent.recordHash);
      }
      records.push(record);
      latestHash = record.recordHash;
      awaiting = record;
      continue;
    }
    if (event["type"] === "witness" && exactKeys(event, ["type", "ack"])) {
      if (awaiting === null || !validAckShape(event["ack"]) || !witness.verify(event["ack"])) throw new AuditLogError("RA003", `invalid witness acknowledgement at line ${String(index + 1)}`);
      const ack = event["ack"];
      if (ack.logId !== logId || ack.sequence !== awaiting.sequence || ack.recordHash !== awaiting.recordHash || ack.previousAckHash !== latestAckHash) {
        throw new AuditLogError("RA003", "witness acknowledgement does not bind the immediately preceding audit record");
      }
      latestAckHash = ack.ackHash;
      latestWitnessedSequence = ack.sequence;
      awaiting = null;
      continue;
    }
    throw new AuditLogError("RA002", `unknown audit event at line ${String(index + 1)}`);
  }
  if (awaiting !== null) throw new AuditLogError("RA003", "audit log has an unwitnessed trailing record");
  return { records: Object.freeze(records), pending, latestHash, latestAckHash, latestWitnessedSequence };
}

function openRecoverableState(path: string, logId: string, key: Buffer, witness: Witness): VerifiedState {
  const events = readEvents(path);
  try {
    return verifyEvents(events, logId, key, witness);
  } catch (cause) {
    const last = events.at(-1);
    if (last === null || typeof last !== "object" || Array.isArray(last)) throw cause;
    const event = last as Readonly<Record<string, unknown>>;
    if (event["type"] !== "record" || !exactKeys(event, ["type", "record"]) || !validRecord(event["record"], key)) throw cause;
    const prefix = verifyEvents(events.slice(0, -1), logId, key, witness);
    const record = event["record"];
    if (record.logId !== logId || record.sequence !== prefix.records.length + 1 || record.previousHash !== prefix.latestHash) throw cause;
    const ack = witness.acknowledge(record);
    if (!validAckShape(ack) || !witness.verify(ack)
      || ack.logId !== logId || ack.sequence !== record.sequence || ack.recordHash !== record.recordHash
      || ack.previousAckHash !== prefix.latestAckHash) throw cause;
    secureAppend(path, canonicalJson({ type: "witness", ack } satisfies WitnessEvent));
    return verifyEvents([...events, { type: "witness", ack } satisfies WitnessEvent], logId, key, witness);
  }
}

export function verifyAuditFile(path: string, logId: string, key: Buffer, witness: Witness): AuditStatus {
  if (!ID.test(logId) || key.length < 32) throw new AuditLogError("RA001", "invalid audit log identity or key");
  const state = verifyEvents(readEvents(path), logId, key, witness);
  return Object.freeze({
    schemaVersion: "renown/audit-status@2",
    logId,
    records: state.records.length,
    latestRecordHash: state.latestHash,
    latestWitnessedSequence: state.latestWitnessedSequence,
    pendingIntentHashes: Object.freeze([...state.pending.keys()].sort()),
    healthy: true,
  });
}

export class AuditLog {
  readonly #path: string;
  readonly #logId: string;
  readonly #key: Buffer;
  readonly #witness: Witness;
  #state: VerifiedState;

  constructor(options: { readonly path: string; readonly logId: string; readonly key: Buffer; readonly witness: Witness }) {
    if (!ID.test(options.logId) || options.key.length < 32) throw new AuditLogError("RA001", "invalid audit log identity or key");
    this.#path = options.path;
    this.#logId = options.logId;
    this.#key = Buffer.from(options.key);
    this.#witness = options.witness;
    this.#state = openRecoverableState(this.#path, this.#logId, this.#key, this.#witness);
  }

  get status(): AuditStatus {
    return Object.freeze({
      schemaVersion: "renown/audit-status@2",
      logId: this.#logId,
      records: this.#state.records.length,
      latestRecordHash: this.#state.latestHash,
      latestWitnessedSequence: this.#state.latestWitnessedSequence,
      pendingIntentHashes: Object.freeze([...this.#state.pending.keys()].sort()),
      healthy: true,
    });
  }

  get referencedWritReceiptDigests(): readonly string[] {
    return Object.freeze([...new Set(this.#state.records.flatMap((record) =>
      record.writReceiptDigest === null ? [] : [record.writReceiptDigest]))].sort());
  }

  /** Proves that an exact intent is present in the verified, witnessed chain. */
  assertWitnessedIntent(recordHash: string, action: AuditAction): void {
    if (!HEX_64.test(recordHash)) throw new AuditLogError("RA001", "intent hash is invalid");
    const record = this.#state.records.find((candidate) => candidate.recordHash === recordHash);
    if (record === undefined || record.phase !== "intent" || record.action !== action
      || record.sequence > this.#state.latestWitnessedSequence) {
      throw new AuditLogError("RA004", "no matching witnessed intent exists");
    }
  }

  appendIntent(input: AuditIntentInput): AuditRecord {
    const candidate = input as unknown as Readonly<Record<string, unknown>>;
    if (input === null || typeof input !== "object" || Array.isArray(input)
      || !exactKeys(candidate, ["action", "timestamp", ...BINDING_KEYS])
      || !validBinding(candidate) || !validTimestamp(candidate["timestamp"])
      || !(["fragment-release", "proposal", "apply", "checkpoint", "revocation"] as readonly unknown[]).includes(candidate["action"])) {
      throw new AuditLogError("RA001", "invalid audit intent");
    }
    const body: AuditRecordBody = {
      schemaVersion: "renown/audit-record@2",
      logId: this.#logId,
      sequence: this.#state.records.length + 1,
      previousHash: this.#state.latestHash,
      phase: "intent",
      action: input.action,
      intentHash: null,
      timestamp: input.timestamp,
      outcome: null,
      detailsDigest: null,
      sessionId: input.sessionId,
      policyDigest: input.policyDigest,
      scopeRevision: input.scopeRevision,
      inputCommitment: input.inputCommitment,
      writReceiptDigest: input.writReceiptDigest,
      checkpointDigest: input.checkpointDigest,
      resourceDigest: input.resourceDigest,
    };
    return this.#append(body);
  }

  appendResult(input: AuditResultInput): AuditRecord {
    if (input === null || typeof input !== "object" || Array.isArray(input)
      || !exactKeys(input as unknown as Readonly<Record<string, unknown>>, ["intentHash", "timestamp", "outcome", "detailsDigest"])
      || !HEX_64.test(input.intentHash) || !validTimestamp(input.timestamp)
      || !(["success", "denied", "failure"] as readonly unknown[]).includes(input.outcome)
      || !HEX_64.test(input.detailsDigest)) throw new AuditLogError("RA001", "invalid audit result");
    const intent = this.#state.pending.get(input.intentHash);
    if (intent === undefined) throw new AuditLogError("RA004", "audit result references no live intent");
    const body: AuditRecordBody = {
      ...bodyOf(intent),
      sequence: this.#state.records.length + 1,
      previousHash: this.#state.latestHash,
      phase: "result",
      intentHash: intent.recordHash,
      timestamp: input.timestamp,
      outcome: input.outcome,
      detailsDigest: input.detailsDigest,
    };
    return this.#append(body);
  }

  #append(body: AuditRecordBody): AuditRecord {
    if (!validBody(body)) throw new AuditLogError("RA001", "refusing to append an invalid audit record body");
    const recordHash = sha256(canonicalJson(body));
    const record: AuditRecord = Object.freeze({
      ...body,
      recordHash,
      signature: hmac(this.#key, canonicalJson({ body, recordHash })),
    });
    secureAppend(this.#path, canonicalJson({ type: "record", record } satisfies RecordEvent));
    let ack: WitnessAck;
    try {
      ack = this.#witness.acknowledge(record);
    } catch (cause) {
      throw new AuditLogError("RA003", "witness failed after the durable audit append; the log requires operator recovery", { cause });
    }
    if (!validAckShape(ack) || !this.#witness.verify(ack)
      || ack.logId !== this.#logId || ack.sequence !== record.sequence || ack.recordHash !== record.recordHash
      || ack.previousAckHash !== this.#state.latestAckHash) {
      throw new AuditLogError("RA003", "witness returned an invalid acknowledgement after the durable audit append");
    }
    secureAppend(this.#path, canonicalJson({ type: "witness", ack } satisfies WitnessEvent));
    this.#state = verifyEvents(readEvents(this.#path), this.#logId, this.#key, this.#witness);
    return record;
  }
}

/**
 * Verifies a separately owned Ed25519 witness while delegating only the
 * acknowledgement operation to a transport supplied by the audit service.
 */
export class PublicKeyWitness implements Witness {
  constructor(
    private readonly publicKey: KeyLike,
    private readonly acknowledger: WitnessAcknowledger,
  ) {}

  acknowledge(record: AuditRecord): WitnessAck {
    const ack = this.acknowledger(record);
    if (!this.verify(ack)) throw new AuditLogError("RA003", "remote witness returned an invalid signature");
    return ack;
  }

  verify(ack: WitnessAck): boolean {
    if (!validAckShape(ack)) return false;
    const body = ackBodyOf(ack);
    return ack.ackHash === sha256(canonicalJson(body))
      && verify(null, Buffer.from(canonicalJson({ body, ackHash: ack.ackHash })), this.publicKey, Buffer.from(ack.signature, "base64"));
  }
}

export class FileWitness implements Witness {
  readonly #path: string;
  readonly #witnessId: string;
  readonly #privateKey: KeyLike;
  readonly #publicKey: KeyLike;
  readonly #clock: () => string;

  constructor(options: { readonly path: string; readonly witnessId: string; readonly privateKey: KeyLike; readonly publicKey: KeyLike; readonly clock?: () => string }) {
    if (!ID.test(options.witnessId)) throw new AuditLogError("RA001", "invalid witness identity");
    this.#path = options.path;
    this.#witnessId = options.witnessId;
    this.#privateKey = options.privateKey;
    this.#publicKey = options.publicKey;
    this.#clock = options.clock ?? (() => new Date().toISOString());
  }

  acknowledge(record: AuditRecord): WitnessAck {
    const existing = this.#read();
    const previous = existing.at(-1);
    if (previous !== undefined && previous.logId === record.logId && previous.sequence === record.sequence) {
      if (previous.recordHash !== record.recordHash) throw new AuditLogError("RA003", "witness refuses a conflicting record at an existing sequence");
      return previous;
    }
    const latestForLog = [...existing].reverse().find((ack) => ack.logId === record.logId);
    if (record.sequence !== (latestForLog?.sequence ?? 0) + 1) throw new AuditLogError("RA003", "witness refuses a skipped or replayed audit sequence");
    const body: WitnessAckBody = {
      schemaVersion: "renown/audit-witness@1",
      witnessId: this.#witnessId,
      logId: record.logId,
      sequence: record.sequence,
      recordHash: record.recordHash,
      previousAckHash: latestForLog?.ackHash ?? ZERO_HASH,
      timestamp: this.#clock(),
    };
    if (!validTimestamp(body.timestamp)) throw new AuditLogError("RA001", "witness clock returned a non-canonical timestamp");
    const ackHash = sha256(canonicalJson(body));
    const ack: WitnessAck = Object.freeze({ ...body, ackHash, signature: sign(null, Buffer.from(canonicalJson({ body, ackHash })), this.#privateKey).toString("base64") });
    secureAppend(this.#path, canonicalJson(ack));
    return ack;
  }

  verify(ack: WitnessAck): boolean {
    if (!validAckShape(ack)) return false;
    const body = ackBodyOf(ack);
    return ack.ackHash === sha256(canonicalJson(body))
      && verify(null, Buffer.from(canonicalJson({ body, ackHash: ack.ackHash })), this.#publicKey, Buffer.from(ack.signature, "base64"));
  }

  #read(): readonly WitnessAck[] {
    if (!existsSync(this.#path)) return [];
    const info = lstatSync(this.#path);
    if (!info.isFile() || info.isSymbolicLink() || info.size > MAX_LOG_BYTES
      || (info.mode & 0o077) !== 0
      || (typeof process.getuid === "function" && info.uid !== process.getuid())) {
      throw new AuditLogError("RA003", "witness log is not an owner-controlled bounded regular file");
    }
    const text = readFileSync(this.#path, "utf8");
    if (text !== "" && !text.endsWith("\n")) throw new AuditLogError("RA003", "witness log ends in a partial acknowledgement");
    const acks: WitnessAck[] = [];
    for (const line of text.split("\n").filter(Boolean)) {
      let value: unknown;
      try { value = JSON.parse(line) as unknown; } catch { throw new AuditLogError("RA003", "witness log contains malformed JSON"); }
      if (!validAckShape(value) || value.witnessId !== this.#witnessId || !this.verify(value)) throw new AuditLogError("RA003", "witness log contains an invalid acknowledgement");
      const prior = [...acks].reverse().find((ack) => ack.logId === value.logId);
      if (value.sequence !== (prior?.sequence ?? 0) + 1 || value.previousAckHash !== (prior?.ackHash ?? ZERO_HASH)) {
        throw new AuditLogError("RA003", "witness log chain is broken");
      }
      acks.push(value);
    }
    return Object.freeze(acks);
  }
}
