import {
  DARKSIGHT_PROTOCOL_VERSION,
  diagnosticViewModel,
  documentViewModel,
  groupDocuments,
  initialWorkspaceState,
  overviewModel,
  workspaceTransition,
} from "./workspace.js";
import {
  applyTextEdits,
  codeActionsViewModel,
  completionViewModel,
  definitionViewModel,
  hoverViewModel,
  inlayHintsViewModel,
  offsetAt,
  positionAt,
} from "./editor-language.js";
import { reconciliationOptions, reconciliationViewModel } from "./rnd-reconciliation.js";
import { comparisonViewModel, previewViewModel, updatesViewModel } from "./rnd-workbench.js";
import { auditViewModel, restartViewModel } from "./audit.js";
import { composeRequest, migrationViewModel } from "./rnd-compose.js";
import { settingsUpdateValues, settingsViewModel, visibleDiagnostics } from "./settings.js";

const vscode = typeof acquireVsCodeApi === "function" ? acquireVsCodeApi() : null;
const tauriInvoke = globalThis.__TAURI__?.core?.invoke ?? null;
const testBridge = globalThis.__DARKSIGHT_TEST_BRIDGE__ ?? null;
const pending = new Map();
let sequence = 0;
let capabilities = [];
let selectedCapability = null;
let state = initialWorkspaceState();
let diagnosticTimer = null;
let pendingMigration = null;
let settings = { corpusRoot: "", receiptsEnabled: true, serverPath: "", inlineDiagnosticsEnabled: true, inlineDiagnosticsMaxLength: 120 };
const THEME_KEY = "darksight.theme.v1";

const $ = (id) => document.getElementById(id);
const elements = {
  body: document.body,
  theme: $("theme-toggle"),
  corpus: $("corpus-path"), open: $("open-corpus"), refresh: $("refresh-corpus"), corpusIdentity: $("corpus-identity"),
  service: $("service-status"), compatibility: $("compatibility"), workspaceStatus: $("workspace-status"),
  tree: $("corpus-tree"), documentCount: $("document-count"),
  composeRnd: $("compose-rnd"), composeRndDialog: $("compose-rnd-dialog"), composeRndForm: $("compose-rnd-form"),
  composeRndMode: $("compose-rnd-mode"), composeRndPath: $("compose-rnd-path"), composeRndTitle: $("compose-rnd-document-title"),
  composeRndSourceField: $("compose-rnd-source-field"), composeRndSource: $("compose-rnd-source"),
  composeRndFilesField: $("compose-rnd-files-field"), composeRndFiles: $("compose-rnd-files"),
  composeRndConvertField: $("compose-rnd-convert-field"), composeRndConvertSource: $("compose-rnd-convert-source"),
  composeRndError: $("compose-rnd-error"), cancelComposeRnd: $("cancel-compose-rnd"),
  rndMigrationDialog: $("rnd-migration-dialog"), rndMigrationForm: $("rnd-migration-form"),
  rndMigrationDescription: $("rnd-migration-description"), rndMigrationEvidence: $("rnd-migration-evidence"),
  rndMigrationError: $("rnd-migration-error"), cancelRndMigration: $("cancel-rnd-migration"),
  runAudit: $("run-audit"), auditDialog: $("audit-dialog"), auditContent: $("audit-content"),
  auditSchema: $("audit-schema"), auditStatus: $("audit-status"), auditError: $("audit-error"),
  refreshAudit: $("refresh-audit"), closeAudit: $("close-audit"), restartLanguage: $("restart-language"),
  showSettings: $("show-settings"), settingsDialog: $("settings-dialog"), settingsForm: $("settings-form"),
  settingsCorpusRoot: $("settings-corpus-root"), settingsReceipts: $("settings-receipts"),
  settingsInlineDiagnostics: $("settings-inline-diagnostics"), settingsDiagnosticLength: $("settings-diagnostic-length"),
  settingsError: $("settings-error"), cancelSettings: $("cancel-settings"),
  stageKicker: $("stage-kicker"), stageTitle: $("stage-title"), stageDescription: $("stage-description"),
  overview: $("overview"), documentView: $("document-view"), documentKind: $("document-kind"), documentPath: $("document-path"),
  editor: $("document-editor"), documentState: $("document-state"), authoringNote: $("authoring-note"), save: $("save-document"), closeDocument: $("close-document"),
  languageBar: $("editor-language-bar"), complete: $("editor-complete"), hover: $("editor-hover"), definition: $("editor-definition"),
  inlays: $("editor-inlays"), actions: $("editor-actions"), assist: $("editor-assist"), assistTitle: $("editor-assist-title"),
  assistContent: $("editor-assist-content"), closeAssist: $("close-editor-assist"),
  rndActionBar: $("rnd-action-bar"), rndPreview: $("rnd-preview"), rndRevisions: $("rnd-revisions"), rndMigrate: $("rnd-migrate"),
  capabilityPanel: $("capability-panel"), showCapabilities: $("show-capabilities"), closeCapabilities: $("close-capabilities"),
  capabilityList: $("capability-list"), capabilityCount: $("capability-count"), capabilityTitle: $("capability-title"), capabilityDescription: $("capability-description"),
  input: $("request-input"), result: $("result"), execute: $("execute"),
  registry: $("registry-status"), rnCount: $("rn-count"), rndCount: $("rnd-count"), entityCount: $("entity-count"), issueCount: $("issue-count"),
  baseline: $("baseline"), receipt: $("receipt"), shared: $("shared-count"), debt: $("debt-count"), diagnostics: $("diagnostics"), log: $("event-log"),
  definitionRevision: $("definition-revision"), definitionRevisionForm: $("definition-revision-form"),
  definitionRevisionDescription: $("definition-revision-description"), definitionEditKind: $("definition-edit-kind"),
  definitionDriftFields: $("definition-drift-fields"), definitionDriftKind: $("definition-drift-kind"),
  definitionLikelihood: $("definition-likelihood"), definitionJudge: $("definition-judge"), definitionBasis: $("definition-basis"),
  definitionRevisionError: $("definition-revision-error"), cancelDefinitionRevision: $("cancel-definition-revision"),
  rndReconciliation: $("rnd-reconciliation"), rndReconciliationForm: $("rnd-reconciliation-form"),
  rndReconciliationDescription: $("rnd-reconciliation-description"), rndReconciliationContent: $("rnd-reconciliation-content"),
  rndReconciliationError: $("rnd-reconciliation-error"), cancelRndReconciliation: $("cancel-rnd-reconciliation"),
  publishRndReconciliation: $("publish-rnd-reconciliation"),
};

function storedTheme() {
  try {
    const value = localStorage.getItem(THEME_KEY);
    return value === "light" ? "light" : "dark";
  } catch {
    return "dark";
  }
}

function applyTheme(theme, persist = false) {
  const next = theme === "light" ? "light" : "dark";
  document.documentElement.dataset.theme = next;
  elements.theme.textContent = next === "dark" ? "light" : "dark";
  elements.theme.setAttribute("aria-pressed", String(next === "light"));
  elements.theme.setAttribute("aria-label", `Switch to ${next === "dark" ? "light" : "dark"} mode`);
  if (persist) {
    try { localStorage.setItem(THEME_KEY, next); } catch { /* A denied preference store must not disable the application. */ }
  }
}

applyTheme(storedTheme());

class DarksightRpcError extends Error {
  constructor(failure) {
    super(typeof failure?.message === "string" ? failure.message : "Darksight request failed.");
    this.name = "DarksightRpcError";
    this.code = typeof failure?.code === "number" ? failure.code : -32603;
    this.data = failure?.data;
  }
}

function errorText(error) {
  if (!(error instanceof Error)) return String(error);
  if (!(error instanceof DarksightRpcError) || typeof error.data !== "object" || error.data === null) return error.message;
  const details = [];
  if (typeof error.data.input === "string") details.push(`input: ${JSON.stringify(error.data.input)}`);
  if (typeof error.data.path === "string" && error.data.path !== error.data.input) details.push(`resolved: ${error.data.path}`);
  if (Array.isArray(error.data.allowedRoots)) details.push(`allowed: ${error.data.allowedRoots.length ? error.data.allowedRoots.join(", ") : "no open workspace folders"}`);
  if (typeof error.data.reason === "string") details.push(`filesystem: ${error.data.reason}`);
  return details.length === 0 ? error.message : `${error.message}\n${details.join("\n")}`;
}

function addEvent(message) {
  const item = document.createElement("div");
  item.className = "event";
  item.textContent = message;
  elements.log.prepend(item);
  while (elements.log.childElementCount > 6) elements.log.lastElementChild?.remove();
}

async function mock(method) {
  if (method === "system.hello") return { name: "darksight", protocolVersion: 2, renownBaseline: { version: "0.6.0" }, compatibility: "uncertified", blockedCapabilities: 15, receipt: null };
  if (method === "capabilities.list") {
    const response = await fetch("../src/capabilities.json");
    if (!response.ok) throw new Error("The Darksight catalog is unavailable.");
    const catalog = await response.json();
    return { baseline: catalog.baseline, capabilities: catalog.capabilities.map((item) => ({ ...item, availability: item.backend === "shared" ? "available" : "awaiting-human-workbench-export" })) };
  }
  throw new Error("Darksight is not attached to a desktop or VS Code host.");
}

async function rpc(method, params = {}) {
  if (testBridge) {
    try { return await testBridge(method, params); }
    catch (error) {
      if (error instanceof DarksightRpcError) throw error;
      if (typeof error === "object" && error !== null && typeof error.code === "number") throw new DarksightRpcError(error);
      throw error;
    }
  }
  const request = { jsonrpc: "2.0", id: `ui-${++sequence}`, method, params };
  if (tauriInvoke) {
    const response = await tauriInvoke("darksight_request", { request });
    if (response.error) throw new DarksightRpcError(response.error);
    return response.result;
  }
  if (vscode) {
    return await new Promise((resolve, reject) => {
      pending.set(request.id, { resolve, reject });
      vscode.postMessage({ type: "request", request });
      setTimeout(() => {
        if (!pending.has(request.id)) return;
        pending.delete(request.id);
        reject(new Error("Darksight service did not respond."));
      }, 30000);
    });
  }
  return await mock(method, params);
}

window.addEventListener("message", (event) => {
  const response = event.data?.response;
  if (!response || !pending.has(response.id)) return;
  const handlers = pending.get(response.id);
  pending.delete(response.id);
  if (response.error) handlers.reject(new DarksightRpcError(response.error));
  else handlers.resolve(response.result);
});

function dispatch(event) {
  state = workspaceTransition(state, event);
  renderWorkspace();
}

function button(label, className, action) {
  const item = document.createElement("button");
  item.type = "button";
  item.className = className;
  item.textContent = label;
  item.addEventListener("click", action);
  return item;
}

function renderTree(corpus) {
  const groups = groupDocuments(corpus);
  elements.tree.replaceChildren(...groups.map((group) => {
    const section = document.createElement("section");
    section.className = "tree-group";
    const heading = document.createElement("div");
    heading.className = "tree-group-heading";
    const label = document.createElement("span");
    label.textContent = group.label;
    const count = document.createElement("span");
    count.textContent = String(group.documents.length);
    heading.append(label, count);
    section.append(heading);
    if (group.documents.length === 0) {
      const zero = document.createElement("div");
      zero.className = "tree-zero";
      zero.textContent = "nothing here";
      section.append(zero);
    } else {
      for (const descriptor of group.documents) {
        const item = button("", `tree-document${state.activeDocument?.descriptor.path === descriptor.path ? " active" : ""}`, () => void openDocument(descriptor));
        const kind = descriptor.kind === "legacy-rnd" ? "old" : descriptor.kind;
        const type = document.createElement("span");
        type.className = "tree-kind";
        type.textContent = kind;
        const title = document.createElement("span");
        title.className = "tree-title";
        title.textContent = descriptor.title;
        item.append(type, title);
        section.append(item);
      }
    }
    return section;
  }));
}

function renderOverview(corpus) {
  const model = overviewModel(corpus);
  const metrics = document.createElement("div");
  metrics.className = "overview-grid";
  for (const metric of model.counts) {
    const card = document.createElement("div");
    card.className = "metric";
    const label = document.createElement("span");
    label.textContent = metric.label;
    const value = document.createElement("strong");
    value.textContent = String(metric.value);
    card.append(label, value);
    metrics.append(card);
  }
  const details = document.createElement("div");
  details.className = "overview-sections";
  const entries = document.createElement("section");
  entries.className = "overview-card";
  const entriesTitle = document.createElement("h2");
  entriesTitle.textContent = "entry points";
  entries.append(entriesTitle);
  const entryList = document.createElement("ul");
  if (model.entryPoints.length === 0) {
    const item = document.createElement("li");
    item.textContent = "No research document has emerged yet.";
    entryList.append(item);
  } else {
    for (const entry of model.entryPoints) {
      const item = document.createElement("li");
      const target = corpus.documents.find((candidate) => candidate.path === entry.path);
      item.append(button(entry.label, "entry-link", () => { if (target) void openDocument(target); }));
      entryList.append(item);
    }
  }
  entries.append(entryList);
  const issues = document.createElement("section");
  issues.className = "overview-card";
  const issuesTitle = document.createElement("h2");
  issuesTitle.textContent = model.issues.length === 0 ? "registry · clear" : `unresolved · ${String(model.issues.length)}`;
  issues.append(issuesTitle);
  const issueList = document.createElement("ul");
  if (model.issues.length === 0) {
    const item = document.createElement("li");
    item.textContent = `Registry ${model.registry}. No structural issue was found.`;
    issueList.append(item);
  } else {
    for (const issue of model.issues.slice(0, 8)) {
      const item = document.createElement("li");
      item.className = `issue ${issue.severity}`;
      item.textContent = `${issue.path ? `${issue.path} · ` : ""}${issue.message}`;
      issueList.append(item);
    }
  }
  issues.append(issueList);
  details.append(entries, issues);
  elements.overview.replaceChildren(metrics, details);
}

function renderDiagnostics(diagnostics) {
  elements.diagnostics.replaceChildren(...diagnosticViewModel(visibleDiagnostics(diagnostics, settings)).map((diagnostic) => {
    const item = document.createElement("div");
    item.className = "diagnostic";
    const code = document.createElement("strong");
    code.textContent = diagnostic.code;
    const message = document.createElement("span");
    message.textContent = diagnostic.message;
    item.append(code, message);
    return item;
  }));
}

function closeEditorAssist() {
  elements.assist.hidden = true;
  elements.assistContent.replaceChildren();
  for (const control of [elements.complete, elements.hover, elements.definition, elements.inlays, elements.actions, elements.rndPreview, elements.rndRevisions, elements.rndMigrate]) control.setAttribute("aria-pressed", "false");
}

function showEditorAssist(title, nodes, owner = null) {
  elements.assistTitle.textContent = title;
  elements.assistContent.replaceChildren(...nodes);
  elements.assist.hidden = false;
  for (const control of [elements.complete, elements.hover, elements.definition, elements.inlays, elements.actions, elements.rndPreview, elements.rndRevisions, elements.rndMigrate]) control.setAttribute("aria-pressed", String(control === owner));
}

function assistMessage(message, className = "assist-empty") {
  const node = document.createElement("p");
  node.className = className;
  node.textContent = message;
  return node;
}

function assistList(items) {
  const list = document.createElement("div");
  list.className = "assist-list";
  list.append(...items);
  return list;
}

function assistChoice(title, detail, action, disabled = false) {
  const choice = button("", "assist-choice", action);
  choice.disabled = disabled;
  const heading = document.createElement("strong");
  heading.textContent = title;
  const description = document.createElement("span");
  description.textContent = detail;
  choice.append(heading, description);
  return choice;
}

function languageContext() {
  const active = state.activeDocument;
  if (active === null || active.descriptor.kind !== "rn" || state.corpus === null) return null;
  const text = elements.editor.value;
  return {
    active,
    path: active.descriptor.path,
    text,
    position: positionAt(text, elements.editor.selectionStart),
  };
}

function contextIsCurrent(context) {
  return state.activeDocument?.descriptor.path === context.path && elements.editor.value === context.text;
}

function documentFileUri(corpusRoot, path) {
  const absolute = `${corpusRoot.replace(/\/$/, "")}/${path}`;
  return `file://${absolute.split("/").map((part) => encodeURIComponent(part)).join("/")}`;
}

function applyEditorEdits(edits) {
  const active = state.activeDocument;
  if (active === null || !active.view.writable) return false;
  const applied = applyTextEdits(elements.editor.value, edits);
  if (!applied.ok) {
    showEditorAssist("language edit rejected", [assistMessage(applied.message)], null);
    return false;
  }
  elements.editor.value = applied.text;
  elements.editor.setSelectionRange(applied.selectionStart, applied.selectionEnd);
  elements.editor.dispatchEvent(new Event("input", { bubbles: true }));
  elements.editor.focus();
  return true;
}

async function showCompletions() {
  const context = languageContext();
  if (context === null) return;
  showEditorAssist("completions", [assistMessage("searching the corpus vocabulary…")], elements.complete);
  try {
    const response = await rpc("lsp.completions", { path: context.path, text: context.text, position: context.position });
    if (!contextIsCurrent(context)) return;
    const completions = completionViewModel(response);
    if (completions.length === 0) {
      showEditorAssist("completions", [assistMessage("No completion is valid at this position.")], elements.complete);
      return;
    }
    const choices = completions.map((completion) => assistChoice(completion.label, completion.documentation || "declared Renown atom", () => {
      const before = elements.editor.value;
      if (!applyEditorEdits([completion.item.textEdit])) return;
      closeEditorAssist();
      addEvent(`completed ^${completion.label}`);
      if (completion.item.command?.command === "renown.recordReceipt") {
        void rpc("lsp.acceptCompletion", { path: context.path, text: before, item: completion.item })
          .then(() => addEvent(`recorded completion receipt · ^${completion.label}`))
          .catch((error) => addEvent(`completion receipt failed · ${errorText(error)}`));
      }
    }, !context.active.view.writable));
    showEditorAssist("completions", [assistList(choices)], elements.complete);
  } catch (error) {
    showEditorAssist("completions unavailable", [assistMessage(errorText(error))], elements.complete);
  }
}

async function showHover() {
  const context = languageContext();
  if (context === null) return;
  showEditorAssist("definition at cursor", [assistMessage("resolving meaning…")], elements.hover);
  try {
    const model = hoverViewModel(await rpc("lsp.hover", { path: context.path, text: context.text, position: context.position }));
    if (!contextIsCurrent(context)) return;
    showEditorAssist("definition at cursor", [assistMessage(model?.text ?? "No Renown occurrence is under the cursor.", "assist-prose")], elements.hover);
  } catch (error) {
    showEditorAssist("definition unavailable", [assistMessage(errorText(error))], elements.hover);
  }
}

async function goToDefinition() {
  const context = languageContext();
  if (context === null || state.corpus === null) return;
  showEditorAssist("go to definition", [assistMessage("locating the canonical card…")], elements.definition);
  try {
    const location = await rpc("lsp.definition", { path: context.path, text: context.text, position: context.position });
    if (!contextIsCurrent(context) || state.corpus === null) return;
    const model = definitionViewModel(location, state.corpus.corpusRoot, state.corpus.documents);
    if (model === null) {
      showEditorAssist("go to definition", [assistMessage("No canonical definition document is available here.")], elements.definition);
      return;
    }
    const choice = assistChoice(model.descriptor.title, model.descriptor.path, () => {
      closeEditorAssist();
      void openDocument(model.descriptor, model.range);
    });
    showEditorAssist("go to definition", [assistList([choice])], elements.definition);
  } catch (error) {
    showEditorAssist("definition unavailable", [assistMessage(errorText(error))], elements.definition);
  }
}

async function showInlayHints() {
  const context = languageContext();
  if (context === null) return;
  showEditorAssist("inlay hints", [assistMessage("reading declared dimensions…")], elements.inlays);
  try {
    const hints = inlayHintsViewModel(await rpc("lsp.inlayHints", { path: context.path, text: context.text }));
    if (!contextIsCurrent(context)) return;
    if (hints.length === 0) {
      showEditorAssist("inlay hints", [assistMessage("This document has no dimension hints.")], elements.inlays);
      return;
    }
    const choices = hints.map((hint) => assistChoice(hint.label, `line ${String(hint.position.line + 1)} · column ${String(hint.position.character + 1)}`, () => {
      const offset = offsetAt(elements.editor.value, hint.position);
      if (offset !== null) {
        elements.editor.setSelectionRange(offset, offset);
        elements.editor.focus();
      }
    }));
    showEditorAssist("inlay hints", [assistList(choices)], elements.inlays);
  } catch (error) {
    showEditorAssist("inlay hints unavailable", [assistMessage(errorText(error))], elements.inlays);
  }
}

async function showCodeActions() {
  const context = languageContext();
  if (context === null || state.corpus === null) return;
  showEditorAssist("code actions", [assistMessage("finding safe corrections…")], elements.actions);
  try {
    const uri = documentFileUri(state.corpus.corpusRoot, context.path);
    const response = await rpc("lsp.codeActions", { path: context.path, text: context.text, diagnostics: context.active.diagnostics });
    if (!contextIsCurrent(context)) return;
    const actions = codeActionsViewModel(response, uri);
    if (actions.length === 0) {
      showEditorAssist("code actions", [assistMessage("No action applies to the current diagnostics.")], elements.actions);
      return;
    }
    const choices = actions.map((action) => assistChoice(action.title, `${String(action.edits.length)} verified text edit${action.edits.length === 1 ? "" : "s"}`, () => {
      if (!applyEditorEdits(action.edits)) return;
      closeEditorAssist();
      addEvent(`applied code action · ${action.title}`);
    }, !context.active.view.writable));
    showEditorAssist("code actions", [assistList(choices)], elements.actions);
  } catch (error) {
    showEditorAssist("code actions unavailable", [assistMessage(errorText(error))], elements.actions);
  }
}

function rndContext() {
  const active = state.activeDocument;
  if (active === null || active.descriptor.kind === "rn" || state.corpus === null) return null;
  return { active, path: active.descriptor.path };
}

function revisionComparisonNode(comparison) {
  const compare = document.createElement("div");
  compare.className = "reconciliation-compare";
  for (const [label, source] of [["pinned revision", comparison.pinnedSource], [comparison.currentPath ?? "loose head", comparison.currentSource ?? "No loose-head bytes are available."]]) {
    const version = document.createElement("section");
    version.className = "reconciliation-version";
    const heading = document.createElement("strong");
    heading.textContent = label;
    const body = document.createElement("pre");
    body.textContent = source;
    version.append(heading, body);
    compare.append(version);
  }
  return compare;
}

async function showRndPreview() {
  const context = rndContext();
  if (context === null || context.active.dirty) return;
  showEditorAssist("markdown preview", [assistMessage("compiling the pinned projection…")], elements.rndPreview);
  try {
    const preview = previewViewModel(await rpc("rnd.preview", { path: context.path }));
    if (state.activeDocument?.descriptor.path !== context.path) return;
    const body = document.createElement("pre");
    body.className = "rnd-markdown-preview";
    body.textContent = preview.markdown;
    showEditorAssist("markdown preview", [body], elements.rndPreview);
    addEvent(`compiled ${context.path} · ${String(preview.lintCount)} lint${preview.lintCount === 1 ? "" : "s"}`);
  } catch (error) {
    showEditorAssist("preview unavailable", [assistMessage(errorText(error))], elements.rndPreview);
  }
}

async function showRndComparison(path, sequenceId) {
  showEditorAssist("revision comparison", [assistMessage("loading immutable and loose revisions…")], elements.rndRevisions);
  try {
    const comparison = comparisonViewModel(await rpc("rnd.compare", { path, sequenceId }));
    if (state.activeDocument?.descriptor.path !== path) return;
    showEditorAssist(`revision · ${comparison.sequenceId}`, [revisionComparisonNode(comparison)], elements.rndRevisions);
  } catch (error) {
    showEditorAssist("comparison unavailable", [assistMessage(errorText(error))], elements.rndRevisions);
  }
}

async function reopenRnd(path, corpus, event) {
  if (corpus !== null && corpus !== undefined) dispatch({ type: "opened", corpus });
  const descriptor = state.corpus?.documents.find((document) => document.path === path);
  if (descriptor !== undefined) await openDocument(descriptor);
  addEvent(event);
}

async function applyRndUpdate(path, sequenceId) {
  try {
    const result = await rpc("rnd.applyUpdates", { path, sequenceIds: [sequenceId] });
    await reopenRnd(path, result.corpus, `applied recorded revision · ${sequenceId}`);
  } catch (error) {
    showEditorAssist("update failed", [assistMessage(errorText(error))], elements.rndRevisions);
  }
}

async function recordRndRevision(path, currentPath, sequenceId) {
  try {
    await rpc("rnd.recordRevision", { path: currentPath });
    const refreshed = await rpc("workspace.refresh");
    await reopenRnd(path, refreshed.corpus, `recorded loose-head revision · ${sequenceId}`);
    await showRndRevisions();
  } catch (error) {
    showEditorAssist("revision recording failed", [assistMessage(errorText(error))], elements.rndRevisions);
  }
}

async function showRndRevisions() {
  const context = rndContext();
  if (context === null || context.active.dirty) return;
  showEditorAssist("sequence revisions", [assistMessage("inspecting pinned and loose heads…")], elements.rndRevisions);
  try {
    const model = updatesViewModel(await rpc("rnd.inspectUpdates", { path: context.path }));
    if (state.activeDocument?.descriptor.path !== context.path) return;
    if (model.legacy) {
      showEditorAssist("migration required", [assistMessage("This legacy .rnd package is readable, but revision actions require a reviewed v2 migration.")], elements.rndRevisions);
      return;
    }
    if (model.updates.length === 0) {
      showEditorAssist("sequence revisions", [assistMessage("Every pinned sequence already matches its recorded loose head.")], elements.rndRevisions);
      return;
    }
    const choices = [];
    for (const update of model.updates) {
      if (update.canCompare) choices.push(assistChoice(`compare · ${update.sequenceId}`, update.message, () => void showRndComparison(context.path, update.sequenceId)));
      if (update.canApply) choices.push(assistChoice(`apply · ${update.sequenceId}`, "Advance this document to the recorded loose-head revision.", () => void applyRndUpdate(context.path, update.sequenceId)));
      if (update.canRecord && update.currentPath !== null) choices.push(assistChoice(`record · ${update.sequenceId}`, `Record ${update.currentPath} without advancing this document.`, () => void recordRndRevision(context.path, update.currentPath, update.sequenceId)));
      if (!update.canCompare && !update.canApply && !update.canRecord) choices.push(assistChoice(update.sequenceId, update.message, () => undefined, true));
    }
    showEditorAssist("sequence revisions", [assistList(choices)], elements.rndRevisions);
  } catch (error) {
    showEditorAssist("revisions unavailable", [assistMessage(errorText(error))], elements.rndRevisions);
  }
}

async function requestRndMigration() {
  const context = rndContext();
  if (context === null || context.active.descriptor.kind !== "legacy-rnd" || context.active.dirty || state.corpus?.authoring.rnd !== "available") return;
  elements.rndMigrationError.textContent = "";
  try {
    const model = migrationViewModel(await rpc("rnd.migrate", { path: context.path, apply: false }));
    if (state.activeDocument?.descriptor.path !== context.path) return;
    pendingMigration = { path: context.path, previewToken: model.previewToken };
    elements.rndMigrationDescription.textContent = `${model.title} contains ${String(model.memberCount)} sequence${model.memberCount === 1 ? "" : "s"}. Darksight will replace the package with a regular Git-pinned manifest only after preserving the legacy bytes.`;
    const recovery = document.createElement("pre");
    recovery.className = "audit-finding";
    recovery.textContent = `recovery copy\n${model.recoveryPath}`;
    elements.rndMigrationEvidence.replaceChildren(recovery);
    elements.rndMigrationDialog.showModal();
  } catch (error) {
    showEditorAssist("migration unavailable", [assistMessage(errorText(error))], elements.rndMigrate);
  }
}

async function applyRndMigration() {
  if (pendingMigration === null) return;
  const reviewed = pendingMigration;
  elements.rndMigrationError.textContent = "";
  try {
    const result = await rpc("rnd.migrate", { path: reviewed.path, apply: true, previewToken: reviewed.previewToken });
    if (!result.migrated || result.corpus === undefined) throw new Error("Renown did not confirm the legacy migration.");
    pendingMigration = null;
    elements.rndMigrationDialog.close();
    dispatch({ type: "opened", corpus: result.corpus });
    const descriptor = state.corpus?.documents.find((document) => document.path === reviewed.path);
    if (descriptor !== undefined) await openDocument(descriptor);
    addEvent(`migrated ${reviewed.path} · recovery preserved`);
  } catch (error) {
    elements.rndMigrationError.textContent = errorText(error);
  }
}

function renderActiveDocument(active) {
  elements.documentView.dataset.versionToken = active.view.versionToken ?? "";
  elements.documentView.dataset.dirty = String(active.dirty);
  elements.documentKind.textContent = active.view.kind.toUpperCase();
  elements.documentPath.textContent = active.view.path;
  if (elements.editor.value !== active.view.text && !active.dirty) elements.editor.value = active.view.text;
  elements.editor.readOnly = !active.view.writable;
  elements.languageBar.hidden = active.descriptor.kind !== "rn";
  elements.rndActionBar.hidden = active.descriptor.kind === "rn";
  elements.complete.disabled = !active.view.writable;
  elements.actions.disabled = !active.view.writable;
  elements.rndPreview.disabled = active.dirty;
  elements.rndRevisions.disabled = active.dirty;
  elements.rndMigrate.hidden = active.descriptor.kind !== "legacy-rnd";
  elements.rndMigrate.disabled = active.dirty || state.corpus?.authoring.rnd !== "available";
  elements.save.disabled = !active.view.writable || !active.dirty;
  elements.documentState.textContent = active.dirty ? "unsaved" : active.view.writable ? "saved" : "read only";
  elements.authoringNote.textContent = active.reconciliation
    ? "This projection remains unsaved. Renown requires an explicit identity or revision choice before it can be published."
    : active.view.readonlyReason ?? "Projection saves use Renown's compare-and-swap transaction engine.";
  elements.authoringNote.className = `authoring-note${active.reconciliation ? " error" : ""}`;
  renderDiagnostics(active.diagnostics);
}

function renderWorkspace() {
  elements.body.dataset.workspaceState = state.phase;
  elements.open.disabled = state.phase === "opening" || state.service === null;
  elements.showSettings.disabled = state.service === null;
  elements.refresh.disabled = state.corpus === null || state.phase === "opening" || state.activeDocument?.dirty === true;
  elements.runAudit.disabled = state.corpus === null || state.phase === "opening";
  elements.composeRnd.disabled = state.corpus === null || state.phase === "opening" || state.activeDocument?.dirty === true || state.corpus?.authoring.rnd !== "available";
  elements.overview.hidden = state.corpus !== null && state.activeDocument !== null;
  elements.documentView.hidden = state.activeDocument === null;
  if (state.phase === "opening") {
    elements.workspaceStatus.textContent = "opening corpus";
    elements.workspaceStatus.className = "availability";
  } else if (state.corpus !== null) {
    elements.workspaceStatus.textContent = "corpus open";
    elements.workspaceStatus.className = "availability available";
  } else if (state.phase === "open-error") {
    elements.workspaceStatus.textContent = "corpus rejected";
    elements.workspaceStatus.className = "availability blocked";
  } else {
    elements.workspaceStatus.textContent = "waiting for a corpus";
    elements.workspaceStatus.className = "availability";
  }
  if (state.corpus === null) {
    elements.documentCount.textContent = "—";
    elements.corpusIdentity.textContent = state.error ?? "No corpus is open.";
    elements.tree.replaceChildren();
    return;
  }
  const corpus = state.corpus;
  elements.corpusIdentity.textContent = corpus.corpusRoot;
  elements.documentCount.textContent = String(corpus.documents.length).padStart(2, "0");
  elements.registry.textContent = corpus.registry.status;
  elements.rnCount.textContent = String(corpus.counts.rn);
  elements.rndCount.textContent = String(corpus.counts.rnd);
  elements.entityCount.textContent = String(corpus.counts.entities);
  elements.issueCount.textContent = String(corpus.counts.issues);
  renderTree(corpus);
  if (state.activeDocument !== null) {
    elements.stageKicker.textContent = `${state.activeDocument.view.kind} · ${state.activeDocument.descriptor.role}`.toUpperCase();
    elements.stageTitle.textContent = state.activeDocument.view.title;
    elements.stageDescription.textContent = state.activeDocument.view.path;
    renderActiveDocument(state.activeDocument);
  } else {
    const model = overviewModel(corpus);
    elements.stageKicker.textContent = "CORPUS OVERVIEW";
    elements.stageTitle.textContent = model.title;
    elements.stageDescription.textContent = corpus.documents.length === 0
      ? "No document is hidden: this corpus is valid and presently empty."
      : `${String(corpus.documents.length)} documents define the visible field. ${String(corpus.counts.issues)} unresolved edge${corpus.counts.issues === 1 ? "" : "s"} remain.`;
    renderOverview(corpus);
    renderDiagnostics([]);
  }
}

function auditMetric(label, value) {
  const metric = document.createElement("div");
  metric.className = "audit-metric";
  const name = document.createElement("span");
  name.textContent = label;
  const number = document.createElement("strong");
  number.textContent = String(value);
  metric.append(name, number);
  return metric;
}

function renderAudit(model) {
  elements.auditSchema.textContent = model.schema;
  elements.auditStatus.textContent = model.status;
  elements.auditStatus.className = `availability ${model.status === "ready" ? "available" : "blocked"}`;
  const metrics = document.createElement("div");
  metrics.className = "audit-metrics";
  metrics.append(
    auditMetric("informed use", model.informedUseLabel),
    auditMetric("receipts", model.receipts),
    auditMetric("raw uses", model.rawUses),
    auditMetric("findings", model.findings.length),
  );
  const findings = document.createElement("div");
  findings.className = "audit-findings";
  const evidence = [
    ...model.errors.map((error) => ({ text: `${error.code} · ${error.message}`, error: true })),
    ...model.findings.map((finding) => ({ text: JSON.stringify(finding, null, 2), error: false })),
  ];
  if (model.malformedReceipts > 0) evidence.unshift({ text: `${String(model.malformedReceipts)} malformed receipt${model.malformedReceipts === 1 ? "" : "s"} require repair.`, error: true });
  if (evidence.length === 0) evidence.push({ text: "No audit finding remains in the visible corpus.", error: false });
  for (const item of evidence) {
    const finding = document.createElement("pre");
    finding.className = `audit-finding${item.error ? " error" : ""}`;
    finding.textContent = item.text;
    findings.append(finding);
  }
  elements.auditContent.replaceChildren(metrics, findings);
}

async function runAudit() {
  if (state.corpus === null) return;
  if (!elements.auditDialog.open) elements.auditDialog.showModal();
  elements.auditStatus.textContent = "running";
  elements.auditStatus.className = "availability";
  elements.auditSchema.textContent = "deterministic corpus audit";
  elements.auditContent.replaceChildren(assistMessage("following receipts, raw uses, and unresolved findings through the corpus…"));
  elements.auditError.textContent = "";
  elements.refreshAudit.disabled = true;
  try {
    const model = auditViewModel(await rpc("audit.run"));
    renderAudit(model);
    addEvent(`audit complete · ${String(model.findings.length)} finding${model.findings.length === 1 ? "" : "s"}`);
  } catch (error) {
    elements.auditStatus.textContent = "failed";
    elements.auditStatus.className = "availability blocked";
    elements.auditError.textContent = errorText(error);
  } finally {
    elements.refreshAudit.disabled = false;
  }
}

async function restartLanguageService() {
  elements.restartLanguage.disabled = true;
  try {
    restartViewModel(await rpc("runtime.restart"));
    addEvent("language service restarted");
  } catch (error) {
    elements.auditError.textContent = errorText(error);
  } finally {
    elements.restartLanguage.disabled = false;
  }
}

function openSettings() {
  elements.settingsCorpusRoot.value = state.corpus?.corpusRoot ?? settings.corpusRoot;
  elements.settingsReceipts.checked = settings.receiptsEnabled;
  elements.settingsInlineDiagnostics.checked = settings.inlineDiagnosticsEnabled;
  elements.settingsDiagnosticLength.value = String(settings.inlineDiagnosticsMaxLength);
  elements.settingsError.textContent = "";
  elements.settingsDialog.showModal();
}

async function submitSettings() {
  let values;
  try {
    values = settingsUpdateValues({
      corpusRoot: elements.settingsCorpusRoot.value,
      receiptsEnabled: elements.settingsReceipts.checked,
      inlineDiagnosticsEnabled: elements.settingsInlineDiagnostics.checked,
      inlineDiagnosticsMaxLength: elements.settingsDiagnosticLength.value,
    });
  } catch (error) {
    elements.settingsError.textContent = errorText(error);
    return;
  }
  elements.settingsError.textContent = "";
  try {
    let canonicalRoot = values["renown.corpusRoot"];
    if (canonicalRoot.length > 0 && canonicalRoot !== state.corpus?.corpusRoot) {
      if (state.activeDocument?.dirty) throw new Error("Save or discard the active edit before changing corpus settings.");
      const opened = await rpc("workspace.open", { path: canonicalRoot, remember: true });
      dispatch({ type: "opened", corpus: opened.corpus });
      canonicalRoot = state.corpus.corpusRoot;
    }
    const response = await rpc("settings.updateMany", { values: { ...values, "renown.corpusRoot": canonicalRoot } });
    settings = settingsViewModel(response);
    if (settings.corpusRoot.length > 0) elements.corpus.value = settings.corpusRoot;
    elements.settingsDialog.close();
    renderWorkspace();
    addEvent("Renown settings saved");
  } catch (error) {
    elements.settingsError.textContent = errorText(error);
  }
}

function renderComposeMode() {
  const mode = elements.composeRndMode.value;
  elements.composeRndSourceField.hidden = mode !== "create";
  elements.composeRndFilesField.hidden = mode !== "adopt";
  elements.composeRndConvertField.hidden = mode !== "convert";
}

function openComposeRnd() {
  if (state.corpus === null || state.activeDocument?.dirty || state.corpus.authoring.rnd !== "available") return;
  elements.composeRndMode.value = "create";
  elements.composeRndPath.value = "research/untitled.rnd";
  elements.composeRndTitle.value = "Untitled research";
  elements.composeRndSource.value = "{<New note.>}";
  elements.composeRndFiles.value = "";
  elements.composeRndError.textContent = "";
  const options = state.corpus.documents.filter((item) => item.kind === "rn").map((item) => {
    const option = document.createElement("option");
    option.value = item.path;
    option.textContent = `${item.title} · ${item.path}`;
    return option;
  });
  elements.composeRndConvertSource.replaceChildren(...options);
  renderComposeMode();
  elements.composeRndDialog.showModal();
}

async function submitComposeRnd() {
  if (state.corpus === null) return;
  let request;
  try {
    request = composeRequest(elements.composeRndMode.value, {
      targetPath: elements.composeRndPath.value,
      title: elements.composeRndTitle.value,
      source: elements.composeRndSource.value,
      files: elements.composeRndFiles.value,
      sourcePath: elements.composeRndConvertSource.value,
    }, state.corpus);
  } catch (error) {
    elements.composeRndError.textContent = errorText(error);
    return;
  }
  elements.composeRndError.textContent = "";
  try {
    const result = await rpc(request.method, request.params);
    dispatch({ type: "opened", corpus: result.corpus });
    elements.composeRndDialog.close();
    addEvent(`composed ${request.path} · ${elements.composeRndMode.value}`);
    const descriptor = state.corpus?.documents.find((document) => document.path === request.path);
    if (descriptor !== undefined) await openDocument(descriptor);
  } catch (error) {
    elements.composeRndError.textContent = errorText(error);
  }
}

async function openCorpus() {
  const path = elements.corpus.value.trim();
  if (!path) return;
  dispatch({ type: "opening" });
  try {
    const result = await rpc("workspace.open", { path, remember: true });
    dispatch({ type: "opened", corpus: result.corpus });
    settings = { ...settings, corpusRoot: state.corpus.corpusRoot };
    elements.corpus.value = state.corpus.corpusRoot;
    elements.corpus.setAttribute("aria-invalid", "false");
    addEvent(`entered ${state.corpus.corpusRoot} · ${String(state.corpus.documents.length)} documents`);
  } catch (error) {
    const message = errorText(error);
    dispatch({ type: "open-error", error: message });
    elements.corpus.setAttribute("aria-invalid", "true");
    addEvent(`corpus rejected${error instanceof DarksightRpcError ? ` · ${String(error.code)}` : ""}`);
  }
}

async function refreshCorpus() {
  if (state.corpus === null) return;
  dispatch({ type: "opening" });
  try {
    const result = await rpc("workspace.refresh");
    dispatch({ type: "opened", corpus: result.corpus });
    addEvent(`refreshed ${String(state.corpus.documents.length)} documents`);
  } catch (error) {
    dispatch({ type: "open-error", error: errorText(error) });
    addEvent("corpus refresh did not complete");
  }
}

async function openDocument(descriptor, targetRange = null) {
  if (state.activeDocument?.dirty && state.activeDocument.descriptor.path !== descriptor.path
    && !globalThis.confirm("Discard the unsaved changes before opening another document?")) return;
  try {
    let opened;
    let diagnostics = [];
    if (descriptor.kind === "rn") {
      opened = await rpc("document.open", { path: descriptor.path });
      try { diagnostics = await rpc("lsp.diagnostics", { path: descriptor.path, text: opened.text }); }
      catch (error) { addEvent(`diagnostics unavailable · ${errorText(error)}`); }
    } else {
      opened = await rpc("rnd.open", { path: descriptor.path });
    }
    const view = documentViewModel(descriptor, opened);
    closeEditorAssist();
    dispatch({ type: "document-opened", document: { descriptor, opened, view, diagnostics, dirty: false, reconciliation: null } });
    if (targetRange !== null) {
      const start = offsetAt(elements.editor.value, targetRange.start);
      const end = offsetAt(elements.editor.value, targetRange.end);
      if (start !== null && end !== null) {
        elements.editor.setSelectionRange(start, end);
        elements.editor.focus();
      }
    }
    addEvent(`opened ${descriptor.path}`);
  } catch (error) {
    addEvent(`could not open ${descriptor.path} · ${errorText(error)}`);
  }
}

const definitionDrifts = Object.freeze({
  narrow: Object.freeze([
    ["scope-narrowed", "scope narrowed"],
    ["attribute-changed", "attribute changed"],
    ["renamed", "renamed"],
  ]),
  widen: Object.freeze([
    ["scope-widened", "scope widened"],
    ["attribute-changed", "attribute changed"],
    ["renamed", "renamed"],
  ]),
});

function renderDefinitionDriftFields() {
  const kind = elements.definitionEditKind.value;
  const choices = definitionDrifts[kind] ?? [];
  elements.definitionDriftFields.hidden = choices.length === 0;
  elements.definitionDriftKind.replaceChildren(...choices.map(([value, label]) => {
    const option = document.createElement("option");
    option.value = value;
    option.textContent = label;
    return option;
  }));
}

function requestDefinitionRevision(error) {
  const handle = typeof error.data?.handle === "string" ? error.data.handle : state.activeDocument?.descriptor.title ?? "this identity";
  elements.definitionRevisionDescription.textContent = `Renown preserves every meaning of ${handle}. Classify this prose change so Darksight can append a new definition version instead of overwriting history.`;
  elements.definitionEditKind.value = "clarify";
  elements.definitionLikelihood.value = "0.8";
  elements.definitionJudge.value = "";
  elements.definitionBasis.value = "";
  elements.definitionRevisionError.textContent = "";
  renderDefinitionDriftFields();
  if (!elements.definitionRevision.open) elements.definitionRevision.showModal();
}

function reconciliationChoice(name, choice) {
  const label = document.createElement("label");
  label.className = "reconciliation-choice";
  const input = document.createElement("input");
  input.type = "radio";
  input.name = name;
  input.value = choice.value;
  input.required = true;
  const title = document.createElement("strong");
  title.textContent = choice.label;
  const detail = document.createElement("span");
  detail.textContent = choice.detail;
  label.append(input, title, detail);
  return label;
}

function reconciliationBlock(title, message) {
  const block = document.createElement("section");
  block.className = "reconciliation-block";
  const header = document.createElement("header");
  const heading = document.createElement("h3");
  heading.textContent = title;
  const description = document.createElement("p");
  description.textContent = message;
  header.append(heading, description);
  block.append(header);
  return block;
}

function requestRndReconciliation(required) {
  const active = state.activeDocument;
  if (active === null || active.descriptor.kind === "rn") return;
  let model;
  try { model = reconciliationViewModel(required, active.opened.snapshot); }
  catch (error) {
    elements.authoringNote.textContent = errorText(error);
    elements.authoringNote.className = "authoring-note error";
    return;
  }
  elements.rndReconciliationDescription.textContent = model.message;
  elements.rndReconciliationError.textContent = "";
  elements.publishRndReconciliation.disabled = !model.resolvable;
  const blocks = [];
  for (const ambiguity of model.ambiguities) {
    const block = reconciliationBlock(`${ambiguity.kind} · sequence identity`, ambiguity.message);
    if (!ambiguity.resolvable) {
      block.classList.add("blocked");
      const guidance = document.createElement("p");
      guidance.textContent = "Several sequences changed shape at once. Keep editing until one split or merge is isolated; Renown will not guess at lineage.";
      block.append(guidance);
    } else {
      const choices = document.createElement("div");
      choices.className = "reconciliation-choices";
      choices.append(...ambiguity.choices.map((choice) => reconciliationChoice(`identity:${ambiguity.id}`, choice)));
      block.append(choices);
    }
    blocks.push(block);
  }
  for (const divergence of model.divergences) {
    const block = reconciliationBlock("revision divergence", `The editor and loose .rn head both moved beyond ${divergence.sequenceId}. Compare their monochrome destinies, then choose one.`);
    const compare = document.createElement("div");
    compare.className = "reconciliation-compare";
    for (const [label, source] of [["editor projection", divergence.projectionSource], [divergence.recorded ? "recorded loose head" : "unrecorded loose head", divergence.looseSource]]) {
      const version = document.createElement("section");
      version.className = "reconciliation-version";
      const heading = document.createElement("strong");
      heading.textContent = label;
      const body = document.createElement("pre");
      body.textContent = source;
      version.append(heading, body);
      compare.append(version);
    }
    const choices = document.createElement("div");
    choices.className = "reconciliation-choices";
    choices.append(...divergence.choices.map((choice) => reconciliationChoice(`divergence:${divergence.sequenceId}`, choice)));
    block.append(compare, choices);
    if (!divergence.recorded) {
      const warning = document.createElement("p");
      warning.textContent = "The loose head is not recorded in Git, so it cannot safely replace the projection yet.";
      block.append(warning);
    }
    blocks.push(block);
  }
  elements.rndReconciliationContent.replaceChildren(...blocks);
  if (!elements.rndReconciliation.open) elements.rndReconciliation.showModal();
}

async function saveDocument(definitionRevision = null, rndResolution = null) {
  const active = state.activeDocument;
  if (active === null || !active.view.writable || !active.dirty) return false;
  elements.save.disabled = true;
  try {
    if (active.descriptor.kind === "rn") {
      const result = await rpc("document.save", {
        path: active.descriptor.path,
        text: elements.editor.value,
        versionToken: active.view.versionToken,
        ...(definitionRevision === null ? {} : { definitionRevision }),
      });
      const opened = {
        ...active.opened,
        text: typeof result.text === "string" ? result.text : elements.editor.value,
        versionToken: result.versionToken,
        writable: true,
        authoring: "available",
      };
      const corpus = result.corpus ?? state.corpus;
      if (corpus !== state.corpus) dispatch({ type: "opened", corpus });
      dispatch({ type: "document-opened", document: {
        ...active,
        opened,
        view: documentViewModel({ ...active.descriptor, writable: true }, opened),
        diagnostics: Array.isArray(result.diagnostics) ? result.diagnostics : active.diagnostics,
        dirty: false,
        reconciliation: null,
      } });
      addEvent(`saved ${active.descriptor.path}${typeof result.commit === "string" ? ` · ${result.commit.slice(0, 8)}` : ""}`);
      if (elements.definitionRevision.open) elements.definitionRevision.close();
    } else {
      const result = await rpc("rnd.save", {
        snapshotToken: active.opened.snapshot.token,
        text: elements.editor.value,
        ...(rndResolution ?? {}),
      });
      if (!result.saved) {
        dispatch({ type: "document-opened", document: { ...active, reconciliation: result.reconciliation } });
        requestRndReconciliation(result.reconciliation);
        addEvent(`reconciliation required for ${active.descriptor.path}`);
        return;
      }
      const opened = { ...active.opened, snapshot: result.snapshot, projection: result.projection };
      const corpus = result.corpus ?? state.corpus;
      dispatch({ type: "opened", corpus });
      dispatch({ type: "document-opened", document: { ...active, opened, view: documentViewModel(active.descriptor, opened), dirty: false, reconciliation: null } });
      if (elements.rndReconciliation.open) elements.rndReconciliation.close();
      addEvent(`published ${active.descriptor.path}`);
    }
    return true;
  } catch (error) {
    const revisionRequired = error instanceof DarksightRpcError && error.code === -32042;
    if (revisionRequired) {
      requestDefinitionRevision(error);
      addEvent(`definition revision required · ${active.descriptor.path}`);
      return false;
    }
    const conflict = error instanceof DarksightRpcError && error.code === -32041;
    if (definitionRevision !== null && elements.definitionRevision.open) elements.definitionRevisionError.textContent = errorText(error);
    if (rndResolution !== null && elements.rndReconciliation.open) elements.rndReconciliationError.textContent = errorText(error);
    elements.authoringNote.textContent = conflict
      ? `${errorText(error)}\nThe editor kept your unsaved text. Reopen the document to inspect the external version before applying your change again.`
      : errorText(error);
    elements.authoringNote.className = "authoring-note error";
    addEvent(`${conflict ? "external edit conflict" : "save failed"} · ${active.descriptor.path}`);
    return false;
  } finally {
    if (state.activeDocument !== null) elements.save.disabled = !state.activeDocument.view.writable || !state.activeDocument.dirty;
  }
}

async function refreshActiveDiagnostics(expectedPath, text) {
  try {
    const diagnostics = await rpc("lsp.diagnostics", { path: expectedPath, text });
    const active = state.activeDocument;
    if (active === null || active.descriptor.path !== expectedPath || elements.editor.value !== text) return;
    dispatch({ type: "document-opened", document: { ...active, diagnostics } });
  } catch (error) {
    addEvent(`diagnostics unavailable · ${errorText(error)}`);
  }
}

function scheduleDiagnostics() {
  if (diagnosticTimer !== null) clearTimeout(diagnosticTimer);
  const active = state.activeDocument;
  if (active === null || active.descriptor.kind !== "rn" || !settings.inlineDiagnosticsEnabled) {
    if (active !== null) renderDiagnostics([]);
    return;
  }
  const path = active.descriptor.path;
  const text = elements.editor.value;
  diagnosticTimer = setTimeout(() => {
    diagnosticTimer = null;
    void refreshActiveDiagnostics(path, text);
  }, 240);
}

const descriptions = {
  command: "Invoke the same Renown operation through the host-neutral service. Generic access is explicit presentation debt, not a native claim.",
  language: "Inspect structure, diagnostics, navigation, and possible correction for the current document.",
  setting: "Change a Renown session condition.",
  surface: "Open a Renown surface through Darksight.",
};

function inputTemplate(capability) {
  if (capability.kind === "setting") return { key: capability.id, value: null };
  if (capability.operation.startsWith("lsp.")) return { path: state.activeDocument?.descriptor.path ?? "notes/example.rn", position: { line: 0, character: 0 } };
  if (capability.operation === "rnd.open" || capability.operation === "rnd.preview" || capability.operation === "rnd.recordRevision") return { path: "notes/example.rnd" };
  if (capability.operation === "rnd.create") return { path: "notes/new.rnd", title: "Untitled research", sources: ["{<A first sequence. ^idea>}\n"] };
  return {};
}

function selectCapability(capability) {
  selectedCapability = capability;
  elements.capabilityTitle.textContent = capability.title;
  elements.capabilityDescription.textContent = descriptions[capability.kind] ?? descriptions.command;
  elements.input.value = JSON.stringify(inputTemplate(capability), null, 2);
  elements.execute.disabled = state.corpus === null;
  elements.result.textContent = capability.adapter === "native"
    ? "This capability has an executable Darksight adapter."
    : capability.backend === "shared" ? "Generic access is available; native presentation remains recorded debt." : "This operation awaits the protected shared-workbench export.";
  renderCapabilities();
}

function renderCapabilities() {
  elements.capabilityList.replaceChildren(...capabilities.map((capability) => {
    const item = button("", `capability${selectedCapability?.id === capability.id ? " active" : ""}${capability.adapter === "native" ? "" : " debt"}`, () => selectCapability(capability));
    const title = document.createElement("span");
    title.textContent = capability.title;
    const status = document.createElement("span");
    status.className = "cap-state";
    item.append(title, status);
    return item;
  }));
}

async function executeSelected() {
  if (!selectedCapability || state.corpus === null) return;
  let input;
  try { input = JSON.parse(elements.input.value); }
  catch (error) { elements.result.textContent = `Invalid JSON: ${error.message}`; return; }
  elements.execute.disabled = true;
  elements.result.textContent = "Looking into the dark…";
  try {
    const result = await rpc("capability.execute", { capabilityId: selectedCapability.id, input });
    if (result?.corpus) dispatch({ type: "opened", corpus: result.corpus });
    elements.result.textContent = JSON.stringify(result, null, 2);
    addEvent(`${selectedCapability.id} completed`);
  } catch (error) {
    elements.result.textContent = errorText(error);
    addEvent(`${selectedCapability.id} did not complete`);
  } finally { elements.execute.disabled = false; }
}

async function initialize() {
  try {
    const [hello, listed, configured] = await Promise.all([rpc("system.hello"), rpc("capabilities.list"), rpc("settings.get")]);
    if (hello.protocolVersion !== DARKSIGHT_PROTOCOL_VERSION) throw new Error(`Darksight protocol mismatch: UI requires ${String(DARKSIGHT_PROTOCOL_VERSION)}, service reported ${String(hello.protocolVersion)}.`);
    capabilities = listed.capabilities;
    settings = settingsViewModel(configured);
    if (elements.corpus.value.length === 0 && settings.corpusRoot.length > 0) elements.corpus.value = settings.corpusRoot;
    elements.capabilityCount.textContent = String(capabilities.length).padStart(2, "0");
    elements.baseline.textContent = `v${listed.baseline.version}`;
    elements.receipt.textContent = hello.receipt ?? "none";
    elements.shared.textContent = String(capabilities.filter((item) => item.backend === "shared").length);
    elements.debt.textContent = String(capabilities.filter((item) => item.adapter !== "native").length);
    elements.compatibility.className = `compatibility ${hello.compatibility === "current" ? "current" : "uncertified"}`;
    elements.compatibility.lastElementChild.textContent = hello.compatibility;
    elements.service.className = "service-status ready";
    elements.service.lastElementChild.textContent = "service ready";
    renderCapabilities();
    dispatch({ type: "service-ready", service: hello });
    addEvent(`service protocol ${String(hello.protocolVersion)} ready`);
  } catch (error) {
    elements.service.lastElementChild.textContent = "service unavailable";
    elements.corpusIdentity.textContent = errorText(error);
    addEvent("host bridge unavailable");
  }
}

elements.open.addEventListener("click", () => void openCorpus());
elements.showSettings.addEventListener("click", openSettings);
elements.cancelSettings.addEventListener("click", () => elements.settingsDialog.close());
elements.settingsDialog.addEventListener("cancel", (event) => { event.preventDefault(); elements.settingsDialog.close(); });
elements.settingsForm.addEventListener("submit", (event) => { event.preventDefault(); void submitSettings(); });
elements.composeRnd.addEventListener("click", openComposeRnd);
elements.composeRndMode.addEventListener("change", renderComposeMode);
elements.cancelComposeRnd.addEventListener("click", () => elements.composeRndDialog.close());
elements.composeRndDialog.addEventListener("cancel", (event) => { event.preventDefault(); elements.composeRndDialog.close(); });
elements.composeRndForm.addEventListener("submit", (event) => { event.preventDefault(); void submitComposeRnd(); });
elements.cancelRndMigration.addEventListener("click", () => { pendingMigration = null; elements.rndMigrationDialog.close(); });
elements.rndMigrationDialog.addEventListener("cancel", (event) => { event.preventDefault(); pendingMigration = null; elements.rndMigrationDialog.close(); });
elements.rndMigrationForm.addEventListener("submit", (event) => { event.preventDefault(); void applyRndMigration(); });
elements.runAudit.addEventListener("click", () => void runAudit());
elements.refreshAudit.addEventListener("click", () => void runAudit());
elements.restartLanguage.addEventListener("click", () => void restartLanguageService());
elements.closeAudit.addEventListener("click", () => elements.auditDialog.close());
elements.auditDialog.addEventListener("cancel", (event) => { event.preventDefault(); elements.auditDialog.close(); });
elements.refresh.addEventListener("click", () => void refreshCorpus());
elements.corpus.addEventListener("keydown", (event) => { if (event.key === "Enter") void openCorpus(); });
elements.closeDocument.addEventListener("click", () => {
  if (state.activeDocument?.dirty && !globalThis.confirm("Discard the unsaved changes in this document?")) return;
  closeEditorAssist();
  dispatch({ type: "document-closed" });
});
elements.editor.addEventListener("input", () => {
  if (state.activeDocument === null || !state.activeDocument.view.writable) return;
  closeEditorAssist();
  dispatch({ type: "document-opened", document: { ...state.activeDocument, dirty: elements.editor.value !== state.activeDocument.view.text, reconciliation: null } });
  scheduleDiagnostics();
});
elements.editor.addEventListener("keydown", (event) => {
  if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "s") { event.preventDefault(); void saveDocument(); }
  else if (event.ctrlKey && event.code === "Space") { event.preventDefault(); void showCompletions(); }
  else if (event.altKey && event.key.toLowerCase() === "i") { event.preventDefault(); void showHover(); }
  else if (event.key === "F12") { event.preventDefault(); void goToDefinition(); }
  else if (event.key === "Escape" && !elements.assist.hidden) { event.preventDefault(); closeEditorAssist(); }
});
elements.save.addEventListener("click", () => void saveDocument());
elements.complete.addEventListener("click", () => void showCompletions());
elements.hover.addEventListener("click", () => void showHover());
elements.definition.addEventListener("click", () => void goToDefinition());
elements.inlays.addEventListener("click", () => void showInlayHints());
elements.actions.addEventListener("click", () => void showCodeActions());
elements.rndPreview.addEventListener("click", () => void showRndPreview());
elements.rndRevisions.addEventListener("click", () => void showRndRevisions());
elements.rndMigrate.addEventListener("click", () => void requestRndMigration());
elements.closeAssist.addEventListener("click", closeEditorAssist);
elements.showCapabilities.addEventListener("click", () => { elements.capabilityPanel.hidden = false; elements.overview.hidden = true; elements.documentView.hidden = true; });
elements.closeCapabilities.addEventListener("click", () => { elements.capabilityPanel.hidden = true; renderWorkspace(); });
elements.execute.addEventListener("click", () => void executeSelected());
elements.theme.addEventListener("click", () => applyTheme(document.documentElement.dataset.theme === "light" ? "dark" : "light", true));
elements.definitionEditKind.addEventListener("change", renderDefinitionDriftFields);
elements.cancelDefinitionRevision.addEventListener("click", () => elements.definitionRevision.close());
elements.definitionRevision.addEventListener("cancel", (event) => {
  event.preventDefault();
  elements.definitionRevision.close();
});
elements.definitionRevisionForm.addEventListener("submit", (event) => {
  event.preventDefault();
  const editKind = elements.definitionEditKind.value;
  let drift = null;
  if (editKind !== "clarify") {
    const likelihood = elements.definitionLikelihood.value.trim();
    const judge = elements.definitionJudge.value.trim();
    const basis = elements.definitionBasis.value.trim();
    const numericLikelihood = Number(likelihood);
    if (likelihood.length === 0 || !Number.isFinite(numericLikelihood) || numericLikelihood < 0 || numericLikelihood > 1) {
      elements.definitionRevisionError.textContent = "Likelihood must be a number from 0 through 1.";
      return;
    }
    if (judge.length === 0) {
      elements.definitionRevisionError.textContent = "A judge atom is required for semantic drift.";
      elements.definitionJudge.focus();
      return;
    }
    drift = { kind: elements.definitionDriftKind.value, likelihood, judge, basis: basis.length === 0 ? null : basis };
  }
  elements.definitionRevisionError.textContent = "";
  void saveDocument({ editKind, drift });
});
elements.cancelRndReconciliation.addEventListener("click", () => elements.rndReconciliation.close());
elements.rndReconciliation.addEventListener("cancel", (event) => {
  event.preventDefault();
  elements.rndReconciliation.close();
});
elements.rndReconciliationForm.addEventListener("submit", (event) => {
  event.preventDefault();
  const required = state.activeDocument?.reconciliation;
  if (required === null || required === undefined) {
    elements.rndReconciliationError.textContent = "The reconciliation evidence is no longer current. Save again to refresh it.";
    return;
  }
  try {
    const selected = new Map(new FormData(elements.rndReconciliationForm).entries());
    const options = reconciliationOptions(required, selected);
    elements.rndReconciliationError.textContent = "";
    void saveDocument(null, options);
  } catch (error) {
    elements.rndReconciliationError.textContent = errorText(error);
  }
});
globalThis.addEventListener("beforeunload", (event) => {
  if (!state.activeDocument?.dirty) return;
  event.preventDefault();
  event.returnValue = "";
});
void initialize();
