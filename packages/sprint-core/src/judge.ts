/** Injected tissue judgment. Model-backed judgment is explicit and interlocked. */
import { type } from "arktype";
import { canonicalJson, sha256, SprintError, type Clock, type CompoundNoun, type IsoUtcTimestamp, type Sha256Hex } from "./types.js";
import type { Spawner } from "./spawner.js";

export type Verdict = "pass" | "fail" | "abstain";
export const PROMPT_VERSION: "sprint-tissue@1" = "sprint-tissue@1";
export const JUDGE_INTERLOCK_ENV: "SPRINT_JUDGE" = "SPRINT_JUDGE";
export const JUDGE_COMMAND_ENV: "SPRINT_JUDGE_COMMAND" = "SPRINT_JUDGE_COMMAND";
export const STDOUT_EXCERPT_BYTES = 4096;

export interface JudgeRequest {
  readonly chainNoun: CompoundNoun;
  readonly stepNoun: CompoundNoun;
  readonly ordinal: number;
  readonly tissue: string;
  readonly evidence: readonly string[];
  readonly exitCode: number | null;
  readonly signal: string | null;
  readonly timedOut: boolean;
  readonly stdoutDigest: Sha256Hex;
  readonly stderrDigest: Sha256Hex;
  readonly stdoutExcerpt: string;
  readonly promptVersion: string;
}

export interface JudgmentProvenance {
  readonly adapter: string;
  readonly modelId: string;
  readonly promptDigest: Sha256Hex;
  readonly promptVersion: string;
  readonly temperature: string;
  readonly at: IsoUtcTimestamp;
}

export type JudgmentReason = "judged" | "no-fixture" | "invalid-output" | "provider-error";

export interface Judgment {
  readonly verdict: Verdict;
  readonly rationale: string;
  readonly reason: JudgmentReason;
  readonly provenance: JudgmentProvenance;
}

export interface Judge {
  readonly id: string;
  judge(request: JudgeRequest): Judgment;
}

export interface RecordedJudgment {
  readonly key: Sha256Hex;
  readonly verdict: Verdict;
  readonly rationale: string;
}

const outputSchema = type({ "+": "reject", verdict: "'pass' | 'fail' | 'abstain'", rationale: "string" });
const judgmentSchema = type({
  "+": "reject",
  verdict: "'pass' | 'fail' | 'abstain'",
  rationale: "string",
  reason: "'judged' | 'no-fixture' | 'invalid-output' | 'provider-error'",
  provenance: {
    "+": "reject",
    adapter: "string",
    modelId: "string",
    promptDigest: "string",
    promptVersion: "string",
    temperature: "string",
    at: "string",
  },
});

export type JudgmentOutcome =
  | { readonly ok: true; readonly judgment: Judgment }
  | { readonly ok: false; readonly errors: readonly { readonly code: "SP007"; readonly path: readonly (string | number)[]; readonly message: string }[] };

export function canonicalRequestKey(request: JudgeRequest): Sha256Hex {
  return sha256(canonicalJson({ ...request, evidence: [...new Set(request.evidence)].sort() }));
}

function provenance(
  adapter: string,
  modelId: string,
  promptDigest: Sha256Hex,
  clock: Clock,
  promptVersion: string = PROMPT_VERSION,
): JudgmentProvenance {
  return Object.freeze({ adapter, modelId, promptDigest, promptVersion, temperature: "0", at: clock.now() });
}

export function recordedJudge(fixtures: readonly RecordedJudgment[], clock: Clock, promptDigest: Sha256Hex): Judge {
  const records = new Map(fixtures.map((fixture) => [fixture.key, fixture]));
  return Object.freeze({
    id: "recorded",
    judge(request: JudgeRequest): Judgment {
      const fixture = records.get(canonicalRequestKey(request));
      if (fixture === undefined) {
        return Object.freeze({
          verdict: "abstain",
          rationale: "no recorded judgment for this request",
          reason: "no-fixture",
          provenance: provenance("recorded", "none", promptDigest, clock, request.promptVersion),
        });
      }
      return Object.freeze({
        verdict: fixture.verdict,
        rationale: fixture.rationale,
        reason: "judged",
        provenance: provenance("recorded", "none", promptDigest, clock, request.promptVersion),
      });
    },
  });
}

export interface CommandJudgeOptions {
  readonly env: Readonly<Record<string, string | undefined>>;
  readonly spawner: Spawner;
  readonly clock: Clock;
  readonly promptDigest: Sha256Hex;
  readonly promptText: string;
}

export function renderJudgePrompt(template: string, request: JudgeRequest): string {
  return template
    .replaceAll("{{TISSUE}}", request.tissue)
    .replaceAll("{{EVIDENCE}}", request.evidence.join("\n"))
    .replaceAll("{{EXIT_CODE}}", request.exitCode === null ? "null" : String(request.exitCode))
    .replaceAll("{{SIGNAL}}", request.signal ?? "none")
    .replaceAll("{{TIMED_OUT}}", String(request.timedOut));
}

function invalidJudgment(options: CommandJudgeOptions, modelId: string, rationale: string, reason: JudgmentReason = "invalid-output"): Judgment {
  return Object.freeze({
    verdict: "abstain",
    rationale,
    reason,
    provenance: provenance("command", modelId, options.promptDigest, options.clock),
  });
}

export function commandJudge(options: CommandJudgeOptions): Judge {
  if (options.env[JUDGE_INTERLOCK_ENV] !== "command") {
    throw new SprintError("SP006", `${JUDGE_INTERLOCK_ENV}=command is required for the command judge`);
  }
  const command = options.env[JUDGE_COMMAND_ENV] ?? "claude";
  return Object.freeze({
    id: "command",
    judge(request: JudgeRequest): Judgment {
      let result;
      try {
        result = options.spawner.spawn({
          command,
          args: ["-p", renderJudgePrompt(options.promptText, request)],
          cwd: process.cwd(),
          env: {},
          timeoutMs: 60_000,
        });
      } catch (error) {
        return invalidJudgment(options, command, error instanceof Error ? error.message : String(error), "provider-error");
      }
      if (result.exitCode !== 0 || result.timedOut) return invalidJudgment(options, command, "judge process did not complete successfully");
      let parsed: unknown;
      try {
        parsed = JSON.parse(result.stdout);
      } catch {
        return invalidJudgment(options, command, "judge output is not JSON");
      }
      const checked = outputSchema(parsed);
      if (checked instanceof type.errors) return invalidJudgment(options, command, checked.summary);
      return Object.freeze({
        verdict: checked.verdict,
        rationale: checked.rationale,
        reason: "judged",
        provenance: provenance("command", command, options.promptDigest, options.clock, request.promptVersion),
      });
    },
  });
}

export interface JudgeFromEnvOptions {
  readonly fixtures: readonly RecordedJudgment[];
  readonly clock: Clock;
  readonly promptDigest: Sha256Hex;
  readonly promptText: string;
  readonly spawner: Spawner;
}

export function judgeFromEnv(env: Readonly<Record<string, string | undefined>>, options: JudgeFromEnvOptions): Judge {
  return env[JUDGE_INTERLOCK_ENV] === "command"
    ? commandJudge({ env, spawner: options.spawner, clock: options.clock, promptDigest: options.promptDigest, promptText: options.promptText })
    : recordedJudge(options.fixtures, options.clock, options.promptDigest);
}

export function validateJudgment(value: unknown): JudgmentOutcome {
  const checked = judgmentSchema(value);
  if (checked instanceof type.errors) {
    return { ok: false, errors: [{ code: "SP007", path: [], message: checked.summary }] };
  }
  if (!/^[0-9a-f]{64}$/.test(checked.provenance.promptDigest) || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/.test(checked.provenance.at)) {
    return { ok: false, errors: [{ code: "SP007", path: ["provenance"], message: "invalid judgment provenance" }] };
  }
  return { ok: true, judgment: Object.freeze(checked as Judgment) };
}

export const PROPOSAL_MARKER: "SPRINT-PROPOSAL: " = "SPRINT-PROPOSAL: ";

export function collectProposals(rationale: string): readonly string[] {
  return Object.freeze(
    rationale
      .split(/\r?\n/)
      .filter((line) => line.startsWith(PROPOSAL_MARKER))
      .map((line) => line.slice(PROPOSAL_MARKER.length).trim())
      .filter((line) => line.length > 0),
  );
}
