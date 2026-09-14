import { constants, createReadStream } from "node:fs";
import { open, realpath, lstat, mkdir, link, unlink, rename, rm, type FileHandle } from "node:fs/promises";
import { basename, dirname, isAbsolute, join, resolve, sep } from "node:path";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { canonical, demand, digest, hash, identifier } from "./protocol-codec.js";
import { protectSecret, unprotectSecret } from "./protocol-identity.js";
import { decryptLocal, encryptLocal, localEncryptWriter, type ByteStream } from "./protocol-stream.js";
import type { ReleaseFile } from "./protocol-release.js";

export async function noSymlinks(path: string): Promise<string> {
  const absolute = resolve(path); let current = isAbsolute(absolute) ? sep : "";
  for (const part of absolute.split(sep).filter(Boolean)) { current = join(current, part); const stat = await lstat(current); demand(!stat.isSymbolicLink(), "TRUST_SYMLINK"); }
  demand(await realpath(absolute) === absolute, "TRUST_REALPATH"); return absolute;
}
export async function privateDirectory(path: string): Promise<string> {
  const absolute = resolve(path);
  try { await noSymlinks(absolute); }
  catch (error) { if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error; await noSymlinks(dirname(absolute)); await mkdir(absolute, { mode: 0o700 }); }
  const stats = await lstat(absolute); demand(stats.isDirectory() && !stats.isSymbolicLink() && (stats.mode & 0o077) === 0, "TRUST_PRIVATE_DIRECTORY");
  demand(process.getuid === undefined || stats.uid === process.getuid(), "TRUST_DIRECTORY_OWNER"); return absolute;
}
export async function openSelectedFile(path: string, approved: readonly string[]): Promise<FileHandle> {
  const absolute = resolve(path); demand(approved.includes(absolute), "TRUST_FILE_NOT_APPROVED"); await noSymlinks(absolute);
  const before = await lstat(absolute); demand(before.isFile(), "TRUST_REGULAR_FILE");
  const file = await open(absolute, constants.O_RDONLY | constants.O_NOFOLLOW);
  try { const after = await file.stat(); demand(after.isFile() && after.ino === before.ino && after.dev === before.dev && await realpath(absolute) === absolute, "TRUST_FILE_RACE"); return file; }
  catch (error) { await file.close(); throw error; }
}
export async function* fileBytes(file: FileHandle): AsyncGenerator<Buffer> {
  try { const buffer = Buffer.alloc(1024 * 1024); let position = 0; while (true) { const read = await file.read(buffer, 0, buffer.length, position); if (!read.bytesRead) return; position += read.bytesRead; yield Buffer.from(buffer.subarray(0, read.bytesRead)); } }
  finally { await file.close(); }
}
export async function exclusiveWrite(path: string, bytes: Uint8Array | string): Promise<void> {
  await noSymlinks(dirname(resolve(path))); const file = await open(path, constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL | constants.O_NOFOLLOW, 0o600);
  try { await file.writeFile(bytes); await file.sync(); } finally { await file.close(); }
}
export async function writeNewStream(path: string, source: ByteStream): Promise<void> {
  await noSymlinks(dirname(resolve(path))); const pending = join(dirname(resolve(path)), `.trust-${randomUUID()}.pending`);
  const file = await open(pending, constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL | constants.O_NOFOLLOW, 0o600);
  try { for await (const chunk of source) await file.writeFile(chunk); await file.sync(); await file.close(); await link(pending, path); }
  finally { await file.close(); await unlink(pending); }
}
export interface StoredBlobWriter { write(bytes: Uint8Array): Promise<void>; finish(expected: ReleaseFile): Promise<void>; abort(): Promise<void>; readonly path: string; }
/** {<The store owns a private directory and encrypts both metadata and blobs. Staging uses copied bytes, never source hardlinks. Digest filenames are internal identifiers; supplied display filenames never select an output path. ^contract ^encrypted-storage ^atomic-receive>} */
export class TrustStore {
  private constructor(readonly root: string, private readonly key: Uint8Array, private readonly password: string) {}
  static async open(root: string, key: Uint8Array): Promise<TrustStore> {
    demand(key.length === 32, "TRUST_STORE_KEY"); const directory = await privateDirectory(root);
    for (const name of ["blobs", "records", "incoming"]) await privateDirectory(join(directory, name));
    return new TrustStore(directory, new Uint8Array(key), Buffer.from(key).toString("hex"));
  }
  close(): void { this.key.fill(0); }
  async lock<T>(operation: () => Promise<T>): Promise<T> {
    const path = join(this.root, ".operation-lock");
    let file: FileHandle; try { file = await open(path, constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL | constants.O_NOFOLLOW, 0o600); } catch (error) { if ((error as NodeJS.ErrnoException).code === "EEXIST") throw new Error("TRUST_STORE_BUSY"); throw error; }
    try { return await operation(); } finally { await file.close(); await unlink(path); }
  }
  async read(name: string): Promise<unknown | null> {
    identifier(name); const path = join(this.root, "records", `${name}.json`);
    try { const file = await openSelectedFile(path, [path]); try { const stats = await file.stat(); demand(stats.size <= 1_048_576, "TRUST_CONTROL_LIMIT"); return unprotectSecret(await file.readFile("utf8"), this.password, `trust-record:${name}`); } finally { await file.close(); } }
    catch (error) { if ((error as NodeJS.ErrnoException).code === "ENOENT") return null; throw error; }
  }
  async write(name: string, value: unknown): Promise<void> {
    identifier(name); const directory = join(this.root, "records"); await noSymlinks(directory);
    const temp = join(directory, `${randomUUID()}.pending`), path = join(directory, `${name}.json`);
    await exclusiveWrite(temp, protectSecret(value, this.password, `trust-record:${name}`));
    try { try { const stats = await lstat(path); demand(stats.isFile() && !stats.isSymbolicLink(), "TRUST_STORE_PATH"); } catch (error) { if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error; } await rename(temp, path); const dir = await open(directory, constants.O_RDONLY); try { await dir.sync(); } finally { await dir.close(); } }
    finally { await rm(temp, { force: true }); }
  }
  async writer(): Promise<StoredBlobWriter> {
    const path = join(this.root, "incoming", `${randomUUID()}.blob`); await noSymlinks(dirname(path));
    const file = await open(path, constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL | constants.O_NOFOLLOW, 0o600), digestState = createHash("sha256"); let size = 0, closed = false;
    const encrypted = await localEncryptWriter(this.key, async bytes => { await file.writeFile(bytes); });
    return { path,
      async write(bytes) { demand(!closed, "TRUST_WRITER_CLOSED"); size += bytes.length; digestState.update(bytes); await encrypted.push(bytes); },
      async finish(expected) { demand(!closed, "TRUST_WRITER_CLOSED"); demand(size === expected.size && digestState.digest("hex") === expected.digest, "TRUST_FILE_DIGEST"); await encrypted.finish(); await file.sync(); await file.close(); closed = true; },
      async abort() { encrypted.abort(); if (!closed) { await file.close(); closed = true; } await rm(path, { force: true }); },
    };
  }
  async install(writer: StoredBlobWriter, file: ReleaseFile): Promise<void> {
    const target = join(this.root, "blobs", digest(file.digest)); await noSymlinks(dirname(target));
    try { await link(writer.path, target); } catch (error) { if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error; const stat = await lstat(target); demand(stat.isFile() && !stat.isSymbolicLink(), "TRUST_BLOB_PATH"); }
    await unlink(writer.path);
  }
  async capture(path: string, approved: readonly string[], id: string, mediaType = "application/octet-stream"): Promise<ReleaseFile> {
    const source = await openSelectedFile(path, approved), writer = await this.writer(), hashState = createHash("sha256"); let size = 0;
    try {
      for await (const bytes of fileBytes(source)) { hashState.update(bytes); size += bytes.length; await writer.write(bytes); }
      const file: ReleaseFile = { id: identifier(id), name: basename(path), mediaType, digest: hashState.digest("hex"), size };
      await writer.finish(file); await this.install(writer, file); return file;
    } catch (error) { await writer.abort(); throw error; }
  }
  async *blob(file: ReleaseFile): AsyncGenerator<Buffer> {
    yield* this.verifiedBlob(join(this.root, "blobs", digest(file.digest)), file);
  }
  async *stagedBlob(writer: StoredBlobWriter, file: ReleaseFile): AsyncGenerator<Buffer> {
    demand(dirname(writer.path) === join(this.root, "incoming"), "TRUST_STAGING_PATH"); yield* this.verifiedBlob(writer.path, file);
  }
  private async *verifiedBlob(path: string, file: ReleaseFile): AsyncGenerator<Buffer> {
    const source = await openSelectedFile(path, [path]), state = createHash("sha256"); let size = 0;
    for await (const bytes of decryptLocal(fileBytes(source), this.key)) { size += bytes.length; demand(size <= file.size, "TRUST_FILE_SIZE"); state.update(bytes); yield bytes; }
    demand(size === file.size && state.digest("hex") === file.digest, "TRUST_FILE_DIGEST");
  }
}
