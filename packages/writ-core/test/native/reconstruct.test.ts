/**
 * {<Reconstruction, bidirectional. The user's ruling is the property under test:
 * "you should be able to reproduce the file using sequential chains, but it is
 * designed so you can start at a commit and work backwards or forwards." A
 * forward-only encoding cannot satisfy it — a delta that does not record what it
 * removed makes a backward step impossible without replaying forward from the
 * base, which is O(chain length) undo. Every case here dies if the delta stops
 * being invertible. ^invariant ^why ^r6>}
 *
 * {<The O(log n) bound is asserted on a COUNT of delta applications, not on a
 * wall clock, because a timing assertion on a laptop measures the laptop. The
 * bench that measures wall-clock growth is a separate suite; this one proves the
 * shape. ^contract ^counted-not-timed>}
 *
 * {<CORRECTED (build contract §2.5): every `save` call now carries the pinned
 * `instant` field and uses `kind:"boundary"` for its edits — a DELIBERATE choice
 * for THIS suite, not an oversight. Each step here replaces the file's entire
 * content with unrelated new content (`chainOf` builds a fresh multi-line block
 * every iteration, not an incremental edit of the last one), so the honest
 * producer is the pinned whole-content-replace shape, exactly as it is in
 * anchor.test.ts ("this suite tests the anchor/sealing machinery, not the
 * captured-op entry point, so boundary is the right, simple producer" — the same
 * reasoning applies here: this suite tests invertibility and reconstruction
 * cost, not the captured-op entry point). The captured entry point is exercised
 * with real operation lists elsewhere (checkpoint.test.ts, merge.test.ts,
 * identity.test.ts, bench.test.ts, attr-index.test.ts). ^contract ^corrected
 * ^boundary-is-deliberate>}
 */
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, readdirSync, rmSync, writeFileSync, mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { openStore, type Edit, type WritStore } from "../../src/native/anchor.ts";
import {
  contentAt,
  reconstructionCost,
  buildJumpDeltas,
  dropJumpDeltas,
} from "../../src/native/reconstruct.ts";

const declared: string[] = [];
const executed = new Set<string>();
/**
 * `timeoutMs` exists for laws whose FIXTURE is expensive while the thing under
 * test is not. It raises the wall-clock budget and changes no assertion: a law
 * given more time still passes or fails on exactly what it asserted.
 *
 * Duplicate names are refused because the detector below keys executed cases by
 * name, so two laws sharing one would collapse into a single Set entry and make
 * the count silently under-report — which is precisely how identity.test.ts's
 * detector came to be unpassable by any implementation.
 */
function law(name: string, fn: () => void, timeoutMs?: number): void {
  if (declared.includes(name)) {
    throw new Error(`law("${name}") is declared twice — the vacuity detector keys by name. Rename one.`);
  }
  declared.push(name);
  const body = (): void => {
    executed.add(name);
    fn();
  };
  if (timeoutMs === undefined) test(name, body);
  else test(name, body, timeoutMs);
}

let repo: string;
beforeAll(() => {
  repo = mkdtempSync(join(tmpdir(), "writ-reconstruct-"));
  execFileSync("git", ["init", "--object-format=sha256", "-q", repo]);
});
// The 30 s budget is CLEANUP, not measurement. This suite's fixtures build
// chains totalling well over eleven thousand saves, and since `openStore` began
// honouring `indexRoot` the jump-delta ladder actually PERSISTS — so the tree
// being removed now holds the ladder's files as well as every loose object,
// and `rmSync` over that many entries exceeds bun's 5000 ms default. The
// timeout was a real, benign consequence of fixing the placement law: before
// the fix the ladder was discarded and there was less to delete. Nothing is
// asserted here, so the raise cannot mask anything.
afterAll(() => rmSync(repo, { recursive: true, force: true }), 30_000);

const b = (s: string): Uint8Array => new TextEncoder().encode(s);

/** A monotonic counter standing in for SaveInput.instant — caller-supplied per
 *  §2.5; nothing under native/ reads a clock. */
let clock = 1_700_000_000;
function nextInstant(): number {
  return clock++;
}

/** A per-chain fixture index root, so no derived structure this suite builds
 *  can land in the developer's real `$SOVERAIN_HOME` — §2.5's P9 seam. */
let indexRootSeq = 0;
function fixtureIndexRoot(name: string): string {
  const root = join(repo, ".fixture-index", `${name}-${indexRootSeq++}`);
  mkdirSync(root, { recursive: true });
  return root;
}

/** A chain of `n` single-line edits to one file. Returns the store, chain, and
 *  the expected content after every step, so reconstruction can be checked at
 *  any point against a witness the reconstructor did not produce. */
function chainOf(n: number, name: string): {
  store: WritStore;
  chainId: string;
  expected: string[];
  oids: string[];
} {
  const dir = join(repo, name);
  mkdirSync(dir, { recursive: true });
  // P9, taken: the index root is an EXPLICIT seam, never the developer's real
  // `$SOVERAIN_HOME`. Without it this suite — the only one that builds
  // jump-deltas — writes its derived index into whatever home the machine
  // happens to have, and §2.0's placement law (jump-deltas live OUTSIDE the
  // object database) is asserted by nothing that can fail.
  const store = openStore(join(repo, ".git"), { indexRoot: fixtureIndexRoot(name) });
  const chainId = store.beginChain(dir);
  const expected: string[] = [];
  const oids: string[] = [];
  let prev = "";
  for (let i = 0; i < n; i++) {
    const next = `line ${i}\n`.repeat(1 + (i % 3));
    writeFileSync(join(dir, "f.txt"), next);
    const edit: Edit = { path: "f.txt", kind: "boundary", previous: b(prev), next: b(next) };
    oids.push(store.save(chainId, { process: "editor-claude", instant: nextInstant(), edits: [edit] }));
    expected.push(next);
    prev = next;
  }
  return { store, chainId, expected, oids };
}

// ─── forward and backward ───────────────────────────────────────────────────

describe("bidirectional reconstruction", () => {
  law("forward replay reproduces the content at every step", () => {
    const c = chainOf(40, "fwd");
    for (let i = 0; i < 40; i++) {
      const got = contentAt(c.store, c.chainId, "f.txt", c.oids[i]!, { direction: "forward" });
      expect(new TextDecoder().decode(got)).toBe(c.expected[i]!);
    }
  });

  law("backward walk from the chain tip reproduces the same content", () => {
    const c = chainOf(40, "back");
    for (let i = 0; i < 40; i++) {
      const got = contentAt(c.store, c.chainId, "f.txt", c.oids[i]!, { direction: "backward" });
      expect(new TextDecoder().decode(got)).toBe(c.expected[i]!);
    }
  });

  law("forward and backward agree byte for byte at every point", () => {
    const c = chainOf(60, "agree");
    for (let i = 0; i < 60; i++) {
      const f = contentAt(c.store, c.chainId, "f.txt", c.oids[i]!, { direction: "forward" });
      const bk = contentAt(c.store, c.chainId, "f.txt", c.oids[i]!, { direction: "backward" });
      expect(Array.from(f)).toEqual(Array.from(bk));
    }
  });

  law("a backward step from the tip costs ONE delta application", () => {
    // The whole point of recording removed bytes. Forward-only deltas would make
    // this O(chain length).
    const c = chainOf(200, "onestep");
    const cost = reconstructionCost(c.store, c.chainId, c.oids[198]!, { direction: "backward" });
    expect(cost).toBe(1);
  });
});

// ─── the O(log n) bound, counted ────────────────────────────────────────────

describe("the reconstruction bound (decision 6)", () => {
  law("with jump-deltas, reaching mid-chain costs at most c·log2(n) applications", () => {
    for (const n of [100, 1000, 10000]) {
      const c = chainOf(n, `jump-${n}`);
      buildJumpDeltas(c.store, c.chainId);
      const mid = c.oids[Math.floor(n / 2)]!;
      const cost = reconstructionCost(c.store, c.chainId, mid, { direction: "forward" });
      // 4 is the constant the contract allows for the 2^k ladder plus the
      // residual walk; the SHAPE is what is under test, not the constant.
      expect(cost).toBeLessThanOrEqual(4 * Math.ceil(Math.log2(n)));
    }
  },
  // {<THE BUDGET IS FIXTURE CONSTRUCTION, NOT THE THING UNDER TEST. This law
  //  builds three chains totalling 11 100 saves, and every save is real disk
  //  IO through anchor/objects — measured at ~6.2 s, over bun's 5000 ms
  //  default. What it MEASURES is fast and was measured separately:
  //  buildJumpDeltas ~320 ms at n = 10 000, and reconstructionCost resolves in
  //  under 1 ms. The raise changes no assertion — the bound below is unchanged
  //  and still the only thing that can fail this law — so it cannot mask a
  //  regression in the ladder. It CAN mask a regression in save throughput,
  //  which is why that belongs to the bench suite (B6) and not here.
  //  ^test-infrastructure ^fixture-cost ^not-a-law-change>}
  30_000);

  law("NEGATIVE: without jump-deltas the cost is linear, so the ladder is load-bearing", () => {
    // If this case were also logarithmic, the previous one would prove nothing.
    const n = 1000;
    const c = chainOf(n, "nojump");
    dropJumpDeltas(c.store, c.chainId);
    const mid = c.oids[Math.floor(n / 2)]!;
    const cost = reconstructionCost(c.store, c.chainId, mid, { direction: "forward" });
    expect(cost).toBeGreaterThan(4 * Math.ceil(Math.log2(n)));
  });

  law("jump-deltas are derived: dropping them changes cost, never any answer", () => {
    const n = 300;
    const c = chainOf(n, "derived");
    buildJumpDeltas(c.store, c.chainId);
    const withJumps = c.oids.map((o) => contentAt(c.store, c.chainId, "f.txt", o, { direction: "forward" }));
    dropJumpDeltas(c.store, c.chainId);
    const without = c.oids.map((o) => contentAt(c.store, c.chainId, "f.txt", o, { direction: "forward" }));
    for (let i = 0; i < n; i++) expect(Array.from(without[i]!)).toEqual(Array.from(withJumps[i]!));
  });

  law("rebuilding jump-deltas after dropping them restores the bound", () => {
    const n = 1000;
    const c = chainOf(n, "rebuild");
    buildJumpDeltas(c.store, c.chainId);
    dropJumpDeltas(c.store, c.chainId);
    buildJumpDeltas(c.store, c.chainId);
    const cost = reconstructionCost(c.store, c.chainId, c.oids[500]!, { direction: "forward" });
    expect(cost).toBeLessThanOrEqual(4 * Math.ceil(Math.log2(n)));
  });

  law("NEGATIVE: building jump-deltas writes NO index artifact into the object database (§2.0, P9)", () => {
    // The placement law says the derived index lives OUTSIDE the object
    // database. Until the index root became an explicit seam, no test could
    // fail this: an implementation that quietly kept its ladder inside .git
    // passed every case above, because every case above only ever asks about
    // COST and ANSWERS. This is the direct check.
    const indexRoot = fixtureIndexRoot("placement");
    const dir = join(repo, "placement");
    mkdirSync(dir, { recursive: true });
    const store = openStore(join(repo, ".git"), { indexRoot });
    const chainId = store.beginChain(dir);
    let prev = "";
    for (let i = 0; i < 64; i++) {
      const next = `line ${i}\n`;
      writeFileSync(join(dir, "f.txt"), next);
      store.save(chainId, {
        process: "editor-claude",
        instant: nextInstant(),
        edits: [{ path: "f.txt", kind: "boundary", previous: b(prev), next: b(next) }],
      });
      prev = next;
    }
    buildJumpDeltas(store, chainId);

    // The ladder must have landed under the fixture root...
    expect(existsSync(indexRoot)).toBe(true);
    expect(readdirSync(indexRoot).length).toBeGreaterThan(0);

    // ...and NOTHING writ-index-shaped may exist inside .git. Git's own
    // directory entries are named exhaustively rather than pattern-matched, so
    // a new writ structure appearing there fails this case instead of hiding
    // behind a permissive regex.
    const gitDirEntries = new Set(readdirSync(join(repo, ".git")));
    const gitsOwn = new Set([
      "objects", "refs", "HEAD", "config", "description", "hooks", "info",
      "logs", "index", "packed-refs", "COMMIT_EDITMSG", "ORIG_HEAD", "FETCH_HEAD",
      "branches", "shallow", "worktrees", "modules",
    ]);
    const strangers = [...gitDirEntries].filter((e) => !gitsOwn.has(e));
    expect(strangers).toEqual([]);
  });
});

// ─── `now` is never served by reconstruction ────────────────────────────────

describe("the read-path law (§B.4)", () => {
  law("current content is served by the working tree, not by replay", () => {
    // "CURRENT CONTENT IS NEVER SERVED BY RECONSTRUCTION". A `now` that replayed
    // would put the hot path on the cold path, which is the defect the whole
    // design exists to remove.
    const c = chainOf(500, "now");
    const before = c.store.deltaApplicationCount();
    const got = c.store.now(c.chainId, "f.txt");
    expect(c.store.deltaApplicationCount()).toBe(before);
    expect(new TextDecoder().decode(got)).toBe(c.expected[499]!);
  });

  law("a bounded `between` reads only as far as it was asked", () => {
    const c = chainOf(2000, "between");
    const before = c.store.deltaApplicationCount();
    const five = c.store.between(c.chainId, "f.txt", { from: c.oids[1990]!, to: c.oids[1994]! });
    const used = c.store.deltaApplicationCount() - before;
    expect(five.length).toBe(5);
    // The walk must not touch the 1990 versions before its window.
    expect(used).toBeLessThan(50);
  });
});

test("vacuity detector: every declared case actually executed", () => {
  expect(executed.size).toBe(declared.length);
  expect(declared.length).toBeGreaterThanOrEqual(10);
});
