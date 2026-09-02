/**
 * {<The anchor's red suite — ADR-0045 §B.3 (R5's construction), AD2-corrected.
 * Each save mints the micro-commit blob, a tree naming ONLY THE OBJECTS THAT
 * SAVE MINTED — each entry named by its own oid hex — and a new anchor commit
 * whose parent is the prior anchor, then fast-forwards
 * `refs/writ/pending/<chain-id>`. Earlier objects stay reachable through the
 * PARENT ANCHOR CHAIN, never through repetition inside each tree. AN EARLIER
 * DRAFT of this suite taught the "accumulated" reading — every anchor tree
 * listing the chain's full object history so far — which is WITHDRAWN: it is
 * the exact O(chain²) mechanism this design exists to remove, rediscovered
 * inside it, and a real replay measurement caught it as loose-object bytes
 * growing 29.9× over a 16× save range before the build contract's AD2
 * amendment corrected the text. "Three to five objects per save" is the cost
 * claim the whole design rests on (§1's F8, §6's killer 1) — asserted here
 * mechanically, by counting objects actually added to the store AND by the
 * anchor tree's own entry count staying CONSTANT over a 2000-save chain, never
 * by argument. ^invariant ^why ^ad2 ^withdrawn-and-corrected>}
 *
 * {<REACHABILITY is the killing test for A4/V2: a plain clone must NOT carry
 * `refs/writ/*` (R5 statement 1 — "a plain clone is not a backup"), and every
 * anchored object must survive `git gc --prune=now` (R5 statement 3 — no window
 * where an object is written and unanchored). Delete the anchoring and both
 * halves die. ^contract ^reachability>}
 *
 * {<SINGLE WRITER (R5 statement 2): a `refs/writ/pending/<chain-id>` ref has
 * EXACTLY ONE WRITER. A failed compare-and-swap on it is not contention to
 * retry — it is evidence the invariant is broken, surfaced with both ref values
 * named, never silently retried. ^contract ^single-writer>}
 *
 * {<SEALING: at a checkpoint the chain seals under
 * `refs/writ/chains/<checkpoint-oid>` and the pending ref is retired. The
 * checkpoint commit itself stays PURE GIT — no chain parent, no writ metadata
 * in its hashed content — because a chain parent would surface anchor commits
 * in every external `git log` (decision 4, §B.3). ^contract ^sealing>}
 *
 * {<LOCK DISCIPLINE, CORRECTED TWICE (§B.9). First correction: any reading of
 * "writ takes no lock files" is withdrawn as unsound. Second correction, from
 * amendment P3-A3 and the reason this header changed again: the rule SPLITS BY
 * WHICH REF. On a PER-CHAIN PENDING ref — which is the only kind this suite's
 * save path touches — there is exactly one writer by construction, so a lock
 * left behind between `O_CREAT|O_EXCL` and the rename that would have released
 * it can only be an abandoned attempt of this session's own, and is broken
 * automatically by the next writer, which succeeds. On the SHARED LINEAGE ref
 * a stale lock is NEVER auto-broken; it is surfaced. This header previously
 * stated the unified rule, which is now true only of the ref class below, and
 * its "records the break" clause pointed at an event directory amendment P3-A4
 * has removed from the design. refs.test.ts carries both halves.
 * ^contract ^lock-discipline ^p3-a3 ^corrected>}
 *
 * {<COMMIT METADATA DETERMINISM (§3, BC5): anchor commits take the PINNED
 * identity `Writ <writ@soverain.invalid>` and timestamp `0 +0000` — never the
 * wall clock — so two mints of one save under different clocks produce ONE
 * commit id. Without this the recovery law of §3 is false: a retried step would
 * mint a different anchor id every time it re-ran. ^contract ^determinism ^bc5>}
 *
 * {<The vacuity detector at the end is mechanical. ^contract ^anti-vacuity>}
 */
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  decodeCommit,
  decodeTree,
  encodeCommit,
  encodeTree,
  hashObject,
} from "../../src/native/objects.ts";
import { RefCasError } from "../../src/native/refs.ts";
import { ZERO_OID, decodeMicroCommit } from "../../src/native/microcommit.ts";
import { openStore, type CapturedOp, type Edit, type WritStore } from "../../src/native/anchor.ts";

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
 * (§2.5's `kind:"boundary"`). This suite tests the anchor/sealing machinery,
 * not the captured-op entry point, so boundary is the right, simple producer. */
const edit = (path: string, previous: string, next: string): Edit => ({
  path,
  kind: "boundary",
  previous: b(previous),
  next: b(next),
});
/** SaveInput.instant is a required, caller-supplied field (§2.5) — never a
 * clock read inside the store. A monotonic counter is enough for a suite that
 * never asserts on the instant's actual value (the ONE test that does care
 * about instant, commit-metadata determinism below, supplies its own fixed
 * value instead of this counter). */
let clock = 1_700_000_000;
function nextInstant(): number {
  return clock++;
}
const AUTHOR = "W <w@x.invalid> 1700000000 +0000";

/** Counts LOOSE objects under `<gitDir>/objects/xx/*` — no packing happens
 * between the before/after snapshots in the object-budget tests below. */
function countLooseObjects(dir: string): number {
  const objectsDir = join(dir, "objects");
  let count = 0;
  for (const entry of readdirSync(objectsDir, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;
    if (entry.name === "info" || entry.name === "pack") continue;
    if (!/^[0-9a-f]{2}$/.test(entry.name)) continue;
    count += readdirSync(join(objectsDir, entry.name)).length;
  }
  return count;
}

/** Mints a bare, minimal checkpoint-shaped commit directly — standing in for
 * checkpoint.ts's real minting (B3, a sibling module this suite does not
 * depend on) so anchor.ts's sealing behaviour can be tested in isolation. */
function mintCheckpoint(
  store: WritStore,
  message: string,
  parents: string[] = [],
): { oid: string; bytes: Uint8Array } {
  const emptyTreeOid = store.objects.writeLoose("tree", encodeTree([]));
  const bytes = encodeCommit({ tree: emptyTreeOid, parents, author: AUTHOR, committer: AUTHOR, message });
  const oid = store.objects.writeLoose("commit", bytes);
  return { oid, bytes };
}

let parent: string;
let repo: string;
let gitDir: string;
let workspaceDir: string;

/** A real SHA-256 git repository, used ONLY as an oracle (gc, clone, fetch),
 * never as writ's implementation. */
beforeAll(() => {
  parent = mkdtempSync(join(tmpdir(), "writ-anchor-"));
  repo = join(parent, "repo");
  mkdirSync(repo);
  execFileSync("git", ["init", "--object-format=sha256", "-q", repo]);
  gitDir = join(repo, ".git");
  workspaceDir = repo;
});
afterAll(() => {
  rmSync(parent, { recursive: true, force: true });
});

// ─── §B.3 / §B.4: object budget per save ─────────────────────────────────────

describe("object budget per save (§B.3, §B.4)", () => {
  law("a save mints between 3 and 5 objects inclusive", () => {
    const store = openStore(gitDir);
    const chainId = store.beginChain(workspaceDir);
    const before = countLooseObjects(gitDir);
    store.save(chainId, { process: "TS-builder-bun", instant: nextInstant(), edits: [edit("src/a.ts", "", "hello")] });
    const after = countLooseObjects(gitDir);
    const delta = after - before;
    expect(delta).toBeGreaterThanOrEqual(3);
    expect(delta).toBeLessThanOrEqual(5);
  });

  law("the anchor commit's parent is the prior anchor commit", () => {
    const store = openStore(gitDir);
    const chainId = store.beginChain(workspaceDir);
    store.save(chainId, { process: "TS-builder-bun", instant: nextInstant(), edits: [edit("src/b.ts", "", "one")] });
    store.save(chainId, { process: "TS-builder-bun", instant: nextInstant(), edits: [edit("src/b.ts", "one", "two")] });
    const anchors = store.anchorCommits(chainId);
    expect(anchors.length).toBe(2);
    const second = decodeCommit(store.objects.read(anchors[1]!).payload);
    expect(second.parents).toEqual([anchors[0]!]);
  });

  law("the pending ref fast-forwards to the latest anchor commit after each save", () => {
    const store = openStore(gitDir);
    const chainId = store.beginChain(workspaceDir);
    store.save(chainId, { process: "TS-builder-bun", instant: nextInstant(), edits: [edit("src/c.ts", "", "one")] });
    const anchors1 = store.anchorCommits(chainId);
    expect(store.refs.read(`refs/writ/pending/${chainId}`)).toBe(anchors1[anchors1.length - 1]!);

    store.save(chainId, { process: "TS-builder-bun", instant: nextInstant(), edits: [edit("src/c.ts", "one", "two")] });
    const anchors2 = store.anchorCommits(chainId);
    expect(anchors2.length).toBe(2);
    expect(store.refs.read(`refs/writ/pending/${chainId}`)).toBe(anchors2[anchors2.length - 1]!);
  });
});

// ─── decision 1: the zero oid / empty predecessor list at chain genesis ─────

describe("chain genesis (decision 1)", () => {
  law("beginChain with no explicit baseCheckpoint mints a first micro-commit whose baseCheckpoint is the zero oid", () => {
    const store = openStore(gitDir);
    const chainId = store.beginChain(workspaceDir);
    const mcOid = store.save(chainId, { process: "TS-builder-bun", instant: nextInstant(), edits: [edit("src/d.ts", "", "content")] });
    const mc = decodeMicroCommit(store.objects.read(mcOid).payload);
    expect(mc.baseCheckpoint).toBe(ZERO_OID);
  });

  law("a chain's first micro-commit has an EMPTY predecessor list, not a zero-oid entry", () => {
    // §2.2/decision 1: predecessorCount is a COUNT followed by that many oids;
    // a chain's first micro-commit has count ZERO. There is no longer a single
    // fixed "predecessor" field that could hold a placeholder zero oid.
    const store = openStore(gitDir);
    const chainId = store.beginChain(workspaceDir);
    const mcOid = store.save(chainId, { process: "TS-builder-bun", instant: nextInstant(), edits: [edit("src/e.ts", "", "content")] });
    const mc = decodeMicroCommit(store.objects.read(mcOid).payload);
    expect(mc.predecessors).toEqual([]);
  });

  law("beginChain accepts an explicit baseCheckpoint, which becomes the first micro-commit's baseCheckpoint", () => {
    const store = openStore(gitDir);
    const { oid: checkpointOid } = mintCheckpoint(store, "fake checkpoint\n");
    const chainId = store.beginChain(workspaceDir, checkpointOid);
    const mcOid = store.save(chainId, { process: "TS-builder-bun", instant: nextInstant(), edits: [edit("src/f.ts", "", "content")] });
    const mc = decodeMicroCommit(store.objects.read(mcOid).payload);
    expect(mc.baseCheckpoint).toBe(checkpointOid);
  });
});

// ─── §B.3: reachability survives gc — killing test for A4/V2 ────────────────

describe("reachability survives gc (§B.3, killing test for A4/V2)", () => {
  law("every micro-commit blob is still readable after `git gc --prune=now`", () => {
    const store = openStore(gitDir);
    const chainId = store.beginChain(workspaceDir);
    const oids = [
      store.save(chainId, { process: "TS-builder-bun", instant: nextInstant(), edits: [edit("src/gc.ts", "", "v1")] }),
      store.save(chainId, { process: "TS-builder-bun", instant: nextInstant(), edits: [edit("src/gc.ts", "v1", "v2")] }),
      store.save(chainId, { process: "TS-builder-bun", instant: nextInstant(), edits: [edit("src/gc.ts", "v2", "v3")] }),
    ];

    execFileSync("git", ["-C", repo, "gc", "--prune=now", "-q"]);

    const freshStore = openStore(gitDir);
    for (const oid of oids) {
      expect(freshStore.objects.read(oid).type).toBe("blob");
    }
  });
});

// ─── R5 statement 1: a plain clone is not a backup ───────────────────────────

describe("a plain clone omits refs/writ/*, the explicit refspec recovers it (R5 statement 1)", () => {
  let pendingRef: string;
  let clonePath: string;

  law("a plain `git clone` cannot resolve refs/writ/pending/<chain-id>", () => {
    const store = openStore(gitDir);
    const chainId = store.beginChain(workspaceDir);
    store.save(chainId, { process: "TS-builder-bun", instant: nextInstant(), edits: [edit("src/clone.ts", "", "v1")] });
    pendingRef = `refs/writ/pending/${chainId}`;

    // A plain clone needs at least one ordinary git ref to be non-degenerate.
    const { oid: headOid } = mintCheckpoint(store, "root\n");
    execFileSync("git", ["-C", repo, "symbolic-ref", "HEAD", "refs/heads/main"]);
    execFileSync("git", ["-C", repo, "update-ref", "refs/heads/main", headOid]);

    clonePath = join(parent, "clone1");
    execFileSync("git", ["clone", "-q", repo, clonePath]);

    let threw = false;
    try {
      execFileSync("git", ["-C", clonePath, "rev-parse", pendingRef], {
        stdio: ["ignore", "ignore", "ignore"],
      });
    } catch {
      threw = true;
    }
    expect(threw).toBe(true);
  });

  law("fetching with the explicit refspec `refs/writ/*:refs/writ/*` recovers it", () => {
    execFileSync("git", ["-C", clonePath, "fetch", "-q", repo, "refs/writ/*:refs/writ/*"]);
    const recovered = execFileSync("git", ["-C", clonePath, "rev-parse", pendingRef], {
      encoding: "utf8",
    }).trim();
    const original = execFileSync("git", ["-C", repo, "rev-parse", pendingRef], { encoding: "utf8" }).trim();
    expect(recovered).toBe(original);
  });
});

// ─── R5 statement 2: single writer, negative probe ───────────────────────────

describe("single writer (R5 statement 2, negative probe)", () => {
  law("NEGATIVE: a second writer's CAS on the pending ref fails and is surfaced with both ref values, and it is not retried", () => {
    const store = openStore(gitDir);
    const chainId = store.beginChain(workspaceDir);
    store.save(chainId, { process: "TS-builder-bun", instant: nextInstant(), edits: [edit("src/sw.ts", "", "v1")] });
    const afterFirst = store.anchorCommits(chainId);
    store.save(chainId, { process: "TS-builder-bun", instant: nextInstant(), edits: [edit("src/sw.ts", "v1", "v2")] });
    const afterSecond = store.anchorCommits(chainId);

    const staleAnchor = afterFirst[afterFirst.length - 1]!;
    const currentAnchor = afterSecond[afterSecond.length - 1]!;
    expect(staleAnchor).not.toBe(currentAnchor);

    const pendingRef = `refs/writ/pending/${chainId}`;
    const forgedOid = hashObject("blob", b("forged-by-a-rogue-second-writer"));
    let threw: unknown;
    try {
      // A second writer whose own view of the chain is stale by one save —
      // exactly the shape a broken single-writer invariant would produce.
      store.refs.update(pendingRef, forgedOid, staleAnchor);
    } catch (e) {
      threw = e;
    }
    expect(threw).toBeInstanceOf(RefCasError);
    const err = threw as RefCasError;
    expect(err.expected).toBe(staleAnchor);
    expect(err.found).toBe(currentAnchor);
    // Not retried, not swallowed: the ref is exactly where the legitimate
    // writer left it.
    expect(store.refs.read(pendingRef)).toBe(currentAnchor);
  });
});

// ─── §2.3 / §B.3: sealing ─────────────────────────────────────────────────────

describe("sealing (§2.3, §B.3)", () => {
  law("sealing moves the chain under refs/writ/chains/<checkpoint-oid> and retires the pending ref", () => {
    const store = openStore(gitDir);
    const chainId = store.beginChain(workspaceDir);
    store.save(chainId, { process: "TS-builder-bun", instant: nextInstant(), edits: [edit("src/seal.ts", "", "v1")] });
    const anchors = store.anchorCommits(chainId);
    const finalAnchor = anchors[anchors.length - 1]!;
    const { oid: checkpointOid } = mintCheckpoint(store, "seal checkpoint\n");

    store.sealChain(chainId, checkpointOid);

    expect(store.refs.read(`refs/writ/pending/${chainId}`)).toBeNull();
    expect(store.refs.read(`refs/writ/chains/${checkpointOid}`)).toBe(finalAnchor);
  });

  law("the sealed chain survives `git gc --prune=now`", () => {
    const store = openStore(gitDir);
    const chainId = store.beginChain(workspaceDir);
    const mcOid = store.save(chainId, { process: "TS-builder-bun", instant: nextInstant(), edits: [edit("src/seal-gc.ts", "", "v1")] });
    const { oid: checkpointOid } = mintCheckpoint(store, "seal-gc checkpoint\n");
    store.sealChain(chainId, checkpointOid);

    execFileSync("git", ["-C", repo, "gc", "--prune=now", "-q"]);

    const freshStore = openStore(gitDir);
    expect(freshStore.refs.read(`refs/writ/chains/${checkpointOid}`)).not.toBeNull();
    expect(freshStore.objects.read(mcOid).type).toBe("blob");
  });

  law("the checkpoint commit itself has no chain parent and no writ metadata in its hashed content", () => {
    const store = openStore(gitDir);
    const chainId = store.beginChain(workspaceDir);
    store.save(chainId, { process: "TS-builder-bun", instant: nextInstant(), edits: [edit("src/seal-pure.ts", "", "v1")] });
    const { oid: checkpointOid, bytes: originalBytes } = mintCheckpoint(store, "pure checkpoint\n");

    store.sealChain(chainId, checkpointOid);

    const afterBytes = store.objects.read(checkpointOid).payload;
    // Byte-for-byte unchanged: sealing never rewrites the checkpoint commit's
    // own hashed content.
    expect(afterBytes.length).toBe(originalBytes.length);
    expect([...afterBytes].every((byte, i) => byte === originalBytes[i])).toBe(true);
    const decoded = decodeCommit(afterBytes);
    expect(decoded.parents).toEqual([]); // no chain parent — only what we minted
  });

  law("NEGATIVE: sealing an unknown chain id is refused", () => {
    const store = openStore(gitDir);
    const { oid: checkpointOid } = mintCheckpoint(store, "orphan checkpoint\n");
    expect(() => store.sealChain("chain-that-was-never-begun", checkpointOid)).toThrow();
  });
});

// ─── AD2: the anchor tree names only THIS save's objects ────────────────────

describe("the anchor tree names only this save's objects (§B.3, AD2 — killing the quadratic mechanism)", () => {
  law("anchor tree entry count is CONSTANT across a 2000-save chain", () => {
    const store = openStore(gitDir);
    const chainId = store.beginChain(workspaceDir);
    const checkAt = new Set([1, 2, 1000, 2000]);
    const counts: number[] = [];

    for (let i = 1; i <= 2000; i++) {
      store.save(chainId, {
        process: "TS-builder-bun",
        instant: nextInstant(),
        edits: [edit(`src/big-${i}.ts`, "", `v${i}`)],
      });
      if (checkAt.has(i)) {
        const anchors = store.anchorCommits(chainId);
        const latestAnchor = anchors[anchors.length - 1]!;
        const commit = decodeCommit(store.objects.read(latestAnchor).payload);
        const tree = decodeTree(store.objects.read(commit.tree).payload);
        counts.push(tree.length);
      }
    }

    // The ACCUMULATED (withdrawn) reading would show counts growing roughly
    // linearly with save index — 2, 2, ~1000, ~2000 — which is the exact
    // quadratic-bytes mechanism AD2 exists to kill. The pinned reading names
    // only what THIS save minted, so every sampled count is the SAME value.
    expect(counts.length).toBe(checkAt.size);
    expect(new Set(counts).size).toBe(1);
    expect(counts[0]!).toBeGreaterThan(0);
    expect(counts[0]!).toBeLessThanOrEqual(5);
  });
});

// ─── §B.9: no lock survives a crashed holder ─────────────────────────────────

describe("no lock survives a crashed holder (§B.9, §B.10)", () => {
  law("a `<ref>.lock` left mid-save (simulating a crash between O_EXCL and rename) is broken by the next writer, which succeeds", () => {
    const store = openStore(gitDir);
    const chainId = store.beginChain(workspaceDir);
    store.save(chainId, { process: "TS-builder-bun", instant: nextInstant(), edits: [edit("src/crash.ts", "", "v1")] });
    const pendingRef = `refs/writ/pending/${chainId}`;

    // Simulate a writer that crashed AFTER taking the lock but BEFORE the
    // rename that would have released it — the exact window §B.10 names. This
    // is the ref-level analogue of refs.test.ts's own stale-lock case,
    // exercised here through the chain-level save() path.
    const lockPath = join(gitDir, pendingRef) + ".lock";
    writeFileSync(lockPath, "");
    const stale = new Date(Date.now() - 31_000);
    utimesSync(lockPath, stale, stale);

    const before = store.anchorCommits(chainId);
    store.save(chainId, { process: "TS-builder-bun", instant: nextInstant(), edits: [edit("src/crash.ts", "v1", "v2")] });
    const after = store.anchorCommits(chainId);

    expect(after.length).toBe(before.length + 1); // the next writer succeeded
    expect(existsSync(lockPath)).toBe(false); // and left nothing for a human to clean
  });
});

// ─── §3, BC5: commit metadata determinism ────────────────────────────────────

describe("commit metadata determinism (§3, BC5)", () => {
  law("two mints of one save under different wall clocks produce ONE commit id", () => {
    const originalNow = Date.now;
    const store = openStore(gitDir);
    try {
      // The SAME instant, process, and edits both times — the only thing that
      // differs is Date.now(). Anchor commits take the PINNED identity and
      // timestamp (§3), never the wall clock, so this must not matter.
      Date.now = () => 1_000_000_000_000;
      const chainA = store.beginChain(workspaceDir);
      store.save(chainA, {
        process: "clock-probe",
        instant: 1700000000,
        edits: [edit("src/det.ts", "", "same content")],
      });
      const anchorA = store.anchorCommits(chainA)[store.anchorCommits(chainA).length - 1]!;

      Date.now = () => 1_900_000_000_000; // a wildly different wall clock
      const chainB = store.beginChain(workspaceDir);
      store.save(chainB, {
        process: "clock-probe",
        instant: 1700000000,
        edits: [edit("src/det.ts", "", "same content")],
      });
      const anchorB = store.anchorCommits(chainB)[store.anchorCommits(chainB).length - 1]!;

      // Chain id is not identity-bearing anywhere in §2.2's byte enumeration,
      // so chainA's and chainB's first saves are logically the SAME
      // micro-commit, process-writing, anchor tree and (with pinned metadata)
      // anchor commit — independent of which wall clock minted them.
      expect(anchorA).toBe(anchorB);

      const decoded = decodeCommit(store.objects.read(anchorA).payload);
      expect(decoded.author).toBe("Writ <writ@soverain.invalid> 0 +0000");
      expect(decoded.committer).toBe("Writ <writ@soverain.invalid> 0 +0000");
    } finally {
      Date.now = originalNow;
    }
  });
});

// ─── captured ops become ONE hunk per replaced span (§2.1, decision 2) ──────

/*
 * {<This block exists because `editDelta`'s captured branch — which THIS module
 *  owns — had no case in this suite at all: the header above says the suite
 *  tests anchor/sealing and uses boundary edits as its producer, so the captured
 *  entry point was exercised only indirectly by downstream suites. The defect
 *  that found the gap: a captured full rewrite emits a REMOVE and an INSERT at
 *  the same offset, and mapping each op to its own hunk produced two hunks at
 *  offset 0, which `canonicalize` correctly refused as overlapping. Ordinary
 *  editing — "one\n" becoming "two\n" — was therefore unrepresentable through
 *  the identity-bearing producer, and the failure surfaced three suites away in
 *  a checkpoint round-trip law.
 *
 *  The hunk model is a TRIPLE, (offset, removed, inserted): a remove and an
 *  insert at one offset are one replacement, not two events. delta.ts is right
 *  to refuse the overlap; the conversion was wrong. ^contract ^captured
 *  ^regression>}
 */
describe("captured ops convert to canonical hunks (§2.1, decision 2)", () => {
  const cap = (path: string, ops: CapturedOp[]): Edit => ({ path, kind: "captured", ops });

  law("two adjacent full rewrites sharing no common prefix each mint a micro-commit", () => {
    const store = openStore(gitDir);
    const chainId = store.beginChain(workspaceDir);
    // "one\n" → "two\n": remove the whole span, insert the replacement, both at 0.
    const first = store.save(chainId, {
      process: "TS-builder-bun",
      instant: nextInstant(),
      edits: [cap("rewrite.txt", [{ kind: "insert", offset: 0, bytes: b("one\n") }])],
    });
    const second = store.save(chainId, {
      process: "TS-builder-bun",
      instant: nextInstant(),
      edits: [
        cap("rewrite.txt", [
          { kind: "remove", offset: 0, bytes: b("one\n") },
          { kind: "insert", offset: 0, bytes: b("two\n") },
        ]),
      ],
    });
    expect(first).toMatch(/^[0-9a-f]{64}$/);
    expect(second).toMatch(/^[0-9a-f]{64}$/);
    expect(second).not.toBe(first);
    expect(store.chainLength(chainId)).toBe(2);
  });

  law("NEGATIVE: a genuinely overlapping captured stream is still REFUSED", () => {
    // The fix must not become "merge anything that collides". Two removes whose
    // spans overlap describe an edit nobody performed, and silently
    // reconciling them would mint a delta for a fiction.
    const store = openStore(gitDir);
    const chainId = store.beginChain(workspaceDir);
    expect(() =>
      store.save(chainId, {
        process: "TS-builder-bun",
        instant: nextInstant(),
        edits: [
          cap("bad.txt", [
            { kind: "remove", offset: 0, bytes: b("abcd") },
            { kind: "remove", offset: 2, bytes: b("cdef") },
          ]),
        ],
      }),
    ).toThrow();
  });
});

// ─── the detector ────────────────────────────────────────────────────────────

test("vacuity detector: every declared case actually executed", () => {
  expect(executed.size).toBe(declared.length);
  expect(declared.length).toBeGreaterThanOrEqual(17);
});
