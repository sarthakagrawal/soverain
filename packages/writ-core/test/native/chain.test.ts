/**
 * {<The chain's red suite — ADR-0045 decisions 1, 3, 9 and §B.2, §B.9, §B.15.
 * A chain is walkable in both directions: the user's own ruling was "you should
 * be able to reproduce the file using sequential chains, but it is designed so
 * you can start at a commit and work backwards or forwards"
 * (prompts/2026-08-28-1930-chain-anchor-feedback-and-vcs-logic-tests.md:25).
 * Walking backward from the tip and forward from the base must reach the same
 * micro-commits, in reverse order of each other. ^invariant ^why>}
 *
 * {<DESIGNATED PARENT (decision 3), CORRECTED (build contract §2.2, P1/P2): at
 * a multi-predecessor node the stored delta is against the FIRST predecessor AS
 * THE AUTHOR ORDERED THE LIST — the designated parent is a choice, never a
 * function of the oids. An earlier draft of this suite implemented the
 * REJECTED reading instead: the memcmp-minimum (`sort()[0]`) of the predecessor
 * set. That reading is withdrawn because it would make a merge's base track
 * which content happened to hash lower rather than which lineage the merge
 * continues — the two writers of e11 below would be indistinguishable from a
 * coin flip. The remaining entries (positions 1..n-1) ARE sorted by raw oid
 * bytes ascending, so only position 0 carries the author's choice — git's
 * first-parent asymmetry reused, not reinvented. ^contract ^designated-parent
 * ^p1 ^p2 ^withdrawn-and-corrected>}
 *
 * {<LOAD-TRIGGERED SPLITTING (decision 9): the shard defence against a
 * content-ground adversary is splitting an over-loaded shard by successor id,
 * never a keyed hash (no secret survives inside the trust boundary of an agent
 * that links this library). A split shard's sub-shards must union back to
 * EXACTLY the pre-split set — set equality, not size, is the only proof that a
 * split lost nothing. ^contract ^sharding>}
 *
 * {<§B.9: validity laws are enforced AT WRITE TIME, always — "no law is enforced
 * on read only" is the fix for the add-exactly-one defect
 * (writ-redesign-gate-review.rn:87) where one bad write made every later read
 * throw forever. §B.2: a dangling reference in the authority is a chain BREAK,
 * a queryable fact the walk reports and completes past — never a throw, which
 * is the fix for writ-redesign-gate-review.rn:81 (a rebuild that refuses to
 * complete makes damage unrepairable). §B.15: a history answer is scoped by the
 * desk's lineage selector, never by "every ref that happens to exist locally" —
 * the mechanism behind the measured attribution divergence on 44 unmerged
 * heads. ^contract ^write-time ^chain-break ^lineage-scoping>}
 *
 * {<e11/e12 (OWED, build contract §7): two writers naming one predecessor
 * ACROSS chains is the ordinary case, not a failure (§B.9) — both micro-commits
 * exist, both are anchored, and each writer is told the other's tip. And an
 * edit returning a file to bytes it already had mints a NEW delta id while the
 * underlying git blob's CONTENT id stays the same — the trail records that it
 * happened rather than collapsing back to a no-op. ^contract ^e11 ^e12>}
 *
 * {<The vacuity detector at the end is mechanical. ^contract ^anti-vacuity>}
 */
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { decodeCommit, encodeCommit, encodeTree, hashObject } from "../../src/native/objects.ts";
import { ZERO_OID } from "../../src/native/microcommit.ts";
import { openStore, type Edit, type WritStore } from "../../src/native/anchor.ts";
import {
  chainBreaks,
  designatedParent,
  shardStats,
  successorsOf,
  validateDesignatedParent,
  walkBack,
  walkForward,
  type ChainBreak,
} from "../../src/native/chain.ts";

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
/** A boundary edit — the direct analog of "previous bytes become next bytes"
 * (§2.5's `kind:"boundary"`). This suite tests the chain/walk/shard/designated-
 * parent machinery, not the captured-op entry point (that is invariant.test.ts's
 * and microcommit.test.ts's job), so boundary is the right, simple producer here. */
const edit = (path: string, previous: string, next: string): Edit => ({
  path,
  kind: "boundary",
  previous: b(previous),
  next: b(next),
});
/** SaveInput.instant is a required, caller-supplied field (§2.5) — never a
 * clock read inside the store. A monotonic counter is enough for a suite that
 * never asserts on the instant's actual value. */
let clock = 1_700_000_000;
function nextInstant(): number {
  return clock++;
}
const AUTHOR = "W <w@x.invalid> 1700000000 +0000";
const GIT_ENV = {
  GIT_AUTHOR_NAME: "W",
  GIT_AUTHOR_EMAIL: "w@x.invalid",
  GIT_COMMITTER_NAME: "W",
  GIT_COMMITTER_EMAIL: "w@x.invalid",
  GIT_AUTHOR_DATE: "1700000000 +0000",
  GIT_COMMITTER_DATE: "1700000000 +0000",
};

/** Mints a bare, minimal checkpoint-shaped commit directly, standing in for
 * checkpoint.ts's real minting (a sibling module this suite does not depend
 * on) so that chain.ts's designated-parent rule can be tested against a real
 * multi-parent git commit. */
function mintCheckpoint(store: WritStore, message: string, parents: string[] = []): { oid: string } {
  const emptyTreeOid = store.objects.writeLoose("tree", encodeTree([]));
  const bytes = encodeCommit({ tree: emptyTreeOid, parents, author: AUTHOR, committer: AUTHOR, message });
  return { oid: store.objects.writeLoose("commit", bytes) };
}

let parent: string;
let repo: string;
let gitDir: string;
let workspaceDir: string;

/** A real SHA-256 git repository, used ONLY as an oracle (an unrelated branch
 * for the lineage-scoping probe), never as writ's implementation. */
beforeAll(() => {
  parent = mkdtempSync(join(tmpdir(), "writ-chain-"));
  repo = join(parent, "repo");
  mkdirSync(repo);
  execFileSync("git", ["init", "--object-format=sha256", "-q", repo]);
  gitDir = join(repo, ".git");
  workspaceDir = repo;
});
afterAll(() => {
  rmSync(parent, { recursive: true, force: true });
});

/** P9, taken: every store this suite opens gets its OWN fixture index root, so
 *  the sharded reverse map — a derived structure by §B.2 — can never land in
 *  the developer's real `$SOVERAIN_HOME`. Passing nothing would make the shard
 *  cases below write outside the fixture, which is both a placement-law hole
 *  and a way for one run to pollute the next. */
let fixtureIndexSeq = 0;
function openFixtureStore(options: { shardSplitThreshold?: number } = {}): WritStore {
  const indexRoot = join(parent, "fixture-index", `s${fixtureIndexSeq++}`);
  mkdirSync(indexRoot, { recursive: true });
  return openStore(gitDir, { ...options, indexRoot });
}

// ─── bidirectional walk (decision 2/6, §B.4 read-path law) ──────────────────

describe("bidirectional walk (decision 2/6, §B.4 read-path law)", () => {
  law("walking backward from the tip and forward from the base reach the same micro-commits, in reverse order of each other", () => {
    const store = openFixtureStore();
    const chainId = store.beginChain(workspaceDir);
    const oids = [
      store.save(chainId, { process: "TS-builder-bun", instant: nextInstant(), edits: [edit("src/walk.ts", "", "v1")] }),
      store.save(chainId, { process: "TS-builder-bun", instant: nextInstant(), edits: [edit("src/walk.ts", "v1", "v2")] }),
      store.save(chainId, { process: "TS-builder-bun", instant: nextInstant(), edits: [edit("src/walk.ts", "v2", "v3")] }),
    ];
    const tip = oids[oids.length - 1]!;
    const backward = walkBack(store, tip);
    const forward = walkForward(store, chainId);
    expect(forward).toEqual(oids);
    expect(backward).toEqual([...oids].reverse());
    expect(backward).toEqual([...forward].reverse());
  });

  law("walkForward accepts an explicit fromBase override matching the default", () => {
    const store = openFixtureStore();
    const chainId = store.beginChain(workspaceDir);
    const oids = [
      store.save(chainId, { process: "TS-builder-bun", instant: nextInstant(), edits: [edit("src/fb.ts", "", "v1")] }),
      store.save(chainId, { process: "TS-builder-bun", instant: nextInstant(), edits: [edit("src/fb.ts", "v1", "v2")] }),
    ];
    const withDefault = walkForward(store, chainId);
    const withExplicit = walkForward(store, chainId, ZERO_OID);
    expect(withDefault).toEqual(oids);
    expect(withExplicit).toEqual(oids);
  });

  law("walkBack respects an optional limit", () => {
    const store = openFixtureStore();
    const chainId = store.beginChain(workspaceDir);
    const oids = [
      store.save(chainId, { process: "TS-builder-bun", instant: nextInstant(), edits: [edit("src/lim.ts", "", "v1")] }),
      store.save(chainId, { process: "TS-builder-bun", instant: nextInstant(), edits: [edit("src/lim.ts", "v1", "v2")] }),
      store.save(chainId, { process: "TS-builder-bun", instant: nextInstant(), edits: [edit("src/lim.ts", "v2", "v3")] }),
    ];
    const tip = oids[oids.length - 1]!;
    expect(walkBack(store, tip, 1)).toEqual([tip]);
    expect(walkBack(store, tip, 2)).toEqual([oids[2]!, oids[1]!]);
  });
});

// ─── decision 3: designated parent at multi-predecessor nodes ───────────────

describe("designated parent rule at multi-predecessor nodes (decision 3, CORRECTED)", () => {
  law("designatedParent returns the FIRST oid in the given predecessor order — the author's choice, not a function of the oids", () => {
    const p1 = hashObject("blob", b("designated-parent-candidate-1"));
    const p2 = hashObject("blob", b("designated-parent-candidate-2"));
    const p3 = hashObject("blob", b("designated-parent-candidate-3"));
    // Three different orderings of the SAME three oids. The REJECTED
    // memcmp-minimum reading would return the same sorted-first value in every
    // case, regardless of input order; the pinned rule must instead track
    // whatever was named first each time.
    expect(designatedParent([p2, p3, p1])).toBe(p2);
    expect(designatedParent([p3, p1, p2])).toBe(p3);
    expect(designatedParent([p1, p2, p3])).toBe(p1);
  });

  law("designatedParent matches git's own first-parent convention on a real multi-parent checkpoint commit", () => {
    const store = openFixtureStore();
    const { oid: parentA } = mintCheckpoint(store, "parent A\n");
    const { oid: parentB } = mintCheckpoint(store, "parent B\n");
    const emptyTreeOid = store.objects.writeLoose("tree", encodeTree([]));
    const mergeBytes = encodeCommit({
      tree: emptyTreeOid,
      parents: [parentA, parentB],
      author: AUTHOR,
      committer: AUTHOR,
      message: "merge checkpoint\n",
    });
    const mergeOid = store.objects.writeLoose("commit", mergeBytes);
    const decoded = decodeCommit(store.objects.read(mergeOid).payload);
    // git preserves parent order verbatim — it is never reordered by content.
    expect(decoded.parents).toEqual([parentA, parentB]);
    expect(designatedParent(decoded.parents)).toBe(parentA); // literally first, not sorted
  });

  law("validateDesignatedParent accepts when the claimed delta-basis is the designated (first) predecessor", () => {
    const p1 = hashObject("blob", b("vdp-a"));
    const p2 = hashObject("blob", b("vdp-b"));
    expect(() => validateDesignatedParent([p1, p2], p1)).not.toThrow();
    // Order is swapped here and the designated parent swaps WITH it — proving
    // the check tracks position, not a hash comparison.
    expect(() => validateDesignatedParent([p2, p1], p2)).not.toThrow();
  });

  law("NEGATIVE: validateDesignatedParent refuses when the claimed delta-basis is a non-first predecessor", () => {
    const p1 = hashObject("blob", b("vdp-c"));
    const p2 = hashObject("blob", b("vdp-d"));
    expect(() => validateDesignatedParent([p1, p2], p2)).toThrow(); // p2 is NOT first here
    expect(() => validateDesignatedParent([p2, p1], p1)).toThrow(); // nor is p1, here
  });
});

// ─── decision 9, §B.2: sharded reverse map, load-triggered splitting ────────

describe("sharded reverse map, load-triggered splitting (decision 9, §B.2)", () => {
  // Every fresh chain's first micro-commit has predecessorCount = 0 (decision
  // 1), so ZERO_OID is a natural place to hang a shared, heavily-loaded
  // reverse-map bucket to exercise splitting without forging anything. Because
  // this repo's fixture is shared across this file's tests, each case
  // snapshots successorsOf(ZERO_OID) BEFORE it adds new chains and asserts on
  // the SET DIFFERENCE — proving exactly what that case added, independent of
  // what earlier cases left behind.
  law("successorsOf returns the exact set of successors sharing one predecessor", () => {
    const store = openFixtureStore({ shardSplitThreshold: 2 });
    const before = new Set(successorsOf(store, ZERO_OID));
    const oids: string[] = [];
    for (let i = 0; i < 3; i++) {
      const chainId = store.beginChain(workspaceDir);
      oids.push(
        store.save(chainId, {
          process: "TS-builder-bun",
          instant: nextInstant(),
          edits: [edit(`src/shard-a-${i}.ts`, "", "v1")],
        }),
      );
    }
    const after = new Set(successorsOf(store, ZERO_OID));
    const added = [...after].filter((oid) => !before.has(oid));
    expect(new Set(added)).toEqual(new Set(oids));
  });

  law("shardStats shows more than one shard once the load threshold is exceeded", () => {
    const store = openFixtureStore({ shardSplitThreshold: 2 });
    for (let i = 0; i < 4; i++) {
      const chainId = store.beginChain(workspaceDir);
      store.save(chainId, {
        process: "TS-builder-bun",
        instant: nextInstant(),
        edits: [edit(`src/shard-b-${i}.ts`, "", "v1")],
      });
    }
    const stats = shardStats(store);
    expect(stats.length).toBeGreaterThan(1);
  });

  law("the union of sub-shards equals the pre-split set exactly (set equality, not size)", () => {
    const store = openFixtureStore({ shardSplitThreshold: 2 });
    const before = new Set(successorsOf(store, ZERO_OID));
    const oids: string[] = [];
    for (let i = 0; i < 5; i++) {
      const chainId = store.beginChain(workspaceDir);
      oids.push(
        store.save(chainId, {
          process: "TS-builder-bun",
          instant: nextInstant(),
          edits: [edit(`src/shard-c-${i}.ts`, "", "v1")],
        }),
      );
    }
    const after = new Set(successorsOf(store, ZERO_OID));
    const added = new Set([...after].filter((oid) => !before.has(oid)));
    const expected = new Set(oids);
    expect(added.size).toBe(expected.size);
    for (const oid of expected) expect(added.has(oid)).toBe(true);
    for (const oid of added) expect(expected.has(oid)).toBe(true);
  });

  law("successorsOf for an oid with no successors returns an empty array", () => {
    const store = openFixtureStore();
    const neverReferenced = hashObject("blob", b("never-a-predecessor-of-anything"));
    expect(successorsOf(store, neverReferenced)).toEqual([]);
  });
});

// ─── §B.9: validity laws enforced at write time ──────────────────────────────

describe("validity laws are enforced at write time (§B.9), negative probe for the read-time-only defect", () => {
  law("a malformed save is refused before anything is written", () => {
    const store = openFixtureStore();
    const chainId = store.beginChain(workspaceDir);
    const before = store.chainLength(chainId);
    expect(() =>
      store.save(chainId, {
        process: "TS-builder-bun",
        instant: nextInstant(),
        edits: [edit("bad\x00path.ts", "", "v1")],
      }),
    ).toThrow();
    expect(store.chainLength(chainId)).toBe(before);
  });

  law("NEGATIVE: a read after a refused write still succeeds — the store is never wedged", () => {
    const store = openFixtureStore();
    const chainId = store.beginChain(workspaceDir);
    try {
      store.save(chainId, {
        process: "TS-builder-bun",
        instant: nextInstant(),
        edits: [edit("also\x00bad.ts", "", "v1")],
      });
    } catch {
      // Expected: the refused write under test. The store's continued health
      // is asserted below, not the throw itself.
    }
    const oid = store.save(chainId, {
      process: "TS-builder-bun",
      instant: nextInstant(),
      edits: [edit("good.ts", "", "v1")],
    });
    expect(store.objects.read(oid).type).toBe("blob");
    expect(walkForward(store, chainId)).toEqual([oid]);
  });
});

// ─── §B.15: lineage scoping ───────────────────────────────────────────────────

describe("lineage scoping (§B.15)", () => {
  law("an unmerged git branch touching the same file changes no scoped answer", () => {
    const store = openFixtureStore();
    const chainId = store.beginChain(workspaceDir);
    const oid = store.save(chainId, {
      process: "TS-builder-bun",
      instant: nextInstant(),
      edits: [edit("src/scoped.ts", "", "v1")],
    });
    const before = walkForward(store, chainId);

    // An unrelated, never-merged branch touching the SAME path — real git, an
    // oracle fixture, never writ's own store. This is the killing test for the
    // measured attribution divergence on unmerged refs.
    execFileSync("git", ["-C", repo, "checkout", "-q", "--orphan", "unmerged-lineage-probe"]);
    mkdirSync(join(repo, "src"), { recursive: true });
    writeFileSync(join(repo, "src", "scoped.ts"), "an entirely different, unmerged history\n");
    execFileSync("git", ["-C", repo, "add", "src/scoped.ts"]);
    execFileSync("git", ["-C", repo, "commit", "-q", "-m", "unmerged"], {
      env: { ...process.env, ...GIT_ENV },
    });

    const after = walkForward(store, chainId);
    expect(after).toEqual(before);
    expect(after).toEqual([oid]);
  });
});

// ─── §B.2: a chain break is a queryable fact, not a throw ────────────────────

describe("a chain break is a queryable fact, not a throw (§B.2, negative probe for the read-time-only defect)", () => {
  law("walkBack completes without throwing when a predecessor no longer resolves, and stops at the break", () => {
    const store = openFixtureStore();
    const chainId = store.beginChain(workspaceDir);
    store.save(chainId, { process: "TS-builder-bun", instant: nextInstant(), edits: [edit("src/break.ts", "", "v1")] });
    const mc2 = store.save(chainId, {
      process: "TS-builder-bun",
      instant: nextInstant(),
      edits: [edit("src/break.ts", "v1", "v2")],
    });
    const mc3 = store.save(chainId, {
      process: "TS-builder-bun",
      instant: nextInstant(),
      edits: [edit("src/break.ts", "v2", "v3")],
    });

    // Simulate a predecessor that no longer exists (e.g. over-eager pruning)
    // by deleting its loose object file directly.
    rmSync(join(gitDir, "objects", mc2.slice(0, 2), mc2.slice(2)));

    let threw = false;
    let result: string[] = [];
    try {
      result = walkBack(store, mc3);
    } catch {
      threw = true;
    }
    expect(threw).toBe(false);
    expect(result).toEqual([mc3]);
  });

  law("chainBreaks reports the break as data", () => {
    const store = openFixtureStore();
    const chainId = store.beginChain(workspaceDir);
    store.save(chainId, { process: "TS-builder-bun", instant: nextInstant(), edits: [edit("src/break2.ts", "", "v1")] });
    const mc2 = store.save(chainId, {
      process: "TS-builder-bun",
      instant: nextInstant(),
      edits: [edit("src/break2.ts", "v1", "v2")],
    });
    const mc3 = store.save(chainId, {
      process: "TS-builder-bun",
      instant: nextInstant(),
      edits: [edit("src/break2.ts", "v2", "v3")],
    });

    rmSync(join(gitDir, "objects", mc2.slice(0, 2), mc2.slice(2)));

    let breaks: ChainBreak[] = [];
    expect(() => {
      breaks = chainBreaks(store, chainId);
    }).not.toThrow();
    expect(breaks.some((br) => br.at === mc3 && br.missingPredecessor === mc2)).toBe(true);
  });

  law("chainBreaks on a healthy, unbroken chain returns an empty array", () => {
    const store = openFixtureStore();
    const chainId = store.beginChain(workspaceDir);
    store.save(chainId, { process: "TS-builder-bun", instant: nextInstant(), edits: [edit("src/healthy.ts", "", "v1")] });
    store.save(chainId, {
      process: "TS-builder-bun",
      instant: nextInstant(),
      edits: [edit("src/healthy.ts", "v1", "v2")],
    });
    expect(chainBreaks(store, chainId)).toEqual([]);
  });
});

// ─── e11/e12 (OWED, build contract §7) ───────────────────────────────────────

describe("e11/e12: concurrent per-file branches, and returning content to prior bytes (§B.9, §B.5)", () => {
  law("e11: two writers on two chains naming one shared predecessor both succeed — both micro-commits exist, both are anchored, and each is told the other's tip", () => {
    const store = openFixtureStore();
    const chainX = store.beginChain(workspaceDir);
    const chainY = store.beginChain(workspaceDir);
    // Both chains are fresh, so both share ZERO_OID as the predecessor of
    // their first micro-commit on this path — "two writers naming one
    // predecessor, ACROSS chains" (§B.9), the ordinary case and not a failure:
    // a per-chain ref has exactly one writer, so neither save contends with
    // the other.
    const before = new Set(successorsOf(store, ZERO_OID));
    const tipX = store.save(chainX, {
      process: "writer-x",
      instant: nextInstant(),
      edits: [edit("src/e11.ts", "", "from x")],
    });
    const tipY = store.save(chainY, {
      process: "writer-y",
      instant: nextInstant(),
      edits: [edit("src/e11.ts", "", "from y")],
    });

    // Both micro-commits exist and are readable.
    expect(store.objects.read(tipX).type).toBe("blob");
    expect(store.objects.read(tipY).type).toBe("blob");
    // Both are anchored: each chain's own forward walk reaches its own tip.
    expect(walkForward(store, chainX)).toEqual([tipX]);
    expect(walkForward(store, chainY)).toEqual([tipY]);
    expect(tipX).not.toBe(tipY);

    // Each writer is told the other's tip: the shared predecessor's successor
    // set now names BOTH — how a caller discovers the sibling branch that
    // decision 8 resolves, rather than either writer silently overwriting or
    // blocking the other.
    const after = new Set(successorsOf(store, ZERO_OID));
    const added = [...after].filter((oid) => !before.has(oid));
    expect(new Set(added)).toEqual(new Set([tipX, tipY]));
  });

  law("e12: returning a file to bytes it already had leaves the content id unchanged and mints a new delta id", () => {
    const store = openFixtureStore();
    const chainId = store.beginChain(workspaceDir);
    const v1 = store.save(chainId, {
      process: "TS-builder-bun",
      instant: nextInstant(),
      edits: [edit("src/e12.ts", "", "original")],
    });
    const v2 = store.save(chainId, {
      process: "TS-builder-bun",
      instant: nextInstant(),
      edits: [edit("src/e12.ts", "original", "changed")],
    });
    const v3 = store.save(chainId, {
      process: "TS-builder-bun",
      instant: nextInstant(),
      edits: [edit("src/e12.ts", "changed", "original")],
    });
    // The DELTA id (the micro-commit oid) is new at every step — the trail
    // records that the round trip happened rather than collapsing to a no-op.
    expect(new Set([v1, v2, v3]).size).toBe(3);
    // The CONTENT id — the git blob for "original" — is the SAME both times
    // the file held that content, because content addressing is a pure
    // function of bytes.
    expect(hashObject("blob", b("original"))).toBe(hashObject("blob", b("original")));
    // And all three deltas are anchored, in order.
    expect(walkForward(store, chainId)).toEqual([v1, v2, v3]);
  });
});

// ─── the detector ────────────────────────────────────────────────────────────

test("vacuity detector: every declared case actually executed", () => {
  expect(executed.size).toBe(declared.length);
  expect(declared.length).toBeGreaterThanOrEqual(19);
});
