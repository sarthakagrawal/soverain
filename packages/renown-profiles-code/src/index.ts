/**
 * `@soverain/renown-profiles-code` — the package's entire public surface,
 * flat.
 *
 * Contract: specs/contracts/r1-interfaces.md §3.3 — "re-exported flat from
 * `src/index.ts`" (named exports, never star, `[ADR-0007]`, the §0.5 single
 * writer). Everything here is sourced from `resolve.ts`, which is where the
 * dispatch surface and the re-exports of `host.ts`/`ts-js.ts`/`python.ts`'s
 * pieces converge.
 *
 * No deep imports by any consumer, ever.
 */

export type {
  CodeProfile,
  CodeProfileName,
  DocumentParser,
  ProseBlock,
  ProseLine,
  RpCode,
  ScanOutcome,
} from "./resolve.js";
export {
  RenownProfilesError,
  codeProfileByName,
  hostParserFor,
  parseHostDocument,
  profileForPathExtended,
  pythonProfile,
  stripHostDocument,
  tsJsProfile,
} from "./resolve.js";
