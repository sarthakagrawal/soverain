import { createCipheriv, createDecipheriv, createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, unlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { resolve } from "node:path";

import { atomicWrite, canonicalJson, readJson, sha256 } from "./canonical.ts";
import type { DoctorReport } from "./privacy.ts";

export type VaultSubject = "venture" | "missionary" | "synthesis" | "oracle" | "sober" | "corpus" | "security";

interface Envelope {
  readonly schema: "shell-vibes/private-envelope@1";
  readonly owner: VaultSubject;
  readonly recordId: string;
  readonly ciphertext: string;
  readonly contentIv: string;
  readonly contentTag: string;
  readonly wrappedDek: string;
  readonly wrapIv: string;
  readonly wrapTag: string;
  readonly plaintextDigest: string;
}

export interface ExportGrant {
  readonly schema: "shell-vibes/export-grant@1";
  readonly owner: VaultSubject;
  readonly grantee: VaultSubject;
  readonly recordId: string;
  readonly uses: number;
  readonly expiresAt: string;
  readonly nonce: string;
  readonly signature: string;
}

function aesEncrypt(key: Buffer, plaintext: Buffer): { ciphertext: string; iv: string; tag: string } {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  const ciphertext = Buffer.concat([cipher.update(plaintext), cipher.final()]);
  return { ciphertext: ciphertext.toString("base64"), iv: iv.toString("base64"), tag: cipher.getAuthTag().toString("base64") };
}

function aesDecrypt(key: Buffer, ciphertext: string, iv: string, tag: string): Buffer {
  const decipher = createDecipheriv("aes-256-gcm", key, Buffer.from(iv, "base64"));
  decipher.setAuthTag(Buffer.from(tag, "base64"));
  return Buffer.concat([decipher.update(Buffer.from(ciphertext, "base64")), decipher.final()]);
}

function safeId(value: string): string {
  if (!/^[A-Za-z0-9._-]+$/.test(value)) throw new Error("unsafe private record id");
  return value;
}

/**
 * A narrow broker model for a future certified cell. It deliberately has no
 * model-launching method: certification must provide process, filesystem,
 * network, key-custody, and authenticated-IPC containment first.
 */
export class PrivateVaultBroker {
  readonly #root: string;
  readonly #runId: string;
  readonly #grantUses = new Map<string, number>();

  constructor(root: string, runId: string, report: DoctorReport) {
    if (!report.privateModeAvailable || report.privateCell !== "native-certified-linux") throw new Error("private vault refused without a certified Linux cell");
    const common = Bun.spawnSync(["git", "rev-parse", "--git-common-dir"], { cwd: root, stdout: "pipe", stderr: "pipe" });
    if (common.exitCode !== 0) throw new Error("private vault requires a Git worktree");
    this.#root = resolve(root, common.stdout.toString().trim(), `shell-vibes/${safeId(runId)}/private`);
    this.#runId = runId;
    mkdirSync(this.#root, { recursive: true, mode: 0o700 });
  }

  #subjectKey(subject: VaultSubject): Buffer {
    const path = resolve(this.#root, "keys", `${subject}.key`);
    mkdirSync(resolve(this.#root, "keys"), { recursive: true, mode: 0o700 });
    if (!existsSync(path)) writeFileSync(path, randomBytes(32), { mode: 0o600 });
    return readFileSync(path);
  }

  #grantKey(): Buffer {
    const path = resolve(this.#root, "grant-signing.key");
    if (!existsSync(path)) writeFileSync(path, randomBytes(32), { mode: 0o600 });
    return readFileSync(path);
  }

  #recordPath(owner: VaultSubject, recordId: string): string {
    return resolve(this.#root, "vaults", owner, `${safeId(recordId)}.json`);
  }

  put(owner: VaultSubject, recordId: string, plaintext: Uint8Array): Envelope {
    const path = this.#recordPath(owner, recordId);
    mkdirSync(resolve(path, ".."), { recursive: true, mode: 0o700 });
    const dek = randomBytes(32);
    const content = aesEncrypt(dek, Buffer.from(plaintext));
    const wrapped = aesEncrypt(this.#subjectKey(owner), dek);
    const envelope: Envelope = Object.freeze({ schema: "shell-vibes/private-envelope@1", owner, recordId: safeId(recordId), ciphertext: content.ciphertext, contentIv: content.iv, contentTag: content.tag, wrappedDek: wrapped.ciphertext, wrapIv: wrapped.iv, wrapTag: wrapped.tag, plaintextDigest: sha256(plaintext) });
    atomicWrite(path, canonicalJson(envelope));
    return envelope;
  }

  issueGrant(owner: VaultSubject, grantee: VaultSubject, recordId: string, uses: number, expiresAt: string): ExportGrant {
    if (!Number.isSafeInteger(uses) || uses < 1 || uses > 100) throw new Error("grant uses must be 1 through 100");
    if (!existsSync(this.#recordPath(owner, recordId))) throw new Error("grant source record is missing");
    const unsigned = { schema: "shell-vibes/export-grant@1" as const, owner, grantee, recordId: safeId(recordId), uses, expiresAt, nonce: randomBytes(16).toString("hex") };
    const signature = createHmac("sha256", this.#grantKey()).update(canonicalJson(unsigned)).digest("hex");
    return Object.freeze({ ...unsigned, signature });
  }

  read(requester: VaultSubject, owner: VaultSubject, recordId: string, grant?: ExportGrant): Buffer {
    if (requester !== owner) this.#acceptGrant(requester, owner, recordId, grant);
    const envelope = readJson<Envelope>(this.#recordPath(owner, recordId));
    const dek = aesDecrypt(this.#subjectKey(owner), envelope.wrappedDek, envelope.wrapIv, envelope.wrapTag);
    const plaintext = aesDecrypt(dek, envelope.ciphertext, envelope.contentIv, envelope.contentTag);
    if (sha256(plaintext) !== envelope.plaintextDigest) throw new Error("private record digest mismatch");
    return plaintext;
  }

  #acceptGrant(requester: VaultSubject, owner: VaultSubject, recordId: string, grant?: ExportGrant): void {
    if (grant === undefined || grant.owner !== owner || grant.grantee !== requester || grant.recordId !== recordId) throw new Error("cross-agent private read refused without an exact export grant");
    const { signature, ...unsigned } = grant;
    const expected = Buffer.from(createHmac("sha256", this.#grantKey()).update(canonicalJson(unsigned)).digest("hex"), "hex");
    const actual = Buffer.from(signature, "hex");
    if (expected.byteLength !== actual.byteLength || !timingSafeEqual(expected, actual)) throw new Error("invalid export grant signature");
    if (Date.parse(grant.expiresAt) <= Date.now()) throw new Error("export grant expired");
    const consumed = this.#grantUses.get(grant.nonce) ?? 0;
    if (consumed >= grant.uses) throw new Error("export grant budget exhausted");
    this.#grantUses.set(grant.nonce, consumed + 1);
  }

  delete(owner: VaultSubject, recordId: string, reason: string): Record<string, unknown> {
    const path = this.#recordPath(owner, recordId);
    if (existsSync(path)) unlinkSync(path);
    const tombstone = { schema: "shell-vibes/private-tombstone@1", runId: this.#runId, owner, recordId: safeId(recordId), reason, deletedAt: new Date().toISOString(), destruction: ["record envelope removed", "per-record DEK destroyed with envelope", "active grants no longer resolve", "derived caches must be rebuilt without the record"] };
    const tombstonePath = resolve(this.#root, "tombstones", owner, `${safeId(recordId)}.json`);
    mkdirSync(resolve(tombstonePath, ".."), { recursive: true, mode: 0o700 });
    atomicWrite(tombstonePath, canonicalJson(tombstone));
    return tombstone;
  }

  createEphemeralCell(subject: VaultSubject): string {
    return mkdtempSync(resolve(tmpdir(), `shell-vibes-${subject}-`));
  }
}
