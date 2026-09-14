import { describe, expect, test } from "bun:test";
import { mkdtempSync, realpathSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { MultimodalController, transformOffset } from "../src/multimodal-input.js";

function editorHarness(source = "{<", mode: "native" | "external" = "external") {
  let text = source;
  let listener: (event: any) => void = () => {};
  const commands: any[] = [];
  const metrics: any[] = [];
  const state = new Map<string, unknown>();
  const directory = realpathSync(mkdtempSync(join(tmpdir(), "renown-dictation-replay-")));
  const document = { uri: { scheme: "file", fsPath: join(directory, "novel.rn"), toString: () => "file:///novel.rn" }, languageId: "renown", version: 1,
    getText: () => text, positionAt: (offset: number) => ({ line: 0, character: offset }), offsetAt: (position: any) => position.character };
  const editor = { document, viewColumn: 1, selection: { active: { line: 0, character: text.length } } };
  function change(start: number, length: number, replacement: string) {
    text = text.slice(0, start) + replacement + text.slice(start + length);
    document.version++;
    listener({ document, contentChanges: [{ rangeOffset: start, rangeLength: length, text: replacement }] });
  }
  const api: any = {
    window: { activeTextEditor: editor, visibleTextEditors: [editor], createStatusBarItem: () => ({ show() {}, dispose() {} }),
      createOutputChannel: () => ({ append() {}, appendLine() {}, dispose() {} }), showErrorMessage() {}, showWarningMessage() {}, showInformationMessage() {},
      showTextDocument: async () => editor },
    workspace: { isTrusted: true, textDocuments: [document], onDidChangeTextDocument: (fn: any) => { listener = fn; return { dispose() {} }; },
      getConfiguration: () => ({ get: (_key: string, fallback: unknown) => fallback, update: async () => {} }),
      applyEdit: async (edit: any) => { for (const entry of edit.edits) change(entry.range.start.character, entry.range.end.character - entry.range.start.character, entry.text); return true; } },
    commands: { executeCommand: async () => {} },
    StatusBarAlignment: { Right: 1 }, ConfigurationTarget: { Global: 1 },
    Range: class { constructor(public start: any, public end: any) {} },
    Selection: class { active: any; constructor(public start: any, public end: any) { this.active = end; } },
    WorkspaceEdit: class { edits: any[] = []; replace(uri: any, range: any, text: string) { this.edits.push({ uri, range, text }); } },
  };
  const controller: any = new MultimodalController({ subscriptions: [], globalStorageUri: { fsPath: directory },
    globalState: { get: (key: string) => state.get(key), update: async (key: string, value: unknown) => { state.set(key, value); } },
  } as never, { corpusForDocument: () => directory, onMetric: (_uri, metric) => metrics.push(metric) }, api);
  controller.target = { uri: document.uri.toString(), viewColumn: 1, offset: text.length };
  controller.inputMode = mode;
  controller.send = (command: unknown) => commands.push(command);
  controller.archiveEvent = () => {};
  return { controller, document, editor, change, metrics, commands, text: () => text, api };
}

describe("dictation and sign replay", () => {
  test("closing before the Fluid Voice paste waits and encloses the whole passage with its signs", async () => {
    const h = editorHarness("");
    await h.controller.perform("boundary");
    await h.controller.applyRag("memory");
    await h.controller.perform("boundary");
    expect(h.text()).toBe("{< ^memory ");
    expect(h.editor.selection.active.character).toBe(2);
    expect(h.controller.externalThought.closePending).toBe(true);
    h.change(2, 0, "She remembered the sea.");
    await h.controller.editQueue;
    expect(h.text()).toBe("{<She remembered the sea. ^memory >}");
    expect(h.controller.externalThought).toBeNull();
    expect(h.editor.selection.active.character).toBe(h.text().length);
  });

  test("a sign taught before Fluid Voice pastes stays in scope and keeps the prose caret", async () => {
    const h = editorHarness();
    expect(await h.controller.applyRag("memory")).toBe(true);
    expect(h.editor.selection.active.character).toBe(2);
    h.change(2, 0, "She remembered the sea.");
    expect(await h.controller.applyRag("longing")).toBe(true);
    h.change(h.editor.selection.active.character, 0, " A gull called.");
    await h.controller.applySnap({ type: "snap", eventId: "close" });
    expect(h.text()).toBe("{<She remembered the sea. A gull called. ^memory ^longing >}");
    expect(h.commands).not.toContainEqual({ command: "reset-speech" });
  });

  test("external mode never inserts Apple Speech output", async () => {
    const h = editorHarness();
    await h.controller.applySpeech({ type: "speech", segment: 1, text: "Duplicate prose", final: true });
    expect(h.text()).toBe("{<");
    expect(h.metrics).toContainEqual({ kind: "speech", outcome: "stale" });
  });

  test("partial updates replace their draft, duplicate finals do not duplicate prose", async () => {
    const h = editorHarness("{<", "native");
    await h.controller.applySpeech({ segment: 1, text: "She walked", final: false });
    await h.controller.applySpeech({ segment: 1, text: "She walked home.", final: true });
    await h.controller.applySpeech({ segment: 1, text: "She walked home.", final: true });
    expect(h.text()).toBe("{<She walked home.");
  });

  test("manual corrections win over late recognizer updates and new speech continues", async () => {
    const h = editorHarness("{<", "native");
    h.controller.latestSpeechSegment = 1;
    await h.controller.applySpeech({ segment: 1, text: "She saw Jon", final: false });
    h.change(h.text().indexOf("Jon"), 3, "John");
    await h.controller.applySpeech({ segment: 1, text: "She saw Jon again", final: true });
    await h.controller.applySpeech({ segment: 2, text: "at the gate.", final: true });
    expect(h.text()).toBe("{<She saw John at the gate.");
    expect(h.metrics).toContainEqual({ kind: "speech", outcome: "protected" });
  });

  test("batch edits transform pre-edit positions without dropping a second shift", () => {
    const changes = [{ rangeOffset: 0, rangeLength: 0, text: "0123456789" }, { rangeOffset: 10, rangeLength: 0, text: "X" }];
    expect(transformOffset(5, changes)).toBe(15);
    expect(transformOffset(15, changes)).toBe(26);
    expect(transformOffset(10, changes, "before")).toBe(20);
  });

  test("new sign labels do not require a registry and teaching restores manuscript focus", async () => {
    const h = editorHarness();
    h.controller.child = {};
    await h.controller.perform("teach", "^memory");
    expect(h.commands).toContainEqual({ command: "begin-teaching", rag: "memory", take: 1 });
    expect(h.controller.state().teaching.label).toBe("memory");
    await h.controller.perform("take-boundary");
    expect(h.commands.at(-1)).toEqual({ command: "teaching-boundary" });
    await h.controller.perform("cancel-teaching");
    expect(h.controller.state().teaching).toBeUndefined();
    expect(h.commands.at(-1)).toEqual({ command: "cancel-teaching" });
  });

  test("invalid rag input and untrusted teaching cannot start capture", async () => {
    const h = editorHarness();
    await h.controller.perform("teach", "not a rag >}");
    expect(h.controller.child).toBeNull();
    h.api.workspace.isTrusted = false;
    await h.controller.perform("teach", "memory");
    expect(h.commands).toEqual([]);
  });

  test("a sign anchor follows Fluid Voice edits while asynchronous recognition is running", async () => {
    const h = editorHarness("{<A thought");
    const anchor = { documentUri: h.document.uri.toString(), offset: h.text().length };
    h.controller.signAnchors.set("sign", anchor);
    h.controller.session = { sessionId: "session" };
    h.controller.profiles = [{ rag: "memory", alwaysConfirm: false }];
    let complete!: (value: any) => void;
    h.controller.rankRags = () => new Promise((resolve) => { complete = resolve; });
    h.controller.recordCapturedEvent = async () => {};
    const recognized = h.controller.handleSignSegment({ kind: "sign", eventId: "sign", mediaPath: "", features: [[1]], quality: 1 });
    h.change(2, 0, "Earlier. ");
    complete({ candidates: [{ rag: "memory", confidence: 1, similarity: 1 }], requiresConfirmation: false, modelId: "test", quality: 1 });
    await recognized;
    expect(h.text()).toBe("{<Earlier. A thought ^memory ");
    expect(h.metrics.some((metric) => metric.kind === "sign" && metric.outcome === "automatic")).toBe(true);
  });

  test("canceling teaching during model inference cannot restart the lesson", async () => {
    const h = editorHarness();
    h.controller.child = {};
    h.controller.session = { sessionId: "session" };
    await h.controller.perform("teach", "memory");
    let complete!: (embedding: number[]) => void;
    h.controller.provider = { manifest: { modelId: "test" }, embed: () => new Promise((resolve) => { complete = resolve; }) };
    const recorded = h.controller.handleTeachingTake({ kind: "teaching", rag: "memory", take: 1, quality: 1, eventId: "take" }, {});
    await h.controller.perform("cancel-teaching");
    complete([1, 0]);
    await recorded;
    expect(h.controller.state().teaching).toBeUndefined();
    expect(h.commands.at(-1)).toEqual({ command: "cancel-teaching" });
    expect(h.controller.profiles).toEqual([]);
  });

  test("Stop during asynchronous helper preparation cannot start capture afterward", async () => {
    const h = editorHarness();
    h.controller.archive = async () => ({});
    let finish!: (path: string) => void;
    h.controller.helperExecutable = () => new Promise((resolve) => { finish = resolve; });
    const starting = h.controller.start("external");
    await new Promise((resolve) => setTimeout(resolve, 0));
    h.controller.stop();
    finish("/unused-helper");
    await starting;
    expect(h.controller.child).toBeNull();
    expect(h.controller.state().phase).toBe("stopped");
    expect(h.text()).toBe("{<");
  });

  test("focusing the sidecar does not lose the writing destination before input starts", async () => {
    const h = editorHarness();
    h.api.window.activeTextEditor = undefined;
    expect(await h.controller.pinTarget()).toMatchObject({ uri: h.document.uri.toString(), offset: 2 });
  });

  test("a rejected editor transaction records failed delivery and retains the transcript in the existing archive", async () => {
    const h = editorHarness("{<", "native");
    h.api.workspace.applyEdit = async () => { throw new Error("version changed"); };
    const archived: any[] = [];
    h.controller.archiveEvent = (kind: string, fields: unknown) => archived.push({ kind, fields });
    await h.controller.applySpeech({ segment: 1, text: "Recoverable words", final: true });
    expect(h.text()).toBe("{<");
    expect(h.metrics).toContainEqual({ kind: "speech", outcome: "failed" });
    expect(archived[0]).toMatchObject({ kind: "speech", fields: { text: "Recoverable words", applied: false } });
  });
});
