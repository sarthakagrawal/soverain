#!/usr/bin/env bun
import { readFileSync, realpathSync } from "node:fs";
import { join } from "node:path";
import { readReceipt } from "./receipts.ts";
import { loadDeploymentEntrypoint } from "./artifacts.ts";
import { isProtectedPath, loadProtectedManifest, protectedManifestDigest } from "./protected.ts";
import { sha256, stableJson } from "./util.ts";
import type { ActiveFleetEpoch, CompatibilityReceipt } from "./model.ts";
import { execFileSync } from "node:child_process";
import { PI_CONSUMERS } from "./pi-package.ts";

/** {<The pair is exact: one Pi receipt and active artifact per platform. This pure predicate permits negative fixtures without manufacturing an active epoch or installing a receipt. ^contract ^paired-admission>} */
export function verifyPiReceiptPair(receipts: readonly CompatibilityReceipt[], epoch: ActiveFleetEpoch, platform: string, consumer: string): void {
  if (receipts.length !== 2) throw new Error("exactly two Pi receipts required");
  for (const [side, expected] of Object.entries(PI_CONSUMERS)) {
    const matches = receipts.filter(receipt => receipt.consumerId === expected && receipt.environment.platform === side);
    const active = epoch.deployments.find(item => item.consumerId === expected);
    if (matches.length !== 1 || !active || matches[0]!.consumerDigest !== active.consumerDigest || !matches[0]!.evidence.includes(`artifact-sha256:${active.artifactDigest}`)) throw new Error(`Pi ${side} consumer or artifact receipt is missing or stale`);
  }
  if ((platform !== "darwin" && platform !== "linux") || consumer !== PI_CONSUMERS[platform]) throw new Error("executing Pi consumer does not match this platform");
}

/** {<This Fleet-owned command is the Pi admission interface. It reads canonical Fleet types and active-epoch receipts; consumers never reproduce them. No command here activates a candidate. ^contract ^authority>} */
export function admitPi(config: { root: string; activeEpoch: string; receipts: readonly [string, string]; artifact: string; artifactRoot: string; consumer: string }) {
  const root = realpathSync(config.root);
  const manifest = loadProtectedManifest(root);
  const epoch = JSON.parse(readFileSync(config.activeEpoch, "utf8")) as ActiveFleetEpoch;
  if (epoch.schemaVersion !== 1 || !Array.isArray(epoch.receiptDigests)) throw new Error("active Fleet epoch required");
  const head = execFileSync("git", ["-C", root, "rev-parse", "HEAD"], { encoding: "utf8" }).trim();
  const dirty = execFileSync("git", ["-C", root, "status", "--porcelain"], { encoding: "utf8" }).trim();
  if (head !== epoch.candidateRef || dirty !== "") throw new Error("executing canonical stack is dirty or does not match the active candidate");
  const receipts = config.receipts.map(path => readReceipt(path));
  for (const receipt of receipts) {
    if (receipt.result !== "pass" || receipt.activationEpoch !== epoch.activationEpoch || receipt.stackTreeDigest !== epoch.stackTreeDigest || receipt.protectedManifestDigest !== protectedManifestDigest(manifest) || !epoch.receiptDigests.includes(sha256(stableJson(receipt)))) throw new Error("paired compatibility receipt is missing, stale or outside the active epoch");
  }
  /** {<Each platform must attest the actual Pi deployment and its artifact. Another active consumer's passing receipt supplies no evidence for this harness. ^invariant ^paired-admission ^consumer-artifact-binding>} */
  verifyPiReceiptPair(receipts, epoch, process.platform, config.consumer);
  const deployment = epoch.deployments.find(item => item.consumerId === config.consumer);
  if (!deployment || !receipts.some(receipt => receipt.consumerId === deployment.consumerId && receipt.consumerDigest === deployment.consumerDigest)) throw new Error("Pi consumer is not active");
  if (!receipts.some(receipt => receipt.environment.platform === "darwin") || !receipts.some(receipt => receipt.environment.platform === "linux")) throw new Error("paired Mac and Linux receipts required");
  const artifact = loadDeploymentEntrypoint({ artifactRoot: config.artifact, containmentRoot: config.artifactRoot, expectedConsumerId: config.consumer, expectedConsumerDigest: deployment.consumerDigest, expectedStackTreeDigest: epoch.stackTreeDigest });
  if (artifact.artifactDigest !== deployment.artifactDigest) throw new Error("active artifact digest mismatch");
  return { epoch: epoch.activationEpoch, candidateRef: epoch.candidateRef, stackTreeDigest: epoch.stackTreeDigest, protectedManifestDigest: protectedManifestDigest(manifest), artifactDigest: artifact.artifactDigest };
}

if (import.meta.main) {
  const root = realpathSync(process.env["SOVERAIN2_ROOT"] ?? "");
  const operation = process.argv[2];
  if (operation === "writable") {
    const path = process.argv[3]; if (!path || isProtectedPath(path, loadProtectedManifest(root))) throw new Error("protected changes require the receipt-gated controller");
    process.stdout.write("allowed\n");
  } else if (operation === "verify") {
    const config = JSON.parse(readFileSync(0, "utf8"));
    if (realpathSync(config.root) !== root) throw new Error("Fleet root mismatch");
    process.stdout.write(`${JSON.stringify(admitPi(config))}\n`);
  } else throw new Error("unknown Pi admission operation");
}
