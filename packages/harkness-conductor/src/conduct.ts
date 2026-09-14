/**
 * {<The sequencing, written as an explicit state machine rather than as
 * imperative orchestration, so every transition can be read as a whole and
 * tested exhaustively. This is the invention his ruling D1 keeps
 * server-side: a logged prompt shows what one move said and never shows which
 * move comes next given these results. ^module ^conduct ^proprietary>}
 *
 * {<The conductor performs no input or output. It does not spawn, fetch or
 * write; it returns moves and a next state, and the client does everything
 * physical. A test asserts the absence by reading this file's own bytes.
 * ^no-io ^origin(d1)>}
 */
import type { Move, MoveCaps } from "@soverain/harkness-protocol/move";
import type { Verdict } from "@soverain/harkness-protocol/verdict";
import { TIER_ABILITY, type Tier } from "@soverain/harkness-protocol/tier";
import type { Schedule } from "./schedule.js";
import { STANCE_OBLIGATION } from "./seeds.js";

/**
 * {<Named phases, in the order a run passes through them. A run never moves
 * backwards except from approving to synthesizing, which is the return path,
 * and that edge is counted. ^phases>}
 */
export const PHASES = [
  "planned",
  "building",
  "opposing",
  "barring",
  "spreading",
  "synthesizing",
  "approving",
  "landed",
  "blocked",
] as const;
export type Phase = (typeof PHASES)[number];

export interface RunState {
  readonly runId: string;
  readonly phase: Phase;
  readonly round: number;
  /** {<Per version: has a builder returned an artifact. ^field>} */
  readonly built: readonly boolean[];
  /** {<Per version: the bar's verdict, or null while unread. ^field>} */
  readonly barred: readonly (Verdict | null)[];
  /** {<Per version: admissible adversarial findings raised against it. ^field>} */
  readonly opposed: readonly boolean[];
  /** {<Null until the client reports it; false means the floor was not met. ^field>} */
  readonly spreadMet: boolean | null;
  readonly synthesized: boolean;
  readonly approval: "approve" | "return" | null;
  readonly reason?: string;
}

export type ConductStep =
  /** {<Work for the client to run now. ^step>} */
  | { readonly kind: "moves"; readonly moves: readonly Move[]; readonly state: RunState }
  /**
   * {<Nothing to dispatch until the client reports what it already has. Named
   * rather than expressed as an empty move list, because a caller must be able
   * to tell "run these" from "report first" without comparing states.
   * ^step ^explicit-waiting>}
   */
  | { readonly kind: "waiting"; readonly state: RunState; readonly awaiting: string }
  | { readonly kind: "landed"; readonly state: RunState }
  | { readonly kind: "blocked"; readonly state: RunState; readonly reason: string };

export function initialState(runId: string, versions: number): RunState {
  return {
    runId,
    phase: "planned",
    round: 1,
    built: Array.from({ length: versions }, () => false),
    barred: Array.from({ length: versions }, () => null),
    opposed: Array.from({ length: versions }, () => false),
    spreadMet: null,
    synthesized: false,
    approval: null,
  };
}

function caps(schedule: Schedule): MoveCaps {
  return {
    timeoutMs: schedule.envelope.spend.max_runtime_ms,
    maxTokens: schedule.envelope.spend.max_tokens,
    maxCostMicroUsd: schedule.envelope.spend.max_cost_microusd,
  };
}

/**
 * {<A move may never ask for more than the run's envelope allows, which is the
 * delegation rule this repository already enforces on a child scope, applied
 * to a move. ^function ^narrowing>}
 */
export function withinEnvelope(schedule: Schedule, tier: Tier): boolean {
  return TIER_ABILITY[tier] <= schedule.envelope.compute.ability_level;
}

function move(
  schedule: Schedule,
  state: RunState,
  index: number,
  tier: Tier,
  transport: "workspace" | "chat",
  prompt: string,
  expects: string,
  versionIndex?: number,
): Move {
  if (!withinEnvelope(schedule, tier)) {
    throw new Error(`tier ${tier} exceeds the run envelope's ability level`);
  }
  return {
    moveId: `${state.runId}-${state.phase}-${state.round}-${index}`,
    runId: state.runId,
    transport,
    tier,
    prompt,
    promptVersion: "harkness-move@1",
    ...(versionIndex === undefined ? {} : { versionIndex }),
    expects,
    caps: caps(schedule),
  };
}

/**
 * {<One transition. Pure, and exported so every edge can be tested in
 * isolation. A phase change that needs no model returns no moves, which is why
 * `conduct` below folds those away rather than making a caller round-trip for
 * them. ^function ^deterministic ^reducer>}
 */
export function advance(schedule: Schedule, state: RunState): ConductStep {
  const versions = schedule.versions;

  if (state.phase === "blocked") return { kind: "blocked", state, reason: state.reason ?? "blocked" };
  if (state.phase === "landed") return { kind: "landed", state };

  if (state.phase === "planned") {
    const moves = schedule.seeds.map((seed, index) =>
      move(
        schedule,
        state,
        index,
        "builder",
        "workspace",
        `${STANCE_OBLIGATION[seed.stance]}\n\nBuild the task in this workspace. Start from ${seed.order}, and let the first artifact be ${seed.opening}.`,
        "artifact@1",
        seed.versionIndex,
      ),
    );
    return { kind: "moves", moves, state: { ...state, phase: "building" } };
  }

  if (state.phase === "building") {
    if (!state.built.every(Boolean)) return { kind: "waiting", state, awaiting: "artifacts from every version" };
    const next: Phase = schedule.bar.includes("t0.5-adversarial") && versions > 1 ? "opposing" : "barring";
    return { kind: "moves", moves: [], state: { ...state, phase: next } };
  }

  if (state.phase === "opposing") {
    if (state.opposed.every(Boolean)) return { kind: "moves", moves: [], state: { ...state, phase: "barring" } };
    // Each version is opposed by a breaker seeded from a DIFFERENT version's
    // provider, so the critic is never the builder's own model.
    const moves = state.opposed
      .map((done, index) => ({ done, index }))
      .filter((entry) => !entry.done)
      .map((entry) =>
        move(
          schedule,
          state,
          entry.index,
          "builder",
          "workspace",
          "Write failing tests that this version should pass and does not. Every finding carries invocations demonstrating ground truth; a finding with no runnable demonstration is not a finding.",
          "findings@1",
          entry.index,
        ),
      );
    return { kind: "moves", moves, state };
  }

  if (state.phase === "barring") {
    if (state.barred.some((verdict) => verdict === null)) {
      const moves = state.barred
        .map((verdict, index) => ({ verdict, index }))
        .filter((entry) => entry.verdict === null)
        .map((entry) =>
          move(
            schedule,
            state,
            entry.index,
            "referee",
            "chat",
            "Read the deterministic results below and answer pass, fail or ambiguous. Do not quote raw output.",
            "reading@1",
            entry.index,
          ),
        );
      return { kind: "moves", moves, state };
    }
    const passing = state.barred.filter((verdict) => verdict === "pass").length;
    if (passing === 0) {
      const reason = "no version cleared the bar";
      return { kind: "blocked", state: { ...state, phase: "blocked", reason }, reason };
    }
    const next: Phase = versions > 1 ? "spreading" : "approving";
    return { kind: "moves", moves: [], state: { ...state, phase: next } };
  }

  if (state.phase === "spreading") {
    if (state.spreadMet === null) return { kind: "waiting", state, awaiting: "the measured spread" };
    if (state.spreadMet === false) {
      // The anti-gaming rule: report and ask, never silently lower the bound.
      const reason =
        "the divergence floor was not met; report the result and request a separate decision rather than lowering the bound";
      return { kind: "blocked", state: { ...state, phase: "blocked", reason }, reason };
    }
    return { kind: "moves", moves: [], state: { ...state, phase: "synthesizing" } };
  }

  if (state.phase === "synthesizing") {
    if (!state.synthesized) {
      const moves = [
        move(
          schedule,
          state,
          0,
          "judge",
          "workspace",
          "Read every version. Say what each saw that the others missed, where each produced truth and where it produced decoration, and then decide the stronger design. Never average incompatible readings; decide, and say why.",
          "synthesis@1",
        ),
      ];
      return { kind: "moves", moves, state };
    }
    return { kind: "moves", moves: [], state: { ...state, phase: "approving" } };
  }

  if (state.phase === "approving") {
    if (state.approval === null) {
      const moves = [
        move(
          schedule,
          state,
          0,
          "judge",
          "workspace",
          "You did not build this and you are not responsible for it. Run every check yourself and do not trust the report. Approve only with no blocking finding.",
          "approval@1",
        ),
      ];
      return { kind: "moves", moves, state };
    }
    if (state.approval === "approve") return { kind: "landed", state: { ...state, phase: "landed" } };
    if (state.round >= schedule.rounds) {
      const reason = `returned at round ${state.round} of ${schedule.rounds}`;
      return { kind: "blocked", state: { ...state, phase: "blocked", reason }, reason };
    }
    return {
      kind: "moves",
      moves: [],
      state: { ...state, phase: "synthesizing", round: state.round + 1, synthesized: false, approval: null },
    };
  }

  const reason = `unreachable phase '${state.phase}'`;
  return { kind: "blocked", state: { ...state, phase: "blocked", reason }, reason };
}

/** {<How many pure transitions may fold into one step before the machine is judged broken. ^constant ^guard>} */
export const MAX_FOLDED_TRANSITIONS = 8;

/**
 * {<The caller's entry point. It folds away every transition that needs no
 * model — building to opposing, barring to spreading, and the rest — so a step
 * is always either work to run, a request to report, or a terminal state. A
 * caller never sees an empty move list. ^function ^fold ^caller-facing>}
 */
export function conduct(schedule: Schedule, state: RunState): ConductStep {
  let current = state;
  for (let folded = 0; folded <= MAX_FOLDED_TRANSITIONS; folded += 1) {
    const step = advance(schedule, current);
    if (step.kind !== "moves") return step;
    if (step.moves.length > 0) return step;
    if (step.state.phase === current.phase) {
      const reason = `no progress at phase '${current.phase}'`;
      return { kind: "blocked", state: { ...current, phase: "blocked", reason }, reason };
    }
    current = step.state;
  }
  const reason = `more than ${MAX_FOLDED_TRANSITIONS} transitions folded without work`;
  return { kind: "blocked", state: { ...current, phase: "blocked", reason }, reason };
}
