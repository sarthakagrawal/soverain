import { existsSync, readFileSync, unlinkSync } from "node:fs";
import { resolve } from "node:path";

import { atomicWrite, canonicalJson, readJson, sha256 } from "./canonical.ts";
import { WorkflowStore } from "./workflow-store.ts";
import { writCommit } from "./writ-lineage.ts";

interface Candidate {
  readonly schema: "shell-vibes/closeout-candidate@1";
  readonly runId: string;
  readonly baseHead: string;
  readonly baseTree: string;
  readonly target: string;
  readonly source: string;
  readonly beforeDigest: string | null;
  readonly afterDigest: string;
  readonly proposalSetDigest: string;
  readonly contextManifestDigest: string;
  readonly selectedProposalId: string;
  readonly reviewDigest: string;
  readonly capabilitiesPath: string;
  readonly capabilitiesDigest: string;
  readonly checksPath: string;
  readonly checksDigest: string;
  readonly diffDigest: string;
}

function git(root: string, ...args: string[]): string {
  const result = Bun.spawnSync(["git", ...args], { cwd: root, stdout: "pipe", stderr: "pipe" });
  if (result.exitCode !== 0) throw new Error(`git ${args.join(" ")} failed: ${result.stderr.toString().trim()}`);
  return result.stdout.toString().trim();
}

function targetPath(root: string, relative: string): string {
  if (relative.startsWith("/") || relative.split("/").includes("..")) throw new Error("closeout target escapes repository");
  const protectedPaths = ["README.md", "AGENTS.md", "specs/normative/renown-authority.json"];
  if (protectedPaths.includes(relative) || relative.startsWith("fleet/") || relative.startsWith("bootstrap/")) throw new Error("closeout cannot represent a protected-surface mutation");
  const absolute = resolve(root, relative);
  if (absolute !== root && !absolute.startsWith(`${root}/`)) throw new Error("closeout target escapes repository");
  return absolute;
}

export function applyCloseout(root: string, runId: string, approvedDigest: string): Record<string, unknown> {
  const store = new WorkflowStore(root, runId);
  let state = store.read();
  if (state.status !== "ready-to-closeout") throw new Error(`apply requires ready-to-closeout, got ${state.status}`);
  if (git(root, "status", "--porcelain=v1") !== "") throw new Error("apply requires a clean target worktree");
  const candidatePath = resolve(store.runRoot, "closeout/candidate.json");
  const candidate = readJson<Candidate>(candidatePath);
  if (candidate.schema !== "shell-vibes/closeout-candidate@1" || candidate.runId !== runId) throw new Error("invalid closeout candidate");
  const candidateDigest = sha256(canonicalJson(candidate));
  if (approvedDigest !== candidateDigest) throw new Error("approval digest does not bind the exact candidate");
  const currentHead = git(root, "rev-parse", "HEAD");
  const parent = git(root, "rev-parse", "HEAD^");
  if (parent !== candidate.baseHead) throw new Error(`stale closeout base: expected prepared commit parent ${candidate.baseHead}, got ${parent}`);
  if (git(root, "rev-parse", `${parent}^{tree}`) !== candidate.baseTree) throw new Error("stale closeout base tree");
  const changedSinceBase = git(root, "diff", "--name-only", candidate.baseHead, currentHead).split("\n").filter(Boolean);
  if (changedSinceBase.some((path) => !path.startsWith(`rewrite-loop/runs/${runId}/`))) throw new Error("unexpected changes landed after closeout base");
  const capabilityBytes = readFileSync(resolve(root, candidate.capabilitiesPath));
  const checkBytes = readFileSync(resolve(root, candidate.checksPath));
  if (sha256(capabilityBytes) !== candidate.capabilitiesDigest || sha256(checkBytes) !== candidate.checksDigest) throw new Error("approved capability or check evidence changed");
  const checks = JSON.parse(checkBytes.toString("utf8")) as { passed?: unknown; checks?: { exitCode?: unknown }[] };
  if (checks.passed !== true || !Array.isArray(checks.checks) || checks.checks.some((check) => check.exitCode !== 0)) throw new Error("approved checks did not pass");
  const source = resolve(root, candidate.source);
  const target = targetPath(root, candidate.target);
  const after = readFileSync(source);
  if (sha256(after) !== candidate.afterDigest) throw new Error("candidate source changed after approval binding");
  const before = existsSync(target) ? readFileSync(target) : null;
  if ((before === null ? null : sha256(before)) !== candidate.beforeDigest) throw new Error("target changed after review; closeout is stale");
  const approvalPath = resolve(store.runRoot, "closeout/approval.json");
  const receiptPath = resolve(store.runRoot, "closeout/receipt.json");
  const backupPath = resolve(store.runRoot, "closeout/backup.json");
  atomicWrite(backupPath, canonicalJson({ schema: "shell-vibes/closeout-backup@1", target: candidate.target, beforeDigest: candidate.beforeDigest, contentBase64: before?.toString("base64") ?? null }));
  try {
    atomicWrite(target, after.toString("utf8"));
    atomicWrite(approvalPath, canonicalJson({ schema: "shell-vibes/closeout-approval@1", candidateDigest, approved: true, actor: "human-user", method: "separate-cli-exact-digest", approvedAt: new Date().toISOString() }));
    atomicWrite(receiptPath, canonicalJson({ schema: "shell-vibes/closeout-receipt@1", runId, candidateDigest, target: candidate.target, beforeDigest: candidate.beforeDigest, afterDigest: candidate.afterDigest, appliedAt: new Date().toISOString(), status: "applied-pending-provenance", applicationCommit: null, undoAvailable: true, externalEffects: [] }));
    const applicationCommit = writCommit(root, [candidate.target, `rewrite-loop/runs/${runId}/closeout/approval.json`, `rewrite-loop/runs/${runId}/closeout/backup.json`, `rewrite-loop/runs/${runId}/closeout/receipt.json`], `apply ${runId} approved closeout`, "shell-vibes/closeout@1");
    state = store.transition("closed-out", { candidateDigest, applicationCommit });
    atomicWrite(receiptPath, canonicalJson({ schema: "shell-vibes/closeout-receipt@1", runId, candidateDigest, target: candidate.target, beforeDigest: candidate.beforeDigest, afterDigest: candidate.afterDigest, appliedAt: new Date().toISOString(), status: "applied", applicationCommit, undoAvailable: true, externalEffects: [] }));
    const provenanceCommit = writCommit(root, [`rewrite-loop/runs/${runId}/state.json`, `rewrite-loop/runs/${runId}/metadata/state-events.jsonl`, `rewrite-loop/runs/${runId}/closeout/receipt.json`], `seal ${runId} closeout provenance`, "shell-vibes/closeout-receipt@1");
    return { ok: true, runId, status: state.status, candidateDigest, applicationCommit, provenanceCommit };
  } catch (error) {
    if (before === null) { if (existsSync(target)) unlinkSync(target); }
    else atomicWrite(target, before.toString("utf8"));
    throw error;
  }
}

export function undoCloseout(root: string, runId: string): Record<string, unknown> {
  const store = new WorkflowStore(root, runId);
  const state = store.read();
  if (state.status !== "closed-out") throw new Error(`undo requires closed-out, got ${state.status}`);
  if (git(root, "status", "--porcelain=v1") !== "") throw new Error("undo requires a clean target worktree");
  const candidate = readJson<Candidate>(resolve(store.runRoot, "closeout/candidate.json"));
  const receipt = readJson<{ afterDigest: string; applicationCommit: string }>(resolve(store.runRoot, "closeout/receipt.json"));
  const backup = readJson<{ beforeDigest: string | null; contentBase64: string | null }>(resolve(store.runRoot, "closeout/backup.json"));
  const target = targetPath(root, candidate.target);
  if (!existsSync(target) || sha256(readFileSync(target)) !== receipt.afterDigest) throw new Error("undo refused because the applied target changed");
  if (backup.contentBase64 === null) unlinkSync(target);
  else {
    const before = Buffer.from(backup.contentBase64, "base64");
    if (sha256(before) !== backup.beforeDigest) throw new Error("backup digest mismatch");
    atomicWrite(target, before.toString("utf8"));
  }
  const undoPath = resolve(store.runRoot, "closeout/undo-receipt.json");
  atomicWrite(undoPath, canonicalJson({ schema: "shell-vibes/closeout-undo@1", runId, target: candidate.target, applicationCommit: receipt.applicationCommit, restoredDigest: backup.beforeDigest, undoneAt: new Date().toISOString(), status: "undone" }));
  const commitId = writCommit(root, [candidate.target, `rewrite-loop/runs/${runId}/closeout/undo-receipt.json`], `undo ${runId} closeout`, "shell-vibes/closeout-undo@1");
  return { ok: true, runId, status: "undone", commitId };
}
