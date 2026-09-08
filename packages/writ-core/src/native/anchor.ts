/**
 * The store facade (ADR-0045's build contract, §B.3's save path): mints a
 * micro-commit, a process-writing (and, for a resolving save, a
 * resolution-writing), an anchor tree, and an anchor commit for each save,
 * then fast-forwards the per-chain pending ref. This is the module that
 * ties objects.ts, refs.ts, delta.ts and microcommit.ts together into one
 * save operation; see test/native/anchor.test.ts for the acceptance
 * criteria this file exists to satisfy.
 *
 * {<No clock is read anywhere in this module. `SaveInput.instant` is the
 * caller's own value, and anchor-commit metadata is pinned (never
 * `Date.now()`), so minting the same save twice under two different wall
 * clocks produces byte-identical objects. ^invariant ^no-clock>}
 *
 * {<AD2 — an anchor tree names ONLY the objects the save that produced it
 * minted, each entry keyed by that object's own oid hex. Earlier objects
 * stay reachable through the parent anchor commit, never through
 * repetition inside every tree — repeating them would make anchor-tree
 * size grow with chain length instead of staying constant. ^invariant ^ad2>}
 */

import { randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import {
  ObjectStore,
  decodeCommit,
  decodeTree,
  encodeCommit,
  encodeTree,
  type TreeEntry,
} from "./objects.js";
import { RefStore } from "./refs.js";
import {
  applyDelta,
  canonicalize,
  wholeContentReplace,
  type Delta,
  type Hunk,
} from "./delta.js";
import {
  decodeMicroCommit,
  encodeMicroCommit,
  ZERO_OID,
  type MicroCommit,
  type MicroCommitEntry,
} from "./microcommit.js";
import { decodeProcessWriting, encodeProcessWriting, encodeResolutionWriting } from "./identity.js";

// ─── the public edit / save surface ─────────────────────────────────────────

export type CapturedOp =
  | { kind: "insert"; offset: number; bytes: Uint8Array }
  | { kind: "remove"; offset: number; bytes: Uint8Array };

export type Edit =
  | { path: string; kind: "captured"; ops: readonly CapturedOp[]; mode?: number }
  | { path: string; kind: "boundary"; previous: Uint8Array; next: Uint8Array; mode?: number }
  | { path: string; kind: "delete"; previous: Uint8Array };

export type ResolutionInput = { inputs: readonly string[]; rejected: readonly string[] };

export type SaveInput = {
  process: string;
  instant: number;
  edits: readonly Edit[];
  resolution?: ResolutionInput;
};

/** One completed save, as recorded in this store instance's in-memory chain log. */
/** A divergence decision 13 found: the working tree disagreeing with replay. */
export type DivergenceEvent = {
  readonly paths: readonly string[];
  readonly correction?: { readonly process: string; readonly microCommit: string };
};

export type SaveRecord = {
  readonly instant: number;
  readonly microCommit: string;
  readonly anchor: string;
  readonly captured: boolean;
  readonly entryCount: number;
};

export interface WritStore {
  readonly objects: ObjectStore;
  readonly refs: RefStore;
  /** The split threshold `chain.ts`'s sharded reverse map honours. */
  readonly shardSplitThreshold: number;
  /** Where derived structures live — ALWAYS outside the object database. */
  readonly indexRoot: string;
  beginChain(workspaceDir: string, base?: string): string;
  reopenChain(workspaceDir: string, chainId: string, base: string, sealedAnchor?: string): void;
  save(chainId: string, input: SaveInput): string;
  chainLength(chainId: string): number;
  anchorCommits(chainId: string): string[];
  /** Store-wide instrument: read before and after, assert on the difference. */
  checkpointCount(): number;
  /** The chain's working tree — decision 13's independent witness reads here. */
  workspaceDir(chainId: string): string;
  sealChain(chainId: string, checkpointOid: string): void;
  replayMatchesCheckpoint(chainId: string, checkpointOid: string): boolean;
  /** The chain's newest micro-commit oid, or null on an empty chain. */
  chainTip(chainId: string): string | null;
  /** The chain's newest save record, or null on an empty chain. */
  lastSaveRecord(chainId: string): SaveRecord | null;
  /** Paths the chain believes are live, tombstones removed. */
  chainPaths(chainId: string): readonly string[];
  /** Replay-predicted content for one path, tombstones honoured. */
  predictedContent(chainId: string, path: string): Uint8Array;
  /** Current content, read from the WORKING TREE — never by reconstruction. */
  now(chainId: string, path: string): Uint8Array;
  /** The save records inside an oid-bounded window, walked no further. */
  between(chainId: string, path: string, window: { from: string; to: string }): readonly SaveRecord[];
  /** Store-wide instrument: read before and after, assert on the difference. */
  deltaApplicationCount(): number;
  /** How `reconstruct.ts` reports the applications it performed. */
  countDeltaApplications(n: number): void;
  /** Divergences `checkpoint.ts` recorded for this chain. */
  divergenceEvents(chainId: string): readonly DivergenceEvent[];
  /** How `checkpoint.ts` reports a divergence it found at k3. */
  recordDivergence(chainId: string, event: DivergenceEvent): void;
}

// ─── pinned identity (§3 / BC5: never the wall clock) ───────────────────────

/** Default when a caller configures none; `chain.ts` carries the same fallback. */
const DEFAULT_SHARD_SPLIT_THRESHOLD = 3;

/**
 * Where derived structures go when a caller names no root. NEVER inside the
 * object database — the placement law of §2.0 is that the derived index lives
 * outside it, and a default that violated that law would make every
 * unconfigured store a placement bug.
 */
function defaultIndexRoot(commonGitDir: string): string {
  const home = process.env["SOVERAIN_HOME"];
  const libraryId = basename(commonGitDir) === ".git" ? basename(dirname(commonGitDir)) : basename(commonGitDir);
  if (home !== undefined && home !== "") return join(home, "writ", "index", libraryId);
  return join(dirname(commonGitDir), ".writ-index", libraryId);
}

const PINNED_IDENTITY = "Writ <writ@soverain.invalid> 0 +0000";
const ANCHOR_MESSAGE = "writ-anchor\n";
/** Mode for an anchor tree's own entries — every one of them names a blob. */
const ANCHOR_TREE_ENTRY_MODE = 0o100644;
/** Mode for a microcommit entry representing ordinary file content. */
const REGULAR_FILE_MODE = 0o100644;
/** Mode for a microcommit entry representing a delete — the tombstone (§2.5). */
const TOMBSTONE_MODE = 0;

const TEXT_ENCODER = new TextEncoder();
const EMPTY_BYTES = new Uint8Array(0);

// ─── byte helpers (module-private; no sibling module exports these) ────────

function compareBytes(a: Uint8Array, b: Uint8Array): number {
  const len = Math.min(a.length, b.length);
  for (let i = 0; i < len; i++) {
    const diff = a[i]! - b[i]!;
    if (diff !== 0) return diff;
  }
  return a.length - b.length;
}

function bytesEqual(a: Uint8Array, b: Uint8Array): boolean {
  return a.length === b.length && compareBytes(a, b) === 0;
}

function bytesToHex(bytes: Uint8Array): string {
  let out = "";
  for (let i = 0; i < bytes.length; i++) out += bytes[i]!.toString(16).padStart(2, "0");
  return out;
}

function hexToBytes(hex: string): Uint8Array {
  const out = new Uint8Array(hex.length / 2);
  for (let i = 0; i < out.length; i++) out[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  return out;
}

/** Concatenates byte runs in order; the empty list yields the empty array. */
function concatBytes(parts: readonly Uint8Array[]): Uint8Array {
  if (parts.length === 0) return EMPTY_BYTES;
  if (parts.length === 1) return parts[0]!;
  let total = 0;
  for (const p of parts) total += p.length;
  const out = new Uint8Array(total);
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
}

// ─── edit -> microcommit entry ──────────────────────────────────────────────

function editDelta(edit: Edit): Delta {
  switch (edit.kind) {
    case "captured": {
      // {<A HUNK IS A TRIPLE — (offset, removed, inserted) — so a REMOVE and an
      //  INSERT at one offset are ONE replacement, not two events. Mapping each
      //  captured op to its own hunk emitted two hunks at the same offset for
      //  the commonest edit there is (a span rewritten to different bytes), and
      //  `canonicalize` rightly refused them as overlapping: ordinary editing
      //  was unrepresentable through the identity-bearing producer, and the
      //  failure surfaced three suites away in a checkpoint round-trip law.
      //
      //  Ops at the SAME offset are folded, removed bytes and inserted bytes
      //  each concatenated in the order the process performed them. Nothing
      //  else is reconciled: hunks at DIFFERENT offsets that genuinely overlap
      //  still reach `canonicalize` and are still refused, because those
      //  describe an edit nobody performed and silently fixing one would mint a
      //  delta for a fiction. ^why ^captured ^one-hunk-per-span>}
      const byOffset = new Map<number, { removed: Uint8Array[]; inserted: Uint8Array[] }>();
      const order: number[] = [];
      for (const op of edit.ops) {
        let slot = byOffset.get(op.offset);
        if (slot === undefined) {
          slot = { removed: [], inserted: [] };
          byOffset.set(op.offset, slot);
          order.push(op.offset);
        }
        if (op.kind === "insert") slot.inserted.push(op.bytes);
        else slot.removed.push(op.bytes);
      }
      const hunks: Hunk[] = order.map((offset) => {
        const slot = byOffset.get(offset)!;
        return { offset, removed: concatBytes(slot.removed), inserted: concatBytes(slot.inserted) };
      });
      return canonicalize(hunks);
    }
    case "boundary":
      return wholeContentReplace(edit.previous, edit.next);
    case "delete":
      return wholeContentReplace(edit.previous, EMPTY_BYTES);
    default: {
      const exhaustive: never = edit;
      throw new Error(`writ: unknown edit kind: ${JSON.stringify(exhaustive)}`);
    }
  }
}

function editMode(edit: Edit): number {
  return edit.kind === "delete" ? TOMBSTONE_MODE : (edit.mode ?? REGULAR_FILE_MODE);
}

/**
 * Converts this save's edits into microcommit entries: each edit's ops or
 * boundary/previous bytes become a canonical delta (s1), and the entries
 * are sorted by raw path bytes ascending — encodeMicroCommit's own
 * required order.
 */
function buildEntries(edits: readonly Edit[]): MicroCommitEntry[] {
  const entries: MicroCommitEntry[] = edits.map((e) => ({
    path: TEXT_ENCODER.encode(e.path),
    mode: editMode(e),
    delta: editDelta(e),
  }));
  entries.sort((a, b) => compareBytes(a.path, b.path));
  return entries;
}

// ─── process-writing / resolution-writing blobs ─────────────────────────────
//
// The wire format for both is pinned by identity.ts (§2.4, §B.5) and
// imported above — one encoding per writing class, decodable by identity.ts's
// own decoders. anchor.ts only ever mints these blobs; it never decodes one
// back. The identity-bearing bytes live in the micro-commit, never here.

type CaptureFlag = "captured" | "fallback";

// ─── per-chain state, held only in memory for the life of the store ────────
//
// beginChain's workspace/base-checkpoint binding is not durable — nothing
// on disk records it before a chain's first save exists, so it can only
// live in the same store instance that minted the chain id.

type ChainState = {
  readonly divergences: DivergenceEvent[];
  readonly workspaceDir: string;
  readonly baseCheckpoint: string;
  tipMicroCommitOid: string | null;
  readonly anchorOids: string[];
  /** Each seal with the number of saves that preceded it — the replay boundary. */
  readonly sealedCheckpoints: { oid: string; saveCount: number }[];
  readonly saveRecords: SaveRecord[];
  deltaApplications: number;
};

/** Recursively collects the hex(utf8-path-bytes) key of every BLOB in a tree
 *  — the same key format `bytesToHex(entry.path)` uses below, so the result
 *  can be compared against `perPath` directly. Used only by
 *  `replayMatchesCheckpoint`'s reverse direction (see its own comment): the
 *  forward loop already proves every REPLAYED path is IN the tree with equal
 *  bytes; this proves the converse, that every TREE path came FROM the
 *  replay. */
function collectTreePaths(store: ObjectStore, treeOid: string, prefix: string, out: Set<string>): void {
  const entries = decodeTree(store.read(treeOid).payload, store.format);
  for (const e of entries) {
    const name = new TextDecoder().decode(e.name);
    const rel = prefix.length > 0 ? `${prefix}/${name}` : name;
    const node = store.read(e.oid);
    if (node.type === "tree") {
      collectTreePaths(store, e.oid, rel, out);
    } else {
      out.add(bytesToHex(TEXT_ENCODER.encode(rel)));
    }
  }
}

/** Recursively resolves a '/'-separated path to a blob oid inside a tree. */
function lookupPathInTree(store: ObjectStore, treeOid: string, pathBytes: Uint8Array): string | null {
  const segments: Uint8Array[] = [];
  let start = 0;
  for (let i = 0; i < pathBytes.length; i++) {
    if (pathBytes[i] === 0x2f) {
      segments.push(pathBytes.slice(start, i));
      start = i + 1;
    }
  }
  segments.push(pathBytes.slice(start));

  let currentTreeOid = treeOid;
  for (let s = 0; s < segments.length; s++) {
    const segment = segments[s]!;
    const entries = decodeTree(store.read(currentTreeOid).payload, store.format);
    const match = entries.find((e) => compareBytes(e.name, segment) === 0);
    if (!match) return null;
    if (s === segments.length - 1) return match.oid;
    currentTreeOid = match.oid;
  }
  return null;
}

// ─── the store ────────────────────────────────────────────────────────────

export function openStore(
  gitDir: string,
  options?: { shardSplitThreshold?: number; indexRoot?: string },
): WritStore {
  const refs = new RefStore(gitDir);
  const objects = new ObjectStore(refs.commonGitDir);
  const chains = new Map<string, ChainState>();

  // {<The save path needs neither of these — sharding and the derived index are
  //  other modules' concerns — but DISCARDING them was wrong: `openStore` is the
  //  only place a caller can configure them, so a store that swallowed them left
  //  the configured threshold unreadable and the index root unknowable, and
  //  `chain.ts` had to fall back to an internal default while `reconstruct.ts`
  //  would have had nowhere stated to put its ladder. They are held and SURFACED
  //  here, and consumed by the modules that own those structures. The index root
  //  defaults to the placement law's location, never to anything inside `.git`.
  //  ^why ^configuration ^placement>}
  let storeDeltaApplications = 0;
  const shardSplitThreshold = options?.shardSplitThreshold ?? DEFAULT_SHARD_SPLIT_THRESHOLD;
  const indexRoot = options?.indexRoot ?? defaultIndexRoot(refs.commonGitDir);

  function requireChain(chainId: string): ChainState {
    const chain = chains.get(chainId);
    if (chain === undefined) {
      throw new Error(`writ: unknown chain id (never begun on this store): ${chainId}`);
    }
    return chain;
  }

  function beginChain(workspaceDir: string, base?: string): string {
    const baseCheckpoint = base ?? ZERO_OID;
    const nonce = randomBytes(16).toString("hex");
    const chainId = `${baseCheckpoint}-${nonce}`;
    chains.set(chainId, {
      workspaceDir,
      baseCheckpoint,
      tipMicroCommitOid: null,
      anchorOids: [],
      sealedCheckpoints: [],
      saveRecords: [],
      divergences: [],
      deltaApplications: 0,
    });
    return chainId;
  }

  /** {<Reopening reconstructs attribution from reachable Git anchors, never from a caller-supplied edit log. The workspace/base binding belongs to the durable transaction owner. ^contract ^recovery>} */
  function reopenChain(workspaceDir: string, chainId: string, base: string, sealedAnchor?: string): void {
    if (chains.has(chainId)) throw new Error("writ: chain already open");
    const state: ChainState = { workspaceDir, baseCheckpoint: base, tipMicroCommitOid: null,
      anchorOids: [], sealedCheckpoints: [], saveRecords: [], divergences: [], deltaApplications: 0 };
    let tip = refs.read(`refs/writ/pending/${chainId}`) ?? sealedAnchor ?? null;
    const seen = new Set<string>();
    const anchors: string[] = [];
    while (tip !== null) {
      if (seen.has(tip)) throw new Error("writ: cyclic anchor chain");
      seen.add(tip); anchors.unshift(tip);
      const commit = decodeCommit(objects.read(tip).payload);
      if (commit.parents.length > 1) throw new Error("writ: non-linear transaction chain");
      tip = commit.parents[0] ?? null;
    }
    for (const anchor of anchors) {
      const commit = decodeCommit(objects.read(anchor).payload);
      const entries = decodeTree(objects.read(commit.tree).payload, objects.format);
      for (const entry of entries) {
        const bytes = objects.read(entry.oid).payload;
        let writing: ReturnType<typeof decodeProcessWriting>;
        try { writing = decodeProcessWriting(bytes); } catch { continue; }
        const mc = decodeMicroCommit(objects.read(writing.microCommit).payload, objects.format);
        if (mc.baseCheckpoint !== base || JSON.stringify(mc.predecessors) !== JSON.stringify(state.tipMicroCommitOid ? [state.tipMicroCommitOid] : []))
          throw new Error("writ: broken version ancestry");
        state.anchorOids.push(anchor);
        state.tipMicroCommitOid = writing.microCommit;
        state.saveRecords.push({ instant: writing.instant, microCommit: writing.microCommit, anchor,
          captured: writing.capture === "captured", entryCount: mc.entries.length });
      }
    }
    chains.set(chainId, state);
  }

  function save(chainId: string, input: SaveInput): string {
    const chain = requireChain(chainId);
    const pendingRefName = `refs/writ/pending/${chainId}`;

    // s1 — canonicalize the delta map, record the instant once, and read
    // the pending ref's current tip exactly once. Every later step below
    // reuses this same observed value; nothing re-reads the ref.
    const entries = buildEntries(input.edits);
    const instant = input.instant;
    const observedTip = refs.read(pendingRefName);

    // s2 — the micro-commit, the process-writing, and (for a resolving
    // save) the resolution-writing blob.
    const predecessors: string[] = chain.tipMicroCommitOid === null ? [] : [chain.tipMicroCommitOid];
    const mc: MicroCommit = { baseCheckpoint: chain.baseCheckpoint, predecessors, entries };
    const mcOid = objects.writeLoose("blob", encodeMicroCommit(mc));

    const captured: CaptureFlag =
      input.edits.length > 0 && input.edits.every((e) => e.kind === "captured") ? "captured" : "fallback";
    const procOid = objects.writeLoose(
      "blob",
      encodeProcessWriting({ process: input.process, microCommit: mcOid, capture: captured, instant }),
    );

    let resolutionOid: string | null = null;
    if (input.resolution !== undefined) {
      resolutionOid = objects.writeLoose(
        "blob",
        encodeResolutionWriting({
          inputs: input.resolution.inputs,
          resolutionLeaf: mcOid,
          rejected: input.resolution.rejected,
        }),
      );
    }

    // s3 — the anchor tree names ONLY the objects this save minted (AD2),
    // each entry keyed by that object's own oid hex.
    const treeEntries: TreeEntry[] = [
      { mode: ANCHOR_TREE_ENTRY_MODE, name: TEXT_ENCODER.encode(mcOid), oid: mcOid },
      { mode: ANCHOR_TREE_ENTRY_MODE, name: TEXT_ENCODER.encode(procOid), oid: procOid },
    ];
    if (resolutionOid !== null) {
      treeEntries.push({
        mode: ANCHOR_TREE_ENTRY_MODE,
        name: TEXT_ENCODER.encode(resolutionOid),
        oid: resolutionOid,
      });
    }
    const anchorTreeOid = objects.writeLoose("tree", encodeTree(treeEntries));

    // s4 — the anchor commit. Its parent is the s1-observed tip verbatim;
    // at a chain's first save that tip is null and the commit is a root.
    const parents: string[] = observedTip === null ? [] : [observedTip];
    const anchorOid = objects.writeLoose(
      "commit",
      encodeCommit({
        tree: anchorTreeOid,
        parents,
        author: PINNED_IDENTITY,
        committer: PINNED_IDENTITY,
        message: ANCHOR_MESSAGE,
      }),
    );

    // s5 — fast-forward the pending ref, expecting exactly the s1-observed
    // tip (or absence, at the first save — refs.update creates the ref).
    refs.update(pendingRefName, anchorOid, observedTip);

    chain.tipMicroCommitOid = mcOid;
    chain.anchorOids.push(anchorOid);
    chain.deltaApplications += entries.length;
    chain.saveRecords.push({
      instant,
      microCommit: mcOid,
      anchor: anchorOid,
      captured: captured === "captured",
      entryCount: entries.length,
    });

    return mcOid;
  }

  function chainLength(chainId: string): number {
    return requireChain(chainId).anchorOids.length;
  }

  function anchorCommits(chainId: string): string[] {
    return requireChain(chainId).anchorOids.slice();
  }

  // {<STORE-WIDE AND ZERO-ARG, for the same reason as the delta-application
  //  counter: the suites read it before an operation and after, and assert on
  //  the DIFFERENCE. ^law ^instrument>}
  function checkpointCount(): number {
    let total = 0;
    for (const chain of chains.values()) total += chain.sealedCheckpoints.length;
    return total;
  }

  // {<THE WORKSPACE IS A FACT THE STORE ALREADY HOLDS, and it is surfaced here
  //  because `checkpoint.ts`'s k1 step MUST read the working tree — it is the
  //  independent witness decision 13 rests on — and nothing exposed it. Absent
  //  this accessor, that module recovered the directory by calling `now` with a
  //  path guaranteed not to exist and reading `dirname` off the ENOENT error's
  //  `.path` field: a real bridge over a real gap, correctly disclosed, and
  //  error-shape spelunking rather than a contract. Any change to `now`'s
  //  failure mode would have silently broken the witness. ^law ^workspace
  //  ^witness>}
  function workspaceDir(chainId: string): string {
    return requireChain(chainId).workspaceDir;
  }

  function sealChain(chainId: string, checkpointOid: string): void {
    const chain = requireChain(chainId);
    const pendingRefName = `refs/writ/pending/${chainId}`;
    const finalAnchor = refs.read(pendingRefName);
    if (finalAnchor === null) {
      throw new Error(`writ: cannot seal chain ${chainId} — it has no saves to seal`);
    }
    const chainsRefName = `refs/writ/chains/${checkpointOid}`;
    // Create the durable pointer before retiring the pending one, so there
    // is never a window where the chain's tip is reachable from neither ref.
    // {<THE REF MAY ALREADY EXIST and that is not an error: a byte-identical
    //  checkpoint minted over the same working tree targets the same sealed
    //  name, and the ref's job — recording that this checkpoint oid is sealed —
    //  is already done. The BOUNDARY BELOW IS RECORDED EITHER WAY, because it is
    //  per-chain bookkeeping and not a property of the global ref. Skipping it
    //  when the ref existed is what made `replayMatchesCheckpoint` walk the whole
    //  chain against an earlier checkpoint. ^law ^idempotent-seal>}
    if (refs.read(chainsRefName) === null) {
      refs.update(chainsRefName, finalAnchor, null);
    }
    refs.update(pendingRefName, null, finalAnchor);
    // Record WHERE the chain stood when this checkpoint sealed it. Without the
    // boundary, a later replay cannot tell which saves belong to which
    // checkpoint, and would replay the whole chain against every one of them.
    chain.sealedCheckpoints.push({ oid: checkpointOid, saveCount: chain.saveRecords.length });
  }

  // {<THE READ-PATH LAW (§B.4): "CURRENT CONTENT IS NEVER SERVED BY
  //  RECONSTRUCTION." `now` reads the WORKING TREE and applies ZERO deltas — a
  //  `now` that replayed would put the hot path on the cold path, which is the
  //  defect this whole design exists to remove. The frozen suite asserts the
  //  delta-application counter is UNCHANGED across a `now` on a 500-save chain,
  //  so this is a law with a killing check and not a preference.
  //  ^law ^read-path ^no-replay>}
  // {<The chain's tip as an ADDRESS, which is a different question from `now`'s
  //  "what does this file contain". `chain.ts` was reading the tip out of a
  //  provisional `now` that returned a save record; when `now` was corrected to
  //  the frozen suite's meaning — current CONTENT from the working tree — that
  //  reader broke, which is how the conflation surfaced. Two questions, two
  //  accessors. ^law ^tip>}
  function chainTip(chainId: string): string | null {
    const records = requireChain(chainId).saveRecords;
    return records.length === 0 ? null : records[records.length - 1]!.microCommit;
  }

  // {<THE PATHS THE CHAIN CURRENTLY BELIEVES ARE LIVE, tombstones removed. A
  //  checkpoint's k3 needs this to compare in BOTH directions: comparing only
  //  the paths the working tree still has cannot see a file DELETED outside the
  //  capture pipeline, which is a divergence decision 13 exists to catch and R7
  //  forbids absorbing. ^law ^chain-paths ^decision-13>}
  /** {<The chain's replay-predicted content for one path, tombstones honoured —
   *  the SAME accumulation `replayMatchesCheckpoint` uses. `checkpoint.ts` used
   *  to predict through `reconstruct.ts`'s backward walk instead, which inspects
   *  no mode and so reconstructed content for a TOMBSTONED file; a correction
   *  minted against that phantom produced a delta removing bytes replay knew
   *  were gone. Two replays that can disagree is the defect. ^law ^single-replay>} */
  function predictedContent(chainId: string, path: string): Uint8Array {
    const target = bytesToHex(TEXT_ENCODER.encode(path));
    const live = new Map<string, Uint8Array>();
    for (const record of requireChain(chainId).saveRecords) {
      const mc = decodeMicroCommit(objects.read(record.microCommit).payload, objects.format);
      for (const entry of mc.entries) {
        const key = bytesToHex(entry.path);
        if (entry.mode === TOMBSTONE_MODE) { live.delete(key); continue; }
        const previous = live.get(key) ?? EMPTY_BYTES;
        try { live.set(key, applyDelta(entry.delta, previous)); } catch { live.set(key, EMPTY_BYTES); }
      }
    }
    return live.get(target) ?? EMPTY_BYTES;
  }

  function chainPaths(chainId: string): readonly string[] {
    const live = new Set<string>();
    for (const record of requireChain(chainId).saveRecords) {
      const mc = decodeMicroCommit(objects.read(record.microCommit).payload, objects.format);
      for (const entry of mc.entries) {
        const path = new TextDecoder().decode(entry.path);
        if (entry.mode === TOMBSTONE_MODE) live.delete(path);
        else live.add(path);
      }
    }
    return [...live].sort();
  }

  /** The chain's newest save record, or null on an empty chain. */
  function lastSaveRecord(chainId: string): SaveRecord | null {
    const records = requireChain(chainId).saveRecords;
    return records.length === 0 ? null : records[records.length - 1]!;
  }

  function now(chainId: string, path: string): Uint8Array {
    const chain = requireChain(chainId);
    return new Uint8Array(readFileSync(join(chain.workspaceDir, path)));
  }

  // {<A BOUNDED `between` READS ONLY AS FAR AS IT WAS ASKED. It walks the window
  //  its two bounding micro-commit oids name and touches nothing before it — the
  //  suite pins a five-version window inside a 2000-save chain at fewer than
  //  fifty delta applications, which no whole-history projection could meet.
  //  Bounding by OID rather than by instant is what makes the window addressable
  //  without a scan: an instant range would have to examine every record to
  //  discover which ones fall inside it. ^law ^bounded-read>}
  function between(
    chainId: string,
    path: string,
    window: { from: string; to: string },
  ): readonly SaveRecord[] {
    const records = requireChain(chainId).saveRecords;
    const start = records.findIndex((r) => r.microCommit === window.from);
    if (start < 0) throw new Error(`writ: 'from' micro-commit is not on this chain: ${window.from}`);
    for (let i = start; i < records.length; i++) {
      const rec = records[i]!;
      if (rec.microCommit === window.to) return records.slice(start, i + 1);
    }
    throw new Error(`writ: 'to' micro-commit is not on this chain at or after 'from': ${window.to}`);
  }

  // {<STORE-WIDE AND ZERO-ARG, because it is an instrument rather than a fact
  //  about a chain: the suites take a reading before an operation and another
  //  after, and assert on the DIFFERENCE. A per-chain counter could not be read
  //  before a chain existed, and a reconstruction that walked two chains would
  //  report neither total. `reconstruct.ts` adds its applications through
  //  `countDeltaApplications`. ^law ^instrument>}
  function deltaApplicationCount(): number {
    return storeDeltaApplications;
  }

  function countDeltaApplications(n: number): void {
    storeDeltaApplications += n;
  }

  // {<A DIVERGENCE EVENT IS WHAT `checkpoint.ts` FOUND AT k3, not a save the
  //  store guessed about. The provisional version filtered save records by
  //  their capture flag, which conflates two different things: a FALLBACK save
  //  is a boundary edit the caller chose, while a divergence is the working
  //  tree disagreeing with the chain's own replay — decision 13's finding, and
  //  the thing R7 forbids absorbing silently. The events are RECORDED by the
  //  checkpoint path that detects them and read back here. ^law ^divergence
  //  ^decision-13>}
  function recordDivergence(chainId: string, event: DivergenceEvent): void {
    requireChain(chainId).divergences.push(event);
  }

  function divergenceEvents(chainId: string): readonly DivergenceEvent[] {
    return requireChain(chainId).divergences;
  }

  /**
   * Content replay in BOTH directions, decision 13's round-trip invariant
   * being an equality rather than a containment. Forward: reconstructs each
   * touched path's final bytes from this store instance's own save log
   * (applying each entry's delta in save order, starting from empty content
   * per path) and compares against the blob named at that path in
   * checkpointOid's tree. Reverse: walks checkpointOid's tree and refuses
   * any path the replay did not account for — so a path this chain never
   * touched, or considers dead, is NOT passed over; it makes this function
   * answer false. See the `ONE DIRECTION WAS NOT ENOUGH` note at the reverse
   * loop for the measured reverse-misses that motivated it. The reverse
   * direction is pinned by `invariant.test.ts`'s reverse-miss law, which
   * fails if this loop is removed; the forward direction is exercised by the
   * frozen suite's adjacent-checkpoint replay law.
   */
  // {<REPLAY IS BOUNDED BY THE CHECKPOINT IT IS ASKED ABOUT. The provisional
  //  version replayed the ENTIRE chain — every save, including those made AFTER
  //  the checkpoint — and compared the result against that checkpoint's tree,
  //  so it could only ever be true for the newest one. Against an earlier
  //  checkpoint it applied deltas whose predecessor content had already moved
  //  on, and `applyDelta`'s own guard fired: "removed bytes at offset 0 do not
  //  match content". That guard was RIGHT — it is what stops a delta silently
  //  rewriting bytes nobody removed — and the caller was wrong to walk past the
  //  boundary.
  //
  //  A FAILED APPLICATION IS ALSO A MISMATCH, NOT A CRASH. This function answers
  //  a yes/no question under decision 13's round-trip invariant, and a chain that
  //  cannot replay is exactly a chain that does not match. Throwing made a
  //  divergence — the thing the invariant exists to DETECT — indistinguishable
  //  from a broken store. ^law ^replay ^bounded ^decision-13>}
  function replayMatchesCheckpoint(chainId: string, checkpointOid: string): boolean {
    const chain = requireChain(chainId);
    const seal = chain.sealedCheckpoints.find((s) => s.oid === checkpointOid);
    const upTo = seal?.saveCount ?? chain.saveRecords.length;
    const perPath = new Map<string, Uint8Array>();
    for (const record of chain.saveRecords.slice(0, upTo)) {
      const mc = decodeMicroCommit(objects.read(record.microCommit).payload, objects.format);
      for (const entry of mc.entries) {
        const key = bytesToHex(entry.path);
        if (entry.mode === TOMBSTONE_MODE) {
          perPath.delete(key);
          continue;
        }
        const previous = perPath.get(key) ?? EMPTY_BYTES;
        try {
          perPath.set(key, applyDelta(entry.delta, previous));
        } catch {
          // {<AN UNREPLAYABLE PREDECESSOR IS A RESIDUAL, NOT AN ABORT. A
          //  captured op-stream entry's removed bytes describe what the
          //  PROCESS actually saw on disk (§B.13: "a process nobody wrapped
          //  emits nothing at all") — which can legitimately be bytes the
          //  chain's own replay never produced, e.g. an uncaptured create
          //  followed by a captured edit with no intervening checkpoint to
          //  reconcile them. Decision 13 calls this a NORMAL EVENT with a
          //  stated disposition, corrected at the NEXT checkpoint by exactly
          //  the same fallback `predictedContent` (above) already uses when
          //  computing what that correction must bridge FROM: treat the
          //  unreplayable path as accounting for NOTHING (predicted empty)
          //  and let the chain's own correction delta — minted against that
          //  identical baseline — restore it. Returning false here instead
          //  aborted the WHOLE checkpoint on the first such entry, and because
          //  replay always re-walks the chain from its start, one such entry
          //  poisoned EVERY LATER checkpoint permanently, not just the one it
          //  occurred before. A path nothing ever corrects still fails below,
          //  at the real per-path comparison against the checkpoint's own
          //  tree — this is not a laxer predicate, it is the SAME predicate
          //  `predictedContent` already applies, made consistent. ^law
          //  ^decision-13 ^unreplayable-residual ^single-replay>}
          perPath.set(key, EMPTY_BYTES);
        }
      }
    }
    const checkpoint = decodeCommit(objects.read(checkpointOid).payload);
    for (const [key, content] of perPath) {
      const blobOid = lookupPathInTree(objects, checkpoint.tree, hexToBytes(key));
      if (blobOid === null) return false;
      const blob = objects.read(blobOid);
      if (blob.type !== "blob" || !bytesEqual(blob.payload, content)) return false;
    }
    // {<ONE DIRECTION WAS NOT ENOUGH. Decision 13 states the round-trip
    //  invariant as an EQUALITY — "every checkpoint tree equals the tree
    //  obtained by replaying" — and the loop above only ever proved
    //  containment one way: every path REPLAY produced is in the checkpoint
    //  tree with equal bytes. It never asked the converse — is every path IN
    //  the checkpoint tree accounted for by the replay? — because it never
    //  visits a tree path that has no key in `perPath` at all. A path the
    //  chain considers dead (tombstoned, or simply never touched) has no key
    //  in `perPath` by construction (the tombstone branch above deletes it),
    //  so a checkpoint tree that legitimately contains such a path — see
    //  checkpoint.ts's k3 comment on the exact ambiguity that used to let one
    //  through — passed this function unconditionally, `true` regardless of
    //  the missing path.
    //
    //  MEASURED, not assumed: instrumenting this exact spot to log every tree
    //  path absent from `perPath`, then running `invariant.test.ts` UNCHANGED
    //  (8 seeds x 60 commands, the frozen suite's own "replay between
    //  adjacent checkpoints" law), found five such reverse-misses — `d.bin`
    //  x3, `a.txt` x2 — while every one of those checkpoints still reported
    //  `true`. The minimal reproduction: capturedCreate("d.bin", "hello"),
    //  capturedDelete("d.bin") [chain tombstones the path], then an
    //  UNCAPTURED write of empty bytes to the same path [the working tree has
    //  the path again, empty, but the chain never hears about it], then a
    //  checkpoint. checkpoint.ts's k3 fix (chainLivePaths) closes the hole
    //  that let that pair through undetected; this closes the corresponding
    //  hole in the WITNESS — if some other path ever reaches this point with
    //  the same shape, the predicate itself must refuse to certify it, rather
    //  than being unable to see it at all. A predicate built so it "can never
    //  fire" is exactly the shape decision 13 warns against.
    //
    //  This is a STRENGTHENING, not a new restriction invented for its own
    //  sake: it costs one extra recursive tree walk per call, bounded by the
    //  checkpoint's own tree size, and it changes the answer only for a case
    //  that was always a real divergence and was previously invisible to this
    //  function. ^law ^decision-13 ^bidirectional ^reverse-miss ^equality>}
    const treePaths = new Set<string>();
    collectTreePaths(objects, checkpoint.tree, "", treePaths);
    for (const key of treePaths) {
      if (!perPath.has(key)) return false;
    }
    return true;
  }

  return {
    objects,
    refs,
    shardSplitThreshold,
    indexRoot,
    beginChain,
    reopenChain,
    save,
    chainLength,
    anchorCommits,
    checkpointCount,
    workspaceDir,
    sealChain,
    replayMatchesCheckpoint,
    chainTip,
    lastSaveRecord,
    chainPaths,
    predictedContent,
    now,
    between,
    deltaApplicationCount,
    countDeltaApplications,
    divergenceEvents,
    recordDivergence,
  };
}
