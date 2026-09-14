/**
 * The desk-attribute index (ADR-0045 §B.0's "a desk's current membership"
 * row; §B.2's four derived structures, this build's representative instance;
 * build contract §4, module `native/attr-index.ts`, phase B6).
 *
 * {<AUTHORITY AND REBUILD. This index holds no fact of its own: its sole
 * authority is the chains reachable from `refs/writ/pending/*` and
 * `refs/writ/chains/*` — the same object classes the reverse map in
 * `chain.ts` walks — plus the checkpoint trees those chains seal under.
 * Rebuild walks each tip's ANCHOR COMMIT parent chain (not the micro-commit
 * predecessor chain chain.ts walks — a different, coarser-grained lineage:
 * one anchor commit per save, linear by construction, so following commit
 * parents alone recovers every save's own tree without needing a single
 * micro-commit object to resolve) and, for each anchor commit's tree, reads
 * every entry it names, discovering micro-commits by DECODING them — no
 * side channel records which tree entry is which object class, so class is
 * discovered the same way `chain.ts` and `checkpoint.ts` already do it:
 * attempt the decode, and a decoder that refuses on a class mismatch (every
 * decoder in this codebase does) makes "try, and catch the refusal" the
 * correct and only classifier. ^law ^authority ^b2>}
 *
 * {<REBUILD TOTALITY, the same four traces §B.2 states once for all derived
 * structures. (1) DELETE AND REBUILD: `rebuild()` reads nothing under
 * `root` — every byte it writes comes from `store`, so deleting `root`
 * first changes nothing about what the next `rebuild()` produces.
 * (2) DANGLING REFERENCE IN THE AUTHORITY: a tree entry naming an object
 * this store can no longer read (`store.objects.has` false, or a read that
 * throws) is skipped, not thrown — the walk of that one anchor commit
 * continues over its remaining entries, and the walk of that one chain
 * stops at that point without aborting any OTHER chain's walk or the
 * rebuild as a whole. (3) READ DURING REBUILD: the whole new generation is
 * computed and written under a fresh, unpublished directory
 * (`generations/<id>/`) and made current by a single `renameSync` of a
 * temp pointer file onto `CURRENT` — a reader's `query()` call, at any
 * point before that rename, still resolves the OLD `CURRENT` value and
 * therefore the old generation's shards; the switch is instantaneous from
 * every reader's perspective, never a directory half-rebuilt in place.
 * (4) CRASH INSIDE REBUILD: an interrupted rebuild leaves an unpublished
 * `generations/<id>/` directory (never pointed to by `CURRENT`) or a stray
 * temp pointer file; both are indistinguishable, on the next NORMAL
 * rebuild's sweep, from any other entry under `root` that is not the
 * published structure, and are removed the same way — no `.recovery` copy,
 * no marker, nothing that accumulates across repeated crashes.
 * ^law ^rebuild-totality ^b2>}
 *
 * {<PLACEMENT (§B.2, §B.15, §2.5/P9). This module never chooses where it
 * lives — the caller's `root` (an `openStore`-configured `indexRoot`, or
 * whatever `indexRootFor` computes) is taken as given, and `indexRootFor`
 * itself only ever joins paths under the given `home`, so a caller who
 * never passes a `.git`-rooted `home` can never end up with an index inside
 * one. Nothing in this module reads `process.env` or invents a location of
 * its own. ^law ^placement>}
 *
 * {<THE BACKEND IS NODE-NATIVE (§4): a directory of content-addressed shard
 * files — one file per (attribute, value) pair, named by the SHA-256 of
 * that pair, holding that pair's posting list — written with `node:fs` and
 * published by ONE atomic rename. No Bun API, no SQLite, no subprocess.
 * Content-addressing the shard name is also what makes `query()`'s
 * per-attribute lookup exactly the posting-list read §B.4's cost row
 * promises: a query for one attribute value is one file read, and a
 * multi-attribute predicate intersects however many posting lists it named,
 * smallest-cost-first being left to a future caller — this build states the
 * structure, not a query planner over it. ^law ^node-native ^cost>}
 */

import { createHash, randomBytes } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import type { WritStore } from "./anchor.js";
import { decodeCommit, decodeTree } from "./objects.js";
import { decodeMicroCommit } from "./microcommit.js";
import { decodeProcessWriting } from "./identity.js";
import type { Predicate } from "./desks.js";

// ─── placement: a pure function of (libraryId, home), never of `.git` ──────

/**
 * Where a derived index lives for one library, under `home`
 * (`$SOVERAIN_HOME` in production) — never inside the repository, never a
 * function of anything but its two arguments (§B.2's placement law, §2.5's
 * P9 default of `$SOVERAIN_HOME/writ/index/<library-id>`).
 */
export function indexRootFor(libraryId: string, home: string): string {
  return join(home, "writ", "index", libraryId);
}

// ─── byte / path helpers (module-private; every native/ module owns its own) ─

const TOMBSTONE_MODE = 0;

function extensionOf(path: string): string {
  const base = path.slice(path.lastIndexOf("/") + 1);
  const dot = base.lastIndexOf(".");
  return dot > 0 ? base.slice(dot + 1) : "";
}

function directoryOf(path: string): string {
  const slash = path.lastIndexOf("/");
  return slash === -1 ? "" : path.slice(0, slash);
}

function shardKey(attribute: string, value: string): string {
  return createHash("sha256").update(`${attribute}\u0000${value}`, "utf8").digest("hex");
}

function freshId(): string {
  return randomBytes(16).toString("hex");
}

// ─── one record per currently-live path, as of the authority's own state ──

type AttrRecord = {
  readonly path: string;
  readonly extension: string;
  readonly directory: string;
  /** The length (in saves) of the chain whose most recent write decided
   *  this path's current state — one of §B.2's four named dimensions. */
  readonly chainLength: number;
  /** The recording process's own instant for that write, when it could be
   *  recovered from the same anchor's process-writing entry. */
  readonly lastInstant?: number;
};

/** Newest-to-oldest anchor commit oids reachable from `tip` by following
 *  commit PARENTS — the anchor chain, one commit per save, never the
 *  micro-commit predecessor chain `chain.ts` walks. Tolerates a missing or
 *  undecodable commit by stopping, exactly like `chain.ts`'s designated
 *  parent walk: a break ends this one walk, and is never thrown. */
function walkAnchorCommitsBackward(store: WritStore, tip: string): string[] {
  const oids: string[] = [];
  const seen = new Set<string>();
  let current: string | undefined = tip;
  while (current !== undefined) {
    if (seen.has(current) || !store.objects.has(current)) break;
    seen.add(current);
    oids.push(current);
    let parents: readonly string[];
    try {
      parents = decodeCommit(store.objects.read(current).payload).parents;
    } catch {
      break;
    }
    current = parents[0];
  }
  return oids;
}

type AnchorContents = {
  readonly touched: ReadonlyArray<{ readonly path: string; readonly mode: number }>;
  readonly instant: number | undefined;
};

const PATH_DECODER = new TextDecoder();

/**
 * Reads one anchor commit's own tree and classifies each entry by
 * DECODING it — a micro-commit's entries contribute touched paths, a
 * process-writing contributes this save's instant, and anything else (a
 * message-writing, a resolution-writing, or an object this store can no
 * longer read at all) contributes nothing and is skipped rather than
 * thrown on. This is the one place a dangling reference in the authority
 * (§B.2's second required trace) is actually met: `store.objects.has`
 * false on a named entry ends THAT entry's contribution, not the rebuild.
 */
function readAnchorContents(store: WritStore, anchorOid: string): AnchorContents {
  const none: AnchorContents = { touched: [], instant: undefined };
  if (!store.objects.has(anchorOid)) return none;
  let treeOid: string;
  try {
    treeOid = decodeCommit(store.objects.read(anchorOid).payload).tree;
  } catch {
    return none;
  }
  if (!store.objects.has(treeOid)) return none;
  let entries;
  try {
    entries = decodeTree(store.objects.read(treeOid).payload, store.objects.format);
  } catch {
    return none;
  }

  const touched: Array<{ path: string; mode: number }> = [];
  let instant: number | undefined;
  for (const entry of entries) {
    if (!store.objects.has(entry.oid)) continue; // dangling — skip this entry only
    let raw;
    try {
      raw = store.objects.read(entry.oid);
    } catch {
      continue;
    }
    try {
      const mc = decodeMicroCommit(raw.payload, store.objects.format);
      for (const mcEntry of mc.entries) {
        touched.push({ path: PATH_DECODER.decode(mcEntry.path), mode: mcEntry.mode });
      }
      continue; // classified as a micro-commit; do not also try the writing decoders
    } catch {
      // not a micro-commit blob — fall through and try the writing classes
    }
    try {
      instant = decodeProcessWriting(raw.payload).instant;
    } catch {
      // not a process-writing either (a message-writing or a
      // resolution-writing, most likely) — carries no path attributes
    }
  }
  return { touched, instant };
}

/**
 * Walks every reachable chain (open, under `refs/writ/pending/*`; sealed,
 * under `refs/writ/chains/*`) and returns the current, live-only record per
 * path: walking each chain newest-to-oldest, the FIRST time a path is named
 * decides its current state — a later (more recent) write always wins over
 * an earlier one, and a tombstone (§2.5: a delete, never a truncation) at
 * that first occurrence removes the path from the result entirely, exactly
 * as `anchor.ts`'s own `chainPaths` decides liveness from the authoritative
 * save log. This is "the same walk" §B.2 names for every derived structure,
 * applied here to recover attributes rather than a reverse-edge map.
 */
function collectLiveRecords(store: WritStore): Map<string, AttrRecord> {
  const tips: string[] = [
    ...store.refs.list("refs/writ/pending/").map((e) => e.oid),
    ...store.refs.list("refs/writ/chains/").map((e) => e.oid),
  ];

  const result = new Map<string, AttrRecord>();
  for (const tip of tips) {
    const anchors = walkAnchorCommitsBackward(store, tip);
    const chainLength = anchors.length;
    const decided = new Set<string>();
    for (const anchorOid of anchors) {
      const { touched, instant } = readAnchorContents(store, anchorOid);
      for (const { path, mode } of touched) {
        if (decided.has(path)) continue; // a more recent save already decided this path
        decided.add(path);
        if (mode === TOMBSTONE_MODE) continue; // deleted — not live, never indexed
        const record: AttrRecord = {
          path,
          extension: extensionOf(path),
          directory: directoryOf(path),
          chainLength,
          ...(instant !== undefined ? { lastInstant: instant } : {}),
        };
        result.set(path, record);
      }
    }
  }
  return result;
}

// ─── the on-disk generation: content-addressed shards, one CURRENT pointer ─

const GENERATIONS_DIR = "generations";
const CURRENT_FILE = "CURRENT";

type ShardBucket = { readonly attribute: string; readonly value: string; readonly paths: Set<string> };

function addToShard(shards: Map<string, ShardBucket>, attribute: string, value: string, path: string): void {
  const key = shardKey(attribute, value);
  let bucket = shards.get(key);
  if (bucket === undefined) {
    bucket = { attribute, value, paths: new Set() };
    shards.set(key, bucket);
  }
  bucket.paths.add(path);
}

/**
 * Removes every entry under `root` that is not part of the published
 * structure (`CURRENT`, and the current generation under `generations/`) —
 * the sweep that discharges §B.2's crash-inside-rebuild trace. It runs
 * after every normal rebuild, so an orphaned generation directory or a
 * stray temp file left by an interrupted prior rebuild is removed the very
 * next time anyone rebuilds, with no marker of the crash ever left behind.
 */
function sweepStrayEntries(root: string, currentGenerationId: string): void {
  for (const entry of readdirSync(root, { withFileTypes: true })) {
    if (entry.name === CURRENT_FILE) continue;
    if (entry.name === GENERATIONS_DIR && entry.isDirectory()) {
      const generationsDir = join(root, GENERATIONS_DIR);
      for (const generationEntry of readdirSync(generationsDir, { withFileTypes: true })) {
        if (generationEntry.name !== currentGenerationId) {
          rmSync(join(generationsDir, generationEntry.name), { recursive: true, force: true });
        }
      }
      continue;
    }
    // Anything else directly under the index root is not part of the
    // published shape — an orphaned generation from a crashed rebuild, a
    // leftover temp pointer, or any other stray entry — and is removed.
    rmSync(join(root, entry.name), { recursive: true, force: true });
  }
}

/**
 * The derived, disposable, rebuildable attribute index (§B.0, §B.2). An
 * `AttrIndex` holds no in-memory cache of its own answers between calls:
 * `query()` always re-reads whatever generation `CURRENT` currently names,
 * which is exactly what makes the read-during-rebuild trace true without
 * any special-casing — a reader mid-rebuild simply reads the pointer that
 * has not moved yet.
 */
export class AttrIndex {
  readonly root: string;
  private readonly store: WritStore;

  constructor(root: string, store: WritStore) {
    this.root = root;
    this.store = store;
  }

  /**
   * Recomputes the index from the store's own authority and publishes it as
   * a new current generation. Reads nothing under `this.root` — see the
   * module header's rebuild-totality note — so a corrupted or entirely
   * absent prior generation changes nothing about the result.
   */
  rebuild(): void {
    const records = collectLiveRecords(this.store);

    const shards = new Map<string, ShardBucket>();
    for (const record of records.values()) {
      addToShard(shards, "extension", record.extension, record.path);
      addToShard(shards, "directory", record.directory, record.path);
      addToShard(shards, "path", record.path, record.path);
      addToShard(shards, "chainLength", String(record.chainLength), record.path);
      if (record.lastInstant !== undefined) {
        addToShard(shards, "lastInstant", String(record.lastInstant), record.path);
      }
    }

    const generationId = freshId();
    const shardsDir = join(this.root, GENERATIONS_DIR, generationId, "shards");
    mkdirSync(shardsDir, { recursive: true });
    for (const [key, bucket] of shards) {
      const payload = JSON.stringify({
        attribute: bucket.attribute,
        value: bucket.value,
        paths: [...bucket.paths].sort(),
      });
      writeFileSync(join(shardsDir, `${key}.json`), payload, "utf8");
    }

    // Publish by a single atomic rename (§B.2, §4): the new generation is
    // fully written before `CURRENT` ever points at it, and the pointer
    // itself is written to a temp file first and renamed on top of
    // `CURRENT` — never edited in place — so a reader can only ever see the
    // whole old value or the whole new one.
    const tmpPointer = join(this.root, `.current.tmp-${freshId()}`);
    writeFileSync(tmpPointer, generationId, "utf8");
    renameSync(tmpPointer, join(this.root, CURRENT_FILE));

    sweepStrayEntries(this.root, generationId);
  }

  /**
   * Answers a predicate against whatever generation `CURRENT` names right
   * now. `attributes` predicates intersect one posting-list read per named
   * string- or number-valued key; a `spine` predicate has no evaluation
   * path in this build (see `desks.ts`) and is refused rather than
   * silently answered with nothing.
   */
  query(predicate: Predicate): string[] {
    if (predicate.kind !== "attributes") {
      throw new Error(
        `AttrIndex.query: a "${predicate.kind}" predicate is not evaluable by this index — ` +
          'only "attributes" predicates are',
      );
    }
    const currentFile = join(this.root, CURRENT_FILE);
    if (!existsSync(currentFile)) return [];
    const generationId = readFileSync(currentFile, "utf8").trim();
    const shardsDir = join(this.root, GENERATIONS_DIR, generationId, "shards");

    let acc: Set<string> | undefined;
    for (const [attribute, rawValue] of Object.entries(predicate.expr)) {
      if (typeof rawValue !== "string" && typeof rawValue !== "number") continue;
      const shardFile = join(shardsDir, `${shardKey(attribute, String(rawValue))}.json`);
      let paths: string[] = [];
      if (existsSync(shardFile)) {
        try {
          const parsed: unknown = JSON.parse(readFileSync(shardFile, "utf8"));
          const rawPaths = (parsed as { paths?: unknown } | null)?.paths;
          if (Array.isArray(rawPaths)) {
            paths = rawPaths.filter((p): p is string => typeof p === "string");
          }
        } catch {
          paths = []; // an unreadable shard contributes nothing, never a throw
        }
      }
      const asSet = new Set(paths);
      acc = acc === undefined ? asSet : new Set([...acc].filter((p) => asSet.has(p)));
    }
    return acc === undefined ? [] : [...acc];
  }
}
