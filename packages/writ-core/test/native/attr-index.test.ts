/**
 * {<§B.2's rebuild totality, over its four required traces: delete-and-rebuild,
 * a dangling reference in the authority, a read during rebuild, and a crash
 * inside rebuild. The law that makes all four one law is stated once and tested
 * four times: the index is DERIVED, DISPOSABLE and REBUILDABLE, its authority is
 * the chains and checkpoint trees and NEVER itself, and damage to the authority
 * or to the index's own prior bytes never makes a rebuild refuse to complete —
 * a rebuild that throws on damage makes damage unrepairable, which is the
 * measured defect this suite exists to keep dead. ^invariant ^why ^b2>}
 *
 * {<The crash-inside-rebuild trace is the killing probe for a specific, named
 * defect: `.recovery` copies that accumulated without bound. This suite asserts
 * their absence by directory listing, not by inference — "no recovery marker
 * anywhere" is exactly ADR §B.10's durability law applied to the index's own
 * rebuild, and it is checked the same way that law is checked elsewhere: by
 * looking at the filesystem, not by trusting a code path. ^contract
 * ^anti-recovery-marker>}
 *
 * {<CORRECTED (build contract §2.5, §B.0, §B.2): every `save`/`mintCheckpoint`
 * call now carries the pinned `instant`/`author` fields and uses
 * `kind:"captured"` for its edits (each `trackOneFile` call is a tool-mediated
 * file creation — a single insert op, the entry point decision 2 requires).
 *
 * §B.2 now names FOUR derived structures, not three (the reverse map, the
 * desk-attribute index, the cost index, and the jump-deltas) — this suite still
 * tests exactly one of them, the attribute index, as its representative: the ADR's
 * own text states the four traces' outcomes are "identical for all four and
 * stated once", so one thorough instance discharges the shared law (reconstruct.ts
 * and chain.ts carry the jump-delta and reverse-map instances of the same law).
 *
 * AND THE EVENT DIRECTORY THIS SUITE ONCE TESTED IS GONE. An earlier version
 * exercised a non-derived event directory under
 * `$SOVERAIN_HOME/writ/events/<library-id>/` as a deliberate contrast to the
 * derived index. The third design-gate pass charged that structure as a T16
 * FAIL and amendment P3-A4 withdrew it from the design entirely. The block at
 * the foot of this file now defends its ABSENCE instead, which is the only
 * honest shape for a suite whose subject was abolished. ^contract ^corrected
 * ^four-structures ^p3-a4>}
 */
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { execFileSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, sep } from "node:path";
import { AttrIndex, indexRootFor } from "../../src/native/attr-index.ts";
import { evaluate, predicateDigest, type Predicate } from "../../src/native/desks.ts";
import { openStore, type Edit, type WritStore } from "../../src/native/anchor.ts";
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

// ─── fixture: one real library, many index roots ────────────────────────────

let repo: string;
let home: string;
let store: WritStore;
let uniq = 0;

beforeAll(() => {
  repo = mkdtempSync(join(tmpdir(), "writ-attr-repo-"));
  execFileSync("git", ["init", "--object-format=sha256", "-q", repo]);
  store = openStore(join(repo, ".git"));
  home = mkdtempSync(join(tmpdir(), "writ-attr-home-"));
});
afterAll(() => {
  rmSync(repo, { recursive: true, force: true });
  rmSync(home, { recursive: true, force: true });
});

// ─── byte / instant helpers ───────────────────────────────────────────────

const b = (s: string): Uint8Array => new TextEncoder().encode(s);
const CP_AUTHOR = "W <w@x.invalid>";

/** A monotonic counter standing in for SaveInput.instant / a checkpoint
 *  request's instant — both caller-supplied per §2.5; nothing under native/
 *  reads a clock. */
let clock = 1_700_000_000;
function nextInstant(): number {
  return clock++;
}

/** A fresh, never-before-used index root under `home`, deliberately NOT
 *  pre-created — rebuild() must be able to build one from nothing. */
function freshIndexRoot(): string {
  uniq += 1;
  return join(home, `index-root-${uniq}`);
}

/** A whole-content-insert captured edit (§2.5): a file creation, which is
 *  exactly what `capturedOps` reduces to when `previous` is empty — the
 *  degenerate case of the pinned fallback, expressed through the real
 *  captured-op entry point rather than the withdrawn previous/next shape. */
function creationEdit(path: string, content: string): Edit {
  return { path, kind: "captured", ops: [{ kind: "insert", offset: 0, bytes: b(content) }] };
}

/** Saves one file with the given content on a brand-new chain from a brand-new
 *  workspace, and seals it under a completion-return checkpoint, so it is
 *  reachable from the authority the index rebuilds from. Returns the path used,
 *  distinctive per call so cross-test path collisions cannot happen. */
function trackOneFile(
  label: string,
  path: string,
  content: string,
): { chainId: string; microCommit: string; commit: string } {
  const dir = join(repo, `ws-${label}`);
  mkdirSync(dir, { recursive: true });
  const chainId = store.beginChain(dir);
  mkdirSync(join(dir, path.replace(/\//g, sep), ".."), { recursive: true });
  writeFileSync(join(dir, path.replace(/\//g, sep)), content);
  const microCommit = store.save(chainId, {
    process: "editor-claude",
    instant: nextInstant(),
    edits: [creationEdit(path, content)],
  });
  const cp = mintCheckpoint(store, chainId, {
    kind: CheckpointKind.CompletionReturn,
    message: `${label}\n`,
    instant: nextInstant(),
    author: CP_AUTHOR,
  });
  return { chainId, microCommit, commit: cp.commit };
}

function tsExtensionQuery(): Predicate {
  return { kind: "attributes", expr: { extension: "ts" } };
}

/** Recursively lists every path under `root`, relative to `root`, files and
 *  directories both. Used for the "no .recovery anywhere" sweep and for
 *  snapshotting index contents without assuming a layout. */
function listAll(root: string): string[] {
  if (!existsSync(root)) return [];
  const out: string[] = [];
  const walk = (rel: string): void => {
    const abs = join(root, rel);
    for (const entry of readdirSync(abs, { withFileTypes: true })) {
      const nextRel = rel ? `${rel}/${entry.name}` : entry.name;
      out.push(nextRel);
      if (entry.isDirectory()) walk(nextRel);
    }
  };
  walk("");
  return out;
}

// ─── (1) delete the whole index directory and rebuild ───────────────────────

describe("rebuild trace 1: delete and rebuild (§B.2)", () => {
  law("deleting the index directory and rebuilding answers identically to before", () => {
    const root = freshIndexRoot();
    trackOneFile("del1", "del/a.ts", "one\n");
    trackOneFile("del2", "del/b.js", "two\n");
    trackOneFile("del3", "del/c.ts", "three\n");

    const index = new AttrIndex(root, store);
    index.rebuild();
    const before = index.query(tsExtensionQuery()).slice().sort();
    expect(before.length).toBeGreaterThan(0);

    rmSync(root, { recursive: true, force: true });
    expect(existsSync(root)).toBe(false);

    index.rebuild();
    const after = index.query(tsExtensionQuery()).slice().sort();
    expect(after).toEqual(before);
  });
});

// ─── (2) a dangling reference in the authority ──────────────────────────────

describe("rebuild trace 2: a dangling reference in the authority (§B.2)", () => {
  law("a micro-commit naming an absent predecessor does not stop the rebuild, and unbroken segments still index", () => {
    const root = freshIndexRoot();
    // An intact, unrelated chain — this must still be fully indexed afterwards.
    trackOneFile("dangling-intact", "dangling/intact.ts", "safe\n");

    // A chain with a real predecessor link, then we sever it by deleting the
    // predecessor's own loose object — the authority now names something the
    // store cannot read.
    const dir = join(repo, "ws-dangling-broken");
    mkdirSync(dir, { recursive: true });
    const chainId = store.beginChain(dir);
    const mc1 = store.save(chainId, {
      process: "editor-claude",
      instant: nextInstant(),
      edits: [creationEdit("dangling/broken.ts", "v1\n")],
    });
    store.save(chainId, {
      process: "editor-claude",
      instant: nextInstant(),
      edits: [{ path: "dangling/broken.ts", kind: "boundary", previous: b("v1\n"), next: b("v2\n") }],
    });
    const objPath = join(repo, ".git", "objects", mc1.slice(0, 2), mc1.slice(2));
    expect(existsSync(objPath)).toBe(true);
    rmSync(objPath, { force: true });
    expect(existsSync(objPath)).toBe(false);

    const index = new AttrIndex(root, store);
    expect(() => index.rebuild()).not.toThrow();

    const answers = index.query(tsExtensionQuery());
    expect(answers).toContain("dangling/intact.ts");
  });
});

// ─── (3) read during rebuild ─────────────────────────────────────────────────

describe("rebuild trace 3: read during rebuild, published by atomic rename (§B.2)", () => {
  law("the previous generation still answers at the moment the new rebuild begins reading the authority", () => {
    // Hooks a store method the rebuild's authority walk plausibly calls
    // (§B.2's own description: "walk those refs ... emit one edge per
    // micro-commit"). Anti-vacuity guarded: if the hook never fires, the probe
    // itself fails loudly rather than passing on having checked nothing.
    const root = freshIndexRoot();
    trackOneFile("read-during-1", "readduring/a.ts", "gen1\n");

    const index = new AttrIndex(root, store);
    index.rebuild();
    const gen1 = index.query(tsExtensionQuery()).slice().sort();
    expect(gen1).toContain("readduring/a.ts");

    // Grow the authority so a second rebuild has new content to discover.
    trackOneFile("read-during-2", "readduring/b.ts", "gen2\n");

    let hookFired = false;
    let oldStillAnsweredAtStart = false;
    const originalList = store.refs.list.bind(store.refs);
    store.refs.list = ((prefix: string) => {
      if (!hookFired) {
        hookFired = true;
        oldStillAnsweredAtStart = index.query(tsExtensionQuery()).includes("readduring/a.ts");
      }
      return originalList(prefix);
    }) as typeof store.refs.list;

    try {
      index.rebuild();
    } finally {
      store.refs.list = originalList;
    }

    expect(hookFired).toBe(true);
    expect(oldStillAnsweredAtStart).toBe(true);

    const gen2 = index.query(tsExtensionQuery());
    expect(gen2).toContain("readduring/a.ts");
    expect(gen2).toContain("readduring/b.ts");
  });

  law("the index root is never left as a missing or empty directory across a rebuild", () => {
    const root = freshIndexRoot();
    trackOneFile("read-during-3", "readduring2/a.ts", "x\n");
    const index = new AttrIndex(root, store);
    index.rebuild();
    expect(existsSync(index.root)).toBe(true);
    expect(readdirSync(index.root).length).toBeGreaterThan(0);
    index.rebuild();
    expect(existsSync(index.root)).toBe(true);
    expect(readdirSync(index.root).length).toBeGreaterThan(0);
  });
});

// ─── (4) crash inside rebuild ────────────────────────────────────────────────

describe("rebuild trace 4: crash inside rebuild leaves no recovery marker (§B.2, §B.10)", () => {
  law("a partially-written temp directory is removed by the next normal rebuild, the previous index is untouched, and rebuild is re-runnable", () => {
    const root = freshIndexRoot();
    trackOneFile("crash1", "crash/a.ts", "before\n");

    const index = new AttrIndex(root, store);
    index.rebuild();
    const before = index.query(tsExtensionQuery()).slice().sort();
    expect(before).toContain("crash/a.ts");

    // Simulate a crash mid-rebuild: an orphaned, partially-written generation
    // directory left under the index root, as a crashed writer would leave one.
    const orphan = join(root, ".rebuild-tmp-orphaned-generation");
    mkdirSync(orphan, { recursive: true });
    writeFileSync(join(orphan, "half-written.shard"), "garbage-partial-bytes");
    expect(existsSync(orphan)).toBe(true);

    expect(() => index.rebuild()).not.toThrow();
    expect(existsSync(orphan)).toBe(false);

    const after = index.query(tsExtensionQuery()).slice().sort();
    expect(after).toEqual(before);

    // Re-runnable: a further rebuild still succeeds and still answers.
    expect(() => index.rebuild()).not.toThrow();
    expect(index.query(tsExtensionQuery()).slice().sort()).toEqual(before);
  });

  law("NEGATIVE: no .recovery file or directory exists anywhere under the index root", () => {
    const root = freshIndexRoot();
    trackOneFile("crash2", "crash2/a.ts", "x\n");
    const index = new AttrIndex(root, store);
    index.rebuild();

    const orphan = join(root, ".rebuild-tmp-orphaned-generation-2");
    mkdirSync(orphan, { recursive: true });
    writeFileSync(join(orphan, "partial.shard"), "garbage");
    index.rebuild();
    index.rebuild();

    const everything = listAll(root);
    for (const entry of everything) {
      expect(entry.toLowerCase().includes("recovery")).toBe(false);
    }
  });
});

// ─── NEGATIVE: rebuild reads ONLY the authority ─────────────────────────────

describe("NEGATIVE: rebuild reads only the authority, never its own prior bytes (§B.2)", () => {
  law("corrupting the existing index files does not corrupt the rebuilt answers", () => {
    const root = freshIndexRoot();
    trackOneFile("corrupt1", "corrupt/a.ts", "one\n");
    trackOneFile("corrupt2", "corrupt/b.ts", "two\n");

    const index = new AttrIndex(root, store);
    index.rebuild();
    const correct = index.query(tsExtensionQuery()).slice().sort();
    expect(correct.length).toBeGreaterThanOrEqual(2);

    // Overwrite every file under the index root with garbage. If rebuild
    // consulted the index it is rebuilding, this makes the answers wrong.
    for (const rel of listAll(root)) {
      const abs = join(root, rel);
      if (statSync(abs).isFile()) writeFileSync(abs, "GARBAGE-CORRUPTION-NOT-A-VALID-SHARD");
    }

    index.rebuild();
    expect(index.query(tsExtensionQuery()).slice().sort()).toEqual(correct);
  });
});

// ─── desk predicates: identified objects (§B.6-adjacent, module map B6) ────

describe("desk predicates are identified objects (predicateDigest)", () => {
  law("predicateDigest is stable across key-insertion order (canonical)", () => {
    const p1: Predicate = { kind: "attributes", expr: { extension: "ts", directory: "src" } };
    const p2: Predicate = { kind: "attributes", expr: { directory: "src", extension: "ts" } };
    expect(predicateDigest(p1)).toBe(predicateDigest(p2));
  });

  law("predicateDigest differs for different attribute predicates", () => {
    const p1: Predicate = { kind: "attributes", expr: { extension: "ts" } };
    const p2: Predicate = { kind: "attributes", expr: { extension: "js" } };
    expect(predicateDigest(p1)).not.toBe(predicateDigest(p2));
  });

  law("predicateDigest differs across predicate kinds, even with similar payloads", () => {
    const p1: Predicate = { kind: "attributes", expr: { extension: "ts" } };
    const p2: Predicate = { kind: "spine", digest: "0".repeat(64) };
    expect(predicateDigest(p1)).not.toBe(predicateDigest(p2));
  });

  law("predicateDigest differs for different spine predicates", () => {
    const p1: Predicate = { kind: "spine", digest: "a".repeat(64) };
    const p2: Predicate = { kind: "spine", digest: "b".repeat(64) };
    expect(predicateDigest(p1)).not.toBe(predicateDigest(p2));
  });

  law("predicateDigest is byte-for-byte identical across two independent evaluations", () => {
    const p: Predicate = { kind: "attributes", expr: { extension: "ts", directory: "z" } };
    expect(predicateDigest(p)).toBe(predicateDigest(p));
  });

  law("NEGATIVE: a predicate holding a function value is refused — an anonymous closure has no digest", () => {
    const bad = { kind: "attributes", expr: { matcher: () => true } } as unknown as Predicate;
    expect(() => predicateDigest(bad)).toThrow();
  });

  law("evaluate(index, predicate) agrees with index.query(predicate)", () => {
    const root = freshIndexRoot();
    trackOneFile("evaluate1", "evaluate/a.ts", "x\n");
    trackOneFile("evaluate2", "evaluate/b.js", "y\n");
    const index = new AttrIndex(root, store);
    index.rebuild();
    const p = tsExtensionQuery();
    expect(evaluate(index, p).slice().sort()).toEqual(index.query(p).slice().sort());
  });
});

// ─── index placement: never inside .git ─────────────────────────────────────

describe("index placement is outside the repository (§B.2, §B.15)", () => {
  law("indexRootFor resolves under the given home", () => {
    const root = indexRootFor("some-library", "/some/home");
    expect(root.startsWith("/some/home")).toBe(true);
  });

  law("NEGATIVE: indexRootFor never resolves inside a .git directory", () => {
    const root = indexRootFor("some-library", "/some/home");
    expect(root).not.toContain(`${sep}.git${sep}`);
    expect(root.endsWith(`${sep}.git`)).toBe(false);
  });

  law("NEGATIVE: the index root path contains no /.git/ path segment", () => {
    // The literal-slash form, independent of node:path's `sep` — the contract's
    // own prose always writes these paths with forward slashes
    // ($SOVERAIN_HOME/writ/index/<library-id>/), and this is the direct check
    // against that spelling rather than the platform separator.
    const root = indexRootFor("some-library", "/some/home");
    expect(root).not.toMatch(/\/\.git\//);
  });

  law("indexRootFor is a pure function of (libraryId, home): two calls agree", () => {
    expect(indexRootFor("lib-a", "/h")).toBe(indexRootFor("lib-a", "/h"));
  });

  law("indexRootFor distinguishes different library ids under the same home", () => {
    expect(indexRootFor("lib-a", "/h")).not.toBe(indexRootFor("lib-b", "/h"));
  });
});

// ─── the event directory DOES NOT EXIST, and this suite defends its absence ──

/*
 * {<CORRECTED under §5's subordination clause, and this is the clearest
 *  instance of the hazard that clause exists for. An earlier version of this
 *  block contained five laws EXERCISING an event directory under
 *  `$SOVERAIN_HOME/writ/events/<library-id>/` — writing it, proving one file
 *  per event, proving no append, proving its loss costs no content fact. Every
 *  one of those laws would have gone GREEN against a structure the design no
 *  longer has: the third design-gate pass charged the directory as a T16 FAIL
 *  (a §B.0 sole authority carried by no exportable artifact and denied by
 *  §B.12's own O2 sentence) and amendment P3-A4 WITHDREW IT ENTIRELY —
 *  operational events are written to whatever channel the enclosing layer
 *  already owns, and no decision in this design reads them.
 *
 *  A suite is the dispatch payload, so a suite written before an amendment does
 *  not merely contain a mistake: it builds the abolished design, green, and no
 *  gate downstream can tell. The block is therefore INVERTED rather than
 *  deleted — the removal is itself a law now, so that an implementer who
 *  "helpfully" reintroduces the directory fails a test instead of passing one.
 *  ^contract ^corrected ^subordination ^p3-a4 ^abolished-structure>}
 */
describe("the event directory was WITHDRAWN by P3-A4, and writ mints no such structure", () => {
  law("native/attr-index.ts exports no event-directory writer of any name", async () => {
    const mod = await import("../../src/native/attr-index.ts");
    for (const forbidden of ["eventDirectoryFor", "recordEvent", "readEvents", "eventsFor"]) {
      expect(Object.keys(mod)).not.toContain(forbidden);
    }
  });

  law("NEGATIVE: a full save-and-rebuild cycle creates nothing under $SOVERAIN_HOME/writ/events", () => {
    const eventsRoot = join(home, "writ", "events");
    trackOneFile(`noevt-${uniq++}`, "noevt/a.ts", "kept\n");
    const root = freshIndexRoot();
    const index = new AttrIndex(root, store);
    index.rebuild();
    expect(index.query(tsExtensionQuery())).toContain("noevt/a.ts");

    // The whole point of the withdrawal: the ordinary path mints no event
    // structure at all. If this directory ever appears, some module has
    // reintroduced a §B.0 authority the design deleted.
    expect(existsSync(eventsRoot)).toBe(false);
  });

  law("the index root is still placed under the home, and is not an events path", () => {
    const root = indexRootFor("some-library", "/some/home");
    expect(root.startsWith("/some/home")).toBe(true);
    expect(root).not.toContain(`${sep}events${sep}`);
  });
});

// ─── the detector ───────────────────────────────────────────────────────────

/*
 * {<THE FLOOR IS CORRECTED FROM 24 TO 22, AND THE ARITHMETIC IS THE WHOLE
 *  REASON. P3-A4 withdrew the event directory, and the block above was
 *  INVERTED from five laws exercising that structure to three defending its
 *  absence — the correction this file's own header records. The inversion cost
 *  exactly two declared cases and nobody carried the subtraction down here, so
 *  the floor has stood two above a count the file cannot reach: 22 declared
 *  against a demand for 24, an assertion no implementation could ever satisfy
 *  and which therefore graded nothing. Every other native suite's floor sits at
 *  or below its declared count (microcommit 37/37, identity 29/29, chain 19/19,
 *  merge 21/21, delta 29/24); this file was the only outlier, and by precisely
 *  the two the amendment removed. (`merge` read 19/19 when this note was
 *  written and reads 21/21 now: its two negative probes each raised the floor
 *  with the law. A cross-file census like this one is a claim about the tree at
 *  a moment, and it goes stale exactly when the tree improves — which is why
 *  the load-bearing sentence is the INVARIANT, floor at or below declared, and
 *  the figures are only its instances.)
 *
 *  THIS IS A CORRECTION TO THE ADR, NOT TO AN IMPLEMENTATION, which is the only
 *  kind §5's subordination clause permits — the same class as the header's own
 *  P3-A4 note, one line further down than the corrector swept. The load-bearing
 *  half of ADR §B.14(b) is the line above it, `executed.size === declared.length`,
 *  a mechanically derived count of what actually RAN; this floor is the
 *  secondary guard against a later hand quietly deleting cases, and it does that
 *  job at 22 exactly as it would have at 24. Filling the gap with two invented
 *  laws to reach the stale number would have been the vacuity this detector
 *  exists to catch, minted deliberately.
 *  ^contract ^corrected ^p3-a4 ^stale-arithmetic ^b14b>}
 */
test("vacuity detector: every declared case actually executed", () => {
  expect(executed.size).toBe(declared.length);
  expect(declared.length).toBeGreaterThanOrEqual(22);
});
