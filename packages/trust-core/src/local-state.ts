import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import { mkdir, realpath, rename, open, lstat, unlink } from "node:fs/promises";
import { constants, openSync, writeSync, fsyncSync, closeSync, realpathSync, fstatSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { canonicalJson, identifier, TrustError } from "./validation.js";

/** {<The native host supplies an OS-keystore-protected key. Cached source, catalog paths, private grants, and replay state are authenticated ciphertext. This store never invents a fallback plaintext key. ^contract ^local-storage>} */
export class EncryptedLocalState {
  #key: Buffer;
  #validatedRoot: string | null = null;
  constructor(private readonly directory: string, key: Uint8Array) {
    if (key.byteLength !== 32) throw new TrustError("TRUST_STORAGE_KEY_INVALID");
    this.#key = Buffer.from(key);
  }
  async #root(): Promise<string> {
    const resolved = resolve(this.directory);
    const missing: string[] = []; let ancestor = resolved;
    for (;;) { try { if (await realpath(ancestor) !== ancestor || !(await lstat(ancestor)).isDirectory()) throw new TrustError("TRUST_STORAGE_SYMLINK"); break; } catch (error) { if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error; missing.push(ancestor); ancestor = dirname(ancestor); } }
    for (const directory of missing.reverse()) { if (await realpath(dirname(directory)) !== dirname(directory)) throw new TrustError("TRUST_STORAGE_SYMLINK"); await mkdir(directory, { mode: 0o700 }); }
    if ((await lstat(resolved)).isSymbolicLink() || await realpath(resolved) !== resolved) throw new TrustError("TRUST_STORAGE_SYMLINK");
    this.#validatedRoot = resolved; return resolved;
  }
  async read<T>(name: string): Promise<T | null> {
    const root = await this.#root(), id = identifier(name);
    let data: Buffer;
    try { const file = join(root, `${id}.sealed`), handle = await open(file, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK); try { if (!(await handle.stat()).isFile() || await realpath(file) !== file) throw new TrustError("TRUST_STORAGE_SYMLINK"); data = await handle.readFile(); } finally { await handle.close(); } }
    catch (error) { if ((error as NodeJS.ErrnoException).code === "ENOENT") return null; throw error; }
    if (data.byteLength < 28) throw new TrustError("TRUST_STORAGE_CORRUPT");
    const cipher = createDecipheriv("aes-256-gcm", this.#key, data.subarray(0, 12)); cipher.setAAD(Buffer.from(`trust-local-state@1:${id}`)); cipher.setAuthTag(data.subarray(12, 28));
    return JSON.parse(Buffer.concat([cipher.update(data.subarray(28)), cipher.final()]).toString("utf8")) as T;
  }
  async write(name: string, value: unknown): Promise<void> {
    const root = await this.#root(), id = identifier(name), iv = randomBytes(12), cipher = createCipheriv("aes-256-gcm", this.#key, iv);
    cipher.setAAD(Buffer.from(`trust-local-state@1:${id}`));
    const body = Buffer.concat([cipher.update(canonicalJson(value)), cipher.final()]);
    const temporary = join(root, `${id}.${randomBytes(16).toString("hex")}.pending`);
    const file = await open(temporary, "wx", 0o600);
    try {
      try { await file.writeFile(Buffer.concat([iv, cipher.getAuthTag(), body])); await file.sync(); } finally { await file.close(); }
      if (await realpath(root) !== root) throw new TrustError("TRUST_STORAGE_SYMLINK");
      await rename(temporary, join(root, `${id}.sealed`));
      const directory = await open(root, constants.O_RDONLY); try { await directory.sync(); } finally { await directory.close(); }
    } finally { await unlink(temporary).catch(error => { if (error.code !== "ENOENT") throw error; }); }
  }
  /** {<A broker audit append reaches stable encrypted storage before the synchronous release gate returns. Failed writes fail the release; a later bulk snapshot is not audit durability. ^invariant ^durable-audit>} */
  appendAudit(record: unknown): void {
    const root = this.#validatedRoot; if (!root || realpathSync(root) !== root) throw new TrustError("TRUST_STORAGE_UNINITIALIZED");
    const iv = randomBytes(12), cipher = createCipheriv("aes-256-gcm", this.#key, iv); cipher.setAAD(Buffer.from("trust-audit@1"));
    const body = Buffer.concat([cipher.update(canonicalJson(record)), cipher.final()]);
    const line = Buffer.from(Buffer.concat([iv, cipher.getAuthTag(), body]).toString("base64") + "\n");
    const fd = openSync(join(root, "audit.sealed-log"), constants.O_WRONLY | constants.O_CREAT | constants.O_APPEND | constants.O_NOFOLLOW | constants.O_NONBLOCK, 0o600);
    try {
      if (!fstatSync(fd).isFile()) throw new TrustError("TRUST_STORAGE_FILE_REQUIRED");
      let offset = 0;
      while (offset < line.length) { const count = writeSync(fd, line, offset, line.length - offset); if (count <= 0) throw new TrustError("TRUST_STORAGE_WRITE_FAILED"); offset += count; }
      fsyncSync(fd);
      const directory = openSync(root, constants.O_RDONLY | constants.O_NOFOLLOW); try { fsyncSync(directory); } finally { closeSync(directory); }
    } finally { closeSync(fd); }
  }
  close(): void { this.#key.fill(0); }
}
