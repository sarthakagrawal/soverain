/** Synchronous Sprint execution: deterministic gate first, judgment second. */
import { evaluateForm, explain, type Explanation, type WorkAtom } from "@soverain/soverain-kernel";
import { collectProposals, type Judge, type Judgment } from "./judge.js";
import { chainDigest, canonicalJson, sha256, SprintError, type Clock, type CompoundNoun, type SprintChain, type SprintStep } from "./types.js";
import { verifyManifest, type RunManifest } from "./manifest.js";
import {
  collectEvidence,
  DEFAULT_STEP_TIMEOUT_MS,
  spineCommand,
  stepAtom,
  verifySpineDigest,
  type Spawner,
} from "./spawner.js";
import { type RunStatus, RunStore, type StepRecord, type StepStatus } from "./store.js";

export interface RunDeps {
  readonly spawner: Spawner;
  readonly judge: Judge;
  readonly clock: Clock;
  readonly store: RunStore;
  readonly readArtifact: (workspaceRelativePath: string) => Uint8Array;
  readonly timeoutMs?: number;
}

export interface RunOptions {
  readonly resume?: boolean;
}

export interface StepOutcome {
  readonly ordinal: number;
  readonly noun: CompoundNoun;
  readonly status: StepStatus;
  readonly gate: boolean;
  readonly evidence: readonly string[];
  readonly ignoredEvidence: number;
  readonly exitCode: number | null;
  readonly judgment: Judgment | null;
  readonly reused: boolean;
}

export interface RunReport {
  readonly ok: boolean;
  readonly schema: "sprint-run/1";
  readonly runId: string;
  readonly status: RunStatus;
  readonly resumed: boolean;
  readonly steps: readonly StepOutcome[];
  readonly proposals: readonly string[];
}

export function stepVerdict(gate: boolean, judgment: Judgment | null): StepStatus {
  if (!gate) return "failed";
  if (judgment === null) return "blocked";
  switch (judgment.verdict) {
    case "pass":
      return "passed";
    case "fail":
      return "failed";
    case "abstain":
      return "blocked";
  }
}

export function evaluateGate(step: SprintStep, atom: WorkAtom): boolean {
  return evaluateForm(step.print, atom);
}

export function explainGate(step: SprintStep, atom: WorkAtom): Explanation {
  return explain(step.print, atom);
}

function excerpt(stdout: string): string {
  const bytes = Buffer.from(stdout, "utf8");
  if (bytes.length <= 4096) return stdout;
  let start = bytes.length - 4096;
  while (start < bytes.length && (bytes[start]! & 0xc0) === 0x80) start += 1;
  return bytes.subarray(start).toString("utf8");
}

function outcomeFromRecord(record: StepRecord): StepOutcome {
  return Object.freeze({
    ordinal: record.ordinal,
    noun: record.noun,
    status: record.status,
    gate: record.gate,
    evidence: record.evidence,
    ignoredEvidence: record.ignoredEvidence,
    exitCode: record.exitCode,
    judgment: record.judgment === null ? null : (JSON.parse(record.judgment) as Judgment),
    reused: true,
  });
}

function skippedRecord(manifest: RunManifest, chain: SprintChain, ordinal: number, clock: Clock): StepRecord {
  const step = chain.steps[ordinal]!;
  const at = clock.now();
  return Object.freeze({
    runId: manifest.runId,
    ordinal,
    noun: step.noun,
    spineDigest: step.spine.digest,
    status: "skipped",
    gate: false,
    exitCode: null,
    signal: null,
    timedOut: false,
    stdoutDigest: null,
    stderrDigest: null,
    evidence: Object.freeze([]),
    ignoredEvidence: 0,
    judgeVerdict: null,
    judgeReason: null,
    judgment: null,
    startedAt: at,
    endedAt: at,
  });
}

function statusForRun(status: StepStatus): RunStatus {
  return status === "blocked" ? "blocked" : status === "passed" ? "passed" : "failed";
}

export function startRun(chain: SprintChain, manifest: RunManifest, deps: RunDeps, _options: RunOptions = {}): RunReport {
  const verified = verifyManifest(manifest);
  if (!verified.ok) throw new SprintError(verified.errors[0]!.code, verified.errors[0]!.message);
  if (chainDigest(chain) !== manifest.chainDigest) throw new SprintError("SP009", "chain digest does not match the run manifest");

  const artifacts = new Map<string, Uint8Array>();
  for (let ordinal = 0; ordinal < chain.steps.length; ordinal += 1) {
    const step = chain.steps[ordinal]!;
    let bytes: Uint8Array;
    try {
      bytes = deps.readArtifact(step.spine.artifact);
    } catch (error) {
      throw new SprintError("SP103", `cannot read spine artifact at ordinal ${ordinal}`, { cause: error });
    }
    if (!(bytes instanceof Uint8Array)) throw new SprintError("SP103", `artifact reader returned no bytes at ordinal ${ordinal}`);
    if (!verifySpineDigest(bytes, step.spine)) throw new SprintError("SP005", `spine digest mismatch at ordinal ${ordinal}`);
    artifacts.set(step.spine.artifact, bytes);
  }

  const opened = deps.store.openRun(manifest, deps.clock);
  const previous = new Map(deps.store.readSteps(manifest.runId).map((record) => [record.ordinal, record]));
  const outcomes: StepOutcome[] = [];
  const proposalIds: string[] = [];
  let stop: StepStatus | null = null;

  for (let ordinal = 0; ordinal < chain.steps.length; ordinal += 1) {
    const step = chain.steps[ordinal]!;
    const stored = previous.get(ordinal);
    if (stop === null && stored?.status === "passed") {
      outcomes.push(outcomeFromRecord(stored));
      continue;
    }
    if (stop !== null) {
      const skipped = skippedRecord(manifest, chain, ordinal, deps.clock);
      if (stored === undefined) deps.store.recordStep(skipped);
      outcomes.push(Object.freeze({
        ordinal,
        noun: step.noun,
        status: "skipped",
        gate: false,
        evidence: Object.freeze([]),
        ignoredEvidence: 0,
        exitCode: null,
        judgment: null,
        reused: false,
      }));
      continue;
    }

    const startedAt = deps.clock.now();
    const result = deps.spawner.spawn(
      spineCommand(step.spine, manifest.workspace, {
        env: process.env,
        runId: manifest.runId,
        chainNoun: chain.noun,
        stepNoun: step.noun,
        ordinal,
        timeoutMs: deps.timeoutMs ?? DEFAULT_STEP_TIMEOUT_MS,
      }),
    );
    const evidence = collectEvidence(result.stdout);
    const atom = stepAtom({ runId: manifest.runId, chainNoun: chain.noun, ordinal, step, result, evidence: evidence.tags });
    const gate = evaluateGate(step, atom);
    const judgment = gate
      ? deps.judge.judge({
          chainNoun: chain.noun,
          stepNoun: step.noun,
          ordinal,
          tissue: step.tissue,
          evidence: evidence.tags,
          exitCode: result.exitCode,
          signal: result.signal,
          timedOut: result.timedOut,
          stdoutDigest: sha256(result.stdout),
          stderrDigest: sha256(result.stderr),
          stdoutExcerpt: excerpt(result.stdout),
          promptVersion: manifest.judge.promptVersion,
        })
      : null;
    const status = stepVerdict(gate, judgment);
    const endedAt = deps.clock.now();
    const record: StepRecord = Object.freeze({
      runId: manifest.runId,
      ordinal,
      noun: step.noun,
      spineDigest: step.spine.digest,
      status,
      gate,
      exitCode: result.exitCode,
      signal: result.signal,
      timedOut: result.timedOut,
      stdoutDigest: sha256(result.stdout),
      stderrDigest: sha256(result.stderr),
      evidence: evidence.tags,
      ignoredEvidence: evidence.ignored,
      judgeVerdict: judgment?.verdict ?? null,
      judgeReason: judgment?.reason ?? null,
      judgment: judgment === null ? null : canonicalJson(judgment),
      startedAt,
      endedAt,
    });
    if (stored === undefined) deps.store.recordStep(record);
    else if (stored.status !== status || stored.judgment !== record.judgment) {
      throw new SprintError("SP101", `resume would overwrite terminal step ${ordinal}; start a new labeled run`);
    }

    if (judgment !== null) {
      for (const text of collectProposals(judgment.rationale)) {
        proposalIds.push(
          deps.store.recordProposal(
            { runId: manifest.runId, ordinal, currentSpineDigest: step.spine.digest, text, rationale: judgment.rationale },
            deps.clock,
          ),
        );
      }
    }
    outcomes.push(Object.freeze({ ordinal, noun: step.noun, status, gate, evidence: evidence.tags, ignoredEvidence: evidence.ignored, exitCode: result.exitCode, judgment, reused: false }));
    if (status !== "passed") stop = status;
  }

  const finalStatus: RunStatus = stop === null ? "passed" : statusForRun(stop);
  deps.store.closeRun(manifest.runId, finalStatus, deps.clock);
  return Object.freeze({
    ok: finalStatus === "passed",
    schema: "sprint-run/1" as const,
    runId: manifest.runId,
    status: finalStatus,
    resumed: opened.resumed,
    steps: Object.freeze(outcomes),
    proposals: Object.freeze(proposalIds),
  });
}
