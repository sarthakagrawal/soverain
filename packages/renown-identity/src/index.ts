/**
 * `@soverain/renown-identity` — the package's entire public surface, flat.
 *
 * Contract: specs/contracts/r2-interfaces.rn §0.5 (this file is written
 * **only** by the expand task — the stream's last package task — `[ADR-0008]`),
 * §2.6 (`runCli` is the r1 §2.1.2 seam the router and this package's own
 * `src/cli.ts` both reach lazily), §2.8 (`DRIFT_VOCABULARY`/
 * `DRIFT_VOCABULARY_VERSION`, one `renown/registry@2` layer mirrored
 * byte-for-byte from the frozen fixture
 * `conformance/fixtures/renown-identity/drift-vocabulary.json`).
 */
import type { RegistryLayer } from "@soverain/renown-index";
import type { CanonicalDecimal } from "@soverain/renown-core";

export type {
  BindsJudgment,
  CardFinding,
  CardFindingKind,
  CardOutcome,
  DefinitionVersion,
  DriftAnnotation,
  EditKind,
  EntityCard,
  IdentityClass,
  LockClass,
  LockFile,
  LockHandleEntry,
  LockOutcome,
  MergeJudgment,
  SameAsJudgment,
  SplitJudgment,
} from "./cards.js";
export { computeLock, encodeLock, parseLock, readCard, readLockFile, scaffoldCardSource, writeLockFile } from "./cards.js";

export type { GitCommit, GitHistory, HandleOccurrence, LockFile as BindingLockFile, RiCode } from "./binding.js";
export { RenownIdentityError, createBindingResolver, systemGitHistory } from "./binding.js";

export type { LintOptions, LintReport } from "./edits.js";
export { lintIdentity } from "./edits.js";

export type { JudgeProvider, JudgeRequest, JudgeRequestContext, JudgeRequestKind, JudgeValidationOutcome } from "./judge.js";
export { canonicalRequestKey, claudeCliProvider, recordedFixtureProvider, validateJudgeOutput } from "./judge.js";

export { runCli } from "./cli.js";

export type {
  BindingRevision,
  DefinitionRevision as FamilyDefinitionRevision,
  FamilyBindingId,
  FamilyForm,
  FamilyFormId,
  FamilyMaterializationOptions,
  FamilyMaterializationOutcome,
  IndexedFamilyMaterializationReport,
  FamilySense,
  FamilySenseId,
  FamilySenseResolver,
  LexemeFamilyCard,
  ResolveFamilyOptions,
  SenseBinding,
  SenseCandidate,
} from "./family.js";
export {
  appendFamilySense,
  appendSenseDefinition,
  encodeFamilyCard,
  familyNeedsMaterialization,
  materializeFamilyCard,
  materializeIndexedFamilies,
  parseFamilyCard,
  recordResolvedBinding,
  resolveFamilySenses,
  virtualFamily,
} from "./family.js";

// ─── §2.8 the drift vocabulary, mirrored byte-for-byte from the frozen
// fixture `conformance/fixtures/renown-identity/drift-vocabulary.json` ───────

export const DRIFT_VOCABULARY_VERSION = "renown-drift-vocabulary@1";

export const DRIFT_VOCABULARY: RegistryLayer = {
  dimensions: [
    {
      name: "drift-likelihood",
      scale: "probability",
      encoding: "unit",
      integersOnly: false,
      domain: { lo: "0" as CanonicalDecimal, hi: "1" as CanonicalDecimal, loClosed: true, hiClosed: true },
      pool: "none",
    },
    {
      name: "binds-likelihood",
      scale: "probability",
      encoding: "unit",
      integersOnly: false,
      domain: { lo: "0" as CanonicalDecimal, hi: "1" as CanonicalDecimal, loClosed: true, hiClosed: true },
      pool: "none",
    },
    {
      name: "same-as-likelihood",
      scale: "probability",
      encoding: "unit",
      integersOnly: false,
      domain: { lo: "0" as CanonicalDecimal, hi: "1" as CanonicalDecimal, loClosed: true, hiClosed: true },
      pool: "none",
    },
  ],
  tags: [
    { name: "scope-narrowed" as never, dimension: "drift-likelihood", required: true, modifierKinds: ["scalar"] },
    { name: "scope-widened" as never, dimension: "drift-likelihood", required: true, modifierKinds: ["scalar"] },
    { name: "referent-split" as never, dimension: "drift-likelihood", required: true, modifierKinds: ["scalar"] },
    { name: "referent-merged" as never, dimension: "drift-likelihood", required: true, modifierKinds: ["scalar"] },
    { name: "renamed" as never, dimension: "drift-likelihood", required: true, modifierKinds: ["scalar"] },
    { name: "attribute-changed" as never, dimension: "drift-likelihood", required: true, modifierKinds: ["scalar"] },
    { name: "binds" as never, dimension: "binds-likelihood", required: true, modifierKinds: ["scalar"] },
    { name: "same-as" as never, dimension: "same-as-likelihood", required: true, modifierKinds: ["scalar"] },
  ],
  entities: [],
  propositions: [],
  adapters: [],
  poolPolicies: [],
};
