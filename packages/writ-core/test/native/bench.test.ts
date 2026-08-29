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
 */
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { openStore, type WritStore } from "../../src/native/anchor.ts";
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

const SIZES = [200, 800, 3200] as const;
const WINDOW = 30; // trailing appends used to estimate steady-state per-append cost, near each size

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
    let windowStartTime = 0;
    let sizeIdx = 0;
    const maxN = SIZES[SIZES.length - 1]!;
    for (let i = 0; i < maxN; i++) {
      const target = SIZES[sizeIdx]!;
      if (i === Math.max(0, target - WINDOW)) windowStartTime = performance.now();
      const next = `line ${i} ${"x".repeat(24)}\n`;
      const oid = store.save(chainId, {
        process: "bench-writer",
        edits: [{ path: "growth.txt", previous: prev, next }],
      });
      oids.push(oid);
      prev = next;
      if (i + 1 === target) {
        const elapsedMs = performance.now() - windowStartTime;
        const windowSize = Math.min(WINDOW, target);
        const msPerAppend = elapsedMs / windowSize;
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

  law("killer 1 stays dead: per-append cost is flat — n=3200's cost is under 3x n=200's", () => {
    const at200 = sweep.find((p) => p.n === 200)!;
    const at3200 = sweep.find((p) => p.n === 3200)!;
    const ratio = at3200.msPerAppend / Math.max(at200.msPerAppend, 0.0001);
    const curve = sweep.map((p) => `n=${p.n} -> ${p.msPerAppend.toFixed(4)}ms/append`).join(", ");
    assertWithCurve(
      () => expect(ratio).toBeLessThan(3),
      `Killer 1 (per-append time) curve: ${curve} (ratio n=3200/n=200 = ${ratio.toFixed(2)}x, threshold <3x; the ` +
        `blocked candidate measured 18 -> 50 -> 154 ms, an 8.5x ratio across a 4x size range)`,
    );
  });

  law("killer 1 stays dead: total stored bytes grow no faster than 6x across the 16x size range", () => {
    const at200 = sweep.find((p) => p.n === 200)!;
    const at3200 = sweep.find((p) => p.n === 3200)!;
    const ratio = at3200.totalBytes / Math.max(at200.totalBytes, 1);
    const curve = sweep.map((p) => `n=${p.n} -> ${p.totalBytes}B`).join(", ");
    assertWithCurve(
      () => expect(ratio).toBeLessThan(6),
      `Killer 1 (total bytes) curve: ${curve} (ratio n=3200/n=200 = ${ratio.toFixed(2)}x over a 16x size range, ` +
        `threshold <6x — linear within noise, never quadratic)`,
    );
  });

  law("killer 2 stays dead: a k=5 between() query's delta-application count does not grow with chain length", () => {
    const at200 = sweep.find((p) => p.n === 200)!;
    const at3200 = sweep.find((p) => p.n === 3200)!;
    const ratio =
      at3200.betweenDeltaApplications / Math.max(at200.betweenDeltaApplications, 1);
    const curve = sweep
      .map((p) => `n=${p.n} -> ${p.betweenDeltaApplications} applications`)
      .join(", ");
    assertWithCurve(
      () => expect(ratio).toBeLessThanOrEqual(2),
      `Killer 2 (between delta-application count) curve: ${curve} (ratio n=3200/n=200 = ${ratio.toFixed(2)}x, ` +
        `threshold <=2x; the blocked candidate measured 21ms -> 118,401ms for a five-entry query, ~8.4*n^2 spawns)`,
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
        edits: [{ path: "spawn.txt", previous: "", next: "x\n" }],
      });
      const result = mintCheckpoint(store, chainId, {
        kind: CheckpointKind.CompletionReturn,
        message: "cp\n",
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
