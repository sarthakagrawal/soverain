import { createHash } from "node:crypto";
import { spawn, spawnSync, type ChildProcessWithoutNullStreams } from "node:child_process";
import { mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { CompiledTemplate } from "@soverain/harkness-core";

export interface NativeRuntime {
  readonly harkd: string;
  readonly launcher: string;
  readonly unshare: string;
  readonly user: string;
  readonly temporaryDirectory: string;
}
export interface NativeLaunchRequest {
  readonly runtime: NativeRuntime;
  readonly workspace: string;
  readonly policy: CompiledTemplate;
  readonly revision: string;
  readonly argv: readonly [string, ...string[]];
  readonly authorize: () => void;
}
export interface NativeLaunch {
  readonly child: ChildProcessWithoutNullStreams;
  readonly policyDigest: string;
  readonly specDigest: string;
  readonly network: "private-namespace";
  readonly finished: Promise<{ code: number | null; signal: NodeJS.Signals | null }>;
  terminate(): void;
}

/** {<The canonical native broker compiles each launch afresh. A private network namespace encloses the launcher, so a worker uses authenticated stdio for model traffic. Mac execution and shadow mode are refused. ^contract ^native ^containment>} */
export function launchNative(request: NativeLaunchRequest): NativeLaunch {
  if (process.platform !== "linux" || process.env["HARK_SHADOW"] === "1") throw new Error("native Harkness requires non-shadow Linux enforcement");
  request.authorize();
  const workspace = realpathSync(request.workspace);
  if (!/^[0-9]+$/.test(request.revision)) throw new Error("invalid grounding revision");
  if (createHash("sha256").update(request.policy.canonical).digest("hex") !== request.policy.digest) throw new Error("native policy digest mismatch");
  const temporary = mkdtempSync(join(request.runtime.temporaryDirectory, "hark-launch-"));
  const canonical = join(temporary, "policy.json"); const specPath = join(temporary, "spec.json");
  writeFileSync(canonical, request.policy.canonical, { mode: 0o600 });
  const environment = { PATH: `${workspace}/runtime/bin`, HOME: join(workspace, "scratch"), LANG: "C.UTF-8", TMPDIR: join(workspace, "scratch") };
  try {
    const grounded = spawnSync(request.runtime.harkd, ["ground", "--canonical", canonical, "--workspace", workspace, "--emit-spec", specPath], { env: environment, encoding: "utf8", timeout: 30000 });
    if (grounded.error || grounded.status !== 0) throw new Error(`native grounding refused: ${grounded.stderr || grounded.error}`);
    const spec = JSON.parse(readFileSync(specPath, "utf8"));
    if (spec.abi < 4 || spec.netRules.length !== 0) throw new Error("native runtime requires ABI 4 and zero network grants");
    request.authorize();
    const child = spawn(request.runtime.unshare, ["--net", "--mount", "--pid", "--fork", "--kill-child=KILL", "--mount-proc", "--", request.runtime.launcher, "--spec", specPath, "--workspace", workspace,
      "--policy-digest", request.policy.digest, "--revision", request.revision, "--user", request.runtime.user, "--", ...request.argv],
      { env: environment, stdio: ["pipe", "pipe", "pipe"], detached: true });
    const finished = new Promise<{ code: number | null; signal: NodeJS.Signals | null }>((resolve, reject) => {
      child.once("error", error => { rmSync(temporary, { recursive: true, force: true }); reject(error); });
      child.once("close", (code, signal) => { rmSync(temporary, { recursive: true, force: true }); resolve({ code, signal }); });
    });
    return { child, policyDigest: request.policy.digest, specDigest: String(spec.specDigest), network: "private-namespace", finished,
      terminate: () => { if (child.pid) { try { process.kill(-child.pid, "SIGKILL"); } catch (error) { if ((error as NodeJS.ErrnoException).code !== "ESRCH") throw error; } } } };
  } catch (error) { rmSync(temporary, { recursive: true, force: true }); throw error; }
}
