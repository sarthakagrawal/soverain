/**
 * Red-phase suite for packages/renown-embed/src/cache.ts — the
 * content-addressed embedding cache.
 * Contract: specs/contracts/r2-interfaces.rn §4.2 (sqlite via soverain-sqlite
 * at .renown/cache/embeddings/<adapter-name>.db, user_version 1, SQ004 fails
 * closed as RE004; adapter_version = "<model.id>/<model.version>/<dim>" —
 * stale rows inert, never deleted; atom vectors keyed by exact spelling
 * (G13); sequence vectors keyed (adapter-version, seq_hash, decl_hash,
 * channel) so a registry edit invalidates exactly the affected sequences;
 * BLOBs are little-endian float64, length 8·dim; retrieval is pure-TS brute
 * force). SequenceVectorKey rows carry { adapterVersion, seqHash, declHash,
 * channel, sequenceId } mirroring the pinned columns.
 *
 * Single subtask: 9 tests must pass.
 */
import { describe, test, expect } from "bun:test";
import { createHash } from "node:crypto";
import { existsSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { openDatabase } from "@soverain/soverain-sqlite";
import * as M from "../src/cache.ts";

const ADAPTER_VERSION = "soverain-char-ngram/1/256";
const sha256 = (text: string): string => createHash("sha256").update(text, "utf8").digest("hex");

function vector(seed: number, dim = 256): Float64Array {
  const v = new Float64Array(dim);
  v[seed % dim] = 1;
  v[(seed * 7) % dim] = -0.5;
  return v;
}

function freshRoot(): string {
  return mkdtempSync(join(tmpdir(), "re-cache-"));
}

const key = (seqHash: string, declHash: string, channel: "bag" | "prose", sequenceId = "doc.rn#b0-10") =>
  ({ adapterVersion: ADAPTER_VERSION, seqHash, declHash, channel, sequenceId }) as never;

describe("layout and versioning (§4.2, §0.3)", () => {
  test("openEmbeddingCache creates .renown/cache/embeddings/<name>.db with user_version 1", () => {
    const root = freshRoot();
    const cache = M.openEmbeddingCache(root, "char-ngram");
    const path = join(root, ".renown", "cache", "embeddings", "char-ngram.db");
    expect(cache.path).toBe(path);
    expect(existsSync(path)).toBe(true);
    cache.atomVector(ADAPTER_VERSION, "wink", () => vector(1));
    cache.close();
    const db = openDatabase(path, { readonly: true });
    expect(db.userVersion()).toBe(1);
    const tables = db
      .prepare("SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name")
      .all()
      .map((r) => String(r["name"]));
    expect(tables).toContain("atom_vectors");
    expect(tables).toContain("sequence_vectors");
    db.close();
  });

  test("a cache written by newer code fails closed: RE004 wrapping SQ004", () => {
    const root = freshRoot();
    const cache = M.openEmbeddingCache(root, "char-ngram");
    const path = cache.path;
    cache.close();
    const db = openDatabase(path);
    db.exec("PRAGMA user_version = 99");
    db.close();
    let thrown: unknown = null;
    try {
      M.openEmbeddingCache(root, "char-ngram");
    } catch (error) {
      thrown = error;
    }
    expect(thrown).not.toBeNull();
    expect((thrown as { code?: string }).code).toBe("RE004");
  });
});

describe("atom vectors (§4.2.2 — the exact spelling, G13)", () => {
  test("atomVector computes once and serves from the cache thereafter", () => {
    const cache = M.openEmbeddingCache(freshRoot(), "char-ngram");
    let computes = 0;
    const compute = () => {
      computes += 1;
      return vector(3);
    };
    const first = cache.atomVector(ADAPTER_VERSION, "buyers_regret", compute);
    const second = cache.atomVector(ADAPTER_VERSION, "buyers_regret", compute);
    expect(computes).toBe(1);
    expect(Buffer.from(second.buffer).equals(Buffer.from(first.buffer))).toBe(true);
    // Different spellings are different atoms — no normalization ever.
    cache.atomVector(ADAPTER_VERSION, "buyers-regret", compute);
    expect(computes).toBe(2);
    cache.close();
  });

  test("a model bump changes the key; stale rows stay inert, never deleted (§2.3 reproducibility)", () => {
    const root = freshRoot();
    const cache = M.openEmbeddingCache(root, "char-ngram");
    let computes = 0;
    cache.atomVector(ADAPTER_VERSION, "wink", () => {
      computes += 1;
      return vector(5);
    });
    cache.atomVector("soverain-char-ngram/2/256", "wink", () => {
      computes += 1;
      return vector(6);
    });
    expect(computes).toBe(2);
    cache.close();
    const db = openDatabase(join(root, ".renown", "cache", "embeddings", "char-ngram.db"), { readonly: true });
    const rows = db.prepare("SELECT adapter_version FROM atom_vectors WHERE atom = ? ORDER BY adapter_version").all("wink");
    expect(rows.map((r) => String(r["adapter_version"]))).toEqual(["soverain-char-ngram/1/256", "soverain-char-ngram/2/256"]);
    db.close();
  });

  test("the cache is durable: a reopened cache still serves without recomputing", () => {
    const root = freshRoot();
    const first = M.openEmbeddingCache(root, "char-ngram");
    const stored = first.atomVector(ADAPTER_VERSION, "wink", () => vector(7));
    first.close();
    const second = M.openEmbeddingCache(root, "char-ngram");
    const served = second.atomVector(ADAPTER_VERSION, "wink", () => {
      throw new Error("must not recompute a cached vector");
    });
    expect(Buffer.from(served.buffer).equals(Buffer.from(stored.buffer))).toBe(true);
    second.close();
  });
});

describe("sequence vectors (§4.2.3 — the four-part key)", () => {
  test("the (adapter, seq_hash, decl_hash, channel) tuple keys the row; channels are distinct", () => {
    const cache = M.openEmbeddingCache(freshRoot(), "char-ngram");
    const seqHash = sha256(JSON.stringify(["deadpan", "posh"]));
    const declHash = sha256(JSON.stringify({ weights: { default: "presence" }, intervals: "exclude", sets: "exclude" }));
    let computes = 0;
    const compute = () => {
      computes += 1;
      return vector(computes);
    };
    cache.sequenceVector(key(seqHash, declHash, "bag"), compute);
    cache.sequenceVector(key(seqHash, declHash, "bag"), compute);
    expect(computes).toBe(1);
    cache.sequenceVector(key(seqHash, declHash, "prose"), compute);
    expect(computes).toBe(2);
    cache.close();
  });

  test("a declaration-hash change invalidates exactly the affected key", () => {
    const cache = M.openEmbeddingCache(freshRoot(), "char-ngram");
    const seqHash = sha256(JSON.stringify(["confidence[0.7]", "deadpan"]));
    // decl_hash per §4.2.3: manifest ω-block plus the sorted declared-tag
    // tuples whose names occur in the sequence's multiset.
    const before = sha256(
      JSON.stringify({ weights: { default: "presence" }, intervals: "exclude", sets: "exclude" }) +
        JSON.stringify([["confidence", "confidence", "probability", "unit"]]),
    );
    const after = sha256(
      JSON.stringify({ weights: { default: "presence" }, intervals: "exclude", sets: "exclude" }) +
        JSON.stringify([["confidence", "confidence", "probability", "percent"]]),
    );
    let computes = 0;
    const compute = () => {
      computes += 1;
      return vector(computes + 10);
    };
    cache.sequenceVector(key(seqHash, before, "bag"), compute);
    cache.sequenceVector(key(seqHash, before, "bag"), compute);
    expect(computes).toBe(1);
    cache.sequenceVector(key(seqHash, after, "bag"), compute);
    expect(computes).toBe(2);
    // The unrelated-sequence key (identical decl inputs) still hits.
    cache.sequenceVector(key(seqHash, before, "bag"), compute);
    expect(computes).toBe(2);
    cache.close();
  });

  test("allSequenceVectors lists exactly one adapter-version + channel, ready for brute-force cosine", () => {
    const cache = M.openEmbeddingCache(freshRoot(), "char-ngram");
    const declHash = sha256("decl");
    cache.sequenceVector(key(sha256("s1"), declHash, "bag", "a.rn#b0-5"), () => vector(21));
    cache.sequenceVector(key(sha256("s2"), declHash, "bag", "a.rn#b7-12"), () => vector(22));
    cache.sequenceVector(key(sha256("s1"), declHash, "prose", "a.rn#b0-5"), () => vector(23));
    cache.sequenceVector(key(sha256("s3"), "old-decl-hash", "bag", "b.rn#b0-5"), () => vector(24));
    const bag = cache.allSequenceVectors(ADAPTER_VERSION, "bag");
    expect(bag.length).toBe(3);
    const prose = cache.allSequenceVectors(ADAPTER_VERSION, "prose");
    expect(prose.length).toBe(1);
    const other = cache.allSequenceVectors("soverain-char-ngram/2/256", "bag");
    expect(other.length).toBe(0);
    const ids = bag.map((v) => (v as { sequenceId: string }).sequenceId).sort();
    expect(ids).toEqual(["a.rn#b0-5", "a.rn#b7-12", "b.rn#b0-5"]);
    cache.close();
  });
});

describe("BLOB determinism (§4.2.4, §7.1)", () => {
  test("stored BLOBs are little-endian float64 bytes of length 8·dim, round-tripped exactly", () => {
    const root = freshRoot();
    const cache = M.openEmbeddingCache(root, "char-ngram");
    const original = vector(31);
    cache.atomVector(ADAPTER_VERSION, "blob-check", () => original);
    const served = cache.atomVector(ADAPTER_VERSION, "blob-check", () => {
      throw new Error("must serve from the store");
    });
    expect(served.length).toBe(256);
    expect(Buffer.from(served.buffer).equals(Buffer.from(original.buffer))).toBe(true);
    cache.close();
    const db = openDatabase(join(root, ".renown", "cache", "embeddings", "char-ngram.db"), { readonly: true });
    const row = db.prepare("SELECT vec FROM atom_vectors WHERE atom = ?").get("blob-check");
    expect(row).toBeDefined();
    const blob = row!["vec"] as Uint8Array;
    expect(blob.byteLength).toBe(8 * 256);
    const explicit = Buffer.alloc(8 * 256);
    for (let i = 0; i < 256; i++) explicit.writeDoubleLE(original[i]!, i * 8);
    expect(Buffer.from(blob).equals(explicit)).toBe(true);
    db.close();
  });
});
