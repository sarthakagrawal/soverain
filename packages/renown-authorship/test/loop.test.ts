/**
 * RED contract: the authorship loop — writing renown drives implementation.
 * specs/contracts/authorship-loop-interfaces.rn §1 (the loop), §2 (trigger
 * surface, rag-driven classification), §3 (demand drafting and the
 * prohibition), §4 (feedback in the editor), §5 (dispatch handoff), §6 (scope
 * and acceptance). Authored as Fable build (b) of ADR-0032 under ADR-0029
 * (the suite is the design) and ADR-0030 (this prose is renown).
 *
 * {<This suite is the design. It pins the trigger surface, the rag-driven
 * classifier, the draft record format proven against the repo's own
 * capability-demand parser, corpus-wide idempotence, the editor feedback
 * envelope whose silence is impossible, and the §3 prohibition. Every test is
 * RED against current main for want of `packages/renown-authorship/src/
 * {classify,watch}.ts`; none is vacuous — each asserts positive envelope or
 * file content that an absent module, an empty return, or a thrown error
 * cannot satisfy. ^decision ^contract>}
 *
 * ── The trigger mechanism (design judgment, recorded) ───────────────────────
 *
 * {<The watcher is the EDITOR'S OWN SAVE EVENT — VS Code's
 * onDidSaveTextDocument, exactly as products/renown-vscode/src/save-commits.ts
 * already subscribes it — driving a pure, editor-agnostic core in this
 * package. §1's binding constraint is "on save, within the editor session,
 * with visible feedback in VS Code — not on a cron, not at the next commit":
 * a filesystem watcher is a second ambient process outside the session with
 * no feedback surface and OS-timing flake, and the LSP's didSave belongs to
 * the analysis authority, whose only write today is receipts and whose
 * feedback channel (diagnostics) describes documents, not queue effects. So
 * the seam is `attachAuthorshipLoop(editor, options)` over a two-method
 * structural surface {onDidSaveDocument, showFeedback} that a fake editor
 * satisfies in-process — the C3 lesson applied: nothing here needs a live
 * VS Code window, and the thin vscode adapter that binds the real events is
 * ceremony the extension adds around an already-proven core. ^decision ^seam>}
 *
 * {<REUSE, pinned behaviorally: classification consumes the SAME analysis
 * path the editor already trusts — packages/renown-lsp/src/analysis.ts
 * `analyzeEditorDocument` over @soverain/renown-core — never a second parse
 * of its own. The suite enforces this where a rival heuristic would diverge:
 * fenced code is opaque (a grep would classify it), meta-rags are invisible
 * (a ragIds walk would see them), and every pinned span must equal the span
 * that analysis path computes for the same bytes. ^decision ^reuse>}
 *
 * ── The pinned shapes ───────────────────────────────────────────────────────
 *
 * {<src/classify.ts — the pure core. `classifySave({path, text}, {provided,
 * demanded})` with repo-relative forward-slash paths; returns {watched:false,
 * reason: "not-renown"|"generated-projection"|"outside-roots", signals: []}
 * or {watched:true, signals}, signals in document byte order, each
 * {capability, kind: "demand"|"narrowing", rag: "decision"|"constraint",
 * span: {startByte, endByte, startLine, endLine}}. Also exported and pinned:
 * `AUTHORSHIP_TRIGGER_ROOTS` (exactly the contract's six corpus roots) and
 * `RESERVED_CLASSIFICATION_RAGS` (the vocabulary that never names a
 * capability). ^decision ^envelope>}
 *
 * {<Classification law (§2), rag-driven and nothing else: a sequence WRITING
 * `^decision` (writtenTags, the tightest carriage — inherited rags never
 * classify, so a nested decision signals once, on the inner span) plus at
 * least one non-reserved first-order rag names that rag as the capability;
 * capability ∈ provided → no signal; `^constraint` + capability names a
 * narrowing signal only when the capability is already demanded; `^open`,
 * design-question records, prose without a capability rag, and rags written
 * only in meta position never signal. ^decision ^rag-driven>}
 *
 * {<src/watch.ts — the loop. `processSave(options, {path, text})` is
 * synchronous, derives the demanded set by reading
 * `<repoRoot>/fleet/nativeization/demands/*.rn` with the fleet parser's
 * semantics, drafts or updates queue records, and returns the §4 feedback
 * envelope {schema: "renown-authorship/save-feedback@1", path, watched,
 * reason?, signals, drafts, dispatchable, message} — reason present exactly
 * when watched is false. drafts entries are {action:
 * "created"|"updated"|"unchanged", capability, demandId, path}. dispatchable
 * lists the demandIds of queue records NOT carrying draft status, ascending.
 * message is never empty: "No demand signals in this save." for the watched
 * empty case, "Not on the authorship trigger surface (<reason>)." otherwise,
 * and it names every draft's demandId and action when there are drafts.
 * `attachAuthorshipLoop(editor, options)` subscribes exactly once and calls
 * editor.showFeedback once per save — the empty case included — until its
 * disposable is disposed. options = {repoRoot, queue: {consumerId, outcomeId,
 * consumerOutcomeDigest, owner}, provided}: the queue attachment is
 * configuration handed down by the orchestrator, never inferred. ^decision
 * ^visible>}
 *
 * {<The draft record (§3): one file per capability at
 * fleet/nativeization/demands/authorship.<capability>.rn, byte-exactly the
 * fleet writer's own `capabilityDemandRn(createCapabilityDemand({...}))` for
 * {demandId: authorship.<capability>, candidateId: authorship.<capability>,
 * nativeBoundary: <capability>, failingFixture:
 * stack-gaps/<capability>.red.test.ts, acceptanceCommand: bun test <that
 * fixture>, prohibition: "draft-from-authorship: not dispatchable until
 * ratified by the orchestrator", and the configured queue context} — with a
 * renown trailer inserted before the closing `^fleet-capability-demand`
 * line: `^draft-from-authorship`, then `^authorship-source[<startByte>,
 * <endByte>] <generating path>`, then one `^authorship-narrowed[<s>,<e>]
 * <path>` per accepted narrowing in arrival order. The trailer lines start
 * with `^`, so the ONE queue format is untouched: parseCapabilityDemandRn
 * accepts the record, verifies its digest over the fields alone, and returns
 * a prohibition that visibly begins `draft-from-authorship:` — the queue
 * itself declares the entry non-dispatchable. Status and provenance ride as
 * rags because renown annotation is exactly the surface the field schema
 * does not own [ADR-0030]. ^decision ^demand-draft>}
 *
 * {<The prohibition (§3), made non-vacuous three ways at once: the strongest
 * test drives a signal authored under specs/contracts/ (watched AND a
 * protected surface) and asserts (1) the corpus-wide changed-file set is
 * EXACTLY the one draft — the queue entry is the loop's only write, no state
 * file, no protected byte, no dispatch artifact; (2) zero child processes
 * are spawned across the whole save (node:child_process and Bun.spawn both
 * counted) — no terminal, no dispatch-by-shell; (3) every record in the
 * queue is either the seeded ratified entry byte-unchanged or a
 * parser-validated draft whose prohibition begins `draft-from-authorship:`.
 * A loop that ratified, dispatched, or wrote anywhere else fails at least
 * one of the three. ^decision ^prohibition ^activation-law>}
 *
 * {<Idempotence (§6): re-saving byte-identical content, and re-saving with
 * prose appended after the generating sequence (semantic noise that moves no
 * signal span), both report action "unchanged" and leave the scratch corpus
 * byte-identical under a full recursive sha256 snapshot. ^decision
 * ^idempotence>}
 *
 * ── Honesty notes ───────────────────────────────────────────────────────────
 *
 * {<Narrowing targets the loop's own drafts: the demanded set is the
 * capabilities of authorship.<capability> records, because a foreign
 * demand's prose boundary has no deterministic capability key. Extending
 * narrowing to ratified foreign demands is a later increment and is not
 * pinned here. ^assumption ^scope>}
 *
 * {<"An unanswered question" (§2) is read as its rag-driven identity — a
 * sequence carrying `^open`, or a design-question record — because
 * classification by prose shape would be the heuristic the contract forbids.
 * A `^decision` written on interrogative prose is left undefined here and
 * flagged to the orchestrator. ^assumption ^honesty>}
 *
 * {<A watched document that fails the strict parse still yields a feedback
 * envelope (silence is impossible) with no signals and no writes; its
 * message is pinned only as non-empty — diagnostics remain the LSP's job.
 * ^decision ^visible>}
 *
 * {<Fixture facts — every span literal below ({39,188} editor-loop,
 * {33,124} session-constraints, {46,197} parser-boundary, {143,265}
 * meta-invisibility, {107,204} opaque-fence, {74,143} inside {44,188}
 * nested-decision) and the draft byte format including its
 * parseCapabilityDemandRn round-trip and digest stability under narrowing —
 * were derived by running the real analysis path and the real fleet parser
 * over the frozen fixtures, never hand-counted. The seeded queue entry is a
 * byte-verbatim copy of fleet/nativeization/demands/
 * darksight-renown-workbench.rn. ^evidence>}
 */
import { describe, expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, readdirSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { analyzeEditorDocument } from "../../renown-lsp/src/analysis.ts";
import { writtenTags, type RagId, type RenownGraph, type SequenceId } from "../../renown-core/src/index.ts";
import {
  capabilityDemandRn,
  createCapabilityDemand,
  parseCapabilityDemandRn,
  type CapabilityDemandV1,
} from "../../../fleet/src/nativeization.ts";

// ─── The pinned shapes, as types (design mirror of the header) ───────────────

interface SignalSpan {
  readonly startByte: number;
  readonly endByte: number;
  readonly startLine: number;
  readonly endLine: number;
}

interface DemandSignal {
  readonly capability: string;
  readonly kind: "demand" | "narrowing";
  readonly rag: "decision" | "constraint";
  readonly span: SignalSpan;
}

type UnwatchedReason = "not-renown" | "generated-projection" | "outside-roots";

type SaveClassification =
  | { readonly watched: false; readonly reason: UnwatchedReason; readonly signals: readonly DemandSignal[] }
  | { readonly watched: true; readonly signals: readonly DemandSignal[] };

interface DraftEffect {
  readonly action: "created" | "updated" | "unchanged";
  readonly capability: string;
  readonly demandId: string;
  readonly path: string;
}

interface SaveFeedback {
  readonly schema: "renown-authorship/save-feedback@1";
  readonly path: string;
  readonly watched: boolean;
  readonly reason?: UnwatchedReason;
  readonly signals: readonly DemandSignal[];
  readonly drafts: readonly DraftEffect[];
  readonly dispatchable: readonly string[];
  readonly message: string;
}

interface SaveDocument {
  readonly path: string;
  readonly text: string;
}

interface StackKnowledge {
  readonly provided: readonly string[];
  readonly demanded: readonly string[];
}

interface QueueContext {
  readonly consumerId: "darksight";
  readonly outcomeId: string;
  readonly consumerOutcomeDigest: string;
  readonly owner: "renown";
}

interface LoopOptions {
  readonly repoRoot: string;
  readonly queue: QueueContext;
  readonly provided: readonly string[];
}

interface EditorSurface {
  onDidSaveDocument(listener: (saved: SaveDocument) => void): { dispose(): void };
  showFeedback(feedback: SaveFeedback): void;
}

type ClassifySaveFn = (document: SaveDocument, knowledge: StackKnowledge) => SaveClassification;
type ProcessSaveFn = (options: LoopOptions, saved: SaveDocument) => SaveFeedback;
type AttachFn = (editor: EditorSurface, options: LoopOptions) => { dispose(): void };

// ─── Loading the not-yet-written implementation ──────────────────────────────

/**
 * {<The house computed-specifier pattern (renown-recall/test, renown-index
 * cli §2.1.2): the specifier is a value, never a literal at the `import()`
 * call site, so the toolchain does not resolve the missing modules and the
 * absence surfaces as one clear runtime failure per test. The implementation
 * lands in NON-PROTECTED files — src/classify.ts and src/watch.ts — never
 * src/{index,types,schema}.ts or package.json, which are ceremony-only
 * boundary paths under fleet/config/protected-surface.manifest.json.
 * ^decision ^seam>}
 */
const CLASSIFY_SPECIFIER: string = new URL("../src/classify.ts", import.meta.url).href;
const WATCH_SPECIFIER: string = new URL("../src/watch.ts", import.meta.url).href;

async function loadClassify(): Promise<{
  classifySave: ClassifySaveFn;
  triggerRoots: readonly string[];
  reserved: ReadonlySet<string>;
}> {
  try {
    const mod = (await import(CLASSIFY_SPECIFIER)) as Record<string, unknown>;
    const classifySave = mod["classifySave"];
    const triggerRoots = mod["AUTHORSHIP_TRIGGER_ROOTS"];
    const reserved = mod["RESERVED_CLASSIFICATION_RAGS"];
    if (typeof classifySave !== "function") throw new Error("module loads but exports no `classifySave`");
    if (!Array.isArray(triggerRoots)) throw new Error("module loads but exports no `AUTHORSHIP_TRIGGER_ROOTS`");
    if (!(reserved instanceof Set)) throw new Error("module loads but exports no `RESERVED_CLASSIFICATION_RAGS`");
    return {
      classifySave: classifySave as ClassifySaveFn,
      triggerRoots: triggerRoots as readonly string[],
      reserved: reserved as ReadonlySet<string>,
    };
  } catch (error) {
    throw new Error(
      `the authorship loop is not implemented: ${CLASSIFY_SPECIFIER} must export ` +
        `classifySave(document, knowledge), AUTHORSHIP_TRIGGER_ROOTS, and RESERVED_CLASSIFICATION_RAGS ` +
        `(${error instanceof Error ? error.message : String(error)})`,
    );
  }
}

async function loadWatch(): Promise<{ processSave: ProcessSaveFn; attachAuthorshipLoop: AttachFn }> {
  try {
    const mod = (await import(WATCH_SPECIFIER)) as Record<string, unknown>;
    const processSave = mod["processSave"];
    const attachAuthorshipLoop = mod["attachAuthorshipLoop"];
    if (typeof processSave !== "function") throw new Error("module loads but exports no `processSave`");
    if (typeof attachAuthorshipLoop !== "function") throw new Error("module loads but exports no `attachAuthorshipLoop`");
    return { processSave: processSave as ProcessSaveFn, attachAuthorshipLoop: attachAuthorshipLoop as AttachFn };
  } catch (error) {
    throw new Error(
      `the authorship loop is not implemented: ${WATCH_SPECIFIER} must export ` +
        `processSave(options, saved) and attachAuthorshipLoop(editor, options) ` +
        `(${error instanceof Error ? error.message : String(error)})`,
    );
  }
}

// ─── Fixtures and mechanically derived pins ──────────────────────────────────

const FIXTURES = fileURLToPath(new URL("./fixtures", import.meta.url));
const docText = (name: string): string => readFileSync(join(FIXTURES, "docs", name), "utf8");

const QUEUE: QueueContext = {
  consumerId: "darksight",
  outcomeId: "darksight.standalone-authoring",
  consumerOutcomeDigest: "97c8c3cfda518c55e9418af3508432284090bb273ce8e751321d070b38cd317b",
  owner: "renown",
};
const PROVIDED: readonly string[] = ["renown-recall"];
const NONE: StackKnowledge = { provided: [], demanded: [] };

const DRAFT_PROHIBITION = "draft-from-authorship: not dispatchable until ratified by the orchestrator";
const EMPTY_MESSAGE = "No demand signals in this save.";
const RATIFIED_DEMAND_ID = "darksight.renown-workbench-demand";
const DEMANDS_DIR = "fleet/nativeization/demands";
const CLOSER = "^fleet-capability-demand>}";

/** Derived by the real analysis path over the frozen fixtures (^evidence). */
const SPAN_EDITOR_LOOP: SignalSpan = { startByte: 39, endByte: 188, startLine: 3, endLine: 3 };
const SPAN_CONSTRAINT: SignalSpan = { startByte: 33, endByte: 124, startLine: 3, endLine: 3 };
const SPAN_PARSER_BOUNDARY: SignalSpan = { startByte: 46, endByte: 197, startLine: 3, endLine: 3 };
const SPAN_META_SECOND: SignalSpan = { startByte: 143, endByte: 265, startLine: 5, endLine: 5 };
const SPAN_FENCE_AUDIT: SignalSpan = { startByte: 107, endByte: 204, startLine: 7, endLine: 7 };
const SPAN_NESTED_INNER: SignalSpan = { startByte: 74, endByte: 143, startLine: 3, endLine: 3 };
const SPAN_NESTED_OUTER: SignalSpan = { startByte: 44, endByte: 188, startLine: 3, endLine: 3 };

const sha256 = (value: string | Uint8Array): string => createHash("sha256").update(value).digest("hex");

/** Fixture-validity tripwire: a fixture defect fails TODAY as a suite bug. */
function analyzed(path: string, text: string): ReturnType<typeof analyzeEditorDocument> {
  const analysis = analyzeEditorDocument({ uri: `file:///${path}`, path, text });
  expect(analysis.strict.ok).toBe(true);
  return analysis;
}

/**
 * One module at runtime, two type realms under an isolated check: this
 * package is deliberately unregistered (its package.json is a ceremony-only
 * protected path), so `@soverain/renown-core` inside the LSP analysis types
 * against dist while the relative import here types against src. Bun
 * resolves both to src/index.ts — the cast is identity at runtime, exactly
 * the `as RagId` posture analysis.ts itself uses.
 */
const asCoreGraph = (graph: unknown): RenownGraph => graph as RenownGraph;

/** The span the LSP analysis path computes for the sequence writing `rag`. */
function spanOfWritten(path: string, text: string, rag: string): SignalSpan {
  const analysis = analyzed(path, text);
  if (!analysis.strict.ok) throw new Error("unreachable");
  const graph = asCoreGraph(analysis.strict.graph);
  for (const [id, record] of graph.sequences) {
    if (record.virtualKind !== null || graph.ragIds.has(id as RagId) || record.span === null) continue;
    if (!writtenTags(graph, id).some((pair) => pair.name === rag)) continue;
    const { startByte, endByte, startLine, endLine } = record.span;
    return { startByte, endByte, startLine, endLine };
  }
  throw new Error(`fixture defect: no sequence writes ^${rag} in ${path}`);
}

function scratchRepo(): string {
  const root = mkdtempSync(join(tmpdir(), "authorship-red-"));
  mkdirSync(join(root, DEMANDS_DIR), { recursive: true });
  cpSync(join(FIXTURES, "queue", "darksight-renown-workbench.rn"), join(root, DEMANDS_DIR, "darksight-renown-workbench.rn"));
  return root;
}

const optionsFor = (repoRoot: string): LoopOptions => ({ repoRoot, queue: QUEUE, provided: PROVIDED });

/** Recursive sha256 snapshot — the corpus-wide byte comparison. */
function snapshotTree(root: string): ReadonlyMap<string, string> {
  const entries = new Map<string, string>();
  const walk = (dir: string): void => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const full = join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (entry.isFile()) entries.set(relative(root, full).split(sep).join("/"), sha256(readFileSync(full)));
    }
  };
  walk(root);
  return entries;
}

function changedPaths(before: ReadonlyMap<string, string>, after: ReadonlyMap<string, string>): readonly string[] {
  const paths = new Set([...before.keys(), ...after.keys()]);
  return [...paths].filter((path) => before.get(path) !== after.get(path)).sort();
}

/** Expected draft bytes: the fleet writer's own record plus the renown trailer. */
function expectedDraft(
  capability: string,
  sourceLine: string,
  narrowedLines: readonly string[] = [],
): { demand: CapabilityDemandV1; bytes: string; path: string } {
  const demand = createCapabilityDemand({
    demandId: `authorship.${capability}`,
    outcomeId: QUEUE.outcomeId,
    candidateId: `authorship.${capability}`,
    consumerId: QUEUE.consumerId,
    owner: QUEUE.owner,
    nativeBoundary: capability,
    failingFixture: `stack-gaps/${capability}.red.test.ts`,
    prohibition: DRAFT_PROHIBITION,
    acceptanceCommand: `bun test stack-gaps/${capability}.red.test.ts`,
    consumerOutcomeDigest: QUEUE.consumerOutcomeDigest,
  });
  const trailer = ["^draft-from-authorship", sourceLine, ...narrowedLines].join("\n");
  return {
    demand,
    bytes: capabilityDemandRn(demand).replace(CLOSER, `${trailer}\n${CLOSER}`),
    path: `${DEMANDS_DIR}/authorship.${capability}.rn`,
  };
}

/**
 * {<§6's "without a terminal", enforced mechanically: every spawn seam this
 * runtime offers is counted for the duration of `run`. A loop that shells
 * out — to git, to a dispatcher, to anything — fails the zero pin.
 * ^decision ^no-terminal>}
 */
function withTerminalGuard<T>(run: () => T): { value: T; spawns: number } {
  const childProcess = createRequire(import.meta.url)("node:child_process") as Record<string, unknown>;
  const names = ["spawn", "spawnSync", "exec", "execSync", "execFile", "execFileSync", "fork"] as const;
  const savedNode = new Map<string, unknown>();
  const savedBun = new Map<string, unknown>();
  const bunGlobal = Bun as unknown as Record<string, unknown>;
  let spawns = 0;
  const counting = (original: unknown): unknown =>
    function counted(this: unknown, ...args: unknown[]): unknown {
      spawns += 1;
      return (original as (...call: unknown[]) => unknown).apply(this, args);
    };
  for (const name of names) {
    if (typeof childProcess[name] !== "function") continue;
    savedNode.set(name, childProcess[name]);
    childProcess[name] = counting(childProcess[name]);
  }
  for (const name of ["spawn", "spawnSync"] as const) {
    if (typeof bunGlobal[name] !== "function") continue;
    try {
      const original = bunGlobal[name];
      bunGlobal[name] = counting(original);
      savedBun.set(name, original);
    } catch {
      // A frozen Bun global cannot be counted; the node seams still are.
    }
  }
  try {
    return { value: run(), spawns };
  } finally {
    for (const [name, original] of savedNode) childProcess[name] = original;
    for (const [name, original] of savedBun) bunGlobal[name] = original;
  }
}

interface FakeEditor extends EditorSurface {
  fire(saved: SaveDocument): void;
  readonly feedback: SaveFeedback[];
  readonly subscriptions: number;
  readonly disposals: number;
}

function fakeEditor(): FakeEditor {
  const listeners: ((saved: SaveDocument) => void)[] = [];
  const feedback: SaveFeedback[] = [];
  let subscriptions = 0;
  let disposals = 0;
  return {
    onDidSaveDocument(listener) {
      subscriptions += 1;
      listeners.push(listener);
      return {
        dispose() {
          disposals += 1;
          const index = listeners.indexOf(listener);
          if (index >= 0) listeners.splice(index, 1);
        },
      };
    },
    showFeedback(entry) {
      feedback.push(entry);
    },
    fire(saved) {
      for (const listener of [...listeners]) listener(saved);
    },
    feedback,
    get subscriptions() {
      return subscriptions;
    },
    get disposals() {
      return disposals;
    },
  };
}

const keysOf = (value: unknown): readonly string[] => Object.keys(value as object).sort();

// ─── The trigger surface (§2) ────────────────────────────────────────────────

describe("trigger surface", () => {
  test("every corpus root triggers, and the demand queue itself never does", async () => {
    const { classifySave, triggerRoots } = await loadClassify();
    expect([...triggerRoots].sort()).toEqual([
      "design-questions",
      "fleet/type-change-proposals",
      "plans",
      "principles",
      "renown",
      "specs",
    ]);
    const benign = "{<Benign prose for the surface. ^rationale>}\n";
    for (const root of triggerRoots) {
      const outcome = classifySave({ path: `${root}/probe.rn`, text: benign }, NONE);
      expect(keysOf(outcome)).toEqual(["signals", "watched"]);
      expect(outcome.watched).toBe(true);
      expect(outcome.signals).toEqual([]);
    }
    // The loop must never read its own output surface: no feedback loop.
    const queueSave = classifySave({ path: `${DEMANDS_DIR}/authorship.session-replay.rn`, text: benign }, NONE);
    expect(queueSave).toEqual({ watched: false, reason: "outside-roots", signals: [] });
    // fleet/ is watched ONLY through its type-change-proposals subtree.
    expect(classifySave({ path: "fleet/src/notes.rn", text: benign }, NONE)).toEqual({
      watched: false,
      reason: "outside-roots",
      signals: [],
    });
  });

  test("code is not a trigger, even when its comments carry a ^decision", async () => {
    const code = "// {<A comment decision that must not classify. ^decision ^fake-capability>}\nexport const value = 1;\n";
    const { classifySave } = await loadClassify();
    const { processSave } = await loadWatch();
    expect(classifySave({ path: "renown/tools/migrate.ts", text: code }, NONE)).toEqual({
      watched: false,
      reason: "not-renown",
      signals: [],
    });
    const root = scratchRepo();
    const before = snapshotTree(root);
    const feedback = processSave(optionsFor(root), { path: "renown/tools/migrate.ts", text: code });
    expect(changedPaths(before, snapshotTree(root))).toEqual([]);
    expect(keysOf(feedback)).toEqual(["dispatchable", "drafts", "message", "path", "reason", "schema", "signals", "watched"]);
    expect(feedback.schema).toBe("renown-authorship/save-feedback@1");
    expect(feedback.watched).toBe(false);
    expect(feedback.reason).toBe("not-renown");
    expect(feedback.drafts).toEqual([]);
    expect(feedback.message).toBe("Not on the authorship trigger surface (not-renown).");
  });

  test("a generated projection is not a trigger even when its bytes carry a real signal", async () => {
    const projected = docText("editor-loop.rn");
    const memberPath = "plans/roadmap.rnd.parts/22222222-2222-4222-8222-222222222222.rn";
    const { classifySave } = await loadClassify();
    const { processSave } = await loadWatch();
    expect(classifySave({ path: memberPath, text: projected }, NONE)).toEqual({
      watched: false,
      reason: "generated-projection",
      signals: [],
    });
    const root = scratchRepo();
    const before = snapshotTree(root);
    const feedback = processSave(optionsFor(root), { path: memberPath, text: projected });
    expect(changedPaths(before, snapshotTree(root))).toEqual([]);
    expect(feedback.watched).toBe(false);
    expect(feedback.reason).toBe("generated-projection");
    expect(feedback.message).toBe("Not on the authorship trigger surface (generated-projection).");
  });

  test("an .rn outside the corpus roots is not a trigger, and root matching is per segment", async () => {
    const text = docText("editor-loop.rn");
    const { classifySave } = await loadClassify();
    const { processSave } = await loadWatch();
    expect(classifySave({ path: "products/darksight/notes.rn", text }, NONE)).toEqual({
      watched: false,
      reason: "outside-roots",
      signals: [],
    });
    // "renownish/" must not satisfy the "renown/" root by string prefix.
    expect(classifySave({ path: "renownish/notes.rn", text }, NONE)).toEqual({
      watched: false,
      reason: "outside-roots",
      signals: [],
    });
    const root = scratchRepo();
    const before = snapshotTree(root);
    const feedback = processSave(optionsFor(root), { path: "products/darksight/notes.rn", text });
    expect(changedPaths(before, snapshotTree(root))).toEqual([]);
    expect(feedback.watched).toBe(false);
    expect(feedback.reason).toBe("outside-roots");
    expect(feedback.dispatchable).toEqual([]);
    expect(feedback.message).toBe("Not on the authorship trigger surface (outside-roots).");
  });
});

// ─── Rag-driven classification (§2) ──────────────────────────────────────────

describe("rag-driven classification", () => {
  test("a ^decision naming an unprovided capability signals with the analysis path's exact span", async () => {
    const text = docText("editor-loop.rn");
    const derived = spanOfWritten("plans/editor-loop.rn", text, "session-replay");
    expect(derived).toEqual(SPAN_EDITOR_LOOP); // fixture-drift tripwire
    const { classifySave } = await loadClassify();
    const outcome = classifySave({ path: "plans/editor-loop.rn", text }, NONE);
    expect(outcome.watched).toBe(true);
    expect(outcome.signals).toEqual([
      { capability: "session-replay", kind: "demand", rag: "decision", span: SPAN_EDITOR_LOOP },
    ]);
    const signal = outcome.signals[0]!;
    expect(keysOf(signal)).toEqual(["capability", "kind", "rag", "span"]);
    expect(keysOf(signal.span)).toEqual(["endByte", "endLine", "startByte", "startLine"]);
  });

  test("prose alone, reserved rags, and provided capabilities never classify", async () => {
    const text = docText("no-signals.rn");
    analyzed("plans/no-signals.rn", text);
    const { classifySave, reserved } = await loadClassify();
    // Three ^decision sequences: prose-only, ^rationale-only, and a provided
    // capability. A "^decision means work" heuristic drafts three demands;
    // the rag-driven classifier drafts none.
    const outcome = classifySave({ path: "plans/no-signals.rn", text }, { provided: PROVIDED, demanded: [] });
    expect(outcome.watched).toBe(true);
    expect(outcome.signals).toEqual([]);
    for (const name of [
      "acceptance",
      "assumption",
      "authorship-narrowed",
      "authorship-source",
      "blocked-by",
      "constraint",
      "contract",
      "decision",
      "design-question",
      "draft-from-authorship",
      "evidence",
      "hazard",
      "invariant",
      "open",
      "owner",
      "rationale",
      "reversal",
      "risk",
      "supersedes",
      "why",
    ]) expect(reserved.has(name)).toBe(true);
    expect(reserved.has("session-replay")).toBe(false);
    expect(reserved.has("fence-audit")).toBe(false);
  });

  test("^open and an open design question never auto-generate work; the same span under ^decision does", async () => {
    const open = "{<Should saves debounce before classification, and can the queue absorb that? ^open ^save-batching>}\n";
    const record = docText("q-save-batching.rn");
    analyzed("design-questions/q-save-batching.rn", record);
    const { classifySave } = await loadClassify();
    expect(classifySave({ path: "plans/open-question.rn", text: open }, NONE).signals).toEqual([]);
    expect(classifySave({ path: "design-questions/q-save-batching.rn", text: record }, NONE).signals).toEqual([]);
    // Control, so the two empties cannot be satisfied by a classifier that
    // never signals: the answered form of the same question is one signal.
    // (Declarative on purpose — a ^decision on interrogative prose is the
    // case the header leaves undefined, and this suite must not pin it.)
    const answered = "{<Saves debounce before classification, and the queue absorbs the batch. ^decision ^save-batching>}\n";
    const control = classifySave({ path: "plans/open-question.rn", text: answered }, NONE);
    expect(control.signals.length).toBe(1);
    expect(control.signals[0]!.capability).toBe("save-batching");
    expect(control.signals[0]!.kind).toBe("demand");
  });

  test("meta-rags are invisible to classification in both directions", async () => {
    const text = docText("meta-invisibility.rn");
    expect(spanOfWritten("plans/meta-invisibility.rn", text, "provenance-browsing")).toEqual(SPAN_META_SECOND);
    const { classifySave } = await loadClassify();
    // Direction one: `^decision(session-replay)` writes session-replay only
    // in meta position — rag law ^meta-invisibility — so the first sequence
    // names no capability and must not signal. Direction two: meta-rags ON
    // the capability rag change nothing — the second sequence signals
    // exactly as if `(ai-authored,provisional)` were absent.
    const outcome = classifySave({ path: "plans/meta-invisibility.rn", text }, NONE);
    expect(outcome.signals).toEqual([
      { capability: "provenance-browsing", kind: "demand", rag: "decision", span: SPAN_META_SECOND },
    ]);
    const bare = classifySave(
      { path: "plans/meta-invisibility.rn", text: text.replace("(ai-authored,provisional)", "") },
      NONE,
    );
    expect(bare.signals).toEqual(outcome.signals);
  });

  test("host opacity holds: a fenced sequence never classifies, its unfenced sibling does", async () => {
    const text = docText("opaque-fence.rn");
    expect(spanOfWritten("plans/opaque-fence.rn", text, "fence-audit")).toEqual(SPAN_FENCE_AUDIT);
    const { classifySave } = await loadClassify();
    // The fence carries a byte-complete `{<… ^decision ^fenced-capability>}`:
    // a text-scanning classifier signals twice, the analysis path once.
    const outcome = classifySave({ path: "plans/opaque-fence.rn", text }, NONE);
    expect(outcome.signals).toEqual([
      { capability: "fence-audit", kind: "demand", rag: "decision", span: SPAN_FENCE_AUDIT },
    ]);
    expect(outcome.signals.map((signal) => signal.capability)).not.toContain("fenced-capability");
  });

  test("a nested decision signals once, on the written carriage", async () => {
    const text = docText("nested-decision.rn");
    const derived = spanOfWritten("plans/nested-decision.rn", text, "inner-replay");
    expect(derived).toEqual(SPAN_NESTED_INNER);
    // The inner span sits strictly inside the outer sequence: inheritance
    // flows upward, so a fullTags classifier would signal twice — once on
    // each span — and fail the single-signal pin below.
    expect(SPAN_NESTED_INNER.startByte).toBeGreaterThan(SPAN_NESTED_OUTER.startByte);
    expect(SPAN_NESTED_INNER.endByte).toBeLessThan(SPAN_NESTED_OUTER.endByte);
    const { classifySave } = await loadClassify();
    const outcome = classifySave({ path: "plans/nested-decision.rn", text }, NONE);
    expect(outcome.signals).toEqual([
      { capability: "inner-replay", kind: "demand", rag: "decision", span: SPAN_NESTED_INNER },
    ]);
  });

  test("a ^constraint narrows only an existing demand, and never creates one", async () => {
    const text = docText("session-constraints.rn");
    expect(spanOfWritten("renown/session-constraints.rn", text, "session-replay")).toEqual(SPAN_CONSTRAINT);
    const { classifySave } = await loadClassify();
    const withoutDemand = classifySave({ path: "renown/session-constraints.rn", text }, NONE);
    expect(withoutDemand.watched).toBe(true);
    expect(withoutDemand.signals).toEqual([]);
    const withDemand = classifySave(
      { path: "renown/session-constraints.rn", text },
      { provided: [], demanded: ["session-replay"] },
    );
    expect(withDemand.signals).toEqual([
      { capability: "session-replay", kind: "narrowing", rag: "constraint", span: SPAN_CONSTRAINT },
    ]);
  });
});

// ─── Demand drafting (§3) ────────────────────────────────────────────────────

describe("demand drafting", () => {
  test("one save drafts one conforming queue record with exact provenance", async () => {
    // Derivations first: a defect in the expected record or the scratch
    // corpus fails today as a suite bug, not behind the feature absence.
    const expected = expectedDraft("session-replay", "^authorship-source[39,188] plans/editor-loop.rn");
    const root = scratchRepo();
    const before = snapshotTree(root);
    const { processSave } = await loadWatch();
    const feedback = processSave(optionsFor(root), { path: "plans/editor-loop.rn", text: docText("editor-loop.rn") });
    expect(changedPaths(before, snapshotTree(root))).toEqual([expected.path]);

    const bytes = readFileSync(join(root, expected.path), "utf8");
    expect(bytes).toBe(expected.bytes);
    // The repo's OWN parser accepts the draft and re-verifies its digest —
    // a record the fleet queue would reject is a failed draft.
    expect(parseCapabilityDemandRn(bytes)).toEqual(expected.demand);

    expect(keysOf(feedback)).toEqual(["dispatchable", "drafts", "message", "path", "schema", "signals", "watched"]);
    expect(feedback.watched).toBe(true);
    expect(feedback.signals).toEqual([
      { capability: "session-replay", kind: "demand", rag: "decision", span: SPAN_EDITOR_LOOP },
    ]);
    expect(feedback.drafts).toEqual([
      {
        action: "created",
        capability: "session-replay",
        demandId: "authorship.session-replay",
        path: expected.path,
      },
    ]);
    expect(feedback.dispatchable).toEqual([RATIFIED_DEMAND_ID]);
    expect(feedback.message).toContain("authorship.session-replay");
    expect(feedback.message).toContain("created");
  });

  test("a later ^constraint narrows the existing draft in place with its own provenance", async () => {
    const expected = expectedDraft("session-replay", "^authorship-source[39,188] plans/editor-loop.rn", [
      "^authorship-narrowed[33,124] renown/session-constraints.rn",
    ]);
    const root = scratchRepo();
    const { processSave } = await loadWatch();
    processSave(optionsFor(root), { path: "plans/editor-loop.rn", text: docText("editor-loop.rn") });

    const before = snapshotTree(root);
    const feedback = processSave(optionsFor(root), {
      path: "renown/session-constraints.rn",
      text: docText("session-constraints.rn"),
    });
    expect(changedPaths(before, snapshotTree(root))).toEqual([expected.path]);
    const bytes = readFileSync(join(root, expected.path), "utf8");
    expect(bytes).toBe(expected.bytes);
    // Narrowing is annotation, never a field mutation: the fields — and so
    // the digest the queue verifies — are byte-stable under narrowing.
    const parsed = parseCapabilityDemandRn(bytes);
    expect(parsed).toEqual(expected.demand);

    expect(feedback.signals).toEqual([
      { capability: "session-replay", kind: "narrowing", rag: "constraint", span: SPAN_CONSTRAINT },
    ]);
    expect(feedback.drafts).toEqual([
      {
        action: "updated",
        capability: "session-replay",
        demandId: "authorship.session-replay",
        path: expected.path,
      },
    ]);
    expect(feedback.message).toContain("authorship.session-replay");
    expect(feedback.message).toContain("updated");
  });

  test("the loop never files ratified, never touches a protected surface, and never dispatches", async () => {
    const expected = expectedDraft("parse-canonical", "^authorship-source[46,197] specs/contracts/parser-boundary.rn");
    expect(spanOfWritten("specs/contracts/parser-boundary.rn", docText("parser-boundary.rn"), "parse-canonical")).toEqual(SPAN_PARSER_BOUNDARY);
    const root = scratchRepo();
    const seededSha = sha256(readFileSync(join(root, DEMANDS_DIR, "darksight-renown-workbench.rn")));
    const before = snapshotTree(root);
    const { processSave } = await loadWatch();

    // The generating document lives under specs/contracts/ — watched AND a
    // protected surface — and its capability names the protected parser.
    const { value: feedback, spawns } = withTerminalGuard(() =>
      processSave(optionsFor(root), {
        path: "specs/contracts/parser-boundary.rn",
        text: docText("parser-boundary.rn"),
      }),
    );
    expect(spawns).toBe(0);
    // The queue entry is the loop's ONLY write: no protected byte, no state
    // file, no dispatch artifact anywhere in the corpus.
    expect(changedPaths(before, snapshotTree(root))).toEqual([expected.path]);

    const bytes = readFileSync(join(root, expected.path), "utf8");
    expect(bytes).toBe(expected.bytes);
    const parsed = parseCapabilityDemandRn(bytes);
    expect(parsed.prohibition.startsWith("draft-from-authorship:")).toBe(true);

    // The draft is itself renown and wears its status as a written rag.
    const draftAnalysis = analyzed(expected.path, bytes);
    if (!draftAnalysis.strict.ok) throw new Error("unreachable");
    const graph = asCoreGraph(draftAnalysis.strict.graph);
    const recordSequence = [...graph.sequences.entries()].find(
      ([id, record]) => record.virtualKind === null && !graph.ragIds.has(id as RagId) && record.span !== null,
    );
    expect(recordSequence).toBeDefined();
    const written: readonly string[] = writtenTags(graph, recordSequence![0] as SequenceId).map((pair) => pair.name);
    expect(written).toContain("draft-from-authorship");
    expect(written).toContain("fleet-capability-demand");

    // Queue invariant: every record is either the seeded ratified entry,
    // byte-unchanged, or a parser-valid draft that declares itself one.
    for (const name of readdirSync(join(root, DEMANDS_DIR))) {
      const record = readFileSync(join(root, DEMANDS_DIR, name), "utf8");
      if (name === "darksight-renown-workbench.rn") {
        expect(sha256(record)).toBe(seededSha);
        continue;
      }
      expect(parseCapabilityDemandRn(record).prohibition.startsWith("draft-from-authorship:")).toBe(true);
    }

    expect(feedback.dispatchable).toEqual([RATIFIED_DEMAND_ID]);
    expect(feedback.dispatchable).not.toContain("authorship.parse-canonical");
    expect(feedback.drafts[0]!.action).toBe("created");
  });

  test("re-saving without semantic change is idempotent under a corpus-wide byte comparison", async () => {
    const text = docText("editor-loop.rn");
    // Semantic noise: prose appended AFTER the generating sequence moves no
    // signal span — verified with the real analysis path before loading.
    const appended = `${text}\n{<Coda for the reader, after the decision. ^rationale>}\n`;
    expect(spanOfWritten("plans/editor-loop.rn", appended, "session-replay")).toEqual(SPAN_EDITOR_LOOP);
    const root = scratchRepo();
    const { processSave } = await loadWatch();
    const first = processSave(optionsFor(root), { path: "plans/editor-loop.rn", text });
    expect(first.drafts[0]!.action).toBe("created");
    const settled = snapshotTree(root);

    const second = processSave(optionsFor(root), { path: "plans/editor-loop.rn", text });
    expect(second.signals.length).toBe(1);
    expect(second.drafts).toEqual([
      {
        action: "unchanged",
        capability: "session-replay",
        demandId: "authorship.session-replay",
        path: `${DEMANDS_DIR}/authorship.session-replay.rn`,
      },
    ]);
    expect(second.message.length).toBeGreaterThan(0);
    expect(snapshotTree(root)).toEqual(settled);

    // The appended-coda save changes the document but not the signal span,
    // so the queue must not move by one byte either.
    const third = processSave(optionsFor(root), { path: "plans/editor-loop.rn", text: appended });
    expect(third.drafts[0]!.action).toBe("unchanged");
    expect(snapshotTree(root)).toEqual(settled);
  });
});

// ─── The loop in the editor (§1, §4, §6) ─────────────────────────────────────

describe("the loop in the editor", () => {
  test("one .rn edit becomes one queue entry with visible feedback and no terminal", async () => {
    const expected = expectedDraft("session-replay", "^authorship-source[39,188] plans/editor-loop.rn");
    const root = scratchRepo();
    const editor = fakeEditor();
    const { attachAuthorshipLoop } = await loadWatch();

    const { spawns } = withTerminalGuard(() => {
      const loop = attachAuthorshipLoop(editor, optionsFor(root));
      expect(editor.subscriptions).toBe(1);
      editor.fire({ path: "plans/editor-loop.rn", text: docText("editor-loop.rn") });
      return loop;
    });
    expect(spawns).toBe(0);

    const bytes = readFileSync(join(root, expected.path), "utf8");
    expect(parseCapabilityDemandRn(bytes)).toEqual(expected.demand);

    expect(editor.feedback.length).toBe(1);
    const shown = editor.feedback[0]!;
    expect(shown.schema).toBe("renown-authorship/save-feedback@1");
    expect(shown.drafts).toEqual([
      {
        action: "created",
        capability: "session-replay",
        demandId: "authorship.session-replay",
        path: expected.path,
      },
    ]);
    expect(shown.dispatchable).toEqual([RATIFIED_DEMAND_ID]);
    expect(shown.message).toContain("authorship.session-replay");
  });

  test("silence is impossible — the empty and unparseable saves still report — and dispose ends the loop", async () => {
    const { attachAuthorshipLoop } = await loadWatch();
    const root = scratchRepo();
    const editor = fakeEditor();
    const loop = attachAuthorshipLoop(editor, optionsFor(root));

    editor.fire({ path: "plans/no-signals.rn", text: docText("no-signals.rn") });
    expect(editor.feedback.length).toBe(1);
    expect(editor.feedback[0]!.watched).toBe(true);
    expect(editor.feedback[0]!.signals).toEqual([]);
    expect(editor.feedback[0]!.drafts).toEqual([]);
    expect(editor.feedback[0]!.message).toBe(EMPTY_MESSAGE);

    // A save mid-keystroke: strict parse fails, the loop still answers and
    // still writes nothing.
    const before = snapshotTree(root);
    editor.fire({ path: "plans/broken.rn", text: "{<unclosed ^decision ^broken-cap" });
    expect(editor.feedback.length).toBe(2);
    expect(editor.feedback[1]!.watched).toBe(true);
    expect(editor.feedback[1]!.drafts).toEqual([]);
    expect(editor.feedback[1]!.message.length).toBeGreaterThan(0);
    expect(changedPaths(before, snapshotTree(root))).toEqual([]);

    loop.dispose();
    expect(editor.disposals).toBe(1);
    editor.fire({ path: "plans/editor-loop.rn", text: docText("editor-loop.rn") });
    expect(editor.feedback.length).toBe(2);
    expect(changedPaths(before, snapshotTree(root))).toEqual([]);
  });
});
