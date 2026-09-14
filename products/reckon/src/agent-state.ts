export const RUN_STATES = [
  "queued",
  "researching",
  "verifying",
  "awaiting-decision",
  "superseded",
  "closed-rejected",
  "approved",
  "committing",
  "verifying-effect",
  "completed",
  "stale",
  "uncertain",
] as const;

export type RunState = typeof RUN_STATES[number];
export type HumanRuling = "yes" | "no" | "feedback";

const NEXT: Readonly<Record<RunState, readonly RunState[]>> = {
  queued: ["researching"],
  researching: ["verifying"],
  verifying: ["awaiting-decision", "researching"],
  "awaiting-decision": ["superseded", "closed-rejected", "approved", "stale"],
  superseded: ["researching"],
  "closed-rejected": [],
  approved: ["committing", "stale", "uncertain"],
  committing: ["verifying-effect", "stale", "uncertain"],
  "verifying-effect": ["completed", "stale", "uncertain"],
  completed: [],
  stale: ["researching"],
  uncertain: [],
};

export function canTransition(from: RunState, to: RunState): boolean {
  return NEXT[from].includes(to);
}

export function assertTransition(from: RunState, to: RunState): void {
  if (!canTransition(from, to)) throw new Error(`Invalid Reckon run transition: ${from} -> ${to}`);
}

export function rulingState(ruling: HumanRuling): RunState {
  if (ruling === "yes") return "approved";
  if (ruling === "no") return "closed-rejected";
  return "superseded";
}

export function isTerminalState(state: RunState): boolean {
  return state === "closed-rejected" || state === "completed" || state === "uncertain";
}

export function allTransitions(): readonly { readonly from: RunState; readonly to: RunState }[] {
  return RUN_STATES.flatMap((from) => NEXT[from].map((to) => ({ from, to })));
}
