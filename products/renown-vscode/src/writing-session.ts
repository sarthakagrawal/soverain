import { randomUUID } from "node:crypto";
import { constants } from "node:fs";
import { mkdir, open, realpath, rename, unlink } from "node:fs/promises";
import { join, resolve } from "node:path";

export const WRITING_SCHEMA = "renown/writing-session@1";
export const FRICTION_KINDS = ["words", "punctuation", "delay", "lost-text", "annotations", "other"] as const;
export type FrictionKind = typeof FRICTION_KINDS[number];
export type SpeechOutcome = "applied" | "unchanged" | "stale" | "protected" | "failed" | "coalesced";
export type SignOutcome = "automatic" | "confirmed" | "unmatched" | "uncertain" | "insertion-failed" | "teaching-accepted" | "teaching-rejected";
export type WritingMetric = { kind: "speech"; outcome: SpeechOutcome; latencyMs?: number }
  | { kind: "sign"; outcome: SignOutcome; latencyMs?: number }
  | { kind: "helper-error" };
export type WritingInputSource = "fluid-voice" | "renown" | "editor";
const LATENCY_BOUNDS = [16, 50, 100, 250, 500, 1_000, 2_000, 5_000, 10_000] as const;

export interface Timing {
  count: number;
  totalMs: number;
  maxMs: number;
  buckets: number[];
}

export interface WritingSnapshot {
  schema: typeof WRITING_SCHEMA;
  sessionId: string;
  build: string;
  inputSource: WritingInputSource;
  startedAt: string;
  updatedAt: string;
  status: "active" | "stopped" | "document-closed" | "extension-stopped";
  elapsedMs: number;
  focusedMs: number;
  initialCharacters: number;
  insertedCharacters: number;
  removedCharacters: number;
  editorChanges: number;
  replacementChanges: number;
  undoEvents: number;
  redoEvents: number;
  speech: Record<SpeechOutcome, number>;
  speechLatency: Timing;
  renderLatency: Timing;
  eventLoopDelay: Timing;
  helperErrors: number;
  signs: Record<SignOutcome, number>;
  signLatency: Timing;
  friction: Record<FrictionKind, number>;
  recentFriction: { kind: FrictionKind; elapsedMs: number }[];
}

function timing(): Timing { return { count: 0, totalMs: 0, maxMs: 0, buckets: Array.from({ length: LATENCY_BOUNDS.length + 1 }, () => 0) }; }

export function recordTiming(target: Timing, milliseconds: number): void {
  if (!Number.isFinite(milliseconds) || milliseconds < 0) return;
  target.count++;
  target.totalMs += milliseconds;
  target.maxMs = Math.max(target.maxMs, milliseconds);
  const index = LATENCY_BOUNDS.findIndex((bound) => milliseconds <= bound);
  target.buckets[index < 0 ? LATENCY_BOUNDS.length : index]!++;
}

export function p95UpperBound(target: Timing): number | null {
  if (target.count === 0) return null;
  const rank = Math.ceil(target.count * 0.95);
  let seen = 0;
  for (let i = 0; i < target.buckets.length; i++) {
    seen += target.buckets[i] ?? 0;
    if (seen >= rank) return LATENCY_BOUNDS[i] ?? target.maxMs;
  }
  return null;
}

export class WritingSession {
  readonly value: WritingSnapshot;
  constructor(build: string, initialCharacters: number, private readonly started = Date.now(), inputSource: WritingInputSource = "editor") {
    this.value = {
      schema: WRITING_SCHEMA, sessionId: randomUUID(), build, inputSource,
      startedAt: new Date(started).toISOString(), updatedAt: new Date(started).toISOString(), status: "active",
      elapsedMs: 0, focusedMs: 0, initialCharacters, insertedCharacters: 0, removedCharacters: 0,
      editorChanges: 0, replacementChanges: 0, undoEvents: 0, redoEvents: 0,
      speech: { applied: 0, unchanged: 0, stale: 0, protected: 0, failed: 0, coalesced: 0 },
      speechLatency: timing(), renderLatency: timing(), eventLoopDelay: timing(), helperErrors: 0,
      signs: { automatic: 0, confirmed: 0, unmatched: 0, uncertain: 0, "insertion-failed": 0, "teaching-accepted": 0, "teaching-rejected": 0 }, signLatency: timing(),
      friction: { words: 0, punctuation: 0, delay: 0, "lost-text": 0, annotations: 0, other: 0 }, recentFriction: [],
    };
  }

  // {<Only counts enter the durable record; document text and paths stay out of it. Revision counts describe editor activity, not recognition accuracy. ^invariant ^monitoring ^privacy>}
  changed(changes: readonly { readonly rangeLength: number; readonly text: string }[], reason?: number): void {
    if (this.value.status !== "active" || changes.length === 0) return;
    this.value.editorChanges++;
    if (reason === 1) this.value.undoEvents++;
    if (reason === 2) this.value.redoEvents++;
    for (const change of changes) {
      this.value.insertedCharacters += change.text.length;
      this.value.removedCharacters += change.rangeLength;
      if (change.rangeLength > 0) this.value.replacementChanges++;
    }
  }

  speech(outcome: SpeechOutcome, latencyMs?: number): void {
    if (this.value.status !== "active") return;
    this.value.speech[outcome]++;
    if (outcome === "applied" && latencyMs !== undefined) recordTiming(this.value.speechLatency, latencyMs);
  }

  metric(event: WritingMetric): void {
    if (this.value.status !== "active") return;
    if (event.kind === "speech") this.speech(event.outcome, event.latencyMs);
    else if (event.kind === "helper-error") this.value.helperErrors++;
    else {
      this.value.signs[event.outcome]++;
      if (event.latencyMs !== undefined) recordTiming(this.value.signLatency, event.latencyMs);
    }
  }

  friction(kind: FrictionKind, now = Date.now()): void {
    if (this.value.status !== "active") return;
    this.value.friction[kind]++;
    this.value.recentFriction.push({ kind, elapsedMs: Math.max(0, now - this.started) });
    if (this.value.recentFriction.length > 64) this.value.recentFriction.shift();
  }

  snapshot(now = Date.now()): WritingSnapshot {
    if (this.value.status === "active") {
      this.value.elapsedMs = Math.max(0, now - this.started);
      this.value.updatedAt = new Date(now).toISOString();
    }
    return structuredClone(this.value);
  }

  stop(status: Exclude<WritingSnapshot["status"], "active">, now = Date.now()): WritingSnapshot {
    this.snapshot(now);
    this.value.status = status;
    return this.snapshot(now);
  }
}

function duration(value: number): string { return `${Math.round(value)} ms`; }
function percentile(value: Timing): string { const bound = p95UpperBound(value); return bound === null ? "not measured" : `at most ${duration(bound)} (histogram bound; ${value.count} samples)`; }

export function writingPriorities(value: WritingSnapshot): string[] {
  const priorities: string[] = [];
  if (value.speech.failed > 0 || value.signs["insertion-failed"] > 0 || value.friction["lost-text"] > 0) priorities.push("Reproduce the failed insertion or reported missing text first; preserve the draft and add an editor replay regression before changing recognition.");
  if (value.speechLatency.count >= 5 && (p95UpperBound(value.speechLatency) ?? 0) > 500) priorities.push("Speech delivery exceeded the provisional 500 ms budget; reproduce queue contention with sign recognition and media archiving.");
  if (value.renderLatency.maxMs > 100 || value.eventLoopDelay.maxMs > 250 || value.friction.delay > 0) priorities.push("Profile a long document with the sidecar visible; inspect synchronous parsing, registry reads, archive writes, and helper preparation.");
  if (value.friction.words > 0 || value.friction.punctuation > 0) priorities.push("Collect an explicitly approved minimal transcription example and expected text; test vocabulary or punctuation changes against it. Counts alone cannot identify the wrong words.");
  if (value.friction.annotations > 0) priorities.push("Replay the annotation interaction and measure interruptions before changing its gesture or command.");
  if (value.signs["teaching-rejected"] > 0 || value.signs.unmatched > 0 || value.signs.uncertain > 0) priorities.push("Review teaching quality and confirmation frequency for the current sign model. Teach additional examples and verify against held-out takes before allowing automatic rag insertion.");
  if (priorities.length === 0) priorities.push("Collect another comparable writing session and mark interruptions when they happen; these observations do not yet identify a specific regression.");
  return priorities;
}

function safeBuild(build: string): string { return build.replace(/[^a-zA-Z0-9._:-]/g, "_").slice(0, 160); }

export function renderWritingReport(value: WritingSnapshot): string {
  const growth = value.insertedCharacters - value.removedCharacters;
  return [
    "#!renown/1.1", "",
    `{<Writing session ${value.sessionId}. Build ${safeBuild(value.build)}. Input ${value.inputSource}. Status ${value.status}. Updated ${value.updatedAt}. ^dictation ^monitoring ^dogfooding`,
    `{<Observed ${value.editorChanges} editor changes; net ${growth} UTF-16 characters; ${value.replacementChanges} replacement or deletion changes; ${value.undoEvents} undo and ${value.redoEvents} redo events; ${Math.round(value.focusedMs / 1_000)} sampled seconds focused on the writing document. ^evidence ^writing-activity>}`,
    `{<Native speech delivery p95: ${percentile(value.speechLatency)}. Measured from helper-event arrival to a successful editor edit, excluding acoustic recognition time. ${value.speech.applied} applied, ${value.speech.failed} failed, ${value.speech.stale} stale updates ignored, ${value.speech.protected} drafts protected, ${value.speech.coalesced} superseded partials skipped. External dictation arrives as ordinary editor changes and has no measured recognition latency. ^evidence ^latency>}`,
    `{<Sidecar render p95: ${percentile(value.renderLatency)}. Event-loop delay maximum: ${duration(value.eventLoopDelay.maxMs)}. Helper errors: ${value.helperErrors}. ^evidence ^performance>}`,
    `{<Sign outcomes: ${Object.entries(value.signs).map(([kind, count]) => `${kind} ${count}`).join(", ")}. Sign ranking p95: ${percentile(value.signLatency)}. No sign labels or captured media are copied into this monitor. ^evidence ^sign-teaching ^recognition>}`,
    `{<Reported friction: ${FRICTION_KINDS.map((kind) => `${kind} ${value.friction[kind]}`).join(", ")}. These are author reports, not an inferred word-error rate. Editor revisions can be ordinary writing, recognizer updates, or other extensions. ^evidence ^friction ^measurement-limit>}`,
    ...writingPriorities(value).map((priority) => `{<${priority} ^next-experiment>}`),
    "{<Use the same writing task and input source to compare build fingerprints. Add a regression replay for the observed failure, change one mechanism, run the extension checks, then collect a new session. Observational differences do not prove a causal improvement. These reports do not launch agents or install updates. ^constraint ^improvement-loop>}",
    "{<The monitor persists local counts, timing histograms, build identity, and up to 64 recent friction markers. It records no manuscript text, document paths, audio, camera images, or keystrokes. Renown Voice + ASL has its own separate recording archive. ^constraint ^privacy>}",
    ">}", "",
  ].join("\n");
}

// {<Snapshots replace a constant-size per-session record asynchronously. A slow disk retains only the newest pending snapshot per session and never blocks speech with synchronous fsync. ^invariant ^latency ^monitoring>}
export class WritingSessionStore {
  private pending = new Map<string, WritingSnapshot>();
  private running: Promise<void> | null = null;
  private failure: unknown = null;
  constructor(readonly directory: string) {}

  save(snapshot: WritingSnapshot): Promise<void> {
    this.pending.set(snapshot.sessionId, structuredClone(snapshot));
    if (this.running === null) this.running = this.drain();
    return this.running;
  }

  async flush(): Promise<void> { while (this.running !== null) await this.running; if (this.failure !== null) throw this.failure; }

  private async drain(): Promise<void> {
    this.failure = null;
    try {
      await mkdir(this.directory, { recursive: true, mode: 0o700 });
      if (await realpath(this.directory) !== resolve(this.directory)) throw new Error("Writing monitor storage must not traverse a symlink.");
      while (this.pending.size > 0) {
        const [id, snapshot] = this.pending.entries().next().value!;
        this.pending.delete(id);
        if (!/^[a-f0-9-]{36}$/.test(id)) throw new Error("Invalid writing session identifier.");
        await this.atomicWrite(`${id}.json`, `${JSON.stringify(snapshot)}\n`);
        await this.atomicWrite(`${id}.rn`, renderWritingReport(snapshot));
      }
    } catch (error) { this.failure = error; this.pending.clear(); throw error; }
    finally { this.running = null; }
  }

  private async atomicWrite(name: string, text: string): Promise<void> {
    const temporary = join(this.directory, `.${name}.${randomUUID()}.partial`);
    const file = await open(temporary, constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL | constants.O_NOFOLLOW, 0o600);
    try { await file.writeFile(text, "utf8"); await file.sync(); }
    finally { await file.close(); }
    try { await rename(temporary, join(this.directory, name)); }
    finally { await unlink(temporary).catch(() => undefined); }
  }
}
