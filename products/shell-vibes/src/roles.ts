import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";

import { INVOCATION } from "../../../rewrite-loop/scripts/lib.ts";
import { sha256 } from "./canonical.ts";

export type RoleName = "venture" | "missionary" | "synthesis" | "oracle" | "sober" | "corpus" | "security";

export interface RoleRecord {
  readonly branch: string;
  readonly worktree: string;
  readonly soulMdSha256: string;
  readonly soulRnSha256: string;
}

export interface RoleManifest {
  readonly schema: "shell-vibes/roles@1";
  readonly orchestratorBranch: string;
  readonly roles: Readonly<Record<RoleName, RoleRecord>>;
}

export function loadRoles(root: string, relativePath: string): RoleManifest {
  const path = resolve(root, relativePath);
  const parsed = JSON.parse(readFileSync(path, "utf8")) as RoleManifest;
  if (parsed.schema !== "shell-vibes/roles@1") throw new Error("role manifest has the wrong schema");
  const names: RoleName[] = ["venture", "missionary", "synthesis", "oracle", "sober", "corpus", "security"];
  for (const name of names) {
    const role = parsed.roles[name];
    if (role === undefined || !role.branch.startsWith("codex/") || !role.worktree.startsWith(".worktrees/")) throw new Error(`invalid role ${name}`);
    if (!/^[a-f0-9]{64}$/.test(role.soulMdSha256) || !/^[a-f0-9]{64}$/.test(role.soulRnSha256)) throw new Error(`role ${name} has invalid soul hashes`);
    const worktree = roleWorktree(root, role);
    if (!existsSync(worktree)) throw new Error(`role ${name} worktree is missing: ${worktree}`);
    const md = readFileSync(resolve(worktree, "SOUL.md"), "utf8");
    const rn = readFileSync(resolve(worktree, "SOUL.rn"), "utf8");
    if (md.split(/\r?\n/, 1)[0] !== INVOCATION || rn.split(/\r?\n/, 1)[0] !== INVOCATION) throw new Error(`role ${name} soul has the wrong invocation`);
    if (sha256(md) !== role.soulMdSha256 || sha256(rn) !== role.soulRnSha256) throw new Error(`role ${name} soul digest does not match its sealed manifest`);
    const branchProbe = Bun.spawnSync(["git", "branch", "--show-current"], { cwd: worktree, stdout: "pipe", stderr: "pipe" });
    if (branchProbe.exitCode !== 0 || branchProbe.stdout.toString().trim() !== role.branch) throw new Error(`role ${name} is not on its sealed branch`);
    const skillProbe = Bun.spawnSync(["git", "ls-files", ".codex/skills"], { cwd: worktree, stdout: "pipe", stderr: "pipe" });
    if (skillProbe.exitCode !== 0 || skillProbe.stdout.toString().trim() !== "") throw new Error(`role ${name} must not contain repository-local skills`);
  }
  return parsed;
}

export function roleWorktree(root: string, role: RoleRecord): string {
  return resolve(root, "..", "..", role.worktree);
}
