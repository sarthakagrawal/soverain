import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";

const repository = resolve(import.meta.dir, "../../../..");
const inventoryRelative = "reviews/clean-main/completion/inventory/recovery-inventory.json";
const processRelative = "reviews/clean-main/completion/inventory/running-process-inventory.json";
const outputRelative = "reviews/clean-main/completion/inventory/cleanup-eligibility.json";
const inventoryBytes = readFileSync(resolve(repository, inventoryRelative));
const processBytes = readFileSync(resolve(repository, processRelative));
const inventory = JSON.parse(inventoryBytes.toString("utf8"));
const processes = JSON.parse(processBytes.toString("utf8"));

function digest(bytes: Uint8Array | string): string {
  return createHash("sha256").update(bytes).digest("hex");
}

const processesByWorktree = new Map<string, any[]>();
for (const process of processes.rows) {
  processesByWorktree.set(process.matchedWorktree, [...(processesByWorktree.get(process.matchedWorktree) ?? []), process]);
}

const worktrees = inventory.worktrees.map((row: any) => {
  const latestProcesses = processesByWorktree.get(row.path) ?? [];
  let eligibility = "retain";
  let gates: string[] = [];
  if (row.decision === "delete-worktree-candidate") {
    eligibility = latestProcesses.length > 0 ? "retain-currently-active" : "conditional-delete-candidate";
    gates = latestProcesses.length > 0
      ? ["active-process-exit-required", "owner-confirmation-required", "fresh-process-recheck-required", "fresh-status-recheck-required", "tip-and-archive-recheck-required"]
      : ["owner-confirmation-required", "fresh-process-recheck-required", "fresh-status-recheck-required", "tip-and-archive-recheck-required"];
  } else if (row.decision === "prune-registration-candidate") {
    eligibility = "conditional-registration-prune-candidate";
    gates = ["fresh-registration-recheck-required", "tip-and-archive-recheck-required", "directory-removal-prohibited"];
  }
  return {
    path: row.path,
    realPath: row.realPath,
    head: row.head,
    branch: row.branch,
    eligibility,
    inventoryDecision: row.decision,
    reasons: row.decisionReason,
    gates,
    ownership: row.knownOwnership,
    latestProcesses: latestProcesses.map((process: any) => ({ pid: process.pid, ppid: process.ppid, started: process.started, commandClass: process.commandClass, matchedBy: process.matchedBy })),
    state: {
      pathState: row.pathState,
      scanState: row.scanState,
      statusDigest: row.statusDigest,
      unstable: row.unstable,
      externalReadOnly: row.externalReadOnly,
      locked: row.locked,
      prunable: row.prunable,
      parentRegistration: row.parentRegistration,
      headInFrozenIntegration: row.headInFrozen,
      staged: row.counts.staged,
      unstaged: row.counts.unstaged,
      unmerged: row.counts.unmerged,
      untracked: row.counts.untracked,
      ignored: row.counts.ignored,
      ignoredPreserve: row.counts.ignoredPreserve,
      ignoredGeneratedCandidates: row.counts.ignoredGeneratedCandidates,
      retainedIgnoredEntries: row.counts.retainedIgnoredEntries,
      retainedIgnoredInventoryPartial: row.counts.retainedIgnoredInventoryPartial,
      symlinks: row.counts.symlinks,
      escapeRejected: row.counts.escapeRejected,
    },
  };
});

const worktreeByPath = new Map(worktrees.map((row: any) => [row.path, row]));
const branches = inventory.branches.map((row: any) => {
  const owners = row.checkedOutWorktrees.map((path: string) => worktreeByPath.get(path)).filter(Boolean);
  const eligibility = row.decision === "delete-branch-candidate" ? "conditional-delete-candidate" : "retain";
  return {
    name: row.name,
    ref: row.ref,
    tip: row.tip,
    eligibility,
    inventoryDecision: row.decision,
    reasons: row.decisionReason,
    gates: eligibility === "retain" ? [] : ["owner-confirmation-required", "all-owner-worktrees-removed-or-pruned", "fresh-ref-tip-recheck-required", "archive-reverification-required"],
    checkedOutWorktrees: row.checkedOutWorktrees,
    ownerEligibility: owners.map((owner: any) => ({ path: owner.path, eligibility: owner.eligibility })),
    inFrozenIntegration: row.inFrozenIntegration,
    inMain: row.inMain,
    bundleExact: row.bundleExact,
    restoredExact: row.restoredExact,
    recoverySnapshotState: row.recoverySnapshotState,
    recoverySnapshotTip: row.recoverySnapshotTip,
  };
});

const result = {
  schema: "soverain/safe-cleanup-eligibility@1",
  generatedAt: new Date().toISOString(),
  advisoryOnly: true,
  nativeIsolationClaimed: false,
  deletionAuthorized: false,
  sources: {
    inventory: { path: inventoryRelative, sha256: digest(inventoryBytes), capturedAtStart: inventory.capturedAtStart, capturedAtEnd: inventory.capturedAtEnd },
    processes: { path: processRelative, sha256: digest(processBytes), capturedAt: processes.capturedAt, collectors: processes.collectors },
  },
  counts: {
    worktrees: worktrees.length,
    worktreeRetain: worktrees.filter((row: any) => row.eligibility.startsWith("retain")).length,
    worktreeConditionalDeleteCandidates: worktrees.filter((row: any) => row.eligibility === "conditional-delete-candidate").length,
    registrationConditionalPruneCandidates: worktrees.filter((row: any) => row.eligibility === "conditional-registration-prune-candidate").length,
    worktreeDeletionAuthorized: 0,
    branches: branches.length,
    branchRetain: branches.filter((row: any) => row.eligibility === "retain").length,
    branchConditionalDeleteCandidates: branches.filter((row: any) => row.eligibility === "conditional-delete-candidate").length,
    branchDeletionAuthorized: 0,
    matchedProcesses: processes.processCount,
  },
  worktrees,
  branches,
};

writeFileSync(resolve(repository, outputRelative), `${JSON.stringify(result, null, 2)}\n`);
process.stdout.write(`${JSON.stringify({ output: outputRelative, counts: result.counts })}\n`);
