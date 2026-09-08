#!/usr/bin/env bun
import { execFileSync, spawnSync } from "node:child_process";
import { readFileSync, realpathSync } from "node:fs";
import { join } from "node:path";
import { deploymentArtifactDigest, loadDeploymentEntrypoint } from "./artifacts.ts";
import { piArtifactIdentity } from "./pi-package.ts";
import { loadProtectedManifest, protectedManifestDigest } from "./protected.ts";
import { writeLocalReceipt } from "./receipts.ts";
import { sha256, stableJson } from "./util.ts";
import type { CompatibilityReceipt } from "./model.ts";

/** {<Canonical Mac artifact verification is confined to this repository. It does not relax the Linux sandbox requirement for external consumers, and it never activates its receipt. ^constraint ^compatibility>} */
export function verifyPiArtifact(options: { root: string; artifact: string; activationEpoch: string }): CompatibilityReceipt {
  const root = realpathSync(options.root);
  const artifact = realpathSync(options.artifact);
  if (process.platform !== "darwin" && process.platform !== "linux") throw new Error("unsupported Pi artifact platform");
  if (!artifact.startsWith(`${root}/.soverain-dev/`) && !artifact.startsWith(`${root}/fleet/.local/`)) throw new Error("Pi artifact must be in canonical staging");
  if (execFileSync("git", ["-C", root, "status", "--porcelain"], { encoding: "utf8" }).trim()) throw new Error("receipt requires a clean canonical candidate");
  const identity = piArtifactIdentity(root, process.platform);
  const entrypoint = loadDeploymentEntrypoint({ artifactRoot: artifact, containmentRoot: join(artifact, ".."), expectedConsumerId: identity.consumerId, expectedConsumerDigest: identity.consumerDigest, expectedStackTreeDigest: identity.stackTreeDigest });
  const tree = execFileSync("git", ["-C", root, "rev-parse", "HEAD^{tree}"], { encoding: "utf8" }).trim();
  const direct = [process.execPath, join(root, "products/pi-harness/tools/verify-artifact.ts"), artifact];
  const quoted = (value: string) => `'${value.replaceAll("'", "'\\''")}'`;
  const containerArtifact = `/external-project/${artifact.slice(root.length + 1)}`;
  const command = process.platform === "darwin" ? direct : [join(root, "fleet/linux/podman/verify-project.sh"), root, root,
    ["/usr/local/bin/bun", "/soverain2/products/pi-harness/tools/verify-artifact.ts", containerArtifact].map(quoted).join(" ")];
  const result = spawnSync(command[0]!, command.slice(1), { cwd: root, env: { ...process.env, SOVERAIN2_ROOT: root }, encoding: "utf8", timeout: 900000, maxBuffer: 4 * 1024 * 1024 });
  const after = loadDeploymentEntrypoint({ artifactRoot: artifact, containmentRoot: join(artifact, ".."), expectedConsumerId: identity.consumerId, expectedConsumerDigest: identity.consumerDigest, expectedStackTreeDigest: identity.stackTreeDigest });
  if (stableJson(after) !== stableJson(entrypoint) || stableJson(piArtifactIdentity(root, process.platform)) !== stableJson(identity)) throw new Error("artifact or canonical source changed during verification");
  const receipt: CompatibilityReceipt = {
    schemaVersion: 1, activationEpoch: options.activationEpoch, consumerId: identity.consumerId, consumerDigest: identity.consumerDigest,
    stackTreeDigest: sha256(tree), protectedManifestDigest: protectedManifestDigest(loadProtectedManifest(root)),
    environment: { platform: process.platform, architecture: process.arch, runtime: `bun-${Bun.version}`, sandbox: process.platform === "darwin" ? "canonical-macos" : "linux-rootless-podman" },
    command, result: result.status === 0 ? "pass" : "fail", observedAt: new Date().toISOString(),
    evidence: [`artifact-sha256:${deploymentArtifactDigest(artifact)}`, `verification-output-sha256:${sha256(`${result.stdout ?? ""}${result.stderr ?? ""}`)}`, `${result.stdout ?? ""}${result.stderr ?? ""}`.slice(-16000)],
  };
  return receipt;
}
if (import.meta.main) {
  const options = JSON.parse(readFileSync(0, "utf8"));
  const root = realpathSync(process.env["SOVERAIN2_ROOT"] ?? "");
  if (realpathSync(options.root) !== root) throw new Error("Fleet root mismatch");
  const receipt = verifyPiArtifact(options);
  const path = writeLocalReceipt(receipt, root);
  process.stdout.write(stableJson({ receipt, path })); process.exitCode = receipt.result === "pass" ? 0 : 1;
}
