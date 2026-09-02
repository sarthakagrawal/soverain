/**
 * chain.ts — bidirectional chain walking, the designated-parent rule at
 * multi-predecessor nodes, and the derived (rebuildable, never-authoritative)
 * predecessor -> successor reverse index used to discover sibling branches
 * and report load-shard structure.
 *
 * See test/native/chain.test.ts (frozen) for the acceptance criteria this
 * file exists to satisfy — ADR-0045 decisions 1, 3, 9 and §B.2, §B.9, §B.15.
 *
 * {<DESIGNATED PARENT (decision 3): the first entry of a micro-commit's
 * encoded predecessor list is the author's choice, never a function of the
 * oids. An empty predecessor list (decision 1: every chain's first
 * micro-commit) designates ZERO_OID — there is no earlier predecessor to
 * choose. ^invariant>}
 *
 * {<CHAIN BREAKS (§B.2): a walk never throws on a dangling predecessor —
 * it stops and the break is queryable data. ^invariant>}
 *
 * {<THE REVERSE INDEX (decision 9): derived, disposable, rebuildable, never
 * an authority. It is rebuilt on every call from the store's own authority
 * (refs.list + each micro-commit's own predecessors), so it can never go
 * stale and never needs incremental maintenance hooks into anchor.ts's save
 * path. `openStore`'s `shardSplitThreshold`/`indexRoot` options are not
 * currently threaded onto the returned store object (verified by reading
 * anchor.ts: `openStore` does `void options`) — see the fallback default
 * below and the task's final report for the exact anchor.ts change this
 * gap implies. ^invariant ^gap>}
 */
import { ZERO_OID, decodeMicroCommit } from "./microcommit.js";
import type { WritStore } from "./anchor.js";

// ─── designated parent (decision 3) ────────────────────────────────────────

/**
 * The designated parent is positional, never content-derived: the first
 * entry of `predecessors`, exactly as the author ordered it. An empty list
 * (a chain's first micro-commit, decision 1) designates ZERO_OID.
 */
export function designatedParent(predecessors: readonly string[]): string {
  const first = predecessors[0];
  return first === undefined ? ZERO_OID : first;
}

/** Throws unless `claimedBasis` is literally the first predecessor. */
export function validateDesignatedParent(predecessors: readonly string[], claimedBasis: string): void {
  const actual = designatedParent(predecessors);
  if (actual !== claimedBasis) {
    throw new Error(
      `writ: designated-parent mismatch — claimed basis ${claimedBasis}, but the first predecessor is ${actual}`,
    );
  }
}

// ─── chain break (§B.2) ─────────────────────────────────────────────────────

export type ChainBreak = {
  readonly chainId: string;
  readonly at: string;
  readonly missingPredecessor: string;
};

type Walked = {
  readonly oids: string[];
  readonly brokenAt: { readonly at: string; readonly missingPredecessor: string } | null;
};

/**
 * The one traversal primitive both walk directions share: follows
 * designated-parent links from `start`, bounded by `limit` (element count)
 * and/or `stopAt` (an exclusive boundary oid, default ZERO_OID — the true
 * root). Never throws: a predecessor that does not resolve in the object
 * store ends the walk and is reported back as `brokenAt`, not raised. A
 * `seen` guard makes a cycle end the walk cleanly too, the same as reaching
 * `stopAt` — corrupt-looping data is not itself a "missing predecessor".
 */
function walkDesignated(store: WritStore, start: string, opts: { limit?: number; stopAt?: string }): Walked {
  const stopAt = opts.stopAt ?? ZERO_OID;
  const oids: string[] = [];
  const seen = new Set<string>();
  let current: string = start;

  for (;;) {
    if (opts.limit !== undefined && oids.length >= opts.limit) return { oids, brokenAt: null };
    if (current === stopAt || seen.has(current) || !store.objects.has(current)) {
      return { oids, brokenAt: null };
    }
    seen.add(current);
    oids.push(current);
    if (opts.limit !== undefined && oids.length >= opts.limit) return { oids, brokenAt: null };

    const mc = decodeMicroCommit(store.objects.read(current).payload, store.objects.format);
    const pred = designatedParent(mc.predecessors);
    if (pred === stopAt || seen.has(pred)) return { oids, brokenAt: null };
    if (!store.objects.has(pred)) return { oids, brokenAt: { at: current, missingPredecessor: pred } };
    current = pred;
  }
}

/** Newest-to-oldest: `tip` itself, then each designated-parent predecessor,
 * bounded by `limit` if given. Stops (never throws) at a chain break. */
export function walkBack(store: WritStore, tip: string, limit?: number): string[] {
  // `exactOptionalPropertyTypes` is on, so an absent limit must OMIT the key
  // rather than set it to undefined — the two are different types here.
  return walkDesignated(store, tip, limit === undefined ? {} : { limit }).oids;
}

/** Oldest-to-newest, from `fromBase` (exclusive, default the chain's true
 * root) up to the chain's current tip — the reverse of walkBack over the
 * same span. A chain with no saves yet returns []. */
export function walkForward(store: WritStore, chainId: string, fromBase: string = ZERO_OID): string[] {
  const tip = store.chainTip(chainId) ?? undefined;
  if (tip === undefined || tip === null) return [];
  return walkDesignated(store, tip, { stopAt: fromBase }).oids.reverse();
}

/** The queryable fact behind a broken walk (§B.2): at most one entry, since
 * a designated-parent walk cannot see past the first predecessor it can't
 * resolve to discover any break beyond it. Empty for a healthy chain, and
 * for a chain with no saves yet. */
export function chainBreaks(store: WritStore, chainId: string): ChainBreak[] {
  const tip = store.chainTip(chainId) ?? undefined;
  if (tip === undefined || tip === null) return [];
  const { brokenAt } = walkDesignated(store, tip, {});
  return brokenAt === null ? [] : [{ chainId, at: brokenAt.at, missingPredecessor: brokenAt.missingPredecessor }];
}

// ─── the sharded reverse map (decision 9, §B.2) — derived, rebuildable ─────

const PENDING_REF_PREFIX = "refs/writ/pending/";

/** Fallback only, honoured when the store does not surface the threshold it
 * was actually opened with (the anchor.ts gap noted above) — small on
 * purpose, since an unconfigured derived index should stay cheap to keep
 * balanced rather than default to never splitting at all. */
const DEFAULT_SHARD_SPLIT_THRESHOLD = 3;

function resolveShardSplitThreshold(store: WritStore): number {
  const configured = (store as unknown as { shardSplitThreshold?: unknown }).shardSplitThreshold;
  return typeof configured === "number" && Number.isFinite(configured) && configured > 0
    ? configured
    : DEFAULT_SHARD_SPLIT_THRESHOLD;
}

function compareOid(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

/**
 * Rebuilds the full predecessor -> successors map from the store's own
 * authority — never cached, never incrementally patched, so it can never
 * drift from what the store actually holds (decision 9). Every
 * `refs/writ/pending/*` ref names one chain's current tip; walking each
 * chain's designated-parent lineage back to its root and recording every
 * micro-commit's own `predecessors` (all of them, not just the designated
 * one — an ordinary predecessor is still a predecessor) recovers the exact
 * edge set. A chain begun on a DIFFERENT store instance — this suite's
 * shared-fixture pattern, several `openStore` calls over one physical
 * `gitDir` — is invisible to `now()` on THIS store and is skipped rather
 * than guessed at, which is also what keeps each store's view isolated
 * without needing a distinct `indexRoot` per store to do it.
 */
function buildReverseIndex(store: WritStore): Map<string, string[]> {
  const index = new Map<string, string[]>();
  const add = (predecessor: string, successor: string): void => {
    const bucket = index.get(predecessor);
    if (bucket === undefined) index.set(predecessor, [successor]);
    else bucket.push(successor);
  };

  for (const { name } of store.refs.list(PENDING_REF_PREFIX)) {
    const chainId = name.slice(PENDING_REF_PREFIX.length);
    let tip: string | null | undefined;
    try {
      tip = store.chainTip(chainId) ?? undefined;
    } catch {
      continue; // begun on another store instance — not this store's to know
    }
    if (tip === null || tip === undefined) continue;

    const seen = new Set<string>();
    let current: string | undefined = tip;
    while (current !== undefined) {
      if (seen.has(current) || !store.objects.has(current)) break;
      seen.add(current);
      const mc = decodeMicroCommit(store.objects.read(current).payload, store.objects.format);
      const predecessors = mc.predecessors.length === 0 ? [ZERO_OID] : mc.predecessors;
      for (const predecessor of predecessors) add(predecessor, current);

      const designated = designatedParent(mc.predecessors);
      current = designated === ZERO_OID || seen.has(designated) || !store.objects.has(designated)
        ? undefined
        : designated;
    }
  }
  return index;
}

/** The exact set of micro-commits naming `oid` as one of their predecessors
 * — how a caller discovers a sibling branch (e11) rather than either writer
 * silently overwriting or blocking the other. [] when `oid` is never named. */
export function successorsOf(store: WritStore, oid: string): string[] {
  return buildReverseIndex(store).get(oid)?.slice() ?? [];
}

export type ShardStat = { readonly predecessor: string; readonly shard: number; readonly size: number };

/**
 * Reports the shard structure load-triggered splitting would produce: each
 * predecessor's successor set, sorted by successor oid (never a keyed hash
 * — the split is a pure function of the successor ids themselves) and cut
 * into contiguous runs of at most the split threshold. Because every run is
 * a slice of one sorted array, the runs union back to exactly the pre-split
 * set by construction — a split can lose a member only if this function's
 * own slicing arithmetic is wrong, not as a matter of luck.
 */
export function shardStats(store: WritStore): ShardStat[] {
  const threshold = resolveShardSplitThreshold(store);
  const index = buildReverseIndex(store);
  const stats: ShardStat[] = [];
  for (const [predecessor, members] of index) {
    const sorted = [...members].sort(compareOid);
    let shard = 0;
    for (let i = 0; i < sorted.length; i += threshold) {
      stats.push({ predecessor, shard, size: Math.min(threshold, sorted.length - i) });
      shard++;
    }
  }
  return stats;
}
