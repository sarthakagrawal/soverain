import { execFileSync } from "node:child_process";
import { readFileSync, realpathSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { deploymentArtifactDigest, loadDeploymentEntrypoint } from "./artifacts.ts";
import { sha256, stableJson } from "./util.ts";
import type { DeploymentEntrypoint } from "./model.ts";

export const PI_CONSUMERS = { darwin: "pi-harness-mac", linux: "pi-harness-linux" } as const;
export function piArtifactIdentity(root: string, platform: "darwin" | "linux") {
  const git = (...args: string[]) => execFileSync("git", ["-C", root, ...args], { encoding: "utf8" }).trim();
  if (git("status", "--porcelain")) throw new Error("Pi artifact identity requires a clean canonical candidate");
  return { consumerId: PI_CONSUMERS[platform], consumerDigest: sha256(git("rev-parse", "HEAD:products/pi-harness")), stackTreeDigest: sha256(git("rev-parse", "HEAD^{tree}")) };
}

/** {<Fleet constructs its existing deployment schema from the clean canonical product and actual artifact bytes. It neither selects another stack revision nor activates a deployment. ^contract ^artifact-entrypoint ^canonical-authority>} */
export function packagePiArtifact(options: { root: string; artifact: string; platform: "darwin" | "linux" }): DeploymentEntrypoint {
  const root = realpathSync(options.root); const artifact = realpathSync(options.artifact);
  if (!artifact.startsWith(`${root}/.soverain-dev/`) && !artifact.startsWith(`${root}/fleet/.local/`)) throw new Error("Pi artifact must remain in canonical staging");
  const manifest: DeploymentEntrypoint = { schemaVersion: 1, ...piArtifactIdentity(root, options.platform), artifactDigest: deploymentArtifactDigest(artifact),
    command: options.platform === "darwin" ? ["bin/bun", "lib/cli.js"] : ["bin/bun", "lib/server.js", "/etc/soverain-pi/controller.rn"] };
  writeFileSync(join(artifact, "fleet-entrypoint.json"), stableJson(manifest), { flag: "wx", mode: 0o644 });
  return loadDeploymentEntrypoint({ artifactRoot: artifact, containmentRoot: dirname(artifact), expectedConsumerId: manifest.consumerId, expectedConsumerDigest: manifest.consumerDigest, expectedStackTreeDigest: manifest.stackTreeDigest });
}
if (import.meta.main) {
  const options = JSON.parse(readFileSync(0, "utf8"));
  const root = realpathSync(process.env["SOVERAIN2_ROOT"] ?? "");
  if (realpathSync(options.root) !== root || options.platform !== process.platform) throw new Error("Fleet root or build platform mismatch");
  process.stdout.write(stableJson(packagePiArtifact(options)));
}
