/**
 * `@soverain/renown-index` — the package's entire public surface, flat.
 *
 * Contract: specs/contracts/m2-interfaces.md §0 ("both packages re-export their
 * entire public surface flat from `src/index.ts`") and §2.1–§2.4, which
 * enumerate exactly what follows, plus §4.2's error vocabulary (`RxCode`,
 * `RxIssue`, `RenownIndexError`) that every outcome type above carries.
 * Guarded by [ADR-0006]. The re-exports are named rather than star-form so that
 * "nothing else" is checkable by reading this file: adding an export to a module
 * cannot silently widen the package surface.
 *
 * `src/cli.ts` is deliberately absent (§2.5): the unified `renown` front door is
 * a bin, not API, and it is the only module in the package that reads argv or
 * the environment. No deep imports by any consumer, ever (§0).
 */

// ─── §4.2 errors.ts — the RX code vocabulary ─────────────────────────────────

export type { RxCode, RxIssue } from "./errors.js";
export { RenownIndexError } from "./errors.js";

// ─── §2.1 schema.ts — index database schema v1 and its opener ────────────────

export type { IndexHandle, OpenIndexOptions } from "./schema.js";
export { INDEX_SCHEMA_VERSION, INDEX_MIGRATIONS, openIndex } from "./schema.js";

// ─── §2.2 registry.ts — declarations, conjunctive merge, RN006 ───────────────

export type {
  ScaleType,
  DimensionDomain,
  DimensionDeclaration,
  TagDeclaration,
  RegistryLayer,
  RegistryEnvironment,
  RegistryOutcome,
  EnvironmentOutcome,
} from "./registry.js";
export {
  parseRegistryFile,
  mergeRegistryLayers,
  loadRegistryEnvironment,
  environmentDigest,
  checkDeclarations,
  EMPTY_ENVIRONMENT,
} from "./registry.js";

// ─── §2.3 indexer.ts — corpus walk + incremental reindex ─────────────────────

export type { IndexReport, IndexOutcome } from "./indexer.js";
export { indexCorpus } from "./indexer.js";

// ─── §2.4 query.ts — three query kinds × three selectors ─────────────────────

export type {
  SelectorMode,
  NameSelector,
  DimensionSelector,
  Selector,
  SelectorOutcome,
  SpanOut,
  OccurrenceHit,
  Coverage,
  WrittenMatch,
  ScopeContribution,
  ScopeMatch,
  RagTreeOut,
  QueryOptions,
  QueryOutcome,
} from "./query.js";
export {
  parseSelector,
  queryWritten,
  queryScope,
  inspectOccurrence,
  inspectReverse,
} from "./query.js";
