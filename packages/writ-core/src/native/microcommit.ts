/**
 * The micro-commit wire codec (ADR-0045 decision 1 / build contract §2.2).
 *
 * A micro-commit is the identity-bearing record of one logical edit across
 * one or more paths, stored as an ordinary git BLOB. Its only identity bytes
 * are the ones enumerated in the wire format below — no clock, author,
 * message, repository path, transport fact, process name, scope name, run
 * id, or session id ever appears here (ADR-0039's no-metadata law).
 *
 * Wire format, all integers big-endian, all lengths fixed-width, all byte
 * strings raw (never text-decoded):
 *
 *   microcommit := "writ-mc\x00", u16 schemaVersion=1,
 *                  oid baseCheckpoint,           // zero oid precedes any commit
 *                  u16 predecessorCount, oid*,   // FIRST is the designated parent
 *                  u32 entryCount, entry*        // sorted by raw path bytes ascending
 *   entry       := u32 pathLen, pathBytes, u32 mode, delta
 *
 * OID WIDTH is the host library's own — 32 raw bytes for SHA-256, 20 for
 * SHA-1 — and is never a field in the format. encodeMicroCommit infers it
 * from the hex length of the MicroCommit's own oid fields (the caller tells
 * it by construction, so its arity stays exactly one); decodeMicroCommit
 * takes it as a `format` parameter that defaults to "sha256", mirroring
 * hashObject's own default.
 *
 * The designated parent (predecessors[0]) is the author's choice, never a
 * function of the oids — the stored delta is against it, and no memcmp over
 * the predecessor set may be used to pick it. Positions 1..n-1 are sorted by
 * raw oid bytes ascending; both encode and decode refuse an unsorted tail or
 * a duplicate oid anywhere in the list (parent-vs-tail included).
 */

import { decodeDelta, encodeDelta, type Delta } from "./delta.js";
import { hashObject } from "./objects.js";

export const MICROCOMMIT_MAGIC: Uint8Array = new Uint8Array([
  0x77, 0x72, 0x69, 0x74, 0x2d, 0x6d, 0x63, 0x00, // "writ-mc\x00"
]);

/** The all-zero oid, sized to this module's SHA-256 fixture (32 bytes / 64 hex chars). */
export const ZERO_OID: string = "0".repeat(64);

const SCHEMA_VERSION = 1;

export type MicroCommitEntry = {
  readonly path: Uint8Array;
  readonly mode: number;
  readonly delta: Delta;
};

export type MicroCommit = {
  readonly baseCheckpoint: string;
  readonly predecessors: readonly string[];
  readonly entries: readonly MicroCommitEntry[];
};

// ─── byte/hex helpers (module-private) ──────────────────────────────────────

/** memcmp: raw byte comparison, never locale collation. */
function compareBytes(a: Uint8Array, b: Uint8Array): number {
  const len = Math.min(a.length, b.length);
  for (let i = 0; i < len; i++) {
    const diff = a[i]! - b[i]!;
    if (diff !== 0) return diff;
  }
  return a.length - b.length;
}

function containsNul(bytes: Uint8Array): boolean {
  for (let i = 0; i < bytes.length; i++) {
    if (bytes[i] === 0) return true;
  }
  return false;
}

function hexToBytes(hex: string): Uint8Array {
  if (hex.length % 2 !== 0) {
    throw new Error(`encodeMicroCommit: oid hex string has odd length (${hex.length}): ${hex}`);
  }
  const out = new Uint8Array(hex.length / 2);
  for (let i = 0; i < out.length; i++) {
    const byteHex = hex.slice(i * 2, i * 2 + 2);
    if (!/^[0-9a-fA-F]{2}$/.test(byteHex)) {
      throw new Error(`encodeMicroCommit: invalid oid hex string: ${hex}`);
    }
    out[i] = parseInt(byteHex, 16);
  }
  return out;
}

function bytesToHex(bytes: Uint8Array): string {
  let out = "";
  for (let i = 0; i < bytes.length; i++) {
    out += bytes[i]!.toString(16).padStart(2, "0");
  }
  return out;
}

/**
 * Computes the byte length of one encodeDelta(...) encoding starting at
 * `start` within `buf`, by walking its self-delimiting structure (hunk
 * count, then per-hunk offset/removedLen/removed/insertedLen/inserted).
 * This does not reimplement decodeDelta's semantics (canonical-order
 * validation, byte assembly) — it only locates the boundary so the exact
 * slice can be handed to the real decodeDelta, since the microcommit entry
 * format embeds a delta with no length prefix of its own (the entry format
 * is `u32 pathLen, pathBytes, u32 mode, delta` — the delta's own internal
 * counts are what make it self-delimiting).
 */
function deltaEncodedLength(buf: Uint8Array, start: number): number {
  if (start + 4 > buf.length) {
    throw new Error("decodeMicroCommit: truncated payload (delta hunk count)");
  }
  const view = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  const count = view.getUint32(start, false);
  let p = start + 4;
  for (let i = 0; i < count; i++) {
    if (p + 8 > buf.length) throw new Error("decodeMicroCommit: truncated payload (delta hunk offset)");
    p += 8;
    if (p + 4 > buf.length) throw new Error("decodeMicroCommit: truncated payload (delta hunk removedLen)");
    const removedLen = view.getUint32(p, false);
    p += 4;
    if (p + removedLen > buf.length) throw new Error("decodeMicroCommit: truncated payload (delta hunk removed)");
    p += removedLen;
    if (p + 4 > buf.length) throw new Error("decodeMicroCommit: truncated payload (delta hunk insertedLen)");
    const insertedLen = view.getUint32(p, false);
    p += 4;
    if (p + insertedLen > buf.length) throw new Error("decodeMicroCommit: truncated payload (delta hunk inserted)");
    p += insertedLen;
  }
  return p - start;
}

// ─── encode ──────────────────────────────────────────────────────────────────

export function encodeMicroCommit(mc: MicroCommit): Uint8Array {
  const baseCheckpointBytes = hexToBytes(mc.baseCheckpoint);
  const oidWidth = baseCheckpointBytes.length;

  const predecessorBytesList = mc.predecessors.map((hex) => {
    const raw = hexToBytes(hex);
    if (raw.length !== oidWidth) {
      throw new Error(
        `encodeMicroCommit: predecessor oid width ${raw.length} does not match baseCheckpoint width ${oidWidth}`,
      );
    }
    return raw;
  });

  if (predecessorBytesList.length > 0xffff) {
    throw new Error("encodeMicroCommit: predecessor count exceeds u16 range");
  }

  // A duplicate anywhere in the list — including the designated parent
  // reappearing in the tail — is refused. Checked over the WHOLE list, not
  // just the tail, so "parent equals a tail entry" is caught too.
  const seenPredecessors = new Set<string>();
  for (const raw of predecessorBytesList) {
    const hex = bytesToHex(raw);
    if (seenPredecessors.has(hex)) {
      throw new Error(`encodeMicroCommit: duplicate predecessor oid ${hex}`);
    }
    seenPredecessors.add(hex);
  }

  // The tail (positions 1..n-1) must be strictly ascending by raw oid bytes
  // — memcmp, never the minimum of the whole set. Position 0 is the
  // author's designated parent and is exempt from this ordering: it is a
  // choice, not a function of the oids.
  for (let i = 2; i < predecessorBytesList.length; i++) {
    const prev = predecessorBytesList[i - 1]!;
    const cur = predecessorBytesList[i]!;
    if (compareBytes(prev, cur) >= 0) {
      throw new Error(
        "encodeMicroCommit: predecessor tail (positions 1..n-1) is not sorted ascending by raw oid bytes",
      );
    }
  }

  for (let i = 0; i < mc.entries.length; i++) {
    const entry = mc.entries[i]!;
    if (containsNul(entry.path)) {
      throw new Error("encodeMicroCommit: entry path contains a NUL byte");
    }
    if (i > 0) {
      const prevPath = mc.entries[i - 1]!.path;
      if (compareBytes(prevPath, entry.path) >= 0) {
        throw new Error("encodeMicroCommit: entries are not sorted by raw path bytes ascending (memcmp order)");
      }
    }
  }

  const encodedEntries = mc.entries.map((entry) => {
    const deltaBytes = encodeDelta(entry.delta);
    const buf = new Uint8Array(4 + entry.path.length + 4 + deltaBytes.length);
    const view = new DataView(buf.buffer);
    view.setUint32(0, entry.path.length, false);
    buf.set(entry.path, 4);
    view.setUint32(4 + entry.path.length, entry.mode >>> 0, false);
    buf.set(deltaBytes, 4 + entry.path.length + 4);
    return buf;
  });

  let entriesTotal = 0;
  for (const e of encodedEntries) entriesTotal += e.length;

  const totalLen =
    MICROCOMMIT_MAGIC.length + // magic
    2 + // schemaVersion
    oidWidth + // baseCheckpoint
    2 + // predecessorCount
    oidWidth * predecessorBytesList.length + // predecessors
    4 + // entryCount
    entriesTotal;

  const out = new Uint8Array(totalLen);
  const view = new DataView(out.buffer);
  let p = 0;

  out.set(MICROCOMMIT_MAGIC, p);
  p += MICROCOMMIT_MAGIC.length;

  view.setUint16(p, SCHEMA_VERSION, false);
  p += 2;

  out.set(baseCheckpointBytes, p);
  p += oidWidth;

  view.setUint16(p, predecessorBytesList.length, false);
  p += 2;
  for (const raw of predecessorBytesList) {
    out.set(raw, p);
    p += oidWidth;
  }

  view.setUint32(p, mc.entries.length, false);
  p += 4;
  for (const e of encodedEntries) {
    out.set(e, p);
    p += e.length;
  }

  return out;
}

// ─── decode ──────────────────────────────────────────────────────────────────

export function decodeMicroCommit(bytes: Uint8Array, format: "sha1" | "sha256" = "sha256"): MicroCommit {
  const oidWidth = format === "sha1" ? 20 : 32;

  if (bytes.length < MICROCOMMIT_MAGIC.length) {
    throw new Error("decodeMicroCommit: truncated payload (missing magic)");
  }
  for (let i = 0; i < MICROCOMMIT_MAGIC.length; i++) {
    if (bytes[i] !== MICROCOMMIT_MAGIC[i]) {
      throw new Error("decodeMicroCommit: bad magic — this is not a micro-commit blob");
    }
  }

  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let p = MICROCOMMIT_MAGIC.length;

  if (p + 2 > bytes.length) throw new Error("decodeMicroCommit: truncated payload (schemaVersion)");
  const schemaVersion = view.getUint16(p, false);
  p += 2;
  if (schemaVersion > SCHEMA_VERSION) {
    // Refuses LOUDLY, naming both versions — never a lossy best-effort decode.
    throw new Error(
      `decodeMicroCommit: unsupported schemaVersion ${schemaVersion} (this reader supports schemaVersion ${SCHEMA_VERSION})`,
    );
  }

  if (p + oidWidth > bytes.length) throw new Error("decodeMicroCommit: truncated payload (baseCheckpoint)");
  const baseCheckpoint = bytesToHex(bytes.subarray(p, p + oidWidth));
  p += oidWidth;

  if (p + 2 > bytes.length) throw new Error("decodeMicroCommit: truncated payload (predecessorCount)");
  const predecessorCount = view.getUint16(p, false);
  p += 2;

  const predecessorRaw: Uint8Array[] = [];
  for (let i = 0; i < predecessorCount; i++) {
    if (p + oidWidth > bytes.length) throw new Error("decodeMicroCommit: truncated payload (predecessor oid)");
    predecessorRaw.push(bytes.subarray(p, p + oidWidth));
    p += oidWidth;
  }

  const seenPredecessors = new Set<string>();
  for (const raw of predecessorRaw) {
    const hex = bytesToHex(raw);
    if (seenPredecessors.has(hex)) {
      throw new Error(`decodeMicroCommit: duplicate predecessor oid ${hex}`);
    }
    seenPredecessors.add(hex);
  }

  for (let i = 2; i < predecessorRaw.length; i++) {
    const prev = predecessorRaw[i - 1]!;
    const cur = predecessorRaw[i]!;
    if (compareBytes(prev, cur) >= 0) {
      throw new Error(
        "decodeMicroCommit: predecessor tail (positions 1..n-1) is not sorted ascending by raw oid bytes",
      );
    }
  }

  const predecessors = predecessorRaw.map((raw) => bytesToHex(raw));

  if (p + 4 > bytes.length) throw new Error("decodeMicroCommit: truncated payload (entryCount)");
  const entryCount = view.getUint32(p, false);
  p += 4;

  const entries: MicroCommitEntry[] = [];
  let prevPath: Uint8Array | undefined;
  for (let i = 0; i < entryCount; i++) {
    if (p + 4 > bytes.length) throw new Error("decodeMicroCommit: truncated payload (entry pathLen)");
    const pathLen = view.getUint32(p, false);
    p += 4;

    if (p + pathLen > bytes.length) throw new Error("decodeMicroCommit: truncated payload (entry path)");
    const path = bytes.slice(p, p + pathLen); // owned copy — never aliases the input buffer
    p += pathLen;

    if (containsNul(path)) {
      throw new Error("decodeMicroCommit: entry path contains a NUL byte");
    }
    if (prevPath !== undefined && compareBytes(prevPath, path) >= 0) {
      throw new Error("decodeMicroCommit: entries are not sorted by raw path bytes ascending (memcmp order)");
    }
    prevPath = path;

    if (p + 4 > bytes.length) throw new Error("decodeMicroCommit: truncated payload (entry mode)");
    const mode = view.getUint32(p, false);
    p += 4;

    const deltaLen = deltaEncodedLength(bytes, p);
    const delta = decodeDelta(bytes.subarray(p, p + deltaLen));
    p += deltaLen;

    entries.push({ path, mode, delta });
  }

  if (p !== bytes.length) {
    throw new Error("decodeMicroCommit: trailing bytes after last entry");
  }

  return { baseCheckpoint, predecessors, entries };
}

// ─── identity ────────────────────────────────────────────────────────────────

/**
 * A micro-commit is stored as an ordinary git BLOB: its oid is the host
 * library's own hash of "blob <len>\x00" + encodeMicroCommit(mc). One
 * argument only — no second "context" parameter through which a clock,
 * hostname, process name, scope name, run id, or session id could be
 * smuggled into identity (ADR-0039's no-metadata law).
 */
export function microCommitOid(mc: MicroCommit): string {
  return hashObject("blob", encodeMicroCommit(mc));
}
