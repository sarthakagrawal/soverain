/**
 * `@soverain/reckon` — who a caret assigns the work TO.
 *
 * {<A caret means ASSIGNED, not "an LLM ran". Assignment could mean an email to
 * a person, a message, a script, a purchase made on a date — or, one day,
 * another person using this same tool. So the assignee is an interface with a
 * registry, and `llm-cli` is one implementation that happens to be first. The
 * name on an assignment document is `runner:`, never `model:`, and a note
 * records `runner: llm-cli` and `agent: gemini` as two separate facts from the
 * first version of the schema rather than as a migration later.
 * ^decision ^the-assignee-is-pluggable>}
 *
 * {<Every runner here except `llm-cli` is a STUB, because Phase B named the
 * nothing: a caret parses, renders, reaches the record, asks its question once
 * and writes a brief. Shipping the registry with six named members whose
 * refusals are asserted is what stops it being a registry that has never been
 * tested as one — a one-member registry is an interface nobody has had to
 * satisfy twice. ^constraint ^more-than-one-member>}
 */
import { ReckonError, type Task } from "./model.js";
import type { Assignment } from "./assign.js";
import { LLM_CLI } from "./llm-cli.js";

/** The runner an assignment gets when nobody says otherwise. */
export const DEFAULT_RUNNER = "llm-cli";

/**
 * The agents `llm-cli` dispatches to. Both always fire, because comparing two
 * answers to one brief over time is the stated point of having a brief.
 */
export const DEFAULT_AGENTS: readonly string[] = ["agy", "codex"];

/**
 * {<Whether a runner can act is a QUESTION WITH A SENTENCE in it, not a
 * boolean. "codex is not on PATH" and "no assignment has ever named a
 * purchasing authority" are different problems with different fixes, and a
 * `false` that reaches the screen as "unavailable" tells you neither. `why` is
 * required whenever `ready` is false. ^invariant ^a-refusal-says-why>}
 */
export interface Availability {
  readonly ready: boolean;
  /** Why not — one sentence, present exactly when `ready` is false. */
  readonly why: string | null;
}

export function refuse(why: string): Availability {
  return { ready: false, why };
}

/**
 * What a runner is handed at DISPATCH.
 *
 * {<A brief is RESOLVED at dispatch and never at enqueue. Runs queue per
 * runner, and the runners will often be building the very system they run
 * inside, so run n must be able to read what runs 1..n-1 wrote. Snapshotting
 * the brief, the vocabulary and the corpus when the task was opened would
 * preserve the ordering and throw away the entire reason for it — five runs
 * would go out with identical context and the queue would be pure latency.
 * That is why this type is produced by `resolveBrief` and is not storable: it
 * carries `revision`, the corpus it actually saw. ^invariant ^resolve-at-dispatch>}
 */
export interface Brief {
  readonly assignment: Assignment;
  /** The task the work is for. */
  readonly task: Task;
  /**
   * The shared rag vocabulary, injected into every brief. `null` until
   * `assignments/vocabulary.rn` exists — Phase C (§4.1) is where it attaches.
   */
  readonly vocabulary: string | null;
  /**
   * The Writ version the corpus stood at when this brief was resolved, or
   * `null` outside a library. A note records it so a later comparison can tell
   * "the model changed its mind" from "the model was told more".
   */
  readonly revision: string | null;
  /** When the resolution happened, ISO. */
  readonly resolvedAt: string;
}

/**
 * What a run leaves behind: one renown document, filed under `notes/`.
 *
 * {<`runner` and `agent` are two fields because they are two facts. The
 * transport that did the work and the assignee that answered are independent —
 * `llm-cli` with `gemini`, `llm-cli` with `codex`, `email` with a person's
 * address — and a schema that folded them into one `model:` would have to be
 * migrated the first time a runner that is not a model files anything.
 * ^invariant ^runner-is-not-the-agent>}
 */
export interface Note {
  /** The transport — `llm-cli`, `email`, `script`. */
  readonly runner: string;
  /** The assignee — `gemini`, a person's handle, a script's name. */
  readonly agent: string;
  /** The task the note belongs to; notes live at `notes/<taskId>/`. */
  readonly taskId: string;
  /** The stamp in the filename, `2026-08-29T14-02-11Z`. */
  readonly stamp: string;
  /** The renown document the run produced — parsed before filing, never after. */
  readonly body: string;
  /** The corpus revision the brief was resolved against. */
  readonly revision: string | null;
  /**
   * The runner's exit status. A FAILED run is still a note: an empty one
   * saying which runner, which brief and what went wrong. A silent failure
   * would make the comparison between two runners a lie.
   */
  readonly exitCode: number | null;
}

export interface Runner {
  readonly name: string;
  /** One sentence: what assigning work to this runner means. */
  readonly what: string;
  /** Can this runner act right now — binaries present, credentials, network? */
  readonly available: (brief?: Brief, task?: Task) => Promise<Availability>;
  /** Do the work. Returns renown documents to be filed under `notes/`. */
  readonly run: (brief: Brief, task: Task) => Promise<readonly Note[]>;
}

/**
 * A runner that is named and specified but does not act. Its `run` REFUSES
 * with the same sentence its `available` gives, so a caller that skipped the
 * availability check gets the explanation rather than an empty array that
 * would read as "the work was done and produced nothing".
 */
function stub(name: string, what: string, why: string): Runner {
  return {
    name,
    what,
    available: () => Promise.resolve(refuse(why)),
    run: () => Promise.reject(new ReckonError("RK005", `runner \`${name}\` cannot act: ${why}`)),
  };
}

/**
 * The registry at v1. `llm-cli` is IMPLEMENTED (Phase C, `src/llm-cli.ts`); the
 * other five are named, specified, and refuse.
 */
// {<The registry is built LAZILY, on first read, because `llm-cli.ts` imports
//  the types and the `refuse` helper from this module and this module holds the
//  registry it belongs in — a cycle. Built at module scope, the import that
//  loses the race contributes `undefined`; built on first call, both modules
//  have finished evaluating and the cycle is harmless. The alternative, a third
//  module that imports both, buys nothing but a file.
//  ^decision ^the-registry-is-built-on-first-read>}
let built: Map<string, Runner> | null = null;

function build(): Map<string, Runner> {
  return new Map(
  [
    LLM_CLI,
    stub(
      "person",
      "assign to a human — today a note they are asked for, later another reckon corpus",
      "there is no way yet to reach a person or to read their answer back into the corpus",
    ),
    stub(
      "email",
      "send a message deterministically, and record exactly what was sent",
      "sending on your behalf needs an account and a governance ruling, and has neither",
    ),
    stub(
      "message",
      "the same as email, over another transport",
      "sending on your behalf needs an account and a governance ruling, and has neither",
    ),
    stub(
      "script",
      "run a named script and file its output as a note",
      "no script may run unreviewed — the named-script allowlist does not exist yet",
    ),
    stub(
      "purchase",
      "act in the world on a schedule — flowers on a date, a reorder when a thing runs out",
      "acting in the world with money needs the governance a Phase D runner has to earn first",
    ),
  ].map((runner) => [runner.name, runner]),
  );
}

export function allRunners(): ReadonlyMap<string, Runner> {
  built ??= build();
  return built;
}

/** The registry, as a map. Reads build it on first use. */
export const RUNNERS: ReadonlyMap<string, Runner> = {
  get size() { return allRunners().size; },
  has: (k: string) => allRunners().has(k),
  get: (k: string) => allRunners().get(k),
  keys: () => allRunners().keys(),
  values: () => allRunners().values(),
  entries: () => allRunners().entries(),
  forEach: (fn: Parameters<ReadonlyMap<string, Runner>["forEach"]>[0], thisArg?: unknown) =>
    allRunners().forEach(fn, thisArg),
  [Symbol.iterator]: () => allRunners()[Symbol.iterator](),
  [Symbol.toStringTag]: "Map",
} as ReadonlyMap<string, Runner>;

/**
 * {<A runner named on a document that the registry does not hold is an error
 * that LISTS the registry, because the failure is almost always a typo or a
 * document written against a later version of reckon, and both are fixed by
 * seeing the six names. ^decision ^name-the-registry-when-you-refuse>}
 */
export function runnerNamed(name: string): Runner {
  const found = allRunners().get(name);
  if (found === undefined) {
    throw new ReckonError(
      "RK005",
      `no runner \`${name}\` — reckon knows ${[...RUNNERS.keys()].join(", ")}`,
    );
  }
  return found;
}
