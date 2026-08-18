import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";
import {
  chmodSync,
  closeSync,
  constants,
  existsSync,
  fchmodSync,
  fsyncSync,
  lstatSync,
  mkdirSync,
  openSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  unlinkSync,
  writeSync,
} from "node:fs";
import type { Stats } from "node:fs";
import { dirname, isAbsolute, join, posix, resolve, sep } from "node:path";

const HEX_64 = /^[0-9a-f]{64}$/u;
const ID = /^[a-zA-Z0-9][a-zA-Z0-9._:-]{0,127}$/u;
const MAX_FILE_BYTES = 16 * 1024 * 1024;
const MAX_STATE_BYTES = 128 * 1024 * 1024;
const MAX_FILES = 4096;
const SUFFIX = ".rencp";

interface StateFile {
  readonly path: string;
  readonly mode: 0o600 | 0o700;
  readonly contentSha256: string;
  readonly contentBase64: string;
}

interface CheckpointPayload {
  readonly schemaVersion: "renown/identity-state@1";
  readonly checkpointId: string;
  readonly createdAt: string;
  readonly sessionId: string;
  readonly scopeRevision: string;
  readonly dependencies: readonly string[];
  readonly files: readonly StateFile[];
}

export interface CheckpointHeader {
  readonly schemaVersion: "renown/identity-checkpoint@1";
  readonly checkpointId: string;
  readonly createdAt: string;
  readonly sessionId: string;
  readonly scopeRevision: string;
  readonly dependencies: readonly string[];
  readonly fileCount: number;
  readonly plaintextBytes: number;
  readonly nonce: string;
}

interface CheckpointEnvelope {
  readonly header: CheckpointHeader;
  readonly ciphertext: string;
  readonly authTag: string;
}

export interface CreateCheckpointInput {
  readonly identityRoot: string;
  /** Exact and complete relative regular-file inventory for the identity root. */
  readonly paths: readonly string[];
  readonly dependencies: readonly string[];
  readonly createdAt: string;
  readonly sessionId: string;
  readonly scopeRevision: string;
}

export interface CheckpointSummary {
  readonly checkpointId: string;
  readonly createdAt: string;
  readonly sessionId: string;
  readonly scopeRevision: string;
  readonly dependencies: readonly string[];
  readonly fileCount: number;
}

export interface RevocationProof {
  readonly schemaVersion: "renown/revocation-proof@1";
  readonly sessionId: string;
  readonly enforcement: "native";
  readonly cgroupEmpty: true;
  readonly auditResultHash: string;
}

export interface RestoreReport {
  readonly schemaVersion: "renown/identity-restore@1";
  readonly restored: CheckpointSummary | null;
  readonly destroyedCheckpointIds: readonly string[];
}

export class CheckpointError extends Error {
  readonly code: "RC001" | "RC002" | "RC003" | "RC004";

  constructor(code: CheckpointError["code"], message: string, options?: ErrorOptions) {
    super(message, options);
    this.name = "CheckpointError";
    this.code = code;
  }
}

function canonicalJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(",")}]`;
  if (value !== null && typeof value === "object") {
    return `{${Object.entries(value as Record<string, unknown>)
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([key, entry]) => `${JSON.stringify(key)}:${canonicalJson(entry)}`)
      .join(",")}}`;
  }
  const encoded = JSON.stringify(value);
  if (encoded === undefined) throw new CheckpointError("RC001", "checkpoint values cannot contain undefined");
  return encoded;
}

function sha256(value: string | Buffer): string {
  return createHash("sha256").update(value).digest("hex");
}

function exactKeys(value: Readonly<Record<string, unknown>>, expected: readonly string[]): boolean {
  const actual = Object.keys(value).sort();
  const wanted = [...expected].sort();
  return actual.length === wanted.length && actual.every((key, index) => key === wanted[index]);
}

function canonicalTimestamp(value: unknown): value is string {
  if (typeof value !== "string" || value.length > 40) return false;
  const parsed = Date.parse(value);
  return Number.isFinite(parsed) && new Date(parsed).toISOString() === value;
}

function validPath(value: unknown): value is string {
  return typeof value === "string" && value !== "" && value.length <= 4096
    && !/[\\\0\r\n]/u.test(value) && !posix.isAbsolute(value) && posix.normalize(value) === value
    && value.split("/").every((part) => part !== "" && part !== "." && part !== "..");
}

function owned(info: Stats): boolean {
  return typeof process.getuid !== "function" || info.uid === process.getuid();
}

function ensureOwnedDirectory(path: string): void {
  mkdirSync(path, { recursive: true, mode: 0o700 });
  const info = lstatSync(path);
  if (!info.isDirectory() || info.isSymbolicLink() || (info.mode & 0o077) !== 0 || !owned(info)) {
    throw new CheckpointError("RC002", `checkpoint directory is not owner-controlled: ${path}`);
  }
}

function fsyncDirectory(path: string): void {
  let fd: number | null = null;
  try {
    fd = openSync(path, constants.O_RDONLY | constants.O_DIRECTORY | constants.O_NOFOLLOW);
    fsyncSync(fd);
  } catch (cause) {
    if (process.platform === "linux") throw new CheckpointError("RC002", `cannot fsync directory ${path}`, { cause });
  } finally {
    if (fd !== null) closeSync(fd);
  }
}

function writeExclusive(path: string, bytes: Buffer): void {
  const fd = openSync(path, constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL | constants.O_NOFOLLOW, 0o600);
  try {
    fchmodSync(fd, 0o600);
    let offset = 0;
    while (offset < bytes.length) {
      const count = writeSync(fd, bytes, offset, bytes.length - offset);
      if (count <= 0) throw new CheckpointError("RC002", "checkpoint write made no forward progress");
      offset += count;
    }
    fsyncSync(fd);
  } finally {
    closeSync(fd);
  }
}

function enumerate(root: string, relativePath = "", out: string[] = []): readonly string[] {
  const absolute = relativePath === "" ? root : join(root, ...relativePath.split("/"));
  for (const name of readdirSync(absolute).sort()) {
    const child = relativePath === "" ? name : `${relativePath}/${name}`;
    if (!validPath(child)) throw new CheckpointError("RC001", "identity state contains a non-portable path");
    const info = lstatSync(join(root, ...child.split("/")));
    if (info.isSymbolicLink()) throw new CheckpointError("RC002", `identity state contains a symlink: ${child}`);
    if (info.isDirectory()) enumerate(root, child, out);
    else if (info.isFile()) out.push(child);
    else throw new CheckpointError("RC002", `identity state contains a non-regular entry: ${child}`);
    if (out.length > MAX_FILES) throw new CheckpointError("RC002", "identity state exceeds the file-count limit");
  }
  return out;
}

function readState(input: CreateCheckpointInput): readonly StateFile[] {
  if (!isAbsolute(input.identityRoot) || !existsSync(input.identityRoot)) throw new CheckpointError("RC001", "identity root must be an existing absolute directory");
  const rootInfo = lstatSync(input.identityRoot);
  if (!rootInfo.isDirectory() || rootInfo.isSymbolicLink() || !owned(rootInfo)) throw new CheckpointError("RC002", "identity root must be an owned real directory");
  const requested = [...input.paths];
  if (requested.length > MAX_FILES || requested.some((path) => !validPath(path)) || new Set(requested).size !== requested.length) {
    throw new CheckpointError("RC001", "checkpoint paths must be unique exact relative paths");
  }
  requested.sort();
  const actual = [...enumerate(input.identityRoot)].sort();
  if (canonicalJson(actual) !== canonicalJson(requested)) throw new CheckpointError("RC002", "checkpoint paths must enumerate the complete identity state");
  let total = 0;
  return Object.freeze(requested.map((path) => {
    const absolute = join(input.identityRoot, ...path.split("/"));
    const info = lstatSync(absolute);
    if (!info.isFile() || info.isSymbolicLink() || info.size > MAX_FILE_BYTES || !owned(info)) throw new CheckpointError("RC002", `identity file is ineligible: ${path}`);
    const content = readFileSync(absolute);
    total += content.length;
    if (total > MAX_STATE_BYTES) throw new CheckpointError("RC002", "identity state exceeds the total size limit");
    return Object.freeze({
      path,
      mode: ((info.mode & 0o100) === 0 ? 0o600 : 0o700) as 0o600 | 0o700,
      contentSha256: sha256(content),
      contentBase64: content.toString("base64"),
    });
  }));
}

const HEADER_KEYS = ["schemaVersion", "checkpointId", "createdAt", "sessionId", "scopeRevision", "dependencies", "fileCount", "plaintextBytes", "nonce"] as const;

function validHeader(value: unknown): value is CheckpointHeader {
  if (value === null || typeof value !== "object" || Array.isArray(value)) return false;
  const node = value as Readonly<Record<string, unknown>>;
  const dependencies = node["dependencies"];
  return exactKeys(node, HEADER_KEYS)
    && node["schemaVersion"] === "renown/identity-checkpoint@1"
    && typeof node["checkpointId"] === "string" && HEX_64.test(node["checkpointId"])
    && canonicalTimestamp(node["createdAt"])
    && typeof node["sessionId"] === "string" && ID.test(node["sessionId"])
    && typeof node["scopeRevision"] === "string" && ID.test(node["scopeRevision"])
    && Array.isArray(dependencies) && dependencies.length <= 4096
    && dependencies.every((item) => typeof item === "string" && HEX_64.test(item))
    && dependencies.every((item, index) => index === 0 || dependencies[index - 1]! < item)
    && Number.isSafeInteger(node["fileCount"]) && (node["fileCount"] as number) >= 0 && (node["fileCount"] as number) <= MAX_FILES
    && Number.isSafeInteger(node["plaintextBytes"]) && (node["plaintextBytes"] as number) >= 0 && (node["plaintextBytes"] as number) <= MAX_STATE_BYTES * 2
    && typeof node["nonce"] === "string" && /^[A-Za-z0-9+/]{16}$/u.test(node["nonce"]);
}

function canonicalBase64(value: unknown): value is string {
  if (typeof value !== "string" || !/^[A-Za-z0-9+/]*={0,2}$/u.test(value)) return false;
  return Buffer.from(value, "base64").toString("base64") === value;
}

function parseEnvelope(bytes: Buffer): CheckpointEnvelope {
  let value: unknown;
  try { value = JSON.parse(bytes.toString("utf8")) as unknown; } catch (cause) { throw new CheckpointError("RC003", "checkpoint envelope is malformed", { cause }); }
  if (value === null || typeof value !== "object" || Array.isArray(value)) throw new CheckpointError("RC003", "checkpoint envelope is not an object");
  const node = value as Readonly<Record<string, unknown>>;
  if (!exactKeys(node, ["authTag", "ciphertext", "header"]) || !validHeader(node["header"])
    || !canonicalBase64(node["ciphertext"]) || !canonicalBase64(node["authTag"])
    || Buffer.from(node["authTag"], "base64").length !== 16) {
    throw new CheckpointError("RC003", "checkpoint envelope has an invalid shape");
  }
  return value as CheckpointEnvelope;
}

function summary(header: CheckpointHeader): CheckpointSummary {
  return Object.freeze({
    checkpointId: header.checkpointId,
    createdAt: header.createdAt,
    sessionId: header.sessionId,
    scopeRevision: header.scopeRevision,
    dependencies: Object.freeze([...header.dependencies]),
    fileCount: header.fileCount,
  });
}

function validCreateInput(input: unknown): input is CreateCheckpointInput {
  if (input === null || typeof input !== "object" || Array.isArray(input)) return false;
  const node = input as Readonly<Record<string, unknown>>;
  return exactKeys(node, ["identityRoot", "paths", "dependencies", "createdAt", "sessionId", "scopeRevision"])
    && typeof node["identityRoot"] === "string" && Array.isArray(node["paths"])
    && Array.isArray(node["dependencies"]) && canonicalTimestamp(node["createdAt"])
    && typeof node["sessionId"] === "string" && ID.test(node["sessionId"])
    && typeof node["scopeRevision"] === "string" && ID.test(node["scopeRevision"]);
}

export class CheckpointStore {
  readonly #root: string;
  readonly #key: Buffer;

  constructor(options: { readonly root: string; readonly key: Buffer }) {
    if (!isAbsolute(options.root) || options.key.length !== 32) throw new CheckpointError("RC001", "checkpoint store needs an absolute root and a 32-byte key");
    this.#root = resolve(options.root);
    this.#key = Buffer.from(options.key);
    ensureOwnedDirectory(this.#root);
  }

  create(input: CreateCheckpointInput): CheckpointSummary {
    if (!validCreateInput(input) || input.dependencies.some((value) => typeof value !== "string" || !HEX_64.test(value))) {
      throw new CheckpointError("RC001", "invalid checkpoint request");
    }
    const dependencies = [...new Set(input.dependencies)].sort();
    if (dependencies.length !== input.dependencies.length) throw new CheckpointError("RC001", "checkpoint dependencies must be unique");
    const files = readState(input);
    const confirmedFiles = readState(input);
    if (canonicalJson(files) !== canonicalJson(confirmedFiles)) {
      throw new CheckpointError("RC002", "identity state changed while the checkpoint was being captured");
    }
    const identity = {
      createdAt: input.createdAt,
      sessionId: input.sessionId,
      scopeRevision: input.scopeRevision,
      dependencies,
      files: files.map(({ path, mode, contentSha256 }) => ({ path, mode, contentSha256 })),
    };
    const checkpointId = sha256(canonicalJson(identity));
    const payload: CheckpointPayload = {
      schemaVersion: "renown/identity-state@1",
      checkpointId,
      createdAt: input.createdAt,
      sessionId: input.sessionId,
      scopeRevision: input.scopeRevision,
      dependencies: Object.freeze(dependencies),
      files,
    };
    const plaintext = Buffer.from(canonicalJson(payload), "utf8");
    const nonce = randomBytes(12);
    const header: CheckpointHeader = Object.freeze({
      schemaVersion: "renown/identity-checkpoint@1",
      checkpointId,
      createdAt: input.createdAt,
      sessionId: input.sessionId,
      scopeRevision: input.scopeRevision,
      dependencies: Object.freeze(dependencies),
      fileCount: files.length,
      plaintextBytes: plaintext.length,
      nonce: nonce.toString("base64"),
    });
    const cipher = createCipheriv("aes-256-gcm", this.#key, nonce);
    cipher.setAAD(Buffer.from(canonicalJson(header), "utf8"));
    const ciphertext = Buffer.concat([cipher.update(plaintext), cipher.final()]);
    const envelope: CheckpointEnvelope = { header, ciphertext: ciphertext.toString("base64"), authTag: cipher.getAuthTag().toString("base64") };
    const finalPath = join(this.#root, `${checkpointId}${SUFFIX}`);
    if (!existsSync(finalPath)) {
      const temporary = join(this.#root, `.${checkpointId}.${randomBytes(8).toString("hex")}.tmp`);
      try {
        writeExclusive(temporary, Buffer.from(`${canonicalJson(envelope)}\n`, "utf8"));
        renameSync(temporary, finalPath);
        fsyncDirectory(this.#root);
      } finally {
        if (existsSync(temporary)) unlinkSync(temporary);
      }
    } else if (this.#decrypt(finalPath).checkpointId !== checkpointId) {
      throw new CheckpointError("RC003", "content-addressed checkpoint collision");
    }
    return summary(header);
  }

  list(): readonly CheckpointSummary[] {
    const entries: CheckpointSummary[] = [];
    for (const name of readdirSync(this.#root).sort()) {
      if (!name.endsWith(SUFFIX)) continue;
      if (!HEX_64.test(name.slice(0, -SUFFIX.length))) throw new CheckpointError("RC003", `invalid checkpoint filename: ${name}`);
      const payload = this.#decrypt(join(this.#root, name));
      if (name !== `${payload.checkpointId}${SUFFIX}`) throw new CheckpointError("RC003", "checkpoint filename does not match its content address");
      entries.push(summary(this.#header(join(this.#root, name))));
    }
    return Object.freeze(entries.sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.checkpointId.localeCompare(b.checkpointId)));
  }

  restoreNewestCompatible(options: { readonly identityRoot: string; readonly authorizedDependencies: ReadonlySet<string>; readonly revocation: RevocationProof }): RestoreReport {
    const proof = options.revocation;
    if (proof === null || typeof proof !== "object" || proof.schemaVersion !== "renown/revocation-proof@1"
      || !ID.test(proof.sessionId) || proof.enforcement !== "native" || proof.cgroupEmpty !== true || !HEX_64.test(proof.auditResultHash)) {
      throw new CheckpointError("RC004", "a native, fully reaped, audited revocation proof is required before restore");
    }
    if (!isAbsolute(options.identityRoot)) throw new CheckpointError("RC001", "identity restore root must be absolute");
    for (const dependency of options.authorizedDependencies) if (!HEX_64.test(dependency)) throw new CheckpointError("RC001", "authorized dependency set contains an invalid digest");
    const all = this.list();
    const compatible = all.filter((entry) => entry.sessionId === proof.sessionId && entry.dependencies.every((digest) => options.authorizedDependencies.has(digest)));
    const selected = compatible.at(-1) ?? null;
    if (selected !== null) this.#restore(options.identityRoot, this.#decrypt(join(this.#root, `${selected.checkpointId}${SUFFIX}`)));
    const destroyed: string[] = [];
    for (const entry of all) {
      if (entry.sessionId !== proof.sessionId || entry.checkpointId === selected?.checkpointId) continue;
      if (entry.dependencies.every((digest) => options.authorizedDependencies.has(digest))) continue;
      unlinkSync(join(this.#root, `${entry.checkpointId}${SUFFIX}`));
      destroyed.push(entry.checkpointId);
    }
    if (destroyed.length > 0) fsyncDirectory(this.#root);
    return Object.freeze({ schemaVersion: "renown/identity-restore@1", restored: selected, destroyedCheckpointIds: Object.freeze(destroyed.sort()) });
  }

  #header(path: string): CheckpointHeader {
    return parseEnvelope(this.#readCiphertext(path)).header;
  }

  #readCiphertext(path: string): Buffer {
    const info = lstatSync(path);
    if (!info.isFile() || info.isSymbolicLink() || (info.mode & 0o077) !== 0 || !owned(info) || info.size > MAX_STATE_BYTES * 3) {
      throw new CheckpointError("RC003", "checkpoint ciphertext is not an owner-only bounded regular file");
    }
    return readFileSync(path);
  }

  #decrypt(path: string): CheckpointPayload {
    const envelope = parseEnvelope(this.#readCiphertext(path));
    try {
      const decipher = createDecipheriv("aes-256-gcm", this.#key, Buffer.from(envelope.header.nonce, "base64"));
      decipher.setAAD(Buffer.from(canonicalJson(envelope.header), "utf8"));
      decipher.setAuthTag(Buffer.from(envelope.authTag, "base64"));
      const plaintext = Buffer.concat([decipher.update(Buffer.from(envelope.ciphertext, "base64")), decipher.final()]);
      if (plaintext.length !== envelope.header.plaintextBytes) throw new CheckpointError("RC003", "checkpoint plaintext size does not match its header");
      const value = JSON.parse(plaintext.toString("utf8")) as unknown;
      if (value === null || typeof value !== "object" || Array.isArray(value)) throw new CheckpointError("RC003", "checkpoint plaintext is not an object");
      const payload = value as CheckpointPayload;
      if (!exactKeys(value as Readonly<Record<string, unknown>>, ["schemaVersion", "checkpointId", "createdAt", "sessionId", "scopeRevision", "dependencies", "files"])
        || payload.schemaVersion !== "renown/identity-state@1" || payload.checkpointId !== envelope.header.checkpointId
        || payload.createdAt !== envelope.header.createdAt || payload.sessionId !== envelope.header.sessionId
        || payload.scopeRevision !== envelope.header.scopeRevision || !Array.isArray(payload.dependencies) || !Array.isArray(payload.files)
        || payload.files.length !== envelope.header.fileCount || canonicalJson(payload.dependencies) !== canonicalJson(envelope.header.dependencies)) {
        throw new CheckpointError("RC003", "checkpoint plaintext does not match its authenticated header");
      }
      const identityFiles: { path: string; mode: number; contentSha256: string }[] = [];
      let total = 0;
      let prior = "";
      for (const file of payload.files) {
        if (file === null || typeof file !== "object" || Array.isArray(file)
          || !exactKeys(file as unknown as Readonly<Record<string, unknown>>, ["path", "mode", "contentSha256", "contentBase64"])
          || !validPath(file.path) || file.path <= prior || (file.mode !== 0o600 && file.mode !== 0o700)
          || !HEX_64.test(file.contentSha256) || !canonicalBase64(file.contentBase64)) throw new CheckpointError("RC003", "checkpoint contains invalid file metadata");
        const content = Buffer.from(file.contentBase64, "base64");
        total += content.length;
        if (content.length > MAX_FILE_BYTES || total > MAX_STATE_BYTES || sha256(content) !== file.contentSha256) throw new CheckpointError("RC003", "checkpoint contains invalid file content");
        identityFiles.push({ path: file.path, mode: file.mode, contentSha256: file.contentSha256 });
        prior = file.path;
      }
      const identity = { createdAt: payload.createdAt, sessionId: payload.sessionId, scopeRevision: payload.scopeRevision, dependencies: payload.dependencies, files: identityFiles };
      if (sha256(canonicalJson(identity)) !== payload.checkpointId) throw new CheckpointError("RC003", "checkpoint content address is invalid");
      return payload;
    } catch (cause) {
      if (cause instanceof CheckpointError) throw cause;
      throw new CheckpointError("RC003", "checkpoint authentication or decryption failed", { cause });
    }
  }

  #restore(identityRoot: string, payload: CheckpointPayload): void {
    const root = resolve(identityRoot);
    if (root === this.#root || root.startsWith(`${this.#root}${sep}`) || this.#root.startsWith(`${root}${sep}`)) throw new CheckpointError("RC004", "identity state and checkpoint storage must not overlap");
    const parent = dirname(root);
    ensureOwnedDirectory(parent);
    if (existsSync(root)) {
      const existing = lstatSync(root);
      if (!existing.isDirectory() || existing.isSymbolicLink() || !owned(existing)) throw new CheckpointError("RC004", "identity restore target must be an owned real directory");
    }
    const nonce = randomBytes(8).toString("hex");
    const temporary = join(parent, `.renown-restore-${nonce}`);
    const backup = join(parent, `.renown-backup-${nonce}`);
    mkdirSync(temporary, { mode: 0o700 });
    try {
      const directories = new Set<string>([temporary]);
      for (const file of payload.files) {
        const destination = join(temporary, ...file.path.split("/"));
        ensureOwnedDirectory(dirname(destination));
        directories.add(dirname(destination));
        writeExclusive(destination, Buffer.from(file.contentBase64, "base64"));
        chmodSync(destination, file.mode);
      }
      for (const directory of [...directories].sort((a, b) => b.length - a.length)) fsyncDirectory(directory);
      if (existsSync(root)) renameSync(root, backup);
      try {
        renameSync(temporary, root);
        fsyncDirectory(parent);
      } catch (cause) {
        if (!existsSync(root) && existsSync(backup)) renameSync(backup, root);
        throw cause;
      }
      if (existsSync(backup)) rmSync(backup, { recursive: true, force: false });
      fsyncDirectory(parent);
    } catch (cause) {
      if (existsSync(temporary)) rmSync(temporary, { recursive: true, force: true });
      throw cause instanceof CheckpointError ? cause : new CheckpointError("RC004", "identity restore failed", { cause });
    }
  }
}
