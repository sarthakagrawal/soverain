/** {<This file is the flat public `@soverain/writ-core` surface. Named exports preserve the m4 compatibility boundary and add the V Shelf, workspace, record, bridge, export, and lineage surfaces. Internal helpers stop here; consumers never deep-import. Desks never grant, and this package never imports Harkness. ^contract ^surface ^no-grants>} */

// {<m4 §1 retains the GitRunner compatibility seam. ^surface ^compatibility>}

export type {
  WrCode,
  WrIssue,
  GitInvocation,
  GitResult,
  GitRunner,
  Library,
  LibraryOutcome,
  LibraryState,
} from "./git.js";
export { WritError, systemGitRunner, openLibrary, initLibrary, libraryState } from "./git.js";

// {<m4 §2 retains track rules and structured messages. ^surface ^compatibility>}

export type {
  TrackRule,
  TrackRulesOutcome,
  TrackPlan,
  TrackPlanOutcome,
  CommitOutcome,
  WritMessage,
} from "./track.js";
export { parseTrackRules, planTracking, applyTracking, renderMessage, parseMessage } from "./track.js";

// {<m4 §3 retains Book-backed desk definitions and deterministic snapshots. ^surface ^compatibility>}

export type { DeskDefinition, DeskInput, DeskMember, DeskSnapshot, SnapshotOutcome } from "./desk.js";
export { desk, deskDefinitionDigest, snapshotDesk, snapshotDeskAt, fileAtom } from "./desk.js";

// {<m4 §4 retains the desk store and generated module. ^surface ^compatibility>}

export type { DeskStore, DeskStoreEntry, DeskStoreOutcome } from "./codegen.js";
export {
  DESK_STORE_PATH,
  DESKS_MODULE_PATH,
  readDeskStore,
  writeDeskStore,
  upsertDesk,
  generateDesksModule,
} from "./codegen.js";

// {<m4 §5 retains the cross-repository Git bridge. ^surface ^compatibility>}

export type {
  RepoTarget,
  PlannedRepo,
  CrossRepoPlan,
  PlanOutcome,
  RepoResult,
  ApplyReport,
  ApplyOutcome,
} from "./cross-repo.js";
export { planDeskCommit, applyDeskCommit } from "./cross-repo.js";

// {<ADR-0020 retains generic content, staging, history, and exact-path commits. ^surface ^compatibility>}

export type { BlobTextOutcome, StagedEntry, StagedOutcome } from "./read.js";
export { readBlobText, stagedEntries, commitPaths } from "./read.js";

export type { DeskHistoryChange, DeskHistoryEntry, DeskHistoryOutcome } from "./history.js";
export { deskHistory } from "./history.js";

export type { FileShelfOptions, Shelf } from "./shelf.js";
export { FileShelf, MemoryShelf } from "./shelf.js";
export { canonicalJson } from "./json.js";
export type {
  CapturedWriting,
  DefinedDesk,
  FileDelta,
  KeepReceipt,
  KeepResult,
  KeptFile,
  NowResult,
  TrackConfigurationRule,
  TrackedDesk,
  WorkingChange,
  WritingHistoryEntry,
} from "./workspace.js";
export {
  back,
  betweenKept,
  configureTracking,
  defineDesk,
  history,
  historyForPath,
  keep,
  keepCaptured,
  now,
  resolveNamedDesk,
  resolveTrackedDesk,
  trackPath,
  trackingRules,
} from "./workspace.js";
export type { RecordEntry } from "./record.js";
export { RECORD_RULE_ID, appendRecord, readRecords, recordHead } from "./record.js";
export { GitShelf } from "./git-shelf.js";
export type { AdoptReceipt, AdoptedCommit, AdoptedFile, AdoptedObject, AdoptedRef, InitReceipt } from "./git-bridge.js";
export { adopt, adoptedDesk, initFromDesk } from "./git-bridge.js";
export type { GitExportReceipt } from "./git-export.js";
export { exportAdoptedGit, exportNativeGit } from "./git-export.js";
export type { GitLineage, LegacyGitCommit, LegacyGitHistory, LegacySequenceRevision, LineageShelf, LineageVersion } from "./git-lineage.js";
export {
  readGitBlob,
  readRenownRevisionHistory,
  retireRenownRevisionRef,
  runLegacyGit,
  systemGitLineage,
  systemLegacyGitHistory,
} from "./git-lineage.js";
