/**
 * Per-process attribution and the auxiliary-writing codecs (§2.4, §B.5): the
 * PROCESS-WRITING, MESSAGE-WRITING, and RESOLUTION-WRITING blob classes that
 * name who did something, kept strictly BESIDE content identity — a
 * micro-commit, delta, or tree never carries a clock, an author, a message,
 * or a process name (decision 1). Each writing is a git blob tagged with a
 * NUL-terminated, class-specific prefix so a reader can refuse a class it
 * does not know, and each names what it is about BY OID rather than by
 * containing it. Deleting every writing in a repository changes no file's
 * content id and no checkpoint tree.
 *
 * {<DECODERS REFUSE RATHER THAN GUESS. A truncated payload, an unknown
 * capture kind, or bytes tagged as a different writing class are all
 * refused by throwing — never patched over with a default or a best-effort
 * partial parse. ^invariant>}
 *
 * {<NO CLOCK IS READ HERE. Every `instant` in this module is a caller-
 * supplied field. Process-writing and message-writing each carry one for
 * exactly this reason — an auxiliary writing is the one place a clock
 * legitimately enters an object, so it never has to enter a micro-commit,
 * delta, or tree. Resolution-writing carries no instant at all: §2.4 lists
 * only its three identity fields (inputs, resolution leaf, rejected).
 * ^invariant ^no-clock>}
 *
 * {<WIRE FORMAT. Every field is length-prefixed (a 4-byte big-endian count
 * or byte-length, never a delimiter or text parse) and oids are stored as
 * their raw bytes, not as hex text — nothing here is ever text-decoded as a
 * whole. The one exception is content that is semantically text (a process
 * name, an author identity) or explicitly raw bytes (a message body); those
 * are still framed by an explicit byte-length prefix, just like every other
 * field. ^contract>}
 */

import type { Oid } from "./objects.js";

const TEXT_ENCODER = new TextEncoder();
const TEXT_DECODER = new TextDecoder();

// ─── byte helpers (module-private; every native/ module owns its own) ──────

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
  if (hex.length % 2 !== 0) {
    throw new Error(`writ: identity refuses an odd-length oid hex string: ${hex}`);
  }
  const out = new Uint8Array(hex.length / 2);
  for (let i = 0; i < out.length; i++) {
    const byte = Number.parseInt(hex.slice(i * 2, i * 2 + 2), 16);
    if (Number.isNaN(byte)) {
      throw new Error(`writ: identity refuses a non-hex oid: ${hex}`);
    }
    out[i] = byte;
  }
  return out;
}

function bytesToHex(bytes: Uint8Array): string {
  let out = "";
  for (let i = 0; i < bytes.length; i++) out += bytes[i]!.toString(16).padStart(2, "0");
  return out;
}

function u32be(n: number): Uint8Array {
  return new Uint8Array([(n >>> 24) & 0xff, (n >>> 16) & 0xff, (n >>> 8) & 0xff, n & 0xff]);
}

/** Big-endian, 8 bytes — wide enough for any epoch instant this repo will
 *  ever pin, well past what a 32-bit field could hold. */
function u64be(n: number): Uint8Array {
  if (!Number.isSafeInteger(n) || n < 0) {
    throw new Error(`writ: identity refuses a non-safe-integer instant: ${n}`);
  }
  const out = new Uint8Array(8);
  let v = BigInt(n);
  for (let i = 7; i >= 0; i--) {
    out[i] = Number(v & 0xffn);
    v >>= 8n;
  }
  return out;
}

function lengthPrefixed(bytes: Uint8Array): Uint8Array {
  return concatBytes([u32be(bytes.length), bytes]);
}

/**
 * {<Sequential reader over an auxiliary-writing's bytes. Every read checks
 * its own bound and throws rather than returning undefined or short data —
 * the one place "decoders refuse rather than guess" is mechanically
 * enforced for all three writing classes at once. ^invariant>}
 */
class ByteReader {
  private pos = 0;
  constructor(private readonly buf: Uint8Array) {}

  private need(n: number): void {
    if (this.pos + n > this.buf.length) {
      throw new Error("writ: identity writing payload is truncated");
    }
  }

  readBytes(n: number): Uint8Array {
    this.need(n);
    const out = this.buf.slice(this.pos, this.pos + n);
    this.pos += n;
    return out;
  }

  readU8(): number {
    this.need(1);
    return this.buf[this.pos++]!;
  }

  readU32BE(): number {
    const b = this.readBytes(4);
    return ((b[0]! << 24) | (b[1]! << 16) | (b[2]! << 8) | b[3]!) >>> 0;
  }

  readU64BE(): number {
    const b = this.readBytes(8);
    let v = 0n;
    for (let i = 0; i < 8; i++) v = (v << 8n) | BigInt(b[i]!);
    if (v > BigInt(Number.MAX_SAFE_INTEGER)) {
      throw new Error("writ: identity writing instant exceeds the safely representable range");
    }
    return Number(v);
  }

  readLengthPrefixed(): Uint8Array {
    const len = this.readU32BE();
    return this.readBytes(len);
  }

  readTag(tag: Uint8Array): void {
    const bytes = this.readBytes(tag.length);
    for (let i = 0; i < tag.length; i++) {
      if (bytes[i]! !== tag[i]!) {
        throw new Error("writ: identity writing tag does not match the expected class");
      }
    }
  }

  requireExhausted(): void {
    if (this.pos !== this.buf.length) {
      throw new Error("writ: identity writing payload has unexpected trailing bytes");
    }
  }
}

// ─── R1: the process name formula ───────────────────────────────────────────

/**
 * A scope-qualified process identity — "a compiler run by a 'TS-builder'
 * scope would look like 'TS-builder-bun'; humans can also have defined
 * scopes," formatted through the same rule, not a special case (R1).
 */
export type ProcessRef = {
  scope: string;
  runtime: string;
};

/**
 * {<Reserved (§13): the attribution a checkpoint's replay pins to a residual
 * that no captured process produced. An ordinary save may not supply it, so
 * processName must never format an ordinary ProcessRef to this exact
 * string — including the adversarial {scope:"unwrapped",runtime:"process"}
 * input that would otherwise spell it out via the plain formula below.
 * checkpoint.ts's own suite asserts this same literal from the other side.
 * ^contract ^unwrapped-process>}
 */
export const UNWRAPPED_PROCESS = "unwrapped-process";

export function processName(ref: ProcessRef): string {
  const naive = `${ref.scope}-${ref.runtime}`;
  if (naive === UNWRAPPED_PROCESS) {
    // The one input that spells the reserved literal via the plain formula.
    // Escaped with a trailing marker so the reserved name stays reserved —
    // no ordinary ProcessRef may format to it.
    return `${ref.scope}-${ref.runtime}-`;
  }
  return naive;
}

// ─── process-writing (tag `writ-proc\x00`) ──────────────────────────────────

export type CaptureFlag = "captured" | "fallback";

export type ProcessWriting = {
  /** The scope-qualified process name (processName's own output). */
  process: string;
  /** The micro-commit oid this writing attributes. */
  microCommit: Oid;
  /** Whether the edits behind that micro-commit were tool-captured, or a
   *  boundary/derived fallback. */
  capture: CaptureFlag;
  /** The recorded instant of the operation — caller-supplied, never a clock
   *  read in this module. */
  instant: number;
};

const PROCESS_TAG_BYTES = TEXT_ENCODER.encode("writ-proc\x00");
const CAPTURE_CAPTURED = 0x01;
const CAPTURE_FALLBACK = 0x02;

function encodeCaptureFlag(capture: CaptureFlag): number {
  if (capture === "captured") return CAPTURE_CAPTURED;
  if (capture === "fallback") return CAPTURE_FALLBACK;
  throw new Error(`writ: encodeProcessWriting refuses an unknown capture kind: ${String(capture)}`);
}

export function encodeProcessWriting(w: ProcessWriting): Uint8Array {
  return concatBytes([
    PROCESS_TAG_BYTES,
    lengthPrefixed(TEXT_ENCODER.encode(w.process)),
    lengthPrefixed(hexToBytes(w.microCommit)),
    new Uint8Array([encodeCaptureFlag(w.capture)]),
    u64be(w.instant),
  ]);
}

export function decodeProcessWriting(bytes: Uint8Array): ProcessWriting {
  const r = new ByteReader(bytes);
  r.readTag(PROCESS_TAG_BYTES);
  const process = TEXT_DECODER.decode(r.readLengthPrefixed());
  const microCommit = bytesToHex(r.readLengthPrefixed());
  const flag = r.readU8();
  let capture: CaptureFlag;
  if (flag === CAPTURE_CAPTURED) capture = "captured";
  else if (flag === CAPTURE_FALLBACK) capture = "fallback";
  else throw new Error(`writ: decodeProcessWriting refuses an unknown capture flag byte: ${flag}`);
  const instant = r.readU64BE();
  r.requireExhausted();
  return { process, microCommit, capture, instant };
}

// ─── message-writing (tag `writ-msg\x00`) ───────────────────────────────────

export type MessageWriting = {
  /** The checkpoint oid this writing describes. */
  checkpoint: Oid;
  /** The author identity string. */
  author: string;
  /** The recorded instant of the checkpoint. */
  instant: number;
  /** The raw message bytes, verbatim — CR included, never normalised. */
  message: Uint8Array;
};

const MESSAGE_TAG_BYTES = TEXT_ENCODER.encode("writ-msg\x00");

export function encodeMessageWriting(w: MessageWriting): Uint8Array {
  return concatBytes([
    MESSAGE_TAG_BYTES,
    lengthPrefixed(hexToBytes(w.checkpoint)),
    lengthPrefixed(TEXT_ENCODER.encode(w.author)),
    u64be(w.instant),
    lengthPrefixed(w.message),
  ]);
}

export function decodeMessageWriting(bytes: Uint8Array): MessageWriting {
  const r = new ByteReader(bytes);
  r.readTag(MESSAGE_TAG_BYTES);
  const checkpoint = bytesToHex(r.readLengthPrefixed());
  const author = TEXT_DECODER.decode(r.readLengthPrefixed());
  const instant = r.readU64BE();
  const message = r.readLengthPrefixed();
  r.requireExhausted();
  return { checkpoint, author, instant, message };
}

// ─── resolution-writing (tag `writ-res\x00`) ────────────────────────────────

export type ResolutionWriting = {
  /** The input leaf oids, encoded in sorted order regardless of
   *  construction order. */
  inputs: readonly Oid[];
  /** The resolution's own leaf oid. */
  resolutionLeaf: Oid;
  /** The rejected delta ids, encoded in sorted order regardless of
   *  construction order. */
  rejected: readonly Oid[];
};

const RESOLUTION_TAG_BYTES = TEXT_ENCODER.encode("writ-res\x00");

function sortedOids(oids: readonly Oid[]): Oid[] {
  return oids.slice().sort();
}

function encodeOidList(oids: readonly Oid[]): Uint8Array {
  const parts: Uint8Array[] = [u32be(oids.length)];
  for (const oid of oids) parts.push(lengthPrefixed(hexToBytes(oid)));
  return concatBytes(parts);
}

function decodeOidList(r: ByteReader): Oid[] {
  const count = r.readU32BE();
  const out: Oid[] = [];
  for (let i = 0; i < count; i++) out.push(bytesToHex(r.readLengthPrefixed()));
  return out;
}

export function encodeResolutionWriting(w: ResolutionWriting): Uint8Array {
  return concatBytes([
    RESOLUTION_TAG_BYTES,
    encodeOidList(sortedOids(w.inputs)),
    lengthPrefixed(hexToBytes(w.resolutionLeaf)),
    encodeOidList(sortedOids(w.rejected)),
  ]);
}

export function decodeResolutionWriting(bytes: Uint8Array): ResolutionWriting {
  const r = new ByteReader(bytes);
  r.readTag(RESOLUTION_TAG_BYTES);
  const inputs = decodeOidList(r);
  const resolutionLeaf = bytesToHex(r.readLengthPrefixed());
  const rejected = decodeOidList(r);
  r.requireExhausted();
  return { inputs, resolutionLeaf, rejected };
}
