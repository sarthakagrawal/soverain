import { lstatSync, readFileSync, readdirSync, realpathSync } from "node:fs";
import { basename, join, relative, resolve } from "node:path";
import type { DeploymentEntrypoint } from "./model.ts";
import { normalizePath, sha256, stableJson } from "./util.ts";

const DIGEST = /^[0-9a-f]{64}$/;
const ENTRYPOINT = "fleet-entrypoint.json";

function containedPath(root: string, path: string): boolean {
  return path === root || path.startsWith(`${root}/`);
}

export function deploymentArtifactDigest(root: string): string {
  const actualRoot = realpathSync(root);
  const entries: { path: string; mode: number; size: number; digest: string }[] = [];
  let seen = 0;
  const walk = (directory: string) => {
    for (const name of readdirSync(directory).sort()) {
      seen += 1;
      if (seen > 100_000) throw new Error("Deployment artifact exceeds the 100,000-entry safety limit.");
      const path = join(directory, name);
      const stat = lstatSync(path);
      if (stat.isSymbolicLink()) throw new Error(`Deployment artifact contains a prohibited symlink: ${normalizePath(relative(actualRoot, path))}`);
      if (stat.isDirectory()) {
        walk(path);
        continue;
      }
      if (!stat.isFile()) throw new Error(`Deployment artifact contains a non-regular entry: ${normalizePath(relative(actualRoot, path))}`);
      const relativePath = normalizePath(relative(actualRoot, path));
      if (relativePath === ENTRYPOINT) continue;
      entries.push({
        path: relativePath,
        mode: stat.mode & 0o777,
        size: stat.size,
        digest: sha256(readFileSync(path)),
      });
    }
  };
  walk(actualRoot);
  return sha256(stableJson(entries));
}

export function loadDeploymentEntrypoint(options: {
  readonly artifactRoot: string;
  readonly containmentRoot: string;
  readonly expectedConsumerId?: string;
  readonly expectedConsumerDigest?: string;
  readonly expectedStackTreeDigest?: string;
}): DeploymentEntrypoint {
  const containmentRoot = realpathSync(resolve(options.containmentRoot));
  const artifactRoot = realpathSync(resolve(options.artifactRoot));
  if (!containedPath(containmentRoot, artifactRoot) || artifactRoot === containmentRoot) {
    throw new Error(`Deployment artifact ${artifactRoot} escapes its configured staging or active root.`);
  }
  const manifestPath = join(artifactRoot, ENTRYPOINT);
  const stat = lstatSync(manifestPath);
  if (!stat.isFile() || stat.isSymbolicLink()) throw new Error(`${ENTRYPOINT} must be a regular file.`);
  const value = JSON.parse(readFileSync(manifestPath, "utf8")) as Partial<DeploymentEntrypoint>;
  if (
    value.schemaVersion !== 1 ||
    typeof value.consumerId !== "string" || !/^[a-z0-9][a-z0-9._-]*$/.test(value.consumerId) ||
    typeof value.consumerDigest !== "string" || !DIGEST.test(value.consumerDigest) ||
    typeof value.stackTreeDigest !== "string" || !DIGEST.test(value.stackTreeDigest) ||
    typeof value.artifactDigest !== "string" || !DIGEST.test(value.artifactDigest) ||
    !Array.isArray(value.command) || value.command.length === 0 || value.command.some((part) => typeof part !== "string" || part.includes("\0"))
  ) {
    throw new Error(`${ENTRYPOINT} is invalid.`);
  }
  const manifest = value as DeploymentEntrypoint;
  if (options.expectedConsumerId && manifest.consumerId !== options.expectedConsumerId) throw new Error("Deployment consumer ID does not match the registered consumer.");
  if (options.expectedConsumerDigest && manifest.consumerDigest !== options.expectedConsumerDigest) throw new Error("Deployment consumer digest is stale.");
  if (options.expectedStackTreeDigest && manifest.stackTreeDigest !== options.expectedStackTreeDigest) throw new Error("Deployment stack tree digest targets another candidate.");
  const executable = resolve(artifactRoot, manifest.command[0]);
  if (!containedPath(artifactRoot, executable) || executable === artifactRoot) throw new Error("Deployment command must resolve to a file inside the artifact.");
  const executableStat = lstatSync(executable);
  if (!executableStat.isFile() || executableStat.isSymbolicLink() || (executableStat.mode & 0o111) === 0) {
    throw new Error(`Deployment command ${basename(executable)} must be a regular executable file.`);
  }
  const digest = deploymentArtifactDigest(artifactRoot);
  if (digest !== manifest.artifactDigest) throw new Error(`Deployment artifact digest mismatch: expected ${manifest.artifactDigest}, observed ${digest}.`);
  return manifest;
}
