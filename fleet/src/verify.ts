import { existsSync, realpathSync } from "node:fs";
import { join, resolve } from "node:path";
import { spawnSync } from "node:child_process";
import type { CompatibilityReceipt, FleetSnapshot, ProjectRecord } from "./model.ts";
import { loadProtectedManifest, protectedManifestDigest } from "./protected.ts";
import { DEFAULT_DEV_ROOT, REPO_ROOT, sha256, stableJson } from "./util.ts";

function gitTreeDigest(root: string): string {
  const result = spawnSync("git", ["-C", root, "rev-parse", "HEAD^{tree}"], { encoding: "utf8", timeout: 30_000 });
  if (result.status !== 0) throw new Error(`Cannot resolve stack tree: ${(result.stderr || result.stdout).trim()}`);
  return sha256(result.stdout.trim());
}

export function consumerDigestForProject(project: ProjectRecord): string {
  return sha256(stableJson({
    id: project.id,
    manifests: project.manifests,
    evidence: project.evidence.map((item) => ({ path: item.logicalPath, line: item.line, digest: item.digest })),
    violations: project.violations,
    acceptanceCommand: project.acceptanceCommand,
  }));
}

function actualProjectPath(project: ProjectRecord, devRoot: string): string {
  const prefix = "$DEV_ROOT/";
  if (!project.logicalPath.startsWith(prefix)) throw new Error(`Project ${project.id} is not a direct dev-root entry.`);
  const suffix = project.logicalPath.slice(prefix.length);
  const path = resolve(devRoot, suffix);
  if (!existsSync(path)) throw new Error(`Project path does not exist: ${path}`);
  const root = realpathSync(devRoot);
  const actual = realpathSync(path);
  if (actual !== root && !actual.startsWith(`${root}/`)) {
    throw new Error(`Project ${project.id} resolves outside the dev root and is not an approved build-brief verification target.`);
  }
  return actual;
}

export function verifyProject(options: {
  readonly snapshot: FleetSnapshot;
  readonly projectId: string;
  readonly devRoot?: string;
  readonly authorityRoot?: string;
  readonly epoch?: string;
}): CompatibilityReceipt {
  const project = options.snapshot.projects.find((item) => item.id === options.projectId);
  if (!project) throw new Error(`Unknown fleet project: ${options.projectId}`);
  const authorityRoot = realpathSync(options.authorityRoot ?? REPO_ROOT);
  const manifest = loadProtectedManifest(authorityRoot);
  const command = project.acceptanceCommand ? ["sh", "-lc", project.acceptanceCommand] : [];
  const base = {
    schemaVersion: 1 as const,
    activationEpoch: options.epoch ?? `candidate-${new Date().toISOString().replace(/[:.]/g, "-")}`,
    consumerId: project.id,
    consumerDigest: consumerDigestForProject(project),
    stackTreeDigest: gitTreeDigest(authorityRoot),
    protectedManifestDigest: protectedManifestDigest(manifest),
    command,
    observedAt: new Date().toISOString(),
  };
  if (process.platform !== "linux") {
    return {
      ...base,
      environment: {
        platform: process.platform,
        architecture: process.arch,
        runtime: `bun-${Bun.version}`,
        sandbox: "static-only",
      },
      result: "blocked",
      evidence: ["macOS policy permits static inspection only; no external project code was executed."],
    };
  }
  if (!project.acceptanceCommand) {
    return {
      ...base,
      environment: {
        platform: process.platform,
        architecture: process.arch,
        runtime: `bun-${Bun.version}`,
        sandbox: "linux-rootless-podman",
      },
      result: "blocked",
      evidence: ["No project-specific acceptance command is registered."],
    };
  }
  const projectPath = actualProjectPath(project, options.devRoot ?? DEFAULT_DEV_ROOT);
  const script = join(authorityRoot, "fleet/linux/podman/verify-project.sh");
  const result = spawnSync(script, [projectPath, authorityRoot, project.acceptanceCommand], {
    encoding: "utf8",
    timeout: 1_800_000,
    env: {
      PATH: process.env["PATH"] ?? "/usr/bin:/bin",
      SOVERAIN2_ROOT: authorityRoot,
      ...(process.env["SOVERAIN_VERIFY_IMAGE"] ? { SOVERAIN_VERIFY_IMAGE: process.env["SOVERAIN_VERIFY_IMAGE"] } : {}),
    },
  });
  return {
    ...base,
    environment: {
      platform: process.platform,
      architecture: process.arch,
      runtime: `bun-${Bun.version}`,
      sandbox: "linux-rootless-podman",
    },
    result: result.status === 0 ? "pass" : "fail",
    evidence: [`sandbox exit: ${result.status ?? "unknown"}`, `${result.stdout ?? ""}${result.stderr ?? ""}`.slice(-4_000)],
  };
}
