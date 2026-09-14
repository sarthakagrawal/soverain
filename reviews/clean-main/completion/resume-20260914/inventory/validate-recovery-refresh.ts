import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { lstatSync, readFileSync, readlinkSync, writeFileSync } from "node:fs";
import { resolve, sep } from "node:path";

type RunResult = { status: number; stdout: string; stderr: string };
type Check = { name: string; pass: boolean; actual: unknown; expected: unknown };

const repository = resolve(import.meta.dir, "../../../../..");
const publicRoot = resolve(repository, "reviews/clean-main/completion/resume-20260914/inventory");
const privateRoot = resolve(repository, ".soverain-dev/clean-main-completion/resume-20260914/inventory");
const recoveryRoot = resolve(repository, ".soverain-dev/clean-main-completion/resume-20260914/recovery");
const inventoryPath = resolve(publicRoot, "recovery-refresh-inventory.json");
const processPath = resolve(privateRoot, "process-snapshot-local.json");
const retainedPath = resolve(privateRoot, "retained-ignored-files.jsonl");
const copyManifestPath = resolve(privateRoot, "unfinished-copy-manifest.json");
const guardReceiptPath = resolve(privateRoot, "guarded-ref-snapshot-receipt.json");
const guardedRefsPath = resolve(privateRoot, "guarded-refs.refs");
const guardedWorktreesPath = resolve(privateRoot, "guarded-worktrees.git-state");
const guardedTipsPath = resolve(privateRoot, "guarded-distinct-worktree-tips.oids");
const bundlePath = resolve(recoveryRoot, "complete-before-canonical.bundle");
const bundleHeadsPath = resolve(recoveryRoot, "bundle-heads.refs");
const includedTipsPath = resolve(recoveryRoot, "included-tips.oids");
const mirrorGit = resolve(recoveryRoot, "restored.git");
const rootReceiptPath = resolve(recoveryRoot, "restoration-receipt.json");
const rootBundleVerifyPath = resolve(recoveryRoot, "bundle-verification.log");
const rootFsckPath = resolve(recoveryRoot, "restoration-fsck.log");
const outputPath = resolve(publicRoot, "recovery-refresh-validation.json");
const expectedBundleSha256 = "fb1d7aca1b49053f76774f6fc826b57c62afa24a6eaf844e61c674a6896886eb";
const expectedMain = "5993a2c891288d238f60c4fecf8abb77c85de690";
const expectedScopeCommit = "cbeb47c791f7eea8a5e61b6f734b1886f301877e";

function run(args: string[], input?: string): RunResult {
  const result = spawnSync("git", args, {
    cwd: repository,
    input,
    encoding: "utf8",
    maxBuffer: 512 * 1024 * 1024,
  });
  return {
    status: result.status ?? 128,
    stdout: result.stdout ?? "",
    stderr: result.stderr ?? "",
  };
}

function digest(bytes: Uint8Array | string): string {
  return createHash("sha256").update(bytes).digest("hex");
}

function mode(path: string): string {
  return (lstatSync(path).mode & 0o7777).toString(8).padStart(4, "0");
}

function inside(root: string, candidate: string): boolean {
  return candidate === root || candidate.startsWith(`${root}${sep}`);
}

function parseRefs(raw: string): Map<string, string> {
  const rows = new Map<string, string>();
  for (const line of raw.split("\n")) {
    if (!line) continue;
    const split = line.indexOf(" ");
    if (split < 1) throw new Error(`unparseable-ref-row:${line}`);
    rows.set(line.slice(split + 1), line.slice(0, split));
  }
  return rows;
}

function readJson(path: string): { bytes: Buffer; value: any } {
  const bytes = readFileSync(path);
  return { bytes, value: JSON.parse(bytes.toString("utf8")) };
}

const inventory = readJson(inventoryPath);
const processes = readJson(processPath);
const copyManifest = readJson(copyManifestPath);
const guardReceipt = readJson(guardReceiptPath);
const rootReceipt = readJson(rootReceiptPath);
const retainedBytes = readFileSync(retainedPath);
const guardedRefsBytes = readFileSync(guardedRefsPath);
const guardedWorktreesBytes = readFileSync(guardedWorktreesPath);
const guardedTipsBytes = readFileSync(guardedTipsPath);
const bundleHeadsBytes = readFileSync(bundleHeadsPath);
const includedTipsBytes = readFileSync(includedTipsPath);
const rootBundleVerifyBytes = readFileSync(rootBundleVerifyPath);
const rootFsckBytes = readFileSync(rootFsckPath);
const refs = parseRefs(guardedRefsBytes.toString("utf8"));
const guardedTips = guardedTipsBytes.toString("utf8").split("\n").filter(Boolean);
const includedTips = includedTipsBytes.toString("utf8").split("\n").filter(Boolean);
const expectedIncludedTips = [...new Set([...refs.values(), ...guardedTips])].sort();
const recordedBundleHeads = parseRefs(bundleHeadsBytes.toString("utf8"));
const bundleList = run(["bundle", "list-heads", bundlePath]);
const observedBundleHeads = bundleList.status === 0 ? parseRefs(bundleList.stdout) : new Map<string, string>();
const bundleVerify = run(["bundle", "verify", bundlePath]);
const mirrorRefsResult = run([`--git-dir=${mirrorGit}`, "for-each-ref", "--format=%(objectname) %(refname)"]);
const mirrorRefs = mirrorRefsResult.status === 0 ? parseRefs(mirrorRefsResult.stdout) : new Map<string, string>();
const mirrorObjects = run(
  [`--git-dir=${mirrorGit}`, "cat-file", "--batch-check=%(objectname) %(objecttype)"],
  `${expectedIncludedTips.join("\n")}\n`,
);
const mirrorObjectRows = mirrorObjects.stdout.split("\n").filter(Boolean);
const mirrorFsck = run([`--git-dir=${mirrorGit}`, "fsck", "--full", "--strict"]);
const bundleSha256 = digest(readFileSync(bundlePath));
const checks: Check[] = [];

function check(name: string, pass: boolean, actual: unknown, expected: unknown): void {
  checks.push({ name, pass, actual, expected });
}

check("inventory-schema", inventory.value.schema === "soverain/recovery-refresh-inventory@1", inventory.value.schema, "soverain/recovery-refresh-inventory@1");
check("scope-commit", inventory.value.baseline.scopeCommit === expectedScopeCommit, inventory.value.baseline.scopeCommit, expectedScopeCommit);
check("selected-main-preimage", inventory.value.baseline.main === expectedMain, inventory.value.baseline.main, expectedMain);
check("guard-schema", guardReceipt.value.schema === "soverain/guarded-ref-worktree-snapshot@1", guardReceipt.value.schema, "soverain/guarded-ref-worktree-snapshot@1");
check("guard-stable", guardReceipt.value.guard.refsStable && guardReceipt.value.guard.worktreesStable && guardReceipt.value.guard.headStable, guardReceipt.value.guard, "all-stable");
check("guard-bindings", inventory.value.recovery.guardedSnapshot.refsExactAtStart && inventory.value.recovery.guardedSnapshot.worktreesExactAtStart, inventory.value.recovery.guardedSnapshot, "exact");
check("guard-ref-count", refs.size === 384 && inventory.value.counts.currentRefs === refs.size, [refs.size, inventory.value.counts.currentRefs], [384, 384]);
check("guard-worktree-count", guardReceipt.value.counts.worktreeRegistrations === 220 && inventory.value.counts.worktrees === 220, [guardReceipt.value.counts.worktreeRegistrations, inventory.value.counts.worktrees], [220, 220]);
check("guard-tip-count", guardedTips.length === 184 && new Set(guardedTips).size === guardedTips.length, [guardedTips.length, new Set(guardedTips).size], [184, 184]);
check("root-additive-archive-refs", inventory.value.additiveRootArchiveRefs.every((row: any) => row.oid === row.expected), inventory.value.additiveRootArchiveRefs, "each-exact");
check("no-ref-drift-after-guard", Object.values(inventory.value.refChangesAfterRecovery).every((rows: any) => rows.length === 0), inventory.value.refChangesAfterRecovery, "empty");
check("no-worktree-drift-after-guard", Object.values(inventory.value.worktreeChangesAfterRecovery).every((rows: any) => rows.length === 0), inventory.value.worktreeChangesAfterRecovery, "empty");

check("bundle-sha256", bundleSha256 === expectedBundleSha256, bundleSha256, expectedBundleSha256);
check("root-receipt-bundle-binding", rootReceipt.value.bundleSha256 === bundleSha256 && rootReceipt.value.bundleBytes === lstatSync(bundlePath).size, { sha256: rootReceipt.value.bundleSha256, bytes: rootReceipt.value.bundleBytes }, { sha256: bundleSha256, bytes: lstatSync(bundlePath).size });
check("bundle-list-heads-log", bundleList.status === 0 && bundleList.stdout === bundleHeadsBytes.toString("utf8"), { status: bundleList.status, sha256: digest(bundleList.stdout) }, { status: 0, sha256: digest(bundleHeadsBytes) });
check("bundle-heads-reparse", observedBundleHeads.size === recordedBundleHeads.size && [...recordedBundleHeads].every(([name, oid]) => observedBundleHeads.get(name) === oid), observedBundleHeads.size, recordedBundleHeads.size);
check("bundle-guarded-refs", [...refs].every(([name, oid]) => observedBundleHeads.get(name) === oid), [...refs].filter(([name, oid]) => observedBundleHeads.get(name) !== oid).map(([name]) => name), []);
const bundleHeadOids = new Set(observedBundleHeads.values());
check("bundle-all-positive-tips", expectedIncludedTips.every((oid) => bundleHeadOids.has(oid)), expectedIncludedTips.filter((oid) => !bundleHeadOids.has(oid)), []);
check("included-tip-list", includedTips.length === expectedIncludedTips.length && includedTips.every((oid, index) => oid === expectedIncludedTips[index]), { rows: includedTips.length, sha256: digest(includedTipsBytes) }, { rows: expectedIncludedTips.length, sha256: digest(`${expectedIncludedTips.join("\n")}\n`) });
check("bundle-verify", bundleVerify.status === 0, bundleVerify.status, 0);
check("root-bundle-verify-log", rootBundleVerifyBytes.length > 0 && rootReceipt.value.bundleVerifyExit === 0, { bytes: rootBundleVerifyBytes.length, exit: rootReceipt.value.bundleVerifyExit }, "nonempty-log-and-zero-exit");

check("mirror-ref-command", mirrorRefsResult.status === 0, mirrorRefsResult.status, 0);
check("mirror-guarded-refs", [...refs].every(([name, oid]) => mirrorRefs.get(name) === oid), [...refs].filter(([name, oid]) => mirrorRefs.get(name) !== oid).map(([name]) => name), []);
check("mirror-positive-objects", mirrorObjects.status === 0 && mirrorObjectRows.length === expectedIncludedTips.length && mirrorObjectRows.every((row) => !row.endsWith(" missing")), { status: mirrorObjects.status, rows: mirrorObjectRows.length, missing: mirrorObjectRows.filter((row) => row.endsWith(" missing")) }, { status: 0, rows: expectedIncludedTips.length, missing: [] });
check("mirror-fsck", mirrorFsck.status === 0 && mirrorFsck.stdout.length === 0 && mirrorFsck.stderr.length === 0, { status: mirrorFsck.status, stdoutSha256: digest(mirrorFsck.stdout), stderrSha256: digest(mirrorFsck.stderr) }, { status: 0, stdoutSha256: digest(""), stderrSha256: digest("") });
check("root-fsck-log", rootFsckBytes.length === 0 && rootReceipt.value.restoredFsckExit === 0, { bytes: rootFsckBytes.length, exit: rootReceipt.value.restoredFsckExit }, { bytes: 0, exit: 0 });
check("root-receipt-counts", rootReceipt.value.recordedRefs === refs.size && rootReceipt.value.restoredExactRefs === refs.size && rootReceipt.value.includedDistinctTips === expectedIncludedTips.length && rootReceipt.value.restoredTips === expectedIncludedTips.length, { recordedRefs: rootReceipt.value.recordedRefs, restoredExactRefs: rootReceipt.value.restoredExactRefs, includedDistinctTips: rootReceipt.value.includedDistinctTips, restoredTips: rootReceipt.value.restoredTips }, { recordedRefs: refs.size, restoredExactRefs: refs.size, includedDistinctTips: expectedIncludedTips.length, restoredTips: expectedIncludedTips.length });

const allStatuses = inventory.value.worktrees.flatMap((row: any) => row.statuses);
check("status-counts", allStatuses.filter((row: any) => row.staged).length === inventory.value.counts.worktreeStagedFiles && allStatuses.filter((row: any) => row.unstaged).length === inventory.value.counts.worktreeUnstagedFiles && allStatuses.filter((row: any) => row.untracked).length === inventory.value.counts.worktreeUntrackedFiles && allStatuses.filter((row: any) => row.ignored).length === inventory.value.counts.worktreeIgnoredEntries, { staged: allStatuses.filter((row: any) => row.staged).length, unstaged: allStatuses.filter((row: any) => row.unstaged).length, untracked: allStatuses.filter((row: any) => row.untracked).length, ignored: allStatuses.filter((row: any) => row.ignored).length }, { staged: inventory.value.counts.worktreeStagedFiles, unstaged: inventory.value.counts.worktreeUnstagedFiles, untracked: inventory.value.counts.worktreeUntrackedFiles, ignored: inventory.value.counts.worktreeIgnoredEntries });
const primary = inventory.value.worktrees.find((row: any) => row.path === "/Users/atlantic-01/dev/soverain2");
const builderA = inventory.value.worktrees.find((row: any) => row.path.endsWith("/.worktrees/job-rag-documentation-build-a"));
const builderStatuses = builderA?.statuses.filter((row: any) => row.untracked) ?? [];
check("primary-preserved", primary?.branch === "wip/primary-2026-09-12" && primary?.decision === "preserve", primary ? { head: primary.head, branch: primary.branch, decision: primary.decision } : null, { branch: "wip/primary-2026-09-12", decision: "preserve" });
check("builder-a-thirteen", builderA?.decision === "preserve" && builderStatuses.length === 13 && builderStatuses.every((row: any) => row.metadata.type === "regular" && row.metadata.mode === "0600" && /^[0-9a-f]{64}$/.test(row.metadata.sha256)), builderA ? { decision: builderA.decision, count: builderStatuses.length, modes: [...new Set(builderStatuses.map((row: any) => row.metadata.mode))] } : null, { decision: "preserve", count: 13, modes: ["0600"] });

check("process-schema", processes.value.schema === "soverain/process-worktree-inventory@1", processes.value.schema, "soverain/process-worktree-inventory@1");
check("process-collectors", processes.value.collectors.ps.status === 0 && processes.value.collectors.lsofCwd.status === 0, processes.value.collectors, "both-zero");
check("process-count", processes.value.rows.length === processes.value.processCount, processes.value.rows.length, processes.value.processCount);

const retainedLines = retainedBytes.toString("utf8").split("\n").filter(Boolean).map((line) => JSON.parse(line));
check("retained-manifest-digest", digest(retainedBytes) === inventory.value.retainedIgnoredManifest.sha256, digest(retainedBytes), inventory.value.retainedIgnoredManifest.sha256);
check("retained-manifest-rows", retainedLines.length === inventory.value.retainedIgnoredManifest.rows, retainedLines.length, inventory.value.retainedIgnoredManifest.rows);
let retainedSliceFailures = 0;
let retainedSliceRows = 0;
for (const worktree of inventory.value.worktrees) {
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
const limitedRetained = inventory.value.worktrees.flatMap((worktree: any) => worktree.statuses.filter((status: any) => status.retainedInventory?.limitReached).map((status: any) => ({ worktree: worktree.path, root: status.path, state: status.retainedInventory.state, decision: worktree.decision })));
const retainedReadErrors = inventory.value.worktrees.flatMap((worktree: any) => worktree.statuses.filter((status: any) => (status.retainedInventory?.errors.length ?? 0) > 0).map((status: any) => ({ worktree: worktree.path, root: status.path, errors: status.retainedInventory.errors, decision: worktree.decision })));
check("limited-retained-preserved", limitedRetained.every((row: any) => row.decision === "preserve"), limitedRetained, "all-preserve");
check("unreadable-retained-preserved", retainedReadErrors.every((row: any) => row.decision === "preserve"), retainedReadErrors, "all-preserve");

check("copy-schema", copyManifest.value.schema === "soverain/recovery-refresh-unfinished-copy@1", copyManifest.value.schema, "soverain/recovery-refresh-unfinished-copy@1");
check("copy-source-inventory", copyManifest.value.sourceInventory.sha256 === digest(inventory.bytes), copyManifest.value.sourceInventory.sha256, digest(inventory.bytes));
check("copy-zero-failures", copyManifest.value.counts.notCopied === 0 && copyManifest.value.entries.every((row: any) => row.action === "copied"), copyManifest.value.counts.notCopied, 0);
const criticalCopies = copyManifest.value.entries.filter((row: any) => row.worktree === primary?.path || row.worktree === builderA?.path);
check("critical-copies-exact", criticalCopies.length === 40 && criticalCopies.every((row: any) => row.reason === "snapshot-exact"), { rows: criticalCopies.length, nonexact: criticalCopies.filter((row: any) => row.reason !== "snapshot-exact").length }, { rows: 40, nonexact: 0 });
let copyFailures = 0;
for (const entry of copyManifest.value.entries) {
  const destinationRoot = resolve(repository, copyManifest.value.destinationRoot);
  const destination = resolve(repository, entry.destination);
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
check("private-modes", mode(copyManifestPath) === "0600" && mode(resolve(repository, copyManifest.value.destinationRoot)) === "0700" && mode(guardedRefsPath) === "0600" && mode(retainedPath) === "0600", { copyManifest: mode(copyManifestPath), copyRoot: mode(resolve(repository, copyManifest.value.destinationRoot)), refs: mode(guardedRefsPath), retained: mode(retainedPath) }, { copyManifest: "0600", copyRoot: "0700", refs: "0600", retained: "0600" });

const artifacts = {
  inventory: { path: "reviews/clean-main/completion/resume-20260914/inventory/recovery-refresh-inventory.json", sha256: digest(inventory.bytes) },
  processes: { path: ".soverain-dev/clean-main-completion/resume-20260914/inventory/process-snapshot-local.json", sha256: digest(processes.bytes) },
  retainedIgnored: { path: ".soverain-dev/clean-main-completion/resume-20260914/inventory/retained-ignored-files.jsonl", sha256: digest(retainedBytes), rows: retainedLines.length },
  unfinishedCopy: { path: ".soverain-dev/clean-main-completion/resume-20260914/inventory/unfinished-copy-manifest.json", sha256: digest(copyManifest.bytes), entries: copyManifest.value.counts.entries },
  guardedRefs: { path: ".soverain-dev/clean-main-completion/resume-20260914/inventory/guarded-refs.refs", sha256: digest(guardedRefsBytes), rows: refs.size },
  guardedWorktrees: { path: ".soverain-dev/clean-main-completion/resume-20260914/inventory/guarded-worktrees.git-state", sha256: digest(guardedWorktreesBytes), registrations: guardReceipt.value.counts.worktreeRegistrations },
  guardedTips: { path: ".soverain-dev/clean-main-completion/resume-20260914/inventory/guarded-distinct-worktree-tips.oids", sha256: digest(guardedTipsBytes), rows: guardedTips.length },
  bundle: { path: ".soverain-dev/clean-main-completion/resume-20260914/recovery/complete-before-canonical.bundle", sha256: bundleSha256, bytes: lstatSync(bundlePath).size },
  bundleHeads: { path: ".soverain-dev/clean-main-completion/resume-20260914/recovery/bundle-heads.refs", sha256: digest(bundleHeadsBytes), rows: recordedBundleHeads.size },
  mirror: { path: ".soverain-dev/clean-main-completion/resume-20260914/recovery/restored.git", fsckStdoutSha256: digest(mirrorFsck.stdout), fsckStderrSha256: digest(mirrorFsck.stderr) },
  rootReceipt: { path: ".soverain-dev/clean-main-completion/resume-20260914/recovery/restoration-receipt.json", sha256: digest(rootReceipt.bytes) },
};
const result = {
  schema: "soverain/recovery-refresh-validation@1",
  scope: "canonical-execution-1/r01b",
  checkedAt: new Date().toISOString(),
  evidenceTimeLimits: {
    processCapturedAt: processes.value.capturedAt,
    inventoryCapturedAtStart: inventory.value.capturedAtStart,
    inventoryCapturedAtEnd: inventory.value.capturedAtEnd,
    limitedRetained,
    retainedReadErrors,
  },
  counts: {
    guardedRefs: refs.size,
    guardedWorktrees: guardReceipt.value.counts.worktreeRegistrations,
    guardedDistinctWorktreeTips: guardedTips.length,
    includedDistinctPositiveOids: expectedIncludedTips.length,
    copiedEntries: copyManifest.value.counts.entries,
    copiedRegularBytes: copyManifest.value.counts.copiedRegularBytes,
  },
  artifacts,
  checks: {
    total: checks.length,
    passed: checks.filter((row) => row.pass).length,
    failed: checks.filter((row) => !row.pass).length,
  },
  results: checks,
};
writeFileSync(outputPath, `${JSON.stringify(result, null, 2)}\n`);
process.stdout.write(`${JSON.stringify({ output: "reviews/clean-main/completion/resume-20260914/inventory/recovery-refresh-validation.json", artifacts, checks: result.checks }, null, 2)}\n`);
if (result.checks.failed > 0) process.exitCode = 1;
