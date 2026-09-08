import { execFileSync } from "node:child_process";
import { existsSync, lstatSync, readFileSync, realpathSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { payload } from "./renown.js";
import type { ApprovedScope } from "./scope.js";
import type { NativeConfiguration } from "./native.js";

export interface HarnessConfig {
  readonly sshHost: string;
  readonly remoteCommand: readonly string[];
  readonly localPort: number;
  readonly reversePort: number;
  readonly model: string;
  readonly admission: { readonly root: string; readonly activeEpoch: string; readonly receipts: readonly [string, string]; readonly artifact: string; readonly artifactRoot: string; readonly consumer: string };
}
export interface ControllerConfig {
  readonly candidateRoot: string;
  readonly stateRoot: string;
  readonly scopeRoot: string;
  readonly allowedSigners: string;
  readonly signer: string;
  readonly reversePort: number;
  readonly native: NativeConfiguration;
  readonly modelApiKeyFile?: string;
  readonly admission: HarnessConfig["admission"];
}
export function readConfiguration<T>(path: string): T { return payload<T>(readFileSync(path, "utf8"), ["configuration"]); }

export function verifyAdmission(admission: HarnessConfig["admission"]): { candidateRef: string; epoch: string } {
  const root = realpathSync(process.env["SOVERAIN2_ROOT"] ?? "");
  if (realpathSync(admission.root) !== root) throw new Error("Fleet SOVERAIN2_ROOT does not match configuration");
  const result = execFileSync(process.execPath, [join(root, "fleet/src/pi-admission.ts"), "verify"], { input: JSON.stringify(admission), encoding: "utf8", env: { PATH: process.env["PATH"], SOVERAIN2_ROOT: root }, stdio: ["pipe", "pipe", "pipe"], timeout: 30000 });
  return JSON.parse(result);
}
export function assertWritable(path: string): void {
  const root = realpathSync(process.env["SOVERAIN2_ROOT"] ?? "");
  execFileSync(process.execPath, [join(root, "fleet/src/pi-admission.ts"), "writable", path], { env: { PATH: process.env["PATH"], SOVERAIN2_ROOT: root }, stdio: ["ignore", "pipe", "pipe"], timeout: 5000 });
}
/** {<A scope reference resolves only in the root-owned approval directory. The human signature covers the exact Renown bytes, including workspace, expiry, policy and model/check allowlists. ^contract ^approval>} */
export function readApprovedScope(config: ControllerConfig, id: string): ApprovedScope {
  if (!/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,95}$/.test(id)) throw new Error("invalid approved scope reference");
  const path = join(realpathSync(config.scopeRoot), `${id}.rn`);
  const stat = lstatSync(path);
  if (!stat.isFile() || stat.isSymbolicLink() || stat.uid !== 0 || (stat.mode & 0o022) !== 0) throw new Error("approved scope is not root-owned immutable input");
  const source = readFileSync(path, "utf8");
  execFileSync("ssh-keygen", ["-Y", "verify", "-f", config.allowedSigners, "-I", config.signer, "-n", "soverain-pi-scope", "-s", `${path}.sig`], { input: source, stdio: ["pipe", "pipe", "pipe"], timeout: 5000 });
  const approved = payload<ApprovedScope>(source, ["scope", "approval"]);
  if (approved.id !== id || !/^[0-9]+$/.test(approved.revision) || !Number.isFinite(Date.parse(approved.expiresAt)) || Date.parse(approved.expiresAt) <= Date.now()) throw new Error("approved scope binding is invalid or expired");
  return approved;
}
export function candidatePath(config: ControllerConfig, workspace: string, create?: { run: string; candidateRef: string }): string {
  if (!/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,95}$/.test(workspace)) throw new Error("invalid candidate workspace identifier");
  const root = realpathSync(config.candidateRoot);
  if (create && !existsSync(join(root, workspace))) {
    if (!/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,95}$/.test(create.run) || !/^[0-9a-f]{40,64}$/.test(create.candidateRef)) throw new Error("invalid candidate creation binding");
    execFileSync("git", ["-C", config.admission.root, "worktree", "add", "-b", `experiment/pi/${create.run}`, "--", join(root, workspace), create.candidateRef], { stdio: ["ignore", "pipe", "pipe"], timeout: 30000 });
  }
  const candidate = realpathSync(join(root, workspace));
  if (candidate !== join(root, workspace) || !candidate.startsWith(`${root}${sep}`) || relative(root, candidate).includes("..")) throw new Error("candidate workspace escaped controller root");
  return candidate;
}
