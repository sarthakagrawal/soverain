import { createCipheriv, createDecipheriv, createHash, randomBytes, randomUUID, scryptSync } from "node:crypto";
import {
  appendFileSync,
  chmodSync,
  createReadStream,
  createWriteStream,
  existsSync,
  mkdirSync,
  openSync,
  closeSync,
  cpSync,
  fsyncSync,
  readFileSync,
  readdirSync,
  renameSync,
  rmSync,
  statfsSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import { pipeline } from "node:stream/promises";
import { basename, dirname, join, relative, resolve, sep } from "node:path";

import type { LabelProvenance, ModelManifest, RankedRagCandidate } from "./multimodal-model.js";

const ARCHIVE_SCHEMA_VERSION = 1;
const ENCRYPTION_HEADER = Buffer.from("RENOWN-AES-GCM-1\0", "utf8");
const CRITICAL_FREE_BYTES = 5 * 1024 * 1024 * 1024;

export type CapturedEventKind = "session" | "speech" | "snap" | "sign" | "digit" | "teaching" | "media" | "model" | "error";

export interface RecordingSession {
  readonly schemaVersion: 1;
  readonly sessionId: string;
  readonly startedAt: string;
  readonly stoppedAt?: string;
  readonly targetUri: string;
  readonly archiveDirectory: string;
  readonly logicalContinuousRecording: true;
}

export interface CapturedSignEvent {
  readonly schemaVersion: 1;
  readonly eventId: string;
  readonly sessionId: string;
  readonly kind: "sign" | "digit" | "teaching" | "snap";
  readonly occurredAt: string;
  readonly media?: string;
  readonly mediaSha256?: string;
  readonly features?: string;
  readonly featuresSha256?: string;
  readonly rag?: string;
  readonly digit?: number;
  readonly labelProvenance: LabelProvenance;
  readonly candidates?: readonly RankedRagCandidate[];
  readonly modelId?: string;
  readonly quality?: number;
  readonly accepted?: boolean;
  readonly reason?: string;
}

export interface ArchiveEvent {
  readonly schemaVersion: 1;
  readonly eventId: string;
  readonly sessionId: string;
  readonly kind: CapturedEventKind;
  readonly occurredAt: string;
  readonly [key: string]: unknown;
}

export interface EncryptedMedia {
  readonly relativePath: string;
  readonly sha256: string;
}

export function safeArchiveRelative(root: string, path: string): string | null {
  const resolvedRoot = resolve(root);
  const resolvedPath = resolve(path);
  const rel = relative(resolvedRoot, resolvedPath);
  if (rel === "" || rel === ".." || rel.startsWith(`..${sep}`) || resolve(resolvedRoot, rel) !== resolvedPath) return null;
  return rel.split(sep).join("/");
}

function atomicJson(path: string, value: unknown): void {
  mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
  const temporary = `${path}.${process.pid}.partial`;
  writeFileSync(temporary, `${JSON.stringify(value, null, 2)}\n`, { encoding: "utf8", mode: 0o600 });
  renameSync(temporary, path);
}

function durableAppend(path: string, value: unknown): void {
  mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
  appendFileSync(path, `${JSON.stringify(value)}\n`, { encoding: "utf8", mode: 0o600 });
  const descriptor = openSync(path, "r");
  try { fsyncSync(descriptor); } finally { closeSync(descriptor); }
}

export class MultimodalArchive {
  readonly root: string;
  readonly manifestPath: string;

  constructor(root: string, private readonly key: Buffer) {
    if (key.length !== 32) throw new Error("Renown archive key must contain 32 bytes");
    this.root = resolve(root);
    this.manifestPath = join(this.root, "events.ndjson");
    mkdirSync(this.root, { recursive: true, mode: 0o700 });
    chmodSync(this.root, 0o700);
    atomicJson(join(this.root, "archive.json"), {
      schemaVersion: ARCHIVE_SCHEMA_VERSION,
      encryption: "AES-256-GCM",
      retention: "explicit-purge-only",
    });
  }

  availableBytes(): number {
    const stats = statfsSync(this.root);
    return Number(stats.bavail) * Number(stats.bsize);
  }

  hasSafeCapacity(): boolean {
    return this.availableBytes() >= CRITICAL_FREE_BYTES;
  }

  beginSession(targetUri: string): RecordingSession {
    if (!this.hasSafeCapacity()) throw new Error("Less than 5 GB is free; recording did not start because Renown never silently drops media");
    const sessionId = randomUUID();
    const directory = join(this.root, "sessions", sessionId);
    mkdirSync(join(directory, "capture"), { recursive: true, mode: 0o700 });
    mkdirSync(join(directory, "clips"), { recursive: true, mode: 0o700 });
    mkdirSync(join(directory, "features"), { recursive: true, mode: 0o700 });
    const session: RecordingSession = {
      schemaVersion: 1,
      sessionId,
      startedAt: new Date().toISOString(),
      targetUri,
      archiveDirectory: directory,
      logicalContinuousRecording: true,
    };
    atomicJson(join(directory, "session.json"), session);
    this.append({
      schemaVersion: 1,
      eventId: randomUUID(),
      sessionId,
      kind: "session",
      occurredAt: session.startedAt,
      action: "started",
      targetUri,
    });
    return session;
  }

  stopSession(session: RecordingSession, reason = "stopped"): RecordingSession {
    const stopped: RecordingSession = { ...session, stoppedAt: new Date().toISOString() };
    atomicJson(join(session.archiveDirectory, "session.json"), stopped);
    this.append({
      schemaVersion: 1,
      eventId: randomUUID(),
      sessionId: session.sessionId,
      kind: "session",
      occurredAt: stopped.stoppedAt!,
      action: reason,
    });
    return stopped;
  }

  append(event: ArchiveEvent | CapturedSignEvent): void {
    durableAppend(this.manifestPath, event);
  }

  appendModel(manifest: ModelManifest, sessionId = "model-management"): void {
    this.append({
      schemaVersion: 1,
      eventId: randomUUID(),
      sessionId,
      kind: "model",
      occurredAt: new Date().toISOString(),
      manifest,
    });
  }

  /** Encrypts a helper-produced file and removes the plaintext only after the encrypted file is durable. */
  async encryptMedia(plaintextPath: string): Promise<EncryptedMedia> {
    const rel = safeArchiveRelative(this.root, plaintextPath);
    if (rel === null) throw new Error("Native helper returned media outside the Renown archive");
    if (!existsSync(plaintextPath)) throw new Error(`Captured media is missing: ${basename(plaintextPath)}`);
    const encryptedPath = `${plaintextPath}.enc`;
    const temporary = `${encryptedPath}.${process.pid}.partial`;
    const nonce = randomBytes(12);
    const cipher = createCipheriv("aes-256-gcm", this.key, nonce);
    const output = createWriteStream(temporary, { mode: 0o600 });
    output.write(ENCRYPTION_HEADER);
    output.write(nonce);
    await pipeline(createReadStream(plaintextPath), cipher, output, { end: false });
    output.write(cipher.getAuthTag());
    await new Promise<void>((resolvePromise, reject) => output.end((error?: Error | null) => error ? reject(error) : resolvePromise()));
    renameSync(temporary, encryptedPath);
    unlinkSync(plaintextPath);
    const sha256 = createHash("sha256").update(readFileSync(encryptedPath)).digest("hex");
    return { relativePath: `${rel}.enc`, sha256 };
  }

  /** Seals helper media left plaintext by an extension or helper crash. */
  async recoverPlaintextMedia(): Promise<readonly EncryptedMedia[]> {
    const sessionsRoot = join(this.root, "sessions");
    if (!existsSync(sessionsRoot)) return [];
    const plaintext: string[] = [];
    const visit = (directory: string): void => {
      for (const entry of readdirSync(directory, { withFileTypes: true })) {
        const path = join(directory, entry.name);
        if (entry.isDirectory()) visit(path);
        else if (entry.isFile() && (/\.(?:mp4|mov|m4a)$/i.test(entry.name) || entry.name.endsWith(".features.json")) && !entry.name.endsWith(".partial")) plaintext.push(path);
      }
    };
    visit(sessionsRoot);
    const recovered: EncryptedMedia[] = [];
    for (const path of plaintext) {
      const encrypted = await this.encryptMedia(path);
      recovered.push(encrypted);
      const rel = safeArchiveRelative(this.root, path);
      const sessionId = rel?.split("/")[1] || "recovery";
      this.append({
        schemaVersion: 1,
        eventId: randomUUID(),
        sessionId,
        kind: "media",
        occurredAt: new Date().toISOString(),
        action: "crash-recovered",
        media: encrypted.relativePath,
        mediaSha256: encrypted.sha256,
      });
    }
    return recovered;
  }

  async decryptMedia(relativePath: string, destination: string): Promise<void> {
    const encryptedPath = resolve(this.root, relativePath);
    if (safeArchiveRelative(this.root, encryptedPath) === null) throw new Error("Archive media path escaped its root");
    const descriptor = openSync(encryptedPath, "r");
    let prefix: Buffer;
    try { prefix = readFileSync(descriptor); } finally { closeSync(descriptor); }
    if (!prefix.subarray(0, ENCRYPTION_HEADER.length).equals(ENCRYPTION_HEADER)) throw new Error("Unsupported Renown media encryption format");
    const nonceStart = ENCRYPTION_HEADER.length;
    const nonce = prefix.subarray(nonceStart, nonceStart + 12);
    const tag = prefix.subarray(prefix.length - 16);
    const ciphertext = prefix.subarray(nonceStart + 12, prefix.length - 16);
    const decipher = createDecipheriv("aes-256-gcm", this.key, nonce);
    decipher.setAuthTag(tag);
    const plaintext = Buffer.concat([decipher.update(ciphertext), decipher.final()]);
    mkdirSync(dirname(destination), { recursive: true, mode: 0o700 });
    writeFileSync(destination, plaintext, { mode: 0o600 });
  }

  exportManifest(destination: string): void {
    mkdirSync(destination, { recursive: true, mode: 0o700 });
    writeFileSync(join(destination, "events.ndjson"), existsSync(this.manifestPath) ? readFileSync(this.manifestPath) : Buffer.alloc(0), { mode: 0o600 });
    writeFileSync(join(destination, "README.txt"), [
      "Renown private ASL dataset export",
      "",
      "Media remains encrypted in the source archive. Use the Renown export command to create explicitly decrypted training media.",
      "Audio is retained but is excluded from ASL training by default.",
      "SignRep-derived weights must remain private/noncommercial unless separately licensed.",
      "",
    ].join("\n"), { mode: 0o600 });
  }

  backupEncrypted(destination: string, recoveryPassphrase: string): void {
    if (recoveryPassphrase.length < 12) throw new Error("The encrypted-backup recovery passphrase must contain at least 12 characters");
    cpSync(this.root, destination, { recursive: true, force: false });
    const salt = randomBytes(16);
    const nonce = randomBytes(12);
    const wrappingKey = scryptSync(recoveryPassphrase, salt, 32);
    const cipher = createCipheriv("aes-256-gcm", wrappingKey, nonce);
    const wrappedKey = Buffer.concat([cipher.update(this.key), cipher.final()]);
    writeFileSync(join(destination, "recovery-key.json"), `${JSON.stringify({
      schemaVersion: 1,
      kdf: "scrypt",
      encryption: "AES-256-GCM",
      salt: salt.toString("base64"),
      nonce: nonce.toString("base64"),
      ciphertext: wrappedKey.toString("base64"),
      authTag: cipher.getAuthTag().toString("base64"),
    }, null, 2)}\n`, { encoding: "utf8", mode: 0o600 });
  }

  async exportDecryptedDataset(destination: string): Promise<void> {
    this.exportManifest(destination);
    if (!existsSync(this.manifestPath)) return;
    const media = new Set<string>();
    for (const line of readFileSync(this.manifestPath, "utf8").split("\n")) {
      if (line.trim() === "") continue;
      try {
        const event = JSON.parse(line) as Record<string, unknown>;
        if (typeof event.media === "string" && event.media.endsWith(".enc")) media.add(event.media);
        if (typeof event.features === "string" && event.features.endsWith(".enc")) media.add(event.features);
      } catch {
        // A damaged append-only tail does not hide earlier recoverable media.
      }
    }
    for (const relativePath of media) {
      const plainRelative = relativePath.endsWith(".enc") ? relativePath.slice(0, -4) : relativePath;
      await this.decryptMedia(relativePath, join(destination, "media", plainRelative));
    }
    writeFileSync(join(destination, "README.txt"), [
      "Renown private ASL dataset export",
      "",
      "The media directory contains explicitly decrypted camera/microphone recordings.",
      "Protect this biometric data. Nothing was uploaded by Renown.",
      "Audio is retained but excluded from ASL training by default.",
      "SignRep-derived weights must remain private/noncommercial unless separately licensed.",
      "",
    ].join("\n"), { mode: 0o600 });
  }

  automaticInsertionErrorsPer30Minutes(): number {
    if (!existsSync(this.manifestPath)) return Number.POSITIVE_INFINITY;
    const starts = new Map<string, number>();
    let recordedMilliseconds = 0;
    let falseInsertions = 0;
    for (const line of readFileSync(this.manifestPath, "utf8").split("\n")) {
      if (line.trim() === "") continue;
      try {
        const event = JSON.parse(line) as Record<string, unknown>;
        if (event.kind === "session" && event.action === "started" && typeof event.sessionId === "string" && typeof event.occurredAt === "string") starts.set(event.sessionId, Date.parse(event.occurredAt));
        if (event.kind === "session" && (event.action === "stopped" || event.action === "helper-failed") && typeof event.sessionId === "string" && typeof event.occurredAt === "string") {
          const start = starts.get(event.sessionId);
          const end = Date.parse(event.occurredAt);
          if (start !== undefined && Number.isFinite(start) && Number.isFinite(end) && end > start) recordedMilliseconds += end - start;
        }
        if (event.action === "corrected-automatic" || event.action === "rejected-automatic") falseInsertions++;
      } catch {
        // Ignore a damaged final append while preserving earlier evidence.
      }
    }
    if (recordedMilliseconds <= 0) return Number.POSITIVE_INFINITY;
    return falseInsertions / (recordedMilliseconds / (30 * 60 * 1000));
  }

  purge(): void {
    const sessions = join(this.root, "sessions");
    if (existsSync(sessions)) rmSync(sessions, { recursive: true, force: true });
    if (existsSync(this.manifestPath)) unlinkSync(this.manifestPath);
    mkdirSync(sessions, { recursive: true, mode: 0o700 });
  }
}

export function newArchiveKey(): string {
  return randomBytes(32).toString("base64");
}

export function archiveKeyFromSecret(secret: string): Buffer {
  const key = Buffer.from(secret, "base64");
  if (key.length !== 32) throw new Error("Stored Renown archive key is invalid");
  return key;
}

export function recoverArchiveKeyFromEnvelope(envelopePath: string, recoveryPassphrase: string): Buffer {
  const envelope = JSON.parse(readFileSync(envelopePath, "utf8")) as Record<string, unknown>;
  if (envelope.schemaVersion !== 1 || envelope.kdf !== "scrypt" || envelope.encryption !== "AES-256-GCM") throw new Error("Unsupported Renown recovery-key envelope");
  for (const field of ["salt", "nonce", "ciphertext", "authTag"] as const) if (typeof envelope[field] !== "string") throw new Error("Malformed Renown recovery-key envelope");
  const wrappingKey = scryptSync(recoveryPassphrase, Buffer.from(envelope.salt as string, "base64"), 32);
  const decipher = createDecipheriv("aes-256-gcm", wrappingKey, Buffer.from(envelope.nonce as string, "base64"));
  decipher.setAuthTag(Buffer.from(envelope.authTag as string, "base64"));
  const key = Buffer.concat([decipher.update(Buffer.from(envelope.ciphertext as string, "base64")), decipher.final()]);
  if (key.length !== 32) throw new Error("Recovered Renown archive key is invalid");
  return key;
}
