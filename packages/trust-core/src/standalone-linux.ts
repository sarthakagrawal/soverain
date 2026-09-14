import { spawn } from "node:child_process";
import { realpath } from "node:fs/promises";
import { canonical, demand, hash, identifier, natural } from "./protocol-codec.js";

export interface LinuxWorkerPolicy { readonly schema: "trust-linux-policy@1"; readonly role: "file" | "signer" | "transport" | "renderer"; readonly readOnly: readonly string[]; readonly readWrite: readonly string[]; readonly executables: readonly string[]; readonly tcpPorts: readonly number[]; }
export interface LinuxWorkerReceipt { readonly schema: "trust-linux-receipt@1"; readonly abi: number; readonly policyDigest: string; readonly role: LinuxWorkerPolicy["role"]; readonly landlock: true; readonly seccomp: true; readonly inheritedDescriptorsClosed: true; }
export interface LinuxWorkerResult { readonly receipt: LinuxWorkerReceipt; readonly exitCode: number; readonly stdout: Buffer; readonly stderr: string; }
/** {<Only this trusted launcher reports an applied worker boundary, after reading the launcher's first pre-exec receipt and checking the exact policy digest. The generic service and embedded SDK do not inherit this guarantee. Byte access, directory listing, descriptor inheritance, network syscalls, and process authority are restricted; Landlock is not a general filesystem-metadata secrecy mechanism. ^contract ^linux-containment ^capability-report>} */
export async function runLinuxWorker(options: { readonly launcher: string; readonly python: string; readonly command: readonly string[]; readonly policy: LinuxWorkerPolicy; readonly input?: Uint8Array; readonly timeoutMs?: number; readonly outputLimit?: number }): Promise<LinuxWorkerResult> {
  demand(process.platform === "linux", "TRUST_LINUX_UNSUPPORTED");
  const launcher = await realpath(options.launcher), python = await realpath(options.python);
  demand(options.command.length > 0 && options.policy.executables.includes(options.command[0]!), "TRUST_EXECUTABLE_DENIED");
  const encoded = canonical(options.policy), expected = hash(encoded), timeoutMs = options.timeoutMs ?? 30_000, maximum = options.outputLimit ?? 1_048_576;
  natural(timeoutMs, 60_000); natural(maximum, 16_777_216); demand(timeoutMs > 0 && maximum > 0, "TRUST_WORKER_LIMIT");
  return new Promise((resolve, reject) => {
    const child = spawn(python, [launcher, "--", ...options.command], { env: { PATH: "/usr/bin:/bin", PYTHONDONTWRITEBYTECODE: "1" }, stdio: ["pipe", "pipe", "pipe", "pipe"], detached: true });
    const stdout: Buffer[] = [], stderr: Buffer[] = []; let size = 0, failure: Error | undefined;
    const stop = (error: Error) => { failure ??= error; if (child.pid) try { process.kill(-child.pid, "SIGKILL"); } catch { } };
    const timer = setTimeout(() => stop(new Error("TRUST_WORKER_TIMEOUT")), timeoutMs);
    const collect = (target: Buffer[], bytes: Buffer) => { size += bytes.length; if (size > maximum) stop(new Error("TRUST_WORKER_OUTPUT_LIMIT")); else target.push(bytes); };
    child.stdout!.on("data", bytes => collect(stdout, bytes)); child.stderr!.on("data", bytes => collect(stderr, bytes));
    child.on("error", error => { clearTimeout(timer); reject(error); });
    child.on("close", code => {
      clearTimeout(timer); if (failure) { reject(failure); return; }
      try { const logs = Buffer.concat(stderr).toString("utf8"), newline = logs.indexOf("\n"), first = logs.slice(0, newline); demand(first.startsWith("TRUST_SANDBOX "), "TRUST_CONTAINMENT_NOT_ESTABLISHED");
        const receipt = JSON.parse(first.slice("TRUST_SANDBOX ".length)) as LinuxWorkerReceipt;
        demand(receipt.schema === "trust-linux-receipt@1" && receipt.abi >= 6 && receipt.policyDigest === expected && receipt.role === options.policy.role && receipt.landlock === true && receipt.seccomp === true && receipt.inheritedDescriptorsClosed === true, "TRUST_CONTAINMENT_RECEIPT");
        resolve({ receipt, exitCode: code ?? 128, stdout: Buffer.concat(stdout), stderr: logs.slice(newline + 1) });
      } catch (error) { reject(error); }
    });
    child.stdin!.on("error", () => {}); child.stdin!.end(options.input ?? new Uint8Array());
    const bootstrap = child.stdio[3] as import("node:stream").Writable; bootstrap.on("error", () => {}); bootstrap.end(encoded);
  });
}
