/**
 * `@soverain/renown-index` — the package's entire public surface, flat.
 *
 * Contract: specs/contracts/m2-interfaces.rn §0 ("both packages re-export their
 * entire public surface flat from `src/index.ts`") and §2.1–§2.4, which
 * enumerate exactly what follows, plus §4.2's error vocabulary (`RxCode`,
 * `RxIssue`, `RenownIndexError`) that every outcome type above carries.
 * Guarded by [ADR-0006]. Extended under specs/contracts/r1-interfaces.rn §0.5
 * [ADR-0007] — written this wave only by the export task — to add every
 * §1–§3.4 renown-index name: the §3.4 indexer seam types, `astDocument` +
 * `Ast*` types (§2.2, `./ast.js`), `adoptScan`/`adoptRewrite` + `Adopt*` types
 * (§2.3, `./adopt.js`), `compileWithMap` + `LineMap`/`CompileOutcome` (§2.4,
 * `./compile.js`), and `exportDataset` + `Export*` types (§2.5, `./export.js`).
 * The re-exports are named rather than star-form so that "nothing else" is
 * checkable by reading this file: adding an export to a module cannot silently
 * widen the package surface.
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
// §3.4 [ADR-0007]: the resolver seam types (structurally identical to
// renown-profiles-code's `hostParserFor` return shape; neither package imports
// the other).

export type { IndexReport, IndexOutcome, DocumentParser, DocumentParserResolver, IndexCorpusOptions } from "./indexer.js";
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
  FamilyOccurrenceHit,
  FamilyQueryEnvelope,
  FamilyQueryOutcome,
} from "./query.js";
export {
  parseSelector,
  queryFamily,
  queryWritten,
  queryScope,
  inspectOccurrence,
  inspectReverse,
} from "./query.js";

// ─── §2.2 ast.ts — the canonical occurrence graph, `renown-ast/1` [ADR-0007] ──

export type {
  AstSpan,
  AstSequenceRow,
  AstOccurrenceRow,
  AstDeclarationsUsed,
  AstEnvelope,
  AstOutcome,
} from "./ast.js";
export { astDocument } from "./ast.js";

// ─── §2.3 adopt.ts — the collision report, `renown-adopt/1` [ADR-0007] ───────

export type { AdoptCollision, AdoptFileReport } from "./adopt.js";
export { adoptScan, adoptRewrite } from "./adopt.js";

// ─── §2.4 compile.ts — strip + source map, `renown-linemap/1`/`renown-compile/1` [ADR-0007] ──

export type { LineMap, CompileOutcome } from "./compile.js";
export { compileWithMap } from "./compile.js";

// ─── §2.5 export.ts — the dataset exporter, `renown-dataset/1`/`renown-export/1` [ADR-0007] ──

export type { ExportOptions, ExportCounts, ExportReport, ExportOutcome } from "./export.js";
export { exportDataset } from "./export.js";

export { indexDocumentInputs } from "./indexer.js";
export type { DocumentIndexInput } from "./indexer.js";
