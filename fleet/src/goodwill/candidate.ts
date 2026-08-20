import { createHash } from "node:crypto";
import { lstatSync, readFileSync, realpathSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { spawnSync } from "node:child_process";
import { goodwillDigest } from "./canonical.ts";

function contained(root: string, candidate: string): boolean {
  const path = relative(root, candidate);
  return path === "" || (!path.startsWith("..") && !path.startsWith("/"));
}

/** Digest exact working-tree bytes without following symlinks. Missing paths model deletions. */
export function decisionCandidateDigest(rootInput: string, paths: readonly string[]): string {
  const root = realpathSync(resolve(rootInput));
  const entries = [...paths].sort().map((path) => {
    const absolute = resolve(root, path);
    if (!contained(root, absolute)) throw new Error(`decision path escapes the repository: ${path}`);
    let stat;
    try { stat = lstatSync(absolute); }
    catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") return { path, state: "missing" as const };
      throw error;
    }
    if (stat.isSymbolicLink()) throw new Error(`decision path is a symlink: ${path}`);
    if (!stat.isFile()) throw new Error(`decision path is not a regular file: ${path}`);
    const parent = realpathSync(dirname(absolute));
    if (!contained(root, parent)) throw new Error(`decision path parent escapes the repository: ${path}`);
    return { path, state: "file" as const, mode: stat.mode & 0o777, sha256: createHash("sha256").update(readFileSync(absolute)).digest("hex") };
  });
  return goodwillDigest({ schema: "fleet-decision-candidate@1", entries });
}

export function protectedCandidateBinding(root: string, changeId: string): { readonly baseCommit: string; readonly candidateDigest: string } | null {
  try {
    const value = JSON.parse(readFileSync(join(root, "fleet/protected-changes", changeId, "manifest.json"), "utf8")) as { repository?: { baseCommit?: unknown }; candidateDigest?: unknown };
    return typeof value.repository?.baseCommit === "string" && typeof value.candidateDigest === "string"
      ? Object.freeze({ baseCommit: value.repository.baseCommit, candidateDigest: value.candidateDigest })
      : null;
  } catch { return null; }
}

export function decisionChangedLines(root: string, baseCommit: string, paths: readonly string[]): number {
  const diff = spawnSync("git", ["diff", "--no-renames", "--numstat", baseCommit, "--", ...paths], { cwd: root, encoding: "utf8", timeout: 10_000 });
  if (diff.status !== 0) throw new Error(`cannot measure decision diff: ${(diff.stderr || diff.stdout).trim()}`);
  let total = 0;
  for (const line of diff.stdout.split(/\r?\n/u).filter(Boolean)) {
    const [added, removed] = line.split("\t", 3);
    if (!/^\d+$/u.test(added ?? "") || !/^\d+$/u.test(removed ?? "")) throw new Error("binary or malformed decision diff cannot enter the one-minute inbox");
    total += Number(added) + Number(removed);
  }
  for (const path of paths) {
    const base = spawnSync("git", ["cat-file", "-e", `${baseCommit}:${path}`], { cwd: root, encoding: "utf8", timeout: 5_000 });
    if (base.status === 0) continue;
    const absolute = resolve(root, path);
    let stat;
    try { stat = lstatSync(absolute); } catch { continue; }
    if (!stat.isFile() || stat.isSymbolicLink()) throw new Error(`untracked decision path is not a regular file: ${path}`);
    const bytes = readFileSync(absolute);
    if (bytes.length > 0) total += bytes.toString("utf8").split("\n").length - (bytes.at(-1) === 0x0a ? 1 : 0);
  }
  return total;
}
