/**
 * The authorship loop — build (b) of ADR-0032, §1/§4/§5.
 *
 * {<The trigger is the editor's own save event driving this pure,
 * editor-agnostic core: `attachAuthorshipLoop(editor, options)` subscribes a
 * two-method structural surface {onDidSaveDocument, showFeedback} exactly
 * once, and answers EVERY save — the empty and unparseable cases included —
 * because silence would leave the author guessing whether the loop ran (§4).
 * The loop drafts and reports; it never dispatches, never spawns a process,
 * and never writes outside the single draft file per signal. ^decision
 * ^visible ^prohibition>}
 */
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { parseCapabilityDemandRn } from "../../../fleet/src/nativeization.ts";
import { classifySave, type DemandSignal, type SaveDocument, type UnwatchedReason } from "./classify.ts";
import { applySignal, isDraftProhibition, DEMANDS_DIR, type DraftEffect, type QueueContext } from "./draft.ts";

export interface LoopOptions {
  readonly repoRoot: string;
  /** {<The queue attachment is configuration handed down by the orchestrator, never inferred. ^constraint>} */
  readonly queue: QueueContext;
  readonly provided: readonly string[];
}

export interface SaveFeedback {
  readonly schema: "renown-authorship/save-feedback@1";
  readonly path: string;
  readonly watched: boolean;
  readonly reason?: UnwatchedReason;
  readonly signals: readonly DemandSignal[];
  readonly drafts: readonly DraftEffect[];
  readonly dispatchable: readonly string[];
  readonly message: string;
}

export interface EditorSurface {
  onDidSaveDocument(listener: (saved: SaveDocument) => void): { dispose(): void };
  showFeedback(feedback: SaveFeedback): void;
}

const SCHEMA = "renown-authorship/save-feedback@1" as const;
const EMPTY_MESSAGE = "No demand signals in this save.";
const AUTHORSHIP_RECORD = /^authorship\.(.+)\.rn$/u;

interface QueueView {
  /** Capabilities of the loop's own authorship.<capability>.rn records. */
  readonly demanded: readonly string[];
  /** demandIds of records NOT carrying draft status, ascending. */
  readonly dispatchable: readonly string[];
}

function readQueue(repoRoot: string): QueueView {
  const demanded: string[] = [];
  const dispatchable: string[] = [];
  let names: readonly string[];
  try {
    names = readdirSync(join(repoRoot, DEMANDS_DIR));
  } catch {
    return { demanded, dispatchable };
  }
  for (const name of names) {
    if (!name.endsWith(".rn")) continue;
    const authorship = AUTHORSHIP_RECORD.exec(name);
    if (authorship !== null) demanded.push(authorship[1] as string);
    try {
      const record = parseCapabilityDemandRn(readFileSync(join(repoRoot, DEMANDS_DIR, name), "utf8"));
      if (!isDraftProhibition(record.prohibition)) dispatchable.push(record.demandId);
    } catch {
      // Not a capability-demand record; it is never dispatchable.
    }
  }
  dispatchable.sort();
  return { demanded, dispatchable };
}

function draftsMessage(drafts: readonly DraftEffect[]): string {
  return `Drafted ${drafts.map((draft) => `${draft.demandId} (${draft.action})`).join(", ")}.`;
}

/**
 * {<One save, one synchronous pass: derive the demanded set from the queue,
 * classify through the editor's own analysis path, draft or update at most
 * one record per signal, and answer with the §4 envelope whose message is
 * never empty. ^decision ^loop>}
 */
export function processSave(options: LoopOptions, saved: SaveDocument): SaveFeedback {
  const queueBefore = readQueue(options.repoRoot);
  const classification = classifySave(saved, { provided: options.provided, demanded: queueBefore.demanded });
  if (!classification.watched) {
    return {
      schema: SCHEMA,
      path: saved.path,
      watched: false,
      reason: classification.reason,
      signals: [],
      drafts: [],
      dispatchable: [],
      message: `Not on the authorship trigger surface (${classification.reason}).`,
    };
  }

  const drafts: DraftEffect[] = [];
  for (const signal of classification.signals) {
    const effect = applySignal(options.repoRoot, options.queue, signal, saved.path);
    if (effect !== null) drafts.push(effect);
  }

  const message = drafts.length > 0
    ? draftsMessage(drafts)
    : classification.signals.length > 0
      ? "Signals were read but no draft could be written."
      : EMPTY_MESSAGE;
  return {
    schema: SCHEMA,
    path: saved.path,
    watched: true,
    signals: classification.signals,
    drafts,
    dispatchable: readQueue(options.repoRoot).dispatchable,
    message,
  };
}

/**
 * {<Silence is impossible: exactly one subscription, exactly one showFeedback
 * per save — a save that fails mid-loop still answers, because diagnostics
 * are the LSP's job and guessing is nobody's. Disposing the returned handle
 * ends the loop. ^decision ^visible>}
 */
export function attachAuthorshipLoop(editor: EditorSurface, options: LoopOptions): { dispose(): void } {
  return editor.onDidSaveDocument((saved) => {
    let feedback: SaveFeedback;
    try {
      feedback = processSave(options, saved);
    } catch (error) {
      feedback = {
        schema: SCHEMA,
        path: saved.path,
        watched: true,
        signals: [],
        drafts: [],
        dispatchable: [],
        message: `The authorship loop failed on this save: ${error instanceof Error ? error.message : String(error)}`,
      };
    }
    editor.showFeedback(feedback);
  });
}
