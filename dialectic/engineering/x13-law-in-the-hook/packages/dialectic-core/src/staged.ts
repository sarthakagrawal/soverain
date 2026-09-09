import { spawnSync } from "node:child_process";
import { resolve } from "node:path";

const DIALECTIC_PREFIXES = ["rags/", "souls/", "dialectic/"] as const;

export interface StagedFile {
  readonly path: string;
  readonly source: string;
}

export class StagedUnitsError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "StagedUnitsError";
  }
}

function gitOutput(repoRoot: string, args: readonly string[]): string {
  const result = spawnSync("git", [...args], { cwd: repoRoot, encoding: "utf8" });
  if (result.error !== undefined) {
    throw new StagedUnitsError(`git ${args.join(" ")} could not run at ${repoRoot}: ${result.error.message}`);
  }
  if (result.status !== 0) {
    const detail = String(result.stderr ?? "").trim();
    throw new StagedUnitsError(`git ${args.join(" ")} failed at ${repoRoot}: ${detail || `exit ${String(result.status)}`}`);
  }
  return String(result.stdout ?? "");
}

function repositoryRoot(start: string): string {
  const root = gitOutput(resolve(start), ["rev-parse", "--show-toplevel"]).trim();
  if (root === "") throw new StagedUnitsError("git returned an empty repository root");
  return root;
}

export function isDialecticStagedPath(path: string): boolean {
  return path.endsWith(".rn") && DIALECTIC_PREFIXES.some((prefix) => path.startsWith(prefix));
}

function stagedPathsAtRoot(root: string): readonly string[] {
  return gitOutput(root, ["diff", "--cached", "--name-only", "--diff-filter=ACMR", "-z"])
    .split("\0")
    .filter((path) => path.length > 0 && isDialecticStagedPath(path));
}

export function stagedPaths(start = process.cwd()): readonly string[] {
  return stagedPathsAtRoot(repositoryRoot(start));
}

export function readStagedFiles(start = process.cwd()): readonly StagedFile[] {
  const root = repositoryRoot(start);
  const files = stagedPathsAtRoot(root).map((path) => ({
    path,
    source: gitOutput(root, ["show", `:${path}`]),
  }));
  return Object.freeze(files);
}
