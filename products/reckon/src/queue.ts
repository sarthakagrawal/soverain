/**
 * `@soverain/reckon` — the run queue: one line per runner, resolved at dispatch.
 *
 * {<Runs QUEUE, and the reason is not cost control. The runners will often be
 * building the very system they run inside, so a run that starts after another
 * has finished can READ WHAT THAT ONE WROTE. Sequence is not a concession to
 * rate limits; it is the mechanism by which the corpus compounds.
 * ^decision ^queue-per-runner>}
 *
 * {<Which makes ONE law load-bearing, and it is the thing a naive queue gets
 * wrong: a queued run resolves its brief, its vocabulary and its corpus context
 * AT DISPATCH, never at enqueue. Snapshotting the inputs when the task was
 * opened would preserve the ordering and throw away the entire benefit of it —
 * five runs would go out with identical context and the queue would be pure
 * latency. `Dispatch` therefore carries four NAMES and no brief, and
 * `resolveBrief` is called from inside the worker loop.
 * ^invariant ^resolve-at-dispatch>}
 *
 * {<The line is per RUNNER, not global and not per task: `llm-cli` works
 * through its own queue while a future `email` works through its, so two
 * transports never block each other — and within `llm-cli` both agents run
 * under one dispatch, because comparing them means they answer the same corpus.
 * ^decision ^one-line-per-runner>}
 */
import { ReckonError } from "./model.js";
import { resolveBrief, type Dispatch } from "./assign.js";
import { fileNote, noteSummary, type Filing } from "./note.js";
import { runnerNamed, type Note, type Runner } from "./runner.js";
import { readTask, type Store } from "./store.js";

export interface RunOutcome {
  readonly dispatch: Dispatch;
  /** One filing per note the runner produced. Empty only when the run threw. */
  readonly filings: readonly { readonly filing: Filing; readonly note: Note }[];
  /** Why the run produced nothing, when it produced nothing. */
  readonly failed: string | null;
  /** The corpus revision the brief was resolved against, for the record. */
  readonly revision: string | null;
}

/** What the queue tells the front end, as it happens. */
export interface QueueEvents {
  readonly onStart?: (dispatch: Dispatch, depth: number) => void;
  readonly onDone?: (outcome: RunOutcome) => void;
}

/**
 * {<A note records WHAT IT COULD SEE, not a git SHA, and the difference matters
 * for the question the record exists to answer: told-more versus changed-its-
 * mind. reckon's Writ seam (`src/writ.ts`) exposes no HEAD read and reckon does
 * not run git itself, so a corpus SHA is not available to it — but the SHA was
 * never the useful answer anyway. What a run was told is its brief, its
 * vocabulary, and the notes already filed for that task, and `fileNote` lists
 * exactly those onto the note's own header as `saw:`. Two runs of one brief
 * that differ, with identical `saw:` lines, changed their minds.
 * ^decision ^a-note-records-what-it-saw>}
 */
export class RunQueue {
  /** One FIFO per runner name, and one worker per FIFO. */
  private readonly lines = new Map<string, Dispatch[]>();
  private readonly working = new Set<string>();

  /**
   * `lookup` exists so a test can drive the queue without launching an agent.
   * {<A suite that exercised this class through the real registry would spend
   * the user's subscription to assert an ordering, which is a cost no test may
   * impose. The seam is one optional argument and the default is the real
   * registry. ^constraint ^a-test-never-spends>}
   */
  constructor(
    private readonly store: Store,
    private readonly events: QueueEvents = {},
    private readonly lookup: (name: string) => Runner = runnerNamed,
  ) {}

  /** How many are waiting, across every line. Shown on the count line. */
  depth(): number {
    let total = 0;
    for (const line of this.lines.values()) total += line.length;
    for (const _ of this.working) total += 1;
    return total;
  }

  depthOf(runner: string): number {
    return (this.lines.get(runner)?.length ?? 0) + (this.working.has(runner) ? 1 : 0);
  }

  /**
   * Put a dispatch on its runner's line. Returns immediately — the caller is a
   * keystroke handler and must never wait on a model.
   */
  enqueue(dispatch: Dispatch): void {
    const line = this.lines.get(dispatch.runner) ?? [];
    line.push(dispatch);
    this.lines.set(dispatch.runner, line);
    // {<The pump starts on a LATER TICK, never inside this call. `pump` runs
    //  synchronously up to its first await, and `runOne` resolves the brief
    //  before it awaits anything — so starting it here would read the corpus
    //  from inside a keystroke handler, on the very tick the task was saved,
    //  and would make `enqueue` the resolution point for the first dispatch in
    //  a line. Deferring costs a tick and makes the law true for every item
    //  rather than for every item but the first.
    //  ^invariant ^resolve-at-dispatch ^enqueue-does-no-work>}
    if (!this.working.has(dispatch.runner)) {
      setTimeout(() => { void this.pump(dispatch.runner); }, 0);
    }
  }

  /** Drain one runner's line, one dispatch at a time. */
  private async pump(runner: string): Promise<void> {
    if (this.working.has(runner)) return;
    this.working.add(runner);
    try {
      for (;;) {
        const line = this.lines.get(runner) ?? [];
        const next = line.shift();
        if (next === undefined) return;
        this.lines.set(runner, line);
        this.events.onStart?.(next, this.depthOf(runner));
        const outcome = await this.runOne(next);
        this.events.onDone?.(outcome);
      }
    } finally {
      this.working.delete(runner);
    }
  }

  private async runOne(dispatch: Dispatch): Promise<RunOutcome> {
    const revision = null;
    try {
      // Resolved HERE, inside the worker, and not when `enqueue` was called.
      const at = new Date().toISOString();
      const brief = resolveBrief(this.store, dispatch, at, revision);
      const task = readTask(this.store, dispatch.taskId);
      const runner = this.lookup(dispatch.runner);

      const availability = await runner.available();
      if (!availability.ready) {
        return { dispatch, filings: [], failed: availability.why ?? "unavailable", revision };
      }

      const notes = await runner.run(brief, task);
      const filings = notes.map((note) => ({
        note,
        filing: fileNote(this.store, note, task, brief.vocabulary),
      }));
      return { dispatch, filings, failed: null, revision };
    } catch (thrown) {
      const failed = thrown instanceof ReckonError ? `${thrown.code}: ${thrown.message}`
        : thrown instanceof Error ? thrown.message
        : String(thrown);
      return { dispatch, filings: [], failed, revision };
    }
  }
}

/** One line for the transcript, whatever happened. */
export function outcomeLines(outcome: RunOutcome, title: string): readonly string[] {
  if (outcome.failed !== null) {
    return [`  ✗ ${outcome.dispatch.runner} on ${title} — ${outcome.failed}`];
  }
  return [
    `  → ${String(outcome.filings.length)} notes  ${title}`,
    ...outcome.filings.map((f) => `      ${noteSummary(f.filing, f.note)}`),
  ];
}
