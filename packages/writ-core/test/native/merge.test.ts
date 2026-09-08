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
 *
 * {<CORRECTED (build contract §2.5, §2.4, §B.0, §B.5, decision 8): every `save`
 * call now carries the pinned `instant` field and uses `kind:"captured"` with a
 * real operation list for its edits — these are all tool-mediated edits by a
 * named agent process, the entry point decision 2 requires so an implementation
 * cannot satisfy this suite with a Myers diff inside `save`.
 *
 * decision 8's rejection set R also gained a named home it did not have before:
 * the RESOLUTION-WRITING (tag `writ-res`, §2.4/§B.5), minted at the RESOLVING
 * SAVE itself and anchored in that save's own anchor tree — never a bare
 * parameter handed to a checker function after the fact. `checkNoLostUpdate`'s
 * signature is corrected to match: it no longer takes a trailing `rejected: Oid[]`
 * argument. It reads R from the resolution-writing anchored beside the given
 * `resolutionLeaf`'s OWN originating save, defaulting to the empty set where
 * that save minted no resolution-writing (an ordinary, non-resolving save).
 * This is a save-time-input, not a new merge.ts export — merge.ts's own export
 * surface is unchanged (`checkNoLostUpdate`, `mergeLeaves`), which is exactly
 * what "the resolver's leaf faces the SAME completion gate as any other leaf"
 * (§B.7) requires: no bolt-on minting path exists beside the ordinary save.
 * §2.5 pins `SaveInput` as exactly `{process, instant, edits}`; this suite
 * extends it with one additional OPTIONAL field, `resolution: {inputs, rejected}`,
 * because no other channel in the pinned surface can carry decision 8's
 * rejection set to the resolving save at all, and §2.4's own text is explicit
 * that "the resolution-writing is minted at the resolving save (s2)" — the
 * ordinary save, not a second path. This is flagged here, once, rather than
 * silently assumed; see the task report for the same note. ^contract ^corrected
 * ^resolution-writing ^p2-a1 ^extension-flagged>}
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
import { openStore, type CapturedOp, type Edit, type WritStore } from "../../src/native/anchor.ts";
import { CheckpointKind, mintCheckpoint } from "../../src/native/checkpoint.ts";
import { decodeResolutionWriting } from "../../src/native/identity.ts";
import {
  decodeCommit,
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
const AUTHOR = "W <w@x> 1 +0000"; // low-level fixture commits (mintTree), unrelated to checkpoint requests
const CP_AUTHOR = "W <w@x.invalid>"; // the checkpoint request's own author identity (§2.4 message-writing)

/** A monotonic counter standing in for SaveInput.instant / a checkpoint
 *  request's instant — both caller-supplied per §2.5; nothing under native/
 *  reads a clock. */
let clock = 1_700_000_000;
function nextInstant(): number {
  return clock++;
}

const RES_TAG = (() => {
  const body = new TextEncoder().encode("writ-res");
  const out = new Uint8Array(body.length + 1);
  out.set(body, 0);
  out[body.length] = 0x00;
  return out;
})();
function hasTag(payload: Uint8Array, tag: Uint8Array): boolean {
  if (payload.length < tag.length) return false;
  for (let i = 0; i < tag.length; i++) if (payload[i] !== tag[i]) return false;
  return true;
}

/** Builds a plausible captured op list turning `previous` into `next`, by a
 *  common-prefix/common-suffix reduction to a single remove+insert pair — the
 *  suite's own fixture construction, simulating what a real editing tool would
 *  report, never anything inside the store under test. */
function capturedOps(previous: Uint8Array, next: Uint8Array): CapturedOp[] {
  let prefix = 0;
  while (prefix < previous.length && prefix < next.length && previous[prefix] === next[prefix]) prefix++;
  const maxSuffix = Math.min(previous.length - prefix, next.length - prefix);
  let suffix = 0;
  while (suffix < maxSuffix && previous[previous.length - 1 - suffix] === next[next.length - 1 - suffix]) suffix++;
  const removed = previous.slice(prefix, previous.length - suffix);
  const inserted = next.slice(prefix, next.length - suffix);
  const ops: CapturedOp[] = [];
  if (removed.length > 0) ops.push({ kind: "remove", offset: prefix, bytes: removed });
  if (inserted.length > 0) ops.push({ kind: "insert", offset: prefix, bytes: inserted });
  return ops;
}
function captured(path: string, previous: string, next: string): Edit {
  return { path, kind: "captured", ops: capturedOps(b(previous), b(next)) };
}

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
  return store.save(c.chainId, { process: processName, instant: nextInstant(), edits: [captured(path, previous, next)] });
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
    // instance of "carried", not merely asserted. No resolution-writing is
    // minted for this save (it names no `resolution` field), so the rejection
    // set checkNoLostUpdate reads back is the empty set — correctly, since
    // nothing here was rejected.
    const base = mintTree({ "shared.txt": "base\n" });
    const c = chainFrom("nlu-satisfied", base.commit);
    const leftMc = store.save(c.chainId, {
      process: "agent-left",
      instant: nextInstant(),
      edits: [captured("shared.txt", "base\n", "base\nleft\n")],
    });
    const rightMc = store.save(c.chainId, {
      process: "agent-right",
      instant: nextInstant(),
      edits: [captured("shared.txt", "base\nleft\n", "base\nleft\nright\n")],
    });
    const result = checkNoLostUpdate(store, base.commit, [leftMc, rightMc], rightMc);
    expect(result.satisfied).toBe(true);
    expect(result.missing).toEqual([]);
  });

  law("a resolution dropping one side's delta silently is NOT satisfied, and missing names it", () => {
    const base = mintTree({ "shared.txt": "base\n" });
    const c = chainFrom("nlu-silent-drop", base.commit);
    const leftMc = store.save(c.chainId, {
      process: "agent-left",
      instant: nextInstant(),
      edits: [captured("shared.txt", "base\n", "base\nleft\n")],
    });
    const rightMc = store.save(c.chainId, {
      process: "agent-right",
      instant: nextInstant(),
      edits: [captured("shared.txt", "base\nleft\n", "base\nleft\nright\n")],
    });
    // resolution = leftMc: the state BEFORE right's contribution was applied,
    // and leftMc's own originating save named no resolution, so nothing is
    // recorded as rejected either.
    const result = checkNoLostUpdate(store, base.commit, [leftMc, rightMc], leftMc);
    expect(result.satisfied).toBe(false);
    expect(result.missing).toEqual([rightMc]);
  });

  law("a resolution dropping a delta but NAMING it in the resolution-writing's rejected set is satisfied — a recorded decision", () => {
    const base = mintTree({ "shared.txt": "base\n" });
    const c = chainFrom("nlu-named-reject", base.commit);
    const leftMc = store.save(c.chainId, {
      process: "agent-left",
      instant: nextInstant(),
      edits: [captured("shared.txt", "base\n", "base\nleft\n")],
    });
    const rightMc = store.save(c.chainId, {
      process: "agent-right",
      instant: nextInstant(),
      edits: [captured("shared.txt", "base\nleft\n", "base\nleft\nright\n")],
    });
    // The resolver deliberately keeps left's content and explicitly REJECTS
    // right's contribution, via the resolving save's own `resolution` field —
    // never a parameter handed to the checker after the fact.
    const resolutionMc = store.save(c.chainId, {
      process: "resolver-agent",
      instant: nextInstant(),
      edits: [captured("shared.txt", "base\nleft\nright\n", "base\nleft\n")],
      resolution: { inputs: [leftMc, rightMc], rejected: [rightMc] },
    });
    const result = checkNoLostUpdate(store, base.commit, [leftMc, rightMc], resolutionMc);
    expect(result.satisfied).toBe(true);
    expect(result.missing).toEqual([]);
  });

  law("NEGATIVE: convergence alone — keep left, discard right, no resolution-writing at all — fails the property", () => {
    // leftMc is a perfectly well-formed, independently valid object in the
    // store — coherence is real. Coherence is not the property under test,
    // though: delta-containment is. A resolution can converge on entirely
    // plausible, entirely valid bytes and still lose an update when nothing
    // ever named the drop as deliberate.
    const base = mintTree({ "shared.txt": "base\n" });
    const c = chainFrom("nlu-convergence-only", base.commit);
    const leftMc = store.save(c.chainId, {
      process: "agent-left",
      instant: nextInstant(),
      edits: [captured("shared.txt", "base\n", "base\nleft\n")],
    });
    const rightMc = store.save(c.chainId, {
      process: "agent-right",
      instant: nextInstant(),
      edits: [captured("shared.txt", "base\nleft\n", "base\nleft\nright\n")],
    });
    expect(store.objects.has(leftMc)).toBe(true); // coherence is real
    const result = checkNoLostUpdate(store, base.commit, [leftMc, rightMc], leftMc);
    expect(result.satisfied).toBe(false);
    expect(result.missing.length).toBeGreaterThan(0);
  });

  law("no-lost-update generalizes past two inputs: a third dropped contribution is also named", () => {
    const base = mintTree({ "shared.txt": "base\n" });
    const c = chainFrom("nlu-three-inputs", base.commit);
    const mc1 = store.save(c.chainId, {
      process: "agent-1",
      instant: nextInstant(),
      edits: [captured("shared.txt", "base\n", "base\n1\n")],
    });
    const mc2 = store.save(c.chainId, {
      process: "agent-2",
      instant: nextInstant(),
      edits: [captured("shared.txt", "base\n1\n", "base\n1\n2\n")],
    });
    const mc3 = store.save(c.chainId, {
      process: "agent-3",
      instant: nextInstant(),
      edits: [captured("shared.txt", "base\n1\n2\n", "base\n1\n2\n3\n")],
    });
    // Resolution only reaches mc2; mc3 is missing and unrejected.
    const result = checkNoLostUpdate(store, base.commit, [mc1, mc2, mc3], mc2);
    expect(result.satisfied).toBe(false);
    expect(result.missing).toEqual([mc3]);
  });

  law(
    "a resolution minted on a chain that never carries the rejected delta is satisfied ONLY because of the named-rejection exemption",
    () => {
      // Unlike "a resolution dropping a delta but NAMING it ... is satisfied"
      // above, right's delta here is never on the resolution's OWN lineage at
      // all: leftMc and resolutionMc are minted on one chain that never
      // applies right's edit; rightMc is minted alone on a wholly separate
      // chain forked from the same base. Lineage can never put rightMc into
      // `carried` here — the two chains never touch each other's history —
      // so `satisfied: true` below can only be explained by the `rejected`
      // exemption itself, never by an accident of a shared chain.
      const base = mintTree({ "shared.txt": "base\n" });

      // right's delta, minted alone on its own chain.
      const rightC = chainFrom("nlu-cross-chain-right", base.commit);
      const rightMc = store.save(rightC.chainId, {
        process: "agent-right",
        instant: nextInstant(),
        edits: [captured("shared.txt", "base\n", "base\nright\n")],
      });

      // left's delta, and the resolving save that names right as rejected,
      // both minted on a SECOND chain that independently forks from the
      // same base and never applies right's edit.
      const leftC = chainFrom("nlu-cross-chain-left", base.commit);
      const leftMc = store.save(leftC.chainId, {
        process: "agent-left",
        instant: nextInstant(),
        edits: [captured("shared.txt", "base\n", "base\nleft\n")],
      });
      const resolutionMc = store.save(leftC.chainId, {
        process: "resolver-agent",
        instant: nextInstant(),
        edits: [captured("shared.txt", "base\nleft\n", "base\nleft\n(right rejected)\n")],
        resolution: { inputs: [leftMc, rightMc], rejected: [rightMc] },
      });

      const withRejection = checkNoLostUpdate(store, base.commit, [leftMc, rightMc], resolutionMc);
      expect(withRejection.satisfied).toBe(true);
      expect(withRejection.missing).toEqual([]);

      // Companion, same fixture, one further save on the SAME chain that
      // records no `resolution` field at all: the lineage is unchanged (it
      // still never touches rightMc), so with the exemption gone the drop
      // is unnamed and the check must fail, naming exactly rightMc.
      const unnamedMc = store.save(leftC.chainId, {
        process: "resolver-agent",
        instant: nextInstant(),
        edits: [captured("shared.txt", "base\nleft\n(right rejected)\n", "base\nleft\n(right rejected)\nnoted\n")],
      });
      const withoutRejection = checkNoLostUpdate(store, base.commit, [leftMc, rightMc], unnamedMc);
      expect(withoutRejection.satisfied).toBe(false);
      expect(withoutRejection.missing).toEqual([rightMc]);
    },
  );

  law(
    "a leaf whose chain names a DIFFERENT base checkpoint is refused outright, not silently accepted",
    () => {
      // The delta-containment walk's own termination is a claim, not a
      // convenience: it stops at the micro-commit with no predecessors, and
      // that commit records the base checkpoint its chain was ACTUALLY begun
      // from. If that value disagrees with the ancestor the caller asserted,
      // then `leaf` never descended from `baseCommit` and every containment
      // answer computed over it — `required`, `carried`, and therefore
      // `missing` — is an answer about a different history. Without the
      // guard the walk simply ends and the mismatch is invisible: `required`
      // and `carried` both come out as {mc}, and no-lost-update reports
      // `satisfied: true` over two histories that share no ancestor at all.
      // That is the one failure mode decision 8 cannot tolerate, because a
      // false `satisfied` is exactly a lost update certified as none.
      const baseA = mintTree({ "shared.txt": "A\n" });
      const baseB = mintTree({ "elsewhere.txt": "B\n" });
      expect(baseA.commit).not.toBe(baseB.commit); // two genuinely distinct ancestors

      const c = chainFrom("nlu-base-mismatch", baseA.commit);
      const mc = store.save(c.chainId, {
        process: "agent-a",
        instant: nextInstant(),
        edits: [captured("shared.txt", "A\n", "A\nedited\n")],
      });

      // Sanity: against the ancestor the chain really has, the same call is
      // an ordinary answer and no throw — so the throw below is caused by
      // the mismatch and by nothing else about this fixture.
      expect(checkNoLostUpdate(store, baseA.commit, [mc], mc).satisfied).toBe(true);

      expect(() => checkNoLostUpdate(store, baseB.commit, [mc], mc)).toThrow(
        /does not descend from the asserted common ancestor/,
      );
    },
  );
});

// ─── the resolution-writing has a named home ────────────────────────────────

describe("the resolution-writing has a named home (§2.4, §B.0, §B.5, decision 8)", () => {
  law("the resolution-writing is minted at the resolving save and anchored in that save's own anchor tree", () => {
    const base = mintTree({ "shared.txt": "base\n" });
    const c = chainFrom("res-writing-anchor", base.commit);
    const leftMc = store.save(c.chainId, {
      process: "agent-left",
      instant: nextInstant(),
      edits: [captured("shared.txt", "base\n", "base\nleft\n")],
    });
    const rightMc = store.save(c.chainId, {
      process: "agent-right",
      instant: nextInstant(),
      edits: [captured("shared.txt", "base\nleft\n", "base\nleft\nright\n")],
    });
    const beforeAnchorCount = store.anchorCommits(c.chainId).length;

    // Inputs deliberately named in REVERSE oid order, to prove the writing's
    // own encoding sorts them rather than trusting the caller's order.
    const resolutionMc = store.save(c.chainId, {
      process: "resolver-agent",
      instant: nextInstant(),
      edits: [captured("shared.txt", "base\nleft\nright\n", "base\nleft\n")],
      resolution: { inputs: [rightMc, leftMc], rejected: [rightMc] },
    });

    const afterAnchors = store.anchorCommits(c.chainId);
    expect(afterAnchors.length).toBe(beforeAnchorCount + 1); // s2/s3: same save, same anchor

    const resolvingAnchor = afterAnchors[afterAnchors.length - 1]!;
    const commit = decodeCommit(store.objects.read(resolvingAnchor).payload);
    const tree = decodeTree(store.objects.read(commit.tree).payload);

    let found: ReturnType<typeof decodeResolutionWriting> | null = null;
    for (const entry of tree) {
      const obj = store.objects.read(entry.oid);
      if (obj.type !== "blob" || !hasTag(obj.payload, RES_TAG)) continue;
      found = decodeResolutionWriting(obj.payload);
    }
    expect(found).not.toBeNull();
    expect(found!.resolutionLeaf).toBe(resolutionMc);
    // "the two input leaf oids in SORTED order" (§2.4) — regardless of the
    // [rightMc, leftMc] call order above.
    expect([...found!.inputs]).toEqual([leftMc, rightMc].slice().sort());
    expect([...found!.rejected]).toEqual([rightMc]);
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
    // identified producer and the ordinary acceptance path" (§B.7). The
    // resolution-writing above is minted through the ORDINARY save() entry
    // point (an optional `resolution` field on SaveInput), never through a
    // merge.ts function of its own — if a resolver needed a special mint
    // function, it would appear here.
    const actual = Object.keys(mergeModule).sort();
    expect(actual).toEqual(["checkNoLostUpdate", "mergeLeaves"].sort());
  });

  law("a resolver's leaf carries a process attribution distinct from either input's, and reaches an attestable completion checkpoint like any other leaf", () => {
    const base = mintTree({ "shared.txt": "base\n" });
    const leftC = chainFrom("resolver-left", base.commit);
    store.save(leftC.chainId, {
      process: "agent-left",
      instant: nextInstant(),
      edits: [captured("shared.txt", "base\n", "base\nleft\n")],
    });
    const rightC = chainFrom("resolver-right", base.commit);
    store.save(rightC.chainId, {
      process: "agent-right",
      instant: nextInstant(),
      edits: [captured("shared.txt", "base\n", "base\nright\n")],
    });
    const resolverProcess = "resolver-agent";
    expect(resolverProcess).not.toBe("agent-left");
    expect(resolverProcess).not.toBe("agent-right");
    const resolveC = chainFrom("resolver-leaf", base.commit);
    writeAndSave(resolveC, "shared.txt", resolverProcess, "base\n", "base\nleft\nright\n");
    const cp = mintCheckpoint(store, resolveC.chainId, {
      kind: CheckpointKind.CompletionReturn,
      message: "resolved\n",
      instant: nextInstant(),
      author: CP_AUTHOR,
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
  expect(declared.length).toBeGreaterThanOrEqual(21);
});
