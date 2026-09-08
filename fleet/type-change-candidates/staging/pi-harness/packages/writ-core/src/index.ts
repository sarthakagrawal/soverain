/**
 * `@soverain/writ-core` — the package's entire public surface, flat.
 *
 * Contract: specs/contracts/m4-interfaces.rn §0 — "the package re-exports its
 * public surface flat from `src/index.ts`", namely everything declared in
 * §1–§5 and nothing else. Guarded path: changes here are contract changes
 * `[ADR-0006]`. The re-exports are named rather than star-form precisely so
 * that "nothing else" is checkable by reading this file — the seam helpers
 * `invoke`, `captured` and `issue` are shared *inside* the package and stop at
 * this boundary, and adding a module export never silently widens the package.
 *
 * `src/cli.ts` is deliberately absent (§6): the dev CLI is a bin, not API, and
 * it is the only module in the package that touches stdout or `process`.
 *
 * **Desks never grant.** No name below is `allows`, `ground`, `grant`, `permit`
 * or scope-typed, and writ-core never imports `@soverain/harkness-*` (§0). A
 * desk is a typed view over files — a kernel Book and a content-addressed
 * snapshot of what satisfies it. Turning a snapshot into a resource rule is
 * `@soverain/soverain-lifts`' named, revision-bound job in M6, and the
 * conformance export sweep (§8.2) exists to keep that boundary from eroding
 * one convenience export at a time.
 *
 * No deep imports by any consumer, ever (§0).
 */

// ─── §1 git.ts — the GitRunner seam, library state, and the WR error class ───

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

// ─── §2 track.ts — track rules and structured commit messages ────────────────

export type {
  TrackRule,
  TrackRulesOutcome,
  TrackPlan,
  TrackPlanOutcome,
  CommitOutcome,
  WritMessage,
} from "./track.js";
export { parseTrackRules, planTracking, applyTracking, renderMessage, parseMessage } from "./track.js";

// ─── §3 desk.ts — desks as kernel Books; deterministic snapshots ─────────────

export type { DeskDefinition, DeskInput, DeskMember, DeskSnapshot, SnapshotOutcome } from "./desk.js";
export { desk, deskDefinitionDigest, snapshotDesk, snapshotDeskAt, fileAtom } from "./desk.js";

// ─── §4 codegen.ts — the desk store and the generated `writ/desks` module ────

export type { DeskStore, DeskStoreEntry, DeskStoreOutcome } from "./codegen.js";
export {
  DESK_STORE_PATH,
  DESKS_MODULE_PATH,
  readDeskStore,
  writeDeskStore,
  upsertDesk,
  generateDesksModule,
} from "./codegen.js";

// ─── §5 cross-repo.ts — one logical desk commit across N repos ───────────────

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

// ─── ADR-0020 — generic content, staging, and exact-path commits ─────────────

export type { BlobTextOutcome, StagedEntry, StagedOutcome } from "./read.js";
export { readBlobText, stagedEntries, commitPaths } from "./read.js";

export type { DeskHistoryChange, DeskHistoryEntry, DeskHistoryOutcome } from "./history.js";
export { deskHistory } from "./history.js";

/** {<ADR pi-harness exposes durable native transactions and CompletionReturn checkpoints through the canonical package. ^contract>} */
export { VersionedWorkspace, workspacePath, versionDigest } from "./native/workspace.js";
export type { FileVersion, WorkspaceEdit, WorkspaceOptions, VersionReceipt } from "./native/workspace.js";
export { CheckpointKind } from "./native/checkpoint.js";
