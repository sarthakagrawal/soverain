import { createHash } from "node:crypto";
import { lstatSync, readFileSync, readlinkSync, writeFileSync } from "node:fs";
import { resolve, sep } from "node:path";

const repository = resolve(import.meta.dir, "../../../..");
const inventoryPath = resolve(repository, "reviews/clean-main/completion/inventory/recovery-inventory.json");
const processPath = resolve(repository, "reviews/clean-main/completion/inventory/running-process-inventory.json");
const eligibilityPath = resolve(repository, "reviews/clean-main/completion/inventory/cleanup-eligibility.json");
const retainedPath = resolve(repository, ".soverain-dev/clean-main-completion/inventory/retained-ignored-files.jsonl");
const copyManifestPath = resolve(repository, ".soverain-dev/clean-main-completion/inventory/unfinished-copy-manifest.json");
const outputPath = resolve(repository, ".soverain-dev/clean-main-completion/inventory/validation.json");

function digest(bytes: Uint8Array | string): string {
  return createHash("sha256").update(bytes).digest("hex");
}

function mode(path: string): string {
  return (lstatSync(path).mode & 0o7777).toString(8).padStart(4, "0");
}

function inside(root: string, candidate: string): boolean {
  return candidate === root || candidate.startsWith(`${root}${sep}`);
}

const inventoryBytes = readFileSync(inventoryPath);
const inventory = JSON.parse(inventoryBytes.toString("utf8"));
const processBytes = readFileSync(processPath);
const processes = JSON.parse(processBytes.toString("utf8"));
const eligibilityBytes = readFileSync(eligibilityPath);
const eligibility = JSON.parse(eligibilityBytes.toString("utf8"));
const retainedBytes = readFileSync(retainedPath);
const retainedLines = retainedBytes.toString("utf8").trimEnd().split("\n").filter(Boolean).map((line) => JSON.parse(line));
const copyManifestBytes = readFileSync(copyManifestPath);
const copyManifest = JSON.parse(copyManifestBytes.toString("utf8"));
const checks: any[] = [];

function check(name: string, pass: boolean, actual: unknown, expected: unknown): void {
  checks.push({ name, pass, actual, expected });
}

const branchPreserve = inventory.branches.filter((row: any) => row.decision === "preserve");
const branchDelete = inventory.branches.filter((row: any) => row.decision === "delete-branch-candidate");
const worktreePreserve = inventory.worktrees.filter((row: any) => row.decision === "preserve");
const worktreeDelete = inventory.worktrees.filter((row: any) => row.decision === "delete-worktree-candidate");
const registrationPrune = inventory.worktrees.filter((row: any) => row.decision === "prune-registration-candidate");
const allStatuses = inventory.worktrees.flatMap((row: any) => row.statuses);

check("inventory-schema", inventory.schema === "soverain/recovery-inventory@1", inventory.schema, "soverain/recovery-inventory@1");
check("advisory-only", inventory.advisoryOnly === true, inventory.advisoryOnly, true);
check("capture-window-ordered", Date.parse(inventory.capturedAtEnd) >= Date.parse(inventory.capturedAtStart), [inventory.capturedAtStart, inventory.capturedAtEnd], "ordered");
check("baseline-main", inventory.baseline.main === "5993a2c891288d238f60c4fecf8abb77c85de690", inventory.baseline.main, "5993a2c891288d238f60c4fecf8abb77c85de690");
check("frozen-commit", inventory.baseline.frozenCommit === inventory.baseline.expectedFrozenCommit, inventory.baseline.frozenCommit, inventory.baseline.expectedFrozenCommit);
check("frozen-tree", inventory.baseline.frozenTree === inventory.baseline.expectedFrozenTree, inventory.baseline.frozenTree, inventory.baseline.expectedFrozenTree);
check("branch-count", inventory.branches.length === inventory.counts.currentLocalBranches, inventory.branches.length, inventory.counts.currentLocalBranches);
check("branch-preserve-count", branchPreserve.length === inventory.counts.branchPreserve, branchPreserve.length, inventory.counts.branchPreserve);
check("branch-delete-count", branchDelete.length === inventory.counts.branchDeleteCandidates, branchDelete.length, inventory.counts.branchDeleteCandidates);
check("branch-outside-count", inventory.branches.filter((row: any) => !row.inFrozenIntegration).length === inventory.counts.branchesOutsideFrozenIntegration, inventory.branches.filter((row: any) => !row.inFrozenIntegration).length, inventory.counts.branchesOutsideFrozenIntegration);
check("worktree-count", inventory.worktrees.length === inventory.counts.worktrees, inventory.worktrees.length, inventory.counts.worktrees);
check("worktree-preserve-count", worktreePreserve.length === inventory.counts.worktreePreserve, worktreePreserve.length, inventory.counts.worktreePreserve);
check("worktree-delete-count", worktreeDelete.length === inventory.counts.worktreeDeleteCandidates, worktreeDelete.length, inventory.counts.worktreeDeleteCandidates);
check("registration-prune-count", registrationPrune.length === inventory.counts.pruneRegistrationCandidates, registrationPrune.length, inventory.counts.pruneRegistrationCandidates);
check("staged-count", allStatuses.filter((row: any) => row.staged).length === inventory.counts.worktreeStagedFiles, allStatuses.filter((row: any) => row.staged).length, inventory.counts.worktreeStagedFiles);
check("unstaged-count", allStatuses.filter((row: any) => row.unstaged).length === inventory.counts.worktreeUnstagedFiles, allStatuses.filter((row: any) => row.unstaged).length, inventory.counts.worktreeUnstagedFiles);
check("unmerged-count", allStatuses.filter((row: any) => row.unmerged).length === inventory.counts.worktreeUnmergedFiles, allStatuses.filter((row: any) => row.unmerged).length, inventory.counts.worktreeUnmergedFiles);
check("untracked-count", allStatuses.filter((row: any) => row.untracked).length === inventory.counts.worktreeUntrackedFiles, allStatuses.filter((row: any) => row.untracked).length, inventory.counts.worktreeUntrackedFiles);
check("ignored-count", allStatuses.filter((row: any) => row.ignored).length === inventory.counts.worktreeIgnoredEntries, allStatuses.filter((row: any) => row.ignored).length, inventory.counts.worktreeIgnoredEntries);

const bundle = inventory.recovery.bundle;
const restored = inventory.recovery.restored;
check("bundle-digest", bundle.digestMatches && bundle.sha256 === bundle.expectedSha256, bundle.sha256, bundle.expectedSha256);
check("bundle-verify", bundle.verifyExit === 0, bundle.verifyExit, 0);
check("bundle-recorded-refs", bundle.recordedRefsExact === bundle.recordedRefCount, bundle.recordedRefsExact, bundle.recordedRefCount);
check("bundle-recorded-tips", bundle.distinctRecordedTipsRepresentedByWorktreeHeads === bundle.distinctRecordedTipCount, bundle.distinctRecordedTipsRepresentedByWorktreeHeads, bundle.distinctRecordedTipCount);
check("restored-fsck", restored.fsckExit === 0 && restored.fsckStdoutSha256 === digest("") && restored.fsckStderrSha256 === digest(""), [restored.fsckExit, restored.fsckStdoutSha256, restored.fsckStderrSha256], [0, digest(""), digest("")]);
check("restored-recorded-refs", restored.recordedRefsExact === restored.recordedRefCount, restored.recordedRefsExact, restored.recordedRefCount);
check("restored-recorded-tips", restored.distinctRecordedTipsExisting === restored.distinctRecordedTipCount, restored.distinctRecordedTipsExisting, restored.distinctRecordedTipCount);
check("restored-frozen-tree", restored.frozenTreeMatches && restored.frozenTree === inventory.baseline.expectedFrozenTree, restored.frozenTree, inventory.baseline.expectedFrozenTree);

check("retained-manifest-digest", digest(retainedBytes) === inventory.retainedIgnoredManifest.sha256, digest(retainedBytes), inventory.retainedIgnoredManifest.sha256);
check("retained-manifest-rows", retainedLines.length === inventory.retainedIgnoredManifest.rows, retainedLines.length, inventory.retainedIgnoredManifest.rows);
let retainedSliceFailures = 0;
let retainedSliceRows = 0;
for (const worktree of inventory.worktrees) {
  for (const status of worktree.statuses) {
    const retained = status.retainedInventory;
    if (!retained) continue;
    const slice = retained.entryCount === 0 ? [] : retainedLines.slice(retained.manifestStartLine - 1, retained.manifestEndLine);
    retainedSliceRows += slice.length;
    const reconstructed = `${slice.map((row: any) => {
      const { manifestId: _manifestId, worktree: _worktree, ignoredRoot: _ignoredRoot, ...entry } = row;
      return JSON.stringify(entry);
    }).join("\n")}\n`;
    if (slice.length !== retained.entryCount || slice.some((row: any) => row.manifestId !== retained.manifestId || row.worktree !== worktree.path || row.ignoredRoot !== status.path) || digest(reconstructed) !== retained.entriesSha256) retainedSliceFailures += 1;
  }
}
check("retained-manifest-slices", retainedSliceFailures === 0 && retainedSliceRows === retainedLines.length, { retainedSliceFailures, retainedSliceRows }, { retainedSliceFailures: 0, retainedSliceRows: retainedLines.length });

const unsafeDeleteWorktrees = worktreeDelete.filter((row: any) => row.pathState !== "exists" || row.externalReadOnly || row.locked || row.prunable || row.parentRegistration || row.activePids.length > 0 || row.counts.staged > 0 || row.counts.unstaged > 0 || row.counts.unmerged > 0 || row.counts.untracked > 0 || row.counts.ignoredPreserve > 0 || row.counts.retainedIgnoredEntries > 0 || row.counts.retainedIgnoredInventoryPartial > 0 || row.counts.symlinks > 0 || row.counts.escapeRejected > 0);
check("delete-worktree-candidate-eligibility", unsafeDeleteWorktrees.length === 0, unsafeDeleteWorktrees.map((row: any) => row.path), []);
const unsafeDeleteBranches = branchDelete.filter((row: any) => !row.inFrozenIntegration || !row.bundleExact || !row.restoredExact || row.checkedOutWorktrees.some((path: string) => !["delete-worktree-candidate", "prune-registration-candidate"].includes(inventory.worktrees.find((worktree: any) => worktree.path === path)?.decision)));
check("delete-branch-candidate-eligibility", unsafeDeleteBranches.length === 0, unsafeDeleteBranches.map((row: any) => row.name), []);
check("outside-branches-preserved", inventory.branches.filter((row: any) => !row.inFrozenIntegration && row.decision !== "preserve").length === 0, inventory.branches.filter((row: any) => !row.inFrozenIntegration && row.decision !== "preserve").map((row: any) => row.name), []);
check("missing-registrations-bounded", registrationPrune.every((row: any) => row.pathState === "missing" && !row.externalReadOnly && row.prunable), registrationPrune.map((row: any) => ({ path: row.path, pathState: row.pathState, externalReadOnly: row.externalReadOnly, prunable: row.prunable })), "internal-missing-prunable");
check("external-registrations-preserved", inventory.worktrees.filter((row: any) => row.externalReadOnly && row.decision !== "preserve").length === 0, inventory.worktrees.filter((row: any) => row.externalReadOnly && row.decision !== "preserve").map((row: any) => row.path), []);
check("existing-nested-worktrees-preserved", inventory.worktrees.filter((row: any) => row.pathState === "exists" && row.parentRegistration && row.decision !== "preserve").length === 0, inventory.worktrees.filter((row: any) => row.pathState === "exists" && row.parentRegistration && row.decision !== "preserve").map((row: any) => row.path), []);
check("symlink-worktrees-preserved", inventory.worktrees.filter((row: any) => row.counts.symlinks > 0 && row.decision !== "preserve").length === 0, inventory.worktrees.filter((row: any) => row.counts.symlinks > 0 && row.decision !== "preserve").map((row: any) => row.path), []);
check("partial-ignored-preserved", inventory.worktrees.filter((row: any) => row.counts.retainedIgnoredInventoryPartial > 0 && row.decision !== "preserve").length === 0, inventory.worktrees.filter((row: any) => row.counts.retainedIgnoredInventoryPartial > 0 && row.decision !== "preserve").map((row: any) => row.path), []);

const primary = inventory.worktrees.find((row: any) => row.path === "/Users/atlantic-01/dev/soverain2");
check("primary-preserved", primary?.decision === "preserve" && primary?.head === "0efec8280c1ac4020b002cca3f6498cb4375b183" && primary?.branch === "wip/primary-2026-09-12", primary ? { decision: primary.decision, head: primary.head, branch: primary.branch } : null, { decision: "preserve", head: "0efec8280c1ac4020b002cca3f6498cb4375b183", branch: "wip/primary-2026-09-12" });
const builder = inventory.worktrees.find((row: any) => row.path.endsWith("/.worktrees/job-rag-documentation-build-a"));
const builderStatuses = builder?.statuses.filter((row: any) => row.untracked) ?? [];
check("builder-a-preserved", builder?.decision === "preserve" && builderStatuses.length === 13 && builderStatuses.every((row: any) => row.metadata.type === "regular" && row.metadata.mode === "0600" && /^[0-9a-f]{64}$/.test(row.metadata.sha256)), builder ? { decision: builder.decision, untracked: builderStatuses.length, exactModes: builderStatuses.every((row: any) => row.metadata.mode === "0600") } : null, { decision: "preserve", untracked: 13, exactModes: true });
const cleanMain = inventory.worktrees.find((row: any) => row.path.endsWith("/.worktrees/clean-main"));
const catscript = cleanMain?.statuses.filter((row: any) => row.untracked && row.path.startsWith("catscript/test/.out/")) ?? [];
check("catscript-preserved", cleanMain?.decision === "preserve" && catscript.length === 3 && catscript.every((row: any) => /^[0-9a-f]{64}$/.test(row.metadata.sha256)), { decision: cleanMain?.decision, files: catscript.length }, { decision: "preserve", files: 3 });

check("process-schema", processes.schema === "soverain/process-worktree-inventory@1", processes.schema, "soverain/process-worktree-inventory@1");
check("process-collectors", processes.collectors.ps.status === 0 && processes.collectors.lsofCwd.status === 0, processes.collectors, "status-zero");
check("process-count", processes.rows.length === processes.processCount, processes.rows.length, processes.processCount);
check("process-fields-safe", processes.rows.every((row: any) => Object.keys(row).sort().join(",") === "commandClass,matchedBy,matchedWorktree,pid,ppid,started"), [...new Set(processes.rows.map((row: any) => Object.keys(row).sort().join(",")))], ["commandClass,matchedBy,matchedWorktree,pid,ppid,started"]);
check("process-worktrees-retained", processes.rows.every((row: any) => eligibility.worktrees.find((worktree: any) => worktree.path === row.matchedWorktree)?.eligibility.startsWith("retain")), [...new Set(processes.rows.filter((row: any) => !eligibility.worktrees.find((worktree: any) => worktree.path === row.matchedWorktree)?.eligibility.startsWith("retain")).map((row: any) => row.matchedWorktree))], []);

check("eligibility-schema", eligibility.schema === "soverain/safe-cleanup-eligibility@1", eligibility.schema, "soverain/safe-cleanup-eligibility@1");
check("eligibility-advisory", eligibility.advisoryOnly && !eligibility.nativeIsolationClaimed && !eligibility.deletionAuthorized, { advisoryOnly: eligibility.advisoryOnly, nativeIsolationClaimed: eligibility.nativeIsolationClaimed, deletionAuthorized: eligibility.deletionAuthorized }, { advisoryOnly: true, nativeIsolationClaimed: false, deletionAuthorized: false });
check("eligibility-source-digests", eligibility.sources.inventory.sha256 === digest(inventoryBytes) && eligibility.sources.processes.sha256 === digest(processBytes), { inventory: eligibility.sources.inventory.sha256, processes: eligibility.sources.processes.sha256 }, { inventory: digest(inventoryBytes), processes: digest(processBytes) });
const conditionalWorktrees = eligibility.worktrees.filter((row: any) => row.eligibility === "conditional-delete-candidate");
check("eligibility-worktree-counts", eligibility.counts.worktrees === inventory.counts.worktrees && eligibility.counts.worktreeRetain === inventory.counts.worktreePreserve && eligibility.counts.worktreeConditionalDeleteCandidates === inventory.counts.worktreeDeleteCandidates && eligibility.counts.registrationConditionalPruneCandidates === inventory.counts.pruneRegistrationCandidates && eligibility.counts.worktreeDeletionAuthorized === 0, eligibility.counts, { worktrees: inventory.counts.worktrees, worktreeRetain: inventory.counts.worktreePreserve, worktreeConditionalDeleteCandidates: inventory.counts.worktreeDeleteCandidates, registrationConditionalPruneCandidates: inventory.counts.pruneRegistrationCandidates, worktreeDeletionAuthorized: 0 });
check("eligibility-conditional-gates", conditionalWorktrees.every((row: any) => row.latestProcesses.length === 0 && row.gates.includes("owner-confirmation-required") && row.gates.includes("fresh-process-recheck-required") && row.gates.includes("fresh-status-recheck-required") && row.gates.includes("tip-and-archive-recheck-required")), conditionalWorktrees.filter((row: any) => row.latestProcesses.length > 0 || !row.gates.includes("owner-confirmation-required") || !row.gates.includes("fresh-process-recheck-required") || !row.gates.includes("fresh-status-recheck-required") || !row.gates.includes("tip-and-archive-recheck-required")).map((row: any) => row.path), []);
check("eligibility-branch-counts", eligibility.counts.branches === inventory.counts.currentLocalBranches && eligibility.counts.branchRetain === inventory.counts.branchPreserve && eligibility.counts.branchConditionalDeleteCandidates === inventory.counts.branchDeleteCandidates && eligibility.counts.branchDeletionAuthorized === 0, { branches: eligibility.counts.branches, branchRetain: eligibility.counts.branchRetain, branchConditionalDeleteCandidates: eligibility.counts.branchConditionalDeleteCandidates, branchDeletionAuthorized: eligibility.counts.branchDeletionAuthorized }, { branches: inventory.counts.currentLocalBranches, branchRetain: inventory.counts.branchPreserve, branchConditionalDeleteCandidates: inventory.counts.branchDeleteCandidates, branchDeletionAuthorized: 0 });

check("copy-source-inventory", copyManifest.sourceInventory.sha256 === digest(inventoryBytes), copyManifest.sourceInventory.sha256, digest(inventoryBytes));
check("copy-zero-failures", copyManifest.counts.notCopied === 0 && copyManifest.entries.every((row: any) => row.action === "copied"), copyManifest.counts.notCopied, 0);
const criticalCopies = copyManifest.entries.filter((row: any) => row.worktree === primary?.path || row.worktree === builder?.path || (row.worktree === cleanMain?.path && row.entryRelativePath.startsWith("catscript/test/.out/")));
check("critical-copies-snapshot-exact", criticalCopies.length > 0 && criticalCopies.every((row: any) => row.reason === "snapshot-exact"), criticalCopies.filter((row: any) => row.reason !== "snapshot-exact").map((row: any) => ({ worktree: row.worktree, path: row.entryRelativePath, reason: row.reason })), []);
let copyFailures = 0;
for (const entry of copyManifest.entries) {
  const destination = resolve(repository, entry.destination);
  const destinationRoot = resolve(repository, copyManifest.destinationRoot);
  if (!inside(destinationRoot, destination)) {
    copyFailures += 1;
    continue;
  }
  try {
    const stat = lstatSync(destination);
    if (entry.type === "regular" && (!stat.isFile() || mode(destination) !== entry.mode || Number(stat.size) !== entry.size || digest(readFileSync(destination)) !== entry.destinationSha256)) copyFailures += 1;
    else if (entry.type === "directory" && (!stat.isDirectory() || mode(destination) !== entry.mode)) copyFailures += 1;
    else if (entry.type === "symlink" && (!stat.isSymbolicLink() || digest(readlinkSync(destination)) !== entry.destinationSha256)) copyFailures += 1;
  } catch {
    copyFailures += 1;
  }
}
check("copy-destination-verification", copyFailures === 0, copyFailures, 0);
check("private-modes", mode(retainedPath) === "0600" && mode(copyManifestPath) === "0600" && mode(resolve(repository, copyManifest.destinationRoot)) === "0700", { retained: mode(retainedPath), copyManifest: mode(copyManifestPath), copyRoot: mode(resolve(repository, copyManifest.destinationRoot)) }, { retained: "0600", copyManifest: "0600", copyRoot: "0700" });

const result = {
  schema: "soverain/recovery-inventory-validation@1",
  checkedAt: new Date().toISOString(),
  artifacts: {
    inventory: { path: "reviews/clean-main/completion/inventory/recovery-inventory.json", sha256: digest(inventoryBytes) },
    processes: { path: "reviews/clean-main/completion/inventory/running-process-inventory.json", sha256: digest(processBytes) },
    eligibility: { path: "reviews/clean-main/completion/inventory/cleanup-eligibility.json", sha256: digest(eligibilityBytes) },
    retained: { path: ".soverain-dev/clean-main-completion/inventory/retained-ignored-files.jsonl", sha256: digest(retainedBytes) },
    copyManifest: { path: ".soverain-dev/clean-main-completion/inventory/unfinished-copy-manifest.json", sha256: digest(copyManifestBytes) },
  },
  checks: { total: checks.length, passed: checks.filter((row) => row.pass).length, failed: checks.filter((row) => !row.pass).length },
  results: checks,
};
writeFileSync(outputPath, `${JSON.stringify(result, null, 2)}\n`, { mode: 0o600 });
process.stdout.write(`${JSON.stringify({ output: ".soverain-dev/clean-main-completion/inventory/validation.json", artifacts: result.artifacts, checks: result.checks })}\n`);
if (result.checks.failed > 0) process.exitCode = 1;
