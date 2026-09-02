/** {<This file is the flat named public `@soverain/renown-identity` surface. It retains r2 §0.5, §2.6, and §2.8 and exposes Lineage as the authoritative history seam with GitHistory as a compatibility adapter. ^contract ^surface ^lineage>} */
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
export type { Lineage, LineageVersion } from "./binding.js";
export { RenownIdentityError, createBindingResolver, lineageAsGitHistory, systemGitHistory, systemLineage } from "./binding.js";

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

// {<The §2.8 drift vocabulary remains byte-identical to its frozen conformance fixture. ^invariant ^fixture>}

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
