/**
 * `@soverain/renown-core` — the package's entire public surface, flat.
 *
 * Contract: specs/contracts/m1-interfaces.rn §1.8 — "everything declared in
 * §1.1–§1.6 above, flat, nothing else", guarded by [ADR-0005]. The re-exports
 * below are named rather than star-form precisely so that "nothing else" is
 * checkable by reading this file: adding a module export does not silently
 * widen the package surface.
 *
 * `src/cli.ts` is deliberately absent (§1.7): the dev CLI is a bin, not API,
 * and it is the only module in the package that performs IO.
 *
 * No deep imports by any consumer, ever (§0).
 */

// ─── §1.1 types.ts — identities, modifiers, graph records, diagnostics ───────

export type {
  SequenceId,
  RagId,
  RagName,
  RagLexeme,
  DocumentId,
  CanonicalDecimal,
  Sequence,
  Rag,
  ScalarModifier,
  IntervalModifier,
  SetModifier,
  Modifier,
  ParsedRagLexeme,
  RegionKind,
  SourceSpan,
  SequenceRecord,
  RenownGraph,
  RnCode,
  RenownDiagnostic,
} from "./types.js";
export {
  ragNamePattern,
  parseRagLexeme,
  canonicalDecimal,
  compareDecimal,
  sequenceId,
  ragId,
  ragName,
  ragLexeme,
  sequence,
  rag,
  ragNameForVersion,
} from "./types.js";

export type { NameCodeReader, RagNameScan } from "./name.js";
export {
  isAsciiDigitCode,
  isAsciiLowerCode,
  isAsciiUpperCode,
  isRagNameLetterCode,
  isRagNameRunCode,
  scanRagName,
  scanRagNameText,
  isRagNameForVersion,
  ragNamePrefixEnd,
} from "./name.js";

export type { BaseFamilyKey } from "./family.js";
export { BASE_FAMILY_ALGORITHM, baseAsciiV1 } from "./family.js";

// ─── ADR-0021 bridge — document grammar negotiation ─────────────────────────

export type { RenownGrammarVersion, RenownVersionInspection } from "./version.js";
export {
  RENOWN_1_1_DIRECTIVE,
  RENOWN_SUPPORTED_GRAMMAR_VERSIONS,
  inspectRenownGrammarVersion,
  eraseRenownGrammarDirective,
  unsupportedRenownGrammarDiagnostic,
} from "./version.js";

// ─── §1.2 tokens.ts — host profiles and partition ────────────────────────────

export type { HostProfileName, HostRegion, PartitionOutcome, HostProfile } from "./tokens.js";
export { markdownProfile, textProfile, profileForPath } from "./tokens.js";

// ─── §1.3 parse.ts — parser → 3-tuple forest ─────────────────────────────────

export type { ParseOptions, ParseOutcome } from "./parse.js";
export { parseDocument } from "./parse.js";

// ─── §1.4 graph.ts — multisets, meta-trees, invariants ───────────────────────

export type { WrittenPair, InheritedPair, RagTree, GraphInvariant, GraphViolation } from "./graph.js";
export { writtenTags, fullTags, metaTree, occurrenceLexeme, validateGraph } from "./graph.js";

// ─── §1.5 canonical.ts — exact-mode canonicalization ─────────────────────────

export { canonicalizeModifier, exactEquals, exactKey } from "./canonical.js";

// ─── §1.6 strip.ts — compilation ─────────────────────────────────────────────

export type { StripOutcome } from "./strip.js";
export { stripDocument } from "./strip.js";
