// Extension host entry (r3 §2.2, ADR-0010, amended by ADR-0013). Reaches the editor API only through
// `vscode` and the LSP client only through `vscode-languageclient/node` (§2.3 mock
// seam) — no vscode call runs at module top level; everything lives inside
// activate/deactivate and the functions they wire up.
import * as vscode from "vscode";
import { LanguageClient, TransportKind } from "vscode-languageclient/node";
import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { isAbsolute, join } from "node:path";

import { installSugar } from "./sugar.js";
import { buildVersionLens, selectVersionText, type VersionChoice } from "./version-lens.js";
import { CorpusContextResolver, corpusRelativePath, nearestCorpusRoot } from "./corpus-context.js";
import { analyzeAuthoringDocument, installAuthoring } from "./authoring.js";
import { prepareCanonicalDefinitionCards } from "./definition-repair.js";
import { DefinitionViewerController } from "./definition-viewer.js";
import { installReknownPackages, type ReknownRndFileSystemProvider } from "./rnd-provider.js";
import { installSaveCommits } from "./save-commits.js";
import { installDefinitionCardSaves } from "./definition-card-save.js";
import { installDefinitionOperations } from "./definition-operations.js";
import { installPinMigration } from "./pin-migration.js";
import { installInlineDiagnostics } from "./inline-diagnostics.js";
import { installActionRagHighlight } from "./action-rags.js";
import { installMultimodalInput, type MultimodalAction, type MultimodalInput } from "./multimodal-input.js";
import { installWritingMonitor, type WritingMonitor } from "./writing-monitor.js";

interface Position {
  line: number;
  character: number;
}

interface CardResult {
  handle: string;
  path: string;
  activeVersion: string | null;
  definitionText: string | null;
  frozen: boolean;
  driftKinds: string[];
  exactForm?: string;
  baseFamily?: string;
  familyPath?: string | null;
}

interface AuditEnvelope {
  ok?: boolean;
  schema?: string;
  receipts: { records: number; malformed: number; files: number } | null;
  informedUseRate: number | null;
  rawUses: { count: number; judged: number; backlog: unknown[] };
  findings: unknown[];
  errors?: { code: string; message: string }[];
}

/** D1. Frozen by ADR-0013. Order and scheme are part of the pin. */
export const RENOWN_DOCUMENT_SELECTOR: readonly { scheme: "file" | "reknown-rnd"; language: string }[] = [
  { scheme: "file", language: "markdown" },
  { scheme: "file", language: "plaintext" },
  { scheme: "file", language: "renown" },
  { scheme: "file", language: "typescript" },
  { scheme: "file", language: "typescriptreact" },
  { scheme: "file", language: "javascript" },
  { scheme: "file", language: "javascriptreact" },
  { scheme: "file", language: "python" },
  { scheme: "reknown-rnd", language: "renown" },
];

/** D2. Shape returned by reading `renown.*` at activation. */
export interface RenownSettings {
  /** "" → first workspace folder; relative → resolved against it; absolute → as-is. */
  readonly corpusRoot: string;
  /** false → completion items are delivered with `command` stripped. */
  readonly receiptsEnabled: boolean;
  /** false → grammar-v2 whole-line wrapping and coining are off; tiers 1-3 keep working. */
  readonly authoringEnabled: boolean;
  /** "" → RENOWN_LSP_SERVER_PATH → context.asAbsolutePath("dist/server.js"). */
  readonly serverPath: string;
  readonly saveCommitsEnabled: boolean;
  readonly saveCommitsIncludeAutoSaves: boolean;
  readonly saveCommitsMetadata: Readonly<Record<string, string>>;
  readonly saveCommitsValidators: readonly (readonly string[])[];
  readonly inlineDiagnosticsEnabled: boolean;
  readonly inlineDiagnosticsMaxLength: number;
}

/** D2. Pure and exported for test: no vscode calls, no filesystem calls. */
export function resolveServerModule(
  settings: Pick<RenownSettings, "serverPath">,
  env: Readonly<Record<string, string | undefined>>,
  bundled: string,
): string {
  if (settings.serverPath !== "") return settings.serverPath;
  const override = env["RENOWN_LSP_SERVER_PATH"];
  if (override !== undefined && override !== "") return override;
  return bundled;
}

/**
 * D2. Pure and exported for test. `exists` is injected so the resolver stays
 * filesystem-free; the caller passes `existsSync`.
 */
export function resolveCorpusRoot(
  settings: Pick<RenownSettings, "corpusRoot">,
  workspaceFolderFsPath: string | undefined,
  exists: (path: string) => boolean,
): { readonly root: string | null; readonly warning: string | null } {
  const configured = settings.corpusRoot;

  if (configured === "") {
    if (workspaceFolderFsPath === undefined) {
      return {
        root: null,
        warning: "Renown: no workspace folder is open. Open a folder or set renown.corpusRoot.",
      };
    }
    return { root: workspaceFolderFsPath, warning: null };
  }

  const candidate = isAbsolute(configured)
    ? configured
    : workspaceFolderFsPath !== undefined
      ? join(workspaceFolderFsPath, configured)
      : configured;

  if (exists(candidate)) {
    return { root: candidate, warning: null };
  }

  const warning = `Renown: renown.corpusRoot "${candidate}" is not an existing directory; falling back to the workspace folder.`;
  if (workspaceFolderFsPath === undefined) {
    return { root: null, warning };
  }
  return { root: workspaceFolderFsPath, warning };
}

let client: LanguageClient | undefined;
let activeMultimodalInput: MultimodalInput | null = null;
let activeWritingMonitor: WritingMonitor | null = null;
let statusBarItem: vscode.StatusBarItem | undefined;
let outputChannel: vscode.OutputChannel | undefined;
let corpusRoot: string | null = null;
let documentCorpusResolver: CorpusContextResolver | undefined;
let definitionViewer: DefinitionViewerController | undefined;
const documentLenses = new Map<string, VersionChoice>();

function isBunSpawnable(): boolean {
  try {
    const result = spawnSync("bun", ["--version"], { stdio: "ignore" });
    return result.status === 0;
  } catch {
    return false;
  }
}

function escapeHtml(input: string): string {
  return input
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function renderCardHtml(card: CardResult): string {
  const drift = card.driftKinds.length > 0 ? card.driftKinds.join(", ") : "none";
  return [
    "<!DOCTYPE html>",
    "<html>",
    "<body>",
    `<h2>${escapeHtml(card.handle)}</h2>`,
    card.baseFamily === undefined
      ? ""
      : `<p>Selected exact form: <strong>^${escapeHtml(card.exactForm ?? card.handle)}</strong> | Base family: <strong>${escapeHtml(card.baseFamily)}</strong></p>`,
    `<p>Version: ${escapeHtml(card.activeVersion ?? "unresolved")} | Frozen: ${card.frozen ? "yes" : "no"} | Drift: ${escapeHtml(drift)}</p>`,
    `<pre>${escapeHtml(card.definitionText ?? "No resolved sense definition.")}</pre>`,
    "</body>",
    "</html>",
  ].join("\n");
}

/** D2. Strip `command` from each item; every other field passes through untouched. */
function stripReceiptCommand(items: readonly vscode.CompletionItem[]): vscode.CompletionItem[] {
  return items.map((item): vscode.CompletionItem => {
    if (item.command === undefined) return item;
    const { command, ...rest } = item;
    return rest;
  });
}

async function showCard(): Promise<void> {
  if (client === undefined) {
    void vscode.window.showErrorMessage("Renown: the language server is not running");
    return;
  }
  const editor = vscode.window.activeTextEditor;
  if (editor === undefined) {
    void vscode.window.showInformationMessage("Renown: no active editor");
    return;
  }
  const uri = editor.document.uri.toString();
  const position: Position = editor.selection.active;
  const card = (await client.sendRequest("renown/card", { uri, position })) as CardResult | null;
  if (card === null) {
    void vscode.window.showInformationMessage("No entity card at cursor");
    return;
  }
  const cardCorpus = editor.document.uri.scheme === "file"
    ? (documentCorpusResolver?.resolve(editor.document.uri.fsPath) ?? corpusRoot)
    : corpusRoot;
  if (card.familyPath !== undefined && card.familyPath !== null && cardCorpus !== null) {
    const family = await vscode.workspace.openTextDocument(vscode.Uri.file(join(cardCorpus, card.familyPath)));
    await vscode.window.showTextDocument(family, { preview: true, viewColumn: vscode.ViewColumn.Beside });
  }
  const panel = vscode.window.createWebviewPanel("renownCard", `Renown: ${card.handle}`, vscode.ViewColumn.Beside);
  panel.webview.html = renderCardHtml(card);
}

async function refreshAudit(): Promise<void> {
  if (client === undefined || statusBarItem === undefined) {
    void vscode.window.showErrorMessage("Renown: the language server is not running");
    return;
  }
  try {
    const activeUri = vscode.window.activeTextEditor?.document.uri.toString();
    const audit = (await client.sendRequest("renown/audit", activeUri === undefined ? {} : { uri: activeUri })) as AuditEnvelope;
    if (typeof audit.informedUseRate === "number") {
      statusBarItem.text = `Renown: ${Math.round(audit.informedUseRate * 100)}% informed`;
    } else if (audit.informedUseRate === null) {
      statusBarItem.text = "Renown: no receipts";
    } else {
      // ok:false router-failure envelope: resolved, not thrown (r3 §1.1.6),
      // and carries no informedUseRate field at all.
      throw new Error("renown/audit resolved a failure envelope");
    }
    const records = audit.receipts?.records ?? 0;
    const rawUses = audit.rawUses?.count ?? 0;
    const findings = audit.findings?.length ?? 0;
    statusBarItem.tooltip = `receipts: ${records} | raw uses: ${rawUses} | findings: ${findings}`;
  } catch {
    statusBarItem.text = "Renown: audit unavailable";
    statusBarItem.tooltip = "the renown/audit request failed";
  }
  statusBarItem.show();
}

async function showAudit(): Promise<void> {
  if (client === undefined || outputChannel === undefined) {
    void vscode.window.showErrorMessage("Renown: the language server is not running");
    return;
  }
  const activeUri = vscode.window.activeTextEditor?.document.uri.toString();
  const audit = (await client.sendRequest("renown/audit", activeUri === undefined ? {} : { uri: activeUri })) as AuditEnvelope;
  outputChannel.appendLine(`schema: ${audit.schema ?? "unknown"}`);
  if (audit.ok === false) {
    outputChannel.appendLine("ok: false");
    for (const error of audit.errors ?? []) {
      outputChannel.appendLine(`${error.code}: ${error.message}`);
    }
  } else {
    const informed =
      typeof audit.informedUseRate === "number"
        ? `${Math.round(audit.informedUseRate * 100)}% (${audit.informedUseRate})`
        : "n/a";
    outputChannel.appendLine(`informed use rate: ${informed}`);
    outputChannel.appendLine(`receipts: ${audit.receipts?.records ?? 0}`);
    outputChannel.appendLine(`raw uses: ${audit.rawUses?.count ?? 0}`);
    outputChannel.appendLine(`findings: ${audit.findings.length}`);
    for (const finding of audit.findings) {
      outputChannel.appendLine(JSON.stringify(finding));
    }
  }
  outputChannel.show(true);
}

async function restartServer(): Promise<void> {
  if (client === undefined) {
    void vscode.window.showErrorMessage("Renown: the language server is not running");
    return;
  }
  await client.stop();
  await client.start();
}

function renderVersionLensHtml(label: string, lines: readonly string[]): string {
  return [
    "<!DOCTYPE html>",
    "<html>",
    "<body>",
    `<h2>Renown: version lens — ${escapeHtml(label)}</h2>`,
    "<pre>",
    ...lines.map((line) => escapeHtml(line)),
    "</pre>",
    "</body>",
    "</html>",
  ].join("\n");
}

/**
 * "An author wants to re-read a document as written, as it reads today, or
 * under any single version between." Reads receipts + card versions
 * (`version-lens.ts`) -- no buffer mutation, a read-only replay.
 */
function lspLens(choice: VersionChoice): unknown {
  if (choice.kind === "as-written") return { mode: "as-composed" };
  if (choice.kind === "current") return { mode: "latest" };
  if (choice.kind === "custom") return { mode: "custom", versions: choice.versions };
  return { mode: "custom", versions: {} };
}

async function selectDefinitionLens(showSummary: boolean): Promise<void> {
  const editor = vscode.window.activeTextEditor;
  if (editor === undefined) {
    void vscode.window.showInformationMessage("Renown: no active editor");
    return;
  }
  const selectedCorpus = documentCorpusResolver?.resolve(editor.document.uri.fsPath) ?? corpusRoot;
  if (selectedCorpus === null) {
    void vscode.window.showErrorMessage("Renown: no corpus root is resolved");
    return;
  }
  const picked = await vscode.window.showQuickPick(["As Composed", "Latest", "Custom…"], {
    placeHolder: "Renown: select the definition lens for this document",
  });
  if (picked === undefined) return;

  let choice: VersionChoice;
  if (picked === "As Composed") {
    choice = { kind: "as-written" };
  } else if (picked === "Latest") {
    choice = { kind: "current" };
  } else {
    const lens = buildVersionLens(selectedCorpus, editor.document.uri.fsPath, editor.document.getText(), process.env);
    if (!lens.ok) {
      void vscode.window.showErrorMessage(lens.message);
      return;
    }
    const handles = [...new Set(lens.occurrences.map((occurrence) => occurrence.handle))].sort();
    const handle = await vscode.window.showQuickPick(handles, { placeHolder: "Choose a rag to override" });
    if (handle === undefined) return;
    const occurrence = lens.occurrences.find((candidate) => candidate.handle === handle);
    if (occurrence === undefined) return;
    const versionLabel = await vscode.window.showQuickPick(occurrence.versions.map((version) => `def-v${String(version.n)}`), { placeHolder: `Version for ^${handle}` });
    if (versionLabel === undefined) return;
    const n = Number(versionLabel.slice("def-v".length));
    const prior = documentLenses.get(editor.document.uri.toString());
    const versions = prior?.kind === "custom" ? { ...prior.versions } : {};
    versions[handle] = n;
    choice = { kind: "custom", versions };
  }

  const uri = editor.document.uri.toString();
  documentLenses.set(uri, choice);
  void client?.sendNotification("renown/setLens", { uri, lens: lspLens(choice) });
  definitionViewer?.render();

  if (!showSummary) return;

  const lens = buildVersionLens(selectedCorpus, editor.document.uri.fsPath, editor.document.getText(), process.env);
  if (!lens.ok) {
    void vscode.window.showErrorMessage(lens.message);
    return;
  }
  const lines = lens.occurrences.map((occurrence) => {
    const selected = selectVersionText(occurrence, choice);
    const text = selected === null ? "(no version on record)" : `def-v${String(selected.n)}: ${selected.text}`;
    return `^${occurrence.handle} [${String(occurrence.startByte)}-${String(occurrence.endByte)}] — ${text}`;
  });
  const panel = vscode.window.createWebviewPanel("renownVersionLens", `Renown: Version Lens (${picked})`, vscode.ViewColumn.Beside);
  panel.webview.html = renderVersionLensHtml(picked, lines);
}

async function showVersionLens(): Promise<void> {
  await selectDefinitionLens(true);
}

export async function activate(context: vscode.ExtensionContext): Promise<{ client: LanguageClient } | undefined> {
  const config = vscode.workspace.getConfiguration("renown");
  const rawReceiptsEnabled = config.get<unknown>("receipts.enabled", true);
  const rawAuthoringEnabled = config.get<unknown>("authoring.enabled", true);
  const rawSaveCommitsEnabled = config.get<unknown>("saveCommits.enabled", true);
  const rawSaveCommitsIncludeAuto = config.get<unknown>("saveCommits.includeAutoSaves", false);
  const rawSaveMetadata = config.get<unknown>("saveCommits.metadata", {});
  const rawSaveValidators = config.get<unknown>("saveCommits.validators", []);
  const rawInlineDiagnosticsEnabled = config.get<unknown>("inlineDiagnostics.enabled", true);
  const rawInlineDiagnosticsMaxLength = config.get<unknown>("inlineDiagnostics.maxLength", 120);
  const settings: RenownSettings = {
    corpusRoot: config.get<string>("corpusRoot", ""),
    receiptsEnabled: typeof rawReceiptsEnabled === "boolean" ? rawReceiptsEnabled : true,
    authoringEnabled: typeof rawAuthoringEnabled === "boolean" ? rawAuthoringEnabled : true,
    serverPath: config.get<string>("serverPath", ""),
    saveCommitsEnabled: typeof rawSaveCommitsEnabled === "boolean" ? rawSaveCommitsEnabled : true,
    saveCommitsIncludeAutoSaves: typeof rawSaveCommitsIncludeAuto === "boolean" ? rawSaveCommitsIncludeAuto : false,
    saveCommitsMetadata: typeof rawSaveMetadata === "object" && rawSaveMetadata !== null && !Array.isArray(rawSaveMetadata)
      ? Object.fromEntries(Object.entries(rawSaveMetadata).filter((entry): entry is [string, string] => typeof entry[1] === "string"))
      : {},
    saveCommitsValidators: Array.isArray(rawSaveValidators)
      ? rawSaveValidators.filter((validator): validator is string[] => Array.isArray(validator) && validator.every((argument) => typeof argument === "string"))
      : [],
    inlineDiagnosticsEnabled: typeof rawInlineDiagnosticsEnabled === "boolean" ? rawInlineDiagnosticsEnabled : true,
    inlineDiagnosticsMaxLength: typeof rawInlineDiagnosticsMaxLength === "number"
      ? Math.max(40, Math.min(240, Math.trunc(rawInlineDiagnosticsMaxLength)))
      : 120,
  };

  const workspaceFolderFsPath = vscode.workspace.workspaceFolders?.[0]?.uri.fsPath;
  const { root, warning: corpusWarning } = resolveCorpusRoot(
    { corpusRoot: settings.corpusRoot },
    workspaceFolderFsPath,
    existsSync,
  );
  if (corpusWarning !== null) void vscode.window.showWarningMessage(corpusWarning);
  if (root === null) return undefined;
  corpusRoot = root;

  // D4. An empty registry is otherwise indistinguishable from a working one:
  // completion is empty, hover null, every occurrence RN006, with no indication why.
  const activeDocument = vscode.window.activeTextEditor?.document;
  const activeLanguage = activeDocument?.languageId;
  const activeCorpus = settings.corpusRoot === "" && activeDocument?.uri.scheme === "file"
    ? nearestCorpusRoot(activeDocument.uri.fsPath)
    : null;
  const hasRegistry = existsSync(join(root, "renown-registry.json")) || activeCorpus !== null;
  // Host-language activation is required for an explicitly configured corpus,
  // but an ordinary code/Markdown workspace must not gain a Renown process or
  // warning merely because the extension is installed. Native Renown remains loud.
  const activeIsNativeRenown = activeLanguage === "renown" || activeDocument?.uri.scheme === "reknown-rnd";
  if (!hasRegistry && settings.corpusRoot === "" && !activeIsNativeRenown) return undefined;
  if (!hasRegistry) {
    void vscode.window.showWarningMessage(
      `Renown: no renown-registry.json found under "${root}". Point renown.corpusRoot at an indexed corpus.`,
    );
  }

  const serverModule = resolveServerModule(
    { serverPath: settings.serverPath },
    process.env,
    context.asAbsolutePath("dist/server.js"),
  );
  const runtime = isBunSpawnable() ? "bun" : undefined;

  const nodeModule: { module: string; transport: number; runtime?: string } = {
    module: serverModule,
    transport: TransportKind.stdio,
  };
  if (runtime !== undefined) nodeModule.runtime = runtime;

  async function provideCompletionItem(
    document: vscode.TextDocument,
    position: vscode.Position,
    completionContext: vscode.CompletionContext,
    token: vscode.CancellationToken,
    next: (
      document: vscode.TextDocument,
      position: vscode.Position,
      context: vscode.CompletionContext,
      token: vscode.CancellationToken,
    ) => vscode.ProviderResult<vscode.CompletionItem[] | vscode.CompletionList>,
  ): Promise<vscode.CompletionItem[] | vscode.CompletionList | null | undefined> {
    const result = await next(document, position, completionContext, token);
    if (settings.receiptsEnabled || result === null || result === undefined) return result;
    if (Array.isArray(result)) return stripReceiptCommand(result);
    return { ...result, items: stripReceiptCommand(result.items) };
  }

  const serverOptions = { run: { ...nodeModule }, debug: { ...nodeModule } };
  const clientOptions = {
    documentSelector: [...RENOWN_DOCUMENT_SELECTOR],
    workspaceFolder: { uri: vscode.Uri.file(root), name: "renown", index: 0 },
    initializationOptions: {
      protocolVersion: 2,
      workspaceRoots: (vscode.workspace.workspaceFolders ?? []).map((folder) => folder.uri.toString()),
      configuredRoot: settings.corpusRoot === "" ? null : vscode.Uri.file(root).toString(),
      projections: [],
    },
    middleware: { provideCompletionItem },
  };

  client = new LanguageClient("renown", "Renown", serverOptions, clientOptions);
  await client.start();

  statusBarItem = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Right);
  context.subscriptions.push(statusBarItem);

  outputChannel = vscode.window.createOutputChannel("Renown");
  context.subscriptions.push(outputChannel);

  const corpusResolver = new CorpusContextResolver(settings.corpusRoot === "" ? null : root);
  documentCorpusResolver = corpusResolver;
  let rndProvider: ReknownRndFileSystemProvider | null = null;
  const corpusChanged = (changedRoot: string): void => {
    void client?.sendNotification("renown/reload", { corpusRoot: changedRoot });
    definitionViewer?.notifyCorpusChanged(changedRoot);
    rndProvider?.refreshCorpus(changedRoot);
  };
  const writingMonitor = installWritingMonitor(context, vscode, (state) => definitionViewer?.updateMonitorState(state));
  activeWritingMonitor = writingMonitor;
  const multimodalInput = installMultimodalInput(context, {
    corpusForDocument: (document) => document.uri.scheme === "file"
      ? (corpusResolver.resolve(document.uri.fsPath) ?? corpusRoot)
      : corpusRoot,
    onStateChanged: (state) => definitionViewer?.updateMultimodalState(state),
    onMetric: (uri, metric) => writingMonitor?.metric(uri, metric),
    onSessionStarted: async (document, mode) => {
      try { await writingMonitor?.start(document, mode === "external" ? "fluid-voice" : "renown"); }
      catch { void vscode.window.showWarningMessage("Renown input started, but its local writing monitor could not start."); }
    },
  });
  activeMultimodalInput = multimodalInput;
  definitionViewer = new DefinitionViewerController({
    corpusFor: (document) => corpusResolver.resolve(document.uri.fsPath),
    lensFor: (uri) => documentLenses.get(uri) ?? { kind: "as-written" },
    corpusChanged,
    ...(multimodalInput === null ? {} : {
      multimodalAction: (action: MultimodalAction, rag?: string) => multimodalInput.perform(action, rag),
      multimodalState: () => multimodalInput.state(),
    }),
    ...(writingMonitor === null ? {} : {
      monitorAction: (action) => writingMonitor.perform(action),
      monitorState: () => writingMonitor.state(),
      onRender: (uri, durationMs) => writingMonitor.rendered(uri, durationMs),
    }),
    outlineFor: (document) => {
      const path = document.uri.scheme === "reknown-rnd" ? document.uri.path : null;
      if (path === null || rndProvider === null) return null;
      const snapshot = rndProvider.snapshotFor(path);
      if (snapshot === null) return null;
      if (snapshot.kind === "legacy") return {
        title: snapshot.title,
        path,
        status: "migration required · read only",
        readonly: true,
        sequences: snapshot.members.map((member) => ({ sequenceId: member.sequenceId, excerpt: member.source.replace(/\s+/g, " ").replace(/[{}<>]/g, "").trim().slice(0, 100), sourcePath: null, pinnedBlob: "legacy", updateState: "detached" as const })),
      };
      return {
        title: snapshot.manifest.title,
        path: corpusRelativePath(snapshot.corpusRoot, path) ?? path,
        status: rndProvider.hasConflict(path) ? "external change · compare/reload required" : document.isDirty ? "unsaved editor changes" : vscode.workspace.isTrusted ? "pinned · saved" : "read only · untrusted workspace",
        readonly: !vscode.workspace.isTrusted,
        sequences: snapshot.members.map((member) => ({
          sequenceId: member.sequenceId,
          excerpt: member.pinnedSource.replace(/\s+/g, " ").replace(/[{}<>]/g, "").trim().slice(0, 100),
          sourcePath: member.currentPath,
          pinnedBlob: member.pinnedBlob,
          updateState: member.looseState,
        })),
      };
    },
  });
  definitionViewer.install(context);
  const saveCommitManager = installSaveCommits(context, {
    enabled: settings.saveCommitsEnabled && vscode.workspace.isTrusted !== false,
    includeAutoSaves: settings.saveCommitsIncludeAutoSaves,
    metadata: settings.saveCommitsMetadata,
    validators: settings.saveCommitsValidators,
  }, (document) => corpusResolver.resolve(document.uri.fsPath), (repositoryRoot) => rndProvider?.refreshRepository(repositoryRoot));
  if (vscode.workspace.isTrusted !== false) {
    installDefinitionCardSaves(context, (document) => corpusResolver.resolve(document.uri.fsPath), corpusChanged);
    installDefinitionOperations(context, () => {
      const document = vscode.window.activeTextEditor?.document;
      return document === undefined ? corpusRoot : corpusResolver.resolve(document.uri.fsPath);
    }, corpusChanged);
    installPinMigration(context, (document) => corpusResolver.resolve(document.uri.fsPath), corpusChanged);
  }
  rndProvider = installReknownPackages(context, {
    registerProjection: (projection) => {
      void client?.sendNotification("renown/registerProjection", projection);
    },
    preparePublish: (packageRoot, text) => {
      const rootForDocument = corpusResolver.resolve(packageRoot);
      if (rootForDocument === null) return { ok: false, message: "Renown: this document is outside an active corpus." };
      const analysis = analyzeAuthoringDocument(rootForDocument, packageRoot, text, process.env);
      if (!analysis.ok) return analysis;
      const missing = analysis.obligations.filter((obligation) => obligation.state.kind === "missing-card");
      if (missing.length === 0) return { ok: true, supplementalWrites: [] };
      const prepared = prepareCanonicalDefinitionCards(rootForDocument, missing.map((obligation) => ({ handle: obligation.handle })));
      return prepared.ok ? { ok: true, supplementalWrites: prepared.writes } : { ok: false, message: prepared.message };
    },
    onSaved: (packageRoot, result) => {
      if (result.supplementalPaths.length > 0) corpusChanged(result.snapshot.corpusRoot);
      saveCommitManager.capturePackage(packageRoot, result);
    },
  });

  context.subscriptions.push(vscode.commands.registerCommand("renown.showCard", showCard));
  context.subscriptions.push(vscode.commands.registerCommand("renown.refreshAudit", refreshAudit));
  context.subscriptions.push(vscode.commands.registerCommand("renown.showAudit", showAudit));
  context.subscriptions.push(vscode.commands.registerCommand("renown.restartServer", restartServer));
  context.subscriptions.push(vscode.commands.registerCommand("renown.showVersionLens", showVersionLens));
  context.subscriptions.push(vscode.commands.registerCommand("renown.selectDefinitionLens", () => selectDefinitionLens(false)));
  context.subscriptions.push(vscode.commands.registerCommand("renown.showDefinitionViewer", () => definitionViewer?.reveal()));
  context.subscriptions.push(vscode.commands.registerCommand("renown.showResolutionPanel", () => definitionViewer?.reveal()));
  if (multimodalInput !== null) {
    context.subscriptions.push(vscode.commands.registerCommand("renown.multimodal.start", async () => {
      const source = await vscode.window.showQuickPick([
        { label: "Fluid Voice + Renown signs", action: "start-external" as const },
        { label: "Renown voice + signs", action: "start" as const },
      ], { placeHolder: "Which tool is handling your dictation?" });
      if (source !== undefined) await multimodalInput.perform(source.action);
    }));
    context.subscriptions.push(vscode.commands.registerCommand("renown.multimodal.stop", () => multimodalInput.perform("stop")));
    context.subscriptions.push(vscode.commands.registerCommand("renown.multimodal.teach", (rag?: string) => multimodalInput.perform("teach", rag)));
    context.subscriptions.push(vscode.commands.registerCommand("renown.multimodal.calibrateNumbers", () => multimodalInput.perform("calibrate-numbers")));
    context.subscriptions.push(vscode.commands.registerCommand("renown.multimodal.installModel", () => multimodalInput.perform("install-model")));
    context.subscriptions.push(vscode.commands.registerCommand("renown.multimodal.trainModel", () => multimodalInput.perform("train-model")));
    context.subscriptions.push(vscode.commands.registerCommand("renown.multimodal.exportArchive", () => multimodalInput.perform("export-archive")));
    context.subscriptions.push(vscode.commands.registerCommand("renown.multimodal.backupArchive", () => multimodalInput.perform("backup-archive")));
    context.subscriptions.push(vscode.commands.registerCommand("renown.multimodal.moveArchive", () => multimodalInput.perform("move-archive")));
    context.subscriptions.push(vscode.commands.registerCommand("renown.multimodal.purgeArchive", () => multimodalInput.perform("purge-archive")));
  }

  // Write-time typing sugar for .rn documents (ADR-0014 grammar v2). Leaves
  // canonical renown in the buffer; registers no command or setting of its
  // own -- the resolution panel and version lens commands below are
  // registered here, not inside sugar.ts, so sugar.ts stays a pure decision
  // module plus the keystroke/save wiring only.
  installSugar(context, {
    getCorpusRoot: () => {
      const document = vscode.window.activeTextEditor?.document;
      return document?.uri.scheme === "file"
        ? (corpusResolver.resolve(document.uri.fsPath) ?? corpusRoot)
        : corpusRoot;
    },
    isAuthoringEnabled: () => settings.authoringEnabled,
  });

  installAuthoring(context, {
    enabled: () => settings.authoringEnabled && vscode.workspace.isTrusted !== false,
    corpusForDocument: (document) => corpusResolver.resolve(document.uri.fsPath),
    corpusChanged,
  });

  installInlineDiagnostics(context, () => {
    const current = vscode.workspace.getConfiguration("renown");
    const enabled = current.get<unknown>("inlineDiagnostics.enabled", settings.inlineDiagnosticsEnabled);
    const maxLength = current.get<unknown>("inlineDiagnostics.maxLength", settings.inlineDiagnosticsMaxLength);
    return {
      enabled: typeof enabled === "boolean" ? enabled : settings.inlineDiagnosticsEnabled,
      maxLength: typeof maxLength === "number" ? maxLength : settings.inlineDiagnosticsMaxLength,
    };
  });
  installActionRagHighlight(context);

  client.onNotification("renown/receipt", () => {
    void refreshAudit();
  });

  void refreshAudit();

  return { client };
}

export async function deactivate(): Promise<void> {
  await activeMultimodalInput?.shutdown();
  await activeWritingMonitor?.shutdown();
  activeWritingMonitor = null;
  activeMultimodalInput = null;
  if (client !== undefined) await client.stop();
  documentCorpusResolver = undefined;
}
