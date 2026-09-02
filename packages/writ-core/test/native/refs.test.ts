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
 * {<§B.9: WRIT TAKES NO LOCK FILES, ANYWHERE — the only concurrency primitive is
 * git's own compare-and-swap ref update, at most 8 attempts with backoff at the
 * caller's layer, and a loser is told "expected X, found Y", never a bare
 * boolean. The stale-lock defect that bricked a desk permanently
 * (writ-redesign-gate-review.rn:83) has no mechanism here because there is no
 * lock to go stale — and that absence is a filesystem sweep below, not a
 * comment. ^contract ^no-locks>}
 *
 * {<§B.16 / F8: writ speaks refs natively — loose files plus packed-refs READ
 * support — and spawns NO git subprocess on the read or write path. A git
 * binary appears only as an ORACLE in this suite's own fixtures (worktree,
 * pack-refs, clone-adjacent plumbing), never as writ's implementation.
 * ^contract ^native-io>}
 *
 * {<The vacuity detector at the end is mechanical: it compares the set of cases
 * that actually executed against the set declared. ^contract ^anti-vacuity>}
 */
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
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
    // object AND in its message.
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

// ─── §B.9: no lock files, anywhere ───────────────────────────────────────────

describe("no lock files, anywhere (§B.9)", () => {
  law("NEGATIVE: no *.lock file exists anywhere under the git dir after a create", () => {
    const store = new RefStore(gitDir);
    const oid = hashObject("blob", b("no-lock-create"));
    store.update("refs/writ/pending/no-lock-create", oid, null);
    expect(findLockFiles(gitDir)).toEqual([]);
  });

  law("NEGATIVE: no *.lock file exists anywhere under the git dir after a successful CAS update", () => {
    const store = new RefStore(gitDir);
    const ref = "refs/writ/pending/no-lock-update";
    const oidA = hashObject("blob", b("no-lock-update-a"));
    const oidB = hashObject("blob", b("no-lock-update-b"));
    store.update(ref, oidA, null);
    store.update(ref, oidB, oidA);
    expect(findLockFiles(gitDir)).toEqual([]);
  });

  law("NEGATIVE: no *.lock file exists anywhere under the git dir after a FAILED CAS update", () => {
    const store = new RefStore(gitDir);
    const ref = "refs/writ/pending/no-lock-fail";
    const oidA = hashObject("blob", b("no-lock-fail-a"));
    const oidWrong = hashObject("blob", b("no-lock-fail-wrong"));
    const oidNew = hashObject("blob", b("no-lock-fail-new"));
    store.update(ref, oidA, null);
    expect(() => store.update(ref, oidNew, oidWrong)).toThrow();
    expect(findLockFiles(gitDir)).toEqual([]);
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
  expect(declared.length).toBeGreaterThanOrEqual(15);
});
