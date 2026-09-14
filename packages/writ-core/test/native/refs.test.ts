/**
 * {<The ref store's red suite. ADR-0045 §2.3 and §B.15 (the store-location law):
 * every writ ref and object lives in the repository's COMMON git directory —
 * `git rev-parse --git-common-dir` — NEVER in a linked worktree's private git
 * directory. This is not a nicety; it is the fix for a MEASURED data-loss
 * defect (writ-redesign-gate-review.rn — a save history that lived under a
 * worktree's private `.git` and vanished on `git worktree remove`). The
 * worktree-survival case below is the killing test: delete the anchoring logic
 * and it reproduces exactly that loss. ^invariant ^why>}
 *
 * {<§2.3/§B.9, CORRECTED (build contract §2.3, BC2): an earlier draft of this
 * suite taught "WRIT TAKES NO LOCK FILES, ANYWHERE." That sentence is
 * WITHDRAWN as unsound, not merely optimistic: there is no portable lockless
 * value-compare-and-swap over file content on POSIX, and the lockless
 * alternative — write a temp file and rename — is atomic REPLACEMENT, not
 * comparison, so two racers can both "succeed" while one update silently
 * vanishes (writ-redesign-gate-review.rn:85, the indistinguishable-loss
 * disease this whole design exists to remove).
 *
 * The law that DOES hold, and that this suite now pins: an update takes
 * `<ref>.lock` with `O_CREAT|O_EXCL`, verifies the expected old value UNDER the
 * lock, and renames into place — git's own protocol, implemented natively, no
 * subprocess. A LOCK IS NEVER PERSISTENT STATE, and since amendment P3-A3 that
 * law SPLITS BY WHICH REF, because the split follows an invariant the design
 * already has. On a PER-CHAIN PENDING REF (`refs/writ/pending/*`) there is
 * exactly one writer by construction, so a stale lock there can only be an
 * abandoned attempt of this session's own and is BROKEN AUTOMATICALLY by the
 * next writer — there is no second writer to race, which is why breaking is
 * safe. On the SHARED LINEAGE REF (`refs/writ/heads/*`) a stale lock is NEVER
 * broken automatically: it is SURFACED, naming the holder and the command that
 * clears it. That is the accepted, bounded residue the design names rather than
 * argues away, and it is strictly better than the measured defect it replaces
 * (writ-redesign-gate-review.rn:83) — that one required a human too, and did
 * not say so. An earlier version of this header stated the unified rule ("one
 * left by a dead holder is BROKEN by the next writer and the break is
 * RECORDED"), which was true of the twice-amended design and would now let a
 * lineage-ref auto-break pass as lawful; the "recorded" half pointed at an
 * event directory amendment P3-A4 has since removed from the design entirely.
 * Failing to TAKE the lock is CONTENTION —
 * retry, at most 8 attempts, exponential backoff from 5 ms; taking it and
 * finding a value other than expected is a MISMATCH — reported
 * `expected X, found Y` and never retried. These are different answers, and a
 * suite that returns one indistinguishable answer for both reproduces the
 * measured 6-of-100 defect (`:85`). ^contract ^lock-discipline
 * ^withdrawn-and-corrected>}
 *
 * {<§B.16 / F8: writ speaks refs natively — loose files plus packed-refs READ
 * (and, per §2.3(d), REWRITE) support — and spawns NO git subprocess on the
 * read or write path. A git binary appears only as an ORACLE in this suite's
 * own fixtures (worktree, pack-refs, clone-adjacent plumbing), never as writ's
 * implementation. ^contract ^native-io>}
 *
 * {<The vacuity detector at the end is mechanical: it compares the set of cases
 * that actually executed against the set declared. ^contract ^anti-vacuity>}
 */
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { execFileSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  utimesSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { ObjectStore, hashObject } from "../../src/native/objects.ts";
import { RefCasError, RefStore } from "../../src/native/refs.ts";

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

/** Recursively finds every file under `dir` whose name matches `*.lock`. */
function findLockFiles(dir: string): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) out.push(...findLockFiles(full));
    else if (entry.name.endsWith(".lock")) out.push(full);
  }
  return out;
}

/** Counts child processes started while `fn` runs. Zero is the law (§B.16). */
function countingSpawns<T>(fn: () => T): { value: T; spawns: number } {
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
  try {
    return { value: fn(), spawns };
  } finally {
    Object.assign(cp, originals);
  }
}

let parent: string;
let repo: string;
let gitDir: string;

/** A real SHA-256 git repository, used ONLY as an oracle, never as the store. */
beforeAll(() => {
  parent = mkdtempSync(join(tmpdir(), "writ-refs-"));
  repo = join(parent, "repo");
  mkdirSync(repo);
  execFileSync("git", ["init", "--object-format=sha256", "-q", repo]);
  gitDir = join(repo, ".git");
});
afterAll(() => {
  rmSync(parent, { recursive: true, force: true });
});

// ─── §2.3 / §B.15: common git directory resolution ──────────────────────────

describe("common git directory resolution (§2.3, §B.15)", () => {
  law("RefStore resolves a worktree's gitdir to the repository's COMMON git directory", () => {
    const wtPath = join(parent, "wt-resolve");
    execFileSync("git", ["-C", repo, "worktree", "add", "-q", wtPath, "-b", "wt-resolve-branch"]);
    try {
      const oracle = execFileSync("git", ["-C", wtPath, "rev-parse", "--git-common-dir"], {
        encoding: "utf8",
      }).trim();
      const store = new RefStore(join(wtPath, ".git"));
      expect(store.commonGitDir).toBe(resolve(wtPath, oracle));
    } finally {
      execFileSync("git", ["-C", repo, "worktree", "remove", "--force", wtPath]);
    }
  });

  law("a ref AND its object, written from inside a worktree, both survive `git worktree remove --force`", () => {
    // This is the killing test for the store-location law: without it, this
    // reproduces the measured data loss at writ-redesign-gate-review.rn.
    const wtPath = join(parent, "wt-survival");
    const ref = "refs/writ/pending/wt-survival-chain";
    execFileSync("git", ["-C", repo, "worktree", "add", "-q", wtPath, "-b", "wt-survival-branch"]);

    const storeFromWorktree = new RefStore(join(wtPath, ".git"));
    const objectsFromWorktree = new ObjectStore(storeFromWorktree.commonGitDir);
    const oid = objectsFromWorktree.writeLoose("blob", b("written from a worktree"));
    storeFromWorktree.update(ref, oid, null);

    execFileSync("git", ["-C", repo, "worktree", "remove", "--force", wtPath]);

    const storeAfter = new RefStore(gitDir);
    expect(storeAfter.read(ref)).toBe(oid);
    const objectsAfter = new ObjectStore(gitDir);
    expect(new TextDecoder().decode(objectsAfter.read(oid).payload)).toBe("written from a worktree");
  });
});

// ─── compare-and-swap (§2.3, §B.9, decision 7) ───────────────────────────────

describe("compare-and-swap (§2.3, §B.9, decision 7)", () => {
  const OID_A = hashObject("blob", b("refs-cas-content-a"));
  const OID_B = hashObject("blob", b("refs-cas-content-b"));
  const OID_C = hashObject("blob", b("refs-cas-content-c"));

  /** {<Every CAS fixture ref points to an object in this suite's scratch repository, so later git-oracle operations can inspect and pack the fixture without invalid-object diagnostics. ^invariant ^scratch-repository ^test-fixture>} */
  beforeAll(() => {
    const objects = new ObjectStore(gitDir);
    expect(objects.writeLoose("blob", b("refs-cas-content-a"))).toBe(OID_A);
    expect(objects.writeLoose("blob", b("refs-cas-content-b"))).toBe(OID_B);
    expect(objects.writeLoose("blob", b("refs-cas-content-c"))).toBe(OID_C);
  });

  law("read returns null for a ref that does not exist", () => {
    const store = new RefStore(gitDir);
    expect(store.read("refs/writ/heads/desk-none/lineage-none")).toBeNull();
  });

  law("update creates a ref when expectedOld is null and the ref does not yet exist", () => {
    const store = new RefStore(gitDir);
    const ref = "refs/writ/heads/desk-cas/lineage-create";
    store.update(ref, OID_A, null);
    expect(store.read(ref)).toBe(OID_A);
  });

  law("NEGATIVE: update refuses to create when expectedOld is null but the ref already exists", () => {
    const store = new RefStore(gitDir);
    const ref = "refs/writ/heads/desk-cas/lineage-recreate";
    store.update(ref, OID_A, null);
    expect(() => store.update(ref, OID_B, null)).toThrow();
    expect(store.read(ref)).toBe(OID_A); // unchanged
  });

  law("update succeeds with the correct expected old value", () => {
    const store = new RefStore(gitDir);
    const ref = "refs/writ/heads/desk-cas/lineage-advance";
    store.update(ref, OID_A, null);
    store.update(ref, OID_B, OID_A);
    expect(store.read(ref)).toBe(OID_B);
  });

  law("NEGATIVE: update fails with a wrong expected old value, and the failure names both expected and found", () => {
    const store = new RefStore(gitDir);
    const ref = "refs/writ/heads/desk-cas/lineage-conflict";
    store.update(ref, OID_A, null);
    let threw: unknown;
    try {
      store.update(ref, OID_C, OID_B); // OID_B is wrong — the current value is OID_A
    } catch (e) {
      threw = e;
    }
    expect(threw).toBeInstanceOf(RefCasError);
    const err = threw as RefCasError;
    // Never a bare boolean/false: the failure names both values, on the error
    // object AND in its message. This is the MISMATCH answer — distinct from
    // the CONTENTION answer tested below.
    expect(err.expected).toBe(OID_B);
    expect(err.found).toBe(OID_A);
    expect(err.message).toContain(OID_B);
    expect(err.message).toContain(OID_A);
    expect(store.read(ref)).toBe(OID_A); // unchanged — no silent partial write
  });

  law("NEGATIVE: update refuses a nonexistent ref when expectedOld is a specific non-null oid", () => {
    const store = new RefStore(gitDir);
    const ref = "refs/writ/heads/desk-cas/lineage-never-existed";
    let threw: unknown;
    try {
      store.update(ref, OID_A, OID_B);
    } catch (e) {
      threw = e;
    }
    expect(threw).toBeInstanceOf(RefCasError);
    expect((threw as RefCasError).expected).toBe(OID_B);
    expect((threw as RefCasError).found).toBeNull();
  });
});

// ─── packed-refs read support (§2.3) ─────────────────────────────────────────

describe("packed-refs read support (§2.3)", () => {
  law("a ref packed with `git pack-refs --all` still resolves", () => {
    const store = new RefStore(gitDir);
    const ref = "refs/writ/pending/packed-chain";
    const oid = hashObject("blob", b("packed-ref-content"));
    new ObjectStore(gitDir).writeLoose("blob", b("packed-ref-content"));
    store.update(ref, oid, null);

    execFileSync("git", ["-C", repo, "pack-refs", "--all"]);
    // `git pack-refs --all` prunes the loose ref file it just packed by
    // default, so a successful resolution below can only come from reading
    // packed-refs — this is not a decoration, it forces the code path.
    expect(existsSync(join(gitDir, ref))).toBe(false);

    const storeAfter = new RefStore(gitDir);
    expect(storeAfter.read(ref)).toBe(oid);
  });
});

// ─── §2.3(d): packed-refs REWRITE retires a ref (OWED) ──────────────────────

describe("packed-refs REWRITE retires a ref (§2.3(d), OWED)", () => {
  law("after `git pack-refs --all`, retiring a pending ref makes it unresolvable — never resurrected from the packed file", () => {
    const store = new RefStore(gitDir);
    const ref = "refs/writ/pending/packed-retire";
    const oid = hashObject("blob", b("packed-retire-content"));
    new ObjectStore(gitDir).writeLoose("blob", b("packed-retire-content"));
    store.update(ref, oid, null);

    execFileSync("git", ["-C", repo, "pack-refs", "--all"]);
    expect(existsSync(join(gitDir, ref))).toBe(false); // packed; the loose file is pruned

    // Retiring by unlinking ONLY the (already-absent) loose file would do
    // nothing here — the packed value would resurrect it on the next read,
    // which is exactly the defect this row exists to kill. A correct
    // retirement rewrites packed-refs itself. `update(name, null, expectedOld)`
    // reuses read()'s existing null-means-absent convention rather than adding
    // a second method name for the same concept.
    store.update(ref, null, oid);

    const storeAfter = new RefStore(gitDir);
    expect(storeAfter.read(ref)).toBeNull();

    // And it is truly gone from packed-refs, not merely shadowed by an absent
    // loose file that a future `pack-refs` (or a naive reader) would un-shadow.
    const packedRefsPath = join(gitDir, "packed-refs");
    if (existsSync(packedRefsPath)) {
      const contents = readFileSync(packedRefsPath, "utf8");
      expect(contents).not.toContain(ref);
    }
  });
});

// ─── §2.3 / §B.9: lock discipline, corrected ─────────────────────────────────

describe("lock discipline, corrected (§2.3, §B.9)", () => {
  law("a successful update takes `<ref>.lock`, and none survives past the update (renamed into place)", () => {
    // "A lock is never persistent state" — during the brief critical section a
    // lock DOES exist; the law is that it never OUTLIVES the operation. This is
    // the corrected replacement for the withdrawn "no lock file ever" claim.
    const store = new RefStore(gitDir);
    const ref = "refs/writ/pending/lock-cleanup";
    const oid = hashObject("blob", b("lock-cleanup"));
    store.update(ref, oid, null);
    expect(existsSync(join(gitDir, ref) + ".lock")).toBe(false);
  });

  law("NEGATIVE: a live holder's lock is respected — a concurrent update cannot proceed while it is held, and this is CONTENTION, not a value mismatch", () => {
    const store = new RefStore(gitDir);
    const ref = "refs/writ/pending/lock-respected";
    const oidA = hashObject("blob", b("lock-respected-a"));
    store.update(ref, oidA, null);

    const lockPath = join(gitDir, ref) + ".lock";
    mkdirSync(dirname(lockPath), { recursive: true });
    writeFileSync(lockPath, ""); // a FRESH lock: mtime is now, well under the 30s staleness bound

    const oidB = hashObject("blob", b("lock-respected-b"));
    let threw: unknown;
    try {
      store.update(ref, oidB, oidA);
    } catch (e) {
      threw = e;
    } finally {
      rmSync(lockPath, { force: true }); // clean up so later cases are unaffected
    }
    expect(threw).toBeDefined();
    // Contention (failing to TAKE the lock) is a DIFFERENT answer from a
    // mismatch (taking it and finding the wrong value) — never the same
    // indistinguishable failure.
    expect(threw).not.toBeInstanceOf(RefCasError);
    expect(store.read(ref)).toBe(oidA); // the update never went through
  });

  law("a `<ref>.lock` left by a dead holder is broken by the next writer, and the break is recorded", () => {
    const store = new RefStore(gitDir);
    const ref = "refs/writ/pending/lock-stale";
    const oidA = hashObject("blob", b("lock-stale-a"));
    store.update(ref, oidA, null);

    const lockPath = join(gitDir, ref) + ".lock";
    mkdirSync(dirname(lockPath), { recursive: true });
    writeFileSync(lockPath, "");
    const stale = new Date(Date.now() - 31_000); // 31s old: past the 30s staleness bound
    utimesSync(lockPath, stale, stale);

    const oidB = hashObject("blob", b("lock-stale-b"));
    const result = store.update(ref, oidB, oidA);

    expect(store.read(ref)).toBe(oidB); // the next writer succeeded
    expect(existsSync(lockPath)).toBe(false); // the stale lock is gone
    // The break is surfaced to the caller rather than silently absorbed — "no
    // crash leaves a store a human must hand-clean" is a claim about what the
    // NEXT WRITER can observe, not merely that recovery happened invisibly.
    expect((result as { brokeStaleLock?: boolean } | undefined)?.brokeStaleLock).toBe(true);
  });

  law("NEGATIVE: a stale lock on the SHARED LINEAGE ref is NEVER broken automatically — it is surfaced (P3-A3)", () => {
    // The case above is a PER-CHAIN PENDING ref, where exactly one writer
    // exists by construction and breaking is therefore safe. This is the other
    // half of the split rule, and it is the half a naive implementation gets
    // wrong: on refs/writ/heads/* a second writer genuinely can exist, so
    // breaking a live-but-slow holder's lock is the indistinguishable-loss
    // disease (writ-redesign-gate-review.rn:85) re-entering through the door
    // built to keep it out. An implementation that breaks every stale lock
    // uniformly passes the pending-ref case above and fails here, which is
    // exactly what this law is for.
    const store = new RefStore(gitDir);
    const ref = "refs/writ/heads/desk-stale/lineage-stale";
    const oidA = hashObject("blob", b("lineage-stale-a"));
    store.update(ref, oidA, null);

    const lockPath = join(gitDir, ref) + ".lock";
    mkdirSync(dirname(lockPath), { recursive: true });
    writeFileSync(lockPath, "");
    const stale = new Date(Date.now() - 31_000); // past the same 30s bound
    utimesSync(lockPath, stale, stale);

    const oidB = hashObject("blob", b("lineage-stale-b"));
    let threw: unknown;
    try {
      store.update(ref, oidB, oidA);
    } catch (e) {
      threw = e;
    } finally {
      rmSync(lockPath, { force: true });
    }

    // It must FAIL, and fail as contention rather than as a value mismatch.
    expect(threw).toBeDefined();
    expect(threw).not.toBeInstanceOf(RefCasError);
    // The advance did not land, and the operator is told what holds it and how
    // to clear it — "an operator must act, and in exchange no concurrent
    // advance can ever be silently lost."
    expect(store.read(ref)).toBe(oidA);
    const surfaced = String((threw as Error).message);
    expect(surfaced).toContain(ref);
    // The contract (§2.3(b), taking ADR §B.9(c)'s delegation) fixes the command
    // the surfacing names. An operator who is told a lock blocks them and NOT
    // how to clear it has been handed the stale-lock defect with extra steps.
    expect(surfaced).toContain("writ unlock");
    // NEGATIVE: it must NOT name the holder's process — that field was withdrawn
    // with the holder token, and a surfacing may not name what nothing stores.
    expect(surfaced.toLowerCase()).not.toContain("holder process");
  });

  law("the ALREADY-DONE narrowing: finding the ref already at THIS request's own target is success, not a mismatch", () => {
    // ADR §B.9's CAS law as narrowed in round six, and §B.10's recovery law
    // depends on it: a re-run of the same request whose motion already landed
    // must PROCEED, not fail forever against its own completed work. Written
    // because the implementer reported this clause had no case in the suite —
    // a law with no killing check is what §B.14 forbids, and this one is
    // load-bearing for every crash window after a ref motion.
    const store = new RefStore(gitDir);
    const ref = "refs/writ/pending/already-done";
    const oidA = hashObject("blob", b("already-done-a"));
    const oidB = hashObject("blob", b("already-done-b"));
    store.update(ref, oidA, null);
    store.update(ref, oidB, oidA); // the motion lands

    // The re-run: same request, same target, but the expectation is now stale
    // because the first attempt already moved the ref.
    expect(() => store.update(ref, oidB, oidA)).not.toThrow();
    expect(store.read(ref)).toBe(oidB);
  });

  law("NEGATIVE: the narrowing is scoped to THIS request's target — a third value is still a mismatch", () => {
    // Without this probe the case above could pass under an implementation that
    // simply stopped comparing, which would delete the CAS entirely.
    const store = new RefStore(gitDir);
    const ref = "refs/writ/pending/already-done-neg";
    const oidA = hashObject("blob", b("adn-a"));
    const oidB = hashObject("blob", b("adn-b"));
    const oidC = hashObject("blob", b("adn-c"));
    store.update(ref, oidA, null);
    store.update(ref, oidB, oidA);

    // Expecting oidA, finding oidB, targeting oidC: the found value is neither
    // the expectation nor this request's own target. Still a mismatch.
    expect(() => store.update(ref, oidC, oidA)).toThrow(RefCasError);
    expect(store.read(ref)).toBe(oidB);
  });
});

// ─── namespace guard ──────────────────────────────────────────────────────────

describe("namespace guard", () => {
  law("NEGATIVE: read refuses a ref name outside refs/writ/", () => {
    const store = new RefStore(gitDir);
    expect(() => store.read("refs/heads/main")).toThrow();
  });

  law("NEGATIVE: update refuses a ref name outside refs/writ/", () => {
    const store = new RefStore(gitDir);
    const oid = hashObject("blob", b("namespace-guard"));
    expect(() => store.update("refs/heads/main", oid, null)).toThrow();
  });
});

// ─── §B.16 / F8: zero subprocess spawns ──────────────────────────────────────

describe("zero subprocess spawns (§B.16)", () => {
  law("the read path spawns ZERO subprocesses", () => {
    const store = new RefStore(gitDir);
    const oid = hashObject("blob", b("spawn-read"));
    store.update("refs/writ/pending/spawn-read", oid, null);
    const { spawns } = countingSpawns(() => store.read("refs/writ/pending/spawn-read"));
    expect(spawns).toBe(0);
  });

  law("the write path spawns ZERO subprocesses", () => {
    const store = new RefStore(gitDir);
    const oid = hashObject("blob", b("spawn-write"));
    const { spawns } = countingSpawns(() => store.update("refs/writ/pending/spawn-write", oid, null));
    expect(spawns).toBe(0);
  });
});

// ─── enumeration ──────────────────────────────────────────────────────────────

describe("enumeration", () => {
  law("list(prefix) enumerates refs under a namespace, and only that namespace", () => {
    const store = new RefStore(gitDir);
    const oidX = hashObject("blob", b("list-x"));
    const oidY = hashObject("blob", b("list-y"));
    store.update("refs/writ/desks/list-desk-x", oidX, null);
    store.update("refs/writ/desks/list-desk-y", oidY, null);
    store.update("refs/writ/pending/list-unrelated", hashObject("blob", b("list-unrelated")), null);

    const entries = store.list("refs/writ/desks/");
    const names = entries.map((e) => e.name).sort();
    expect(names).toEqual(["refs/writ/desks/list-desk-x", "refs/writ/desks/list-desk-y"]);
    const byName = new Map(entries.map((e) => [e.name, e.oid]));
    expect(byName.get("refs/writ/desks/list-desk-x")).toBe(oidX);
    expect(byName.get("refs/writ/desks/list-desk-y")).toBe(oidY);
  });
});

// ─── the detector ────────────────────────────────────────────────────────────

test("vacuity detector: every declared case actually executed", () => {
  expect(executed.size).toBe(declared.length);
  expect(declared.length).toBeGreaterThanOrEqual(18);
});
