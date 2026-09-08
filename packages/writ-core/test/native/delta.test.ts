/**
 * {<The delta algebra's red suite. Every case here pins a law ADR-0045 states
 * and the build contract's §7 matrix names; a case that cannot fail when its
 * guard is deleted is the program's own measured disease (57 of 94
 * guard-removing mutations survived on the blocked candidate), so every law
 * carries a NEGATIVE PROBE beside its happy path. ^invariant ^why>}
 *
 * {<The vacuity detector at the end is mechanical, not decorative: it compares
 * the set of cases that actually executed against the set declared, so a case
 * whose subject fails to load cannot pass by not running — the failure shape
 * behind "a suite that reports zero tests, making a threshold gate pass on
 * zero". ^contract ^anti-vacuity>}
 */
import { describe, expect, test } from "bun:test";
import {
  applyDelta,
  canonicalize,
  compose,
  decodeDelta,
  encodeDelta,
  identityDelta,
  invert,
  isCanonical,
  wholeContentReplace,
  type Delta,
  type Hunk,
} from "../../src/native/delta.ts";
import * as deltaModule from "../../src/native/delta.ts";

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

// ─── helpers ────────────────────────────────────────────────────────────────

const b = (s: string): Uint8Array => new TextEncoder().encode(s);
const s = (u: Uint8Array): string => new TextDecoder().decode(u);
const hunk = (offset: number, removed: string, inserted: string): Hunk => ({
  offset,
  removed: b(removed),
  inserted: b(inserted),
});
const eqBytes = (x: Uint8Array, y: Uint8Array): boolean =>
  x.length === y.length && x.every((v, i) => v === y[i]);

/** A tiny deterministic PRNG so property cases are reproducible across machines. */
function rng(seed: number): () => number {
  let x = seed >>> 0;
  return () => {
    x ^= x << 13;
    x >>>= 0;
    x ^= x >> 17;
    x ^= x << 5;
    x >>>= 0;
    return x / 0x1_0000_0000;
  };
}

/** Random edit of `content`, expressed as the delta a capturing tool would emit. */
function randomEdit(content: Uint8Array, r: () => number): Delta {
  const hunks: Hunk[] = [];
  let cursor = 0;
  while (cursor < content.length && r() < 0.6) {
    const skip = Math.floor(r() * Math.max(1, content.length - cursor));
    const start = cursor + skip;
    if (start >= content.length) break;
    const removeLen = Math.floor(r() * Math.min(5, content.length - start));
    const insertLen = Math.floor(r() * 5);
    let ins = "";
    for (let i = 0; i < insertLen; i++) ins += String.fromCharCode(97 + Math.floor(r() * 26));
    hunks.push({
      offset: start,
      removed: content.slice(start, start + removeLen),
      inserted: b(ins),
    });
    cursor = start + removeLen + 1;
  }
  return canonicalize(hunks);
}

// ─── §2.1 canonical form ────────────────────────────────────────────────────

describe("canonical form", () => {
  law("canonicalize is idempotent on every generated delta", () => {
    const r = rng(0x5eed);
    for (let i = 0; i < 200; i++) {
      const content = b("the quick brown fox jumps over the lazy dog".slice(0, 10 + (i % 30)));
      const d = randomEdit(content, r);
      const once = encodeDelta(canonicalize(d.hunks));
      const twice = encodeDelta(canonicalize(canonicalize(d.hunks).hunks));
      expect(eqBytes(once, twice)).toBe(true);
    }
  });

  law("canonicalize sorts by offset ascending", () => {
    const d = canonicalize([hunk(10, "a", "X"), hunk(2, "b", "Y")]);
    expect(d.hunks.map((h) => h.offset)).toEqual([2, 10]);
  });

  law("canonicalize drops hunks that remove nothing and insert nothing", () => {
    const d = canonicalize([hunk(0, "", ""), hunk(4, "z", "Z")]);
    expect(d.hunks.length).toBe(1);
    expect(d.hunks[0]!.offset).toBe(4);
  });

  law("canonicalize drops a hunk whose removed bytes equal its inserted bytes", () => {
    // A hunk that replaces X with X is a no-op that a capture stream can emit
    // (a save with no change, an editor rewriting a line to itself). Leaving it
    // in would make two encodings of one edit, and identity would stop being a
    // function of the edit.
    const d = canonicalize([hunk(2, "same", "same"), hunk(9, "z", "Z")]);
    expect(d.hunks.length).toBe(1);
    expect(d.hunks[0]!.offset).toBe(9);
  });

  law("canonicalize merges adjacent hunks", () => {
    // offset 3 removes 2 bytes, so the next hunk at 5 is adjacent and must fuse.
    const d = canonicalize([hunk(3, "cd", "X"), hunk(5, "ef", "Y")]);
    expect(d.hunks.length).toBe(1);
    expect(s(d.hunks[0]!.removed)).toBe("cdef");
    expect(s(d.hunks[0]!.inserted)).toBe("XY");
  });

  law("NEGATIVE: overlapping hunks are refused, never silently reconciled", () => {
    // 0..3 removes 3 bytes; a hunk at 1 overlaps it. Silently fixing this would
    // mint a delta for an edit nobody performed.
    expect(() => canonicalize([hunk(0, "abc", "X"), hunk(1, "bc", "Y")])).toThrow();
  });

  law("NEGATIVE: encodeDelta refuses a non-canonical delta", () => {
    const notCanonical: Delta = { hunks: [hunk(10, "a", "X"), hunk(2, "b", "Y")] };
    expect(isCanonical(notCanonical)).toBe(false);
    expect(() => encodeDelta(notCanonical)).toThrow();
  });

  law("NEGATIVE: decodeDelta refuses bytes whose offsets descend", () => {
    // Hand-built payload: two hunks, offsets 9 then 2. Nothing writ produces
    // looks like this; a decoder that accepts it accepts a second encoding of
    // one edit, and identity stops being a function of the edit.
    const raw = new Uint8Array(4 + 2 * (8 + 4 + 1 + 4 + 1));
    const view = new DataView(raw.buffer);
    let p = 0;
    view.setUint32(p, 2, false);
    p += 4;
    for (const [off, rem, ins] of [
      [9, 0x61, 0x58],
      [2, 0x62, 0x59],
    ] as const) {
      view.setBigUint64(p, BigInt(off), false);
      p += 8;
      view.setUint32(p, 1, false);
      p += 4;
      raw[p++] = rem;
      view.setUint32(p, 1, false);
      p += 4;
      raw[p++] = ins;
    }
    expect(() => decodeDelta(raw)).toThrow();
  });
});

// ─── application, inversion, groupoid closure ───────────────────────────────

describe("application and inversion", () => {
  law("the identity delta leaves content unchanged", () => {
    const c = b("unchanged");
    expect(eqBytes(applyDelta(identityDelta(), c), c)).toBe(true);
  });

  law("apply reproduces the edit the hunks describe", () => {
    const c = b("hello world");
    const d = canonicalize([hunk(6, "world", "there")]);
    expect(s(applyDelta(d, c))).toBe("hello there");
  });

  law("NEGATIVE: apply refuses when the removed bytes do not match the content", () => {
    const c = b("hello world");
    const wrong = canonicalize([hunk(6, "WORLD", "there")]);
    expect(() => applyDelta(wrong, c)).toThrow();
  });

  law("inv(inv(d)) is d, byte for byte", () => {
    const r = rng(0xc0ffee);
    for (let i = 0; i < 200; i++) {
      const content = b("abcdefghijklmnopqrstuvwxyz".slice(0, 6 + (i % 20)));
      const d = randomEdit(content, r);
      expect(eqBytes(encodeDelta(invert(invert(d))), encodeDelta(d))).toBe(true);
    }
  });

  law("inv(d) undoes d on real content", () => {
    const r = rng(0xbeef);
    for (let i = 0; i < 200; i++) {
      const content = b("abcdefghijklmnopqrstuvwxyz".slice(0, 6 + (i % 20)));
      const d = randomEdit(content, r);
      const forward = applyDelta(d, content);
      const back = applyDelta(invert(d), forward);
      expect(eqBytes(back, content)).toBe(true);
    }
  });

  law("d composed with its inverse canonicalizes to the identity", () => {
    const r = rng(0xf00d);
    for (let i = 0; i < 100; i++) {
      const content = b("abcdefghijklmnopqrstuvwxyz".slice(0, 6 + (i % 20)));
      const d = randomEdit(content, r);
      const round = compose(d, invert(d));
      expect(round.hunks.length).toBe(0);
    }
  });
});

// ─── composition ────────────────────────────────────────────────────────────

describe("composition", () => {
  law("compose(d1, d2) equals applying d1 then d2", () => {
    const r = rng(0x1234);
    for (let i = 0; i < 200; i++) {
      const c0 = b("the quick brown fox".slice(0, 8 + (i % 11)));
      const d1 = randomEdit(c0, r);
      const c1 = applyDelta(d1, c0);
      const d2 = randomEdit(c1, r);
      const c2 = applyDelta(d2, c1);
      expect(eqBytes(applyDelta(compose(d1, d2), c0), c2)).toBe(true);
    }
  });

  law("composition is associative up to canonical form", () => {
    const r = rng(0xabcd);
    for (let i = 0; i < 100; i++) {
      const c0 = b("the quick brown fox jumps".slice(0, 10 + (i % 14)));
      const d1 = randomEdit(c0, r);
      const c1 = applyDelta(d1, c0);
      const d2 = randomEdit(c1, r);
      const c2 = applyDelta(d2, c1);
      const d3 = randomEdit(c2, r);
      const left = encodeDelta(compose(compose(d1, d2), d3));
      const right = encodeDelta(compose(d1, compose(d2, d3)));
      expect(eqBytes(left, right)).toBe(true);
    }
  });

  law("compose materializes no intermediate content", () => {
    // Offsets a gigabyte apart: a compose that built the intermediate buffer
    // would allocate ~1 GB and blow the time budget. This is the killing probe
    // for decision 3(a) — "computable without materializing intermediates".
    const far = 1 << 30;
    const d1 = canonicalize([hunk(0, "a", "AA"), hunk(far, "b", "BB")]);
    const d2 = canonicalize([hunk(1, "A", "Z")]);
    const t0 = performance.now();
    const composed = compose(d1, d2);
    const ms = performance.now() - t0;
    expect(composed.hunks.length).toBeGreaterThan(0);
    expect(ms).toBeLessThan(50);
  });

  law("compose takes exactly two deltas and no content", () => {
    expect(compose.length).toBe(2);
  });

  law("the composite of invertibles is invertible (groupoid closure)", () => {
    const r = rng(0x9999);
    for (let i = 0; i < 100; i++) {
      const c0 = b("abcdefghijklmnop".slice(0, 6 + (i % 10)));
      const d1 = randomEdit(c0, r);
      const c1 = applyDelta(d1, c0);
      const d2 = randomEdit(c1, r);
      const composed = compose(d1, d2);
      const c2 = applyDelta(composed, c0);
      expect(eqBytes(applyDelta(invert(composed), c2), c0)).toBe(true);
    }
  });
});

// ─── the pinned fallback, and the totality law ──────────────────────────────

describe("the pinned fallback (decision 2b)", () => {
  law("wholeContentReplace is the single hunk at offset zero", () => {
    const d = wholeContentReplace(b("old"), b("new"));
    expect(d.hunks.length).toBe(1);
    expect(d.hunks[0]!.offset).toBe(0);
    expect(s(d.hunks[0]!.removed)).toBe("old");
    expect(s(d.hunks[0]!.inserted)).toBe("new");
  });

  law("a new file's first delta is the whole-content insert", () => {
    const d = wholeContentReplace(new Uint8Array(0), b("brand new"));
    expect(d.hunks.length).toBe(1);
    expect(d.hunks[0]!.removed.length).toBe(0);
    expect(s(d.hunks[0]!.inserted)).toBe("brand new");
  });

  law("a delete mints the tombstone shape", () => {
    const d = wholeContentReplace(b("gone"), new Uint8Array(0));
    expect(d.hunks.length).toBe(1);
    expect(d.hunks[0]!.inserted.length).toBe(0);
  });

  law("the fallback is byte-identical on two independent evaluations", () => {
    // Stands in for two machines: same inputs, same encoding, no ambient input.
    const one = encodeDelta(wholeContentReplace(b("payload ÿ"), b("after")));
    const two = encodeDelta(wholeContentReplace(b("payload ÿ"), b("after")));
    expect(eqBytes(one, two)).toBe(true);
  });

  law("binary and non-UTF-8 bytes survive round-trip untouched", () => {
    const hostile = new Uint8Array([0x00, 0xff, 0xfe, 0x80, 0x41, 0x0d, 0x0a]);
    const d = wholeContentReplace(new Uint8Array(0), hostile);
    const round = decodeDelta(encodeDelta(d));
    expect(eqBytes(applyDelta(round, new Uint8Array(0)), hostile)).toBe(true);
  });
});

// ─── the wire encoding ──────────────────────────────────────────────────────

describe("wire encoding (§2.1)", () => {
  law("decode(encode(d)) is d", () => {
    const r = rng(0x2468);
    for (let i = 0; i < 200; i++) {
      const content = b("abcdefghijklmnopqrst".slice(0, 6 + (i % 14)));
      const d = randomEdit(content, r);
      expect(eqBytes(encodeDelta(decodeDelta(encodeDelta(d))), encodeDelta(d))).toBe(true);
    }
  });

  law("the header is a big-endian u32 hunk count", () => {
    const d = canonicalize([hunk(1, "a", "X"), hunk(5, "b", "Y")]);
    const raw = encodeDelta(d);
    const view = new DataView(raw.buffer, raw.byteOffset, raw.byteLength);
    expect(view.getUint32(0, false)).toBe(2);
  });

  law("the identity delta encodes to exactly four zero bytes", () => {
    expect(eqBytes(encodeDelta(identityDelta()), new Uint8Array([0, 0, 0, 0]))).toBe(true);
  });

  law("NEGATIVE: decodeDelta refuses a truncated payload", () => {
    const raw = encodeDelta(canonicalize([hunk(0, "abc", "XYZ")]));
    expect(() => decodeDelta(raw.slice(0, raw.length - 3))).toThrow();
  });
});

// ─── the totality law: no derived diff is ever identity-bearing ─────────────

describe("identity totality (decision 2)", () => {
  law("the module exports exactly the pinned surface and no diff function", () => {
    // An exact-set pin. A `diff(a, b)` export would make a DERIVED delta
    // reachable on the identity path, which is the one thing decision 2 forbids
    // "under any circumstance". Additions are as loud as removals here.
    const actual = Object.keys(deltaModule).sort();
    expect(actual).toEqual(
      [
        "applyDelta",
        "canonicalize",
        "compose",
        "decodeDelta",
        "encodeDelta",
        "identityDelta",
        "invert",
        "isCanonical",
        "wholeContentReplace",
      ].sort(),
    );
  });
});

// ─── the detector ───────────────────────────────────────────────────────────

test("vacuity detector: every declared case actually executed", () => {
  expect(executed.size).toBe(declared.length);
  expect(declared.length).toBeGreaterThanOrEqual(24);
});
