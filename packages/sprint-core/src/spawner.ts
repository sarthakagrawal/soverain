/** Injected process execution and the deterministic step-to-WorkAtom embedding. */
import { spawnSync } from "node:child_process";
import { basename, resolve, sep } from "node:path";
import { compoundNounPattern, type WorkAtom } from "@soverain/soverain-kernel";
import { canonicalJson, sha256, SprintError, type Sha256Hex, type Spine, type SprintStep } from "./types.js";

export interface SpawnRequest {
  readonly command: string;
  readonly args: readonly string[];
  readonly cwd: string;
  readonly env: Readonly<Record<string, string>>;
  readonly timeoutMs: number;
}

export interface SpawnResult {
  readonly exitCode: number | null;
  readonly signal: string | null;
  readonly stdout: string;
  readonly stderr: string;
  readonly timedOut: boolean;
}

export interface Spawner {
  readonly kind: "system" | "recorded" | "scoped";
  spawn(request: SpawnRequest): SpawnResult;
}

export const systemSpawner: Spawner = Object.freeze({
  kind: "system" as const,
  spawn(request: SpawnRequest): SpawnResult {
    try {
      const result = spawnSync(request.command, [...request.args], {
        cwd: request.cwd,
        env: { ...request.env },
        encoding: "utf8",
        timeout: request.timeoutMs,
        maxBuffer: 8 * 1024 * 1024,
        stdio: ["ignore", "pipe", "pipe"],
      });
      if (result.error !== undefined && result.error !== null) {
        const timedOut = (result.error as NodeJS.ErrnoException).code === "ETIMEDOUT";
        if (!timedOut) throw new SprintError("SP102", `spawn failed: ${result.error.message}`, { cause: result.error });
        return { exitCode: null, signal: "SIGTERM", stdout: result.stdout ?? "", stderr: result.stderr ?? "", timedOut: true };
      }
      return {
        exitCode: result.status,
        signal: result.signal,
        stdout: result.stdout ?? "",
        stderr: result.stderr ?? "",
        timedOut: result.status === null && result.signal === "SIGTERM",
      };
    } catch (error) {
      if (error instanceof SprintError) throw error;
      throw new SprintError("SP102", "spawn execution failure", { cause: error });
    }
  },
});

export interface RecordedSpawn {
  readonly key: Sha256Hex;
  readonly result: SpawnResult;
}

export function recordedSpawner(fixtures: readonly RecordedSpawn[]): Spawner {
  const records = new Map(fixtures.map((fixture) => [fixture.key, fixture.result]));
  return Object.freeze({
    kind: "recorded" as const,
    spawn(request: SpawnRequest): SpawnResult {
      const result = records.get(spawnKey(request));
      if (result === undefined) throw new SprintError("SP102", `no recorded spawn for ${spawnKey(request)}`);
      return Object.freeze({ ...result });
    },
  });
}

function forward(value: string): string {
  return value.split(sep).join("/");
}

export function spawnKey(request: SpawnRequest): Sha256Hex {
  const root = forward(resolve(request.cwd)).replace(/\/$/, "");
  const args = request.args.map((arg) => {
    const normalized = forward(arg);
    return normalized === root ? "." : normalized.startsWith(`${root}/`) ? normalized.slice(root.length + 1) : normalized;
  });
  return sha256(canonicalJson({ args, command: basename(request.command), timeoutMs: request.timeoutMs }));
}

export const SPRINT_ENV_ALLOWLIST: readonly string[] = Object.freeze([
  "PATH",
  "HOME",
  "LANG",
  "LC_ALL",
  "TERM",
  "TMPDIR",
  "SOVERAIN_HOME",
]);
export const DEFAULT_STEP_TIMEOUT_MS = 60_000;
export const EVIDENCE_MARKER: "SPRINT-EVIDENCE: " = "SPRINT-EVIDENCE: ";

export interface EvidenceReport {
  readonly tags: readonly string[];
  readonly ignored: number;
}

export function collectEvidence(stdout: string): EvidenceReport {
  const tags = new Set<string>();
  let ignored = 0;
  for (const rawLine of stdout.split("\n")) {
    const line = rawLine.endsWith("\r") ? rawLine.slice(0, -1) : rawLine;
    if (!line.startsWith(EVIDENCE_MARKER)) continue;
    const tag = line.slice(EVIDENCE_MARKER.length);
    if (`${EVIDENCE_MARKER}${tag}` !== line || !compoundNounPattern.test(tag)) {
      ignored += 1;
      continue;
    }
    tags.add(tag);
  }
  return Object.freeze({ tags: Object.freeze([...tags].sort()), ignored });
}

export interface StepAtomContext {
  readonly runId: string;
  readonly chainNoun: SprintStep["noun"];
  readonly ordinal: number;
  readonly step: SprintStep;
  readonly result: SpawnResult;
  readonly evidence: readonly string[];
}

export function stepAtom(context: StepAtomContext): WorkAtom {
  const exit = context.result.exitCode === null ? "null" : String(context.result.exitCode);
  return Object.freeze({
    id: `${context.runId}#${String(context.ordinal).padStart(4, "0")}`,
    process: `sprint:${context.chainNoun}`,
    resource: context.step.spine.artifact,
    operation: "sprint.step",
    method: context.step.noun,
    before: null,
    after: sha256(`${context.result.stdout}\u0000${context.result.stderr}`),
    labels: new Set([
      `exit:${exit}`,
      `signal:${context.result.signal ?? "none"}`,
      `timedout:${String(context.result.timedOut)}`,
    ]),
    evidence: new Set(context.evidence),
  }) as unknown as WorkAtom;
}

export interface StepEnvContext {
  readonly env: Readonly<Record<string, string | undefined>>;
  readonly runId: string;
  readonly chainNoun: string;
  readonly stepNoun: string;
  readonly ordinal: number;
  readonly workspace: string;
}

export function stepEnv(context: StepEnvContext): Readonly<Record<string, string>> {
  const env: Record<string, string> = {};
  for (const name of SPRINT_ENV_ALLOWLIST) {
    const value = context.env[name];
    if (value !== undefined) env[name] = value;
  }
  env["SPRINT_RUN_ID"] = context.runId;
  env["SPRINT_CHAIN"] = context.chainNoun;
  env["SPRINT_STEP"] = context.stepNoun;
  env["SPRINT_ORDINAL"] = String(context.ordinal);
  env["SPRINT_WORKSPACE"] = context.workspace;
  return Object.freeze(env);
}

export function verifySpineDigest(artifactBytes: Uint8Array, spine: Spine): boolean {
  return sha256(artifactBytes) === spine.digest;
}

export interface SpineCommandContext {
  readonly env?: Readonly<Record<string, string | undefined>>;
  readonly runId?: string;
  readonly chainNoun?: string;
  readonly stepNoun?: string;
  readonly ordinal?: number;
  readonly timeoutMs?: number;
}

export function spineCommand(spine: Spine, workspace: string, context: SpineCommandContext = {}): SpawnRequest {
  return Object.freeze({
    command: process.execPath,
    args: Object.freeze([resolve(workspace, spine.artifact), ...spine.args]),
    cwd: resolve(workspace),
    env: stepEnv({
      env: context.env ?? process.env,
      runId: context.runId ?? "",
      chainNoun: context.chainNoun ?? "",
      stepNoun: context.stepNoun ?? "",
      ordinal: context.ordinal ?? 0,
      workspace: resolve(workspace),
    }),
    timeoutMs: context.timeoutMs ?? DEFAULT_STEP_TIMEOUT_MS,
  });
}
