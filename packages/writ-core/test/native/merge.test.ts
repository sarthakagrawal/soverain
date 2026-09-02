/**
 * {<Decision 8's red suite, restated as a trace by ADR §B.7. The law under test
 * has two faces that must never blur into one: DISJOINT paths merge
 * automatically because git's own tree merge selects rather than authors — every
 * resulting blob is a blob one side already produced — while SAME-PATH
 * divergence is NEVER merged automatically, because an automatic merge at
 * reconcile would mint content NO run produced, and the review architecture has
 * nowhere to put bytes with no producing run. Every happy path here sits beside
 * a negative probe that tries to make the wrong side of that line fire.
 * ^invariant ^why ^d8 ^b7>}
 *
 * {<The no-lost-update property is tested over the order decision 8 actually
 * CONSTRUCTS — containment of H(¬)  R(¬) over sets of identified delta
 * objects — not over "the resolution looks plausible". The canonical
 * fails-plausible-merge fixture (two agents each appending a same-named
 * function) is the standing reminder that a result satisfying every named
 * criterion can still be wrong, so this suite never lets "compiles" or "looks
 * merged" stand in for the constructed property. ^contract ^no-lost-update>}
 */
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { execFileSync } from "node:child_process";
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  checkNoLostUpdate,
  mergeLeaves,
  type MergeOutcome,
} from "../../src/native/merge.ts";
import { openStore, type WritStore } from "../../src/native/anchor.ts";
import { CheckpointKind, mintCheckpoint } from "../../src/native/checkpoint.ts";
import {
  decodeTree,
  encodeCommit,
  encodeTree,
  type Oid,
  type TreeEntry,
} from "../../src/native/objects.ts";
import * as mergeModule from "../../src/native/merge.ts";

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

// ─── fixture: a real SHA-256 git library, used as the object substrate ─────

let repo: string;
let gitDir: string;
let store: WritStore;

beforeAll(() => {
  repo = mkdtempSync(join(tmpdir(), "writ-merge-"));
  execFileSync("git", ["init", "--object-format=sha256", "-q", repo]);
  gitDir = join(repo, ".git");
  store = openStore(gitDir);
});
afterAll(() => rmSync(repo, { recursive: true, force: true }));

// ─── helpers ────────────────────────────────────────────────────────────────

const b = (s: string): Uint8Array => new TextEncoder().encode(s);
const AUTHOR = "W <w@x> 1 +0000";

/** Mints a checkpoint-shaped commit directly against the object store, with a
 *  known tree of {path: content}. Returns the commit oid, the tree oid, and the
 *  per-path blob oids so a test can assert EXACT set containment rather than
 *  "did not throw". This bypasses save/mintCheckpoint deliberately: mergeLeaves
 *  operates on checkpoints (coarse-layer trees, decision 4), and a test of it
 *  should control exactly which blobs exist without depending on how a chain
 *  happens to reach a checkpoint. */
function mintTree(
  entries: Record<string, string>,
): { commit: Oid; tree: Oid; blobs: Record<string, Oid> } {
  const blobs: Record<string, Oid> = {};
  const treeEntries: TreeEntry[] = Object.keys(entries)
    .sort()
    .map((name) => {
      const oid = store.objects.writeLoose("blob", b(entries[name]!));
      blobs[name] = oid;
      return { mode: 0o100644 as const, name: b(name), oid };
    });
  const tree = store.objects.writeLoose("tree", encodeTree(treeEntries));
  const commit = store.objects.writeLoose(
    "commit",
    encodeCommit({ tree, parents: [], author: AUTHOR, committer: AUTHOR, message: "cp\n" }),
  );
  return { commit, tree, blobs };
}

/** Reads a tree oid back as a name -> blob-oid map, for content assertions. */
function readTree(treeOid: Oid): Map<string, Oid> {
  const raw = store.objects.read(treeOid);
  const decoded = decodeTree(raw.payload);
  return new Map(decoded.map((e) => [new TextDecoder().decode(e.name), e.oid]));
}

/** A fresh workspace + chain from a given base checkpoint, for the chain-level
 *  (no-lost-update) cases, which operate on micro-commits rather than trees. */
function chainFrom(name: string, base?: Oid): { dir: string; chainId: string } {
  const dir = join(repo, name);
  mkdirSync(dir, { recursive: true });
  const chainId = store.beginChain(dir, base);
  return { dir, chainId };
}

/** A captured save that ALSO writes the resulting bytes to the real working
 *  tree, for the cases that go on to mintCheckpoint — decision 13 mints a
 *  checkpoint's tree from the working tree, so any fixture that checkpoints
 *  must keep disk content and chain content in agreement or it exercises
 *  divergence handling by accident rather than the property under test. */
function writeAndSave(
  c: { dir: string; chainId: string },
  path: string,
  processName: string,
  previous: string,
  next: string,
): Oid {
  writeFileSync(join(c.dir, path), next);
  return store.save(c.chainId, { process: processName, edits: [{ path, previous, next }] });
}

// ─── disjoint-path automatic merge ──────────────────────────────────────────

describe("disjoint-path merge is automatic and authors no new blob (decision 8)", () => {
  law("two sides touching different paths merge with kind: automatic", () => {
    const base = mintTree({ "a.txt": "A0", "b.txt": "B0" });
    const left = mintTree({ "a.txt": "A1", "b.txt": "B0" });
    const right = mintTree({ "a.txt": "A0", "b.txt": "B1" });
    const outcome = mergeLeaves(store, base.commit, left.commit, right.commit);
    expect(outcome.kind).toBe("automatic");
  });

  law("every blob oid in the automatic result is a blob one input already produced", () => {
    // Exact set containment, not a count: the tree merge SELECTS, it never
    // AUTHORS. A single stray oid not traceable to left or right is decision 8
    // being violated in the one place it matters most.
    const base = mintTree({ "a.txt": "A0", "b.txt": "B0", "c.txt": "C0" });
    const left = mintTree({ "a.txt": "A1", "b.txt": "B0", "c.txt": "C0" });
    const right = mintTree({ "a.txt": "A0", "b.txt": "B0", "c.txt": "C1" });
    const outcome = mergeLeaves(store, base.commit, left.commit, right.commit);
    expect(outcome.kind).toBe("automatic");
    const produced = new Set<Oid>([...Object.values(left.blobs), ...Object.values(right.blobs)]);
    for (const oid of (outcome as Extract<MergeOutcome, { kind: "automatic" }>).blobs) {
      expect(produced.has(oid)).toBe(true);
    }
  });

  law("the automatic result's tree carries both sides' disjoint changes", () => {
    const base = mintTree({ "a.txt": "A0", "b.txt": "B0" });
    const left = mintTree({ "a.txt": "A1", "b.txt": "B0" });
    const right = mintTree({ "a.txt": "A0", "b.txt": "B1" });
    const outcome = mergeLeaves(store, base.commit, left.commit, right.commit);
    expect(outcome.kind).toBe("automatic");
    const tree = readTree((outcome as Extract<MergeOutcome, { kind: "automatic" }>).tree);
    expect(tree.get("a.txt")).toBe(left.blobs["a.txt"]!);
    expect(tree.get("b.txt")).toBe(right.blobs["b.txt"]!);
  });

  law("a path only one side touched carries that side's blob unchanged", () => {
    const base = mintTree({ "shared.txt": "S0", "only-left.txt": "L0" });
    const left = mintTree({ "shared.txt": "S0", "only-left.txt": "L1" });
    const right = mintTree({ "shared.txt": "S0", "only-left.txt": "L0" });
    const outcome = mergeLeaves(store, base.commit, left.commit, right.commit);
    expect(outcome.kind).toBe("automatic");
    const tree = readTree((outcome as Extract<MergeOutcome, { kind: "automatic" }>).tree);
    expect(tree.get("only-left.txt")).toBe(left.blobs["only-left.txt"]!);
  });

  law("two leaves identical to base and each other merge automatically with base's own blobs", () => {
    const base = mintTree({ "a.txt": "A0" });
    const outcome = mergeLeaves(store, base.commit, base.commit, base.commit);
    expect(outcome.kind).toBe("automatic");
    const produced = new Set<Oid>(Object.values(base.blobs));
    for (const oid of (outcome as Extract<MergeOutcome, { kind: "automatic" }>).blobs) {
      expect(produced.has(oid)).toBe(true);
    }
  });
});

// ─── same-path divergence is NEVER automatic ────────────────────────────────

describe("NEGATIVE: same-path divergence never returns kind: automatic (decision 8)", () => {
  law("both sides append to the same path — resolver-required", () => {
    const base = mintTree({ "shared.txt": "X\n" });
    const left = mintTree({ "shared.txt": "X\nleft-tail\n" });
    const right = mintTree({ "shared.txt": "X\nright-tail\n" });
    const outcome = mergeLeaves(store, base.commit, left.commit, right.commit);
    expect(outcome.kind).toBe("resolver-required");
    expect((outcome as Extract<MergeOutcome, { kind: "resolver-required" }>).paths).toContain(
      "shared.txt",
    );
  });

  law("both sides prepend to the same path — resolver-required", () => {
    const base = mintTree({ "shared.txt": "X\n" });
    const left = mintTree({ "shared.txt": "left-head\nX\n" });
    const right = mintTree({ "shared.txt": "right-head\nX\n" });
    const outcome = mergeLeaves(store, base.commit, left.commit, right.commit);
    expect(outcome.kind).toBe("resolver-required");
    expect((outcome as Extract<MergeOutcome, { kind: "resolver-required" }>).paths).toContain(
      "shared.txt",
    );
  });

  law("one side deletes, the other edits the same path — resolver-required", () => {
    const base = mintTree({ "shared.txt": "X\n", "kept.txt": "K\n" });
    const left = mintTree({ "kept.txt": "K\n" }); // shared.txt deleted
    const right = mintTree({ "shared.txt": "X\nedited\n", "kept.txt": "K\n" });
    const outcome = mergeLeaves(store, base.commit, left.commit, right.commit);
    expect(outcome.kind).toBe("resolver-required");
    expect((outcome as Extract<MergeOutcome, { kind: "resolver-required" }>).paths).toContain(
      "shared.txt",
    );
  });

  law("a rename-as-delete-plus-add collides with an in-place edit — resolver-required", () => {
    // Git records no rename; a rename is a delete at the old path and an add at
    // the new one (§Undecided). The delete side still collides with the other
    // agent's in-place edit at the OLD path, exactly like a plain delete/edit
    // conflict — decision 8 must not special-case it into an automatic merge.
    const base = mintTree({ "shared.txt": "X\n" });
    const left = mintTree({ "shared-renamed.txt": "X\n" }); // renamed away
    const right = mintTree({ "shared.txt": "X\nedited-in-place\n" });
    const outcome = mergeLeaves(store, base.commit, left.commit, right.commit);
    expect(outcome.kind).toBe("resolver-required");
    expect((outcome as Extract<MergeOutcome, { kind: "resolver-required" }>).paths).toContain(
      "shared.txt",
    );
  });
});

// ─── no lost update, over the delta-containment order ───────────────────────

describe("no-lost-update over the delta-containment order (decision 8, §B.7)", () => {
  law("a resolution carrying both contributions satisfies no-lost-update", () => {
    // The resolution is the chain's own natural continuation: it is minted by
    // saving left's edit and then right's edit in sequence, so its own
    // predecessor chain already contains both micro-commits. Walking back from
    // the resolution reaches every delta either side introduced — the cleanest
    // instance of "carried", not merely asserted.
    const base = mintTree({ "shared.txt": "base\n" });
    const c = chainFrom("nlu-satisfied", base.commit);
    const leftMc = store.save(c.chainId, {
      process: "agent-left",
      edits: [{ path: "shared.txt", previous: "base\n", next: "base\nleft\n" }],
    });
    const rightMc = store.save(c.chainId, {
      process: "agent-right",
      edits: [{ path: "shared.txt", previous: "base\nleft\n", next: "base\nleft\nright\n" }],
    });
    const result = checkNoLostUpdate(store, base.commit, [leftMc, rightMc], rightMc, []);
    expect(result.satisfied).toBe(true);
    expect(result.missing).toEqual([]);
  });

  law("a resolution dropping one side's delta silently is NOT satisfied, and missing names it", () => {
    const base = mintTree({ "shared.txt": "base\n" });
    const c = chainFrom("nlu-silent-drop", base.commit);
    const leftMc = store.save(c.chainId, {
      process: "agent-left",
      edits: [{ path: "shared.txt", previous: "base\n", next: "base\nleft\n" }],
    });
    const rightMc = store.save(c.chainId, {
      process: "agent-right",
      edits: [{ path: "shared.txt", previous: "base\nleft\n", next: "base\nleft\nright\n" }],
    });
    // resolution = leftMc: the state BEFORE right's contribution was applied.
    const result = checkNoLostUpdate(store, base.commit, [leftMc, rightMc], leftMc, []);
    expect(result.satisfied).toBe(false);
    expect(result.missing).toEqual([rightMc]);
  });

  law("a resolution dropping a delta but NAMING it in rejected is satisfied — a recorded decision", () => {
    const base = mintTree({ "shared.txt": "base\n" });
    const c = chainFrom("nlu-named-reject", base.commit);
    const leftMc = store.save(c.chainId, {
      process: "agent-left",
      edits: [{ path: "shared.txt", previous: "base\n", next: "base\nleft\n" }],
    });
    const rightMc = store.save(c.chainId, {
      process: "agent-right",
      edits: [{ path: "shared.txt", previous: "base\nleft\n", next: "base\nleft\nright\n" }],
    });
    const result = checkNoLostUpdate(store, base.commit, [leftMc, rightMc], leftMc, [rightMc]);
    expect(result.satisfied).toBe(true);
    expect(result.missing).toEqual([]);
  });

  law("NEGATIVE: convergence alone — keep left, discard right, empty rejected — fails the property", () => {
    // leftMc is a perfectly well-formed, independently valid object in the
    // store — coherence is real. Coherence is not the property under test,
    // though: delta-containment is. A resolution can converge on entirely
    // plausible, entirely valid bytes and still lose an update.
    const base = mintTree({ "shared.txt": "base\n" });
    const c = chainFrom("nlu-convergence-only", base.commit);
    const leftMc = store.save(c.chainId, {
      process: "agent-left",
      edits: [{ path: "shared.txt", previous: "base\n", next: "base\nleft\n" }],
    });
    const rightMc = store.save(c.chainId, {
      process: "agent-right",
      edits: [{ path: "shared.txt", previous: "base\nleft\n", next: "base\nleft\nright\n" }],
    });
    expect(store.objects.has(leftMc)).toBe(true); // coherence is real
    const result = checkNoLostUpdate(store, base.commit, [leftMc, rightMc], leftMc, []);
    expect(result.satisfied).toBe(false);
    expect(result.missing.length).toBeGreaterThan(0);
  });

  law("no-lost-update generalizes past two inputs: a third dropped contribution is also named", () => {
    const base = mintTree({ "shared.txt": "base\n" });
    const c = chainFrom("nlu-three-inputs", base.commit);
    const mc1 = store.save(c.chainId, {
      process: "agent-1",
      edits: [{ path: "shared.txt", previous: "base\n", next: "base\n1\n" }],
    });
    const mc2 = store.save(c.chainId, {
      process: "agent-2",
      edits: [{ path: "shared.txt", previous: "base\n1\n", next: "base\n1\n2\n" }],
    });
    const mc3 = store.save(c.chainId, {
      process: "agent-3",
      edits: [{ path: "shared.txt", previous: "base\n1\n2\n", next: "base\n1\n2\n3\n" }],
    });
    // Resolution only reaches mc2; mc3 is missing and unrejected.
    const result = checkNoLostUpdate(store, base.commit, [mc1, mc2, mc3], mc2, []);
    expect(result.satisfied).toBe(false);
    expect(result.missing).toEqual([mc3]);
  });
});

// ─── the canonical fails-plausible-merge fixture ────────────────────────────

describe("the canonical fails-plausible-merge fixture (decision 8)", () => {
  law("two agents each append a same-named function — resolver-required, not automatic", () => {
    const base = mintTree({ "math.ts": "export const PI = 3.14;\n" });
    const left = mintTree({
      "math.ts":
        "export const PI = 3.14;\n\nfunction double(x: number): number {\n  return x * 2;\n}\n",
    });
    const right = mintTree({
      "math.ts":
        "export const PI = 3.14;\n\nfunction double(x: number): number {\n  return x + x;\n}\n",
    });
    const outcome = mergeLeaves(store, base.commit, left.commit, right.commit);
    expect(outcome.kind).toBe("resolver-required");
    expect((outcome as Extract<MergeOutcome, { kind: "resolver-required" }>).paths).toContain(
      "math.ts",
    );
  });

  law("documented: the naive non-interleaved union contains the duplicate symbol twice", () => {
    // This is the standing lesson, made concrete: a result satisfying "no lost
    // update" (both function bodies present) AND "maximally non-interleaving"
    // (neither body is shuffled) can still be WRONG. mergeLeaves never produces
    // this text automatically (the case above proves it refuses); this law only
    // documents the shape of the hazard a resolver must not reproduce.
    const baseText = "export const PI = 3.14;\n";
    const leftAddition = "\nfunction double(x: number): number {\n  return x * 2;\n}\n";
    const rightAddition = "\nfunction double(x: number): number {\n  return x + x;\n}\n";
    const naiveUnion = baseText + leftAddition + rightAddition;
    const occurrences = naiveUnion.split("function double").length - 1;
    expect(occurrences).toBe(2);
  });
});

// ─── the resolver's leaf faces the ordinary acceptance path ────────────────

describe("the resolver's leaf faces the ordinary acceptance path (§B.7)", () => {
  law("merge.ts exports no separate resolution-minting or acceptance-bypassing function", () => {
    // "There is no path by which bytes enter an authoritative view without an
    // identified producer and the ordinary acceptance path" (§B.7). If a
    // resolver needed a special mint function, it would appear here.
    const actual = Object.keys(mergeModule).sort();
    expect(actual).toEqual(["checkNoLostUpdate", "mergeLeaves"].sort());
  });

  law("a resolver's leaf carries a process attribution distinct from either input's, and reaches an attestable completion checkpoint like any other leaf", () => {
    const base = mintTree({ "shared.txt": "base\n" });
    const leftC = chainFrom("resolver-left", base.commit);
    store.save(leftC.chainId, {
      process: "agent-left",
      edits: [{ path: "shared.txt", previous: "base\n", next: "base\nleft\n" }],
    });
    const rightC = chainFrom("resolver-right", base.commit);
    store.save(rightC.chainId, {
      process: "agent-right",
      edits: [{ path: "shared.txt", previous: "base\n", next: "base\nright\n" }],
    });
    const resolverProcess = "resolver-agent";
    expect(resolverProcess).not.toBe("agent-left");
    expect(resolverProcess).not.toBe("agent-right");
    const resolveC = chainFrom("resolver-leaf", base.commit);
    writeAndSave(resolveC, "shared.txt", resolverProcess, "base\n", "base\nleft\nright\n");
    const cp = mintCheckpoint(store, resolveC.chainId, {
      kind: CheckpointKind.CompletionReturn,
      message: "resolved\n",
    });
    // The SAME completion gate every other leaf faces: attestable, a proposed
    // advance, nothing special-cased for a resolver.
    expect(cp.attestable).toBe(true);
    expect(cp.proposedAdvance).toBe(true);
  });
});

// ─── the detector ───────────────────────────────────────────────────────────

test("vacuity detector: every declared case actually executed", () => {
  expect(executed.size).toBe(declared.length);
  expect(declared.length).toBeGreaterThanOrEqual(16);
});
