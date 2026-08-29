/**
 * {<R1's red suite: identity for edits is per PROCESS, under a scope — "a
 * compiler run by a 'TS-builder' scope would look like 'TS-builder-bun', while
 * humans can also have defined scopes." The law this suite exists to keep
 * alive is decision 1's no-metadata rule stated positively: the process that
 * authored a micro-commit is named BESIDE it, in a process-writing, NEVER
 * inside it. Delete that separation and the killing case below dies — two
 * machines replaying the same edit under different process attribution would
 * stop minting the same micro-commit id. ^invariant ^why ^r1 ^b5>}
 *
 * {<UNWRAPPED_PROCESS is not a convenience label — it is the governance-legible
 * name §13's divergence disposition pins a residual to, and checkpoint.ts's own
 * suite asserts the literal string "unwrapped-process" against a real
 * divergence. This suite cross-pins that identity.ts's constant IS that string,
 * so the two modules cannot drift into two different names for one concept.
 * ^contract ^unwrapped-process ^cross-module>}
 *
 * {<CORRECTED (build contract §2.4, §2.5, §B.5, P2/P4): §B.5 enumerates THREE
 * auxiliary writings, not one — this suite already carried the process-writing;
 * MESSAGE-WRITING (tag `writ-msg`) and RESOLUTION-WRITING (tag `writ-res`) are
 * ADDED below, each with its own round-trip, its own determinism case, and its
 * own two negative probes (a truncated payload; bytes tagged as a different
 * writing class — "each carries its own tag so a reader can refuse a class it
 * does not know"). The process-writing itself gains the field it was missing:
 * `instant`, the RECORDED INSTANT of the save, "an ordinary field HERE
 * precisely because it is not in the micro-commit's identity... where the
 * clock lives so it never enters content identity" (§B.5). Every `store.save`
 * call below now also carries the pinned `instant` field and uses
 * `kind:"captured"` with a real operation list — these are tool-mediated edits
 * by a named process, the entry point decision 2 requires. ^contract ^corrected
 * ^p2 ^p4 ^three-writings>}
 */
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { execFileSync } from "node:child_process";
import { mkdtempSync, mkdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  decodeMessageWriting,
  decodeProcessWriting,
  decodeResolutionWriting,
  encodeMessageWriting,
  encodeProcessWriting,
  encodeResolutionWriting,
  processName,
  UNWRAPPED_PROCESS,
  type ProcessRef,
} from "../../src/native/identity.ts";
import { openStore, type CapturedOp, type Edit, type WritStore } from "../../src/native/anchor.ts";
import type { Oid } from "../../src/native/objects.ts";
import { hashObject } from "../../src/native/objects.ts";

// ─── the mechanical vacuity detector ────────────────────────────────────────

const declared: string[] = [];
const executed = new Set<string>();
function law(name: string, fn: () => void): void {
  // The detector keys executed cases by NAME, so two laws sharing a name
  // collapse into one Set entry and the count silently under-reports. That
  // happened here: three independently-passing laws in three describe blocks
  // were all called "the encoding is byte-identical on two independent
  // evaluations of the same fields", so 29 declared laws produced 27 keys and
  // NO implementation could pass the detector. The vacuity detector's own
  // bookkeeping was the vacuous part.
  //
  // Refusing the duplicate AT REGISTRATION is the fix rather than scoping the
  // key by describe block: a scoped key would have made the collision
  // survivable and invisible, and this way the next collision is a loud,
  // immediate failure naming the offending law.
  if (declared.includes(name)) {
    throw new Error(
      `law("${name}") is declared twice — the vacuity detector keys by name, so a duplicate makes its count under-report. Rename one.`,
    );
  }
  declared.push(name);
  test(name, () => {
    executed.add(name);
    fn();
  });
}

// ─── helpers ────────────────────────────────────────────────────────────────

const ZERO_OID: Oid = "0".repeat(64);
const b = (s: string): Uint8Array => new TextEncoder().encode(s);
const eqBytes = (x: Uint8Array, y: Uint8Array): boolean =>
  x.length === y.length && x.every((v, i) => v === y[i]);

/** A monotonic counter standing in for SaveInput.instant — caller-supplied per
 *  §2.5; nothing under native/ reads a clock. */
let clock = 1_700_000_000;
function nextInstant(): number {
  return clock++;
}

/** Builds a plausible captured op list turning `previous` into `next`, by a
 *  common-prefix/common-suffix reduction — the suite's own fixture
 *  construction, simulating what a real editing tool would report, never
 *  anything inside the store under test (decision 2 forbids a DERIVED diff
 *  only on writ's own identity path). */
function capturedOps(previous: Uint8Array, next: Uint8Array): CapturedOp[] {
  let prefix = 0;
  while (prefix < previous.length && prefix < next.length && previous[prefix] === next[prefix]) prefix++;
  const maxSuffix = Math.min(previous.length - prefix, next.length - prefix);
  let suffix = 0;
  while (suffix < maxSuffix && previous[previous.length - 1 - suffix] === next[next.length - 1 - suffix]) suffix++;
  const removed = previous.slice(prefix, previous.length - suffix);
  const inserted = next.slice(prefix, next.length - suffix);
  const ops: CapturedOp[] = [];
  if (removed.length > 0) ops.push({ kind: "remove", offset: prefix, bytes: removed });
  if (inserted.length > 0) ops.push({ kind: "insert", offset: prefix, bytes: inserted });
  return ops;
}
function captured(path: string, previous: string, next: string): Edit {
  return { path, kind: "captured", ops: capturedOps(b(previous), b(next)) };
}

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

// ─── R1: the process name formula ───────────────────────────────────────────

describe("processName (R1)", () => {
  law("a compiler scope formats as scope-runtime, exactly R1's own example", () => {
    expect(processName({ scope: "TS-builder", runtime: "bun" })).toBe("TS-builder-bun");
  });

  law("a human scope formats through the same rule, not a special case", () => {
    // "humans can also have defined scopes" — R1 states one formula for both
    // classes, not a branch. A human-authored ProcessRef must format identically
    // in shape to a tool-authored one.
    expect(processName({ scope: "Paula", runtime: "human" })).toBe("Paula-human");
    expect(processName({ scope: "John", runtime: "human" })).toBe("John-human");
  });

  law("the formula holds over many generated scope/runtime pairs", () => {
    const r = rng(0xbeef);
    const chars = "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789";
    const word = (n: number): string =>
      Array.from({ length: n }, () => chars[Math.floor(r() * chars.length)]).join("");
    for (let i = 0; i < 50; i++) {
      const scope = word(3 + Math.floor(r() * 10));
      const runtime = word(2 + Math.floor(r() * 8));
      expect(processName({ scope, runtime })).toBe(`${scope}-${runtime}`);
    }
  });
});

// ─── UNWRAPPED_PROCESS: reserved, distinct, and cross-pinned ────────────────

describe("UNWRAPPED_PROCESS is a distinct reserved name (R1, §13)", () => {
  law('UNWRAPPED_PROCESS equals the literal string checkpoint.ts\'s suite already asserts', () => {
    // checkpoint.test.ts: expect(cp.divergence!.correction!.process).toBe("unwrapped-process").
    // One name, one source of truth, checked from both sides.
    expect(UNWRAPPED_PROCESS).toBe("unwrapped-process");
  });

  law("no ordinary ProcessRef formats to UNWRAPPED_PROCESS", () => {
    const r = rng(0xdead);
    const chars = "abcdefghijklmnopqrstuvwxyz-";
    const word = (n: number): string =>
      Array.from({ length: n }, () => chars[Math.floor(r() * chars.length)]).join("");
    for (let i = 0; i < 100; i++) {
      const p: ProcessRef = { scope: word(2 + Math.floor(r() * 6)), runtime: word(2 + Math.floor(r() * 6)) };
      expect(processName(p)).not.toBe(UNWRAPPED_PROCESS);
    }
  });

  law("NEGATIVE: an adversarial ProcessRef that spells the reserved name via scope+runtime concatenation still does not collide", () => {
    // UNWRAPPED_PROCESS is "unwrapped-process". processName's own stated
    // formula is scope + "-" + runtime, so {scope:"unwrapped", runtime:"process"}
    // is exactly the input that would produce the reserved string under the
    // naive formula — this is the adversarial spelling attempt, and the law
    // holds only if processName (or the reserved name itself) is built to
    // survive it.
    const adversarial: ProcessRef[] = [
      { scope: "unwrapped", runtime: "process" },
      { scope: "UNWRAPPED", runtime: "PROCESS" },
      { scope: "unwrapped-process", runtime: "" },
      { scope: "", runtime: "unwrapped-process" },
      { scope: "un", runtime: "wrapped-process" },
    ];
    for (const p of adversarial) {
      expect(processName(p)).not.toBe(UNWRAPPED_PROCESS);
    }
  });
});

// ─── process-writing: round-trip, determinism, non-ASCII ───────────────────

describe("process-writing encoding (§2.4, §B.5)", () => {
  law("decode(encode(w)) is w, for a captured edit", () => {
    const w = { process: "TS-builder-bun", microCommit: ZERO_OID, capture: "captured" as const, instant: 1_700_000_000 };
    expect(decodeProcessWriting(encodeProcessWriting(w))).toEqual(w);
  });

  law("decode(encode(w)) is w, for a fallback-derived edit", () => {
    const w = { process: "Paula-human", microCommit: ZERO_OID, capture: "fallback" as const, instant: 1_700_000_001 };
    expect(decodeProcessWriting(encodeProcessWriting(w))).toEqual(w);
  });

  law("a non-ASCII process name round-trips as bytes", () => {
    const w = { process: "Δoc-π 日本語 scope", microCommit: ZERO_OID, capture: "fallback" as const, instant: 42 };
    expect(decodeProcessWriting(encodeProcessWriting(w))).toEqual(w);
  });

  law("a PROCESS-WRITING's encoding is byte-identical on two independent evaluations of the same fields", () => {
    // Stands in for two machines: same fields, same bytes, no ambient input —
    // exactly the determinism §B.5's "two machines, one id" law requires of
    // everything on the identity path, restated here for the auxiliary writing.
    const w = { process: "formatter-prettier", microCommit: ZERO_OID, capture: "captured" as const, instant: 7 };
    const once = encodeProcessWriting(w);
    const twice = encodeProcessWriting(w);
    expect(eqBytes(once, twice)).toBe(true);
  });

  law("round-trip holds over many generated process names, capture kinds, and instants", () => {
    const r = rng(0x1234);
    const chars = "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789-_";
    const word = (n: number): string =>
      Array.from({ length: n }, () => chars[Math.floor(r() * chars.length)]).join("");
    const hexOid = (): string =>
      Array.from({ length: 64 }, () => "0123456789abcdef"[Math.floor(r() * 16)]).join("");
    for (let i = 0; i < 60; i++) {
      const w = {
        process: word(3 + Math.floor(r() * 20)),
        microCommit: hexOid(),
        capture: (r() < 0.5 ? "captured" : "fallback") as "captured" | "fallback",
        instant: Math.floor(r() * 2_000_000_000),
      };
      expect(decodeProcessWriting(encodeProcessWriting(w))).toEqual(w);
    }
  });

  law("NEGATIVE: decodeProcessWriting refuses a truncated payload", () => {
    const bytes = encodeProcessWriting({
      process: "TS-builder-bun",
      microCommit: ZERO_OID,
      capture: "captured",
      instant: 1,
    });
    expect(() => decodeProcessWriting(bytes.slice(0, bytes.length - 3))).toThrow();
  });

  law("NEGATIVE: decodeProcessWriting refuses an unknown capture kind", () => {
    // Implementation-agnostic corruption: find where the two valid capture
    // encodings diverge byte-for-byte, then write a value that is neither, so
    // the probe does not depend on the exact wire layout.
    const captured_ = encodeProcessWriting({
      process: "p",
      microCommit: ZERO_OID,
      capture: "captured",
      instant: 1,
    });
    const fallback = encodeProcessWriting({
      process: "p",
      microCommit: ZERO_OID,
      capture: "fallback",
      instant: 1,
    });
    expect(captured_.length).toBe(fallback.length);
    let offset = -1;
    for (let i = 0; i < captured_.length; i++) {
      if (captured_[i] !== fallback[i]) {
        offset = i;
        break;
      }
    }
    expect(offset).toBeGreaterThanOrEqual(0);
    const corrupted = new Uint8Array(captured_);
    corrupted[offset] = 0xfe;
    expect(() => decodeProcessWriting(corrupted)).toThrow();
  });
});

// ─── message-writing: round-trip, determinism, non-ASCII, tag refusal ──────

describe("message-writing encoding (§2.4, §B.5)", () => {
  law("decode(encode(w)) is w", () => {
    const w = {
      checkpoint: ZERO_OID,
      author: "Paula <paula@x.invalid>",
      instant: 1_700_000_000,
      message: b("return: implemented the thing\n"),
    };
    const decoded = decodeMessageWriting(encodeMessageWriting(w));
    expect(decoded.checkpoint).toBe(w.checkpoint);
    expect(decoded.author).toBe(w.author);
    expect(decoded.instant).toBe(w.instant);
    expect(eqBytes(decoded.message, w.message)).toBe(true);
  });

  law("a CR-bearing message round-trips verbatim, CR included", () => {
    // §2.4: "the raw message bytes, verbatim, CR included."
    const w = {
      checkpoint: ZERO_OID,
      author: "Paula <paula@x.invalid>",
      instant: 1_700_000_001,
      message: b("line one\r\nline two\r\n"),
    };
    const decoded = decodeMessageWriting(encodeMessageWriting(w));
    expect(eqBytes(decoded.message, w.message)).toBe(true);
  });

  law("a non-ASCII author identity round-trips as bytes", () => {
    const w = {
      checkpoint: ZERO_OID,
      author: "Paula Müller <paula@x.invalid> 日本語",
      instant: 5,
      message: b("m\n"),
    };
    const decoded = decodeMessageWriting(encodeMessageWriting(w));
    expect(decoded.author).toBe(w.author);
    expect(eqBytes(decoded.message, w.message)).toBe(true);
  });

  law("a MESSAGE-WRITING's encoding is byte-identical on two independent evaluations of the same fields", () => {
    const w = { checkpoint: ZERO_OID, author: "W <w@x.invalid>", instant: 42, message: b("m\n") };
    expect(eqBytes(encodeMessageWriting(w), encodeMessageWriting(w))).toBe(true);
  });

  law("NEGATIVE: decodeMessageWriting refuses a truncated payload", () => {
    const bytes = encodeMessageWriting({
      checkpoint: ZERO_OID,
      author: "W <w@x.invalid>",
      instant: 1,
      message: b("m\n"),
    });
    expect(() => decodeMessageWriting(bytes.slice(0, bytes.length - 3))).toThrow();
  });

  law("NEGATIVE: decodeMessageWriting refuses bytes tagged as a different writing class", () => {
    // "each carries its own tag so a reader can refuse a class it does not
    // know" (§B.5) — proved with a REAL process-writing's own bytes, never a
    // hand-corrupted tag.
    const processBytes = encodeProcessWriting({
      process: "p",
      microCommit: ZERO_OID,
      capture: "captured",
      instant: 1,
    });
    expect(() => decodeMessageWriting(processBytes)).toThrow();
  });
});

// ─── resolution-writing: round-trip, canonical sort, tag refusal ───────────

describe("resolution-writing encoding (§2.4, §B.5, decision 8)", () => {
  const OID_A = "aa".repeat(32);
  const OID_B = "bb".repeat(32);
  const OID_C = "cc".repeat(32);
  const OID_D = "dd".repeat(32);

  law("decode(encode(w)) is w, with inputs and rejected already in sorted order", () => {
    const w = { inputs: [OID_A, OID_B] as const, resolutionLeaf: OID_C, rejected: [OID_A] };
    const decoded = decodeResolutionWriting(encodeResolutionWriting(w));
    expect(decoded.inputs).toEqual(w.inputs);
    expect(decoded.resolutionLeaf).toBe(w.resolutionLeaf);
    expect(decoded.rejected).toEqual(w.rejected);
  });

  law("the two input leaf oids are encoded in SORTED order regardless of construction order (§2.4)", () => {
    const w = { inputs: [OID_B, OID_A] as const, resolutionLeaf: OID_C, rejected: [] };
    const decoded = decodeResolutionWriting(encodeResolutionWriting(w));
    expect(decoded.inputs).toEqual([OID_A, OID_B]);
  });

  law("the rejected delta ids are encoded in SORTED order regardless of construction order (§2.4)", () => {
    const w = { inputs: [OID_A, OID_B] as const, resolutionLeaf: OID_C, rejected: [OID_D, OID_A] };
    const decoded = decodeResolutionWriting(encodeResolutionWriting(w));
    expect(decoded.rejected).toEqual([OID_A, OID_D]);
  });

  law("an empty rejected set round-trips — nothing was rejected", () => {
    const w = { inputs: [OID_A, OID_B] as const, resolutionLeaf: OID_C, rejected: [] };
    expect(decodeResolutionWriting(encodeResolutionWriting(w)).rejected).toEqual([]);
  });

  law("a RESOLUTION-WRITING's encoding is byte-identical on two independent evaluations of the same fields", () => {
    const w = { inputs: [OID_A, OID_B] as const, resolutionLeaf: OID_C, rejected: [OID_A] };
    expect(eqBytes(encodeResolutionWriting(w), encodeResolutionWriting(w))).toBe(true);
  });

  law("NEGATIVE: decodeResolutionWriting refuses a truncated payload", () => {
    const bytes = encodeResolutionWriting({ inputs: [OID_A, OID_B] as const, resolutionLeaf: OID_C, rejected: [] });
    expect(() => decodeResolutionWriting(bytes.slice(0, bytes.length - 3))).toThrow();
  });

  law("NEGATIVE: decodeResolutionWriting refuses bytes tagged as a different writing class", () => {
    const messageBytes = encodeMessageWriting({
      checkpoint: ZERO_OID,
      author: "W <w@x.invalid>",
      instant: 1,
      message: b("m\n"),
    });
    expect(() => decodeResolutionWriting(messageBytes)).toThrow();
  });
});

// ─── the killing case: identity excludes process; the writing does not ─────

describe("the killing case: process lives beside the micro-commit, never inside it (decision 1, §B.5)", () => {
  let repo: string;
  let store: WritStore;

  beforeAll(() => {
    repo = mkdtempSync(join(tmpdir(), "writ-identity-"));
    execFileSync("git", ["init", "--object-format=sha256", "-q", repo]);
    store = openStore(join(repo, ".git"));
  });
  afterAll(() => rmSync(repo, { recursive: true, force: true }));

  law("the same logical edit under two different processes mints the SAME micro-commit oid", () => {
    // "Beside, never inside." Delete that separation and this test dies: the
    // moment process leaks into identity bytes, two replays under different
    // attribution stop minting one id, and cross-machine determinism (§B.5's
    // T7) breaks for every process-attributed edit in the system.
    const dirA = join(repo, "process-a");
    mkdirSync(dirA, { recursive: true });
    const chainA = store.beginChain(dirA);
    const mcA = store.save(chainA, {
      process: processName({ scope: "TS-builder", runtime: "bun" }),
      instant: nextInstant(),
      edits: [captured("gen.ts", "", "export const x = 1;\n")],
    });

    const dirB = join(repo, "process-b");
    mkdirSync(dirB, { recursive: true });
    const chainB = store.beginChain(dirB);
    const mcB = store.save(chainB, {
      process: processName({ scope: "formatter", runtime: "prettier" }),
      instant: nextInstant(),
      edits: [captured("gen.ts", "", "export const x = 1;\n")],
    });

    expect(mcA).toBe(mcB);
  });

  law("the same logical edit under two different processes mints DIFFERENT process-writing oids", () => {
    const dirA = join(repo, "process-c");
    mkdirSync(dirA, { recursive: true });
    const chainA = store.beginChain(dirA);
    const mcA = store.save(chainA, {
      process: processName({ scope: "TS-builder", runtime: "bun" }),
      instant: nextInstant(),
      edits: [captured("gen2.ts", "", "export const y = 2;\n")],
    });

    const dirB = join(repo, "process-d");
    mkdirSync(dirB, { recursive: true });
    const chainB = store.beginChain(dirB);
    const mcB = store.save(chainB, {
      process: processName({ scope: "formatter", runtime: "prettier" }),
      instant: nextInstant(),
      edits: [captured("gen2.ts", "", "export const y = 2;\n")],
    });

    expect(mcA).toBe(mcB); // sanity: same identity precondition as the previous law

    const pwA = encodeProcessWriting({
      process: processName({ scope: "TS-builder", runtime: "bun" }),
      microCommit: mcA,
      capture: "captured",
      instant: 1,
    });
    const pwB = encodeProcessWriting({
      process: processName({ scope: "formatter", runtime: "prettier" }),
      microCommit: mcB,
      capture: "captured",
      instant: 1,
    });
    expect(hashObject("blob", pwA)).not.toBe(hashObject("blob", pwB));
  });

  law("the process-writing names the micro-commit's oid; the micro-commit's own bytes never name the process", () => {
    const dir = join(repo, "beside-not-inside");
    mkdirSync(dir, { recursive: true });
    const chain = store.beginChain(dir);
    const mc = store.save(chain, {
      process: processName({ scope: "TS-builder", runtime: "bun" }),
      instant: nextInstant(),
      edits: [captured("beside.ts", "", "export const z = 3;\n")],
    });
    const raw = store.objects.read(mc);
    const text = new TextDecoder().decode(raw.payload);
    // The micro-commit's own hashed bytes must not contain the process name.
    // (A safe check regardless of internal layout: "TS-builder" is a specific
    // ASCII token that random binary would not coincidentally decode to.)
    expect(text).not.toContain("TS-builder");
    const pw = encodeProcessWriting({
      process: processName({ scope: "TS-builder", runtime: "bun" }),
      microCommit: mc,
      capture: "captured",
      instant: 1,
    });
    // The process-writing, by contrast, DOES name both — verified by decoding
    // back rather than a raw text search, since the oid is plausibly stored as
    // 32 raw bytes (§2.2's convention) rather than as 64 hex characters, and a
    // substring check on decoded UTF-8 of binary data is not a safe probe.
    const decoded = decodeProcessWriting(pw);
    expect(decoded.process).toContain("TS-builder");
    expect(decoded.microCommit).toBe(mc);
  });
});

// ─── the detector ───────────────────────────────────────────────────────────

test("vacuity detector: every declared case actually executed", () => {
  expect(executed.size).toBe(declared.length);
  expect(declared.length).toBeGreaterThanOrEqual(29);
});
