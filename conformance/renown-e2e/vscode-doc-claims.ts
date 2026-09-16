/**
 * conformance/renown-e2e/vscode-doc-claims.ts — the sibling claim mechanism
 * for products/renown-vscode/docs/user-guide.md and
 * products/renown-vscode/docs/ste-controlled-vocabulary.md.
 *
 * WHY A SIBLING FILE, NOT AN EXTENSION OF doc-claims.ts's CLAIMS:
 * specs/contracts/r4-interfaces.rn §2.5 pin 1 defines a CLOSED bijection --
 * extractClaimIds(guide.md) ∪ extractClaimIds(misconceptions.md) === the ids
 * in doc-claims.ts's exported CLAIMS array -- asserted by
 * doc-claims.test.ts's test 8. That suite file is not to be modified (it is
 * part of the R4 freeze, specs/contracts/r4-interfaces.rn §6). Appending a
 * new id to CLAIMS for a marker that lives only in a THIRD document would
 * make CLAIMS != guide ∪ misconceptions and break that pinned bijection.
 * See products/renown-vscode/docs/_work/step_2_claim_mechanism.json for the
 * full analysis.
 *
 * This file is "the same mechanism" in the sense the r4-interfaces contract
 * means it (ClaimContext / ClaimCheck / ClaimResult shapes, the pinned
 * `(claim <ID>)` marker grammar via the SAME extractClaimIds() imported from
 * doc-claims.ts, hermetic checkers, the `claim <ID>: ` failure-message
 * prefix) applied to its OWN closed bijection over its OWN two documents,
 * asserted by the sibling test file vscode-doc-claims.test.ts. Neither
 * doc-claims.ts nor doc-claims.test.ts is imported for its CLAIMS/runClaims
 * exports, and neither is written to by anything in this file.
 *
 * Checkers here use the SAME mock seam products/renown-vscode/test/
 * extension.test.ts already uses -- mock.module over exactly "vscode" and
 * "vscode-languageclient/node" before a dynamic import of src/extension.ts
 * -- rather than a new one, so a real activate() runs and real exported pure
 * functions (resolveCorpusRoot, resolveServerModule) are exercised. Manifest
 * claims (settings, commands) read products/renown-vscode/package.json
 * directly. AI-surface claims (§8) grep the real renown-mcp/renown-embed
 * source for the symbols the guide names, and grep the extension's own
 * source to confirm it calls neither package today.
 */
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { mock } from "bun:test";

import { extractClaimIds, type ClaimContext, type ClaimCheck, type ClaimResult } from "./doc-claims.ts";

export { extractClaimIds };
export type { ClaimContext, ClaimCheck, ClaimResult };

export async function runVscodeClaims(ids: readonly string[], ctx: ClaimContext): Promise<readonly ClaimResult[]> {
  const byId = new Map(VSCODE_CLAIMS.map((check) => [check.id, check] as const));
  const results: ClaimResult[] = [];
  for (const id of ids) {
    const check = byId.get(id);
    if (check === undefined) {
      results.push({ id, pass: false, detail: `no checker is registered in VSCODE_CLAIMS for ${id}` });
      continue;
    }
    try {
      results.push(await check.run(ctx));
    } catch (error) {
      results.push({ id, pass: false, detail: error instanceof Error ? error.message : String(error) });
    }
  }
  return results;
}

// ─── Product locations, resolved off THIS file's own URL (r4 §0.4-style: no
// cross-import of package internals, plain relative paths only) ───────────

const PRODUCT_REL = "products/renown-vscode";
const MCP_SRC_REL = "packages/renown-mcp/src";
const EMBED_SRC_REL = "packages/renown-embed/src";
const GUIDE_REL = `${PRODUCT_REL}/docs/user-guide.md`;

function productPath(repoRoot: string, ...parts: string[]): string {
  return join(repoRoot, PRODUCT_REL, ...parts);
}

function readManifest(repoRoot: string): {
  readonly version: string;
  readonly name: string;
  readonly displayName: string;
  readonly main: string;
  readonly engines: { readonly vscode: string };
  readonly activationEvents: readonly string[];
  readonly contributes: {
    readonly commands: readonly { command: string; title: string }[];
    readonly configuration: { properties: Record<string, { type: string; default: unknown; description: string }> };
    readonly viewsContainers?: { readonly secondarySidebar?: readonly { id: string; title: string; icon: string }[] };
    readonly views?: Record<string, readonly { id: string; name: string; type?: string }[]>;
    readonly menus?: Record<string, readonly { command: string; when?: string }[]>;
    readonly customEditors?: readonly { viewType: string; displayName: string; priority: string; selector: readonly { filenamePattern: string }[] }[];
  };
} {
  const path = productPath(repoRoot, "package.json");
  return JSON.parse(readFileSync(path, "utf8")) as ReturnType<typeof readManifest>;
}

// ─── The pinned mock seam (verbatim in shape to test/extension.test.ts) ──────

interface StatusBar { alignment: unknown; text: string; tooltip: string; shown: number }
interface Panel { viewType: string; column: unknown; webview: { html: string } }
interface OutputChannel { name: string; chunks: string[]; shown: number }
interface UriLike { scheme: string; fsPath: string; path: string; toString(): string }
interface FolderLike { uri: UriLike; name: string; index: number }
interface EditorLike {
  document: { uri: UriLike; languageId: string };
  selection: { active: { line: number; character: number } };
}

const registeredCommands = new Map<string, (...args: unknown[]) => unknown>();
const statusBars: StatusBar[] = [];
const panels: Panel[] = [];
const infoMessages: string[] = [];
const warningMessages: string[] = [];
const errorMessages: string[] = [];
const outputChannels: OutputChannel[] = [];
const configValues = new Map<string, unknown>();
let workspaceFolders: FolderLike[] | undefined;
let activeEditor: EditorLike | undefined;

const TransportKind = { stdio: 90, ipc: 91, pipe: 92, socket: 93 };

function fileUri(fsPath: string): UriLike {
  return { scheme: "file", fsPath, path: fsPath, toString: () => `file://${fsPath}` };
}
function folder(fsPath: string, index = 0): FolderLike {
  return { uri: fileUri(fsPath), name: fsPath.split("/").pop() ?? fsPath, index };
}
function defaultEditor(): EditorLike {
  return {
    document: { uri: fileUri("/corpus/docs/notes.md"), languageId: "markdown" },
    selection: { active: { line: 2, character: 5 } },
  };
}
function channelText(channel: OutputChannel): string {
  return channel.chunks.join("");
}

class FakeLanguageClient {
  static instances: FakeLanguageClient[] = [];
  started = 0;
  stopped = 0;
  readonly lifecycle: string[] = [];
  readonly requests: { method: string; params: unknown }[] = [];
  readonly notificationHandlers = new Map<string, (params: unknown) => void>();
  responder: (method: string, params: unknown) => Promise<unknown> = async () => null;

  constructor(
    readonly id: string,
    readonly name: string,
    readonly serverOptions: Record<string, { module?: string; transport?: unknown; runtime?: string }>,
    readonly clientOptions: {
      documentSelector?: unknown;
      workspaceFolder?: { uri: { fsPath: string }; name?: string; index?: number };
      middleware?: {
        provideCompletionItem?: (
          document: unknown,
          position: unknown,
          context: unknown,
          token: unknown,
          next: (document: unknown, position: unknown, context: unknown, token: unknown) => unknown,
        ) => unknown;
      };
    },
  ) {
    FakeLanguageClient.instances.push(this);
  }
  start(): Promise<void> { this.started += 1; this.lifecycle.push("start"); return Promise.resolve(); }
  stop(): Promise<void> { this.stopped += 1; this.lifecycle.push("stop"); return Promise.resolve(); }
  onNotification(method: string, handler: (params: unknown) => void): { dispose(): void } {
    this.notificationHandlers.set(method, handler);
    return { dispose: () => undefined };
  }
  sendRequest(method: string, params: unknown): Promise<unknown> {
    this.requests.push({ method, params });
    return this.responder(method, params);
  }
}

mock.module("vscode", () => ({
  window: {
    createStatusBarItem: (alignment?: unknown) => {
      const bar: StatusBar & { show(): void; hide(): void; dispose(): void } = {
        alignment, text: "", tooltip: "", shown: 0,
        show() { this.shown += 1; }, hide: () => undefined, dispose: () => undefined,
      };
      statusBars.push(bar);
      return bar;
    },
    createWebviewPanel: (viewType: string, _title: string, column: unknown) => {
      const panel = { viewType, column, webview: { html: "" }, reveal: () => undefined, dispose: () => undefined };
      panels.push(panel);
      return panel;
    },
    registerWebviewViewProvider: () => ({ dispose: () => undefined }),
    onDidChangeActiveTextEditor: () => ({ dispose: () => undefined }),
    createOutputChannel: (name: string) => {
      const channel: OutputChannel & {
        appendLine(v: string): void; append(v: string): void; replace(v: string): void; clear(): void;
        show(p?: unknown): void; hide(): void; dispose(): void;
      } = {
        name, chunks: [], shown: 0,
        appendLine(v) { this.chunks.push(`${String(v)}\n`); },
        append(v) { this.chunks.push(String(v)); },
        replace(v) { this.chunks.length = 0; this.chunks.push(String(v)); },
        clear() { this.chunks.length = 0; },
        show() { this.shown += 1; }, hide: () => undefined, dispose: () => undefined,
      };
      outputChannels.push(channel);
      return channel;
    },
    showInformationMessage: (message: string) => { infoMessages.push(message); return Promise.resolve(undefined); },
    showWarningMessage: (message: string) => { warningMessages.push(message); return Promise.resolve(undefined); },
    showErrorMessage: (message: string) => { errorMessages.push(message); return Promise.resolve(undefined); },
    get activeTextEditor() { return activeEditor; },
  },
  commands: {
    registerCommand: (id: string, handler: (...args: unknown[]) => unknown) => {
      registeredCommands.set(id, handler);
      return { dispose: () => undefined };
    },
    executeCommand: () => Promise.resolve(undefined),
  },
  workspace: {
    get workspaceFolders() { return workspaceFolders; },
    onDidChangeTextDocument: () => ({ dispose: () => undefined }),
    fs: { isWritableFileSystem: () => true },
    getConfiguration: (section?: string) => {
      const prefix = section === undefined || section === "" ? "" : `${section}.`;
      return {
        get: (key: string, fallback?: unknown) => {
          const full = `${prefix}${key}`;
          if (configValues.has(full)) return configValues.get(full);
          if (configValues.has(key)) return configValues.get(key);
          return fallback;
        },
        has: (key: string) => configValues.has(`${prefix}${key}`) || configValues.has(key),
        inspect: () => undefined,
        update: () => Promise.resolve(undefined),
      };
    },
  },
  Uri: { file: (fsPath: string) => fileUri(fsPath) },
  StatusBarAlignment: { Left: 1, Right: 2 },
  ViewColumn: { Beside: -2 },
}));

mock.module("vscode-languageclient/node", () => ({ TransportKind, LanguageClient: FakeLanguageClient }));

function reset(rootWithRegistry: string): void {
  registeredCommands.clear();
  statusBars.length = 0;
  panels.length = 0;
  infoMessages.length = 0;
  warningMessages.length = 0;
  errorMessages.length = 0;
  outputChannels.length = 0;
  configValues.clear();
  workspaceFolders = [folder(rootWithRegistry)];
  activeEditor = defaultEditor();
  FakeLanguageClient.instances.length = 0;
}

interface ExtensionModule {
  activate(context: unknown): Promise<{ client: FakeLanguageClient } | undefined>;
  RENOWN_DOCUMENT_SELECTOR: readonly { scheme: string; language: string }[];
  resolveServerModule(settings: { serverPath: string }, env: Readonly<Record<string, string | undefined>>, bundled: string): string;
  resolveCorpusRoot(
    settings: { corpusRoot: string },
    workspaceFolderFsPath: string | undefined,
    exists: (path: string) => boolean,
  ): { root: string | null; warning: string | null };
}

let extensionModulePromise: Promise<ExtensionModule> | null = null;
function extensionModule(repoRoot: string): Promise<ExtensionModule> {
  extensionModulePromise ??= import(`file://${productPath(repoRoot, "src", "extension.ts")}`) as unknown as Promise<ExtensionModule>;
  return extensionModulePromise;
}

function fakeContext(): { subscriptions: unknown[]; asAbsolutePath: (p: string) => string } {
  return { subscriptions: [], asAbsolutePath: (p: string) => join("/ext-root", p) };
}

/** A fresh, hermetic tag corpus in a temp dir -- never the repo tree (r4 style). */
let registryCorpusMemo: string | null = null;
function corpusWithRegistry(): string {
  registryCorpusMemo ??= (() => {
    const root = mkdtempSync(join(tmpdir(), "vsc-doc-claim-corpus-"));
    writeFileSync(join(root, "renown-registry.json"), JSON.stringify({ schemaVersion: "renown/registry@2", tags: {} }));
    return root;
  })();
  return registryCorpusMemo;
}
function emptyDirWithoutRegistry(): string {
  return mkdtempSync(join(tmpdir(), "vsc-doc-claim-empty-"));
}

async function activateWith(
  repoRoot: string,
  setup: () => void,
): Promise<{ client: FakeLanguageClient; context: ReturnType<typeof fakeContext> }> {
  reset(corpusWithRegistry());
  setup();
  const m = await extensionModule(repoRoot);
  const context = fakeContext();
  const result = await m.activate(context);
  const client = FakeLanguageClient.instances.at(-1);
  if (client === undefined || result === undefined) throw new Error("vacuity: activate() produced no LanguageClient");
  return { client, context };
}

async function until(predicate: () => boolean, label: string, timeout = 2_000): Promise<void> {
  const start = Date.now();
  while (!predicate()) {
    if (Date.now() - start > timeout) throw new Error(`timed out waiting for ${label}`);
    await new Promise((r) => setTimeout(r, 5));
  }
}

// ════════════════════════════════════════════════════════════════════════════
// §2 install + document reach + registry sentinel
// ════════════════════════════════════════════════════════════════════════════

const MANIFEST_CLAIMS: readonly ClaimCheck[] = [
  {
    id: "VSC-REACH-1",
    async run(ctx) {
      const manifest = readManifest(ctx.repoRoot);
      const expected = [
        "workspaceContains:**/renown-registry.json",
        "onLanguage:markdown",
        "onLanguage:plaintext",
        "onLanguage:renown",
        "onLanguage:typescript",
        "onLanguage:typescriptreact",
        "onLanguage:javascript",
        "onLanguage:javascriptreact",
        "onLanguage:python",
        "onFileSystem:reknown-rnd",
        "onCustomEditor:renown.rndDocument",
      ];
      if (JSON.stringify(manifest.activationEvents) !== JSON.stringify(expected)) {
        return { id: "VSC-REACH-1", pass: false, detail: `package.json activationEvents = ${JSON.stringify(manifest.activationEvents)}, expected ${JSON.stringify(expected)}` };
      }
      const m = await extensionModule(ctx.repoRoot);
      const selector = m.RENOWN_DOCUMENT_SELECTOR;
      const expectedSelector = [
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
      if (JSON.stringify(selector) !== JSON.stringify(expectedSelector)) {
        return { id: "VSC-REACH-1", pass: false, detail: `RENOWN_DOCUMENT_SELECTOR = ${JSON.stringify(selector)}, expected ${JSON.stringify(expectedSelector)}` };
      }
      return { id: "VSC-REACH-1", pass: true, detail: "package.json and RENOWN_DOCUMENT_SELECTOR cover native prose, canonical TypeScript/JavaScript/Python hosts, and the writable reknown-rnd projection" };
    },
  },
  {
    id: "VSC-INSTALL-1",
    run(ctx) {
      const manifest = readManifest(ctx.repoRoot);
      if (manifest.displayName !== "Renown") {
        return Promise.resolve({ id: "VSC-INSTALL-1", pass: false, detail: `package.json displayName is "${manifest.displayName}", expected "Renown"` });
      }
      const vsix = productPath(ctx.repoRoot, "renown-vscode.vsix");
      if (!existsSync(vsix)) {
        return Promise.resolve({ id: "VSC-INSTALL-1", pass: false, detail: `no packaged artifact at ${vsix} -- "Install from VSIX..." would have nothing to install` });
      }
      const mainRel = manifest.main.replace(/^\.\//, "");
      const mainPath = productPath(ctx.repoRoot, ...mainRel.split("/"));
      if (!existsSync(mainPath)) {
        return Promise.resolve({ id: "VSC-INSTALL-1", pass: false, detail: `package.json main "${manifest.main}" does not exist at ${mainPath} -- the packaged extension would fail to activate` });
      }
      return Promise.resolve({
        id: "VSC-INSTALL-1",
        pass: true,
        detail: `package.json displayName is exactly "Renown", the packaged ${vsix} exists, and its declared entry point ${manifest.main} exists inside the package`,
      });
    },
  },
  {
    id: "VSC-REGISTRY-1",
    async run(ctx) {
      reset(emptyDirWithoutRegistry());
      const root = workspaceFolders?.[0]?.uri.fsPath;
      if (root === undefined) return { id: "VSC-REGISTRY-1", pass: false, detail: "vacuity: no workspace folder was set up for the sentinel check" };
      activeEditor = {
        document: { uri: fileUri(join(root, "draft.rn")), languageId: "renown" },
        selection: { active: { line: 0, character: 0 } },
      };
      const m = await extensionModule(ctx.repoRoot);
      await m.activate(fakeContext());
      if (warningMessages.length !== 1) {
        return { id: "VSC-REGISTRY-1", pass: false, detail: `activating over a folder with no renown-registry.json produced ${String(warningMessages.length)} warning(s), expected exactly 1: ${JSON.stringify(warningMessages)}` };
      }
      const msg = warningMessages[0]!;
      if (!msg.includes("renown-registry.json") || !msg.includes(root) || !msg.includes("renown.corpusRoot")) {
        return { id: "VSC-REGISTRY-1", pass: false, detail: `the sentinel warning did not name renown-registry.json, the resolved root, and renown.corpusRoot together: "${msg}"` };
      }
      const ordinaryRoot = emptyDirWithoutRegistry();
      reset(ordinaryRoot);
      activeEditor = {
        document: { uri: fileUri(join(ordinaryRoot, "README.md")), languageId: "markdown" },
        selection: { active: { line: 0, character: 0 } },
      };
      await m.activate(fakeContext());
      if (warningMessages.length !== 0 || FakeLanguageClient.instances.length !== 0) {
        return { id: "VSC-REGISTRY-1", pass: false, detail: `ordinary Markdown activation was not silent: warnings=${JSON.stringify(warningMessages)} clients=${String(FakeLanguageClient.instances.length)}` };
      }
      return { id: "VSC-REGISTRY-1", pass: true, detail: `native .rn activation over ${root} produced the actionable warning while ordinary Markdown without a registry stayed silent` };
    },
  },
  {
    id: "VSC-CORPUS-1",
    async run(ctx) {
      const root = corpusWithRegistry();
      const { client } = await activateWith(ctx.repoRoot, () => undefined);
      if (client.clientOptions.workspaceFolder?.uri.fsPath !== root) {
        return { id: "VSC-CORPUS-1", pass: false, detail: `with renown.corpusRoot unset, the client rooted at "${String(client.clientOptions.workspaceFolder?.uri.fsPath)}", expected the open folder "${root}"` };
      }
      if (warningMessages.length !== 0) return { id: "VSC-CORPUS-1", pass: false, detail: `unexpected warning(s) on a clean activation: ${JSON.stringify(warningMessages)}` };
      return { id: "VSC-CORPUS-1", pass: true, detail: `renown.corpusRoot unset resolved to the open folder ${root}, with no warning` };
    },
  },
];

// ════════════════════════════════════════════════════════════════════════════
// §5 the entity card command
// ════════════════════════════════════════════════════════════════════════════

const CARD_CLAIMS: readonly ClaimCheck[] = [
  {
    id: "VSC-CMD-SHOWCARD-1",
    async run(ctx) {
      const { client } = await activateWith(ctx.repoRoot, () => undefined);
      client.responder = async (method) =>
        method === "renown/card"
          ? { handle: "e_customer-name", path: "entities/e_customer-name.rn", activeVersion: "def-v2", definitionText: "The buyer named on the order.", frozen: false, driftKinds: [] }
          : null;
      const showCard = registeredCommands.get("renown.showCard");
      if (showCard === undefined) return { id: "VSC-CMD-SHOWCARD-1", pass: false, detail: "vacuity: renown.showCard is not registered" };
      await showCard();
      if (panels.length !== 1) return { id: "VSC-CMD-SHOWCARD-1", pass: false, detail: `expected exactly one panel, got ${String(panels.length)}` };
      const html = panels[0]!.webview.html;
      for (const needle of ["e_customer-name", "def-v2", "The buyer named on the order."]) {
        if (!html.includes(needle)) return { id: "VSC-CMD-SHOWCARD-1", pass: false, detail: `panel HTML is missing "${needle}": ${html}` };
      }
      return { id: "VSC-CMD-SHOWCARD-1", pass: true, detail: "Show Entity Card opened one panel naming the handle, its active version, and its definition text" };
    },
  },
  {
    id: "VSC-CMD-SHOWCARD-2",
    async run(ctx) {
      const { client } = await activateWith(ctx.repoRoot, () => undefined);
      client.responder = async () => null;
      const showCard = registeredCommands.get("renown.showCard");
      if (showCard === undefined) return { id: "VSC-CMD-SHOWCARD-2", pass: false, detail: "vacuity: renown.showCard is not registered" };
      await showCard();
      if (panels.length !== 0) return { id: "VSC-CMD-SHOWCARD-2", pass: false, detail: `a null card still opened ${String(panels.length)} panel(s)` };
      if (!infoMessages.includes("No entity card at cursor")) {
        return { id: "VSC-CMD-SHOWCARD-2", pass: false, detail: `expected the info message "No entity card at cursor", got ${JSON.stringify(infoMessages)}` };
      }
      return { id: "VSC-CMD-SHOWCARD-2", pass: true, detail: "a null card result shows 'No entity card at cursor' and opens no panel" };
    },
  },
  {
    id: "VSC-CMD-SHOWCARD-3",
    async run(ctx) {
      await activateWith(ctx.repoRoot, () => undefined);
      activeEditor = undefined;
      infoMessages.length = 0;
      errorMessages.length = 0;
      panels.length = 0;
      const showCard = registeredCommands.get("renown.showCard");
      if (showCard === undefined) return { id: "VSC-CMD-SHOWCARD-3", pass: false, detail: "vacuity: renown.showCard is not registered" };
      await showCard();
      const shown = [...infoMessages, ...errorMessages];
      if (panels.length !== 0) return { id: "VSC-CMD-SHOWCARD-3", pass: false, detail: `no active editor still opened ${String(panels.length)} panel(s)` };
      if (shown.length !== 1 || !/editor/i.test(shown[0]!)) {
        return { id: "VSC-CMD-SHOWCARD-3", pass: false, detail: `expected exactly one message naming the missing editor, got ${JSON.stringify(shown)}` };
      }
      return { id: "VSC-CMD-SHOWCARD-3", pass: true, detail: `no active editor produced exactly one visible message naming the condition: "${shown[0]}"` };
    },
  },
];

// ════════════════════════════════════════════════════════════════════════════
// §6 the audit status item and the audit report command
// ════════════════════════════════════════════════════════════════════════════

const AUDIT_OK = {
  ok: true,
  schema: "renown-entities-audit/1",
  receipts: { records: 41, malformed: 1, files: 2 },
  informedUseRate: 0.62,
  rawUses: { count: 12, judged: 3, backlog: [] },
  findings: [{ code: "RN006", message: "undeclared rag occurrence acme-corp" }],
};

const AUDIT_CLAIMS: readonly ClaimCheck[] = [
  {
    id: "VSC-AUDIT-1",
    async run(ctx) {
      const { client } = await activateWith(ctx.repoRoot, () => undefined);
      const bar = statusBars.at(-1);
      if (bar === undefined) return { id: "VSC-AUDIT-1", pass: false, detail: "vacuity: no status bar item was created" };
      const refresh = registeredCommands.get("renown.refreshAudit");
      if (refresh === undefined) return { id: "VSC-AUDIT-1", pass: false, detail: "vacuity: renown.refreshAudit is not registered" };

      client.responder = async (method) => (method === "renown/audit" ? AUDIT_OK : null);
      await refresh();
      await until(() => bar.text === "Renown: 62% informed", "the informed state");

      client.responder = async () => ({ ok: true, schema: "renown-entities-audit/1", receipts: null, informedUseRate: null, rawUses: { count: 0, judged: 0, backlog: [] }, findings: [] });
      await refresh();
      await until(() => bar.text === "Renown: no receipts", "the no-receipts state");

      client.responder = async (method) =>
        method === "renown/audit" ? { ok: false, schema: "renown-entities-audit/1", errors: [{ code: "RL002", message: "router subprocess failed" }] } : null;
      await refresh();
      await until(() => bar.text === "Renown: audit unavailable", "the unavailable state");

      return { id: "VSC-AUDIT-1", pass: true, detail: "the status item rendered all three fixed strings in sequence: 'Renown: 62% informed', 'Renown: no receipts', 'Renown: audit unavailable'" };
    },
  },
  {
    id: "VSC-AUDIT-2",
    async run(ctx) {
      const { client } = await activateWith(ctx.repoRoot, () => undefined);
      const bar = statusBars.at(-1);
      if (bar === undefined) return { id: "VSC-AUDIT-2", pass: false, detail: "vacuity: no status bar item was created" };
      const refresh = registeredCommands.get("renown.refreshAudit");
      if (refresh === undefined) return { id: "VSC-AUDIT-2", pass: false, detail: "vacuity: renown.refreshAudit is not registered" };
      client.responder = async (method) => (method === "renown/audit" ? AUDIT_OK : null);
      await refresh();
      await until(() => bar.tooltip.length > 0, "a rendered tooltip");
      if (bar.tooltip !== "receipts: 41 | raw uses: 12 | findings: 1") {
        return { id: "VSC-AUDIT-2", pass: false, detail: `tooltip = "${bar.tooltip}", expected "receipts: 41 | raw uses: 12 | findings: 1"` };
      }
      return { id: "VSC-AUDIT-2", pass: true, detail: `the tooltip carries the three counts verbatim: "${bar.tooltip}"` };
    },
  },
  {
    id: "VSC-CMD-SHOWAUDIT-1",
    async run(ctx) {
      const { client } = await activateWith(ctx.repoRoot, () => undefined);
      client.responder = async (method) => (method === "renown/audit" ? AUDIT_OK : null);
      const showAudit = registeredCommands.get("renown.showAudit");
      if (showAudit === undefined) return { id: "VSC-CMD-SHOWAUDIT-1", pass: false, detail: "vacuity: renown.showAudit is not registered" };
      await showAudit();
      if (outputChannels.length === 0) return { id: "VSC-CMD-SHOWAUDIT-1", pass: false, detail: "vacuity: no output channel was created" };
      const text = channelText(outputChannels.at(-1)!);
      for (const needle of ["renown-entities-audit/1", "41", "12", "RN006"]) {
        if (!text.includes(needle)) return { id: "VSC-CMD-SHOWAUDIT-1", pass: false, detail: `output channel text is missing "${needle}": ${text}` };
      }
      return { id: "VSC-CMD-SHOWAUDIT-1", pass: true, detail: "Show Audit Report wrote the schema, receipt count, raw-use count, and every finding to the Renown output channel" };
    },
  },
  {
    id: "VSC-CMD-SHOWAUDIT-2",
    async run(ctx) {
      const { client } = await activateWith(ctx.repoRoot, () => undefined);
      const message = "router subprocess failed: exit 2";
      client.responder = async (method) => (method === "renown/audit" ? { ok: false, schema: "renown-entities-audit/1", errors: [{ code: "RL002", message }] } : null);
      const showAudit = registeredCommands.get("renown.showAudit");
      if (showAudit === undefined) return { id: "VSC-CMD-SHOWAUDIT-2", pass: false, detail: "vacuity: renown.showAudit is not registered" };
      let failure: unknown = null;
      try {
        await showAudit();
      } catch (error) {
        failure = error;
      }
      if (failure !== null) return { id: "VSC-CMD-SHOWAUDIT-2", pass: false, detail: `Show Audit Report threw on an ok:false envelope: ${String(failure)}` };
      const text = channelText(outputChannels.at(-1)!);
      if (!text.includes("RL002") || !text.includes(message)) {
        return { id: "VSC-CMD-SHOWAUDIT-2", pass: false, detail: `output channel text did not carry the error code and message verbatim: ${text}` };
      }
      return { id: "VSC-CMD-SHOWAUDIT-2", pass: true, detail: "on an ok:false envelope, Show Audit Report prints the error code and message instead of throwing" };
    },
  },
];

// ════════════════════════════════════════════════════════════════════════════
// §7 settings and troubleshooting
// ════════════════════════════════════════════════════════════════════════════

const SETTINGS_CLAIMS: readonly ClaimCheck[] = [
  {
    id: "VSC-CORPUS-2",
    async run(ctx) {
      const manifest = readManifest(ctx.repoRoot);
      const settings = manifest.contributes.configuration.properties;
      const expected: Record<string, { type: string; default: unknown }> = {
        "renown.corpusRoot": { type: "string", default: "" },
        "renown.receipts.enabled": { type: "boolean", default: true },
        "renown.serverPath": { type: "string", default: "" },
      };
      const missing = Object.keys(expected).filter((key) => settings[key] === undefined);
      if (missing.length > 0) return { id: "VSC-CORPUS-2", pass: false, detail: `package.json is missing setting(s): ${missing.join(", ")}` };
      for (const [key, want] of Object.entries(expected)) {
        const got = settings[key]!;
        if (got.type !== want.type || got.default !== want.default) {
          return { id: "VSC-CORPUS-2", pass: false, detail: `${key} = ${JSON.stringify(got)}, expected type/default ${JSON.stringify(want)}` };
        }
      }
      const m = await extensionModule(ctx.repoRoot);
      const absolute = m.resolveCorpusRoot({ corpusRoot: "/elsewhere/exact" }, "/ws", () => true);
      if (absolute.root !== "/elsewhere/exact" || absolute.warning !== null) {
        return { id: "VSC-CORPUS-2", pass: false, detail: `resolveCorpusRoot with an existing absolute path returned ${JSON.stringify(absolute)}, expected the path used as-is with no warning` };
      }
      return { id: "VSC-CORPUS-2", pass: true, detail: "package.json retains the three foundational settings with their documented types and defaults, and an existing absolute corpus root path is used exactly as typed" };
    },
  },
  {
    id: "VSC-RECEIPTS-1",
    async run(ctx) {
      const document = { uri: { toString: () => "file:///corpus/docs/notes.md" } };
      const position = { line: 2, character: 5 };
      const completionContext = { triggerKind: 1 };
      const token = { isCancellationRequested: false };
      const ITEM: Record<string, unknown> = {
        label: "customer-name",
        kind: 12,
        command: { command: "renown.recordReceipt", title: "record receipt", arguments: [{ handle: "e_customer-name", defVersion: "def-v2", channel: "lsp" }] },
      };

      const enabled = await activateWith(ctx.repoRoot, () => undefined);
      const middlewareOn = enabled.client.clientOptions.middleware?.provideCompletionItem;
      if (middlewareOn === undefined) return { id: "VSC-RECEIPTS-1", pass: false, detail: "vacuity: no completion middleware was installed" };
      const passthrough = (await middlewareOn(document, position, completionContext, token, () => [{ ...ITEM }])) as Record<string, unknown>[];
      if (passthrough[0]?.["command"] === undefined) {
        return { id: "VSC-RECEIPTS-1", pass: false, detail: `receipts enabled (default) stripped 'command' anyway: ${JSON.stringify(passthrough)}` };
      }

      const disabled = await activateWith(ctx.repoRoot, () => { configValues.set("renown.receipts.enabled", false); });
      const middlewareOff = disabled.client.clientOptions.middleware?.provideCompletionItem;
      if (middlewareOff === undefined) return { id: "VSC-RECEIPTS-1", pass: false, detail: "vacuity: no completion middleware was installed (disabled arm)" };
      const stripped = (await middlewareOff(document, position, completionContext, token, () => [{ ...ITEM }])) as Record<string, unknown>[];
      if (Object.hasOwn(stripped[0] ?? {}, "command")) {
        return { id: "VSC-RECEIPTS-1", pass: false, detail: `receipts disabled left 'command' on the item: ${JSON.stringify(stripped)}` };
      }
      if (stripped[0]?.["label"] !== "customer-name") {
        return { id: "VSC-RECEIPTS-1", pass: false, detail: `receipts disabled changed a field other than 'command': ${JSON.stringify(stripped)}` };
      }
      return { id: "VSC-RECEIPTS-1", pass: true, detail: "receipts enabled passes 'command' through untouched; receipts disabled strips only 'command' from an otherwise identical completion item" };
    },
  },
  {
    id: "VSC-CORPUS-3",
    async run(ctx) {
      const missing = join(tmpdir(), "vsc-doc-claim-no-such-corpus-root");
      const { client } = await activateWith(ctx.repoRoot, () => { configValues.set("renown.corpusRoot", missing); });
      if (warningMessages.length !== 1 || !warningMessages[0]!.includes(missing)) {
        return { id: "VSC-CORPUS-3", pass: false, detail: `expected exactly one warning naming "${missing}", got ${JSON.stringify(warningMessages)}` };
      }
      if (client.clientOptions.workspaceFolder?.uri.fsPath !== corpusWithRegistry()) {
        return { id: "VSC-CORPUS-3", pass: false, detail: `expected the client to fall back to the open folder, got "${String(client.clientOptions.workspaceFolder?.uri.fsPath)}"` };
      }
      const m = await extensionModule(ctx.repoRoot);
      const pure = m.resolveCorpusRoot({ corpusRoot: "/no-such-root" }, "/ws", () => false);
      if (pure.root !== "/ws" || !pure.warning?.includes("/no-such-root")) {
        return { id: "VSC-CORPUS-3", pass: false, detail: `resolveCorpusRoot with a non-existent path returned ${JSON.stringify(pure)}` };
      }
      return { id: "VSC-CORPUS-3", pass: true, detail: `a non-existent renown.corpusRoot produced exactly one warning naming "${missing}" and the client still started at the open folder` };
    },
  },
  {
    id: "VSC-CMD-RESTART-1",
    async run(ctx) {
      const { client } = await activateWith(ctx.repoRoot, () => undefined);
      if (JSON.stringify(client.lifecycle) !== JSON.stringify(["start"])) {
        return { id: "VSC-CMD-RESTART-1", pass: false, detail: `lifecycle after activation = ${JSON.stringify(client.lifecycle)}, expected ["start"]` };
      }
      const restart = registeredCommands.get("renown.restartServer");
      if (restart === undefined) return { id: "VSC-CMD-RESTART-1", pass: false, detail: "vacuity: renown.restartServer is not registered" };
      await restart();
      if (JSON.stringify(client.lifecycle) !== JSON.stringify(["start", "stop", "start"])) {
        return { id: "VSC-CMD-RESTART-1", pass: false, detail: `lifecycle after restart = ${JSON.stringify(client.lifecycle)}, expected ["start","stop","start"]` };
      }
      return { id: "VSC-CMD-RESTART-1", pass: true, detail: "Restart Language Server stops then starts the same client, in that order: [start, stop, start]" };
    },
  },
];

// ════════════════════════════════════════════════════════════════════════════
// §8 the optional AI chapter -- traceability to real source, and the honest
// "nothing calls it today" half
// ════════════════════════════════════════════════════════════════════════════

function readGuide(repoRoot: string): string {
  return readFileSync(join(repoRoot, GUIDE_REL), "utf8");
}
function chapter9(repoRoot: string): string {
  const guide = readGuide(repoRoot);
  const start = guide.indexOf("## 9.");
  const end = guide.indexOf("## 10.");
  if (start === -1 || end === -1) throw new Error("user-guide.md is missing '## 9.' or '## 10.' -- chapter 9 could not be sliced out for the AI-surface checks");
  return guide.slice(start, end);
}
function readSrc(repoRoot: string, ...parts: string[]): string {
  return readFileSync(join(repoRoot, PRODUCT_REL, "src", ...parts), "utf8");
}

const AI_CLAIMS: readonly ClaimCheck[] = [
  {
    id: "VSC-AI-1",
    run(ctx) {
      const extensionSrc = readSrc(ctx.repoRoot, "extension.ts");
      const serverMainSrc = readSrc(ctx.repoRoot, "server-main.ts");
      const combined = `${extensionSrc}\n${serverMainSrc}`;
      const forbiddenImportPattern = /from\s+["']@soverain\/renown-(mcp|embed)["']/;
      if (forbiddenImportPattern.test(combined)) {
        return Promise.resolve({ id: "VSC-AI-1", pass: false, detail: "the extension's own source imports @soverain/renown-mcp or @soverain/renown-embed, contradicting the 'no code in this extension calls' claim" });
      }
      const networkCallPattern = /https?:\/\/(api\.openai\.com|api\.anthropic\.com|generativelanguage\.googleapis\.com)/i;
      if (networkCallPattern.test(combined)) {
        return Promise.resolve({ id: "VSC-AI-1", pass: false, detail: "the extension's own source contains a literal call target for a hosted model API" });
      }
      return Promise.resolve({
        id: "VSC-AI-1",
        pass: true,
        detail: "grepped products/renown-vscode/src/extension.ts and src/server-main.ts: neither imports @soverain/renown-mcp or @soverain/renown-embed, and neither names a hosted model API endpoint",
      });
    },
  },
  {
    id: "VSC-AI-2",
    run(ctx) {
      const chapter = chapter9(ctx.repoRoot);
      const namedTools = [...chapter.matchAll(/`([a-z]+)`/g)]
        .map((m) => m[1]!)
        .filter((name) => ["ast", "check", "compile", "query", "definition", "entities", "judge"].includes(name));
      const uniqueNamed = [...new Set(namedTools)];
      if (uniqueNamed.length !== 7) {
        return Promise.resolve({ id: "VSC-AI-2", pass: false, detail: `chapter 8 names ${String(uniqueNamed.length)} of the 7 expected MCP tool ids in backticks: ${JSON.stringify(uniqueNamed)}` });
      }
      const serverSrc = readFileSync(join(ctx.repoRoot, MCP_SRC_REL, "server.ts"), "utf8");
      const identitySrc = readFileSync(join(ctx.repoRoot, MCP_SRC_REL, "identity-tools.ts"), "utf8");
      const combined = `${serverSrc}\n${identitySrc}`;
      const missing = uniqueNamed.filter((name) => !new RegExp(`name:\\s*"${name}"`).test(combined));
      if (missing.length > 0) {
        return Promise.resolve({ id: "VSC-AI-2", pass: false, detail: `chapter 8 names tool id(s) not found as a registered 'name: "<id>"' in packages/renown-mcp/src: ${missing.join(", ")}` });
      }
      if (!/renown mcp/.test(chapter)) {
        return Promise.resolve({ id: "VSC-AI-2", pass: false, detail: "chapter 8 does not name the 'renown mcp' surface it is describing" });
      }
      const extensionSrc = readSrc(ctx.repoRoot, "extension.ts");
      if (/renown\s*mcp|@soverain\/renown-mcp/i.test(extensionSrc)) {
        return Promise.resolve({ id: "VSC-AI-2", pass: false, detail: "the extension's own source already references the MCP surface, so 'not called by this extension today' would be false" });
      }
      return Promise.resolve({
        id: "VSC-AI-2",
        pass: true,
        detail: `all 7 MCP tool ids named in chapter 8 (${uniqueNamed.join(", ")}) are real 'name: "..."' registrations in packages/renown-mcp/src, and the extension's own source calls none of them`,
      });
    },
  },
  {
    id: "VSC-AI-3",
    run(ctx) {
      const chapter = chapter9(ctx.repoRoot);
      if (!chapter.includes("@soverain/renown-embed")) {
        return Promise.resolve({ id: "VSC-AI-3", pass: false, detail: "chapter 8 does not name the @soverain/renown-embed package it is describing" });
      }
      const manifestSrc = readFileSync(join(ctx.repoRoot, EMBED_SRC_REL, "manifest.ts"), "utf8");
      if (!/CHAR_NGRAM_MODEL_ID.*=.*"soverain-char-ngram"/.test(manifestSrc)) {
        return Promise.resolve({ id: "VSC-AI-3", pass: false, detail: "packages/renown-embed/src/manifest.ts no longer declares CHAR_NGRAM_MODEL_ID = 'soverain-char-ngram' -- the 'exactly one, non-learning provider' claim needs re-grounding" });
      }
      const providerCount = [...manifestSrc.matchAll(/^export const \w+_MODEL_ID:/gm)].length;
      if (providerCount !== 1) {
        return Promise.resolve({ id: "VSC-AI-3", pass: false, detail: `packages/renown-embed/src/manifest.ts declares ${String(providerCount)} *_MODEL_ID constant(s), expected exactly 1 (the 'today it ships exactly one provider' claim)` });
      }
      return Promise.resolve({
        id: "VSC-AI-3",
        pass: true,
        detail: "chapter 8 names @soverain/renown-embed; its manifest source declares exactly one model id, CHAR_NGRAM_MODEL_ID = 'soverain-char-ngram', a fixed non-learning method",
      });
    },
  },
];

// ════════════════════════════════════════════════════════════════════════════
// §4 the write-time typing sugar -- a keyboard affordance only. Each checker
// drives the pure decision in products/renown-vscode/src/sugar.ts and asserts
// that what lands in the buffer is canonical renown, so the file on disk stays
// exactly what the CLI already accepts.
// ════════════════════════════════════════════════════════════════════════════

/** Applies one keystroke to a `|`-marked buffer and re-marks the cursor. */
function typeInto(
  sugarEditFor: (text: string, offset: number, typed: string) => { start: number; end: number; newText: string; cursor: number } | null,
  before: string,
  typed: string,
): string {
  const at = before.indexOf("|");
  const clean = before.replace("|", "");
  const text = clean.slice(0, at) + typed + clean.slice(at);
  const edit = sugarEditFor(text, at, typed);
  if (edit === null) return text.slice(0, at + 1) + "|" + text.slice(at + 1);
  const out = text.slice(0, edit.start) + edit.newText + text.slice(edit.end);
  return out.slice(0, edit.cursor) + "|" + out.slice(edit.cursor);
}

async function loadSugar(): Promise<(text: string, offset: number, typed: string) => { start: number; end: number; newText: string; cursor: number } | null> {
  const module = (await import("../../products/renown-vscode/src/sugar.ts")) as {
    sugarEditFor: (text: string, offset: number, typed: string) => { start: number; end: number; newText: string; cursor: number } | null;
  };
  return module.sugarEditFor;
}

const SUGAR_CLAIMS: readonly ClaimCheck[] = [
  {
    id: "VSC-SUGAR-1",
    async run(): Promise<ClaimResult> {
      const sugarEditFor = await loadSugar();
      const got = typeInto(sugarEditFor, "The buyer| signed", "^");
      const want = "The {<buyer ^|>} signed";
      if (got !== want) return { id: "VSC-SUGAR-1", pass: false, detail: `word scope produced ${JSON.stringify(got)}, expected ${JSON.stringify(want)}` };
      const untouched = typeInto(sugarEditFor, "Notes. |", "^");
      if (untouched !== "Notes. ^|") return { id: "VSC-SUGAR-1", pass: false, detail: `a caret with no word before it was rewritten to ${JSON.stringify(untouched)}` };
      return { id: "VSC-SUGAR-1", pass: true, detail: "a caret typed straight after a word wraps that one word as a sequence; a caret with no word before it is left alone" };
    },
  },
  {
    id: "VSC-SUGAR-2",
    async run(): Promise<ClaimResult> {
      const sugarEditFor = await loadSugar();
      const got = typeInto(sugarEditFor, "Acme signed the renewal,|", "^");
      const want = "{<Acme signed the renewal ^|>}";
      if (got !== want) return { id: "VSC-SUGAR-2", pass: false, detail: `line scope produced ${JSON.stringify(got)}, expected ${JSON.stringify(want)}` };
      const second = typeInto(sugarEditFor, "First line.\nSecond line,|", "^");
      if (second !== "First line.\n{<Second line ^|>}") return { id: "VSC-SUGAR-2", pass: false, detail: `line scope crossed a line boundary: ${JSON.stringify(second)}` };
      return { id: "VSC-SUGAR-2", pass: true, detail: "a comma then a caret wraps the current line as a sequence, and never reaches past the line start" };
    },
  },
  {
    id: "VSC-SUGAR-3",
    async run(): Promise<ClaimResult> {
      const sugarEditFor = await loadSugar();
      const opened = typeInto(sugarEditFor, "Notes. |", "[");
      if (opened !== "Notes. {<|>}") return { id: "VSC-SUGAR-3", pass: false, detail: `a square bracket produced ${JSON.stringify(opened)}` };
      const modifier = typeInto(sugarEditFor, "{<Acme. ^prop_x,confidence|>}", "[");
      if (modifier !== "{<Acme. ^prop_x,confidence[|>}") return { id: "VSC-SUGAR-3", pass: false, detail: `a square bracket inside a sequence was rewritten: ${JSON.stringify(modifier)}` };
      const closedModifier = typeInto(sugarEditFor, "{<Acme. ^prop_x,confidence[0.8|>}", "]");
      if (closedModifier !== "{<Acme. ^prop_x,confidence[0.8]|>}") return { id: "VSC-SUGAR-3", pass: false, detail: `a closing bracket ate an open modifier: ${JSON.stringify(closedModifier)}` };
      const closedSequence = typeInto(sugarEditFor, "{<Acme signed. ^e_acme-corp|>}", "]");
      if (closedSequence !== "{<Acme signed. ^e_acme-corp>}|") return { id: "VSC-SUGAR-3", pass: false, detail: `a closing bracket did not step over the sequence close: ${JSON.stringify(closedSequence)}` };
      return { id: "VSC-SUGAR-3", pass: true, detail: "a square bracket opens a sequence outside one and stays a scalar modifier inside one; a closing bracket closes the modifier first, the sequence second" };
    },
  },
  {
    id: "VSC-SUGAR-4",
    async run(): Promise<ClaimResult> {
      const module = (await import("../../products/renown-vscode/src/sugar.ts")) as {
        desugarListLine: (line: string) => { text: string; coined: readonly string[] } | null;
      };
      const listed = module.desugarListLine("Haven't you seen the movie?; christian, comedy, clever, recursive");
      const want = "{<Haven't you seen the movie? ^christian ^comedy ^clever ^recursive>}";
      if (listed?.text !== want) return { id: "VSC-SUGAR-4", pass: false, detail: `rag list produced ${JSON.stringify(listed?.text)}, expected ${JSON.stringify(want)}` };
      const phrase = module.desugarListLine("The deal closed.; e_acme-corp, high confidence in the outcome");
      if (phrase?.text !== "{<The deal closed. ^e_acme-corp ^high-confidence-in-the-outcome>}") {
        return { id: "VSC-SUGAR-4", pass: false, detail: `a phrase was not coined into a rag name: ${JSON.stringify(phrase?.text)}` };
      }
      if (JSON.stringify(phrase.coined) !== JSON.stringify(["high-confidence-in-the-outcome"])) {
        return { id: "VSC-SUGAR-4", pass: false, detail: `coined names = ${JSON.stringify(phrase.coined)}, expected the one phrase` };
      }
      if (module.desugarListLine("{<Already canonical. ^e_acme-corp>}") !== null) {
        return { id: "VSC-SUGAR-4", pass: false, detail: "an already-canonical line was rewritten a second time" };
      }
      return { id: "VSC-SUGAR-4", pass: true, detail: "punctuation then a semicolon turns a comma list into space-separated rags on one sequence; a multi-word phrase is coined into a rag name and reported for resolution" };
    },
  },
];


// ─── §8 (Optional): grammar v2, coining, versions, the panel, the git gate ──

interface SugarV2Module {
  desugarLine(line: string): { text: string; coined: readonly string[] } | null;
  wrapDocument(text: string, documentId: string): { text: string; changed: boolean; coined: readonly string[] };
  isEntityCardSource(text: string): boolean;
  isStructuralLine(line: string): boolean;
}
function sugarV2Module(repoRoot: string): Promise<SugarV2Module> {
  return import(`file://${productPath(repoRoot, "src", "sugar.ts")}`) as unknown as Promise<SugarV2Module>;
}

interface RegistryWriteModule {
  coinRag(corpusRoot: string, handle: string, kind: string | null): { ok: boolean; message?: string };
  mintDefinitionVersion(
    corpusRoot: string,
    handle: string,
    cardRelPath: string,
    text: string,
    editKind?: string | null,
  ): { ok: boolean; version?: number; supersededVersion?: number | null; message?: string };
}
function registryWriteModule(repoRoot: string): Promise<RegistryWriteModule> {
  return import(`file://${productPath(repoRoot, "src", "registry-write.ts")}`) as unknown as Promise<RegistryWriteModule>;
}

interface GitGateModule {
  checkGitGate(corpusRoot: string): { insideRepo: boolean; message: string | null };
}
function gitGateModule(repoRoot: string): Promise<GitGateModule> {
  return import(`file://${productPath(repoRoot, "src", "git-gate.ts")}`) as unknown as Promise<GitGateModule>;
}

interface ResolutionPanelModule {
  computePanelRows(
    corpusRoot: string,
    documentAbsPath: string,
    documentText: string,
    env: Readonly<Record<string, string | undefined>>,
  ): { ok: boolean; rows?: readonly { handle: string; status: string }[]; message?: string };
  saveResolutionPanel(
    corpusRoot: string,
    documentAbsPath: string,
    documentText: string,
    request: { handle: string; definitionText: string },
    env: Readonly<Record<string, string | undefined>>,
  ): { ok: boolean; version?: number; message?: string };
}
function resolutionPanelModule(repoRoot: string): Promise<ResolutionPanelModule> {
  return import(`file://${productPath(repoRoot, "src", "resolution-panel.ts")}`) as unknown as Promise<ResolutionPanelModule>;
}

interface VersionLensModule {
  buildVersionLens(
    corpusRoot: string,
    documentAbsPath: string,
    documentText: string,
    env: Readonly<Record<string, string | undefined>>,
  ): { ok: boolean; occurrences?: readonly { handle: string; writeTimeVersion: number | null; currentVersion: number | null; versions: readonly { n: number; text: string; active: boolean }[] }[]; message?: string };
  selectVersionText(
    occurrence: { writeTimeVersion: number | null; currentVersion: number | null; versions: readonly { n: number; text: string; active: boolean }[] },
    choice: { kind: string; n?: number },
  ): { n: number; text: string } | null;
}
function versionLensModule(repoRoot: string): Promise<VersionLensModule> {
  return import(`file://${productPath(repoRoot, "src", "version-lens.ts")}`) as unknown as Promise<VersionLensModule>;
}

function freshDir(prefix: string): string {
  return mkdtempSync(join(tmpdir(), prefix));
}

function gitInit(root: string): void {
  const env = { ...process.env, HOME: root, GIT_CONFIG_NOSYSTEM: "1" };
  spawnSync("git", ["-C", root, "init", "--quiet"], { encoding: "utf8", env });
  spawnSync("git", ["-C", root, "config", "--local", "user.name", "VSC E2E"], { encoding: "utf8", env });
  spawnSync("git", ["-C", root, "config", "--local", "user.email", "vsc-e2e@soverain.invalid"], { encoding: "utf8", env });
  spawnSync("git", ["-C", root, "-c", "commit.gpgsign=false", "-c", "user.name=VSC E2E", "-c", "user.email=vsc-e2e@soverain.invalid", "add", "-A"], { encoding: "utf8", env });
  spawnSync("git", ["-C", root, "-c", "commit.gpgsign=false", "-c", "user.name=VSC E2E", "-c", "user.email=vsc-e2e@soverain.invalid", "commit", "--quiet", "-m", "seed"], { encoding: "utf8", env });
}

function gitCommand(root: string, args: readonly string[]): { status: number | null; stdout: string } {
  const env = { ...process.env, HOME: root, GIT_CONFIG_NOSYSTEM: "1" };
  const out = spawnSync("git", ["-C", root, "-c", "commit.gpgsign=false", "-c", "user.name=VSC E2E", "-c", "user.email=vsc-e2e@soverain.invalid", ...args], { encoding: "utf8", env });
  return { status: out.status, stdout: out.stdout };
}

const AUTHORING_V2_CLAIMS: readonly ClaimCheck[] = [
  {
    id: "VSC-AUTHOR-1",
    async run(ctx): Promise<ClaimResult> {
      const module = await sugarV2Module(ctx.repoRoot);
      const wrapped = module.desugarLine("Just a line of prose.");
      const want = "{<Just a line of prose.>}";
      if (wrapped?.text !== want) {
        return { id: "VSC-AUTHOR-1", pass: false, detail: `an untagged line produced ${JSON.stringify(wrapped?.text)}, expected ${JSON.stringify(want)}` };
      }
      return { id: "VSC-AUTHOR-1", pass: true, detail: "an untagged line wraps as its own sequence, same as a tagged one" };
    },
  },
  {
    id: "VSC-AUTHOR-2",
    async run(ctx): Promise<ClaimResult> {
      const module = await sugarV2Module(ctx.repoRoot);
      const wrapped = module.desugarLine("Havent you seen the movie?; christian, comedy, clever, recursive");
      const want = "{<Havent you seen the movie? ^christian ^comedy ^clever ^recursive>}";
      if (wrapped?.text !== want) {
        return { id: "VSC-AUTHOR-2", pass: false, detail: `produced ${JSON.stringify(wrapped?.text)}, expected ${JSON.stringify(want)}` };
      }
      // Every name attaches to the ONE sentence before the terminator, not to unrelated prose earlier on the line.
      const twoLists = module.desugarLine("Two lists?; a, b. Middle prose. Third?; c, d.");
      const wantTwo = "{<Two lists? ^a ^b>} {<Middle prose.>} {<Third? ^c ^d>}";
      if (twoLists?.text !== wantTwo) {
        return { id: "VSC-AUTHOR-2", pass: false, detail: `two lists on one line produced ${JSON.stringify(twoLists?.text)}, expected ${JSON.stringify(wantTwo)}` };
      }
      return { id: "VSC-AUTHOR-2", pass: true, detail: "punctuation then a semicolon attaches its comma list to the one sentence right before it" };
    },
  },
  {
    id: "VSC-AUTHOR-3",
    async run(ctx): Promise<ClaimResult> {
      const module = await sugarV2Module(ctx.repoRoot);
      const wrapped = module.desugarLine("The deal closed.; e_acme-corp, high confidence in the outcome");
      if (wrapped === null || !wrapped.text.includes("^high-confidence-in-the-outcome")) {
        return { id: "VSC-AUTHOR-3", pass: false, detail: `phrase not coined: ${JSON.stringify(wrapped?.text)}` };
      }
      if (JSON.stringify(wrapped.coined) !== JSON.stringify(["high-confidence-in-the-outcome"])) {
        return { id: "VSC-AUTHOR-3", pass: false, detail: `coined = ${JSON.stringify(wrapped.coined)}` };
      }
      return { id: "VSC-AUTHOR-3", pass: true, detail: "a several-word item is combined into one hyphenated name and reported as coined" };
    },
  },
  {
    id: "VSC-AUTHOR-4",
    async run(ctx): Promise<ClaimResult> {
      const module = await sugarV2Module(ctx.repoRoot);
      const documentId = "fixture.rn";
      const fixture = [
        "# A heading here",
        "",
        "- a list line",
        "",
        "```",
        "code with a bare word here",
        "```",
        "",
        "    indented code line",
        "",
        "{<Already canonical. ^e_acme-corp>}",
        "",
        "Ordinary prose that should wrap.",
        "",
      ].join("\n");
      const result = module.wrapDocument(fixture, documentId);
      const lines = fixture.split("\n");
      const outLines = result.text.split("\n");
      const untouchedIndexes = [0, 2, 4, 5, 6, 8, 10];
      for (const i of untouchedIndexes) {
        if (outLines[i] !== lines[i]) {
          return { id: "VSC-AUTHOR-4", pass: false, detail: `line ${String(i)} (${JSON.stringify(lines[i])}) was rewritten to ${JSON.stringify(outLines[i])}` };
        }
      }
      if (outLines[12] === lines[12]) {
        return { id: "VSC-AUTHOR-4", pass: false, detail: "ordinary prose outside the exclusion set was left unwrapped" };
      }
      const card = "# e_widget\n\nCurrent definition:\n\n{<A widget. ^def-v1(active)>}\n";
      const cardResult = module.wrapDocument(card, "entities/e_widget.rn");
      if (cardResult.changed || cardResult.text !== card) {
        return { id: "VSC-AUTHOR-4", pass: false, detail: "an entity card was rewritten" };
      }
      return { id: "VSC-AUTHOR-4", pass: true, detail: "headings, list lines, fenced/indented code, an already-canonical line, and an entity card are never rewritten; ordinary prose is" };
    },
  },
  {
    id: "VSC-AUTHOR-5",
    async run(ctx): Promise<ClaimResult> {
      const module = await sugarV2Module(ctx.repoRoot);
      const documentId = "fixture2.rn";
      const once = module.wrapDocument("Plain prose line one.\nPlain prose line two.\n", documentId);
      const twice = module.wrapDocument(once.text, documentId);
      if (twice.changed || twice.text !== once.text) {
        return { id: "VSC-AUTHOR-5", pass: false, detail: "a second pass over an already-wrapped document changed it" };
      }
      return { id: "VSC-AUTHOR-5", pass: true, detail: "a second pass over an already-wrapped document changes nothing" };
    },
  },
  {
    id: "VSC-PANEL-1",
    async run(ctx): Promise<ClaimResult> {
      const root = freshDir("vsc-doc-claim-panel-");
      writeFileSync(
        join(root, "renown-registry.json"),
        JSON.stringify({ schemaVersion: "renown/registry@2", dimensions: {}, tags: {}, entities: { e_defined: { card: "entities/e_defined.rn" }, e_owed: { card: "entities/e_owed.rn" } } }),
      );
      mkdirSync(join(root, "entities"), { recursive: true });
      writeFileSync(join(root, "entities", "e_defined.rn"), "# e_defined\n\nCurrent definition:\n\n{<A current thing. ^def-v2(active)>}\n\nHistory:\n\n{<An earlier thing. ^def-v1(superseded_by(def-v2),edit(clarify))>}\n");
      writeFileSync(join(root, "entities", "e_owed.rn"), "# e_owed\n\nCurrent definition:\n\nundefined\n");
      writeFileSync(join(root, "entities", "collision.rn"), "user-owned\n");
      const docPath = join(root, "notes.rn");
      const docText = "{<Uses both. ^e_owed(nested_owed) ^e_defined(def-v1) ^collision>}\n";
      writeFileSync(docPath, docText);
      gitInit(root);

      const module = await import(`file://${productPath(ctx.repoRoot, "src", "definition-viewer.ts")}`) as typeof import("../../products/renown-vscode/src/definition-viewer.ts");
      const result = module.buildDefinitionViewerModel(root, docPath, docText, { kind: "as-written" }, process.env, `file://${docPath}`);
      if (!result.ok) return { id: "VSC-PANEL-1", pass: false, detail: result.message };
      const owed = result.rows.find((row) => row.handle === "e_owed");
      const nested = result.rows.find((row) => row.handle === "nested_owed");
      const historical = result.rows.find((row) => row.handle === "e_defined");
      const blocked = result.rows.find((row) => row.handle === "collision");
      const html = module.renderDefinitionViewerHtml(result, "nonce", "vscode-resource:");
      if (!owed?.editable || !nested?.editable || historical?.editable || !historical?.historical || blocked?.failure !== 'an undeclared file already exists at "entities/collision.rn"' || !html.includes("meaning--unresolved") || !html.includes("meaning--blocked")) {
        return { id: "VSC-PANEL-1", pass: false, detail: `rows = ${JSON.stringify(result.rows)}` };
      }
      return { id: "VSC-PANEL-1", pass: true, detail: "missing direct/meta meanings are editable unresolved rules, blocked reasons are exact, and a historical lens is read-only" };
    },
  },
  {
    id: "VSC-PANEL-2",
    async run(ctx): Promise<ClaimResult> {
      const root = freshDir("vsc-doc-claim-panel-save-");
      writeFileSync(join(root, "renown-registry.json"), JSON.stringify({ schemaVersion: "renown/registry@2", dimensions: {}, tags: {}, entities: {} }));
      const docPath = join(root, "notes.rn");
      const docText = "{<Uses it. ^e_new>}\n";
      writeFileSync(docPath, docText);
      gitInit(root);
      const baseline = gitCommand(root, ["rev-parse", "HEAD"]).stdout.trim();

      const module = await resolutionPanelModule(ctx.repoRoot);
      const outcome = module.saveResolutionPanel(root, docPath, docText, { handle: "e_new", definitionText: "A brand new thing." }, process.env);
      if (!outcome.ok) return { id: "VSC-PANEL-2", pass: false, detail: outcome.message ?? "save failed" };

      const status = gitCommand(root, ["status", "--porcelain"]);
      if (status.stdout.trim().length > 0) {
        return { id: "VSC-PANEL-2", pass: false, detail: `a save left uncommitted changes: ${status.stdout}` };
      }
      const log = gitCommand(root, ["log", "--oneline"]);
      if (!log.stdout.includes("define")) {
        return { id: "VSC-PANEL-2", pass: false, detail: `no defining commit landed: ${log.stdout}` };
      }
      const count = gitCommand(root, ["rev-list", "--count", `${baseline}..HEAD`]).stdout.trim();
      const registry = JSON.parse(readFileSync(join(root, "renown-registry.json"), "utf8")) as { entities?: Record<string, { card: string }> };
      const card = readFileSync(join(root, "entities", "e_new.rn"), "utf8");
      if (count !== "1" || registry.entities?.e_new?.card !== "entities/e_new.rn" || !card.includes("^def-v1(active)") || !existsSync(join(root, ".renown", "lock.json"))) {
        return { id: "VSC-PANEL-2", pass: false, detail: `count=${count}; registry=${JSON.stringify(registry)}; card=${card}` };
      }
      return { id: "VSC-PANEL-2", pass: true, detail: "one first-definition commit creates the registry entry, def-v1(active) card, and lock with no uncommitted target bytes" };
    },
  },
  {
    id: "VSC-VERSION-1",
    async run(ctx): Promise<ClaimResult> {
      const root = freshDir("vsc-doc-claim-version-");
      writeFileSync(join(root, "renown-registry.json"), JSON.stringify({ schemaVersion: "renown/registry@2", dimensions: {}, tags: {}, entities: {} }));
      gitInit(root);
      const rw = await registryWriteModule(ctx.repoRoot);
      const coin = rw.coinRag(root, "e_versioned", null);
      if (!coin.ok) return { id: "VSC-VERSION-1", pass: false, detail: `coinRag failed: ${String(coin.message)}` };
      const cardRel = "entities/e_versioned.rn";
      const first = rw.mintDefinitionVersion(root, "e_versioned", cardRel, "The first meaning.");
      if (!first.ok || first.version !== 1) return { id: "VSC-VERSION-1", pass: false, detail: `first mint: ${JSON.stringify(first)}` };
      const second = rw.mintDefinitionVersion(root, "e_versioned", cardRel, "The second meaning.");
      if (!second.ok || second.version !== 2) return { id: "VSC-VERSION-1", pass: false, detail: `second mint: ${JSON.stringify(second)}` };
      const cardSource = readFileSync(join(root, cardRel), "utf8");
      if (!cardSource.includes("The first meaning.") || !cardSource.includes("def-v1")) {
        return { id: "VSC-VERSION-1", pass: false, detail: "the first version's text did not survive into the card" };
      }
      if (!cardSource.includes("The second meaning.") || !cardSource.includes("def-v2(active)")) {
        return { id: "VSC-VERSION-1", pass: false, detail: "the second version did not become active" };
      }
      return { id: "VSC-VERSION-1", pass: true, detail: "a changed meaning adds a new version; the earlier one stays in the card verbatim" };
    },
  },
  {
    id: "VSC-VERSIONLENS-1",
    async run(ctx): Promise<ClaimResult> {
      const root = freshDir("vsc-doc-claim-lens-");
      writeFileSync(join(root, "renown-registry.json"), JSON.stringify({ schemaVersion: "renown/registry@2", dimensions: {}, tags: {}, entities: {} }));
      gitInit(root);
      const rw = await registryWriteModule(ctx.repoRoot);
      const coin = rw.coinRag(root, "e_lens", null);
      if (!coin.ok) return { id: "VSC-VERSIONLENS-1", pass: false, detail: `coinRag failed: ${String(coin.message)}` };
      const cardRel = "entities/e_lens.rn";
      rw.mintDefinitionVersion(root, "e_lens", cardRel, "First reading.");
      const docPath = join(root, "notes.rn");
      const docText = "{<About it. ^e_lens>}\n";
      writeFileSync(docPath, docText);
      // Name-only span, caret excluded -- matches renown-lsp's ragNameRunRange
      // and the graph occurrence span parseDocument itself records; confirmed
      // by driving a real coinRag -> mint -> buildVersionLens round trip during
      // this build (a caret-inclusive span silently produced pinSource:"none").
      const startByte = docText.indexOf("^e_lens") + 1;
      const endByte = startByte + "e_lens".length;
      mkdirSync(join(root, ".renown", "receipts"), { recursive: true });
      const receipt = { schema: "renown-receipt/1", servedAt: "2026-01-01T00:00:00Z", channel: "lsp", writer: "vsc-e2e", handle: "e_lens", defVersion: "def-v1", contextSha256: "0".repeat(64), document: "notes.rn", span: { startByte, endByte } };
      writeFileSync(join(root, ".renown", "receipts", "lsp.jsonl"), `${JSON.stringify(receipt)}\n`);
      rw.mintDefinitionVersion(root, "e_lens", cardRel, "Second reading.");

      const module = await versionLensModule(ctx.repoRoot);
      const lens = module.buildVersionLens(root, docPath, docText, process.env);
      if (!lens.ok || lens.occurrences === undefined || lens.occurrences.length !== 1) {
        return { id: "VSC-VERSIONLENS-1", pass: false, detail: lens.message ?? JSON.stringify(lens) };
      }
      const occurrence = lens.occurrences[0]!;
      const asWritten = module.selectVersionText(occurrence, { kind: "as-written" });
      const current = module.selectVersionText(occurrence, { kind: "current" });
      if (asWritten?.text !== "First reading." || current?.text !== "Second reading.") {
        return { id: "VSC-VERSIONLENS-1", pass: false, detail: `as-written=${JSON.stringify(asWritten)}, current=${JSON.stringify(current)}` };
      }
      return { id: "VSC-VERSIONLENS-1", pass: true, detail: "as-written replays the write-time pin; as-it-reads-now replays the current active version" };
    },
  },
  {
    id: "VSC-GITGATE-1",
    async run(ctx): Promise<ClaimResult> {
      const root = freshDir("vsc-doc-claim-gitgate-");
      const module = await gitGateModule(ctx.repoRoot);
      const before = module.checkGitGate(root);
      if (before.insideRepo || before.message === null || !before.message.includes(root)) {
        return { id: "VSC-GITGATE-1", pass: false, detail: `outside a repository: ${JSON.stringify(before)}` };
      }
      gitInit(root);
      const after = module.checkGitGate(root);
      if (!after.insideRepo) {
        return { id: "VSC-GITGATE-1", pass: false, detail: `still blocked after init: ${JSON.stringify(after)}` };
      }
      return { id: "VSC-GITGATE-1", pass: true, detail: "the gate names the folder outside a repository and passes once it is one" };
    },
  },
];

// ─── §8 v0.4: completed-rag pins, live viewer, .rnd packages, save history ─

const V4_CLAIMS: readonly ClaimCheck[] = [
  {
    id: "VSC-SETTINGS-V4-1",
    run(ctx): Promise<ClaimResult> {
      const settings = readManifest(ctx.repoRoot).contributes.configuration.properties;
      const expected: Record<string, { type: string; default: unknown }> = {
        "renown.corpusRoot": { type: "string", default: "" },
        "renown.receipts.enabled": { type: "boolean", default: true },
        "renown.serverPath": { type: "string", default: "" },
        "renown.authoring.enabled": { type: "boolean", default: true },
        "renown.saveCommits.enabled": { type: "boolean", default: true },
        "renown.saveCommits.includeAutoSaves": { type: "boolean", default: false },
        "renown.saveCommits.metadata": { type: "object", default: {} },
        "renown.saveCommits.validators": { type: "array", default: [] },
        "renown.inlineDiagnostics.enabled": { type: "boolean", default: true },
        "renown.inlineDiagnostics.maxLength": { type: "integer", default: 120 },
        // {<This entry pins the manifest's codesign setting to the user-guide row documenting it. ^why>}
        "renown.multimodal.codesignIdentity": { type: "string", default: "-" },
      };
      const actualKeys = Object.keys(settings).sort();
      const expectedKeys = Object.keys(expected).sort();
      const mismatch = expectedKeys.find((key) => settings[key]?.type !== expected[key]!.type || JSON.stringify(settings[key]?.default) !== JSON.stringify(expected[key]!.default));
      if (JSON.stringify(actualKeys) !== JSON.stringify(expectedKeys) || mismatch !== undefined) {
        return Promise.resolve({ id: "VSC-SETTINGS-V4-1", pass: false, detail: `keys=${JSON.stringify(actualKeys)}; mismatch=${String(mismatch)}` });
      }
      return Promise.resolve({ id: "VSC-SETTINGS-V4-1", pass: true, detail: "the manifest contributes exactly the eleven documented settings with their pinned types and defaults" });
    },
  },
  {
    id: "VSC-AUTHOR-SCOPE-1",
    run(ctx): Promise<ClaimResult> {
      const source = readFileSync(productPath(ctx.repoRoot, "src", "authoring.ts"), "utf8");
      const decision = /document\.uri\.scheme === "file" && document\.languageId === "renown"/.test(source)
        && /document\.uri\.scheme === "reknown-rnd"/.test(source);
      const selector = readFileSync(productPath(ctx.repoRoot, "src", "extension.ts"), "utf8");
      const readOnlyReach = selector.includes('{ scheme: "file", language: "markdown" }') && selector.includes('{ scheme: "file", language: "plaintext" }');
      if (!decision || !readOnlyReach) return Promise.resolve({ id: "VSC-AUTHOR-SCOPE-1", pass: false, detail: `writableDecision=${decision}; readOnlyReach=${readOnlyReach}` });
      return Promise.resolve({ id: "VSC-AUTHOR-SCOPE-1", pass: true, detail: "the authoring write predicate admits only file+renown and reknown-rnd while the LSP selector retains Markdown/plain-text read reach" });
    },
  },
  {
    id: "VSC-SURFACE-V4-1",
    async run(ctx): Promise<ClaimResult> {
      const manifest = readManifest(ctx.repoRoot);
      const commands = new Set(manifest.contributes.commands.map((entry) => entry.command));
      const requiredCommands = [
        "renown.showDefinitionViewer", "renown.selectDefinitionLens", "renown.migratePins",
        "renown.retrySaveCommits", "renown.splitDefinition", "renown.mergeDefinition",
        "renown.createReknownNote", "renown.openReknownNote", "renown.adoptReknownNote", "renown.previewReknownNote",
        "renown.recordSequenceRevision", "renown.compareSequenceRevision", "renown.applySequenceUpdate",
        "renown.convertRnToRnd", "renown.migrateLegacyRnd",
      ];
      const missing = requiredCommands.filter((id) => !commands.has(id));
      const notes = manifest.contributes.views?.explorer?.find((view) => view.id === "renown.reknownNotes");
      const container = manifest.contributes.viewsContainers?.secondarySidebar;
      const sidecar = manifest.contributes.views?.renown;
      const contextAction = manifest.contributes.menus?.["explorer/context"]?.find((entry) => entry.command === "renown.openReknownNote");
      const nativeSidecar = manifest.engines.vscode === "^1.106.0"
        && JSON.stringify(container) === JSON.stringify([{ id: "renown", title: "renown", icon: "media/renown-caret.svg" }])
        && JSON.stringify(sidecar) === JSON.stringify([{ id: "renown.sidecar", name: "renown", type: "webview" }]);
      const customEditor = manifest.contributes.customEditors?.find((entry) => entry.viewType === "renown.rndDocument");
      if (manifest.version !== "0.6.0" || missing.length > 0 || notes?.name !== "Reknown Notes" || !contextAction?.when?.includes(".rnd") || !nativeSidecar || customEditor?.priority !== "default") {
        return { id: "VSC-SURFACE-V4-1", pass: false, detail: `version=${manifest.version}; missing=${missing.join(",")}; notes=${JSON.stringify(notes)}; sidecar=${JSON.stringify({ container, sidecar })}; context=${JSON.stringify(contextAction)}` };
      }
      return { id: "VSC-SURFACE-V4-1", pass: true, detail: "the v0.6 manifest keeps the native sidecar, revision/conversion/migration commands, and the physical .rnd projection opener" };
    },
  },
  {
    id: "VSC-AUTHOR-PIN-1",
    async run(ctx): Promise<ClaimResult> {
      const module = await import(`file://${productPath(ctx.repoRoot, "src", "authoring.ts")}`) as typeof import("../../products/renown-vscode/src/authoring.ts");
      const source = "{<A note. ^christian ^e_known(basis(review))>}\n";
      const christianStart = Buffer.byteLength(source.slice(0, source.indexOf("christian")));
      const knownStart = Buffer.byteLength(source.slice(0, source.indexOf("e_known")));
      const occurrences: import("../../products/renown-vscode/src/authoring.ts").AuthoringOccurrence[] = [
        { id: "a", handle: "christian", startByte: christianStart, endByte: christianStart + 9, startLine: 0, endLine: 0, pin: null, activeVersion: null, declared: false, frozen: false },
        { id: "b", handle: "e_known", startByte: knownStart, endByte: knownStart + 7, startLine: 0, endLine: 0, pin: null, activeVersion: 3, declared: true, frozen: false },
      ];
      const prefix = module.completedOccurrences(source, occurrences, { startOffset: christianStart + 8, insertedText: "n", startLine: 0 });
      const closed = module.completedOccurrences(source, occurrences, { startOffset: christianStart + 9, insertedText: " ", startLine: 0 });
      const edits = module.pinEditsFor(source, occurrences);
      const pinned = source.slice(0, edits[0]!.offset) + edits[0]!.text + source.slice(edits[0]!.offset);
      const corpus = freshDir("vsc-doc-claim-author-register-");
      writeFileSync(join(corpus, "renown-registry.json"), '{"schemaVersion":"renown/registry@2","dimensions":{},"tags":{}}\n');
      gitInit(corpus);
      const registered = module.registerUndeclaredHandles(corpus, ["topic", "prop_claim"]);
      const registry = JSON.parse(readFileSync(join(corpus, "renown-registry.json"), "utf8")) as { entities?: Record<string, unknown>; propositions?: Record<string, unknown> };
      const placeholders = readFileSync(join(corpus, "entities", "topic.rn"), "utf8").endsWith("\nundefined\n")
        && readFileSync(join(corpus, "entities", "prop_claim.rn"), "utf8").endsWith("\nundefined\n");
      const fixtureRoot = join(ctx.repoRoot, "conformance", "fixtures", "renown-r3", "corpus");
      const treeSource = "{<Typed and nested. ^scope-narrowed[0.8] ^wink(happy,curious(kind)) ^e_acme-corp(def-v2)>}\n";
      const analysis = module.analyzeAuthoringDocument(fixtureRoot, join(fixtureRoot, "docs", "claim.rn"), treeSource, process.env);
      const obligations = analysis.ok ? analysis.obligations.map((item) => item.handle) : [];
      const completeTree = ["curious", "happy", "kind", "scope-narrowed", "wink"].every((handle) => obligations.includes(handle));
      const generatedPinExcluded = !obligations.includes("def-v");
      const typedStillOwed = analysis.ok && analysis.obligations.find((item) => item.handle === "scope-narrowed")?.state.kind === "missing-card";
      if (prefix.length !== 0 || closed.map((item) => item.handle).join() !== "christian" || !pinned.includes("^e_known(def-v3,basis(review))") || !registered?.ok || registry.entities?.topic === undefined || registry.propositions?.prop_claim === undefined || !placeholders || !completeTree || !generatedPinExcluded || !typedStillOwed) {
        return { id: "VSC-AUTHOR-PIN-1", pass: false, detail: `prefix=${prefix.length}; closed=${closed.map((item) => item.handle)}; pinned=${pinned}; registered=${JSON.stringify(registered)}; placeholders=${placeholders}; obligations=${obligations}; typedStillOwed=${typedStillOwed}` };
      }
      return { id: "VSC-AUTHOR-PIN-1", pass: true, detail: "partial prefixes do not close; typed direct/meta-rags owe literal-undefined cards; generated pins are excluded; and inserted pins preserve existing children" };
    },
  },
  {
    id: "VSC-VIEWER-1",
    async run(ctx): Promise<ClaimResult> {
      const module = await import(`file://${productPath(ctx.repoRoot, "src", "definition-viewer.ts")}`) as typeof import("../../products/renown-vscode/src/definition-viewer.ts");
      const html = module.renderDefinitionViewerHtml({
        ok: true,
        document: "notes.rn",
        documentUri: "file:///notes.rn",
        outline: null,
        rows: [{ key: "file%3A%2F%2F%2Fnotes.rn::unsafe<script>", handle: "unsafe<script>", section: "Needs Definition Here", current: true, depth: 1, firstStartByte: 4, firstEndByte: 18, useCount: 2, pins: [1], activeVersion: null, selectedVersion: null, definition: null, cardPath: "entities/unsafe.rn", frozen: false, historical: false, editable: true, readOnlyReason: null, failure: null, definitionState: "missing-card", repairable: true }],
      }, "nonce", "vscode-resource:");
      const host = readFileSync(productPath(ctx.repoRoot, "src", "definition-viewer.ts"), "utf8");
      const manifest = readManifest(ctx.repoRoot);
      const nativeSingleton = host.includes("registerWebviewViewProvider(RENOWN_SIDECAR_VIEW_ID")
        && !host.includes("createWebviewPanel")
        && manifest.contributes.viewsContainers?.secondarySidebar?.length === 1
        && manifest.contributes.views?.renown?.length === 1;
      const uriController = host.includes("#documentUri") && host.includes("event.document.uri.toString() !== this.#documentUri") && host.includes("isCanonicalDefinitionDocument");
      const composition = html.includes('id="source" class="source" title="notes.rn">notes.rn')
        && html.includes("^def-v1(active)")
        && html.includes("corpus archive")
        && html.includes("archive-search")
        && html.includes('contenteditable="plaintext-only"')
        && html.includes("repair missing cards")
        && !html.includes("<textarea")
        && !html.includes("Renown Definitions")
        && !html.includes("unsafe<script>");
      if (!composition || !nativeSingleton || !uriController) {
        return { id: "VSC-VIEWER-1", pass: false, detail: `composition=${composition}; native=${nativeSingleton}; uri=${uriController}` };
      }
      return { id: "VSC-VIEWER-1", pass: true, detail: "one URI-keyed native sidecar renders escaped literal sequences, unresolved inline editing, and a collapsed searchable archive without an editor panel or textarea" };
    },
  },
  {
    id: "VSC-RND-1",
    async run(ctx): Promise<ClaimResult> {
      const module = await import(`file://${productPath(ctx.repoRoot, "src", "rnd-package.ts")}`) as typeof import("../../products/renown-vscode/src/rnd-package.ts");
      const corpus = freshDir("vsc-doc-claim-rnd-");
      gitInit(corpus);
      const root = join(corpus, "notes.rnd");
      const ids = [
        "11111111-1111-4111-8111-111111111111", "22222222-2222-4222-8222-222222222222",
        "33333333-3333-4333-8333-333333333333", "44444444-4444-4444-8444-444444444444",
      ];
      let at = 0;
      const created = module.createReknownPackage(root, "Notes", ["{<First note.>}\n"], () => ids[at++]!);
      if (!created.ok) return { id: "VSC-RND-1", pass: false, detail: created.message };
      const projection = module.projectionForPackage(created.value);
      const identical = module.saveReknownProjection(root, projection.text, () => ids[at++]!);
      const changed = module.saveReknownProjection(root, projection.text.replace("First note.", "First revised note."), () => ids[at++]!);
      const stable = changed.ok && changed.value.changed && changed.value.changedMembers[0]?.sequenceId === created.value.members[0]?.sequenceId;
      const literal = join(freshDir("vsc-doc-claim-rnd-file-"), "bad.rnd");
      writeFileSync(literal, "not a package");
      const literalRejected = !module.readReknownPackage(literal).ok;
      const visibleHead = created.value.members[0]?.absolutePath !== null && existsSync(created.value.members[0]!.absolutePath!);
      if (module.RND_DOCUMENT_SCHEMA !== "reknown/document@2" || !identical.ok || identical.value.changed || !stable || !literalRejected || !visibleHead) {
        return { id: "VSC-RND-1", pass: false, detail: `schema=${module.RND_DOCUMENT_SCHEMA}; identical=${JSON.stringify(identical)}; stable=${stable}; literalRejected=${literalRejected}; visibleHead=${visibleHead}` };
      }
      return { id: "VSC-RND-1", pass: true, detail: "a regular v2 manifest pins Git blobs, identical save is a no-op, visible .rn heads exist, and a one-to-one edit retains sequence UUID" };
    },
  },
  {
    id: "VSC-SAVE-1",
    async run(ctx): Promise<ClaimResult> {
      const module = await import(`file://${productPath(ctx.repoRoot, "src", "save-commits.ts")}`) as typeof import("../../products/renown-vscode/src/save-commits.ts");
      const manifest = readManifest(ctx.repoRoot);
      const settings = manifest.contributes.configuration.properties;
      const records = [
        { repositoryBaseline: "head", path: "b.rn", beforeSha256: "1", savedSha256: "2" },
        { repositoryBaseline: "head", path: "a.rn", beforeSha256: "3", savedSha256: "4" },
      ];
      const stable = module.computeSaveBatchId(records) === module.computeSaveBatchId([...records].reverse());
      const summary = module.structuralSaveSummary("{<Before. ^topic>}\n", "{<After. ^topic(def-v2)>}\n", "notes.rn").join("\n");
      // {<The editor inherits the canonical queue; its implementation checks follow that public boundary. ^contract>}
      const shared = await import("@soverain/renown-authoring");
      const usesCanonicalQueue = module.SaveCommitManager.prototype instanceof shared.SaveCommitQueue;
      const source = readFileSync(join(ctx.repoRoot, "packages", "renown-authoring", "src", "save-commits.ts"), "utf8");
      const queueProtocol = usesCanonicalQueue && /setTimeout\(\(\) => \{ this\.#timer = null; this\.flush\(\); \}, 250\)/.test(source)
        && source.indexOf("for (const item of items) persist(item)") < source.indexOf("const result = commitSaveQueueItem(item)")
        && source.includes('shell: false')
        && source.includes('["reset", "--quiet", "HEAD", "--", ...targetPaths]');
      if (settings["renown.saveCommits.enabled"]?.default !== true || settings["renown.saveCommits.includeAutoSaves"]?.default !== false || !stable || !summary.includes("Explicit definition pins: 0 → 1") || !queueProtocol) {
        return { id: "VSC-SAVE-1", pass: false, detail: `enabled=${JSON.stringify(settings["renown.saveCommits.enabled"])}; auto=${JSON.stringify(settings["renown.saveCommits.includeAutoSaves"])}; stable=${stable}; queue=${queueProtocol}; summary=${summary}` };
      }
      return { id: "VSC-SAVE-1", pass: true, detail: "manual save commits default on, Auto Save defaults out, batch ids are ordering-independent, and the factual summary reports pin changes" };
    },
  },
];

// ════════════════════════════════════════════════════════════════════════════
// The registry -- every id unique, scoped only to this file's own bijection
// ════════════════════════════════════════════════════════════════════════════

export const VSCODE_CLAIMS: readonly ClaimCheck[] = [
  ...MANIFEST_CLAIMS,
  ...CARD_CLAIMS,
  ...AUDIT_CLAIMS,
  ...SETTINGS_CLAIMS,
  ...SUGAR_CLAIMS,
  ...AUTHORING_V2_CLAIMS,
  ...V4_CLAIMS,
  ...AI_CLAIMS,
];
