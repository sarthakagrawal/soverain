/**
 * `@soverain/renown-embed` — the package's entire public surface, flat.
 *
 * Contract: specs/contracts/r2-interfaces.md §0.5 — written only by the
 * similar task (§4.3), `[ADR-0008]`. Re-exports the §4 surface flat plus
 * `runCli` (r1-interfaces §2.1.2: the future-verb dispatch seam every R2 verb
 * arrives through — `renown-index/src/cli.ts` loads `@soverain/renown-embed`
 * and calls `runCli(argv, env)` for the `similar` verb).
 *
 * Named rather than star-form re-exports, matching every other package's
 * `index.ts` in this program (m1-interfaces §1.8, m2-interfaces §0): adding a
 * module export cannot silently widen the package surface.
 *
 * `src/cli.ts` does not exist in this package — `similar.ts`'s `runCli` is
 * both the library entry point and the CLI, since `@soverain/renown-embed`
 * has exactly one verb (§4.3.7: `similar` never appears inside algebra
 * expressions, and there is no other command surface to keep separate from
 * it).
 */

// ─── §4.1 manifest.ts — the `renown-embed/1` manifest + the reference embedder ──

export type {
  RECode,
  REIssue,
  WeightMode,
  EmbedModel,
  EmbedManifest,
  ManifestOutcome,
  InheritedPairRow,
  WeightedAtom,
  EmbeddingProvider,
} from "./manifest.js";
export {
  RenownEmbedError,
  CHAR_NGRAM_MODEL_ID,
  charNgramVector,
  cosine,
  providerFor,
  parseManifest,
  validateManifestAgainstEnvironment,
  bagWeights,
} from "./manifest.js";

// ─── §4.2 cache.ts — the content-addressed embedding cache ─────────────────

export type { EmbeddingChannel, SequenceVectorKey, StoredVector, EmbeddingCache } from "./cache.js";
export { openEmbeddingCache } from "./cache.js";

// ─── §4.3 similar.ts — `renown similar` (the verb-router seam) ─────────────

export { runCli } from "./similar.js";
