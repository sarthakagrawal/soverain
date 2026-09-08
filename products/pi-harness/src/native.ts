import { compileTemplate, orScope, scope } from "@soverain/harkness-core";
import { launchNative, type NativeRuntime } from "@soverain/harkness-run";
import { chmodSync, chownSync, linkSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { execFileSync } from "node:child_process";
import { payload, renown, sha256 } from "./renown.js";
import type { ScopeAuthority } from "./scope.js";
import type { VersionedWorkspace } from "@soverain/writ-core";
import type { CheckEvidence } from "./controller.js";

export interface RuntimeFile { readonly source: string; readonly path: string; readonly digest: string }
export interface NativeConfiguration {
  readonly runtime: NativeRuntime;
  readonly files: readonly RuntimeFile[];
  readonly worker: readonly [string, ...string[]];
  readonly checks: Readonly<Record<string, readonly [string, ...string[]]>>;
  readonly outputs?: Readonly<Record<string, Readonly<Record<string, string>>>>;
}

/** {<A native canary passes only with canonical Renown evidence for every required escape denial and an unchanged source digest. A successful exit without that proof remains a failed check. ^contract ^escape-denial ^verification>} */
export function nativeCanaryPassed(stdout: string): boolean {
  const object = (value: unknown): value is Record<string, unknown> => value !== null && typeof value === "object" && !Array.isArray(value);
  const exactKeys = (value: Record<string, unknown>, keys: readonly string[]) => Object.keys(value).length === keys.length && keys.every(key => Object.hasOwn(value, key));
  try {
    const proof = payload<unknown>(stdout, ["verification", "escape-denial", "evidence"]);
    const denials = ["host-read", "source-write", "source-mode", "source-create", "rename-into-source", "symlink-host-read", "network-bind"];
    return object(proof) && exactKeys(proof, ["passed", "denied", "sourceDigestUnchanged"])
      && proof["passed"] === true && proof["sourceDigestUnchanged"] === true
      && object(proof["denied"]) && exactKeys(proof["denied"], denials)
      && Object.values(proof["denied"]).every(value => value === true);
  } catch { return false; }
}

/** {<The controller prepares disposable source copies and authenticated runtime inode grants. Only scratch is writable to the dropped worker identity. Candidate Git and controller credentials never enter this workspace. ^contract ^containment>} */
export function prepareNative(config: NativeConfiguration, authority: ScopeAuthority, source: VersionedWorkspace, authorize: () => void) {
  if (process.platform !== "linux") throw new Error("native workspace preparation is Linux-only");
  authorize();
  const root = mkdtempSync(join(config.runtime.temporaryDirectory, "pi-worker-"));
  chmodSync(root, 0o755);
  try {
    for (const name of ["source", "runtime", "scratch"]) mkdirSync(join(root, name), { mode: 0o755 });
    const uid = Number(execFileSync("id", ["-u", config.runtime.user], { encoding: "utf8" }).trim());
    const gid = Number(execFileSync("id", ["-g", config.runtime.user], { encoding: "utf8" }).trim());
    if (!Number.isSafeInteger(uid) || uid <= 0 || !Number.isSafeInteger(gid)) throw new Error("invalid native worker identity");
    chownSync(join(root, "scratch"), uid, gid);
    writeFileSync(join(root, "scratch/seed.rn"), renown("This file grounds disposable write access.", ["scratch"]), { mode: 0o600 });
    chownSync(join(root, "scratch/seed.rn"), uid, gid);
    for (const file of config.files) {
      if (!/^runtime\/[a-zA-Z0-9/_.+-]+$/.test(file.path) || file.path.split("/").includes("..")) throw new Error("invalid runtime grant path");
      const origin = realpathSync(file.source);
      const stat = lstatSync(origin);
      if (!stat.isFile() || stat.uid !== 0 || (stat.mode & 0o022) !== 0 || sha256(readFileSync(origin)) !== file.digest) throw new Error("runtime grant is not immutable or its digest changed");
      const destination = join(root, file.path); mkdirSync(dirname(destination), { recursive: true }); linkSync(origin, destination);
    }
    for (const path of authority.approved.corpus) {
      authorize(); authority.allows(path);
      const file = source.read(path);
      if (file.expected === null) continue;
      const destination = join(root, "source", path); mkdirSync(dirname(destination), { recursive: true });
      writeFileSync(destination, file.content, { mode: file.mode & 0o755 });
    }
    const read = scope({ noun: "runtime-read", guidance: renown("Read only projected source and explicit runtime grants.", ["scope"]), operations: ["fs.read", "fs.list"], resources: { op: "any", rules: [{ op: "glob", field: "resource", pattern: "runtime/**" }, { op: "glob", field: "resource", pattern: "source/**" }, { op: "glob", field: "resource", pattern: "scratch/**" }] } });
    const write = scope({ noun: "scratch-write", guidance: renown("Write only disposable scratch.", ["scope"]), operations: ["fs.write", "fs.create", "fs.delete"], resources: { op: "glob", field: "resource", pattern: "scratch/**" } });
    const execute = scope({ noun: "runtime-execute", guidance: renown("Execute only authenticated runtime files.", ["scope"]), operations: ["proc.exec"], resources: { op: "glob", field: "resource", pattern: "runtime/**" } });
    const policy = compileTemplate(orScope(orScope(read, write), execute));
    return { root, policy, cleanup: () => rmSync(root, { recursive: true, force: true }), launch: (argv: readonly [string, ...string[]]) => launchNative({ runtime: config.runtime, workspace: root, policy, revision: authority.approved.revision, argv, authorize }) };
  } catch (error) { rmSync(root, { recursive: true, force: true }); throw error; }
}

export async function nativeCheck(id: string, config: NativeConfiguration, authority: ScopeAuthority, workspace: VersionedWorkspace, authorize: () => void, shutdown?: AbortSignal): Promise<CheckEvidence> {
  const command = config.checks[id];
  if (!command) throw new Error("unknown approved check");
  const prepared = prepareNative(config, authority, workspace, authorize);
  try {
    const launched = prepared.launch([join(prepared.root, command[0]), ...command.slice(1)]);
    const abort = () => launched.terminate(); shutdown?.addEventListener("abort", abort, { once: true });
    if (shutdown?.aborted) launched.terminate();
    let stdout = "", stderr = "", oversized = false;
    const append = (chunk: Buffer, which: "stdout" | "stderr") => {
      if (which === "stdout") stdout += chunk.toString("utf8"); else stderr += chunk.toString("utf8");
      if (Buffer.byteLength(stdout) + Buffer.byteLength(stderr) > 2_000_000) { oversized = true; launched.terminate(); }
    };
    launched.child.stdout.on("data", chunk => append(chunk, "stdout")); launched.child.stderr.on("data", chunk => append(chunk, "stderr"));
    launched.child.stdin.end();
    const timer = setTimeout(() => launched.terminate(), 300000);
    const result = await launched.finished.finally(() => { clearTimeout(timer); shutdown?.removeEventListener("abort", abort); });
    authorize();
    const generated = Object.entries(config.outputs?.[id] ?? {}).map(([path, scratchPath]) => {
      if (!/^scratch\/[a-zA-Z0-9/_.+-]+$/.test(scratchPath) || scratchPath.split("/").includes("..")) throw new Error("generated content must come from scratch");
      const absolute = join(prepared.root, scratchPath);
      if (realpathSync(absolute) !== absolute) throw new Error("generated artifact symlink refused");
      const stat = lstatSync(absolute);
      if (!stat.isFile() || stat.size > 2_000_000) throw new Error("invalid generated artifact");
      const content = new TextDecoder("utf8", { fatal: true }).decode(readFileSync(absolute));
      return { path, content, digest: sha256(content), executable: Boolean(stat.mode & 0o111) };
    });
    const passed = result.code === 0 && !oversized && (id !== "native-escape" || nativeCanaryPassed(stdout));
    return { status: passed ? "passed" : "failed", stdout: stdout.slice(0, 1_000_000), stderr: stderr.slice(0, 1_000_000), exitCode: result.code, nativeSpecDigest: launched.specDigest, generated };
  } finally { prepared.cleanup(); }
}
