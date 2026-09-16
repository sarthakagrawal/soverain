import { spawnSync } from "node:child_process";

import { basename, dirname, extname, isAbsolute, join, relative, sep } from "node:path";

import type * as vscode from "vscode";

import { checkDeclarations, loadRegistryEnvironment } from "../../../packages/renown-index/src/registry.ts";

import { RND_SEQUENCE_INDEX_FILE, parseRndManifest, parseSequenceIndex, recordLooseHead, type ReknownSaveResult } from "./rnd-package.js";

import { type SaveCommitSettings, SaveCommitQueue } from "@soverain/renown-authoring";

export { SAVE_META_SCHEMA } from "@soverain/renown-authoring";

export { SAVE_SUMMARY_VERSION } from "@soverain/renown-authoring";

export type { SaveCommitSettings } from "@soverain/renown-authoring";

export type { SaveBatchRecord } from "@soverain/renown-authoring";

export type { SaveQueueItem } from "@soverain/renown-authoring";

export type { SaveCommitResult } from "@soverain/renown-authoring";

export { computeSaveBatchId } from "@soverain/renown-authoring";

export { structuralSaveSummary } from "@soverain/renown-authoring";

export { commitSaveQueueItem } from "@soverain/renown-authoring";

export type { DirectSaveCommitRequest } from "@soverain/renown-authoring";

export { commitDirectDocumentSave } from "@soverain/renown-authoring";

function vscodeApi(): typeof import("vscode") {
  return require("vscode") as typeof import("vscode");
}

export function installSaveCommits(
  context: vscode.ExtensionContext,
  settings: SaveCommitSettings,
  corpusFor: (document: vscode.TextDocument) => string | null,
  repositoryChanged: (repositoryRoot: string) => void = () => undefined,
): SaveCommitManager {
  const api = vscodeApi();
  const manager = new SaveCommitManager(settings, corpusFor, repositoryChanged);
  manager.install(context);
  context.subscriptions.push(api.commands.registerCommand("renown.retrySaveCommits", () => {
    const results = manager.retry();
    const failures = results.filter((result) => !result.ok).length;
    void api.window.showInformationMessage(`Renown: retried ${String(results.length)} save commit(s); ${String(failures)} remain queued.`);
  }));
  return manager;
}

function repoRoot(corpusRoot: string): string | null { return gitValue(corpusRoot, ["rev-parse", "--show-toplevel"]); }

function gitValue(root: string, args: readonly string[]): string | null {
  const result = git(root, args);
  return result.status === 0 ? text(result) : null;
}

function git(root: string, args: readonly string[], environment: Readonly<Record<string, string>> = {}): ReturnType<typeof spawnSync> {
  return spawnSync("git", ["-C", root, ...args], { encoding: "utf8", env: { ...process.env, ...environment } });
}

function text(result: ReturnType<typeof spawnSync>, stream: "stdout" | "stderr" = "stdout"): string {
  return String(result[stream] ?? "").trim();
}

function isDefinitionCard(corpusRoot: string, absolutePath: string): boolean {
  const environment = loadRegistryEnvironment(corpusRoot, process.env);
  if (!environment.ok) return false;
  const rel = relative(corpusRoot, absolutePath).split(sep).join("/");
  return [...environment.environment.entities.values()].some((entity) => entity.card === rel)
    || [...environment.environment.propositions.values()].some((proposition) => proposition.card === rel);
}

// VS Code's public TextDocumentSaveReason.Manual enum value; keeping this
// host-neutral lets the deterministic queue be exercised without loading the
// extension-host-only `vscode` module.
const MANUAL_SAVE_REASON = 1;

export class SaveCommitManager extends SaveCommitQueue {
  readonly #saveReasons = new Map<string, number>();
  readonly #packageReasons = new Map<string, number>();
  readonly #disposables: vscode.Disposable[] = [];
  constructor(settings: SaveCommitSettings, private readonly corpusFor: (document: vscode.TextDocument) => string | null, repositoryChanged: (root: string) => void = () => undefined) {
    super(settings, repositoryChanged, message => { void vscodeApi().window.showWarningMessage(message); });
  }
  install(context: vscode.ExtensionContext): void {
    const api = vscodeApi();
    const workspace = api.workspace as unknown as Record<string, unknown>;
    if (typeof workspace["onWillSaveTextDocument"] === "function") this.#disposables.push(api.workspace.onWillSaveTextDocument((event) => {
      this.#saveReasons.set(event.document.uri.toString(), event.reason);
      if (event.document.uri.scheme === "reknown-rnd") this.#packageReasons.set(event.document.uri.path, event.reason);
    }));
    if (typeof workspace["onDidSaveTextDocument"] === "function") this.#disposables.push(api.workspace.onDidSaveTextDocument((document) => this.captureDocument(document)));
    for (const folder of api.workspace.workspaceFolders ?? []) {
      const root = repoRoot(folder.uri.fsPath);
      if (root !== null) this.trackRepository(root);
    }
    context.subscriptions.push(this, ...this.#disposables);
  }
  private captureDocument(document: vscode.TextDocument): void {
    if (!this.settings.enabled || document.uri.scheme !== "file" || document.languageId !== "renown") return;
    const reason = this.#saveReasons.get(document.uri.toString());
    this.#saveReasons.delete(document.uri.toString());
    const manual = reason === MANUAL_SAVE_REASON;
    if (!manual && !this.settings.includeAutoSaves) return;
    const corpusRoot = this.corpusFor(document);
    if (corpusRoot === null) return;
    if (isDefinitionCard(corpusRoot, document.uri.fsPath)) return;
    const recorded = recordLooseHead(document.uri.fsPath);
    if (!recorded.ok) { void vscodeApi().window.showErrorMessage(recorded.message); return; }
    if (recorded.value.changed) {
      const repositoryRoot = repoRoot(corpusRoot);
      if (repositoryRoot !== null) this.repositoryChanged(repositoryRoot);
    }
    const attachments = recorded.value.changed ? [join(corpusRoot, RND_SEQUENCE_INDEX_FILE)] : [];
    this.captureFile(corpusRoot, document.uri.fsPath, Buffer.from(document.getText(), "utf8"), manual ? "manual" : "auto", attachments);
  }
  override capturePackage(root: string, result: ReknownSaveResult): void {
    const reason = this.#packageReasons.get(root);
    this.#packageReasons.delete(root);
    super.capturePackage(root, result, reason === MANUAL_SAVE_REASON);
  }
  override dispose(): void {
    super.dispose();
    for (const disposable of this.#disposables) disposable.dispose();
  }
}
