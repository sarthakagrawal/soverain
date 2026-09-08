/**
 * {<Native git object IO. Every read and write path in this module must spawn
 * ZERO subprocesses — the prior implementation shelled out to `git` per
 * object, costing ~24ms of subprocess overhead each, which turned one
 * whole-repository adoption into 227 seconds. This module speaks blobs,
 * trees, commits, loose objects, and packfiles directly against their on-disk
 * byte formats so no `git` binary is ever invoked. ^invariant ^why ^f8>}
 *
 * {<WRIT NEVER WRITES A PACKFILE. Repacking is the user's own `git gc`; this
 * module only ever reads packs that some other process produced. ^contract>}
 */

import { durableReplace } from "./durable.js";
import { createHash } from "node:crypto";
import { deflateSync, inflateSync } from "node:zlib";
import {
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { Buffer } from "node:buffer";

// ─── core types ──────────────────────────────────────────────────────────────

export type ObjectFormat = "sha1" | "sha256";
export type GitObjectType = "blob" | "tree" | "commit" | "tag";
/** Lowercase hex, 40 chars (sha1) or 64 chars (sha256). */
export type Oid = string;

export type TreeEntry = {
  mode: number;
  name: Uint8Array;
  oid: Oid;
};

export type CommitFields = {
  tree: Oid;
  parents: readonly Oid[];
  author: string;
  committer: string;
  message: string;
};

const TEXT_ENCODER = new TextEncoder();
const TEXT_DECODER = new TextDecoder();

// ─── byte helpers ────────────────────────────────────────────────────────────

function concatBytes(parts: readonly Uint8Array[]): Uint8Array {
  let total = 0;
  for (const p of parts) total += p.length;
  const out = new Uint8Array(total);
  let offset = 0;
  for (const p of parts) {
    out.set(p, offset);
    offset += p.length;
  }
  return out;
}

function hexToBytes(hex: string): Uint8Array {
  return new Uint8Array(Buffer.from(hex, "hex"));
}

function bytesToHex(bytes: Uint8Array): string {
  return Buffer.from(bytes).toString("hex");
}

function oidByteWidth(format: ObjectFormat): number {
  return format === "sha256" ? 32 : 20;
}

// ─── object serialization + hashing ─────────────────────────────────────────

const KNOWN_TYPES: ReadonlySet<string> = new Set(["blob", "tree", "commit", "tag"]);

/** `"<type> <byteLength>"` + NUL + payload — the bytes git actually hashes. */
export function serializeObject(type: GitObjectType, payload: Uint8Array): Uint8Array {
  const header = TEXT_ENCODER.encode(`${type} ${payload.length}\x00`);
  return concatBytes([header, payload]);
}

export function hashObject(
  type: GitObjectType,
  payload: Uint8Array,
  format: ObjectFormat = "sha256",
): Oid {
  if (!KNOWN_TYPES.has(type)) {
    throw new Error(`writ: hashObject refuses unknown git object type: ${String(type)}`);
  }
  const algo = format === "sha256" ? "sha256" : "sha1";
  const data = serializeObject(type, payload);
  return createHash(algo).update(data).digest("hex");
}

// ─── trees ───────────────────────────────────────────────────────────────────

/**
 * {<Directory entries sort as if their name carried a trailing '/', even
 * though that byte is never written. Sorting by the raw name alone (without
 * the implicit slash) still produces a tree that decodes fine and that
 * `git status` won't complain about, but it fails `git fsck` with
 * `treeNotSorted` — a mutation the wrong ordering produces was measured to
 * survive an entire prior test suite undetected. Comparison is over raw name
 * BYTES, never a locale collation. ^invariant ^hazard>}
 */
function treeSortKey(e: TreeEntry): Uint8Array {
  if (e.mode === 0o40000) {
    const key = new Uint8Array(e.name.length + 1);
    key.set(e.name);
    key[e.name.length] = 0x2f; // '/'
    return key;
  }
  return e.name;
}

function compareBytes(a: Uint8Array, b: Uint8Array): number {
  const len = Math.min(a.length, b.length);
  for (let i = 0; i < len; i++) {
    const diff = a[i]! - b[i]!;
    if (diff !== 0) return diff;
  }
  return a.length - b.length;
}

export function encodeTree(entries: readonly TreeEntry[]): Uint8Array {
  for (const e of entries) {
    for (const byte of e.name) {
      if (byte === 0x2f || byte === 0x00) {
        throw new Error(
          `writ: encodeTree refuses an entry name containing '/' or NUL: ${TEXT_DECODER.decode(e.name)}`,
        );
      }
    }
    if (e.oid.length !== 40 && e.oid.length !== 64) {
      throw new Error(`writ: encodeTree refuses a malformed oid (length ${e.oid.length}): ${e.oid}`);
    }
  }
  const sorted = entries
    .slice()
    .sort((x, y) => compareBytes(treeSortKey(x), treeSortKey(y)));
  const chunks: Uint8Array[] = [];
  for (const e of sorted) {
    const header = TEXT_ENCODER.encode(`${e.mode.toString(8)} `);
    chunks.push(header, e.name, new Uint8Array([0x00]), hexToBytes(e.oid));
  }
  return concatBytes(chunks);
}

/**
 * Inverse of {@link encodeTree}. `format` selects the raw oid width (20 bytes
 * for sha1, 32 for sha256) since the tree format itself carries no length
 * marker for that field; it defaults to sha256 to match {@link hashObject}'s
 * default. Names are returned as raw bytes, byte-for-byte, even when they are
 * not valid UTF-8.
 */
export function decodeTree(bytes: Uint8Array, format: ObjectFormat = "sha256"): TreeEntry[] {
  const oidWidth = oidByteWidth(format);
  const entries: TreeEntry[] = [];
  let i = 0;
  while (i < bytes.length) {
    let sp = i;
    while (bytes[sp] !== 0x20) sp++;
    const modeStr = TEXT_DECODER.decode(bytes.subarray(i, sp));
    const mode = parseInt(modeStr, 8);
    let nul = sp + 1;
    while (bytes[nul] !== 0x00) nul++;
    const name = bytes.slice(sp + 1, nul);
    const oidBytes = bytes.slice(nul + 1, nul + 1 + oidWidth);
    entries.push({ mode, name, oid: bytesToHex(oidBytes) });
    i = nul + 1 + oidWidth;
  }
  return entries;
}

// ─── commits ─────────────────────────────────────────────────────────────────

export function encodeCommit(f: CommitFields): Uint8Array {
  let header = `tree ${f.tree}\n`;
  for (const p of f.parents) header += `parent ${p}\n`;
  header += `author ${f.author}\n`;
  header += `committer ${f.committer}\n`;
  header += `\n`;
  return concatBytes([TEXT_ENCODER.encode(header), TEXT_ENCODER.encode(f.message)]);
}

export function decodeCommit(bytes: Uint8Array): CommitFields {
  const text = TEXT_DECODER.decode(bytes);
  const sep = text.indexOf("\n\n");
  if (sep < 0) throw new Error("writ: decodeCommit found no header/message separator");
  const header = text.slice(0, sep);
  const message = text.slice(sep + 2);
  let tree = "";
  const parents: Oid[] = [];
  let author = "";
  let committer = "";
  for (const line of header.split("\n")) {
    if (line.startsWith("tree ")) tree = line.slice("tree ".length);
    else if (line.startsWith("parent ")) parents.push(line.slice("parent ".length));
    else if (line.startsWith("author ")) author = line.slice("author ".length);
    else if (line.startsWith("committer ")) committer = line.slice("committer ".length);
  }
  return { tree, parents, author, committer, message };
}

// ─── object-format detection ─────────────────────────────────────────────────

/** `[extensions] objectformat = sha256` in `<gitDir>/config` means sha256; absent means sha1. */
function detectObjectFormat(gitDir: string): ObjectFormat {
  let text: string;
  try {
    text = readFileSync(join(gitDir, "config"), "utf8");
  } catch {
    return "sha1";
  }
  let inExtensions = false;
  for (const rawLine of text.split("\n")) {
    const line = rawLine.trim();
    if (line.startsWith("[")) {
      inExtensions = line.toLowerCase().startsWith("[extensions]");
      continue;
    }
    if (!inExtensions) continue;
    const m = /^objectformat\s*=\s*(\S+)/i.exec(line);
    if (m && m[1]!.toLowerCase() === "sha256") return "sha256";
  }
  return "sha1";
}

// ─── packfile idx v2 lookup ──────────────────────────────────────────────────

function compareOidAt(buf: Buffer, offset: number, width: number, target: Uint8Array): number {
  for (let i = 0; i < width; i++) {
    const diff = buf[offset + i]! - target[i]!;
    if (diff !== 0) return diff;
  }
  return 0;
}

/** Binary-searches one `.idx` v2 file via its fanout table; undefined if absent. */
function locateInIdx(idxBuf: Buffer, targetOid: Oid, format: ObjectFormat): number | undefined {
  if (
    idxBuf.length < 8 + 256 * 4 ||
    idxBuf[0] !== 0xff ||
    idxBuf.toString("latin1", 1, 4) !== "tOc" ||
    idxBuf.readUInt32BE(4) !== 2
  ) {
    // Not a v2 idx (bad magic/version) — writ only speaks v2, per spec.
    return undefined;
  }
  const oidWidth = oidByteWidth(format);
  const fanoutStart = 8;
  const fanout: number[] = new Array(256);
  for (let i = 0; i < 256; i++) fanout[i] = idxBuf.readUInt32BE(fanoutStart + i * 4);
  const total = fanout[255]!;
  const oidTableStart = fanoutStart + 256 * 4;
  const targetBytes = hexToBytes(targetOid);
  const firstByte = targetBytes[0]!;
  let lo = firstByte === 0 ? 0 : fanout[firstByte - 1]!;
  let hi = fanout[firstByte]!;
  let found = -1;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    const cmp = compareOidAt(idxBuf, oidTableStart + mid * oidWidth, oidWidth, targetBytes);
    if (cmp === 0) {
      found = mid;
      break;
    } else if (cmp < 0) {
      lo = mid + 1;
    } else {
      hi = mid;
    }
  }
  if (found === -1) return undefined;
  const crcTableStart = oidTableStart + total * oidWidth;
  const offsetTableStart = crcTableStart + total * 4;
  const rawOffset = idxBuf.readUInt32BE(offsetTableStart + found * 4);
  if ((rawOffset & 0x80000000) === 0) return rawOffset;
  const largeTableStart = offsetTableStart + total * 4;
  const largeIndex = rawOffset & 0x7fffffff;
  const hi32 = idxBuf.readUInt32BE(largeTableStart + largeIndex * 8);
  const lo32 = idxBuf.readUInt32BE(largeTableStart + largeIndex * 8 + 4);
  return hi32 * 0x100000000 + lo32;
}

// ─── packfile object + delta decoding ────────────────────────────────────────

const PACK_TYPE_NAMES: Readonly<Record<number, GitObjectType>> = {
  1: "commit",
  2: "tree",
  3: "blob",
  4: "tag",
};

/** Variable-length pack object header: type (3 bits) + size (base-128, low nibble first). */
function readPackObjectHeader(buf: Buffer, pos: number): { type: number; size: number; next: number } {
  let i = pos;
  let c = buf[i++]!;
  const type = (c >> 4) & 0x7;
  let size = c & 0x0f;
  let shift = 4;
  while (c & 0x80) {
    c = buf[i++]!;
    size += (c & 0x7f) * 2 ** shift;
    shift += 7;
  }
  return { type, size, next: i };
}

/** ofs-delta's base offset: a base-128 varint, MSB-first, with git's "+1 per continuation" bias. */
function readOfsDeltaBase(buf: Buffer, pos: number, deltaObjOffset: number): { baseOffset: number; next: number } {
  let i = pos;
  let c = buf[i++]!;
  let value = c & 0x7f;
  while (c & 0x80) {
    value += 1;
    c = buf[i++]!;
    value = value * 128 + (c & 0x7f);
  }
  return { baseOffset: deltaObjOffset - value, next: i };
}

/** Standard base-128 varint (low 7 bits first) used for the delta header's two sizes. */
function readLeb128(buf: Uint8Array, pos: number): { value: number; next: number } {
  let i = pos;
  let value = 0;
  let shift = 0;
  let c: number;
  do {
    c = buf[i++]!;
    value += (c & 0x7f) * 2 ** shift;
    shift += 7;
  } while (c & 0x80);
  return { value, next: i };
}

function inflateAt(buf: Buffer, pos: number, expectedSize: number): Uint8Array {
  const out = inflateSync(buf.subarray(pos));
  if (out.length !== expectedSize) {
    throw new Error(`writ: pack entry inflated to ${out.length} bytes, header declared ${expectedSize}`);
  }
  return new Uint8Array(out);
}

/**
 * Applies a git delta's copy/insert instruction stream to a resolved base,
 * reconstructing the target object's payload.
 */
function applyDelta(base: Uint8Array, delta: Uint8Array): Uint8Array {
  let pos = 0;
  const baseSizeRead = readLeb128(delta, pos);
  pos = baseSizeRead.next;
  const resultSizeRead = readLeb128(delta, pos);
  pos = resultSizeRead.next;
  if (baseSizeRead.value !== base.length) {
    throw new Error(
      `writ: delta base size mismatch: delta expects ${baseSizeRead.value} bytes, resolved base has ${base.length}`,
    );
  }
  const result = new Uint8Array(resultSizeRead.value);
  let outPos = 0;
  while (pos < delta.length) {
    const cmd = delta[pos++]!;
    if (cmd & 0x80) {
      let copyOffset = 0;
      let copySize = 0;
      if (cmd & 0x01) copyOffset += delta[pos++]!;
      if (cmd & 0x02) copyOffset += delta[pos++]! * 0x100;
      if (cmd & 0x04) copyOffset += delta[pos++]! * 0x10000;
      if (cmd & 0x08) copyOffset += delta[pos++]! * 0x1000000;
      if (cmd & 0x10) copySize += delta[pos++]!;
      if (cmd & 0x20) copySize += delta[pos++]! * 0x100;
      if (cmd & 0x40) copySize += delta[pos++]! * 0x10000;
      if (copySize === 0) copySize = 0x10000;
      result.set(base.subarray(copyOffset, copyOffset + copySize), outPos);
      outPos += copySize;
    } else if (cmd) {
      result.set(delta.subarray(pos, pos + cmd), outPos);
      pos += cmd;
      outPos += cmd;
    } else {
      throw new Error("writ: invalid delta opcode 0x00");
    }
  }
  if (outPos !== resultSizeRead.value) {
    throw new Error(
      `writ: delta produced ${outPos} bytes, header declared ${resultSizeRead.value}`,
    );
  }
  return result;
}

type RawObject = { type: GitObjectType; payload: Uint8Array };

// ─── the store ────────────────────────────────────────────────────────────────

export class ObjectStore {
  readonly format: ObjectFormat;
  private readonly gitDir: string;

  constructor(gitDir: string) {
    this.gitDir = gitDir;
    this.format = detectObjectFormat(gitDir);
  }

  has(oid: Oid): boolean {
    try {
      this.read(oid);
      return true;
    } catch {
      return false;
    }
  }

  writeLoose(type: GitObjectType, payload: Uint8Array): Oid {
    const oid = hashObject(type, payload, this.format);
    const file = this.looseObjectPath(oid);
    if (existsSync(file)) return oid; // writing an existing object is a no-op
    mkdirSync(join(this.gitDir, "objects", oid.slice(0, 2)), { recursive: true });
    const compressed = deflateSync(Buffer.from(serializeObject(type, payload)));
    durableReplace(file, compressed, 0o444);
    return oid;
  }

  read(oid: Oid): RawObject {
    const loose = this.readLoose(oid);
    if (loose) return loose;
    const packed = this.readPacked(oid);
    if (packed) return packed;
    throw new Error(`writ: object not found in ${this.gitDir}: ${oid}`);
  }

  private looseObjectPath(oid: Oid): string {
    return join(this.gitDir, "objects", oid.slice(0, 2), oid.slice(2));
  }

  private readLoose(oid: Oid): RawObject | undefined {
    const file = this.looseObjectPath(oid);
    if (!existsSync(file)) return undefined;
    const raw = inflateSync(readFileSync(file));
    const nul = raw.indexOf(0x00);
    if (nul < 0) throw new Error(`writ: malformed loose object ${oid}: no header terminator`);
    const header = raw.toString("latin1", 0, nul);
    const sp = header.indexOf(" ");
    if (sp < 0) throw new Error(`writ: malformed loose object ${oid}: unparsable header "${header}"`);
    const type = header.slice(0, sp) as GitObjectType;
    const declaredLen = Number(header.slice(sp + 1));
    const payload = new Uint8Array(raw.subarray(nul + 1));
    if (!Number.isFinite(declaredLen) || payload.length !== declaredLen) {
      throw new Error(
        `writ: loose object ${oid} length mismatch: header declares ${header.slice(sp + 1)}, got ${payload.length}`,
      );
    }
    // {<A stored object whose bytes do not match its address is never handed
    // back as valid data. Re-hashing on every read is the address check that
    // makes writ's content-addressing trustworthy, not decorative. ^invariant ^contract>}
    const actual = hashObject(type, payload, this.format);
    if (actual !== oid) {
      throw new Error(`writ: object ${oid} failed integrity verification (bytes hash to ${actual})`);
    }
    return { type, payload };
  }

  private packIdxFiles(): string[] {
    const dir = join(this.gitDir, "objects", "pack");
    if (!existsSync(dir)) return [];
    return readdirSync(dir)
      .filter((f) => f.endsWith(".idx"))
      .map((f) => join(dir, f));
  }

  private readPacked(oid: Oid): RawObject | undefined {
    for (const idxPath of this.packIdxFiles()) {
      const packPath = idxPath.slice(0, -".idx".length) + ".pack";
      if (!existsSync(packPath)) continue;
      const idxBuf = readFileSync(idxPath);
      const offset = locateInIdx(idxBuf, oid, this.format);
      if (offset === undefined) continue;
      const packBuf = readFileSync(packPath);
      return this.resolvePackEntry(packBuf, offset, new Map());
    }
    return undefined;
  }

  /** Resolves a pack entry at `offset`, recursively applying ofs/ref deltas. */
  private resolvePackEntry(packBuf: Buffer, offset: number, cache: Map<number, RawObject>): RawObject {
    const cached = cache.get(offset);
    if (cached) return cached;
    const { type: typeNum, size, next } = readPackObjectHeader(packBuf, offset);
    let result: RawObject;
    if (typeNum === 6) {
      // ofs-delta: base is elsewhere in this same pack, named by relative offset.
      const { baseOffset, next: afterBase } = readOfsDeltaBase(packBuf, next, offset);
      const deltaBytes = inflateAt(packBuf, afterBase, size);
      const base = this.resolvePackEntry(packBuf, baseOffset, cache);
      result = { type: base.type, payload: applyDelta(base.payload, deltaBytes) };
    } else if (typeNum === 7) {
      // ref-delta: base is named by its own oid — may be loose, or in any pack.
      const oidWidth = oidByteWidth(this.format);
      const baseOid = bytesToHex(packBuf.subarray(next, next + oidWidth));
      const deltaBytes = inflateAt(packBuf, next + oidWidth, size);
      const base = this.read(baseOid);
      result = { type: base.type, payload: applyDelta(base.payload, deltaBytes) };
    } else {
      const type = PACK_TYPE_NAMES[typeNum];
      if (!type) throw new Error(`writ: pack entry at offset ${offset} has unknown type ${typeNum}`);
      result = { type, payload: inflateAt(packBuf, next, size) };
    }
    cache.set(offset, result);
    return result;
  }
}
