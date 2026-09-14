/**
 * {<A move is the only thing that crosses the wire from the conductor to the
 * client. The conductor never runs a model: it emits a move, the client renders
 * it against local content, runs it on the user's own provider with the user's
 * own credentials, validates the reply, and returns a structured result rather
 * than the tree. ^module ^move ^conductor-protocol>}
 *
 * {<A move does NOT carry a role name. The client needs to know which transport
 * to use, at which tier, with which workspace and what shape of answer — and
 * nothing more. Which role this is, and therefore where in the sequence the run
 * stands, stays conductor-side, because the sequence is the invention.
 * ^boundary ^proprietary ^judgment(confidence[0.85])>}
 *
 * {<The honest limit, stated here so no one later mistakes it: a move's prompt
 * bytes are visible to a determined user who logs the reply. What no logged
 * reply reveals is the DECISION POLICY — which move comes next given these
 * results. That is what the trade secret covers. ^honest-limit ^origin(d1)>}
 */
import { type } from "arktype";
import { TierWire } from "./tier.js";

/**
 * {<Two transports, because a subscription and a key are different animals. A
 * workspace move hands an authenticated agent CLI a worktree and reads back a
 * diff. A chat move hands messages to an OpenAI-compatible endpoint and the
 * client owns the tool loop. Either family can serve any tier, which is what
 * lets the dial turn for a user who plugged in only one. ^transport>}
 */
export const TRANSPORTS = ["workspace", "chat"] as const;
export type Transport = (typeof TRANSPORTS)[number];
export const TransportWire = type("'workspace' | 'chat'");

export interface MoveCaps {
  readonly timeoutMs: number;
  readonly maxTokens?: number;
  readonly maxCostMicroUsd?: number;
}

export interface Move {
  /** {<Unique within a run; the result quotes it back. ^field>} */
  readonly moveId: string;
  readonly runId: string;
  /** {<Which transport the client must use. ^field>} */
  readonly transport: Transport;
  /** {<What the client must resolve this to. ^field>} */
  readonly tier: string;
  /** {<The rendered prompt bytes. ^field>} */
  readonly prompt: string;
  /** {<Version of the template that produced the prompt, for provenance. ^field>} */
  readonly promptVersion: string;
  /** {<For a workspace move: which version's worktree to run in, by index. ^field>} */
  readonly versionIndex?: number;
  /** {<Name of the reply shape the client must validate against before returning. ^field ^schema-id>} */
  readonly expects: string;
  readonly caps: MoveCaps;
}

export const MoveWire = type({
  moveId: "string > 0",
  runId: "string > 0",
  transport: TransportWire,
  tier: TierWire,
  prompt: "string > 0",
  promptVersion: "string > 0",
  "versionIndex?": "number % 1 >= 0",
  expects: "string > 0",
  caps: {
    timeoutMs: "number % 1 > 0",
    "maxTokens?": "number % 1 >= 0",
    "maxCostMicroUsd?": "number % 1 >= 0",
  },
});

/**
 * {<What comes back. A refusal is a first-class outcome and carries a reason,
 * because a client that cannot run a move must say so rather than return an
 * empty success. ^result ^honest-failure>}
 */
export const MOVE_OUTCOMES = ["done", "refused", "timeout", "error"] as const;
export type MoveOutcome = (typeof MOVE_OUTCOMES)[number];
export const MoveOutcomeWire = type("'done' | 'refused' | 'timeout' | 'error'");

export interface MoveResult {
  readonly moveId: string;
  readonly runId: string;
  readonly outcome: MoveOutcome;
  /** {<The validated structured reply, present only when the outcome is done. ^field>} */
  readonly value?: unknown;
  /** {<Why, when the outcome is not done. ^field ^honest-failure>} */
  readonly reason?: string;
  /** {<Absent when no model ran, which is the case for a refusal before dispatch. ^field>} */
  readonly provenance?: unknown;
}

export const MoveResultWire = type({
  moveId: "string > 0",
  runId: "string > 0",
  outcome: MoveOutcomeWire,
  "value?": "unknown",
  "reason?": "string > 0",
  "provenance?": "unknown",
});
