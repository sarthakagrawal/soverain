#!/usr/bin/env bun
import { readFileSync, realpathSync } from "node:fs";
import { join, resolve } from "node:path";
import { spawnSync } from "node:child_process";
import { loadDeploymentEntrypoint } from "./artifacts.ts";
import type { ActiveFleetEpoch } from "./model.ts";
import { readReceipt } from "./receipts.ts";
import { sha256, stableJson } from "./util.ts";

interface AuthorityConfig {
  readonly schemaVersion: 1;
  readonly authorityRoot: string;
  readonly activeDeploymentRoot: string;
  readonly receiptRoot: string;
  readonly activeEpochFile: string;
  readonly runtimeUser: string;
}

if (process.platform !== "linux") throw new Error("Fleet consumer launch is Linux-only.");
if (!process.env["INVOCATION_ID"]) throw new Error("Direct launch refused: consumers must be started by the locked systemd unit.");
const consumerId = Bun.argv[2];
if (!consumerId || !/^[a-z0-9][a-z0-9._-]*$/.test(consumerId)) throw new Error("A valid consumer ID is required.");

const authorityRoot = realpathSync(process.env["SOVERAIN2_ROOT"] ?? "/srv/soverain2");
const config = JSON.parse(readFileSync(join(authorityRoot, "fleet/config/authority.json"), "utf8")) as AuthorityConfig;
const expectedUid = spawnSync("id", ["-u", config.runtimeUser], { encoding: "utf8", timeout: 5_000 });
if (expectedUid.status !== 0 || typeof process.getuid !== "function" || process.getuid() !== Number(expectedUid.stdout.trim())) {
  throw new Error(`Consumer launcher must run as ${config.runtimeUser}.`);
}
const epoch = JSON.parse(readFileSync(config.activeEpochFile, "utf8")) as ActiveFleetEpoch;
if (epoch.schemaVersion !== 1 || !Array.isArray(epoch.deployments) || !Array.isArray(epoch.receiptDigests)) throw new Error("Active fleet epoch is invalid.");
const deployment = epoch.deployments.find((item) => item.consumerId === consumerId);
if (!deployment) throw new Error(`Consumer ${consumerId} is not activated in epoch ${epoch.activationEpoch}.`);

const artifactRoot = join(config.activeDeploymentRoot, epoch.activationEpoch, consumerId);
const manifest = loadDeploymentEntrypoint({
  artifactRoot,
  containmentRoot: config.activeDeploymentRoot,
  expectedConsumerId: consumerId,
  expectedConsumerDigest: deployment.consumerDigest,
  expectedStackTreeDigest: epoch.stackTreeDigest,
});
if (manifest.artifactDigest !== deployment.artifactDigest) throw new Error("Active epoch artifact digest does not match the deployment.");
const receipt = readReceipt(join(config.receiptRoot, epoch.activationEpoch, `${consumerId}.json`));
if (
  receipt.result !== "pass" ||
  receipt.consumerId !== consumerId ||
  receipt.consumerDigest !== deployment.consumerDigest ||
  receipt.stackTreeDigest !== epoch.stackTreeDigest ||
  !epoch.receiptDigests.includes(sha256(stableJson(receipt)))
) {
  throw new Error("Consumer compatibility receipt is missing, stale, or not part of the active epoch.");
}

const executable = resolve(artifactRoot, manifest.command[0]);
const result = spawnSync(executable, manifest.command.slice(1), {
  cwd: artifactRoot,
  stdio: "inherit",
  env: {
    PATH: "/usr/local/bin:/usr/bin:/bin",
    SOVERAIN2_ROOT: config.authorityRoot,
    SOVERAIN_FLEET_EPOCH: epoch.activationEpoch,
  },
});
if (result.error) throw result.error;
process.exit(result.status ?? 1);
