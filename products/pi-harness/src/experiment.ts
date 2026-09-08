import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { spawnSync } from "node:child_process";
import { has } from "@soverain/soverain-kernel";
import { RunStore, draftManifest, freezeManifest, sprintChain, sprintStep, startRun, type Clock, type IsoUtcTimestamp, type Sha256Hex, type Judge, type Spawner } from "@soverain/sprint-core";
import { decodeReply, type Reply } from "./protocol.js";
import { payload, renown, sha256 } from "./renown.js";

export interface ExperimentFixture {
  readonly name: string;
  readonly prompt: string;
  readonly model: string;
  readonly mac: { readonly scope: string; readonly run: string };
  readonly hetzner: { readonly scope: string; readonly run: string };
  readonly report: { readonly scope: string; readonly run: string };
}
export interface PairedExperiment { readonly record: string; readonly passed: boolean; readonly reportScope: string; readonly reportRun: string }

/** {<Sprint actually invokes the complete harness twice, sequentially. Klint's injected judge requires each trusted controller's verified CompletionReturn; recordings are evidence of those executions, never substituted spawns. ^contract ^sprint ^klint>} */
export function runPairedExperiment(options: { fixture: string; config: string; cli: string; database: string }): PairedExperiment {
  const fixture = payload<ExperimentFixture>(readFileSync(options.fixture, "utf8"), ["experiment"]);
  if (!/^[a-z][a-z0-9-]*$/.test(fixture.name)) throw new Error("invalid experiment name");
  if (new Set([fixture.mac.run, fixture.hetzner.run, fixture.report.run]).size !== 3) throw new Error("paired placements and report require distinct runs");
  const cli = resolve(options.cli); const root = resolve(cli, ".."); const bytes = readFileSync(cli);
  const clock: Clock = { now: () => new Date().toISOString().replace(/\.\d{3}Z$/, "Z") as IsoUtcTimestamp };
  const prompt = renown("Pass only when the actual lifecycle returned a verified Writ CompletionReturn on its experiment branch, including its result, version witness and native verification evidence. Denied or pending delivery fails.", ["judgment", "contract"]);
  const reports = new Map<number, Reply>();
  const chains = (["mac", "hetzner"] as const).map(loop => sprintChain(`pi-${fixture.name}-${loop}`, [sprintStep({
    noun: `pi-${loop}`, spine: { artifact: cli.split("/").at(-1)!, digest: sha256(bytes), args: ["run", "--config", resolve(options.config), "--loop", loop, "--scope", fixture[loop].scope, "--run", fixture[loop].run, "--model", fixture.model, "--request", fixture.prompt] },
    tissue: prompt, print: has("evidence", "completion-return") })]));
  const manifests = chains.map(chain => freezeManifest(draftManifest(chain, { workspace: root, label: chain.noun,
    judge: { provider: "command", promptVersion: "pi-klint/1", promptDigest: sha256(prompt) as Sha256Hex }, spawner: { kind: "scoped", enforcement: "advisory" },
    irOptions: { namespace: "pi", revision: "1", compilerVersion: "pi-harness/1", provenance: { author: "soverain-pi", tool: "sprint", source: null, createdAt: clock.now() } } }), clock));
  let ordinal = 0;
  const spawner: Spawner = { kind: "scoped", spawn(request) {
    const index = ordinal++;
    const result = spawnSync(request.command, [...request.args], { cwd: request.cwd, env: { ...request.env, SOVERAIN2_ROOT: process.env["SOVERAIN2_ROOT"] }, timeout: 1200000, encoding: "utf8", maxBuffer: 8 * 1024 * 1024 });
    let valid = false;
    try {
      const reply = decodeReply(result.stdout ?? ""); reports.set(index, reply);
      const value = reply.value as { kind?: string; commit?: string; branch?: string; status?: string; verification?: { status: string; nativeSpecDigest: string; sourceDigest?: string; current?: boolean }[]; witness?: { covered: boolean; invertible: boolean }; metrics?: { model: string; placement: string } } | undefined;
      valid = result.status === 0 && reply.ok && value?.kind === "CompletionReturn" && /^(?:[a-f0-9]{40}|[a-f0-9]{64})$/.test(value.commit ?? "") && value.branch === `experiment/pi/${index === 0 ? fixture.mac.run : fixture.hetzner.run}` && value.status === "passed"
        && value.witness?.covered === true && value.witness.invertible === true && value.metrics?.model === fixture.model && value.metrics.placement === (index === 0 ? "mac" : "hetzner")
        && Array.isArray(value.verification) && value.verification.length > 0 && value.verification.every(item => item.status === "passed" && item.current === true && /^[a-f0-9]{64}$/.test(item.sourceDigest ?? "") && /^[a-f0-9]{64}$/.test(item.nativeSpecDigest));
    } catch {}
    return { exitCode: valid ? 0 : result.status || 1, signal: result.signal, stdout: valid ? "SPRINT-EVIDENCE: completion-return\n" : "", stderr: result.stderr ?? "", timedOut: result.error?.message.includes("ETIMEDOUT") ?? false };
  } };
  const judge: Judge = { id: "pi-klint", judge(request) {
    const reply = reports.get(ordinal - 1);
    const passed = reply?.ok === true && request.exitCode === 0 && request.evidence.includes("completion-return");
    return { verdict: passed ? "pass" : "fail", rationale: renown(passed ? "The full scoped lifecycle returned a verified checkpoint." : "The lifecycle did not produce an acceptable checkpoint.", ["judgment", "evidence"], reply), reason: "judged",
      provenance: { adapter: "pi-klint", modelId: "deterministic-controller-evidence", promptDigest: sha256(prompt) as Sha256Hex, promptVersion: "pi-klint/1", temperature: "0", at: clock.now() } };
  } };
  const store = new RunStore({ db: options.database, env: {} });
  try {
    const runs = chains.map((chain, index) => startRun(chain, manifests[index]!, { spawner, judge, clock, store, readArtifact: path => readFileSync(resolve(root, path)), timeoutMs: 1200000 }));
    return { passed: runs.every(report => report.ok) && reports.size === 2, reportScope: fixture.report.scope, reportRun: fixture.report.run,
      record: renown("These sequential runs used an identical fixture and model. Both placements execute even if the first returns failure. The report preserves actual lifecycle returns, settings and measurements for placement comparison.", ["experiment", "sprint", "klint", "evidence", "result"], { fixture, manifests, runs, placements: Object.fromEntries([...reports].map(([index, reply]) => [index === 0 ? "mac" : "hetzner", reply])) }) };
  } finally { store.close(); }
}
