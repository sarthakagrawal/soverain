/**
 * Promoted from products/darksight/web/rnd-workbench.js (typed, behaviour-preserving).
 *
 * {<The bare specifier `@soverain/renown-rnd` cannot resolve in this worktree — there
 * is no node_modules and no package.json yet under packages/renown-workbench, so the
 * workspace-link machinery that would normally satisfy the bare import has nothing to
 * bind to. Falling back to the relative path `../../renown-rnd/src/index.ts`, per the
 * subtask's own fallback instruction. ^decision ^why>}
 *
 * {<Replica smoking gun the promotion fixes: web/rnd-workbench.js:5 re-declared
 * renown-rnd's `LooseHeadState` union as a local runtime Set, duplicating authority
 * that already lives in packages/renown-rnd/src/index.ts:70. LOOSE_HEAD_STATES below
 * is `satisfies Record<LooseHeadState, true>`, so the imported type — not a second
 * hand-copied union — is what the compiler checks the runtime validator against.
 * ^invariant ^contract>}
 */
import type { LooseHeadState } from "../../renown-rnd/src/index.ts";

import { RenownWorkbenchError } from "./failure.ts";

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

const LOOSE_HEAD_STATES = {
  current: true,
  newer: true,
  unrecorded: true,
  missing: true,
  detached: true,
} satisfies Record<LooseHeadState, true>;

function isLooseHeadState(value: unknown): value is LooseHeadState {
  return typeof value === "string" && Object.prototype.hasOwnProperty.call(LOOSE_HEAD_STATES, value);
}

export interface SequenceUpdateAction {
  readonly sequenceId: string;
  readonly state: LooseHeadState;
  readonly message: string;
  readonly currentPath: string | null;
  readonly currentBlob: string | null;
  readonly pinnedBlob: string;
  readonly canCompare: boolean;
  readonly canApply: boolean;
  readonly canRecord: boolean;
}

export interface SequenceUpdatesView {
  readonly path: string;
  readonly legacy: boolean;
  readonly updates: readonly SequenceUpdateAction[];
}

export interface MarkdownPreviewView {
  readonly path: string;
  readonly markdown: string;
  readonly lintCount: number;
}

export interface RevisionComparisonView {
  readonly sequenceId: string;
  readonly state: string;
  readonly pinnedSource: string;
  readonly currentSource: string | null;
  readonly currentPath: string | null;
}

/**
 * {<Legality is derived, never carried, from the authoritative update state:
 * canApply mirrors the service's own `applicable` verdict; canRecord requires BOTH an
 * unrecorded loose head AND a known currentPath (a path-less unrecorded sequence has
 * nothing to record onto); canCompare requires a currentBlob to diff against. Getting
 * any one of these wrong silently offers an action the backend would refuse.
 * ^invariant ^contract>}
 */
export function updatesViewModel(value: unknown): SequenceUpdatesView {
  if (!isRecord(value) || typeof value.path !== "string" || typeof value.legacy !== "boolean" || !Array.isArray(value.updates)) {
    throw new RenownWorkbenchError("RW001", "Renown returned invalid sequence-update evidence.");
  }
  const path = value.path;
  const legacy = value.legacy;
  const updates = (value.updates as readonly unknown[]).map((raw): SequenceUpdateAction => {
    if (!isRecord(raw)) throw new RenownWorkbenchError("RW002", "Renown returned an invalid sequence update.");
    const { sequenceId, state, applicable, message, currentPath, currentBlob, pinnedBlob } = raw;
    if (
      typeof sequenceId !== "string" ||
      !isLooseHeadState(state) ||
      typeof applicable !== "boolean" ||
      typeof message !== "string" ||
      (currentPath !== null && typeof currentPath !== "string") ||
      (currentBlob !== null && typeof currentBlob !== "string")
    ) {
      throw new RenownWorkbenchError("RW002", "Renown returned an invalid sequence update.");
    }
    return {
      sequenceId,
      state,
      message,
      currentPath: currentPath as string | null,
      currentBlob: currentBlob as string | null,
      pinnedBlob: typeof pinnedBlob === "string" ? pinnedBlob : "",
      canCompare: currentBlob !== null,
      canApply: applicable,
      canRecord: state === "unrecorded" && currentPath !== null,
    };
  });
  return { path, legacy, updates };
}

export function previewViewModel(value: unknown): MarkdownPreviewView {
  if (
    !isRecord(value) ||
    typeof value.path !== "string" ||
    typeof value.snapshotToken !== "string" ||
    typeof value.markdown !== "string" ||
    !Array.isArray(value.lints)
  ) {
    throw new RenownWorkbenchError("RW003", "Renown returned an invalid Markdown preview.");
  }
  return { path: value.path, markdown: value.markdown, lintCount: value.lints.length };
}

export function comparisonViewModel(value: unknown): RevisionComparisonView {
  if (
    !isRecord(value) ||
    typeof value.sequenceId !== "string" ||
    typeof value.pinnedSource !== "string" ||
    (value.currentSource !== null && typeof value.currentSource !== "string") ||
    typeof value.state !== "string"
  ) {
    throw new RenownWorkbenchError("RW004", "Renown returned invalid revision-comparison evidence.");
  }
  return {
    sequenceId: value.sequenceId,
    state: value.state,
    pinnedSource: value.pinnedSource,
    currentSource: value.currentSource as string | null,
    currentPath: typeof value.currentPath === "string" ? value.currentPath : null,
  };
}
