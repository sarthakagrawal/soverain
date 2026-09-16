import { randomUUID } from "node:crypto";
import {
  existsSync,
  lstatSync,
  mkdirSync,
  readFileSync,
  realpathSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { join, relative, resolve, sep } from "node:path";
import { spawnSync } from "node:child_process";
import type {
  CandidateCompatibilityReceipt,
  CompatibilityReceipt,
  FleetSnapshot,
  ProjectRecord,
  ProtectedCandidateBinding,
} from "./model.ts";
import { authorityPackageSet } from "./authority-packages.ts";
import {
  canonicalCandidateSourceDigest,
  loadProtectedChangeManifest,
  protectedChangeManifestDigest,
  verifyProtectedChange,
} from "./protected-change.ts";
import { loadProtectedManifest, protectedManifestDigest } from "./protected.ts";
import { DEFAULT_DEV_ROOT, normalizePath, REPO_ROOT, sha256, stableJson } from "./util.ts";

const HEX = /^[0-9a-f]{64}$/;
const COMMIT = /^[0-9a-f]{40,64}$/;
const IMAGE = /^(?:sha256:[0-9a-f]{64}|[^\s@]+@sha256:[0-9a-f]{64})$/;

interface GitIdentity {
  readonly commit: string;
  readonly treeDigest: string;
}

interface CleanAuthorityBinding {
  readonly kind: "commit";
  readonly commit: string;
  readonly treeDigest: string;
  readonly authoritySourceDigest: string;
}

type AuthorityBinding = CleanAuthorityBinding | ({ readonly kind: "protected-candidate" } & ProtectedCandidateBinding);

interface DependencyBundleManifest {
  readonly schema: "fleet-dependency-bundle@1";
  readonly consumer: {
    readonly id: string;
    readonly digest: string;
    readonly commit: string;
    readonly treeDigest: string;
  };
  readonly authority: AuthorityBinding;
  readonly authorityPackages: {
    readonly digest: string;
    readonly resolution: "canonical-read-only-links";
    readonly dependencyArchive: "excluded";
  };
  readonly protectedManifestDigest: string;
  readonly packageManager: "bun" | "npm";
  readonly packageJsonDigest: string;
  readonly lockfile: { readonly path: "bun.lock" | "package-lock.json"; readonly sha256: string };
  readonly verifierImage: string;
  readonly archive: { readonly path: "dependencies.tar"; readonly sha256: string };
  readonly lifecycleScripts: "disabled";
  readonly preparedAt: string;
}

interface WorkloadIdentity {
  readonly platform: "linux";
  readonly architecture: string;
  readonly runtime: string;
}

function git(root: string, args: readonly string[]) {
  return spawnSync("git", ["-C", root, ...args], {
    encoding: "utf8",
    timeout: 60_000,
    env: {
      ...process.env,
      GIT_CONFIG_NOSYSTEM: "1",
      GIT_CONFIG_GLOBAL: "/dev/null",
    },
  });
}

function cleanGitIdentity(root: string, label: string): GitIdentity {
  const top = git(root, ["rev-parse", "--show-toplevel"]);
  if (top.status !== 0 || realpathSync(top.stdout.trim()) !== realpathSync(root)) throw new Error(`${label} must be a Git worktree root.`);
  const status = git(root, ["status", "--porcelain=v1", "--untracked-files=all"]);
  if (status.status !== 0 || status.stdout.trim() !== "") throw new Error(`${label} must be a clean exact Git checkout.`);
  const commit = git(root, ["rev-parse", "HEAD"]);
  const tree = git(root, ["rev-parse", "HEAD^{tree}"]);
  if (commit.status !== 0 || tree.status !== 0 || !COMMIT.test(commit.stdout.trim())) throw new Error(`Cannot resolve ${label} Git identity.`);
  return { commit: commit.stdout.trim(), treeDigest: sha256(tree.stdout.trim()) };
}

export function cleanAuthoritySourceDigest(root = REPO_ROOT): string {
  return cleanGitIdentity(realpathSync(root), "Authority").treeDigest;
}

function candidateBinding(root: string, changeId: string): ProtectedCandidateBinding {
  const check = verifyProtectedChange({ root, changeId, requireArtifacts: false });
  if (!check.ok) throw new Error(`Candidate identity check failed:\n${check.errors.join("\n")}`);
  const manifest = loadProtectedChangeManifest(join(root, "fleet/protected-changes", changeId, "manifest.json"));
  return {
    changeId,
    baseCommit: manifest.repository.baseCommit,
    manifestDigest: protectedChangeManifestDigest(manifest),
    candidateDigest: manifest.candidateDigest,
    authoritySourceDigest: canonicalCandidateSourceDigest(root, manifest),
    expiresAt: manifest.expiresAt,
  };
}

function authorityBinding(root: string, changeId?: string): AuthorityBinding {
  if (changeId) return { kind: "protected-candidate", ...candidateBinding(root, changeId) };
  const identity = cleanGitIdentity(root, "Authority");
  return { kind: "commit", ...identity, authoritySourceDigest: identity.treeDigest };
}

function sameAuthority(left: AuthorityBinding, right: AuthorityBinding): boolean {
  return stableJson(left) === stableJson(right);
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
  if (actual !== root && !actual.startsWith(`${root}/`)) throw new Error(`Project ${project.id} resolves outside the dev root.`);
  return actual;
}

function pinnedImage(): string {
  const image = process.env["SOVERAIN_VERIFY_IMAGE"] ?? "";
  if (!IMAGE.test(image)) throw new Error("SOVERAIN_VERIFY_IMAGE must be an immutable SHA-256 image identity.");
  return image;
}

function packageIdentity(projectRoot: string): {
  readonly manager: "bun" | "npm";
  readonly packageJsonDigest: string;
  readonly lockfile: { readonly path: "bun.lock" | "package-lock.json"; readonly sha256: string };
} {
  const packagePath = join(projectRoot, "package.json");
  if (!existsSync(packagePath) || !lstatSync(packagePath).isFile()) throw new Error("Consumer package.json is missing.");
  const bunLock = join(projectRoot, "bun.lock");
  const npmLock = join(projectRoot, "package-lock.json");
  if (existsSync(bunLock) === existsSync(npmLock)) throw new Error("Consumer must have exactly one supported lockfile.");
  const lockfile = existsSync(bunLock)
    ? { path: "bun.lock" as const, sha256: sha256(readFileSync(bunLock)) }
    : { path: "package-lock.json" as const, sha256: sha256(readFileSync(npmLock)) };
  return {
    manager: lockfile.path === "bun.lock" ? "bun" : "npm",
    packageJsonDigest: sha256(readFileSync(packagePath)),
    lockfile,
  };
}

function assertCandidateConsumerEligible(project: ProjectRecord): void {
  if (project.violations.length > 0) throw new Error(`Project ${project.id} has unresolved authority violations: ${project.violations.join(" | ")}`);
}

function localArtifactDirectory(root: string, parts: readonly string[], create: boolean): string {
  if (parts.length === 0 || parts.some((part) => !/^[A-Za-z0-9._@+-]+$/.test(part))) throw new Error("Local artifact path is invalid.");
  const base = realpathSync(root);
  let cursor = base;
  for (const part of parts) {
    cursor = join(cursor, part);
    if (!existsSync(cursor)) {
      if (!create) throw new Error(`Local artifact directory is missing: ${cursor}`);
      mkdirSync(cursor, { mode: 0o700 });
    }
    if (lstatSync(cursor).isSymbolicLink() || !lstatSync(cursor).isDirectory()) throw new Error(`Local artifact directory is unsafe: ${cursor}`);
    const actual = realpathSync(cursor);
    if (actual !== base && !actual.startsWith(`${base}${sep}`)) throw new Error("Local artifact directory escapes the authority root.");
  }
  return cursor;
}

function workloadIdentity(stdout: string, nonce: string): WorkloadIdentity {
  const prefix = `FLEET_EXECUTION_METADATA\t${nonce}\t`;
  const lines = stdout.split(/\r?\n/).filter((line) => line.startsWith(prefix));
  if (lines.length !== 1) throw new Error("Verifier did not report one exact workload identity.");
  const parts = lines[0]!.split("\t");
  if (parts.length !== 6 || parts[2] !== "linux" || parts.slice(3).some((part) => part.length === 0 || /[\r\n\t]/.test(part))) throw new Error("Verifier workload identity is invalid.");
  return { platform: "linux", architecture: parts[3]!, runtime: `bun-${parts[4]};node-${parts[5]};shell-/bin/sh-ceu` };
}

function writeVerificationLog(options: {
  readonly root: string;
  readonly candidate: ProtectedCandidateBinding;
  readonly project: ProjectRecord;
  readonly projectGit: GitIdentity;
  readonly command: readonly string[];
  readonly dependencyBundle: {
    readonly manifestSha256: string;
    readonly archiveSha256: string;
    readonly authorityPackagesDigest: string;
  };
  readonly verifierImage: string;
  readonly executionNonce: string;
  readonly exitCode: number | null;
  readonly signal: string | null;
  readonly stdout: string;
  readonly stderr: string;
  readonly observedAt: string;
}): { readonly path: string; readonly sha256: string; readonly outputDigest: string } {
  const outputDigest = sha256(`${options.stdout}\0${options.stderr}`);
  const record = {
    schema: "fleet-candidate-verification-log@1",
    changeId: options.candidate.changeId,
    authoritySourceDigest: options.candidate.authoritySourceDigest,
    consumerId: options.project.id,
    consumerDigest: consumerDigestForProject(options.project),
    consumerCommit: options.projectGit.commit,
    command: options.command,
    dependencyBundle: options.dependencyBundle,
    verifierImage: options.verifierImage,
    executionNonce: options.executionNonce,
    exitCode: options.exitCode,
    signal: options.signal,
    outputDigest,
    observedAt: options.observedAt,
    stdout: options.stdout,
    stderr: options.stderr,
  };
  const bytes = stableJson(record);
  const digest = sha256(bytes);
  const logicalPath = `fleet/.local/verification-logs/${options.candidate.changeId}/${options.project.id}/${digest}.json`;
  const directory = localArtifactDirectory(options.root, ["fleet", ".local", "verification-logs", options.candidate.changeId, options.project.id], true);
  const path = join(directory, `${digest}.json`);
  if (existsSync(path)) {
    if (readFileSync(path, "utf8") !== bytes) throw new Error("Verification log path contains different bytes.");
  } else {
    writeFileSync(path, bytes, { encoding: "utf8", mode: 0o600, flag: "wx" });
  }
  return { path: logicalPath, sha256: digest, outputDigest };
}

function bundleRoot(root: string, authority: AuthorityBinding, consumerId: string): string {
  return localArtifactDirectory(root, ["fleet", ".local", "dependency-bundles", authority.authoritySourceDigest, consumerId], false);
}

function exactKeys(value: Record<string, unknown>, keys: readonly string[], label: string): void {
  const actual = Object.keys(value).sort();
  const expected = [...keys].sort();
  if (actual.length !== expected.length || actual.some((key, index) => key !== expected[index])) throw new Error(`${label} has unexpected or missing fields.`);
}

function object(value: unknown, label: string): Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) throw new Error(`${label} must be an object.`);
  return value as Record<string, unknown>;
}

function parseAuthority(value: unknown): AuthorityBinding {
  const record = object(value, "dependency authority");
  if (record.kind === "commit") {
    exactKeys(record, ["kind", "commit", "treeDigest", "authoritySourceDigest"], "dependency authority");
    if (typeof record.commit !== "string" || !COMMIT.test(record.commit) || typeof record.treeDigest !== "string" || !HEX.test(record.treeDigest) || record.authoritySourceDigest !== record.treeDigest) throw new Error("Commit authority binding is invalid.");
    return record as unknown as CleanAuthorityBinding;
  }
  exactKeys(record, ["kind", "changeId", "baseCommit", "manifestDigest", "candidateDigest", "authoritySourceDigest", "expiresAt"], "dependency authority");
  if (record.kind !== "protected-candidate" || typeof record.changeId !== "string" || typeof record.baseCommit !== "string" || !COMMIT.test(record.baseCommit)) throw new Error("Protected candidate authority binding is invalid.");
  for (const key of ["manifestDigest", "candidateDigest", "authoritySourceDigest"] as const) if (typeof record[key] !== "string" || !HEX.test(record[key])) throw new Error("Protected candidate authority digest is invalid.");
  if (typeof record.expiresAt !== "string" || !Number.isFinite(Date.parse(record.expiresAt))) throw new Error("Protected candidate authority expiry is invalid.");
  return record as unknown as AuthorityBinding;
}

function parseBundle(value: unknown): DependencyBundleManifest {
  const record = object(value, "dependency bundle");
  exactKeys(record, ["schema", "consumer", "authority", "authorityPackages", "protectedManifestDigest", "packageManager", "packageJsonDigest", "lockfile", "verifierImage", "archive", "lifecycleScripts", "preparedAt"], "dependency bundle");
  if (record.schema !== "fleet-dependency-bundle@1") throw new Error("Unsupported dependency bundle schema.");
  const consumer = object(record.consumer, "dependency consumer");
  exactKeys(consumer, ["id", "digest", "commit", "treeDigest"], "dependency consumer");
  if (typeof consumer.id !== "string" || typeof consumer.digest !== "string" || !HEX.test(consumer.digest) || typeof consumer.commit !== "string" || !COMMIT.test(consumer.commit) || typeof consumer.treeDigest !== "string" || !HEX.test(consumer.treeDigest)) throw new Error("Dependency consumer binding is invalid.");
  const authority = parseAuthority(record.authority);
  const authorityPackages = object(record.authorityPackages, "dependency authority packages");
  exactKeys(authorityPackages, ["digest", "resolution", "dependencyArchive"], "dependency authority packages");
  if (typeof authorityPackages.digest !== "string" || !HEX.test(authorityPackages.digest) || authorityPackages.resolution !== "canonical-read-only-links" || authorityPackages.dependencyArchive !== "excluded") throw new Error("Dependency authority package binding is invalid.");
  if (typeof record.protectedManifestDigest !== "string" || !HEX.test(record.protectedManifestDigest)) throw new Error("Dependency protected manifest digest is invalid.");
  if (!["bun", "npm"].includes(record.packageManager as string) || typeof record.packageJsonDigest !== "string" || !HEX.test(record.packageJsonDigest)) throw new Error("Dependency package identity is invalid.");
  const lockfile = object(record.lockfile, "dependency lockfile");
  exactKeys(lockfile, ["path", "sha256"], "dependency lockfile");
  if (!["bun.lock", "package-lock.json"].includes(lockfile.path as string) || typeof lockfile.sha256 !== "string" || !HEX.test(lockfile.sha256)) throw new Error("Dependency lockfile is invalid.");
  const archive = object(record.archive, "dependency archive");
  exactKeys(archive, ["path", "sha256"], "dependency archive");
  if (archive.path !== "dependencies.tar" || typeof archive.sha256 !== "string" || !HEX.test(archive.sha256)) throw new Error("Dependency archive identity is invalid.");
  if (typeof record.verifierImage !== "string" || !IMAGE.test(record.verifierImage) || record.lifecycleScripts !== "disabled") throw new Error("Dependency preparation contract is invalid.");
  if (typeof record.preparedAt !== "string" || !Number.isFinite(Date.parse(record.preparedAt))) throw new Error("Dependency preparedAt is invalid.");
  return { ...record, consumer, authority, authorityPackages, lockfile, archive } as unknown as DependencyBundleManifest;
}

function validateBundle(options: {
  readonly root: string;
  readonly authority: AuthorityBinding;
  readonly project: ProjectRecord;
  readonly projectPath: string;
  readonly projectGit: GitIdentity;
  readonly image: string;
}): { readonly root: string; readonly path: string; readonly digest: string; readonly archiveDigest: string; readonly authorityPackagesDigest: string } {
  const root = bundleRoot(options.root, options.authority, options.project.id);
  const manifestPath = join(root, "manifest.json");
  const archivePath = join(root, "dependencies.tar");
  if (!existsSync(manifestPath) || !existsSync(archivePath) || !lstatSync(manifestPath).isFile() || !lstatSync(archivePath).isFile()) throw new Error(`Dependency bundle is incomplete: ${root}`);
  const manifestBytes = readFileSync(manifestPath);
  const manifest = parseBundle(JSON.parse(manifestBytes.toString("utf8")));
  const packages = packageIdentity(options.projectPath);
  if (manifest.consumer.id !== options.project.id || manifest.consumer.digest !== consumerDigestForProject(options.project) || manifest.consumer.commit !== options.projectGit.commit || manifest.consumer.treeDigest !== options.projectGit.treeDigest) throw new Error("Dependency bundle consumer identity changed.");
  if (!sameAuthority(manifest.authority, options.authority)) throw new Error("Dependency bundle authority identity changed.");
  const authorityPackages = authorityPackageSet(options.root);
  if (manifest.authorityPackages.digest !== authorityPackages.digest) throw new Error("Dependency bundle canonical package set changed.");
  if (manifest.protectedManifestDigest !== protectedManifestDigest(loadProtectedManifest(options.root))) throw new Error("Dependency bundle protected manifest changed.");
  if (manifest.packageManager !== packages.manager || manifest.packageJsonDigest !== packages.packageJsonDigest || stableJson(manifest.lockfile) !== stableJson(packages.lockfile)) throw new Error("Dependency bundle package inputs changed.");
  if (manifest.verifierImage !== options.image) throw new Error("Dependency bundle verifier image changed.");
  if (sha256(readFileSync(archivePath)) !== manifest.archive.sha256) throw new Error("Dependency archive bytes changed.");
  return { root, path: normalizePath(relative(options.root, root)), digest: sha256(manifestBytes), archiveDigest: manifest.archive.sha256, authorityPackagesDigest: authorityPackages.digest };
}

export function prepareProjectDependencies(options: {
  readonly snapshot: FleetSnapshot;
  readonly projectId: string;
  readonly devRoot?: string;
  readonly authorityRoot?: string;
  readonly changeId?: string;
}): { readonly path: string; readonly digest: string } {
  if (process.platform !== "linux") throw new Error("Dependency preparation is Linux-only.");
  if (typeof process.getuid !== "function" || process.getuid() === 0) throw new Error("Dependency preparation requires a non-root verifier account.");
  const project = options.snapshot.projects.find((item) => item.id === options.projectId);
  if (!project) throw new Error(`Unknown fleet project: ${options.projectId}`);
  if (!project.acceptanceCommand) throw new Error(`Project ${project.id} has no acceptance command.`);
  if (options.changeId) assertCandidateConsumerEligible(project);
  const root = realpathSync(options.authorityRoot ?? REPO_ROOT);
  const projectPath = actualProjectPath(project, options.devRoot ?? DEFAULT_DEV_ROOT);
  const beforeAuthority = authorityBinding(root, options.changeId);
  const beforeProject = cleanGitIdentity(projectPath, "Consumer");
  const packages = packageIdentity(projectPath);
  const beforeAuthorityPackages = authorityPackageSet(root);
  const image = pinnedImage();
  const parent = localArtifactDirectory(root, ["fleet", ".local", "dependency-bundles", beforeAuthority.authoritySourceDigest], true);
  const finalRoot = join(parent, project.id);
  if (existsSync(finalRoot)) throw new Error(`Dependency bundle already exists: ${finalRoot}`);
  const temporary = join(parent, `.prepare-${project.id}-${randomUUID()}`);
  mkdirSync(temporary, { mode: 0o700 });
  try {
    const script = join(root, "fleet/linux/podman/prepare-dependencies.sh");
    const result = spawnSync(script, [projectPath, root, temporary, beforeProject.commit, packages.manager, beforeAuthorityPackages.digest], {
      encoding: "utf8",
      timeout: 1_800_000,
      env: { PATH: process.env["PATH"] ?? "/usr/bin:/bin", SOVERAIN_VERIFY_IMAGE: image },
    });
    if (result.status !== 0) throw new Error(`Dependency preparation failed:\n${`${result.stdout ?? ""}\n${result.stderr ?? ""}`.trim().slice(-8_000)}`);
    const archivePath = join(temporary, "dependencies.tar");
    if (!existsSync(archivePath) || !lstatSync(archivePath).isFile()) throw new Error("Dependency preparation produced no archive.");
    const afterAuthority = authorityBinding(root, options.changeId);
    const afterProject = cleanGitIdentity(projectPath, "Consumer");
    if (!sameAuthority(beforeAuthority, afterAuthority) || stableJson(beforeProject) !== stableJson(afterProject)) throw new Error("Source identity changed during dependency preparation.");
    const afterPackages = packageIdentity(projectPath);
    if (stableJson(packages) !== stableJson(afterPackages)) throw new Error("Package inputs changed during dependency preparation.");
    const afterAuthorityPackages = authorityPackageSet(root);
    if (stableJson(beforeAuthorityPackages) !== stableJson(afterAuthorityPackages)) throw new Error("Canonical package set changed during dependency preparation.");
    const manifest: DependencyBundleManifest = {
      schema: "fleet-dependency-bundle@1",
      consumer: {
        id: project.id,
        digest: consumerDigestForProject(project),
        commit: beforeProject.commit,
        treeDigest: beforeProject.treeDigest,
      },
      authority: beforeAuthority,
      authorityPackages: {
        digest: beforeAuthorityPackages.digest,
        resolution: "canonical-read-only-links",
        dependencyArchive: "excluded",
      },
      protectedManifestDigest: protectedManifestDigest(loadProtectedManifest(root)),
      packageManager: packages.manager,
      packageJsonDigest: packages.packageJsonDigest,
      lockfile: packages.lockfile,
      verifierImage: image,
      archive: { path: "dependencies.tar", sha256: sha256(readFileSync(archivePath)) },
      lifecycleScripts: "disabled",
      preparedAt: new Date().toISOString(),
    };
    const bytes = stableJson(manifest);
    writeFileSync(join(temporary, "manifest.json"), bytes, { encoding: "utf8", mode: 0o600, flag: "wx" });
    renameSync(temporary, finalRoot);
    return { path: finalRoot, digest: sha256(bytes) };
  } finally {
    if (existsSync(temporary)) rmSync(temporary, { recursive: true, force: true });
  }
}

export function verifyProject(options: {
  readonly snapshot: FleetSnapshot;
  readonly projectId: string;
  readonly devRoot?: string;
  readonly authorityRoot?: string;
  readonly epoch?: string;
  readonly changeId?: string;
}): CompatibilityReceipt | CandidateCompatibilityReceipt {
  const project = options.snapshot.projects.find((item) => item.id === options.projectId);
  if (!project) throw new Error(`Unknown fleet project: ${options.projectId}`);
  const root = realpathSync(options.authorityRoot ?? REPO_ROOT);
  const manifest = loadProtectedManifest(root);
  const command = project.acceptanceCommand ? ["/bin/sh", "-ceu", project.acceptanceCommand] : [];
  if (!options.changeId) {
    const identity = cleanGitIdentity(root, "Authority");
    const base = {
      schemaVersion: 1 as const,
      activationEpoch: options.epoch ?? `candidate-${new Date().toISOString().replace(/[:.]/g, "-")}`,
      consumerId: project.id,
      consumerDigest: consumerDigestForProject(project),
      stackTreeDigest: identity.treeDigest,
      protectedManifestDigest: protectedManifestDigest(manifest),
      command,
      observedAt: new Date().toISOString(),
    };
    if (process.platform !== "linux") {
      return {
        ...base,
        environment: { platform: process.platform, architecture: process.arch, runtime: `bun-${Bun.version}`, sandbox: "static-only" },
        result: "blocked",
        evidence: ["macOS policy permits static inspection only; no external project code was executed."],
      };
    }
  }
  if (process.platform !== "linux") throw new Error("Protected candidate compatibility evidence can only be created on Linux.");
  if (typeof process.getuid !== "function" || process.getuid() === 0) throw new Error("Compatibility verification requires a non-root verifier account.");
  if (!project.acceptanceCommand) throw new Error(`Project ${project.id} has no acceptance command.`);
  if (options.changeId) assertCandidateConsumerEligible(project);
  const projectPath = actualProjectPath(project, options.devRoot ?? DEFAULT_DEV_ROOT);
  const beforeProject = cleanGitIdentity(projectPath, "Consumer");
  const beforeAuthority = authorityBinding(root, options.changeId);
  const image = pinnedImage();
  const bundle = validateBundle({ root, authority: beforeAuthority, project, projectPath, projectGit: beforeProject, image });
  const script = join(root, "fleet/linux/podman/verify-project.sh");
  const executionNonce = randomUUID().replaceAll("-", "");
  const result = spawnSync(script, [projectPath, root, project.acceptanceCommand, bundle.root, bundle.archiveDigest, beforeProject.commit, bundle.authorityPackagesDigest, executionNonce], {
    encoding: "utf8",
    timeout: 1_800_000,
    env: { PATH: process.env["PATH"] ?? "/usr/bin:/bin", SOVERAIN_VERIFY_IMAGE: image },
  });
  const stdout = result.stdout ?? "";
  const stderr = result.stderr ?? "";
  const identity = workloadIdentity(stdout, executionNonce);
  const afterProject = cleanGitIdentity(projectPath, "Consumer");
  const afterAuthority = authorityBinding(root, options.changeId);
  if (!sameAuthority(beforeAuthority, afterAuthority) || stableJson(beforeProject) !== stableJson(afterProject)) throw new Error("Source identity changed during compatibility verification.");
  const observedAt = new Date().toISOString();
  if (beforeAuthority.kind === "protected-candidate") {
    const log = writeVerificationLog({
      root,
      candidate: beforeAuthority,
      project,
      projectGit: beforeProject,
      command,
      dependencyBundle: {
        manifestSha256: bundle.digest,
        archiveSha256: bundle.archiveDigest,
        authorityPackagesDigest: bundle.authorityPackagesDigest,
      },
      verifierImage: image,
      executionNonce,
      exitCode: result.status,
      signal: result.signal,
      stdout,
      stderr,
      observedAt,
    });
    return {
      schema: "fleet-candidate-compatibility@1",
      candidate: {
        changeId: beforeAuthority.changeId,
        baseCommit: beforeAuthority.baseCommit,
        manifestDigest: beforeAuthority.manifestDigest,
        candidateDigest: beforeAuthority.candidateDigest,
        authoritySourceDigest: beforeAuthority.authoritySourceDigest,
        expiresAt: beforeAuthority.expiresAt,
      },
      consumerId: project.id,
      consumerDigest: consumerDigestForProject(project),
      consumerCommit: beforeProject.commit,
      consumerTreeDigest: beforeProject.treeDigest,
      protectedManifestDigest: protectedManifestDigest(manifest),
      dependencyBundle: {
        path: bundle.path,
        manifestSha256: bundle.digest,
        archiveSha256: bundle.archiveDigest,
        authorityPackagesDigest: bundle.authorityPackagesDigest,
      },
      environment: {
        platform: identity.platform,
        architecture: identity.architecture,
        runtime: identity.runtime,
        sandbox: "linux-rootless-podman",
        network: "none",
        sourceMount: "read-only",
        dependencyMount: "read-only",
        lifecycleScripts: "disabled",
        packageAuthority: "SOVERAIN2_ROOT-read-only-links",
        verifierImage: image,
      },
      command,
      result: result.status === 0 ? "pass" : "fail",
      observedAt,
      evidence: {
        exitCode: result.status,
        outputDigest: log.outputDigest,
        excerpt: `${stdout}${stderr}`.slice(-4_000),
        log: { path: log.path, sha256: log.sha256 },
      },
    };
  }
  return {
    schemaVersion: 1,
    activationEpoch: options.epoch ?? `candidate-${observedAt.replace(/[:.]/g, "-")}`,
    consumerId: project.id,
    consumerDigest: consumerDigestForProject(project),
    stackTreeDigest: beforeAuthority.treeDigest,
    protectedManifestDigest: protectedManifestDigest(manifest),
    environment: { platform: identity.platform, architecture: identity.architecture, runtime: identity.runtime, sandbox: "linux-rootless-podman" },
    command,
    result: result.status === 0 ? "pass" : "fail",
    observedAt,
    evidence: [
      `dependency bundle: ${bundle.digest}`,
      `verifier image: ${image}`,
      `sandbox exit: ${result.status ?? "unknown"}`,
      `${stdout}${stderr}`.slice(-4_000),
    ],
  };
}
