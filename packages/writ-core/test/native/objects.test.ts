/**
 * {<Native git object IO. The law this suite exists to keep alive is F8's:
 * "writ speaks the object format natively; a git binary appears only where the
 * user's own git already lives" — the 227-second adoption was ~24 ms of
 * subprocess per object, and a store that spawns git per object re-earns that
 * cost. Every read and write path here is asserted to spawn ZERO subprocesses.
 * ^invariant ^why ^f8>}
 *
 * {<Cross-checking against real git is the point, not decoration: writ's oids
 * must BE git's oids, so every identity case hashes the same payload through
 * `git hash-object` in a real SHA-256 repository and compares. A suite that
 * only checked writ against itself would pass while minting a private
 * vocabulary. ^contract ^cross-check>}
 */
import { describe, expect, test, beforeAll, afterAll } from "bun:test";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync, mkdirSync, chmodSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  ObjectStore,
  decodeCommit,
  decodeTree,
  encodeCommit,
  encodeTree,
  hashObject,
  serializeObject,
  type TreeEntry,
} from "../../src/native/objects.ts";

const declared: string[] = [];
const executed = new Set<string>();
function law(name: string, fn: () => void): void {
  declared.push(name);
  test(name, () => {
    executed.add(name);
    fn();
  });
}

const b = (s: string): Uint8Array => new TextEncoder().encode(s);
const eqBytes = (x: Uint8Array, y: Uint8Array): boolean =>
  x.length === y.length && x.every((v, i) => v === y[i]);

let repo: string;
let gitDir: string;

/** A real SHA-256 git repository, used ONLY as an oracle, never as the store. */
beforeAll(() => {
  repo = mkdtempSync(join(tmpdir(), "writ-objects-"));
  execFileSync("git", ["init", "--object-format=sha256", "-q", repo]);
  gitDir = join(repo, ".git");
});
afterAll(() => {
  rmSync(repo, { recursive: true, force: true });
});

function gitHashObject(type: string, payload: Uint8Array): string {
  const r = spawnSync("git", ["-C", repo, "hash-object", "-t", type, "--stdin"], {
    input: Buffer.from(payload),
    encoding: "utf8",
  });
  if (r.status !== 0) throw new Error(`git hash-object failed: ${r.stderr}`);
  return r.stdout.trim();
}

/** Counts child processes started while `fn` runs. Zero is the law. */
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

// ─── identity: writ's oid IS git's oid ──────────────────────────────────────

describe("object identity", () => {
  law("a blob's oid equals real git's, SHA-256", () => {
    const payload = b("hello");
    expect(hashObject("blob", payload)).toBe(gitHashObject("blob", payload));
  });

  law("an empty blob's oid equals real git's", () => {
    const payload = new Uint8Array(0);
    expect(hashObject("blob", payload)).toBe(gitHashObject("blob", payload));
  });

  law("a binary, non-UTF-8 payload hashes identically to real git's", () => {
    const payload = new Uint8Array([0x00, 0xff, 0xfe, 0x80, 0x0d, 0x0a]);
    expect(hashObject("blob", payload)).toBe(gitHashObject("blob", payload));
  });

  law("every oid is 64 lowercase hex characters", () => {
    const oid = hashObject("blob", b("x"));
    expect(oid).toMatch(/^[0-9a-f]{64}$/);
  });

  law("serializeObject writes the type-and-length prefix git specifies", () => {
    // The prefix is what makes the tree hashing MODE sound (decision 10's
    // retained half); dropping it is the CVE-2012-2459 shape.
    expect(eqBytes(serializeObject("blob", b("hi")), new Uint8Array([...b("blob 2"), 0x00, ...b("hi")]))).toBe(true);
  });

  law("NEGATIVE: hashObject refuses an unknown object type", () => {
    // @ts-expect-error deliberate: the guard must exist at runtime too.
    expect(() => hashObject("widget", b("x"))).toThrow();
  });
});

// ─── trees: ordering, modes, hostile paths ──────────────────────────────────

describe("trees", () => {
  const entries: TreeEntry[] = [
    { mode: 0o100644, name: b("a.txt"), oid: hashObject("blob", b("a")) },
    { mode: 0o40000, name: b("sub"), oid: hashObject("blob", b("t")) },
    { mode: 0o100755, name: b("run.sh"), oid: hashObject("blob", b("#!/bin/sh")) },
    { mode: 0o120000, name: b("link"), oid: hashObject("blob", b("target")) },
    { mode: 0o160000, name: b("mod"), oid: hashObject("blob", b("g")) },
  ];

  law("a tree's oid equals real git's for the same entries", () => {
    const encoded = encodeTree(entries);
    expect(hashObject("tree", encoded)).toBe(gitHashObject("tree", encoded));
  });

  law("directory entries sort with the implicit trailing slash", () => {
    // The mutant that survived on the blocked candidate: sorting without the
    // implicit slash yields a repository that fails `git fsck` (treeNotSorted)
    // while `git status` stays clean. Ordering is the law; status is not the
    // observable.
    const dir: TreeEntry = { mode: 0o40000, name: b("sub"), oid: hashObject("blob", b("t")) };
    const file: TreeEntry = { mode: 0o100644, name: b("sub.txt"), oid: hashObject("blob", b("f")) };
    const decoded = decodeTree(encodeTree([file, dir]));
    // "sub/" < "sub.txt" because '/' (0x2f) < '.' (0x2e) is FALSE — '.' is 0x2e,
    // '/' is 0x2f — so "sub.txt" sorts before "sub/". The point is that the
    // comparison uses "sub/", not "sub".
    expect(new TextDecoder().decode(decoded[0]!.name)).toBe("sub.txt");
    expect(new TextDecoder().decode(decoded[1]!.name)).toBe("sub");
  });

  law("modes survive round-trip exactly: exec bit, symlink, gitlink", () => {
    const decoded = decodeTree(encodeTree(entries));
    const byName = new Map(decoded.map((e) => [new TextDecoder().decode(e.name), e.mode]));
    expect(byName.get("run.sh")).toBe(0o100755);
    expect(byName.get("link")).toBe(0o120000);
    expect(byName.get("mod")).toBe(0o160000);
    expect(byName.get("a.txt")).toBe(0o100644);
  });

  law("NEGATIVE: a coerced symlink mode changes the tree oid", () => {
    // Silent mode coercion was a measured export defect. It must be loud.
    const good = encodeTree([entries[3]!]);
    const coerced = encodeTree([{ ...entries[3]!, mode: 0o100644 }]);
    expect(hashObject("tree", good)).not.toBe(hashObject("tree", coerced));
  });

  law("a non-UTF-8 path name round-trips as raw bytes", () => {
    const hostile = new Uint8Array([0xff, 0xfe, 0x41]);
    const e: TreeEntry = { mode: 0o100644, name: hostile, oid: hashObject("blob", b("x")) };
    const decoded = decodeTree(encodeTree([e]));
    expect(eqBytes(decoded[0]!.name, hostile)).toBe(true);
  });

  law("NEGATIVE: encodeTree refuses an entry name containing a slash or NUL", () => {
    const bad: TreeEntry = { mode: 0o100644, name: b("a/b"), oid: hashObject("blob", b("x")) };
    expect(() => encodeTree([bad])).toThrow();
  });
});

// ─── commits ────────────────────────────────────────────────────────────────

describe("commits", () => {
  law("a commit's oid equals real git's for the same fields", () => {
    const tree = hashObject("tree", encodeTree([]));
    const payload = encodeCommit({
      tree,
      parents: [],
      author: "Writ <writ@soverain.invalid> 1756000000 +0000",
      committer: "Writ <writ@soverain.invalid> 1756000000 +0000",
      message: "checkpoint\n",
    });
    expect(hashObject("commit", payload)).toBe(gitHashObject("commit", payload));
  });

  law("a CR-bearing message survives verbatim", () => {
    const tree = hashObject("tree", encodeTree([]));
    const message = "line one\r\nline two\r\n";
    const payload = encodeCommit({
      tree,
      parents: [],
      author: "W <w@x> 1700000000 +0000",
      committer: "W <w@x> 1700000000 +0000",
      message,
    });
    expect(decodeCommit(payload).message).toBe(message);
  });

  law("multiple parents round-trip in order (first-parent asymmetry)", () => {
    const tree = hashObject("tree", encodeTree([]));
    const p1 = hashObject("commit", b("p1"));
    const p2 = hashObject("commit", b("p2"));
    const payload = encodeCommit({
      tree,
      parents: [p1, p2],
      author: "W <w@x> 1700000000 +0000",
      committer: "W <w@x> 1700000000 +0000",
      message: "merge\n",
    });
    expect(decodeCommit(payload).parents).toEqual([p1, p2]);
  });
});

// ─── the store: loose write, loose and packed read, zero subprocesses ───────

describe("the object store", () => {
  law("a natively written loose object is readable by real git", () => {
    const store = new ObjectStore(gitDir);
    const oid = store.writeLoose("blob", b("written by writ"));
    const out = execFileSync("git", ["-C", repo, "cat-file", "-p", oid], { encoding: "utf8" });
    expect(out).toBe("written by writ");
  });

  law("real git's fsck accepts what writ wrote", () => {
    const store = new ObjectStore(gitDir);
    const blob = store.writeLoose("blob", b("fsck me"));
    const tree = store.writeLoose(
      "tree",
      encodeTree([{ mode: 0o100644, name: b("f.txt"), oid: blob }]),
    );
    const commit = store.writeLoose(
      "commit",
      encodeCommit({
        tree,
        parents: [],
        author: "W <w@x> 1700000000 +0000",
        committer: "W <w@x> 1700000000 +0000",
        message: "c\n",
      }),
    );
    execFileSync("git", ["-C", repo, "update-ref", "refs/writ/test/fsck", commit]);
    const out = execFileSync("git", ["-C", repo, "fsck", "--no-progress"], { encoding: "utf8" });
    expect(out).not.toContain("treeNotSorted");
    expect(out).not.toContain("missing");
  });

  law("writ reads objects real git wrote", () => {
    const oid = execFileSync("git", ["-C", repo, "hash-object", "-w", "--stdin"], {
      input: "written by git",
      encoding: "utf8",
    }).trim();
    const store = new ObjectStore(gitDir);
    const got = store.read(oid);
    expect(got.type).toBe("blob");
    expect(new TextDecoder().decode(got.payload)).toBe("written by git");
  });

  law("writ reads objects that gc has PACKED away", () => {
    // Between repacks every save is a loose object; after a repack most objects
    // live in a packfile, delta-compressed against a base. A reader that only
    // reads loose objects is not a reader of any repository that has ever run
    // `git gc`, which is every repository.
    const body = "pack me please, ".repeat(40);
    writeFileSync(join(repo, "packed.txt"), body);
    const env = {
      ...process.env,
      GIT_AUTHOR_NAME: "W",
      GIT_AUTHOR_EMAIL: "w@x",
      GIT_COMMITTER_NAME: "W",
      GIT_COMMITTER_EMAIL: "w@x",
      GIT_AUTHOR_DATE: "1700000000 +0000",
      GIT_COMMITTER_DATE: "1700000000 +0000",
    };
    execFileSync("git", ["-C", repo, "add", "packed.txt"], { env });
    execFileSync("git", ["-C", repo, "commit", "-q", "-m", "packed"], { env });
    const oid = execFileSync("git", ["-C", repo, "rev-parse", "HEAD:packed.txt"], {
      encoding: "utf8",
      env,
    }).trim();
    execFileSync("git", ["-C", repo, "gc", "--prune=now", "-q"], { env });
    const store = new ObjectStore(gitDir);
    const got = store.read(oid);
    expect(got.type).toBe("blob");
    expect(new TextDecoder().decode(got.payload)).toBe(body);
  });

  law("the read path spawns ZERO subprocesses", () => {
    const oid = hashObject("blob", b("zero-spawn read"));
    const store = new ObjectStore(gitDir);
    store.writeLoose("blob", b("zero-spawn read"));
    const { spawns } = countingSpawns(() => store.read(oid));
    expect(spawns).toBe(0);
  });

  law("the write path spawns ZERO subprocesses", () => {
    const store = new ObjectStore(gitDir);
    const { spawns } = countingSpawns(() => store.writeLoose("blob", b("zero-spawn write")));
    expect(spawns).toBe(0);
  });

  law("NEGATIVE: reading a nonexistent oid throws rather than returning empty", () => {
    const store = new ObjectStore(gitDir);
    expect(() => store.read("0".repeat(64))).toThrow();
  });

  law("NEGATIVE: an object whose bytes do not match its address is refused", () => {
    // "A stored object whose bytes do not match its address is never returned as
    // valid data" — one of the two named contract laws the blocked candidate
    // left with zero coverage.
    const store = new ObjectStore(gitDir);
    const oid = store.writeLoose("blob", b("intact"));
    const dir = join(gitDir, "objects", oid.slice(0, 2));
    mkdirSync(dir, { recursive: true });
    // {<The fixture deliberately corrupts an immutable object to exercise address verification. ^why ^negative-test>}
    chmodSync(join(dir, oid.slice(2)), 0o600);
    writeFileSync(join(dir, oid.slice(2)), Buffer.from([0x78, 0x01, 0x00]));
    expect(() => store.read(oid)).toThrow();
  });
});

// ─── the host-format row, and D2b's two-machine row (build contract §7) ─────

/*
 * {<TWO ROWS §7 CITED THIS FILE FOR AND THIS FILE DID NOT CONTAIN. The second
 *  contract review found thirteen such rows and called coverage-by-citation
 *  "the checkbox illusion one level up from the vacuous test"; eleven of the
 *  thirteen turned out to have cases after the suite corrections, and these two
 *  did not. They are written here so the rows stop being promises.
 *
 *  The first is decision 10 as amended: the library ADOPTS ITS HOST
 *  REPOSITORY'S OBJECT FORMAT, with SHA-256 only the default for libraries writ
 *  itself creates. Every other case in this file runs against a SHA-256
 *  fixture, so a store that ignored the host's config and hard-coded SHA-256
 *  passed all twenty-four — and would then mint unreadable objects in the very
 *  repository this program lives in, which is SHA-1.
 *  ^contract ^host-format ^d10>}
 */
describe("the library adopts its host repository's object format (decision 10, §7)", () => {
  law("a SHA-1 host yields a sha1 store whose oids ARE real git's 40-hex oids", () => {
    const sha1Repo = mkdtempSync(join(tmpdir(), "writ-objects-sha1-"));
    try {
      execFileSync("git", ["init", "--object-format=sha1", "-q", sha1Repo]);
      const store = new ObjectStore(join(sha1Repo, ".git"));
      expect(store.format).toBe("sha1");

      const payload = b("host format adoption\n");
      const oid = store.writeLoose("blob", payload);
      expect(oid).toMatch(/^[0-9a-f]{40}$/);

      // The oracle: real git, in that same repository, must agree.
      const oracle = spawnSync("git", ["-C", sha1Repo, "hash-object", "-t", "blob", "--stdin"], {
        input: Buffer.from(payload),
        encoding: "utf8",
      });
      if (oracle.status !== 0) throw new Error(`git hash-object failed: ${oracle.stderr}`);
      expect(oid).toBe(oracle.stdout.trim());

      // And it is readable back through writ's own path.
      expect(eqBytes(store.read(oid).payload, payload)).toBe(true);
    } finally {
      rmSync(sha1Repo, { recursive: true, force: true });
    }
  });

  law("NEGATIVE: the same payload gets DIFFERENT oids under the two host formats, so the format is really read", () => {
    // If a store hard-coded one format, these two would be equal and the case
    // above could pass by coincidence on a machine whose git defaults matched.
    const sha1Repo = mkdtempSync(join(tmpdir(), "writ-objects-sha1b-"));
    try {
      execFileSync("git", ["init", "--object-format=sha1", "-q", sha1Repo]);
      const payload = b("same bytes, two libraries\n");
      const sha1Store = new ObjectStore(join(sha1Repo, ".git"));
      const sha256Store = new ObjectStore(gitDir);

      expect(sha1Store.format).toBe("sha1");
      expect(sha256Store.format).toBe("sha256");

      const a = sha1Store.writeLoose("blob", payload);
      const c = sha256Store.writeLoose("blob", payload);
      expect(a).not.toBe(c);
      expect(a.length).toBe(40);
      expect(c.length).toBe(64);
    } finally {
      rmSync(sha1Repo, { recursive: true, force: true });
    }
  });
});

describe("D2b's fallback is machine-independent (§7, T7)", () => {
  law("two independently constructed stores over one repository mint byte-identical oids for one payload", () => {
    // The two-machine row, expressed at the layer this file owns: nothing
    // ambient may enter an object's identity. Two stores built separately —
    // standing in for two machines opening the same library — must agree, and
    // must agree with the pure function that takes no store at all.
    const payload = b("no ambient input\n");
    const storeA = new ObjectStore(gitDir);
    const storeB = new ObjectStore(gitDir);
    const viaA = storeA.writeLoose("blob", payload);
    const viaB = storeB.writeLoose("blob", payload);
    const pure = hashObject("blob", payload, "sha256");
    expect(viaA).toBe(viaB);
    expect(viaA).toBe(pure);
  });

  law("NEGATIVE: a one-byte change to the payload changes the oid, so the agreement above is not vacuous", () => {
    const pure = hashObject("blob", b("no ambient input\n"), "sha256");
    const nudged = hashObject("blob", b("no ambient input!\n"), "sha256");
    expect(nudged).not.toBe(pure);
  });
});

test("vacuity detector: every declared case actually executed", () => {
  expect(executed.size).toBe(declared.length);
  expect(declared.length).toBeGreaterThanOrEqual(20);
});
