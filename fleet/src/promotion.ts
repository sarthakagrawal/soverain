import { cpSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { spawnSync } from "node:child_process";
import type { ActiveFleetEpoch, CompatibilityReceipt, DeploymentEntrypoint, FleetSnapshot } from "./model.ts";
import { loadDeploymentEntrypoint } from "./artifacts.ts";
import { gateCandidate, formatGateResult } from "./gate.ts";
import { readReceipt } from "./receipts.ts";
import { REPO_ROOT, sha256, stableJson } from "./util.ts";
import { consumerDigestForProject } from "./verify.ts";

interface AuthorityConfig {
  readonly schemaVersion: 1;
  readonly authorityRoot: string;
  readonly candidateRoot: string;
  readonly stagingRoot: string;
  readonly activeDeploymentRoot: string;
  readonly receiptRoot: string;
  readonly activeEpochFile: string;
}

function readConfig(root: string): AuthorityConfig {
  return JSON.parse(readFileSync(join(root, "fleet/config/authority.json"), "utf8")) as AuthorityConfig;
}

function git(root: string, args: readonly string[]) {
  return spawnSync("git", ["-C", root, ...args], { encoding: "utf8", timeout: 120_000 });
}

function treeDigest(root: string, ref: string): string {
  const result = git(root, ["rev-parse", `${ref}^{tree}`]);
  if (result.status !== 0) throw new Error((result.stderr || result.stdout).trim());
  return sha256(result.stdout.trim());
}

function loadReceipts(paths: readonly string[]): readonly CompatibilityReceipt[] {
  return paths.map((path) => readReceipt(resolve(path)));
}

export function promote(options: {
  readonly root?: string;
  readonly candidatePath: string;
  readonly candidateRef: string;
  readonly base: string;
  readonly submitter: "agent" | "human";
  readonly snapshot: FleetSnapshot;
  readonly receiptPaths: readonly string[];
  readonly dryRun?: boolean;
}): { ok: boolean; message: string } {
  const controlRoot = resolve(options.root ?? REPO_ROOT);
  const config = readConfig(controlRoot);
  if (process.platform !== "linux") return { ok: false, message: "Promotion is Linux-only; macOS is static-analysis and kit-development only." };
  if (typeof process.getuid !== "function" || process.getuid() !== 0) {
    return { ok: false, message: "Promotion broker must run as root from the locked systemd unit." };
  }
  const authority = config.authorityRoot;
  const lock = "/run/soverain-fleet/promotion.lock";
  try {
    mkdirSync(lock, { mode: 0o700 });
  } catch {
    return { ok: false, message: "Another promotion is active or the promotion lock cannot be created." };
  }
  try {
    const candidatePath = resolve(options.candidatePath);
    const candidateRoot = resolve(config.candidateRoot);
    if (candidatePath === authority || !candidatePath.startsWith(`${candidateRoot}/`)) {
      return { ok: false, message: `Candidate must be a non-authority worktree below ${candidateRoot}.` };
    }
    const candidateHead = git(candidatePath, ["rev-parse", "HEAD"]);
    if (candidateHead.status !== 0 || candidateHead.stdout.trim() !== options.candidateRef) {
      return { ok: false, message: "Candidate worktree HEAD does not equal the requested candidate ref." };
    }
    const authorityHead = git(authority, ["rev-parse", "HEAD"]);
    if (authorityHead.status !== 0 || authorityHead.stdout.trim() !== options.base) {
      return { ok: false, message: "Promotion base must be the exact current active-authority HEAD." };
    }
    const ancestry = git(candidatePath, ["merge-base", "--is-ancestor", options.base, options.candidateRef]);
    if (ancestry.status !== 0) return { ok: false, message: "Candidate is not descended from the active authority HEAD." };
    const candidateTreeDigest = treeDigest(candidatePath, "HEAD");
    const receipts = loadReceipts(options.receiptPaths);
    const affected = options.snapshot.projects.filter((project) =>
      project.id !== "soverain2" &&
      project.acceptanceCommand !== null &&
      ["linked", "integrated", "operational"].includes(project.usageLevel)
    );
    const receiptErrors: string[] = [];
    for (const project of affected) {
      const receipt = receipts.find((item) => item.consumerId === project.id);
      if (!receipt) receiptErrors.push(`Missing compatibility receipt for ${project.id}.`);
      else if (receipt.stackTreeDigest !== candidateTreeDigest) receiptErrors.push(`Receipt for ${project.id} targets a different candidate tree.`);
      else if (receipt.consumerDigest !== consumerDigestForProject(project)) receiptErrors.push(`Receipt for ${project.id} is stale because the consumer digest changed.`);
      else if (receipt.result !== "pass") receiptErrors.push(`Receipt for ${project.id} is ${receipt.result}, not pass.`);
    }
    if (receiptErrors.length > 0) return { ok: false, message: receiptErrors.join("\n") };

    const deployments: { artifactRoot: string; manifest: DeploymentEntrypoint; receipt: CompatibilityReceipt }[] = [];
    try {
      for (const project of affected) {
        const receipt = receipts.find((item) => item.consumerId === project.id)!;
        const artifactRoot = join(config.stagingRoot, options.candidateRef, project.id);
        deployments.push({
          artifactRoot,
          receipt,
          manifest: loadDeploymentEntrypoint({
            artifactRoot,
            containmentRoot: config.stagingRoot,
            expectedConsumerId: project.id,
            expectedConsumerDigest: receipt.consumerDigest,
            expectedStackTreeDigest: candidateTreeDigest,
          }),
        });
      }
    } catch (error) {
      return { ok: false, message: `Staged deployment validation failed: ${error instanceof Error ? error.message : String(error)}` };
    }

    const gate = gateCandidate({
      root: candidatePath,
      base: options.base,
      submitter: options.submitter,
      snapshot: options.snapshot,
      runFullSuite: true,
      requireRatification: true,
    });
    if (!gate.ok) return { ok: false, message: formatGateResult(gate) };
    const authorityClean = git(authority, ["status", "--porcelain=v1", "--untracked-files=all"]);
    if (authorityClean.status !== 0 || authorityClean.stdout.trim() !== "") {
      return { ok: false, message: "Active authority is dirty or unreadable; promotion is refused." };
    }
    if (options.dryRun) return { ok: true, message: "Promotion dry run passed; the active authority and staged deployments were not changed." };

    const activationEpoch = `${new Date().toISOString().replace(/[:.]/g, "-")}-${options.candidateRef.slice(0, 12)}`;
    const pendingDeploymentRoot = join(config.activeDeploymentRoot, `.candidate-${activationEpoch}`);
    const finalDeploymentRoot = join(config.activeDeploymentRoot, activationEpoch);
    const pendingReceiptRoot = join(config.receiptRoot, `.candidate-${activationEpoch}`);
    const finalReceiptRoot = join(config.receiptRoot, activationEpoch);
    const pendingEpochFile = `${config.activeEpochFile}.candidate-${activationEpoch}`;
    mkdirSync(config.activeDeploymentRoot, { recursive: true, mode: 0o750 });
    mkdirSync(config.receiptRoot, { recursive: true, mode: 0o750 });
    mkdirSync(pendingDeploymentRoot, { mode: 0o750 });
    mkdirSync(pendingReceiptRoot, { mode: 0o750 });
    try {
      for (const deployment of deployments) {
        const destination = join(pendingDeploymentRoot, deployment.manifest.consumerId);
        cpSync(deployment.artifactRoot, destination, { recursive: true, errorOnExist: true, force: false });
        loadDeploymentEntrypoint({
          artifactRoot: destination,
          containmentRoot: pendingDeploymentRoot,
          expectedConsumerId: deployment.manifest.consumerId,
          expectedConsumerDigest: deployment.manifest.consumerDigest,
          expectedStackTreeDigest: candidateTreeDigest,
        });
        writeFileSync(join(pendingReceiptRoot, `${deployment.manifest.consumerId}.json`), stableJson(deployment.receipt), { encoding: "utf8", mode: 0o640 });
      }

      const epoch: ActiveFleetEpoch = {
        schemaVersion: 1,
        activationEpoch,
        candidateRef: options.candidateRef,
        stackTreeDigest: candidateTreeDigest,
        receiptDigests: deployments.map((deployment) => sha256(stableJson(deployment.receipt))).sort(),
        deployments: deployments.map((deployment) => ({
          consumerId: deployment.manifest.consumerId,
          consumerDigest: deployment.manifest.consumerDigest,
          artifactDigest: deployment.manifest.artifactDigest,
        })).sort((a, b) => a.consumerId.localeCompare(b.consumerId)),
        activatedAt: new Date().toISOString(),
      };
      mkdirSync(dirname(config.activeEpochFile), { recursive: true });
      writeFileSync(pendingEpochFile, stableJson(epoch), { encoding: "utf8", mode: 0o644 });

      const merge = git(authority, ["merge", "--ff-only", options.candidateRef]);
      if (merge.status !== 0) return { ok: false, message: `Fast-forward promotion failed: ${(merge.stderr || merge.stdout).trim()}` };
      renameSync(pendingDeploymentRoot, finalDeploymentRoot);
      renameSync(pendingReceiptRoot, finalReceiptRoot);
      renameSync(pendingEpochFile, config.activeEpochFile);
      return { ok: true, message: `Activated epoch ${epoch.activationEpoch} with ${epoch.deployments.length} coordinated deployments.` };
    } finally {
      rmSync(pendingDeploymentRoot, { recursive: true, force: true });
      rmSync(pendingReceiptRoot, { recursive: true, force: true });
      rmSync(pendingEpochFile, { force: true });
    }
  } finally {
    rmSync(lock, { recursive: true, force: true });
  }
}
