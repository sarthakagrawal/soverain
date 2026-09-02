import {
  closeSync,
  existsSync,
  fsyncSync,
  lstatSync,
  linkSync,
  mkdirSync,
  openSync,
  readFileSync,
  realpathSync,
  readdirSync,
  renameSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { randomUUID } from "node:crypto";
import { migrate, openDatabase, type Migration } from "@soverain/soverain-sqlite";
import {
  contentIdOf,
  decodeVersionCanonical,
  encodeVersionCanonical,
  versionIdOf,
  was as versionWas,
  type ContentId,
  type DeskId,
  type RuleId,
  type Version,
  type VersionId,
} from "@soverain/version-core";

export interface Shelf {
  putBytes(bytes: Uint8Array): ContentId;
  getBytes(id: ContentId): Uint8Array | null;
  putVersion(version: Version): VersionId;
  getVersion(id: VersionId): Version | null;
  head(desk: RuleId): DeskId | null;
  advance(desk: RuleId, from: DeskId | null, to: DeskId): boolean;
  was(id: VersionId, limit?: number): readonly VersionId[];
}

const DIGEST = /^[0-9a-f]{64}$/;

function assertDigest(value: string, label: string): void {
  if (!DIGEST.test(value)) throw new TypeError(`${label} must be a 64-character lowercase hexadecimal digest`);
}

function defaultShelfRoot(env: Readonly<Record<string, string | undefined>>): string {
  const configured = env["SOVERAIN_HOME"];
  return configured === undefined || configured === ""
    ? join(homedir(), ".soverain", "writ")
    : join(resolve(configured), "writ");
}

function checkedDirectory(path: string, label: string, create: boolean): void {
  if (!existsSync(path)) {
    if (!create) return;
    mkdirSync(path, { mode: 0o700 });
  }
  const stats = lstatSync(path);
  if (!stats.isDirectory() || stats.isSymbolicLink()) throw new Error(`${label} is not a real directory: ${path}`);
}

function checkedFile(path: string, label: string): void {
  if (!existsSync(path)) return;
  const stats = lstatSync(path);
  if (!stats.isFile() || stats.isSymbolicLink()) throw new Error(`${label} is not a real file: ${path}`);
}

function objectPath(root: string, kind: "bytes" | "versions", id: string, create = false): string {
  assertDigest(id, kind === "bytes" ? "content id" : "version id");
  const prefix = join(root, kind, id.slice(0, 2));
  checkedDirectory(prefix, `${kind} prefix`, create);
  const path = join(prefix, id.slice(2));
  checkedFile(path, `${kind} object`);
  return path;
}

function exactBytes(left: Uint8Array, right: Uint8Array): boolean {
  if (left.length !== right.length) return false;
  for (let index = 0; index < left.length; index += 1) {
    if (left[index] !== right[index]) return false;
  }
  return true;
}

function syncDirectory(path: string): void {
  const descriptor = openSync(path, "r");
  try {
    fsyncSync(descriptor);
  } finally {
    closeSync(descriptor);
  }
}

function atomicReplace(path: string, bytes: Uint8Array): void {
  checkedDirectory(dirname(path), "replacement parent", true);
  const temporary = `${path}.${randomUUID()}.tmp`;
  const descriptor = openSync(temporary, "wx", 0o600);
  try {
    writeFileSync(descriptor, bytes);
    fsyncSync(descriptor);
  } catch (cause) {
    if (existsSync(temporary)) unlinkSync(temporary);
    throw cause;
  } finally {
    closeSync(descriptor);
  }
  try {
    renameSync(temporary, path);
    syncDirectory(dirname(path));
  } finally {
    if (existsSync(temporary)) unlinkSync(temporary);
  }
}

function atomicPut(path: string, bytes: Uint8Array): void {
  checkedDirectory(dirname(path), "object prefix", true);
  checkedFile(path, "content-addressed object");
  if (existsSync(path)) {
    const present = readFileSync(path);
    if (!exactBytes(present, bytes)) throw new Error(`content-address collision at ${path}`);
    return;
  }
  const temporary = `${path}.${randomUUID()}.tmp`;
  const descriptor = openSync(temporary, "wx", 0o600);
  try {
    writeFileSync(descriptor, bytes);
    fsyncSync(descriptor);
  } catch (cause) {
    if (existsSync(temporary)) unlinkSync(temporary);
    throw cause;
  } finally {
    closeSync(descriptor);
  }
  try {
    linkSync(temporary, path);
  } catch (cause) {
    const code = cause !== null && typeof cause === "object" ? (cause as { readonly code?: unknown }).code : null;
    if (code !== "EEXIST") throw cause;
    checkedFile(path, "content-addressed object");
    if (!exactBytes(readFileSync(path), bytes)) throw new Error(`content-address collision at ${path}`);
  } finally {
    if (existsSync(temporary)) unlinkSync(temporary);
  }
  syncDirectory(dirname(path));
}

const INDEX_MIGRATIONS: readonly Migration[] = [
  {
    version: 1,
    statements: [
      "CREATE TABLE objects (kind TEXT NOT NULL, id TEXT NOT NULL, path TEXT NOT NULL, PRIMARY KEY (kind, id))",
      "CREATE TABLE heads (rule_id TEXT PRIMARY KEY, version_id TEXT NOT NULL)",
      "CREATE TABLE lineage (version_id TEXT PRIMARY KEY, antecedent_id TEXT)",
    ],
  },
];

function updateObjectIndex(root: string, kind: "bytes" | "versions", id: string, path: string, antecedent: VersionId | null = null): void {
  const indexPath = join(root, "index.sqlite");
  checkedFile(indexPath, "derived shelf index");
  const database = openDatabase(indexPath);
  try {
    migrate(database, INDEX_MIGRATIONS);
    database.prepare("INSERT OR REPLACE INTO objects (kind, id, path) VALUES (?, ?, ?)").run(kind, id, path);
    if (kind === "versions") {
      database.prepare("INSERT OR REPLACE INTO lineage (version_id, antecedent_id) VALUES (?, ?)").run(id, antecedent);
    }
  } finally {
    database.close();
  }
}

function updateHeadIndex(root: string, rule: RuleId, version: DeskId): void {
  const indexPath = join(root, "index.sqlite");
  checkedFile(indexPath, "derived shelf index");
  const database = openDatabase(indexPath);
  try {
    migrate(database, INDEX_MIGRATIONS);
    database.prepare("INSERT OR REPLACE INTO heads (rule_id, version_id) VALUES (?, ?)").run(rule, version);
  } finally {
    database.close();
  }
}

export interface FileShelfOptions {
  readonly root?: string;
  readonly env?: Readonly<Record<string, string | undefined>>;
}

export class MemoryShelf implements Shelf {
  readonly #bytes = new Map<ContentId, Uint8Array>();
  readonly #versions = new Map<VersionId, Version>();
  readonly #heads = new Map<RuleId, DeskId>();

  putBytes(bytes: Uint8Array): ContentId {
    const id = contentIdOf(bytes);
    const present = this.#bytes.get(id);
    if (present !== undefined && !exactBytes(present, bytes)) throw new Error(`content-address collision at ${id}`);
    this.#bytes.set(id, bytes.slice());
    return id;
  }

  getBytes(id: ContentId): Uint8Array | null {
    return this.#bytes.get(id)?.slice() ?? null;
  }

  putVersion(version: Version): VersionId {
    if (version[0] !== null && !this.#versions.has(version[0])) throw new Error(`unresolved antecedent ${version[0]}`);
    for (const member of version[2]) if (!this.#versions.has(member)) throw new Error(`unresolved member ${member}`);
    if (!this.#bytes.has(version[1] as ContentId)) throw new Error(`unresolved version value ${version[1]}`);
    const id = versionIdOf(version);
    const canonical = decodeVersionCanonical(encodeVersionCanonical(version));
    const present = this.#versions.get(id);
    if (present !== undefined && versionIdOf(present) !== id) throw new Error(`content-address collision at ${id}`);
    this.#versions.set(id, canonical);
    return id;
  }

  getVersion(id: VersionId): Version | null {
    return this.#versions.get(id) ?? null;
  }

  head(desk: RuleId): DeskId | null {
    return this.#heads.get(desk) ?? null;
  }

  advance(desk: RuleId, from: DeskId | null, to: DeskId): boolean {
    const target = this.#versions.get(to);
    if (target === undefined) throw new Error(`unresolved desk version ${to}`);
    if (target[1] !== desk || target[0] !== from) throw new Error(`version ${to} does not continue desk ${desk}`);
    if ((this.#heads.get(desk) ?? null) !== from) return false;
    this.#heads.set(desk, to);
    return true;
  }

  was(id: VersionId, limit?: number): readonly VersionId[] {
    return versionWas(this, id, limit);
  }
}

export class FileShelf implements Shelf {
  readonly root: string;

  constructor(options: FileShelfOptions = {}) {
    const requested = resolve(options.root ?? defaultShelfRoot(options.env ?? process.env));
    mkdirSync(requested, { recursive: true, mode: 0o700 });
    const stats = lstatSync(requested);
    if (!stats.isDirectory() || stats.isSymbolicLink()) throw new Error(`shelf root is not a real directory: ${requested}`);
    this.root = realpathSync(requested);
    checkedDirectory(join(this.root, "bytes"), "bytes store", true);
    checkedDirectory(join(this.root, "versions"), "version store", true);
    checkedDirectory(join(this.root, "heads"), "head store", true);
    checkedDirectory(join(this.root, "record"), "record store", true);
    checkedFile(join(this.root, "index.sqlite"), "derived shelf index");
  }

  putBytes(bytes: Uint8Array): ContentId {
    const id = contentIdOf(bytes);
    const path = objectPath(this.root, "bytes", id, true);
    atomicPut(path, bytes);
    try {
      updateObjectIndex(this.root, "bytes", id, path);
    } catch {
      this.rebuildIndex();
    }
    return id;
  }

  getBytes(id: ContentId): Uint8Array | null {
    const path = objectPath(this.root, "bytes", id);
    if (!existsSync(path)) return null;
    const bytes = readFileSync(path);
    if (contentIdOf(bytes) !== id) throw new Error(`content object ${id} does not match its identity`);
    return new Uint8Array(bytes);
  }

  putVersion(version: Version): VersionId {
    if (version[0] !== null && this.getVersion(version[0]) === null) {
      throw new Error(`unresolved antecedent ${version[0]}`);
    }
    for (const member of version[2]) {
      if (this.getVersion(member) === null) throw new Error(`unresolved member ${member}`);
    }
    if (this.getBytes(version[1] as ContentId) === null) throw new Error(`unresolved version value ${version[1]}`);
    const id = versionIdOf(version);
    const bytes = encodeVersionCanonical(version);
    const path = objectPath(this.root, "versions", id, true);
    atomicPut(path, bytes);
    try {
      updateObjectIndex(this.root, "versions", id, path, version[0]);
    } catch {
      this.rebuildIndex();
    }
    return id;
  }

  getVersion(id: VersionId): Version | null {
    const path = objectPath(this.root, "versions", id);
    if (!existsSync(path)) return null;
    const value = decodeVersionCanonical(readFileSync(path));
    if (versionIdOf(value) !== id) throw new Error(`version object ${id} does not match its identity`);
    return value;
  }

  head(desk: RuleId): DeskId | null {
    assertDigest(desk, "rule id");
    const path = join(this.root, "heads", desk);
    checkedFile(path, "desk head");
    if (!existsSync(path)) return null;
    const id = readFileSync(path, "utf8").trim() as DeskId;
    assertDigest(id, "desk id");
    const value = this.getVersion(id);
    if (value === null || value[1] !== desk) throw new Error(`head ${id} does not belong to desk ${desk}`);
    return id;
  }

  advance(desk: RuleId, from: DeskId | null, to: DeskId): boolean {
    assertDigest(desk, "rule id");
    const target = this.getVersion(to);
    if (target === null) throw new Error(`unresolved desk version ${to}`);
    if (target[1] !== desk) throw new Error(`version ${to} does not belong to desk ${desk}`);
    if (target[0] !== from) throw new Error(`version ${to} does not continue the expected desk antecedent`);

    const path = join(this.root, "heads", desk);
    checkedFile(path, "desk head");
    const lock = `${path}.lock`;
    let descriptor: number;
    try {
      descriptor = openSync(lock, "wx", 0o600);
    } catch (cause) {
      const code = cause !== null && typeof cause === "object" ? (cause as { readonly code?: unknown }).code : null;
      if (code === "EEXIST") return false;
      throw cause;
    }
    try {
      closeSync(descriptor);
      const current = this.head(desk);
      if (current !== from) return false;
      atomicReplace(path, new TextEncoder().encode(`${to}\n`));
      try {
        updateHeadIndex(this.root, desk, to);
      } catch {
        this.rebuildIndex();
      }
      return true;
    } finally {
      if (existsSync(lock)) unlinkSync(lock);
    }
  }

  was(id: VersionId, limit?: number): readonly VersionId[] {
    return versionWas(this, id, limit);
  }

  rebuildIndex(): void {
    const indexPath = join(this.root, "index.sqlite");
    checkedFile(indexPath, "derived shelf index");
    try {
      this.#populateIndex(indexPath);
      return;
    } catch (first) {
      const recovery = `${indexPath}.recovery.${randomUUID()}`;
      for (const suffix of ["", "-shm", "-wal"] as const) {
        const source = `${indexPath}${suffix}`;
        checkedFile(source, "derived shelf index artifact");
        if (existsSync(source)) renameSync(source, `${recovery}${suffix}`);
      }
      try {
        this.#populateIndex(indexPath);
        return;
      } catch (second) {
        throw new AggregateError([first, second], `cannot rebuild derived shelf index ${indexPath}`);
      }
    }
  }

  #populateIndex(indexPath: string): void {
    const database = openDatabase(indexPath);
    try {
      migrate(database, INDEX_MIGRATIONS);
      database.transaction(() => {
        database.exec("DELETE FROM objects");
        database.exec("DELETE FROM heads");
        database.exec("DELETE FROM lineage");
        for (const kind of ["bytes", "versions"] as const) {
          const root = join(this.root, kind);
          for (const prefix of readdirSync(root).sort()) {
            if (!/^[0-9a-f]{2}$/.test(prefix)) continue;
            const prefixPath = join(root, prefix);
            checkedDirectory(prefixPath, `${kind} prefix`, false);
            for (const suffix of readdirSync(prefixPath).sort()) {
              const id = `${prefix}${suffix}`;
              if (!DIGEST.test(id)) continue;
              const path = objectPath(this.root, kind, id);
              database.prepare("INSERT INTO objects (kind, id, path) VALUES (?, ?, ?)").run(kind, id, path);
              if (kind === "versions") {
                const value = this.getVersion(id as VersionId);
                if (value !== null) database.prepare("INSERT INTO lineage (version_id, antecedent_id) VALUES (?, ?)").run(id, value[0]);
              }
            }
          }
        }
        for (const name of readdirSync(join(this.root, "heads")).sort()) {
          if (!DIGEST.test(name)) continue;
          const value = this.head(name as RuleId);
          if (value !== null) database.prepare("INSERT INTO heads (rule_id, version_id) VALUES (?, ?)").run(name, value);
        }
      });
    } finally {
      database.close();
    }
  }
}
