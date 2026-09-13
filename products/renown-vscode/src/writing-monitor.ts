import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import type * as vscode from "vscode";
import { FRICTION_KINDS, WritingSession, WritingSessionStore, recordTiming, type FrictionKind, type WritingInputSource, type WritingMetric, type WritingSnapshot } from "./writing-session.js";

export type WritingMonitorAction = "start" | "stop" | "friction" | "report";
export interface WritingMonitorState { readonly active: boolean; readonly message: string }

export class WritingMonitor implements vscode.Disposable {
  private session: WritingSession | null = null;
  private target: string | null = null;
  private lastDocument: vscode.TextDocument | undefined;
  private lastReport: string | null = null;
  private timer: ReturnType<typeof setInterval> | null = null;
  private lastTick = 0;
  private persistenceError = false;
  private starting: Promise<void> | null = null;
  private startEpoch = 0;
  private readonly store: WritingSessionStore;
  private readonly status: vscode.StatusBarItem;
  private readonly disposables: vscode.Disposable[] = [];

  constructor(private readonly context: vscode.ExtensionContext, private readonly api: typeof vscode,
    private readonly changed: (state: WritingMonitorState) => void) {
    this.store = new WritingSessionStore(join(context.globalStorageUri.fsPath, "writing-sessions-v1"));
    this.lastDocument = api.window.activeTextEditor?.document;
    this.status = api.window.createStatusBarItem(api.StatusBarAlignment.Right, 89);
    this.status.name = "Renown writing monitor";
    this.status.command = "renown.showDefinitionViewer";
    this.disposables.push(this.status, api.workspace.onDidChangeTextDocument((event) => {
      if (event.document.uri.toString() !== this.target) return;
      this.session?.changed(event.contentChanges, event.reason);
    }));
    if (api.workspace.onDidCloseTextDocument) this.disposables.push(api.workspace.onDidCloseTextDocument((document) => {
      if (document.uri.toString() === this.target) void this.stop("document-closed");
    }));
    if (api.window.onDidChangeActiveTextEditor) this.disposables.push(api.window.onDidChangeActiveTextEditor((editor) => {
      if (editor !== undefined && ["renown", "markdown", "plaintext"].includes(editor.document.languageId)) this.lastDocument = editor.document;
    }));
    context.subscriptions.push(this);
  }

  state(): WritingMonitorState {
    const value = this.session?.value;
    return {
      active: value !== undefined,
      message: this.persistenceError ? "Writing monitor could not save. Stop and restart monitoring to retry."
        : value === undefined ? "Local writing monitor is off."
        : `Monitoring ${value.inputSource === "fluid-voice" ? "Fluid Voice + signs" : value.inputSource === "renown" ? "Renown input" : "this document"} · ${value.editorChanges} edits · ${Object.values(value.friction).reduce((a, b) => a + b, 0)} interruptions marked`,
    };
  }

  private publish(): void {
    const state = this.state();
    this.status.text = this.persistenceError ? "$(warning) Writing monitor" : "$(pulse) Writing monitor";
    this.status.tooltip = state.message;
    if (state.active || this.persistenceError) this.status.show(); else this.status.hide();
    this.changed(state);
  }

  start(document = this.api.window.activeTextEditor?.document ?? this.lastDocument, source: WritingInputSource = "editor"): Promise<void> {
    if (this.starting !== null) return this.starting;
    this.starting = this.startSession(document, source).finally(() => { this.starting = null; });
    return this.starting;
  }

  private async startSession(document: vscode.TextDocument | undefined, source: WritingInputSource): Promise<void> {
    if (this.api.workspace.isTrusted === false) { void this.api.window.showErrorMessage("Trust this workspace before starting the writing monitor."); return; }
    if (document === undefined || !["renown", "markdown", "plaintext"].includes(document.languageId)) {
      void this.api.window.showInformationMessage("Open your writing document before starting the monitor."); return;
    }
    if (this.target === document.uri.toString() && this.session?.value.inputSource === source) return;
    await this.stop();
    const epoch = this.startEpoch;
    const artifacts = ["dist/extension.js", "dist/server.js", "media/renown-multimodal.swift", "media/signrep-worker.py"];
    const bytes = await Promise.all(artifacts.map((path) => readFile(this.context.asAbsolutePath(path))));
    if (epoch !== this.startEpoch || !this.api.workspace.isTrusted || document.isClosed) return;
    const digest = createHash("sha256");
    for (let i = 0; i < artifacts.length; i++) digest.update(artifacts[i]!).update(bytes[i]!);
    const build = digest.digest("hex");
    this.session = new WritingSession(build, document.getText().length, Date.now(), source);
    this.target = document.uri.toString();
    this.persistenceError = false;
    this.lastTick = performance.now();
    this.timer = setInterval(() => this.tick(), 2_000);
    this.timer.unref();
    this.persist();
    this.publish();
  }

  metric(uri: string, metric: WritingMetric): void { if (uri === this.target) this.session?.metric(metric); }
  rendered(uri: string, durationMs: number): void {
    if (uri === this.target && this.session !== null) recordTiming(this.session.value.renderLatency, durationMs);
  }

  private tick(): void {
    const session = this.session;
    if (session === null) return;
    const now = performance.now();
    const elapsed = Math.max(0, now - this.lastTick);
    this.lastTick = now;
    recordTiming(session.value.eventLoopDelay, Math.max(0, elapsed - 2_000));
    if (this.api.window.state.focused && this.api.window.activeTextEditor?.document.uri.toString() === this.target) session.value.focusedMs += elapsed;
    this.persist();
    this.publish();
  }

  private persist(snapshot = this.session?.snapshot()): void {
    if (snapshot === undefined || this.persistenceError) return;
    this.lastReport = join(this.store.directory, `${snapshot.sessionId}.rn`);
    void this.store.save(snapshot).catch(() => {
      if (!this.persistenceError) void this.api.window.showWarningMessage("Renown could not save the local writing report. Your writing is unaffected; monitoring will retry after Stop and Start.");
      this.persistenceError = true;
      this.publish();
    });
  }

  async stop(reason: Exclude<WritingSnapshot["status"], "active"> = "stopped"): Promise<void> {
    this.startEpoch++;
    if (this.timer !== null) clearInterval(this.timer);
    this.timer = null;
    if (this.session !== null) this.persist(this.session.stop(reason));
    this.session = null;
    this.target = null;
    await this.store.flush().catch(() => { this.persistenceError = true; });
    this.publish();
  }

  async perform(action: WritingMonitorAction): Promise<void> {
    if (action === "start") await this.start();
    else if (action === "stop") await this.stop();
    else if (action === "report") {
      this.persist();
      try { await this.store.flush(); } catch { return; }
      if (this.lastReport === null) { void this.api.window.showInformationMessage("Start a writing session to collect a report."); return; }
      const document = await this.api.workspace.openTextDocument(this.api.Uri.file(this.lastReport));
      await this.api.window.showTextDocument(document, { preview: true, preserveFocus: true, viewColumn: this.api.ViewColumn.Beside });
    } else if (action === "friction" && this.session !== null) {
      const session = this.session;
      const descriptions: Record<FrictionKind, string> = { words: "Wrong words", punctuation: "Punctuation or unwanted symbols", delay: "Slow response", "lost-text": "Missing or overwritten text", annotations: "Could not add meaning with a rag or sign", other: "Another interruption" };
      const chosen = await this.api.window.showQuickPick(FRICTION_KINDS.map((kind) => ({ label: descriptions[kind], frictionKind: kind })), { placeHolder: "What interrupted your writing?" });
      if (chosen !== undefined && this.session === session) { session.friction(chosen.frictionKind); this.persist(); this.publish(); }
    }
  }

  async shutdown(): Promise<void> { await this.starting; await this.stop("extension-stopped"); }
  dispose(): void { void this.shutdown().finally(() => { for (const item of this.disposables.splice(0)) item.dispose(); }); }
}

export function installWritingMonitor(context: vscode.ExtensionContext, api: typeof vscode, changed: (state: WritingMonitorState) => void): WritingMonitor | null {
  if (context.globalStorageUri === undefined || typeof api.window.showQuickPick !== "function" || typeof api.workspace.onDidChangeTextDocument !== "function") return null;
  return new WritingMonitor(context, api, changed);
}
