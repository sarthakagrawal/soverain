/**
 * {<The anchor's red suite — ADR-0045 §B.3 (R5's construction). Each save mints
 * the micro-commit blob, a tree naming the chain's accumulated new objects by
 * their own hashes, and a new anchor commit whose parent is the prior anchor,
 * then fast-forwards `refs/writ/pending/<chain-id>`. "Three to five objects per
 * save" is the cost claim the whole design rests on (§1's F8, §6's killer 1) —
 * asserted here mechanically, by counting objects actually added to the store,
 * never by argument. ^invariant ^why>}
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
 * {<The vacuity detector at the end is mechanical. ^contract ^anti-vacuity>}
 */
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  decodeCommit,
  encodeCommit,
  encodeTree,
  hashObject,
} from "../../src/native/objects.ts";
import { RefCasError } from "../../src/native/refs.ts";
import { ZERO_OID, decodeMicroCommit } from "../../src/native/microcommit.ts";
import { openStore, type WritStore } from "../../src/native/anchor.ts";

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
const edit = (path: string, previous: string, next: string) => ({ path, previous, next });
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
    store.save(chainId, { process: "TS-builder-bun", edits: [edit("src/a.ts", "", "hello")] });
    const after = countLooseObjects(gitDir);
    const delta = after - before;
    expect(delta).toBeGreaterThanOrEqual(3);
    expect(delta).toBeLessThanOrEqual(5);
  });

  law("the anchor commit's parent is the prior anchor commit", () => {
    const store = openStore(gitDir);
    const chainId = store.beginChain(workspaceDir);
    store.save(chainId, { process: "TS-builder-bun", edits: [edit("src/b.ts", "", "one")] });
    store.save(chainId, { process: "TS-builder-bun", edits: [edit("src/b.ts", "one", "two")] });
    const anchors = store.anchorCommits(chainId);
    expect(anchors.length).toBe(2);
    const second = decodeCommit(store.objects.read(anchors[1]!).payload);
    expect(second.parents).toEqual([anchors[0]!]);
  });

  law("the pending ref fast-forwards to the latest anchor commit after each save", () => {
    const store = openStore(gitDir);
    const chainId = store.beginChain(workspaceDir);
    store.save(chainId, { process: "TS-builder-bun", edits: [edit("src/c.ts", "", "one")] });
    const anchors1 = store.anchorCommits(chainId);
    expect(store.refs.read(`refs/writ/pending/${chainId}`)).toBe(anchors1[anchors1.length - 1]!);

    store.save(chainId, { process: "TS-builder-bun", edits: [edit("src/c.ts", "one", "two")] });
    const anchors2 = store.anchorCommits(chainId);
    expect(anchors2.length).toBe(2);
    expect(store.refs.read(`refs/writ/pending/${chainId}`)).toBe(anchors2[anchors2.length - 1]!);
  });
});

// ─── decision 1: the zero oid at chain genesis ───────────────────────────────

describe("chain genesis uses the zero oid (decision 1)", () => {
  law("beginChain with no explicit baseCheckpoint mints a first micro-commit whose baseCheckpoint is the zero oid", () => {
    const store = openStore(gitDir);
    const chainId = store.beginChain(workspaceDir);
    const mcOid = store.save(chainId, { process: "TS-builder-bun", edits: [edit("src/d.ts", "", "content")] });
    const mc = decodeMicroCommit(store.objects.read(mcOid).payload);
    expect(mc.baseCheckpoint).toBe(ZERO_OID);
  });

  law("a chain's first micro-commit has predecessor = the zero oid", () => {
    const store = openStore(gitDir);
    const chainId = store.beginChain(workspaceDir);
    const mcOid = store.save(chainId, { process: "TS-builder-bun", edits: [edit("src/e.ts", "", "content")] });
    const mc = decodeMicroCommit(store.objects.read(mcOid).payload);
    expect(mc.predecessor).toBe(ZERO_OID);
  });

  law("beginChain accepts an explicit baseCheckpoint, which becomes the first micro-commit's baseCheckpoint", () => {
    const store = openStore(gitDir);
    const { oid: checkpointOid } = mintCheckpoint(store, "fake checkpoint\n");
    const chainId = store.beginChain(workspaceDir, checkpointOid);
    const mcOid = store.save(chainId, { process: "TS-builder-bun", edits: [edit("src/f.ts", "", "content")] });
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
      store.save(chainId, { process: "TS-builder-bun", edits: [edit("src/gc.ts", "", "v1")] }),
      store.save(chainId, { process: "TS-builder-bun", edits: [edit("src/gc.ts", "v1", "v2")] }),
      store.save(chainId, { process: "TS-builder-bun", edits: [edit("src/gc.ts", "v2", "v3")] }),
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
    store.save(chainId, { process: "TS-builder-bun", edits: [edit("src/clone.ts", "", "v1")] });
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
    store.save(chainId, { process: "TS-builder-bun", edits: [edit("src/sw.ts", "", "v1")] });
    const afterFirst = store.anchorCommits(chainId);
    store.save(chainId, { process: "TS-builder-bun", edits: [edit("src/sw.ts", "v1", "v2")] });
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
    store.save(chainId, { process: "TS-builder-bun", edits: [edit("src/seal.ts", "", "v1")] });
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
    const mcOid = store.save(chainId, { process: "TS-builder-bun", edits: [edit("src/seal-gc.ts", "", "v1")] });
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
    store.save(chainId, { process: "TS-builder-bun", edits: [edit("src/seal-pure.ts", "", "v1")] });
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

// ─── the detector ────────────────────────────────────────────────────────────

test("vacuity detector: every declared case actually executed", () => {
  expect(executed.size).toBe(declared.length);
  expect(declared.length).toBeGreaterThanOrEqual(13);
});
