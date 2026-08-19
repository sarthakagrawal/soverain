import { appendFileSync, existsSync, mkdirSync, readFileSync } from "node:fs";
import { resolve } from "node:path";

import { atomicWrite, canonicalJson, readJson, sha256 } from "./canonical.ts";
import { WORKFLOW_SCHEMA, type WorkflowState, type WorkflowStatus } from "./types.ts";

const TRANSITIONS = Object.freeze({
  initializing: ["proposing", "refused"] as const,
  proposing: ["awaiting-review", "refused"] as const,
  "awaiting-review": ["reviewed", "refused"] as const,
  reviewed: ["schelling", "refused"] as const,
  schelling: ["ready-to-closeout", "refused"] as const,
  "ready-to-closeout": ["closed-out", "refused"] as const,
  "closed-out": [] as const,
  refused: [] as const,
}) satisfies Readonly<Record<WorkflowStatus, readonly WorkflowStatus[]>>;

export interface StateEvent {
  readonly schema: "shell-vibes/state-event@1";
  readonly at: string;
  readonly runId: string;
  readonly from: WorkflowStatus | null;
  readonly to: WorkflowStatus;
  readonly revision: number;
  readonly stateDigest: string;
  readonly evidence: Readonly<Record<string, unknown>>;
}

export class WorkflowStore {
  readonly #runRoot: string;
  readonly #statePath: string;
  readonly #eventsPath: string;

  constructor(root: string, runId: string) {
    if (!/^[A-Za-z0-9._-]+$/.test(runId)) throw new Error("unsafe run id");
    this.#runRoot = resolve(root, "rewrite-loop/runs", runId);
    this.#statePath = resolve(this.#runRoot, "state.json");
    this.#eventsPath = resolve(this.#runRoot, "metadata/state-events.jsonl");
  }

  get runRoot(): string { return this.#runRoot; }

  exists(): boolean { return existsSync(this.#statePath); }

  read(): WorkflowState {
    const value = readJson<WorkflowState>(this.#statePath);
    if (value.schema !== WORKFLOW_SCHEMA) throw new Error("workflow state has the wrong schema");
    return value;
  }

  initialize(input: Omit<WorkflowState, "schema" | "revision" | "status" | "createdAt" | "updatedAt">, now = new Date().toISOString()): WorkflowState {
    if (this.exists()) throw new Error(`run already exists: ${input.runId}`);
    mkdirSync(resolve(this.#runRoot, "metadata"), { recursive: true });
    const state: WorkflowState = Object.freeze({ ...input, schema: WORKFLOW_SCHEMA, status: "initializing", revision: 0, createdAt: now, updatedAt: now });
    atomicWrite(this.#statePath, canonicalJson(state));
    this.#append(null, state, {});
    return state;
  }

  transition(to: WorkflowStatus, evidence: Readonly<Record<string, unknown>>, now = new Date().toISOString()): WorkflowState {
    const current = this.read();
    if (current.status === to) return current;
    const allowed: readonly WorkflowStatus[] = TRANSITIONS[current.status];
    if (!allowed.includes(to)) throw new Error(`invalid workflow transition ${current.status} -> ${to}`);
    const state: WorkflowState = Object.freeze({ ...current, status: to, revision: current.revision + 1, updatedAt: now });
    atomicWrite(this.#statePath, canonicalJson(state));
    this.#append(current.status, state, evidence);
    return state;
  }

  bindPropose(proposalSetDigest: string, contextManifestDigest: string, privacyStatus: WorkflowState["privacyStatus"], now = new Date().toISOString()): WorkflowState {
    const current = this.read();
    if (current.status !== "proposing") throw new Error(`cannot bind proposal while ${current.status}`);
    const state: WorkflowState = Object.freeze({ ...current, proposalSetDigest, contextManifestDigest, privacyStatus, revision: current.revision + 1, updatedAt: now });
    atomicWrite(this.#statePath, canonicalJson(state));
    this.#append(current.status, state, { proposalSetDigest, contextManifestDigest });
    return state;
  }

  #append(from: WorkflowStatus | null, state: WorkflowState, evidence: Readonly<Record<string, unknown>>): void {
    const bytes = canonicalJson(state);
    const event: StateEvent = Object.freeze({ schema: "shell-vibes/state-event@1", at: state.updatedAt, runId: state.runId, from, to: state.status, revision: state.revision, stateDigest: sha256(bytes), evidence });
    appendFileSync(this.#eventsPath, `${JSON.stringify(event)}\n`, { encoding: "utf8", mode: 0o600 });
  }
}

export function verifyStateEvents(runRoot: string): readonly StateEvent[] {
  const path = resolve(runRoot, "metadata/state-events.jsonl");
    const events = readFileSync(path, "utf8").split("\n").filter(Boolean).map((line) => JSON.parse(line) as StateEvent);
    for (let index = 0; index < events.length; index += 1) {
      const event = events[index];
      if (event === undefined) throw new Error(`state event ${index} is missing`);
      if (event.schema !== "shell-vibes/state-event@1" || event.revision !== index) throw new Error(`invalid state event ${index}`);
      const predecessor = events[index - 1];
      if (index > 0 && (predecessor === undefined || predecessor.to !== event.from)) throw new Error(`broken state predecessor at ${index}`);
  }
  return Object.freeze(events);
}
