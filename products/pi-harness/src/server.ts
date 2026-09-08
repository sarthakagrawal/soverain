import { mkdirSync, readFileSync, writeFileSync, rmSync, lstatSync } from "node:fs";
import { join } from "node:path";
import { VersionedWorkspace } from "@soverain/writ-core";
import { ScopeAuthority } from "./scope.js";
import { Controller } from "./controller.js";
import { RenownRpc } from "./rpc.js";
import { candidatePath, readApprovedScope, readConfiguration, verifyAdmission, assertWritable, type ControllerConfig } from "./config.js";
import { decodeCall, encodeReply, decodeReply, type Reply } from "./protocol.js";
import { nativeCheck, prepareNative } from "./native.js";
import { inferLocal } from "./model.js";
import { readControllerCredential } from "./credentials.js";
import { renown, payload } from "./renown.js";
import { randomUUID } from "node:crypto";

/** {<Admission and one-run locking precede any model invocation. Controller credentials remain outside both candidate source and native worker runtimes. ^invariant ^controller>} */
export function serveController(configPath: string): void {
  if (process.platform !== "linux" || process.getuid?.() !== 0) throw new Error("trusted controller requires the approved Linux root service");
  const configStat = lstatSync(configPath);
  if (configStat.uid !== 0 || configStat.isSymbolicLink() || (configStat.mode & 0o022)) throw new Error("controller configuration must be immutable root-owned input");
  const config = readConfiguration<ControllerConfig>(configPath); const admission = verifyAdmission(config.admission);
  mkdirSync(config.stateRoot, { recursive: true, mode: 0o700 });
  const shutdown = new AbortController();
  let activeNative: { terminate(): void } | undefined;
  let controller: Controller | undefined;
  let initialized = false;
  let placement: "mac" | "hetzner" = "mac";
  let workerActive = false;
  const peer = new RenownRpc(process.stdin, process.stdout, async document => {
    try {
      if (!initialized) {
        const start = payload<{ scope: string; run: string; loop: "mac" | "hetzner" }>(document, ["open", "scope"]);
        if (!/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,95}$/.test(start.run)) throw new Error("invalid run id");
        if (start.loop !== "mac" && start.loop !== "hetzner") throw new Error("invalid Pi loop placement");
        placement = start.loop;
        const approved = readApprovedScope(config, start.scope);
        const root = candidatePath(config, approved.workspace, { run: start.run, candidateRef: admission.candidateRef });
        const authority = new ScopeAuthority(approved, root, start.run, () => readApprovedScope(config, start.scope));
        const workspace = new VersionedWorkspace({ root, stateDirectory: join(config.stateRoot, start.run), branch: `experiment/pi/${start.run}`, run: start.run, process: approved.principal, instant: Date.now,
          authorize: (path, operation) => { authority.assert({ binding: authority.binding, request: "writ-recovery", method: "scope", params: {} }); if (path && operation) { authority.allows(path, operation); assertWritable(path); } } });
        authority.allows(`records/pi/${start.run}/admission.rn`, "fs.create");
        controller = new Controller({ workspace, authority, temporaryDirectory: config.native.runtime.temporaryDirectory, assertWritable,
          model: (id, context, settings, authorize) => inferLocal(id, context, settings, authorize, `http://127.0.0.1:${config.reversePort}/v1`, shutdown.signal, () => readControllerCredential(config.modelApiKeyFile)),
          check: (id, authorize) => nativeCheck(id, config.native, authority, workspace, authorize, shutdown.signal) });
        if (workspace.completionState() === "open") {
          const nativeProof = await controller.call({ binding: authority.binding, request: `native-${randomUUID()}`, method: "check", params: { id: "native-escape" } });
          if (!nativeProof.ok) throw new Error(`native escape gate failed: ${nativeProof.error ?? JSON.stringify(nativeProof.value)}`);
        }
        initialized = true;
        return encodeReply({ ok: true, status: "ok", value: { binding: authority.binding } });
      }
      if (!(payload<{ method?: string }>(document).method)) {
        if (placement !== "hetzner" || workerActive) throw new Error("native worker placement is not available");
        const request = payload<{ prompt: string; model: string; resume: boolean; binding: import("./protocol.js").ScopeBinding }>(document, ["launch", "scope"]);
        const authority = controller!.options.authority;
        const authorize = () => authority.assert({ binding: authority.binding, request: "worker-launch", method: "scope", params: {} });
        authority.assert({ binding: request.binding, request: "worker-launch", method: "scope", params: {} });
        const prepared = prepareNative(config.native, authority, controller!.options.workspace, authorize);
        let launched: ReturnType<typeof prepared.launch>;
        try { launched = prepared.launch([join(prepared.root, config.native.worker[0]), ...config.native.worker.slice(1)]); }
        catch (error) { prepared.cleanup(); throw error; }
        workerActive = true;
        activeNative = launched;
        const worker = new RenownRpc(launched.child.stdout, launched.child.stdin, async call => encodeReply(await controller!.call(decodeCall(call))));
        try {
          return await worker.request(renown("Start the native Pi loop under this scope.", ["launch", "scope"], { prompt: request.prompt, resume: request.resume, options: { binding: authority.binding, model: request.model, placement: "hetzner" } }));
        } finally { worker.close(); launched.terminate(); await launched.finished; prepared.cleanup(); workerActive = false; activeNative = undefined; }
      }
      if (placement !== "mac") throw new Error("workspace requests for this run must come from the native worker");
      return encodeReply(await controller!.call(decodeCall(document)));
    } catch (error) { return encodeReply({ ok: false, status: "failed", error: String(error) }); }
  });
  process.stdin.once("end", () => { shutdown.abort(); activeNative?.terminate(); peer.close(); process.exitCode = 0; });
}
if (import.meta.main) {
  const configuration = process.argv[2] ?? "/etc/soverain-pi/controller.rn";
  if (process.env["SVRN_PI_LOCK_HELD"] === "1") serveController(configuration);
  else {
    const config = readConfiguration<ControllerConfig>(configuration);
    mkdirSync(config.stateRoot, { recursive: true, mode: 0o700 });
    const child = Bun.spawn(["/usr/bin/flock", "--exclusive", "--nonblock", "--close", join(config.stateRoot, "controller.lock"), process.execPath, process.argv[1]!, configuration],
      { stdio: ["inherit", "inherit", "inherit"], env: { ...process.env, SVRN_PI_LOCK_HELD: "1" } });
    process.exitCode = await child.exited;
  }
}
