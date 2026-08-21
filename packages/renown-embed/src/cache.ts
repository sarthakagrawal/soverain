/**
 * `@soverain/renown-embed` — `src/cache.ts`: the content-addressed embedding
 * cache.
 *
 * Contract: specs/contracts/r2-interfaces.rn §4.2 (pinned DDL + key
 * derivations + BLOB encoding), §0.3 (`.renown/cache/embeddings/<adapter-name>.db`
 * row: ephemeral, regenerable, embed-owned), §5 (RE004 wraps soverain-sqlite's
 * SQ004 fail-closed). m2-interfaces §1 (the soverain-sqlite seam, migration
 * discipline).
 *
 * `adapter_version` = `"<model.id>/<model.version>/<dim>"` is caller-supplied
 * on every call — a model bump changes the key, and rows under the old key
 * stay in the table forever (extensions §2.3 reproducibility): this module
 * never deletes a row. Atom vectors key on `(adapter_version, atom)` — the
 * exact spelling, never normalized (G13). Sequence vectors key on
 * `(adapter_version, seq_hash, decl_hash, channel)`, so a registry edit that
 * changes `decl_hash` invalidates exactly the affected sequences and nothing
 * else. Both `*Vector` methods are compute-once: a cache hit never calls
 * `compute`.
 *
 * BLOBs are the vector's bytes, little-endian float64, length `8 * dim`
 * (§4.2.4) — encoded/decoded by hand here rather than via `Buffer.from(...buffer)`
 * so the byte layout is pinned regardless of host endianness.
 *
 * IO happens only inside `openEmbeddingCache`, and only through
 * soverain-sqlite. Retrieval (`allSequenceVectors`) is a plain row scan —
 * cosine ranking itself is the caller's job (§4.3), pure-TS brute force
 * (sqlite-vec declined, ADR-0003 §2).
 */
import { join } from "node:path";
import {
  migrate,
  openDatabase,
  SqliteError,
  type Migration,
} from "@soverain/soverain-sqlite";

import { RenownEmbedError } from "./manifest.js";

// ─── §4.2 surface ──────────────────────────────────────────────────────────

export type EmbeddingChannel = "bag" | "prose";

/** §4.2.3: the four-part sequence-vector key, plus the row's `sequence_id`. */
export interface SequenceVectorKey {
  readonly adapterVersion: string;
  readonly seqHash: string;
  readonly declHash: string;
  readonly channel: EmbeddingChannel;
  readonly sequenceId: string;
}

/** One row surfaced by `allSequenceVectors`, ready for brute-force cosine. */
export interface StoredVector {
  readonly sequenceId: string;
  readonly vec: Float64Array;
}

export interface EmbeddingCache {
  readonly path: string;
  atomVector(adapterVersion: string, atom: string, compute: () => Float64Array): Float64Array;
  sequenceVector(key: SequenceVectorKey, compute: () => Float64Array): Float64Array;
  allSequenceVectors(adapterVersion: string, channel: EmbeddingChannel): readonly StoredVector[];
  close(): void;
}

// ─── §4.2 pinned DDL ─────────────────────────────────────────────────────────

const CACHE_SCHEMA_VERSION = 1;

const MIGRATION_1: readonly string[] = [
  `CREATE TABLE atom_vectors (
  adapter_version TEXT NOT NULL, atom TEXT NOT NULL, vec BLOB NOT NULL,
  PRIMARY KEY (adapter_version, atom))`,
  `CREATE TABLE sequence_vectors (
  adapter_version TEXT NOT NULL, seq_hash TEXT NOT NULL, decl_hash TEXT NOT NULL,
  channel TEXT NOT NULL CHECK (channel IN ('bag','prose')), sequence_id TEXT NOT NULL,
  vec BLOB NOT NULL,
  PRIMARY KEY (adapter_version, seq_hash, decl_hash, channel))`,
];

const CACHE_MIGRATIONS: readonly Migration[] = [
  { version: CACHE_SCHEMA_VERSION, statements: MIGRATION_1 },
];

// ─── §4.2.4 BLOB encoding — little-endian float64, length 8·dim ─────────────

function encodeVector(vec: Float64Array): Uint8Array {
  const buf = Buffer.alloc(vec.length * 8);
  for (let i = 0; i < vec.length; i += 1) buf.writeDoubleLE(vec[i]!, i * 8);
  return buf;
}

function decodeVector(blob: Uint8Array): Float64Array {
  const buf = Buffer.from(blob.buffer, blob.byteOffset, blob.byteLength);
  const dim = blob.byteLength / 8;
  const vec = new Float64Array(dim);
  for (let i = 0; i < dim; i += 1) vec[i] = buf.readDoubleLE(i * 8);
  return vec;
}

// ─── §4.2 openEmbeddingCache ─────────────────────────────────────────────────

/**
 * §4.2/§0.3: opens (creating on first use) `<corpusRoot>/.renown/cache/embeddings/<adapterName>.db`,
 * migrating it to `user_version` 1. A database at a `user_version` this build
 * has never seen is soverain-sqlite's SQ004; this wraps it as RE004 and
 * closes the handle on the way out so a caller who catches RE004 never leaks it.
 */
export function openEmbeddingCache(corpusRoot: string, adapterName: string): EmbeddingCache {
  const path = join(corpusRoot, ".renown", "cache", "embeddings", `${adapterName}.db`);
  const db = openDatabase(path, { create: true });

  try {
    migrate(db, CACHE_MIGRATIONS);
  } catch (error) {
    db.close();
    if (error instanceof SqliteError && error.code === "SQ004") {
      throw new RenownEmbedError(
        "RE004",
        `embedding cache at ${path} was written by newer code (this build reads schema version ${CACHE_SCHEMA_VERSION})`,
        { cause: error },
      );
    }
    throw error;
  }

  return {
    path,

    atomVector(adapterVersion, atom, compute) {
      const row = db
        .prepare("SELECT vec FROM atom_vectors WHERE adapter_version = ? AND atom = ?")
        .get(adapterVersion, atom);
      if (row !== undefined) return decodeVector(row["vec"] as Uint8Array);

      const vec = compute();
      db.prepare("INSERT INTO atom_vectors (adapter_version, atom, vec) VALUES (?, ?, ?)").run(
        adapterVersion,
        atom,
        encodeVector(vec),
      );
      return vec;
    },

    sequenceVector(key, compute) {
      const row = db
        .prepare(
          "SELECT vec FROM sequence_vectors WHERE adapter_version = ? AND seq_hash = ? AND decl_hash = ? AND channel = ?",
        )
        .get(key.adapterVersion, key.seqHash, key.declHash, key.channel);
      if (row !== undefined) return decodeVector(row["vec"] as Uint8Array);

      const vec = compute();
      db.prepare(
        "INSERT INTO sequence_vectors (adapter_version, seq_hash, decl_hash, channel, sequence_id, vec) VALUES (?, ?, ?, ?, ?, ?)",
      ).run(key.adapterVersion, key.seqHash, key.declHash, key.channel, key.sequenceId, encodeVector(vec));
      return vec;
    },

    allSequenceVectors(adapterVersion, channel) {
      const rows = db
        .prepare("SELECT sequence_id, vec FROM sequence_vectors WHERE adapter_version = ? AND channel = ?")
        .all(adapterVersion, channel);
      return rows.map((row) => ({
        sequenceId: String(row["sequence_id"]),
        vec: decodeVector(row["vec"] as Uint8Array),
      }));
    },

    close(): void {
      db.close();
    },
  };
}
