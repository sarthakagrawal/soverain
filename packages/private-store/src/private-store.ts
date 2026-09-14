import {
  createCipheriv,
  createDecipheriv,
  createHash,
  randomBytes,
  scryptSync,
} from "node:crypto";
import {
  chmodSync,
  cpSync,
  existsSync,
  linkSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { spawnSync } from "node:child_process";
import { dirname, join, resolve } from "node:path";

export interface KeyMaterial {
  readonly id: string;
  readonly bytes: Uint8Array;
}

export interface KeyProvider {
  active(): KeyMaterial;
  resolve(id: string): KeyMaterial | null;
  all(): readonly KeyMaterial[];
  rotate(): KeyMaterial;
}

export interface EncryptedEnvelope {
  readonly schema: "soverain/private-envelope@1";
  readonly algorithm: "AES-256-GCM";
  readonly keyId: string;
  readonly nonce: string;
  readonly ciphertext: string;
  readonly authTag: string;
  readonly aadDigest: string;
}

export interface RecoveryEnvelope {
  readonly schema: "soverain/private-recovery@1";
  readonly kdf: "scrypt";
  readonly algorithm: "AES-256-GCM";
  readonly salt: string;
  readonly nonce: string;
  readonly ciphertext: string;
  readonly authTag: string;
}

function checkedKey(material: KeyMaterial): KeyMaterial {
  if (!/^[A-Za-z0-9._-]{1,128}$/.test(material.id)) throw new Error("Private key id is invalid");
  const bytes = Buffer.from(material.bytes);
  if (bytes.length !== 32) throw new Error("Private keys must contain exactly 32 bytes");
  return { id: material.id, bytes };
}

function sha256(bytes: Uint8Array): string {
  return createHash("sha256").update(bytes).digest("hex");
}

function canonical(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonical);
  if (value !== null && typeof value === "object") {
    return Object.fromEntries(
      Object.entries(value as Record<string, unknown>)
        .sort(([left], [right]) => left.localeCompare(right))
        .map(([key, item]) => [key, canonical(item)]),
    );
  }
  return value;
}

export function canonicalJson(value: unknown): string {
  return JSON.stringify(canonical(value));
}

export class InjectedKeyProvider implements KeyProvider {
  readonly #keys = new Map<string, KeyMaterial>();
  #activeId: string;

  constructor(active: KeyMaterial, older: readonly KeyMaterial[] = []) {
    for (const material of [...older, active]) {
      const key = checkedKey(material);
      this.#keys.set(key.id, key);
    }
    this.#activeId = active.id;
  }

  active(): KeyMaterial {
    return this.#keys.get(this.#activeId)!;
  }

  resolve(id: string): KeyMaterial | null {
    return this.#keys.get(id) ?? null;
  }

  all(): readonly KeyMaterial[] {
    return [...this.#keys.values()];
  }

  rotate(): KeyMaterial {
    const key = checkedKey({ id: `k-${Date.now().toString(36)}-${randomBytes(6).toString("hex")}`, bytes: randomBytes(32) });
    this.#keys.set(key.id, key);
    this.#activeId = key.id;
    return key;
  }
}

function securityRead(binary: string, service: string, account: string): string | null {
  const result = spawnSync(binary, ["find-generic-password", "-s", service, "-a", account, "-w"], {
    encoding: "utf8",
    stdio: ["ignore", "pipe", "ignore"],
  });
  return result.status === 0 ? result.stdout.trim() : null;
}

function securityWrite(binary: string, service: string, account: string, secret: string): void {
  const result = spawnSync(binary, ["add-generic-password", "-U", "-s", service, "-a", account, "-w", secret], {
    encoding: "utf8",
    stdio: "ignore",
  });
  if (result.status !== 0) throw new Error(`macOS Keychain refused private key account ${account}`);
}

export class MacOsKeychainProvider implements KeyProvider {
  readonly #service: string;
  readonly #binary: string;

  constructor(service = "dev.soverain.private-store", securityBinary = "/usr/bin/security") {
    if (process.platform !== "darwin") throw new Error("The macOS Keychain provider is available only on macOS");
    this.#service = service;
    this.#binary = securityBinary;
  }

  #ids(): string[] {
    const raw = securityRead(this.#binary, this.#service, "__key_ids__");
    if (raw === null || raw === "") return [];
    const parsed = JSON.parse(Buffer.from(raw, "base64").toString("utf8")) as unknown;
    if (!Array.isArray(parsed) || !parsed.every((item) => typeof item === "string")) throw new Error("Private key index in Keychain is invalid");
    return parsed;
  }

  #remember(id: string): void {
    const ids = [...new Set([...this.#ids(), id])];
    securityWrite(this.#binary, this.#service, "__key_ids__", Buffer.from(JSON.stringify(ids), "utf8").toString("base64"));
  }

  active(): KeyMaterial {
    const activeId = securityRead(this.#binary, this.#service, "__active_key__");
    if (activeId !== null) {
      const found = this.resolve(activeId);
      if (found === null) throw new Error("The active private key is missing from macOS Keychain");
      return found;
    }
    return this.rotate();
  }

  resolve(id: string): KeyMaterial | null {
    if (!/^[A-Za-z0-9._-]{1,128}$/.test(id)) return null;
    const secret = securityRead(this.#binary, this.#service, id);
    if (secret === null) return null;
    return checkedKey({ id, bytes: Buffer.from(secret, "base64") });
  }

  all(): readonly KeyMaterial[] {
    return this.#ids().map((id) => this.resolve(id)).filter((item): item is KeyMaterial => item !== null);
  }

  rotate(): KeyMaterial {
    const key = checkedKey({ id: `k-${Date.now().toString(36)}-${randomBytes(6).toString("hex")}`, bytes: randomBytes(32) });
    securityWrite(this.#binary, this.#service, key.id, Buffer.from(key.bytes).toString("base64"));
    this.#remember(key.id);
    securityWrite(this.#binary, this.#service, "__active_key__", key.id);
    return key;
  }
}

export function sealBytes(provider: KeyProvider, plaintext: Uint8Array, associatedData: Uint8Array): EncryptedEnvelope {
  const key = checkedKey(provider.active());
  const nonce = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key.bytes, nonce);
  cipher.setAAD(associatedData);
  const ciphertext = Buffer.concat([cipher.update(plaintext), cipher.final()]);
  return {
    schema: "soverain/private-envelope@1",
    algorithm: "AES-256-GCM",
    keyId: key.id,
    nonce: nonce.toString("base64"),
    ciphertext: ciphertext.toString("base64"),
    authTag: cipher.getAuthTag().toString("base64"),
    aadDigest: sha256(associatedData),
  };
}

export function openBytes(provider: KeyProvider, envelope: EncryptedEnvelope, associatedData: Uint8Array): Buffer {
  if (envelope.schema !== "soverain/private-envelope@1" || envelope.algorithm !== "AES-256-GCM") throw new Error("Unsupported private envelope");
  if (envelope.aadDigest !== sha256(associatedData)) throw new Error("Private envelope context does not match");
  const key = provider.resolve(envelope.keyId);
  if (key === null) throw new Error(`Private key ${envelope.keyId} is unavailable`);
  const decipher = createDecipheriv("aes-256-gcm", checkedKey(key).bytes, Buffer.from(envelope.nonce, "base64"));
  decipher.setAAD(associatedData);
  decipher.setAuthTag(Buffer.from(envelope.authTag, "base64"));
  return Buffer.concat([decipher.update(Buffer.from(envelope.ciphertext, "base64")), decipher.final()]);
}

export function sealJson(provider: KeyProvider, value: unknown, associatedData: Uint8Array): EncryptedEnvelope {
  return sealBytes(provider, Buffer.from(canonicalJson(value), "utf8"), associatedData);
}

export function openJson<T>(provider: KeyProvider, envelope: EncryptedEnvelope, associatedData: Uint8Array): T {
  return JSON.parse(openBytes(provider, envelope, associatedData).toString("utf8")) as T;
}

export function wrapKeysForRecovery(provider: KeyProvider, passphrase: string): RecoveryEnvelope {
  if ([...passphrase].length < 12) throw new Error("Recovery passphrases must contain at least 12 characters");
  const keys = provider.all();
  const active = provider.active();
  if (!keys.some((key) => key.id === active.id)) throw new Error("The active private key is absent from the keyring");
  const plaintext = Buffer.from(canonicalJson({
    activeKeyId: active.id,
    keys: keys.map((key) => ({ id: key.id, bytes: Buffer.from(key.bytes).toString("base64") })),
  }), "utf8");
  const salt = randomBytes(16);
  const nonce = randomBytes(12);
  const wrappingKey = scryptSync(passphrase, salt, 32);
  const cipher = createCipheriv("aes-256-gcm", wrappingKey, nonce);
  const ciphertext = Buffer.concat([cipher.update(plaintext), cipher.final()]);
  return {
    schema: "soverain/private-recovery@1",
    kdf: "scrypt",
    algorithm: "AES-256-GCM",
    salt: salt.toString("base64"),
    nonce: nonce.toString("base64"),
    ciphertext: ciphertext.toString("base64"),
    authTag: cipher.getAuthTag().toString("base64"),
  };
}

export function recoverKeys(envelope: RecoveryEnvelope, passphrase: string): InjectedKeyProvider {
  if (envelope.schema !== "soverain/private-recovery@1" || envelope.kdf !== "scrypt" || envelope.algorithm !== "AES-256-GCM") {
    throw new Error("Unsupported private recovery envelope");
  }
  const wrappingKey = scryptSync(passphrase, Buffer.from(envelope.salt, "base64"), 32);
  const decipher = createDecipheriv("aes-256-gcm", wrappingKey, Buffer.from(envelope.nonce, "base64"));
  decipher.setAuthTag(Buffer.from(envelope.authTag, "base64"));
  const plaintext = Buffer.concat([decipher.update(Buffer.from(envelope.ciphertext, "base64")), decipher.final()]);
  const parsed = JSON.parse(plaintext.toString("utf8")) as { activeKeyId?: unknown; keys?: unknown };
  if (typeof parsed.activeKeyId !== "string" || !Array.isArray(parsed.keys)) throw new Error("Recovered private keyring is invalid");
  const keys = parsed.keys.map((item) => {
    if (typeof item !== "object" || item === null || typeof (item as { id?: unknown }).id !== "string" || typeof (item as { bytes?: unknown }).bytes !== "string") {
      throw new Error("Recovered private keyring is invalid");
    }
    return checkedKey({ id: (item as { id: string }).id, bytes: Buffer.from((item as { bytes: string }).bytes, "base64") });
  });
  const active = keys.find((key) => key.id === parsed.activeKeyId);
  if (active === undefined) throw new Error("Recovered private keyring has no active key");
  return new InjectedKeyProvider(active, keys.filter((key) => key.id !== active.id));
}

function safeRecordId(id: string): string {
  if (!/^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/.test(id)) throw new Error("Private record id is invalid");
  return id;
}

function atomicWrite(path: string, bytes: Uint8Array): void {
  mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
  const temporary = `${path}.${process.pid}.partial`;
  writeFileSync(temporary, bytes, { mode: 0o600 });
  renameSync(temporary, path);
}

interface LockOwner {
  readonly schema: "soverain/private-lock@1";
  readonly pid: number;
  readonly ownerToken: string;
  readonly createdAt: string;
}

function lockOwner(value: unknown): LockOwner {
  if (typeof value !== "object" || value === null || Array.isArray(value)) throw new Error("Private record lock owner is invalid");
  const owner = value as Record<string, unknown>;
  if (Object.keys(owner).sort().join(",") !== "createdAt,ownerToken,pid,schema" || owner.schema !== "soverain/private-lock@1" ||
    !Number.isSafeInteger(owner.pid) || (owner.pid as number) <= 0 || typeof owner.ownerToken !== "string" || !/^[0-9a-f]{32}$/.test(owner.ownerToken) ||
    typeof owner.createdAt !== "string" || !Number.isFinite(Date.parse(owner.createdAt))) {
    throw new Error("Private record lock owner is invalid");
  }
  return owner as unknown as LockOwner;
}

function readLockOwner(path: string): LockOwner {
  return lockOwner(JSON.parse(readFileSync(path, "utf8")));
}

function ownerIsAlive(owner: LockOwner): boolean {
  try {
    process.kill(owner.pid, 0);
    return true;
  } catch (error) {
    return (error as NodeJS.ErrnoException).code !== "ESRCH";
  }
}

function lockCandidatePath(directory: string, lockId: string, owner: LockOwner): string {
  return join(directory, `${lockId}.${owner.pid}.${owner.ownerToken}.candidate`);
}

function removeIfOwned(path: string, expected: LockOwner): void {
  if (!existsSync(path)) return;
  let found: LockOwner;
  try {
    found = readLockOwner(path);
  } catch {
    return;
  }
  if (found.pid === expected.pid && found.ownerToken === expected.ownerToken) rmSync(path, { force: true });
}

export class EncryptedRecordStore {
  readonly root: string;
  readonly #provider: KeyProvider;

  constructor(root: string, provider: KeyProvider) {
    this.root = resolve(root);
    this.#provider = provider;
    mkdirSync(this.root, { recursive: true, mode: 0o700 });
    chmodSync(this.root, 0o700);
  }

  #path(kind: "records" | "blobs", id: string): string {
    return join(this.root, kind, `${safeRecordId(id)}.private`);
  }

  #aad(kind: "records" | "blobs", id: string): Buffer {
    return Buffer.from(`soverain-private-store\0${kind}\0${safeRecordId(id)}`, "utf8");
  }

  putJson(id: string, value: unknown): void {
    const envelope = sealJson(this.#provider, value, this.#aad("records", id));
    atomicWrite(this.#path("records", id), Buffer.from(`${canonicalJson(envelope)}\n`, "utf8"));
  }

  getJson<T>(id: string): T | null {
    const path = this.#path("records", id);
    if (!existsSync(path)) return null;
    const envelope = JSON.parse(readFileSync(path, "utf8")) as EncryptedEnvelope;
    return openJson<T>(this.#provider, envelope, this.#aad("records", id));
  }

  deleteRecord(id: string): void {
    rmSync(this.#path("records", id), { force: true });
  }

  withExclusiveLock<T>(id: string, operation: () => T): T {
    const lockId = safeRecordId(id);
    const directory = join(this.root, "locks");
    mkdirSync(directory, { recursive: true, mode: 0o700 });
    const path = join(directory, `${lockId}.lock`);
    const owner: LockOwner = {
      schema: "soverain/private-lock@1",
      pid: process.pid,
      ownerToken: randomBytes(16).toString("hex"),
      createdAt: new Date().toISOString(),
    };
    const candidate = lockCandidatePath(directory, lockId, owner);
    writeFileSync(candidate, `${canonicalJson(owner)}\n`, { flag: "wx", mode: 0o600 });
    let acquired = false;
    try {
      for (let attempt = 0; attempt < 4; attempt += 1) {
        try {
          linkSync(candidate, path);
          acquired = true;
          break;
        } catch (error) {
          if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
          let existing: LockOwner;
          try {
            existing = readLockOwner(path);
          } catch {
            throw new Error(`Private record ${lockId} has an invalid lock owner`);
          }
          if (ownerIsAlive(existing)) throw new Error(`Private record ${lockId} is locked by another operation`);
          /** {<A private-record lock is reclaimed only after its exact owner PID is verified absent; the owner token prevents an old cleanup from removing a successor lock. ^invariant ^stale-lock-recovery ^durability>} */
          removeIfOwned(path, existing);
          removeIfOwned(lockCandidatePath(directory, lockId, existing), existing);
        }
      }
      if (!acquired) throw new Error(`Private record ${lockId} lock recovery did not converge`);
      rmSync(candidate, { force: true });
      return operation();
    } finally {
      if (acquired) removeIfOwned(path, owner);
      rmSync(candidate, { force: true });
    }
  }

  putBlob(id: string, bytes: Uint8Array): void {
    const envelope = sealBytes(this.#provider, bytes, this.#aad("blobs", id));
    atomicWrite(this.#path("blobs", id), Buffer.from(`${canonicalJson(envelope)}\n`, "utf8"));
  }

  getBlob(id: string): Buffer | null {
    const path = this.#path("blobs", id);
    if (!existsSync(path)) return null;
    const envelope = JSON.parse(readFileSync(path, "utf8")) as EncryptedEnvelope;
    return openBytes(this.#provider, envelope, this.#aad("blobs", id));
  }

  rotate(): KeyMaterial {
    const records = this.#entries("records").map((id) => ({ id, value: this.getJson<unknown>(id) }));
    const blobs = this.#entries("blobs").map((id) => ({ id, value: this.getBlob(id) }));
    const key = this.#provider.rotate();
    for (const record of records) this.putJson(record.id, record.value);
    for (const blob of blobs) if (blob.value !== null) this.putBlob(blob.id, blob.value);
    return key;
  }

  #entries(kind: "records" | "blobs"): string[] {
    const directory = join(this.root, kind);
    if (!existsSync(directory)) return [];
    return readdirSync(directory).filter((name) => name.endsWith(".private")).map((name) => name.slice(0, -8)).sort();
  }

  backupEncrypted(destination: string, passphrase: string): void {
    if (existsSync(destination)) throw new Error("Private backup destination already exists");
    cpSync(this.root, destination, { recursive: true, force: false });
    atomicWrite(join(destination, "recovery.private"), Buffer.from(`${canonicalJson(wrapKeysForRecovery(this.#provider, passphrase))}\n`, "utf8"));
  }

  purge(): void {
    rmSync(this.root, { recursive: true, force: true });
  }
}
