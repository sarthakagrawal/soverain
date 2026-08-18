import { constants, closeSync, existsSync, fchmodSync, fstatSync, fsyncSync, lstatSync, mkdirSync, openSync, readFileSync, unlinkSync, writeSync } from "node:fs";
import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { dirname } from "node:path";

import { canonicalJson, exactKeys, HEX_64, object, SAFE_ID, sha256 } from "./common.js";

interface ApprovalBody {
  readonly schemaVersion: "renown/approval-token@1";
  readonly proposalDigest: string;
  readonly nonce: string;
  readonly issuedAt: string;
  readonly expiresAt: string;
}

interface ApprovalEnvelope extends ApprovalBody {
  readonly signature: string;
}

interface LedgerRecord {
  readonly schemaVersion: "renown/approval-ledger-record@1";
  readonly sequence: number;
  readonly previousHash: string;
  readonly event: "issued" | "consumed";
  readonly tokenHash: string;
  readonly proposalDigest: string;
  readonly timestamp: string;
  readonly recordHash: string;
  readonly signature: string;
}

const ZERO = "0".repeat(64);
const TOKEN_KEYS = ["schemaVersion", "proposalDigest", "nonce", "issuedAt", "expiresAt", "signature"] as const;

function appendOwnerOnly(path: string, bytes: Buffer): void {
  const parent = dirname(path);
  mkdirSync(parent, { recursive: true, mode: 0o700 });
  const parentInfo = lstatSync(parent);
  if (!parentInfo.isDirectory() || parentInfo.isSymbolicLink() || (parentInfo.mode & 0o077) !== 0
    || (typeof process.getuid === "function" && parentInfo.uid !== process.getuid())) {
    throw new Error("APPROVAL_STORAGE: ledger directory must be owner-only and non-symlink");
  }
  const fd = openSync(path, constants.O_WRONLY | constants.O_CREAT | constants.O_APPEND | constants.O_NOFOLLOW, 0o600);
  try {
    fchmodSync(fd, 0o600);
    const info = fstatSync(fd);
    if (!info.isFile() || (typeof process.getuid === "function" && info.uid !== process.getuid())) {
      throw new Error("APPROVAL_STORAGE: ledger must be an owned regular file");
    }
    let offset = 0;
    while (offset < bytes.length) {
      const written = writeSync(fd, bytes, offset, bytes.length - offset);
      if (written <= 0) throw new Error("APPROVAL_STORAGE: ledger append made no progress");
      offset += written;
    }
    fsyncSync(fd);
  } finally {
    closeSync(fd);
  }
}

function decodeToken(token: string): ApprovalEnvelope {
  const pieces = token.split(".");
  if (pieces.length !== 2 || pieces[0] !== "rn1" || pieces[1] === undefined) throw new Error("APPROVAL_SCHEMA: malformed token");
  let parsed: unknown;
  try { parsed = JSON.parse(Buffer.from(pieces[1], "base64url").toString("utf8")) as unknown; } catch { throw new Error("APPROVAL_SCHEMA: malformed token payload"); }
  const value = object(parsed);
  if (value === null || !exactKeys(value, TOKEN_KEYS)) throw new Error("APPROVAL_SCHEMA: invalid token fields");
  const envelope = parsed as ApprovalEnvelope;
  if (envelope.schemaVersion !== "renown/approval-token@1" || !HEX_64.test(envelope.proposalDigest)
    || !SAFE_ID.test(envelope.nonce) || !HEX_64.test(envelope.signature)
    || !Number.isFinite(Date.parse(envelope.issuedAt)) || !Number.isFinite(Date.parse(envelope.expiresAt))) {
    throw new Error("APPROVAL_SCHEMA: invalid token values");
  }
  return envelope;
}

export class ApprovalAuthority {
  constructor(
    private readonly path: string,
    private readonly key: Buffer,
    private readonly clock: () => Date = () => new Date(),
  ) {
    if (key.length < 32) throw new Error("APPROVAL_KEY: approval key must contain at least 32 bytes");
    this.readLedger();
  }

  private signature(body: ApprovalBody): string {
    return createHmac("sha256", this.key).update("renown/approval-token@1\0").update(canonicalJson(body)).digest("hex");
  }

  private readLedger(): readonly LedgerRecord[] {
    if (!existsSync(this.path)) return [];
    const info = lstatSync(this.path);
    if (!info.isFile() || info.isSymbolicLink() || (info.mode & 0o077) !== 0
      || (typeof process.getuid === "function" && info.uid !== process.getuid())) {
      throw new Error("APPROVAL_STORAGE: ledger must be owner-only, owned, and non-symlink");
    }
    const source = readFileSync(this.path, "utf8");
    if (source !== "" && !source.endsWith("\n")) throw new Error("APPROVAL_LEDGER: truncated final record");
    const records: LedgerRecord[] = [];
    let previous = ZERO;
    for (const [index, line] of source.split("\n").filter(Boolean).entries()) {
      let parsed: unknown;
      try { parsed = JSON.parse(line) as unknown; } catch { throw new Error("APPROVAL_LEDGER: malformed record"); }
      const record = parsed as LedgerRecord;
      if (record.schemaVersion !== "renown/approval-ledger-record@1" || record.sequence !== index + 1
        || record.previousHash !== previous || (record.event !== "issued" && record.event !== "consumed")
        || !HEX_64.test(record.tokenHash) || !HEX_64.test(record.proposalDigest) || !HEX_64.test(record.recordHash)
        || !HEX_64.test(record.signature)) throw new Error("APPROVAL_LEDGER: invalid record");
      const { recordHash, signature, ...body } = record;
      const expectedHash = sha256(canonicalJson(body));
      const expectedSignature = createHmac("sha256", this.key).update("renown/approval-ledger-record@1\0").update(expectedHash).digest("hex");
      if (recordHash !== expectedHash || !timingSafeEqual(Buffer.from(signature, "hex"), Buffer.from(expectedSignature, "hex"))) {
        throw new Error("APPROVAL_LEDGER: record authentication failed");
      }
      previous = recordHash;
      records.push(record);
    }
    return records;
  }

  private append(event: LedgerRecord["event"], tokenHash: string, proposalDigest: string, timestamp: string): void {
    const records = this.readLedger();
    const body = {
      schemaVersion: "renown/approval-ledger-record@1" as const,
      sequence: records.length + 1,
      previousHash: records.at(-1)?.recordHash ?? ZERO,
      event,
      tokenHash,
      proposalDigest,
      timestamp,
    };
    const recordHash = sha256(canonicalJson(body));
    const signature = createHmac("sha256", this.key).update("renown/approval-ledger-record@1\0").update(recordHash).digest("hex");
    appendOwnerOnly(this.path, Buffer.from(`${canonicalJson({ ...body, recordHash, signature })}\n`, "utf8"));
  }

  issue(proposalDigest: string, ttlMs = 5 * 60_000): string {
    if (!HEX_64.test(proposalDigest) || !Number.isSafeInteger(ttlMs) || ttlMs < 1_000 || ttlMs > 30 * 60_000) {
      throw new Error("APPROVAL_INPUT: invalid proposal digest or lifetime");
    }
    const now = this.clock();
    const body: ApprovalBody = {
      schemaVersion: "renown/approval-token@1",
      proposalDigest,
      nonce: randomBytes(24).toString("hex"),
      issuedAt: now.toISOString(),
      expiresAt: new Date(now.getTime() + ttlMs).toISOString(),
    };
    const token = `rn1.${Buffer.from(canonicalJson({ ...body, signature: this.signature(body) }), "utf8").toString("base64url")}`;
    this.append("issued", sha256(token), proposalDigest, body.issuedAt);
    return token;
  }

  consume(token: string, proposalDigest: string): void {
    if (!HEX_64.test(proposalDigest)) throw new Error("APPROVAL_INPUT: invalid proposal digest");
    const envelope = decodeToken(token);
    const { signature, ...body } = envelope;
    const expected = this.signature(body);
    if (!timingSafeEqual(Buffer.from(signature, "hex"), Buffer.from(expected, "hex")) || envelope.proposalDigest !== proposalDigest) {
      throw new Error("APPROVAL_BINDING: token does not authenticate this proposal");
    }
    const now = this.clock();
    if (now.getTime() < Date.parse(envelope.issuedAt) || now.getTime() >= Date.parse(envelope.expiresAt)) {
      throw new Error("APPROVAL_EXPIRED: approval token expired");
    }
    const tokenHash = sha256(token);
    const records = this.readLedger();
    const issues = records.filter((record) => record.tokenHash === tokenHash && record.event === "issued");
    if (issues.length !== 1 || issues[0]!.proposalDigest !== proposalDigest) throw new Error("APPROVAL_UNKNOWN: token was not issued by this authority");
    if (records.some((record) => record.tokenHash === tokenHash && record.event === "consumed")) throw new Error("APPROVAL_REPLAY: approval token has already been consumed");
    this.append("consumed", tokenHash, proposalDigest, now.toISOString());
  }
}
