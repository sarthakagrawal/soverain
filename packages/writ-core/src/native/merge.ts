/**
 * Merge, restated as a trace (ADR-0045 decision 8, §B.7; build contract
 * §2.5's `native/merge.ts` block, §4's B4 row, §7's D8 rows). Two faces that
 * must never blur into one: for DISJOINT paths, nobody mints new bytes — the
 * tree merge SELECTS between blobs `left` or `right` already produced, which
 * is git's own tree merge and authors no content. For SAME-PATH divergence,
 * automatic selection is refused outright: an automatic merge at reconcile
 * would mint content NO run produced, and this design's review architecture
 * has nowhere to put bytes with no producing run (a review-writing names "the
 * run whose output it reviews"). Same-path divergence surfaces as an explicit
 * resolution obligation instead — a new leaf minted by an IDENTIFIED
 * RESOLVER through the ORDINARY save path, which then faces the SAME
 * completion gate as any other leaf. `mergeLeaves` is the disjoint-path
 * selector and the same-path refusal; `checkNoLostUpdate` is the acceptance
 * criterion a resolver's leaf is judged against once minted.
 *
 * {<WHO MINTS THE MERGED BYTES, restated per path: for a path only one side
 * touched, or where both sides touched it identically, the winning blob is
 * whichever side's value is not the base's own (or the base's, when nobody
 * touched it, or when both sides converged on one value) — never a byte this
 * function itself authors. THE CONTAINMENT CHECK IN THE HAPPY-PATH TESTS IS
 * EXACT-SET, NOT A COUNT, for exactly this reason: a single stray oid
 * traceable to neither `left` nor `right` would be decision 8 violated in the
 * one place that matters. ^law ^d8 ^b7>}
 *
 * {<NO LOST UPDATE, over the delta-containment order decision 8 CONSTRUCTS —
 * containment of H(·) ∪ R(·) over sets of canonical delta ids, never
 * "the resolution looks plausible". `checkNoLostUpdate` computes H(leaf) by
 * walking the leaf's own designated-parent chain (decision 3) back to a
 * micro-commit with no predecessor — the chain's own root, verified against
 * the caller's asserted common ancestor rather than trusted blindly — and
 * reads R, decision 8's rejection set, from the RESOLUTION-WRITING minted
 * beside `resolutionLeaf`'s own originating save (§2.4, §B.5). That writing
 * is never handed to this module as an argument: `checkNoLostUpdate` audits
 * the record the store already holds, which is the difference between
 * checking a fact and trusting a caller's report of it. ^law ^no-lost-update
 * ^d8 ^resolution-writing>}
 *
 * {<merge.ts MINTS NO RESOLUTION ITSELF. Its export surface is exactly
 * `checkNoLostUpdate` and `mergeLeaves` — no third function that mints a
 * resolving save or a resolution-writing exists here, because none should:
 * "there is no path by which bytes enter an authoritative view without an
 * identified producer and the ordinary acceptance path" (§B.7). A resolver
 * mints its leaf through the ordinary `save`, naming its `resolution` field;
 * this module only ever READS what that save recorded. ^law ^b7
 * ^no-bypass>}
 */

import { decodeCommit, decodeTree, encodeTree, type Oid, type TreeEntry } from "./objects.js";
import { decodeMicroCommit } from "./microcommit.js";
import { decodeResolutionWriting } from "./identity.js";
import type { WritStore } from "./anchor.js";

const TEXT_ENCODER = new TextEncoder();
const TEXT_DECODER = new TextDecoder();

/** Directory entries in a git tree carry this mode (§2.0); everything else
 *  in this module treats an entry at any other mode as a file/blob leaf. */
const TREE_ENTRY_MODE = 0o40000;

export type MergeOutcome =
  | { readonly kind: "automatic"; readonly tree: Oid; readonly blobs: readonly Oid[] }
  | { readonly kind: "resolver-required"; readonly paths: readonly string[] };

// ─── disjoint-path automatic merge; same-path resolver obligation ──────────

type FlatEntry = { readonly mode: number; readonly oid: Oid };

function commitTree(store: WritStore, commitOid: Oid): Oid {
  return decodeCommit(store.objects.read(commitOid).payload).tree;
}

/** Recursively flattens a tree into full-path -> {mode, oid} entries, so a
 *  merge over nested directories reduces to the same per-path comparison as
 *  a flat one. A directory that survives with no live entry underneath it is
 *  simply absent from the flattening, never written back as an empty tree. */
function flattenTree(store: WritStore, treeOid: Oid, prefix: string, out: Map<string, FlatEntry>): void {
  const entries = decodeTree(store.objects.read(treeOid).payload, store.objects.format);
  for (const entry of entries) {
    const name = TEXT_DECODER.decode(entry.name);
    const path = prefix.length === 0 ? name : `${prefix}/${name}`;
    if (entry.mode === TREE_ENTRY_MODE) {
      flattenTree(store, entry.oid, path, out);
    } else {
      out.set(path, { mode: entry.mode, oid: entry.oid });
    }
  }
}

function sameEntry(a: FlatEntry | undefined, b: FlatEntry | undefined): boolean {
  if (a === undefined || b === undefined) return a === undefined && b === undefined;
  return a.mode === b.mode && a.oid === b.oid;
}

/** Rebuilds a nested tree from a flat path -> entry map, writing every
 *  directory level bottom-up as an ordinary git tree object. Every blob oid
 *  it names is one already read out of `left` or `right` above — this
 *  function selects and re-trees, it never writes a blob. */
function buildMergedTree(store: WritStore, flat: ReadonlyMap<string, FlatEntry>): Oid {
  type DirNode = { files: Map<string, FlatEntry>; dirs: Map<string, DirNode> };
  const root: DirNode = { files: new Map(), dirs: new Map() };
  for (const [path, entry] of flat) {
    const segments = path.split("/");
    let node = root;
    for (let i = 0; i < segments.length - 1; i++) {
      const segment = segments[i]!;
      let child = node.dirs.get(segment);
      if (child === undefined) {
        child = { files: new Map(), dirs: new Map() };
        node.dirs.set(segment, child);
      }
      node = child;
    }
    node.files.set(segments[segments.length - 1]!, entry);
  }
  function writeDir(node: DirNode): Oid {
    const treeEntries: TreeEntry[] = [];
    for (const [name, entry] of node.files) {
      treeEntries.push({ mode: entry.mode, name: TEXT_ENCODER.encode(name), oid: entry.oid });
    }
    for (const [name, child] of node.dirs) {
      treeEntries.push({ mode: TREE_ENTRY_MODE, name: TEXT_ENCODER.encode(name), oid: writeDir(child) });
    }
    return store.objects.writeLoose("tree", encodeTree(treeEntries));
  }
  return writeDir(root);
}

/**
 * Three-way merge of two checkpoint trees against their common ancestor
 * (decision 4, §B.7). Per path: unchanged-on-one-side takes the other side's
 * value (possibly its absence); changed identically on both sides converges
 * without incident; changed DIFFERENTLY on both sides — including one side
 * deleting what the other edited, and a rename's delete-half colliding with
 * an in-place edit at the old path (§Undecided: a rename is a delete plus an
 * add here, and the delete half is an ordinary collision) — is a same-path
 * divergence and is NEVER resolved by this function. One conflicted path
 * anywhere in the tree makes the whole outcome `resolver-required`; nothing
 * here mints a merged blob for it.
 */
export function mergeLeaves(store: WritStore, baseCommit: Oid, leftCommit: Oid, rightCommit: Oid): MergeOutcome {
  const baseFlat = new Map<string, FlatEntry>();
  const leftFlat = new Map<string, FlatEntry>();
  const rightFlat = new Map<string, FlatEntry>();
  flattenTree(store, commitTree(store, baseCommit), "", baseFlat);
  flattenTree(store, commitTree(store, leftCommit), "", leftFlat);
  flattenTree(store, commitTree(store, rightCommit), "", rightFlat);

  const allPaths = new Set<string>([...baseFlat.keys(), ...leftFlat.keys(), ...rightFlat.keys()]);
  const merged = new Map<string, FlatEntry>();
  const usedBlobs = new Set<Oid>();
  const conflicts: string[] = [];

  for (const path of allPaths) {
    const baseEntry = baseFlat.get(path);
    const leftEntry = leftFlat.get(path);
    const rightEntry = rightFlat.get(path);

    let winner: FlatEntry | undefined;
    if (sameEntry(leftEntry, rightEntry)) {
      winner = leftEntry; // both sides converge (including both absent, or both untouched)
    } else if (sameEntry(leftEntry, baseEntry)) {
      winner = rightEntry; // left untouched from base: right's side wins, absence included
    } else if (sameEntry(rightEntry, baseEntry)) {
      winner = leftEntry; // right untouched from base: left's side wins
    } else {
      conflicts.push(path); // both sides diverged from base AND from each other
      continue;
    }
    if (winner !== undefined) {
      merged.set(path, winner);
      usedBlobs.add(winner.oid);
    }
  }

  if (conflicts.length > 0) {
    conflicts.sort();
    return { kind: "resolver-required", paths: conflicts };
  }

  const tree = buildMergedTree(store, merged);
  return { kind: "automatic", tree, blobs: [...usedBlobs] };
}

// ─── no lost update, over the delta-containment order (decision 8, §B.7) ───

/**
 * H(leaf): the set of micro-commit oids on leaf's own designated-parent
 * chain (decision 3) back to its chain's first save. Walking via
 * `predecessors[0]` rather than the full predecessor list is deliberate —
 * H is defined over the per-path chain a leaf actually descends through, and
 * the designated parent is that lineage; the remaining predecessor entries
 * are recorded for lineage only and carry no delta of their own (decision 3).
 * The walk's own termination is verified, not assumed: the first save of a
 * chain records its OWN base checkpoint, and a mismatch against the caller's
 * asserted common ancestor means `leaf` does not actually descend from
 * `baseCommit` at all — a caller error this function refuses to paper over.
 */
function deltaContainmentSet(store: WritStore, leaf: Oid, baseCommit: Oid): Set<Oid> {
  const seen = new Set<Oid>();
  let current: Oid | null = leaf;
  while (current !== null) {
    seen.add(current);
    const mc = decodeMicroCommit(store.objects.read(current).payload, store.objects.format);
    if (mc.predecessors.length === 0) {
      if (mc.baseCheckpoint !== baseCommit) {
        throw new Error(
          `writ: checkNoLostUpdate leaf ${leaf} does not descend from the asserted common ancestor ` +
            `${baseCommit} (its chain's first save names base checkpoint ${mc.baseCheckpoint})`,
        );
      }
      current = null;
    } else {
      current = mc.predecessors[0]!;
    }
  }
  return seen;
}

/**
 * Reads decision 8's rejection set R from the resolution-writing anchored
 * beside `resolutionLeaf`'s own originating save (§2.4, §B.5) — never a
 * parameter a caller hands this function. `checkNoLostUpdate` receives no
 * chain id (§2.5 pins its signature over `store`, the base, the inputs, and
 * the resolution leaf alone), so the originating save is located the same
 * way any reader without a chain id would: by walking every anchor lineage
 * this store currently knows of — pending chains and sealed ones alike — back
 * through their designated-parent commits (anchor commits carry exactly one
 * parent each; see anchor.ts's `save`) until the anchor tree that names
 * `resolutionLeaf` itself as one of its own minted objects is found. An
 * ordinary, non-resolving save mints no resolution-writing there, and R is
 * correctly the empty set — the property decision 8 states directly:
 * "a save without it never mints one."
 */
function rejectedSetFor(store: WritStore, resolutionLeaf: Oid): ReadonlySet<Oid> {
  const tips = [...store.refs.list("refs/writ/pending/"), ...store.refs.list("refs/writ/chains/")];
  const visited = new Set<Oid>();
  for (const tip of tips) {
    let commitOid: Oid | null = tip.oid;
    while (commitOid !== null && !visited.has(commitOid)) {
      visited.add(commitOid);
      const commit = decodeCommit(store.objects.read(commitOid).payload);
      const tree = decodeTree(store.objects.read(commit.tree).payload, store.objects.format);

      let namesLeaf = false;
      let rejected: ReadonlySet<Oid> | null = null;
      for (const entry of tree) {
        if (TEXT_DECODER.decode(entry.name) === resolutionLeaf) namesLeaf = true;
        const obj = store.objects.read(entry.oid);
        if (obj.type !== "blob") continue;
        try {
          const writing = decodeResolutionWriting(obj.payload);
          if (writing.resolutionLeaf === resolutionLeaf) rejected = new Set(writing.rejected);
        } catch {
          // Every other object an anchor tree ever names — the micro-commit
          // itself, a process-writing — refuses decodeResolutionWriting's tag
          // check and lands here. That refusal IS the discrimination; this
          // module never inspects a tag byte directly (identity.ts owns
          // that), so it re-uses the same decoder every reader of a
          // resolution-writing already uses.
        }
      }
      if (namesLeaf) return rejected ?? new Set<Oid>();
      commitOid = commit.parents.length > 0 ? commit.parents[0]! : null;
    }
  }
  // resolutionLeaf's originating save is not anchored anywhere this store
  // currently knows of — nothing was rejected because nothing was found.
  return new Set<Oid>();
}

/**
 * Decision 8's acceptance criterion for a resolver's leaf: every delta ANY
 * input leaf's own history carries must be either CARRIED by the resolution
 * (on its own delta-containment history) or NAMED as REJECTED in its
 * resolution-writing. `missing` names exactly the delta ids that are
 * neither — a resolution that drops a contribution without recording the
 * drop as deliberate fails this check, and the id it silently dropped is
 * exactly what `missing` reports back.
 */
export function checkNoLostUpdate(
  store: WritStore,
  baseCommit: Oid,
  inputLeaves: readonly Oid[],
  resolutionLeaf: Oid,
): { satisfied: boolean; missing: readonly Oid[] } {
  const required = new Set<Oid>();
  for (const leaf of inputLeaves) {
    for (const oid of deltaContainmentSet(store, leaf, baseCommit)) required.add(oid);
  }
  const carried = deltaContainmentSet(store, resolutionLeaf, baseCommit);
  const rejected = rejectedSetFor(store, resolutionLeaf);

  const missing: Oid[] = [];
  for (const oid of required) {
    if (!carried.has(oid) && !rejected.has(oid)) missing.push(oid);
  }
  return { satisfied: missing.length === 0, missing };
}
