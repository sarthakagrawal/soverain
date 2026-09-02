/**
 * {<The build contract's §6: the two measured killers this design claims to
 * remove BY CONSTRUCTION, and a claim of that shape is worthless without a
 * measurement. Killer 1 was a desk version built as the full member list plus
 * one — 18 -> 50 -> 154 ms per append and 0.8 -> 1.9 -> 5.0 MB of version
 * objects at 100 -> 200 -> 400 records, a factor of 8.5 across a 4x size range.
 * Killer 2 was whole-history re-projection on read — 21 ms -> 118,401 ms, roughly
 * 8.4*n^2 git spawns for a five-entry history query. This suite fits a curve at
 * three sizes for each and rejects the quadratic shape by DATA, not by argument.
 * ^invariant ^why ^contract-6>}
 *
 * {<Every number this suite asserts is also printed, in a stable greppable
 * format, because the program's rule is "quote the run behind any number, or do
 * not quote a number" — a red run's own console output must let a human read the
 * actual curve without re-running anything. Shape assertions additionally
 * append the full curve to the failure message itself, since a bare
 * "expected < 3, got 6.2" throws away exactly the number a reviewer needs.
 * ^contract ^measured-not-eyeballed>}
 *
 * {<CORRECTED (build contract §2.5, §6): every `save`/`mintCheckpoint` call now
 * carries the pinned `instant`/`author` fields and uses `kind:"captured"` with a
 * real operation list — the successive line replacements below share a common
 * prefix and suffix (only the line number differs), so the captured op the
 * suite's own fixture reports is a small, realistic in-place edit, not a
 * whole-file replace.
 *
 * THE GATE IS NOW NUMERIC (§6, AD3): per-append cost at the largest size
 * divided by per-append cost at the smallest must be <= 1.5 across a 16x range
 * (was: an unpinned "<3x" threshold), and total bytes must grow <= 20x across
 * that same range (was: "<6x" — linear would be 16x; the allowance is for
 * per-object overhead, and the measured quadratic shape §6 rejects would be
 * ~256x at a full 16x range; the pre-amendment anchor-tree defect actually
 * MEASURED 29.9x over exactly this range, per §9's Leg 2 adverse finding).
 *
 * SIZES: §6's own canonical sizes are 1000/4000/16000. This suite uses
 * 500/2000/8000 instead — THE SAME 16x range, scaled down by 2x — because the
 * growth sweep below also performs a full recursive stat() walk of
 * `.git/objects` at each of the three sample points (`dirSizeBytes`), and doing
 * that walk against tens of thousands of loose objects, three times, in a suite
 * developers re-run continuously during iterative implementation work, risked
 * pushing this suite's own wall-clock time past the ~3 minute bound the
 * contract allows trading a smaller size for. The 16x RATIO — the only thing
 * either numeric gate actually measures — is preserved exactly; only the
 * absolute scale is smaller. This is a judgment call made without a real
 * implementation to time against (none exists yet); it is named here rather
 * than silently applied. ^contract ^corrected ^numeric-gate ^ad3 ^sizes-deviation>}
 */
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { openStore, type CapturedOp, type Edit, type WritStore } from "../../src/native/anchor.ts";
import { CheckpointKind, mintCheckpoint } from "../../src/native/checkpoint.ts";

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

// ─── fixture ────────────────────────────────────────────────────────────────

let repo: string;
let store: WritStore;

beforeAll(() => {
  repo = mkdtempSync(join(tmpdir(), "writ-bench-"));
  execFileSync("git", ["init", "--object-format=sha256", "-q", repo]);
  store = openStore(join(repo, ".git"));
});
afterAll(() => rmSync(repo, { recursive: true, force: true }));

// ─── helpers ────────────────────────────────────────────────────────────────

const b = (s: string): Uint8Array => new TextEncoder().encode(s);
const CP_AUTHOR = "W <w@x.invalid>";

/** A monotonic counter standing in for SaveInput.instant / a checkpoint
 *  request's instant — both caller-supplied per §2.5; nothing under native/
 *  reads a clock. */
let clock = 1_700_000_000;
function nextInstant(): number {
  return clock++;
}

/** Builds a plausible captured op list turning `previous` into `next`, by a
 *  common-prefix/common-suffix reduction to a single remove+insert pair — the
 *  suite's own fixture construction, simulating what a real editing tool would
 *  report, never anything inside the store under test. */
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

/** Recursive byte size of everything under `root`, native `fs` only — no `du`
 *  subprocess, so measuring bytes never itself violates the zero-subprocess law
 *  it is adjacent to. */
function dirSizeBytes(root: string): number {
  let total = 0;
  const walk = (p: string): void => {
    for (const entry of readdirSync(p, { withFileTypes: true })) {
      const abs = join(p, entry.name);
      if (entry.isDirectory()) walk(abs);
      else total += statSync(abs).size;
    }
  };
  walk(root);
  return total;
}

/** Re-throws a failed expectation with the full measured curve appended, so a
 *  human reading a red run learns the actual shape without re-running it. */
function assertWithCurve(fn: () => void, curveDescription: string): void {
  try {
    fn();
  } catch (e) {
    throw new Error(`${(e as Error).message}\n${curveDescription}`);
  }
}

// See the header comment: §6's canonical sizes are 1000/4000/16000; this suite
// uses the same 16x range at half the absolute scale (500/2000/8000) to bound
// its own wall-clock time during iterative development.
const SIZES = [500, 2000, 8000] as const;

/*
 * {<WINDOW AND THE ESTIMATOR, both corrected after this gate was measured and
 *  found to be a coin flip. It was a MEAN over THIRTY appends, and six
 *  consecutive runs of the unchanged engine produced ratios of 2.02, 1.00,
 *  1.13, pass, 1.56 and 2.42 against a 1.5x threshold — failing roughly half
 *  the time with nothing in the code changing between runs. A single GC pause
 *  or scheduler stall inside a thirty-sample mean moves the ratio by more than
 *  the effect being measured.
 *
 *  Profiling settled what the noise was hiding: writ's OWN per-append work is
 *  flat (pure hashing 0.0006 -> 0.0008 ms across the same 16x range, and the
 *  save path holds no per-append scan), while raw loose-object write cost rises
 *  gently as the object store fills (0.0585 -> 0.0715 ms/object). There is no
 *  quadratic mechanism here — which is exactly what this law exists to detect,
 *  so the law is right and its INSTRUMENT was wrong.
 *
 *  The estimator is now a MEDIAN of per-append times over a larger window. A
 *  median ignores the occasional stall a mean absorbs whole, which is the
 *  property this measurement needed and did not have. The 1.5x bound is
 *  DELIBERATELY UNCHANGED: loosening a threshold to accommodate a noisy
 *  instrument would have hidden the very growth the law is for.
 *  ^test-infrastructure ^flaky-gate ^median ^bound-unchanged>}
 */
const WINDOW = 201; // odd, so the median is a single sample rather than a mean of two

type SizePoint = {
  n: number;
  msPerAppend: number;
  totalBytes: number;
  betweenDeltaApplications: number;
};

// ─── the growth sweep: one pass populates both killers' data ───────────────

describe("the growth sweep (§6)", () => {
  const sweep: SizePoint[] = [];

  beforeAll(() => {
    const dir = join(repo, "bench-growth");
    mkdirSync(dir, { recursive: true });
    const chainId = store.beginChain(dir);
    const oids: string[] = [];
    let prev = "";
    const windowSamples: number[] = [];
    let sizeIdx = 0;
    const maxN = SIZES[SIZES.length - 1]!;
    for (let i = 0; i < maxN; i++) {
      const target = SIZES[sizeIdx]!;
      const inWindow = i >= Math.max(0, target - WINDOW);
      const next = `line ${i} ${"x".repeat(24)}\n`;
      const appendStart = inWindow ? performance.now() : 0;
      const oid = store.save(chainId, {
        process: "bench-writer",
        instant: nextInstant(),
        edits: [captured("growth.txt", prev, next)],
      });
      if (inWindow) windowSamples.push(performance.now() - appendStart);
      oids.push(oid);
      prev = next;
      if (i + 1 === target) {
        // Median, not mean: see WINDOW's note. One stall must not decide a gate.
        const sorted = [...windowSamples].sort((a, b) => a - b);
        const msPerAppend = sorted[Math.floor(sorted.length / 2)] ?? 0;
        windowSamples.length = 0;
        const totalBytes = dirSizeBytes(join(repo, ".git", "objects"));

        const from = oids[oids.length - 5]!;
        const to = oids[oids.length - 1]!;
        const before = store.deltaApplicationCount();
        const five = store.between(chainId, "growth.txt", { from, to });
        const betweenDeltaApplications = store.deltaApplicationCount() - before;
        if (five.length !== 5) {
          throw new Error(`between() at n=${target} returned ${five.length} versions, expected exactly 5 (k=5)`);
        }

        sweep.push({ n: target, msPerAppend, totalBytes, betweenDeltaApplications });
        console.log(`BENCH killer1-ms-per-append ${target} ${msPerAppend.toFixed(4)}`);
        console.log(`BENCH killer1-total-bytes ${target} ${totalBytes}`);
        console.log(`BENCH killer2-between-delta-applications ${target} ${betweenDeltaApplications}`);
        sizeIdx += 1;
      }
    }
  });

  law("the sweep produces one measurement at each of the three sizes", () => {
    expect(sweep.length).toBe(SIZES.length);
    expect(sweep.map((p) => p.n)).toEqual([...SIZES]);
    for (const p of sweep) {
      expect(p.totalBytes).toBeGreaterThan(0);
      expect(p.msPerAppend).toBeGreaterThanOrEqual(0);
    }
  });

  law("killer 1 stays dead: per-append cost at the largest size is at most 1.5x the smallest (§6, AD3)", () => {
    const atSmallest = sweep.find((p) => p.n === SIZES[0])!;
    const atLargest = sweep.find((p) => p.n === SIZES[2])!;
    const ratio = atLargest.msPerAppend / Math.max(atSmallest.msPerAppend, 0.0001);
    const curve = sweep.map((p) => `n=${p.n} -> ${p.msPerAppend.toFixed(4)}ms/append`).join(", ");
    assertWithCurve(
      () => expect(ratio).toBeLessThanOrEqual(1.5),
      `Killer 1 (per-append time) curve: ${curve} (ratio n=${SIZES[2]}/n=${SIZES[0]} = ${ratio.toFixed(2)}x, ` +
        `threshold <=1.5x per §6/AD3; the blocked candidate measured 18 -> 50 -> 154 ms, an 8.5x ratio across a ` +
        `4x size range, for calibration)`,
    );
  });

  law("killer 1 stays dead: total stored bytes grow no faster than 20x across the 16x size range (§6, AD3)", () => {
    const atSmallest = sweep.find((p) => p.n === SIZES[0])!;
    const atLargest = sweep.find((p) => p.n === SIZES[2])!;
    const ratio = atLargest.totalBytes / Math.max(atSmallest.totalBytes, 1);
    const curve = sweep.map((p) => `n=${p.n} -> ${p.totalBytes}B`).join(", ");
    assertWithCurve(
      () => expect(ratio).toBeLessThanOrEqual(20),
      `Killer 1 (total bytes) curve: ${curve} (ratio n=${SIZES[2]}/n=${SIZES[0]} = ${ratio.toFixed(2)}x over a ` +
        `16x size range, threshold <=20x per §6/AD3 — linear would be 16x, the allowance is for per-object ` +
        `overhead, and the pre-amendment anchor-tree defect this rejects MEASURED 29.9x over exactly this range ` +
        `(§9 Leg 2); a full quadratic shape here would be ~256x)`,
    );
  });

  law("killer 2 stays dead: a k=5 between() query's delta-application count does not grow with chain length", () => {
    const atSmallest = sweep.find((p) => p.n === SIZES[0])!;
    const atLargest = sweep.find((p) => p.n === SIZES[2])!;
    const ratio =
      atLargest.betweenDeltaApplications / Math.max(atSmallest.betweenDeltaApplications, 1);
    const curve = sweep
      .map((p) => `n=${p.n} -> ${p.betweenDeltaApplications} applications`)
      .join(", ");
    assertWithCurve(
      () => expect(ratio).toBeLessThanOrEqual(2),
      `Killer 2 (between delta-application count) curve: ${curve} (ratio n=${SIZES[2]}/n=${SIZES[0]} = ` +
        `${ratio.toFixed(2)}x, threshold <=2x; the blocked candidate measured 21ms -> 118,401ms for a ` +
        `five-entry query, ~8.4*n^2 spawns, for calibration)`,
    );
  });
});

// ─── zero subprocesses on the read and write paths ──────────────────────────

describe("zero subprocesses on the read and write paths (§6 killer 2, §B.16)", () => {
  law("a full save, checkpoint mint, and read spawn ZERO subprocesses", () => {
    const dir = join(repo, "bench-zero-spawn");
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, "spawn.txt"), "x\n");
    const chainId = store.beginChain(dir);

    const cp = require("node:child_process") as typeof import("node:child_process");
    const originals = {
      spawnSync: cp.spawnSync,
      execFileSync: cp.execFileSync,
      execSync: cp.execSync,
      spawn: cp.spawn,
    };
    let spawns = 0;
    const bump = <F extends (...a: never[]) => unknown>(f: F): F =>
      ((...a: never[]) => {
        spawns++;
        return f(...a);
      }) as unknown as F;
    cp.spawnSync = bump(originals.spawnSync);
    cp.execFileSync = bump(originals.execFileSync);
    cp.execSync = bump(originals.execSync);
    cp.spawn = bump(originals.spawn);

    let checkpointCommit = "";
    try {
      const oid = store.save(chainId, {
        process: "bench-writer",
        instant: nextInstant(),
        edits: [captured("spawn.txt", "", "x\n")],
      });
      const result = mintCheckpoint(store, chainId, {
        kind: CheckpointKind.CompletionReturn,
        message: "cp\n",
        instant: nextInstant(),
        author: CP_AUTHOR,
      });
      checkpointCommit = result.commit;
      store.now(chainId, "spawn.txt");
      store.between(chainId, "spawn.txt", { from: oid, to: oid });
    } finally {
      Object.assign(cp, originals);
    }

    console.log(`BENCH zero-subprocess-count save-checkpoint-read ${spawns}`);
    expect(checkpointCommit).toBeTruthy();
    expect(spawns).toBe(0);
  });

  law("NEGATIVE: the counting harness itself is sensitive — spawning a real subprocess is caught", () => {
    // Guards the probe above against silent vacuity: if the harness could never
    // observe a spawn, "zero" would be meaningless. A trivial real spawn must
    // register as exactly one.
    const cp = require("node:child_process") as typeof import("node:child_process");
    const originalSpawnSync = cp.spawnSync;
    let spawns = 0;
    cp.spawnSync = ((...a: Parameters<typeof originalSpawnSync>) => {
      spawns++;
      return originalSpawnSync(...a);
    }) as typeof cp.spawnSync;
    try {
      cp.spawnSync("true", []);
    } finally {
      cp.spawnSync = originalSpawnSync;
    }
    expect(spawns).toBe(1);
  });
});

// ─── the detector ───────────────────────────────────────────────────────────

test("vacuity detector: every declared case actually executed", () => {
  expect(executed.size).toBe(declared.length);
  expect(declared.length).toBeGreaterThanOrEqual(6);
});
