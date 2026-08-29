/**
 * {<The micro-commit's red suite. ADR-0045 decision 1 replaces D2's full-content
 * NodeWriting with an immutable, content-addressed git blob holding a map keyed
 * by path, whose values are invertible byte-level deltas — "one process action
 * producing edits to five files is ONE micro-commit with five keys ... not five
 * per-file nodes." The identity-bearing bytes are enumerated exhaustively in
 * §2.2 of the build contract and decision 1: magic, schema version, base
 * checkpoint oid, predecessor oid, then sorted path entries. NOTHING ELSE — in
 * particular no clock, author, message, repository path, transport fact,
 * process name, scope name, run id, or session id, which is ADR-0039's
 * no-metadata law restated in force. Every case here pins one of those bytes or
 * one of those exclusions, with a NEGATIVE probe beside every happy path, per
 * the program's own measured disease (57 of 94 guard-removing mutations
 * survived on the blocked candidate). ^invariant ^why>}
 *
 * {<Entry order is memcmp on raw path bytes, never any locale collation — "A
 * localeCompare sort is a mutation that must kill this suite" (build contract
 * §7). The hostile-bytes case below is chosen because it is stronger than a
 * mere order flip: the two paths are NOT valid UTF-8, so any comparator that
 * must decode to text first cannot even tell them apart (they decode to the
 * identical replacement-character string), while memcmp orders them cleanly.
 * ^contract ^memcmp>}
 *
 * {<The vacuity detector at the end is mechanical: it compares the set of cases
 * that actually executed against the set declared, so a case whose subject
 * fails to load cannot pass by not running. ^contract ^anti-vacuity>}
 */
import { describe, expect, test } from "bun:test";
import {
  canonicalize,
  encodeDelta,
  identityDelta,
  type Delta,
  type Hunk,
} from "../../src/native/delta.ts";
import { hashObject } from "../../src/native/objects.ts";
import {
  MICROCOMMIT_MAGIC,
  ZERO_OID,
  decodeMicroCommit,
  encodeMicroCommit,
  microCommitOid,
  type MicroCommit,
  type MicroCommitEntry,
} from "../../src/native/microcommit.ts";
import * as microcommitModule from "../../src/native/microcommit.ts";

// ─── the mechanical vacuity detector ────────────────────────────────────────

const declared: string[] = [];
const executed = new Set<string>();
function law(name: string, fn: () => void): void {
  declared.push(name);
  test(name, () => {
    executed.add(name);
    fn();
  });
}

// ─── byte helpers ───────────────────────────────────────────────────────────

const b = (s: string): Uint8Array => new TextEncoder().encode(s);
const eqBytes = (x: Uint8Array, y: Uint8Array): boolean =>
  x.length === y.length && x.every((v, i) => v === y[i]);
const hunk = (offset: number, removed: string, inserted: string): Hunk => ({
  offset,
  removed: b(removed),
  inserted: b(inserted),
});

function u16(n: number): Uint8Array {
  const out = new Uint8Array(2);
  new DataView(out.buffer).setUint16(0, n, false);
  return out;
}
function u32(n: number): Uint8Array {
  const out = new Uint8Array(4);
  new DataView(out.buffer).setUint32(0, n, false);
  return out;
}
function concatBytes(...parts: Uint8Array[]): Uint8Array {
  let len = 0;
  for (const p of parts) len += p.length;
  const out = new Uint8Array(len);
  let o = 0;
  for (const p of parts) {
    out.set(p, o);
    o += p.length;
  }
  return out;
}

/** A raw entry, hand-built without going through encodeMicroCommit's own validation. */
function rawEntry(pathBytes: Uint8Array, mode: number, delta: Delta = identityDelta()): Uint8Array {
  return concatBytes(u32(pathBytes.length), pathBytes, u32(mode), encodeDelta(delta));
}
/** A raw micro-commit payload, hand-built byte by byte — the tool for negative probes
 * that must exercise decodeMicroCommit directly rather than via encodeMicroCommit,
 * which is expected to refuse the very inputs these probes construct. */
function rawMicroCommit(entries: Uint8Array[], schemaVersion = 1): Uint8Array {
  return concatBytes(
    MICROCOMMIT_MAGIC,
    u16(schemaVersion),
    new Uint8Array(32), // baseCheckpoint = zero oid
    new Uint8Array(32), // predecessor = zero oid
    u32(entries.length),
    ...entries,
  );
}

const FAKE_OID = "ab".repeat(32); // 64 hex chars — NOT the zero oid, so raw-byte slicing is meaningful
function simpleEntry(path: string, mode = 0o100644): MicroCommitEntry {
  return { path: b(path), mode, delta: identityDelta() };
}
function simpleMC(overrides?: Partial<MicroCommit>): MicroCommit {
  return { baseCheckpoint: ZERO_OID, predecessor: ZERO_OID, entries: [simpleEntry("a.txt")], ...overrides };
}

// two non-UTF-8 paths that decode (lossily) to the IDENTICAL replacement-char
// string, so any comparator built on decoded text cannot distinguish them —
// while memcmp orders them cleanly (0x80 < 0xff).
const HOSTILE_LOW = new Uint8Array([0x61, 0x80]);
const HOSTILE_HIGH = new Uint8Array([0x61, 0xff]);

// ─── §2.2 the wire encoding ─────────────────────────────────────────────────

describe("the wire encoding (§2.2)", () => {
  law('the magic is exactly "writ-mc" plus a NUL byte, eight bytes', () => {
    expect(MICROCOMMIT_MAGIC.length).toBe(8);
    expect(eqBytes(MICROCOMMIT_MAGIC, concatBytes(b("writ-mc"), new Uint8Array([0x00])))).toBe(true);
    const bytes = encodeMicroCommit(simpleMC());
    expect(eqBytes(bytes.slice(0, 8), MICROCOMMIT_MAGIC)).toBe(true);
  });

  law("schemaVersion is encoded as a big-endian u16 equal to 1", () => {
    const bytes = encodeMicroCommit(simpleMC());
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    expect(view.getUint16(MICROCOMMIT_MAGIC.length, false)).toBe(1);
  });

  law("baseCheckpoint and predecessor are each exactly 32 raw bytes, never hex text", () => {
    const bytes = encodeMicroCommit(simpleMC({ baseCheckpoint: FAKE_OID, predecessor: FAKE_OID }));
    const off = MICROCOMMIT_MAGIC.length + 2;
    const baseCheckpointBytes = bytes.slice(off, off + 32);
    const predecessorBytes = bytes.slice(off + 32, off + 64);
    // If oids were stored as 64 ASCII hex CHARACTERS instead of 32 raw bytes,
    // this slice would be twice as long and would read as alternating 'a'/'b'
    // (0x61/0x62) rather than the constant byte value 0xab.
    expect(baseCheckpointBytes.length).toBe(32);
    expect(predecessorBytes.length).toBe(32);
    expect([...baseCheckpointBytes].every((byte) => byte === 0xab)).toBe(true);
    expect([...predecessorBytes].every((byte) => byte === 0xab)).toBe(true);
  });

  law("entryCount is a big-endian u32 equal to the number of entries", () => {
    const mc = simpleMC({ entries: [simpleEntry("a.txt"), simpleEntry("b.txt"), simpleEntry("c.txt")] });
    const bytes = encodeMicroCommit(mc);
    const off = MICROCOMMIT_MAGIC.length + 2 + 32 + 32;
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    expect(view.getUint32(off, false)).toBe(3);
  });

  law("decode(encode(m)) round-trips structurally", () => {
    const mc: MicroCommit = {
      baseCheckpoint: FAKE_OID,
      predecessor: FAKE_OID,
      entries: [
        { path: b("a.txt"), mode: 0o100644, delta: identityDelta() },
        { path: b("b.txt"), mode: 0o100755, delta: canonicalize([hunk(0, "old", "new")]) },
      ],
    };
    const decoded = decodeMicroCommit(encodeMicroCommit(mc));
    expect(decoded.baseCheckpoint).toBe(mc.baseCheckpoint);
    expect(decoded.predecessor).toBe(mc.predecessor);
    expect(decoded.entries.length).toBe(mc.entries.length);
    for (let i = 0; i < mc.entries.length; i++) {
      expect(eqBytes(decoded.entries[i]!.path, mc.entries[i]!.path)).toBe(true);
      expect(decoded.entries[i]!.mode).toBe(mc.entries[i]!.mode);
      expect(eqBytes(encodeDelta(decoded.entries[i]!.delta), encodeDelta(mc.entries[i]!.delta))).toBe(true);
    }
  });

  law("the zero oid is legal for baseCheckpoint — a chain preceding any commit", () => {
    const mc = simpleMC({ baseCheckpoint: ZERO_OID });
    const decoded = decodeMicroCommit(encodeMicroCommit(mc));
    expect(decoded.baseCheckpoint).toBe(ZERO_OID);
    const bytes = encodeMicroCommit(mc);
    const off = MICROCOMMIT_MAGIC.length + 2;
    expect([...bytes.slice(off, off + 32)].every((byte) => byte === 0)).toBe(true);
  });

  law("the zero oid is legal for predecessor — a chain's first micro-commit", () => {
    const mc = simpleMC({ predecessor: ZERO_OID });
    const decoded = decodeMicroCommit(encodeMicroCommit(mc));
    expect(decoded.predecessor).toBe(ZERO_OID);
    const bytes = encodeMicroCommit(mc);
    const off = MICROCOMMIT_MAGIC.length + 2 + 32;
    expect([...bytes.slice(off, off + 32)].every((byte) => byte === 0)).toBe(true);
  });
});

// ─── decision 1: one process action, one object ─────────────────────────────

describe("one process action mints one object, not one per path (decision 1)", () => {
  law("five edited paths mint one micro-commit object with five entries", () => {
    const paths = ["a.ts", "b.ts", "c.ts", "d.ts", "e.ts"];
    const mc = simpleMC({ entries: paths.map((p) => simpleEntry(p)) });
    const bytes = encodeMicroCommit(mc);
    const oid = microCommitOid(mc);
    expect(oid).toMatch(/^[0-9a-f]{64}$/);
    const decoded = decodeMicroCommit(bytes);
    expect(decoded.entries.length).toBe(5);
    // ONE hashObject call over the WHOLE structure produces the micro-commit's
    // oid — there is no per-path oid anywhere in this API.
    expect(hashObject("blob", bytes)).toBe(oid);
  });

  law("the module exposes no per-entry identity function — only microCommitOid, over the whole object", () => {
    const actual = Object.keys(microcommitModule).sort();
    expect(actual).toEqual(
      ["MICROCOMMIT_MAGIC", "ZERO_OID", "decodeMicroCommit", "encodeMicroCommit", "microCommitOid"].sort(),
    );
  });
});

// ─── entry order: memcmp on raw path bytes, never locale ────────────────────

describe("entries sorted by raw path bytes, memcmp order (§2.2)", () => {
  law("entries already in memcmp order round-trip in that order", () => {
    const paths = ["a.ts", "b.ts", "m.ts"];
    const mc = simpleMC({ entries: paths.map((p) => simpleEntry(p)) });
    const decoded = decodeMicroCommit(encodeMicroCommit(mc));
    expect(decoded.entries.map((e) => new TextDecoder().decode(e.path))).toEqual(paths);
  });

  law("memcmp orders two paths a text comparator cannot even distinguish", () => {
    // Self-verifying: prove the disagreement exists before relying on it.
    const decodedLow = new TextDecoder().decode(HOSTILE_LOW);
    const decodedHigh = new TextDecoder().decode(HOSTILE_HIGH);
    expect(decodedLow).toBe(decodedHigh); // both lossy-decode to "a�" — indistinguishable as text
    expect(decodedLow.localeCompare(decodedHigh)).toBe(0); // a locale comparator sees no difference at all
    // memcmp sees a real difference: 0x80 < 0xff, so HOSTILE_LOW < HOSTILE_HIGH.
    const mc = simpleMC({
      entries: [
        { path: HOSTILE_LOW, mode: 0o100644, delta: identityDelta() },
        { path: HOSTILE_HIGH, mode: 0o100644, delta: identityDelta() },
      ],
    });
    const decoded = decodeMicroCommit(encodeMicroCommit(mc));
    expect(eqBytes(decoded.entries[0]!.path, HOSTILE_LOW)).toBe(true);
    expect(eqBytes(decoded.entries[1]!.path, HOSTILE_HIGH)).toBe(true);
  });

  law("NEGATIVE: the reverse order is refused, proving the check is not locale-based", () => {
    // A localeCompare-based validator sees HOSTILE_LOW and HOSTILE_HIGH as EQUAL
    // (comparator returns 0) and would therefore accept them in either order.
    // memcmp accepts only the ascending-by-raw-bytes order.
    const mc = simpleMC({
      entries: [
        { path: HOSTILE_HIGH, mode: 0o100644, delta: identityDelta() },
        { path: HOSTILE_LOW, mode: 0o100644, delta: identityDelta() },
      ],
    });
    expect(() => encodeMicroCommit(mc)).toThrow();
  });

  law("NEGATIVE: encodeMicroCommit refuses entries not sorted by raw path bytes", () => {
    const mc = simpleMC({ entries: [simpleEntry("b.ts"), simpleEntry("a.ts")] });
    expect(() => encodeMicroCommit(mc)).toThrow();
  });

  law("NEGATIVE: decodeMicroCommit refuses a hand-built payload with unsorted entries", () => {
    const raw = rawMicroCommit([rawEntry(b("b.ts"), 0o100644), rawEntry(b("a.ts"), 0o100644)]);
    expect(() => decodeMicroCommit(raw)).toThrow();
  });
});

// ─── ADR-0039's no-metadata law ──────────────────────────────────────────────

describe("identity excludes every ambient field (ADR-0039 no-metadata law)", () => {
  law("encodeMicroCommit and microCommitOid each take exactly one argument: the logical object", () => {
    // No second "context" parameter exists for a caller to smuggle a clock,
    // hostname, process name, scope name, run id, or session id into identity.
    expect(encodeMicroCommit.length).toBe(1);
    expect(microCommitOid.length).toBe(1);
  });

  law("the same logical micro-commit is byte-identical across five simulated machines", () => {
    const build = (): MicroCommit => ({
      baseCheckpoint: ZERO_OID,
      predecessor: ZERO_OID,
      entries: [{ path: b("src/index.ts"), mode: 0o100644, delta: canonicalize([hunk(4, "old", "new")]) }],
    });

    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const os = require("node:os") as typeof import("node:os");
    const originalHostname = os.hostname;
    const originalNow = Date.now;
    const originalTZ = process.env.TZ;

    type Machine = {
      // narrative fields only — NEVER passed to encodeMicroCommit/microCommitOid,
      // because the prior law already proved there is no parameter for them.
      hostname: string;
      tz: string;
      clockMs: number;
      processName: string;
      scopeName: string;
      runId: string;
      sessionId: string;
    };
    const machines: Machine[] = [
      {
        hostname: "build-01.local",
        tz: "UTC",
        clockMs: 1_700_000_000_000,
        processName: "TS-builder-bun",
        scopeName: "TS-builder",
        runId: "run-aaa",
        sessionId: "sess-aaa",
      },
      {
        hostname: "laptop-sarthak",
        tz: "America/Los_Angeles",
        clockMs: 1_800_000_000_000,
        processName: "paula",
        scopeName: "human-paula",
        runId: "run-bbb",
        sessionId: "sess-bbb",
      },
      {
        hostname: "ci-runner-9",
        tz: "Asia/Kolkata",
        clockMs: 999_999_999,
        processName: "TS-builder-bun",
        scopeName: "TS-builder",
        runId: "run-ccc",
        sessionId: "sess-ccc",
      },
      {
        hostname: "box.hetzner",
        tz: "Europe/Berlin",
        clockMs: 1_650_000_000_000,
        processName: "fable-executor",
        scopeName: "fable",
        runId: "run-ddd",
        sessionId: "sess-ddd",
      },
      { hostname: "", tz: "", clockMs: 0, processName: "", scopeName: "", runId: "", sessionId: "" },
    ];

    const results: { bytes: Uint8Array; oid: string }[] = [];
    try {
      for (const m of machines) {
        os.hostname = () => m.hostname;
        Date.now = () => m.clockMs;
        process.env.TZ = m.tz;
        void m.processName;
        void m.scopeName;
        void m.runId;
        void m.sessionId;
        const mc = build();
        results.push({ bytes: encodeMicroCommit(mc), oid: microCommitOid(mc) });
      }
    } finally {
      os.hostname = originalHostname;
      Date.now = originalNow;
      if (originalTZ === undefined) delete process.env.TZ;
      else process.env.TZ = originalTZ;
    }

    expect(results.length).toBe(machines.length);
    for (const r of results) {
      expect(eqBytes(r.bytes, results[0]!.bytes)).toBe(true);
      expect(r.oid).toBe(results[0]!.oid);
    }
  });
});

// ─── mode is part of identity ────────────────────────────────────────────────

describe("mode is part of identity (§2.2 entry, item iv)", () => {
  law("changing only the mode changes the micro-commit oid", () => {
    const a = simpleMC({ entries: [{ path: b("run.sh"), mode: 0o100644, delta: identityDelta() }] });
    const c = simpleMC({ entries: [{ path: b("run.sh"), mode: 0o100755, delta: identityDelta() }] });
    expect(microCommitOid(a)).not.toBe(microCommitOid(c));
  });
});

// ─── non-UTF-8 fidelity ───────────────────────────────────────────────────────

describe("non-UTF-8 payload fidelity", () => {
  law("a non-UTF-8 path round-trips as raw bytes, never text-decoded", () => {
    const hostile = new Uint8Array([0x61, 0xff, 0xfe, 0x80, 0xc0]);
    const mc = simpleMC({ entries: [{ path: hostile, mode: 0o100644, delta: identityDelta() }] });
    const decoded = decodeMicroCommit(encodeMicroCommit(mc));
    expect(eqBytes(decoded.entries[0]!.path, hostile)).toBe(true);
  });
});

// ─── malformed wire payloads: negative probes ───────────────────────────────

describe("malformed wire payloads are refused (negative probes)", () => {
  law("NEGATIVE: decoding refuses a wrong magic", () => {
    const bytes = encodeMicroCommit(simpleMC());
    const corrupted = bytes.slice();
    corrupted[0] = 0x58; // 'X' instead of 'w'
    expect(() => decodeMicroCommit(corrupted)).toThrow();
  });

  law("NEGATIVE: decoding refuses an unknown schemaVersion", () => {
    const bytes = encodeMicroCommit(simpleMC());
    const corrupted = bytes.slice();
    const view = new DataView(corrupted.buffer, corrupted.byteOffset, corrupted.byteLength);
    view.setUint16(MICROCOMMIT_MAGIC.length, 2, false); // version 2 does not exist
    expect(() => decodeMicroCommit(corrupted)).toThrow();
  });

  law("NEGATIVE: decoding refuses a truncated payload", () => {
    const bytes = encodeMicroCommit(simpleMC());
    expect(() => decodeMicroCommit(bytes.slice(0, bytes.length - 2))).toThrow();
  });

  law("NEGATIVE: encodeMicroCommit refuses a path containing a NUL byte", () => {
    const hostileNul = new Uint8Array([0x61, 0x00, 0x62]);
    const mc = simpleMC({ entries: [{ path: hostileNul, mode: 0o100644, delta: identityDelta() }] });
    expect(() => encodeMicroCommit(mc)).toThrow();
  });

  law("NEGATIVE: decodeMicroCommit refuses a hand-built payload whose path contains a NUL byte", () => {
    const hostileNul = new Uint8Array([0x61, 0x00, 0x62]);
    const raw = rawMicroCommit([rawEntry(hostileNul, 0o100644)]);
    expect(() => decodeMicroCommit(raw)).toThrow();
  });
});

// ─── stored as a git blob (§B.3) ─────────────────────────────────────────────

describe("stored as a git blob (§B.3)", () => {
  law("the micro-commit's oid equals hashObject('blob', its own encoded bytes)", () => {
    const mc = simpleMC({
      baseCheckpoint: FAKE_OID,
      entries: [simpleEntry("a.txt"), simpleEntry("b.txt")],
    });
    const bytes = encodeMicroCommit(mc);
    expect(microCommitOid(mc)).toBe(hashObject("blob", bytes));
  });
});

// ─── the detector ────────────────────────────────────────────────────────────

test("vacuity detector: every declared case actually executed", () => {
  expect(executed.size).toBe(declared.length);
  expect(declared.length).toBeGreaterThanOrEqual(20);
});
