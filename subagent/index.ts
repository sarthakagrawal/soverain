export {
  TaskRequest,
  SubtaskDefinition,
  Attempt,
  SubtaskStatus,
  OrchestrateRequest,
  type SubtaskReport,
  type TaskReport,
  type TaskId,
  type SubtaskId,
} from "./schema";

export { createDb } from "./db";

export {
  type SubagentConfig,
  resolveDbPath,
  resolveDelegationSettings,
  writeConfig,
} from "./config";

export {
  DelegationSettingsInput,
  ExecutionEnvelope,
  DEFAULT_DELEGATION_SETTINGS,
  normalizeDelegationSettings,
  authorizeDelegation,
  delegationDigest,
  executionEnvelopeDigest,
  envelopeContainsPath,
  type DelegationSettings,
  type SpendUsage,
  type DelegationIssue,
  type DelegationManifest,
  type DelegationOutcome,
  type AuthorizeDelegationInput,
} from "./delegation";

export {
  type TaskRow,
  type SubtaskRow,
  type AttemptRow,
  insertTask,
  getTask,
  getSubtasks,
  getCurrentSubtask,
  getDelegatedTaskEnvelopes,
  getAttemptsForSubtask,
  getAttemptsForTask,
  countAttemptsForSubtask,
  insertAttempt,
  markSubtaskCompleted,
  markSubtaskFailed,
  buildTaskReport,
} from "./repository";

export {
  generateDevelopmentPlan,
  writeDevelopmentPlan,
  getAllTasks,
  getSubtasksForTask,
  getAttemptsForSubtasks,
} from "./generate-plan";

export {
  type WorktreeInfo,
  type MergeResult,
  provisionWorktree,
  mergeWorktree,
  mergeWorktreeInto,
  cleanupWorktree,
  listWorktrees,
} from "./worktree";

export {
  type PromptContext,
  loadPromptContext,
  renderPrompt,
} from "./render-prompt";

export {
  type SpawnOptions,
  type SpawnedJules,
  spawnJules,
  isJulesAlive,
  killJules,
} from "./spawn-jules";
