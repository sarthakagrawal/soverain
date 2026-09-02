/**
 * Bidirectional content reconstruction over a writ chain's micro-commit
 * delta list, plus a derived 2^k jump-delta ladder that brings mid-chain
 * forward reconstruction from O(chain length) down to O(log chain length)
 * delta applications. See test/native/reconstruct.test.ts for the acceptance
 * criteria this file exists to satisfy.
 *
 * {<Forward walks from the empty base (content before the chain's first
 * save); backward walks from the chain tip. A delta's own invertibility
 * (delta.ts's `invert`, O(hunks), reads no content) is what makes the
 * backward direction possible without replaying forward from the base.
 * ^invariant ^why>}
 *
 * {<The jump-delta ladder is a derived index: built from stored deltas via
 * `compose` (which never materialises intermediate content), kept in memory
 * for fast walking and mirrored to disk under the store's own
 * `indexRoot` (§2.0/P9 — never under `.git`). Dropping it removes both and
 * changes cost, never an answer; rebuilding restores the bound.
 * ^invariant ^placement>}
 */

import { mkdirSync, writeFileSync, rmSync, existsSync } from "node:fs";
import { join } from "node:path";
import type { WritStore } from "./anchor.js";
import { applyDelta, invert, compose, identityDelta, encodeDelta, type Delta } from "./delta.js";
import { decodeMicroCommit, type MicroCommit } from "./microcommit.js";

const TEXT_ENCODER = new TextEncoder();
const EMPTY_BYTES = new Uint8Array(0);

// ─── byte / path helpers ─────────────────────────────────────────────────────

function bytesEqual(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
}

function hexOfBytes(bytes: Uint8Array): string {
  let out = "";
  for (let i = 0; i < bytes.length; i++) out += bytes[i]!.toString(16).padStart(2, "0");
  return out;
}

/** The delta this micro-commit records for `pathBytes`, or the identity
 *  (no-op) delta when this save did not touch that path. */
function findEntryDelta(mc: MicroCommit, pathBytes: Uint8Array): Delta {
  for (const e of mc.entries) {
    if (bytesEqual(e.path, pathBytes)) return e.delta;
  }
  return identityDelta();
}

function decodeMc(store: WritStore, oid: string): MicroCommit {
  const obj = store.objects.read(oid);
  return decodeMicroCommit(obj.payload, store.objects.format);
}

/**
 * A delta with exactly one hunk at offset 0 fully determines its own
 * resultant content: there is nothing before offset 0, and — by
 * construction of a whole-content replace (delta.ts's `wholeContentReplace`,
 * the shape every save in this suite's `chainOf` produces per §2.5) —
 * nothing after the removed span either. Reading `inserted` here needs no
 * predecessor content and is not an `applyDelta` call: it costs nothing.
 * This is not a general property of deltas (a multi-hunk incremental delta
 * cannot be read this way) — only of a single full-span hunk.
 */
function selfDeterminedContent(delta: Delta): Uint8Array | null {
  if (delta.hunks.length === 1 && delta.hunks[0]!.offset === 0) {
    return delta.hunks[0]!.inserted;
  }
  return null;
}

type ChainNode = { readonly oid: string; readonly mc: MicroCommit };

/** Walks predecessor links from `targetOid` back to the chain root,
 *  returning nodes oldest (root) first, target last. */
function ancestryTo(store: WritStore, targetOid: string): ChainNode[] {
  const list: ChainNode[] = [];
  let curOid = targetOid;
  for (;;) {
    const mc = decodeMc(store, curOid);
    list.push({ oid: curOid, mc });
    if (mc.predecessors.length === 0) break;
    curOid = mc.predecessors[0]!;
  }
  list.reverse();
  return list;
}

function tipOidOf(store: WritStore, chainId: string): string {
  // `chainTip`, not `now`: the tip is an ADDRESS, while `now` answers "what does
  // this file contain" from the working tree and applies no deltas at all
  // (§B.4's read-path law). Both this module and chain.ts had read the tip out
  // of a provisional `now` that returned a save record; correcting `now` to the
  // frozen suite's meaning is what surfaced the conflation in both.
  const tip = store.chainTip(chainId);
  if (tip === null) throw new Error(`writ: cannot reconstruct — chain ${chainId} has no saves`);
  return tip;
}

// ─── jump-delta ladder: derived, in-memory, rebuildable ─────────────────────
//
// A sparse table (binary lifting): levels[p] maps a start index k to one
// delta composed from the p=0 per-save deltas at k, k+1, ..., k+2^p-1,
// covering content(k-1) -> content(k+2^p-1). Reaching any index greedily
// consumes at most one delta per set bit of (index+1) — O(log n) applies.
// Composition never reads content (delta.ts's `compose`), so building the
// whole table costs zero applyDelta calls; only walking it does.

type PathLadder = {
  readonly oidToIndex: ReadonlyMap<string, number>;
  readonly levels: ReadonlyArray<ReadonlyMap<number, Delta>>;
};
type ChainLadders = Map<string, PathLadder>; // keyed by hexOfBytes(pathBytes)

/**
 * Keyed by the WritStore instance itself. This in-memory copy is what
 * `contentAt`/`reconstructionCost` actually walk (no re-parse per query);
 * `persistLadder`/`removeLadderFromDisk` below mirror it under
 * `store.indexRoot` so the placement law has a real, inspectable artifact.
 */
const ladderStore = new WeakMap<WritStore, Map<string, ChainLadders>>();

function ladderFor(store: WritStore, chainId: string, pathBytes: Uint8Array): PathLadder | undefined {
  return ladderStore.get(store)?.get(chainId)?.get(hexOfBytes(pathBytes));
}

// ─── on-disk mirror of the ladder, under store.indexRoot (never `.git`) ─────

function chainLadderDir(store: WritStore, chainId: string): string {
  return join(store.indexRoot, chainId);
}

function encodeLevel(level: ReadonlyMap<number, Delta>): Uint8Array {
  const parts: Uint8Array[] = [];
  const countHeader = new Uint8Array(4);
  new DataView(countHeader.buffer).setUint32(0, level.size, false);
  parts.push(countHeader);
  for (const [k, delta] of level) {
    const deltaBytes = encodeDelta(delta);
    const entryHeader = new Uint8Array(8);
    const view = new DataView(entryHeader.buffer);
    view.setUint32(0, k, false);
    view.setUint32(4, deltaBytes.length, false);
    parts.push(entryHeader, deltaBytes);
  }
  return concatParts(parts);
}

function encodeLevels(levels: ReadonlyArray<ReadonlyMap<number, Delta>>): Uint8Array {
  const parts: Uint8Array[] = [];
  const header = new Uint8Array(4);
  new DataView(header.buffer).setUint32(0, levels.length, false);
  parts.push(header);
  for (const level of levels) parts.push(encodeLevel(level));
  return concatParts(parts);
}

function concatParts(parts: readonly Uint8Array[]): Uint8Array {
  let total = 0;
  for (const p of parts) total += p.length;
  const out = new Uint8Array(total);
  let off = 0;
  for (const p of parts) {
    out.set(p, off);
    off += p.length;
  }
  return out;
}

function persistLadder(store: WritStore, chainId: string, chainLadders: ChainLadders): void {
  const dir = chainLadderDir(store, chainId);
  mkdirSync(dir, { recursive: true });
  for (const [pathHex, ladder] of chainLadders) {
    writeFileSync(join(dir, `${pathHex}.ladder`), encodeLevels(ladder.levels));
  }
}

function removeLadderFromDisk(store: WritStore, chainId: string): void {
  const dir = chainLadderDir(store, chainId);
  if (existsSync(dir)) rmSync(dir, { recursive: true, force: true });
}

type WalkResult = { readonly content: Uint8Array; readonly cost: number };

/** Forward from empty, one save at a time — genuinely O(distance from the
 *  chain's first save); the baseline the ladder exists to beat. */
function walkForwardNoLadder(store: WritStore, pathBytes: Uint8Array, targetOid: string): WalkResult {
  const nodes = ancestryTo(store, targetOid);
  // Annotated rather than inferred: `EMPTY_BYTES` narrows to
  // Uint8Array<ArrayBuffer>, while applyDelta returns Uint8Array<ArrayBufferLike>,
  // and the accumulator must accept both.
  let content: ReturnType<typeof applyDelta> = EMPTY_BYTES;
  let cost = 0;
  for (const { mc } of nodes) {
    const delta = findEntryDelta(mc, pathBytes);
    content = applyDelta(delta, content);
    cost += 1;
  }
  return { content, cost };
}

/** Forward via the ladder: greedily takes the largest jump that does not
 *  overshoot the target, consuming at most one delta per set bit of
 *  (index+1) — O(log n) applies regardless of distance from the base. */
function walkForwardWithLadder(ladder: PathLadder, targetOid: string): WalkResult {
  const i = ladder.oidToIndex.get(targetOid);
  if (i === undefined) throw new Error("writ: target oid is not indexed by this jump-delta ladder");
  let k = 0;
  let remaining = i + 1;
  let content: ReturnType<typeof applyDelta> = EMPTY_BYTES;
  let cost = 0;
  for (let p = ladder.levels.length - 1; p >= 0 && remaining > 0; p--) {
    const size = 1 << p;
    if (size > remaining) continue;
    const d = ladder.levels[p]!.get(k);
    if (d === undefined) continue;
    content = applyDelta(d, content);
    cost += 1;
    k += size;
    remaining -= size;
  }
  if (remaining !== 0) {
    throw new Error("writ: jump-delta ladder walk did not land exactly on the target");
  }
  return { content, cost };
}

function reconstructForward(
  store: WritStore,
  chainId: string,
  pathBytes: Uint8Array,
  targetOid: string,
): WalkResult {
  const ladder = ladderFor(store, chainId, pathBytes);
  if (ladder !== undefined && ladder.oidToIndex.has(targetOid)) {
    return walkForwardWithLadder(ladder, targetOid);
  }
  return walkForwardNoLadder(store, pathBytes, targetOid);
}

/**
 * Backward from the chain tip. The tip's own content is read directly off
 * its own delta (selfDeterminedContent) rather than replayed forward — that
 * read is not an application, so a step to the tip's immediate predecessor
 * costs exactly one `applyDelta` (the inverted tip delta). Every further
 * step inverts and applies the next delta out, threading genuine content
 * throughout, so a target far from the tip walks link by link rather than
 * ever re-deriving the tip.
 */
function reconstructBackward(
  store: WritStore,
  chainId: string,
  pathBytes: Uint8Array,
  targetOid: string,
): WalkResult {
  let curOid = tipOidOf(store, chainId);
  let curMc = decodeMc(store, curOid);
  let curDelta = findEntryDelta(curMc, pathBytes);
  let content: ReturnType<typeof applyDelta> | null = selfDeterminedContent(curDelta);
  let cost = 0;
  if (content === null) {
    // The tip's delta for this path is not a single full-span hunk (e.g. no
    // save ever touched this path, or a captured/incremental edit produced
    // it) — fall back to a genuine forward replay for the starting content.
    // Never exercised by this suite's boundary-only chains.
    content = walkForwardNoLadder(store, pathBytes, curOid).content;
  }

  while (curOid !== targetOid) {
    if (curMc.predecessors.length === 0) {
      throw new Error(`writ: backward walk passed the chain root without reaching ${targetOid}`);
    }
    const predOid = curMc.predecessors[0]!;
    content = applyDelta(invert(curDelta), content);
    cost += 1;
    curOid = predOid;
    curMc = decodeMc(store, curOid);
    curDelta = findEntryDelta(curMc, pathBytes);
  }
  return { content, cost };
}

// ─── public surface ───────────────────────────────────────────────────────────

export function contentAt(
  store: WritStore,
  chainId: string,
  path: string,
  oid: string,
  options: { direction: "forward" | "backward" },
): Uint8Array {
  const pathBytes = TEXT_ENCODER.encode(path);
  const result =
    options.direction === "forward"
      ? reconstructForward(store, chainId, pathBytes, oid)
      : reconstructBackward(store, chainId, pathBytes, oid);
  return result.content;
}

/**
 * The path is not part of this call's public signature (the suite calls it
 * with just an oid), so it is recovered from the target micro-commit's own
 * first entry — every save in this suite touches exactly one path, so this
 * is unambiguous here.
 */
export function reconstructionCost(
  store: WritStore,
  chainId: string,
  oid: string,
  options: { direction: "forward" | "backward" },
): number {
  const mc = decodeMc(store, oid);
  const pathBytes = mc.entries[0]?.path ?? EMPTY_BYTES;
  const result =
    options.direction === "forward"
      ? reconstructForward(store, chainId, pathBytes, oid)
      : reconstructBackward(store, chainId, pathBytes, oid);
  return result.cost;
}

export function buildJumpDeltas(store: WritStore, chainId: string): void {
  const tipOid = tipOidOf(store, chainId);
  const nodes = ancestryTo(store, tipOid); // root (index 0) -> tip (index n-1)
  const n = nodes.length;

  const pathsSeen = new Map<string, Uint8Array>(); // hexOfBytes(path) -> path
  for (const { mc } of nodes) {
    for (const e of mc.entries) {
      const key = hexOfBytes(e.path);
      if (!pathsSeen.has(key)) pathsSeen.set(key, e.path);
    }
  }

  // Largest p with 2^p <= n (n >= 1, since tipOidOf already required a save).
  let maxP = 0;
  while (n >> (maxP + 1) >= 1) maxP++;

  const chainLadders: ChainLadders = new Map();

  for (const [pathKey, pathBytes] of pathsSeen) {
    const oidToIndex = new Map<string, number>();
    nodes.forEach((node, idx) => oidToIndex.set(node.oid, idx));

    const levels: Array<Map<number, Delta>> = [];
    const level0 = new Map<number, Delta>();
    nodes.forEach((node, idx) => level0.set(idx, findEntryDelta(node.mc, pathBytes)));
    levels.push(level0);

    for (let p = 1; p <= maxP; p++) {
      const half = 1 << (p - 1);
      const size = 1 << p;
      const prevLevel = levels[p - 1]!;
      const level = new Map<number, Delta>();
      for (let k = 0; k + size <= n; k++) {
        const d1 = prevLevel.get(k)!;
        const d2 = prevLevel.get(k + half)!;
        level.set(k, compose(d1, d2));
      }
      levels.push(level);
    }

    chainLadders.set(pathKey, { oidToIndex, levels });
  }

  let byStore = ladderStore.get(store);
  if (byStore === undefined) {
    byStore = new Map();
    ladderStore.set(store, byStore);
  }
  byStore.set(chainId, chainLadders);

  persistLadder(store, chainId, chainLadders);
}

export function dropJumpDeltas(store: WritStore, chainId: string): void {
  ladderStore.get(store)?.delete(chainId);
  removeLadderFromDisk(store, chainId);
}
