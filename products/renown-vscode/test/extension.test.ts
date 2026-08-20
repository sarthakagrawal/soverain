/**
 * Red-phase suite for products/renown-vscode/src/extension.ts — task 4 of
 * the R3 lsp stream, subtask 1: activation, client wiring, card preview,
 * audit status bar — all through the pinned mock seam.
 * Contract: specs/contracts/r3-interfaces.md §2.2 (one LanguageClient id
 * "renown"/name "Renown" over the bundled dist/server.js with stdio
 * transport and the bun-when-spawnable runtime; RENOWN_LSP_SERVER_PATH dev
 * override; renown.showCard → renown/card → escaped dependency-free
 * webview panel, null → information message; the status bar's three
 * honest states + notification-triggered refresh; deactivate stops the
 * client), §2.3 (the mock seam: mock.module over exactly "vscode" and
 * "vscode-languageclient/node" before importing src/extension.ts; module
 * top-level runs no vscode calls), §1.4 (the custom method shapes).
 *
 * The suite pins the §2.2.1 serverOptions in the vscode-languageclient
 * NodeModule form: { run: { module, transport, runtime? }, debug: { … } }.
 * Dynamic import keeps the pre-implementation red per-test.
 *
 * R3-gate R1 amendment: §2.2.3's "request/envelope failure" state gains
 * its resolved-envelope leg — the server answers renown/audit with the
 * ok:false failure envelope (no informedUseRate field) rather than a
 * rejection, and the bar must still read "Renown: audit unavailable",
 * never the NaN-informed branch.
 *
 * [ADR-0013] local usability. The extension was inert in exactly the files
 * renown annotations live in (.md): the selector and activationEvents
 * named only the contributed "renown"/.rn id. D1 now reaches Markdown/text
 * plus the canonical TypeScript, JavaScript, and Python host profiles. The
 * LSP depends on renown-profiles-code and never applies a Markdown fallback
 * to program text. D2 adds three renown.*
 * settings read once at activation; D3 adds renown.showAudit and
 * renown.restartServer plus the no-silent-return rule; D4 adds the
 * registry sentinel and keeps the never-NaN audit invariant. The §2.3 seam
 * is EXTENDED below, never replaced: still exactly two mocked specifiers,
 * "vscode" and "vscode-languageclient/node".
 *
 * Counts, mechanically: 10 pre-ADR-0013 tests here (9 + the R1 amendment
 * leg) + 13 new (9 reach/configuration, 4 commands) = 23; packaging.test.ts
 * 4 + 2 = 6. Task 4, subtask 1 of 2 (29 for the task). The e960e1a headers
 * disagreed — this file claimed 14 for the task, packaging.test.ts claimed
 * 13, and the true total was 10 + 4 = 14: the R1 amendment added a test and
 * updated one sibling only. Both headers are corrected together here.
 */
import { describe, test, expect, mock } from "bun:test";
import { existsSync, readFileSync } from "node:fs";
import { basename, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const EXTENSION_URL = new URL("../src/extension.ts", import.meta.url);
const PRODUCT_DIR = resolve(fileURLToPath(new URL("..", import.meta.url)));
const REPO_ROOT = resolve(fileURLToPath(new URL("../../..", import.meta.url)));

/**
 * D2/D4 exercise the real filesystem on purpose: the seam is exactly two
 * mocked specifiers, so `node:fs` is NOT mockable here and the sentinel has
 * to read real directories. Each test that depends on one of these paths
 * asserts its precondition first, so a moved fixture fails loudly instead
 * of turning the test vacuous.
 */
const CORPUS_WITH_REGISTRY = join(REPO_ROOT, "conformance", "fixtures", "renown-r3", "corpus");
const CORPUS_WITH_REGISTRY_ALT = join(REPO_ROOT, "conformance", "fixtures", "renown-e2e", "corpus", "stage-1");
const DIR_WITHOUT_REGISTRY = PRODUCT_DIR;
const MISSING_DIR = join(REPO_ROOT, "no-such-corpus-root-adr0013");
const RELATIVE_CORPUS = "conformance/fixtures/renown-r3/corpus";

/** D1 plus the ADR-0015 writable Reknown projection. Order and scheme are pinned. */
const PINNED_SELECTOR = [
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

// ─── The pinned mock seam (§2.3, extended by ADR-0013) ───────────────────────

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
const openedDocuments: string[] = [];
const shownDocuments: { document: unknown; options: unknown }[] = [];
const configValues = new Map<string, unknown>();
let workspaceFolders: FolderLike[] | undefined;
let activeEditor: EditorLike | undefined;

const TransportKind = { stdio: 90, ipc: 91, pipe: 92, socket: 93 };

function fileUri(fsPath: string): UriLike {
  return { scheme: "file", fsPath, path: fsPath, toString: () => `file://${fsPath}` };
}

function folder(fsPath: string, index = 0): FolderLike {
  return { uri: fileUri(fsPath), name: basename(fsPath), index };
}

function defaultEditor(): EditorLike {
  return {
    document: {
      uri: fileUri("/corpus/docs/notes.md"),
      languageId: "markdown",
    },
    selection: { active: { line: 2, character: 5 } },
  };
}

/** Concatenated OutputChannel text: appendLine adds the newline, append does not. */
function channelText(channel: OutputChannel): string {
  return channel.chunks.join("");
}

class FakeLanguageClient {
  static instances: FakeLanguageClient[] = [];
  started = 0;
  stopped = 0;
  /** Ordered lifecycle log — "in that order" is not assertable from counters alone. */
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

  start(): Promise<void> {
    this.started += 1;
    this.lifecycle.push("start");
    return Promise.resolve();
  }

  stop(): Promise<void> {
    this.stopped += 1;
    this.lifecycle.push("stop");
    return Promise.resolve();
  }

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
        alignment,
        text: "",
        tooltip: "",
        shown: 0,
        show() {
          this.shown += 1;
        },
        hide: () => undefined,
        dispose: () => undefined,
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
        appendLine(value: string): void;
        append(value: string): void;
        replace(value: string): void;
        clear(): void;
        show(preserveFocus?: unknown): void;
        hide(): void;
        dispose(): void;
      } = {
        name,
        chunks: [],
        shown: 0,
        appendLine(value: string) {
          this.chunks.push(`${String(value)}\n`);
        },
        append(value: string) {
          this.chunks.push(String(value));
        },
        replace(value: string) {
          this.chunks.length = 0;
          this.chunks.push(String(value));
        },
        clear() {
          this.chunks.length = 0;
        },
        show() {
          this.shown += 1;
        },
        hide: () => undefined,
        dispose: () => undefined,
      };
      outputChannels.push(channel);
      return channel;
    },
    showInformationMessage: (message: string) => {
      infoMessages.push(message);
      return Promise.resolve(undefined);
    },
    showWarningMessage: (message: string) => {
      warningMessages.push(message);
      return Promise.resolve(undefined);
    },
    showErrorMessage: (message: string) => {
      errorMessages.push(message);
      return Promise.resolve(undefined);
    },
    showTextDocument: (document: unknown, options: unknown) => {
      shownDocuments.push({ document, options });
      return Promise.resolve(undefined);
    },
    get activeTextEditor() {
      return activeEditor;
    },
  },
  commands: {
    registerCommand: (id: string, handler: (...args: unknown[]) => unknown) => {
      registeredCommands.set(id, handler);
      return { dispose: () => undefined };
    },
    executeCommand: () => Promise.resolve(undefined),
  },
  workspace: {
    get workspaceFolders() {
      return workspaceFolders;
    },
    onDidChangeTextDocument: () => ({ dispose: () => undefined }),
    openTextDocument: (uri: UriLike) => {
      openedDocuments.push(uri.fsPath);
      return Promise.resolve({ uri });
    },
    fs: { isWritableFileSystem: () => true },
    // Accepts every read style: getConfiguration("renown").get("corpusRoot"),
    // getConfiguration().get("renown.corpusRoot"), and the (key, default) form.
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

mock.module("vscode-languageclient/node", () => ({
  TransportKind,
  LanguageClient: FakeLanguageClient,
}));

function reset(): void {
  registeredCommands.clear();
  statusBars.length = 0;
  panels.length = 0;
  infoMessages.length = 0;
  warningMessages.length = 0;
  errorMessages.length = 0;
  outputChannels.length = 0;
  openedDocuments.length = 0;
  shownDocuments.length = 0;
  configValues.clear();
  // The quiet default: a real corpus root that carries renown-registry.json,
  // so the D4 sentinel stays silent for every test that is not about it.
  workspaceFolders = [folder(CORPUS_WITH_REGISTRY)];
  activeEditor = defaultEditor();
  FakeLanguageClient.instances.length = 0;
}

interface ExtensionModule {
  activate(context: unknown): Promise<{ client: FakeLanguageClient } | undefined> | { client: FakeLanguageClient } | undefined;
  deactivate(): Promise<void> | void;
  /** ADR-0013 D1. */
  RENOWN_DOCUMENT_SELECTOR: readonly { scheme: string; language: string }[];
  /** ADR-0013 D2, pure. */
  resolveServerModule(
    settings: { serverPath: string },
    env: Readonly<Record<string, string | undefined>>,
    bundled: string,
  ): string;
  /** ADR-0013 D2, pure: `exists` is injected so the resolver stays filesystem-free. */
  resolveCorpusRoot(
    settings: { corpusRoot: string },
    workspaceFolderFsPath: string | undefined,
    exists: (path: string) => boolean,
  ): { root: string | null; warning: string | null };
}

async function extension(): Promise<ExtensionModule> {
  return (await import(EXTENSION_URL.href)) as unknown as ExtensionModule;
}

function fakeContext(): { subscriptions: unknown[]; asAbsolutePath: (p: string) => string } {
  return { subscriptions: [], asAbsolutePath: (p: string) => join("/ext-root", p) };
}

async function activateWith(
  setup: () => void,
): Promise<{ client: FakeLanguageClient; context: ReturnType<typeof fakeContext> }> {
  reset();
  setup();
  const m = await extension();
  const context = fakeContext();
  const result = await m.activate(context);
  const client = FakeLanguageClient.instances.at(-1);
  if (client === undefined) throw new Error("vacuity: activate constructed no LanguageClient");
  if (result === undefined) throw new Error("vacuity: activate returned no LanguageClient");
  expect(result.client).toBe(client);
  return { client, context };
}

async function activateFresh(): Promise<{ client: FakeLanguageClient; context: ReturnType<typeof fakeContext> }> {
  return activateWith(() => undefined);
}

async function until(predicate: () => boolean, label: string, timeout = 2_000): Promise<void> {
  const start = Date.now();
  while (!predicate()) {
    if (Date.now() - start > timeout) throw new Error(`timed out waiting for ${label}`);
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
}

/**
 * ADR-0013 subtask 1. VS Code's `languages.match` is not available under the
 * mock, so selector matching is asserted with this test-local pure predicate.
 * It is the same rule VS Code applies: an omitted field matches anything.
 * Every test that uses it also asserts one true row and one false row, so a
 * degenerate predicate (always true / always false) cannot carry a test.
 */
function matches(
  selector: readonly { scheme?: string; language?: string }[],
  doc: { scheme: string; language: string },
): boolean {
  return selector.some(
    (filter) =>
      (filter.language === undefined || filter.language === doc.language) &&
      (filter.scheme === undefined || filter.scheme === doc.scheme),
  );
}

function readManifest(): {
  version: string;
  activationEvents: string[];
  contributes: Record<string, unknown>;
} {
  const path = join(PRODUCT_DIR, "package.json");
  if (!existsSync(path)) throw new Error(`vacuity: no extension manifest at ${path}`);
  return JSON.parse(readFileSync(path, "utf8")) as {
    version: string;
    activationEvents: string[];
    contributes: Record<string, unknown>;
  };
}

describe("activation and client wiring (§2.2.1)", () => {
  test("one stdio LanguageClient on the renown selector over the bundled server, started, returned", async () => {
    const { client, context } = await activateFresh();
    expect(client.id).toBe("renown");
    expect(client.name).toBe("Renown");
    // [ADR-0013] D1 inversion site. Still exact equality against the whole
    // array, still order-pinned — weakening this to toContain/subset would
    // disarm the only positive selector pin. Was [{ language: "renown" }].
    expect(client.clientOptions.documentSelector).toEqual(PINNED_SELECTOR);
    expect(client.serverOptions["run"]?.module).toBe(join("/ext-root", "dist/server.js"));
    expect(client.serverOptions["run"]?.transport).toBe(TransportKind.stdio);
    expect(client.serverOptions["debug"]?.module).toBe(join("/ext-root", "dist/server.js"));
    // bun is spawnable in this environment (the tests run under it), so the
    // probe must have chosen it (§2.2.1).
    expect(client.serverOptions["run"]?.runtime).toBe("bun");
    expect(client.started).toBe(1);
    expect(context.subscriptions.length).toBeGreaterThan(0);
  });

  test("RENOWN_LSP_SERVER_PATH overrides the server module (the F5 dev path)", async () => {
    process.env["RENOWN_LSP_SERVER_PATH"] = "/dev-override/server.ts";
    try {
      const { client } = await activateFresh();
      expect(client.serverOptions["run"]?.module).toBe("/dev-override/server.ts");
    } finally {
      delete process.env["RENOWN_LSP_SERVER_PATH"];
    }
  });
});

describe("the card preview (§2.2.2)", () => {
  test("renown.showCard round-trips renown/card and opens an escaped webview panel", async () => {
    const { client } = await activateFresh();
    client.responder = async (method) =>
      method === "renown/card"
        ? {
            handle: "e_acme-corp",
            path: "entities/e_acme-corp.rn",
            activeVersion: "def-v2",
            definitionText: '<b>Acme</b> & "co"',
            frozen: false,
            driftKinds: [],
          }
        : null;
    const showCard = registeredCommands.get("renown.showCard");
    if (showCard === undefined) throw new Error("vacuity: renown.showCard is not registered");
    await showCard();

    const request = client.requests.find((r) => r.method === "renown/card");
    expect(request?.params).toEqual({ uri: "file:///corpus/docs/notes.md", position: { line: 2, character: 5 } });
    expect(panels.length).toBe(1);
    expect(panels[0]!.viewType).toBe("renownCard");
    expect(panels[0]!.column).toBe(-2);
    const html = panels[0]!.webview.html;
    expect(html).toContain("&lt;b&gt;Acme&lt;/b&gt;");
    expect(html).toContain("&amp;");
    expect(html).not.toContain("<b>Acme");
    expect(html).toContain("e_acme-corp");
    expect(html).toContain("def-v2");
  });

  test("a case-aware card opens the lowercase family while displaying the selected exact form", async () => {
    const { client } = await activateFresh();
    client.responder = async (method) =>
      method === "renown/card"
        ? {
            handle: "Signal",
            path: "lexemes/signal.rn",
            activeVersion: null,
            definitionText: null,
            frozen: false,
            driftKinds: [],
            exactForm: "Signal",
            baseFamily: "signal",
            familyPath: "lexemes/signal.rn",
          }
        : null;
    const showCard = registeredCommands.get("renown.showCard");
    if (showCard === undefined) throw new Error("vacuity: renown.showCard is not registered");
    await showCard();

    expect(openedDocuments).toEqual([join(CORPUS_WITH_REGISTRY, "lexemes/signal.rn")]);
    expect(shownDocuments.length).toBe(1);
    expect(shownDocuments[0]!.options).toEqual({ preview: true, viewColumn: -2 });
    expect(panels.length).toBe(1);
    const html = panels[0]!.webview.html;
    expect(html).toContain("Selected exact form: <strong>^Signal</strong>");
    expect(html).toContain("Base family: <strong>signal</strong>");
    expect(html).toContain("No resolved sense definition.");
  });

  test("a null card result informs instead of opening a panel, and no editor is loud too", async () => {
    const { client } = await activateFresh();
    client.responder = async () => null;
    const showCard = registeredCommands.get("renown.showCard");
    if (showCard === undefined) throw new Error("vacuity: renown.showCard is not registered");
    await showCard();
    expect(panels.length).toBe(0);
    expect(infoMessages).toContain("No entity card at cursor");

    // [ADR-0013] D3, the visible-failure rule: no command may end in a silent
    // return. src/extension.ts:69 returns silently when there is no active
    // editor; that early exit must become exactly one user-visible message
    // (information or error) naming the condition, and still zero panels.
    infoMessages.length = 0;
    errorMessages.length = 0;
    panels.length = 0;
    activeEditor = undefined;
    await showCard();
    expect(panels.length).toBe(0);
    const shown = [...infoMessages, ...errorMessages];
    expect(shown.length).toBe(1);
    expect(shown[0]!).toMatch(/editor/i);
  });

  test("the panel HTML is dependency-free: an escaped <pre>, no scripts, no external fetches", async () => {
    const { client } = await activateFresh();
    client.responder = async () => ({
      handle: "e_widget",
      path: "entities/e_widget.rn",
      activeVersion: "def-v1",
      definitionText: "Widget, the flagship receiver product line.",
      frozen: false,
      driftKinds: [],
    });
    const showCard = registeredCommands.get("renown.showCard");
    if (showCard === undefined) throw new Error("vacuity: renown.showCard is not registered");
    await showCard();
    const html = panels[0]!.webview.html;
    expect(html).toContain("<pre>");
    expect(html).not.toContain("<script");
    expect(html).not.toContain("http://");
    expect(html).not.toContain("https://");
  });
});

describe("the audit status bar (§2.2.3)", () => {
  const AUDIT_OK = {
    ok: true,
    schema: "renown-entities-audit/1",
    receipts: { records: 41, malformed: 1, files: 2 },
    informedUseRate: 0.62,
    rawUses: { count: 12, judged: 3, backlog: [] },
    unclassifiedEdits: 0,
    frozenHandleViolations: 0,
    findings: [],
  };

  test("the three honest states: % informed, no receipts, audit unavailable — refreshed on command", async () => {
    const { client } = await activateFresh();
    const bar = statusBars.at(-1);
    if (bar === undefined) throw new Error("vacuity: no status bar item was created");
    expect(bar.alignment).toBe(2); // StatusBarAlignment.Right
    client.responder = async (method) => (method === "renown/audit" ? AUDIT_OK : null);
    const refresh = registeredCommands.get("renown.refreshAudit");
    if (refresh === undefined) throw new Error("vacuity: renown.refreshAudit is not registered");

    await refresh();
    await until(() => bar.text === "Renown: 62% informed", "the informed state");
    expect(bar.shown).toBeGreaterThan(0);
    expect(bar.tooltip).toContain("41");
    expect(bar.tooltip).toContain("12");

    client.responder = async () => ({ ...AUDIT_OK, receipts: null, informedUseRate: null, note: "no receipts recorded (write-time service not yet in use)" });
    await refresh();
    await until(() => bar.text === "Renown: no receipts", "the no-receipts state");

    client.responder = async () => {
      throw new Error("connection lost");
    };
    await refresh();
    await until(() => bar.text === "Renown: audit unavailable", "the unavailable state");
  });

  test("a resolved ok:false audit envelope is the unavailable state, never NaN-informed (R3 gate R1)", async () => {
    const { client } = await activateFresh();
    const bar = statusBars.at(-1);
    if (bar === undefined) throw new Error("vacuity: no status bar item was created");
    const refresh = registeredCommands.get("renown.refreshAudit");
    if (refresh === undefined) throw new Error("vacuity: renown.refreshAudit is not registered");
    // The server RESOLVES a router failure as a successful LSP response
    // carrying the failure envelope (r3 §1.1.6 — never throws into the
    // connection): { ok: false, schema, errors: [RL002…] } with NO
    // informedUseRate field at all. §2.2.3 pins request/ENVELOPE failure
    // to the unavailable state — `undefined !== null` must not pick the
    // informed branch and render NaN. A packaged install (no router in
    // the vsix) lands on this envelope by default.
    client.responder = async (method) =>
      method === "renown/audit"
        ? { ok: false, schema: "renown-entities-audit/1", errors: [{ code: "RL002", message: "router subprocess failed" }] }
        : null;
    bar.text = "";
    await refresh();
    await until(() => bar.text !== "", "a status render after the ok:false refresh");
    expect(bar.text).toBe("Renown: audit unavailable");
  });

  test("activation itself triggers the first refresh", async () => {
    const { client } = await activateFresh();
    await until(() => client.requests.some((r) => r.method === "renown/audit"), "the activation-time renown/audit request");
  });

  test("the renown/receipt notification triggers a refresh", async () => {
    const { client } = await activateFresh();
    const bar = statusBars.at(-1);
    if (bar === undefined) throw new Error("vacuity: no status bar item was created");
    const handler = client.notificationHandlers.get("renown/receipt");
    if (handler === undefined) throw new Error("vacuity: no renown/receipt notification handler was registered");
    client.responder = async (method) => (method === "renown/audit" ? { ...AUDIT_OK, informedUseRate: 1 } : null);
    handler({ handle: "e_acme-corp", defVersion: "def-v2", channel: "lsp" });
    await until(() => bar.text === "Renown: 100% informed", "the notification-triggered refresh");
  });
});

describe("deactivate (§2.2.1)", () => {
  test("deactivate stops the client", async () => {
    const { client } = await activateFresh();
    const m = await extension();
    await m.deactivate();
    expect(client.stopped).toBe(1);
  });
});

// ─── [ADR-0013] D1: document reach ───────────────────────────────────────────

describe("document reach (ADR-0013 D1, ADR-0015)", () => {
  test("RENOWN_DOCUMENT_SELECTOR has the pinned file filters and writable projection", async () => {
    const { client } = await activateFresh();
    const m = await extension();
    // The exported constant is the pin; the client must be wired with it.
    expect(m.RENOWN_DOCUMENT_SELECTOR).toEqual(PINNED_SELECTOR);
    expect(m.RENOWN_DOCUMENT_SELECTOR.length).toBe(9);
    expect(client.clientOptions.documentSelector).toEqual(PINNED_SELECTOR);
    expect(client.clientOptions.documentSelector).toEqual(m.RENOWN_DOCUMENT_SELECTOR);
    // scheme "file" is part of the eight physical-document pins, not decoration: without it VS Code
    // routes git: diff panes, untitled: scratch buffers and vscode-userdata:
    // documents to a server that rejects every path outside the corpus root.
    expect(m.RENOWN_DOCUMENT_SELECTOR.slice(0, 8).every((filter) => filter.scheme === "file")).toBe(true);
    expect(m.RENOWN_DOCUMENT_SELECTOR[8]).toEqual({ scheme: "reknown-rnd", language: "renown" });
  });

  test("positive reach: native documents and every canonical code host match the selector", async () => {
    const m = await extension();
    const selector = m.RENOWN_DOCUMENT_SELECTOR;
    const SUPPORTED = ["markdown", "plaintext", "renown", "typescript", "typescriptreact", "javascript", "javascriptreact", "python"];
    // Anti-vacuity: an emptied table would otherwise pass this test trivially.
    expect(SUPPORTED.length).toBe(8);
    for (const language of SUPPORTED) {
      expect(matches(selector, { scheme: "file", language })).toBe(true);
    }
    // Sensitivity control: an always-true predicate cannot carry the rows above.
    expect(matches(selector, { scheme: "file", language: "rust" })).toBe(false);
  });

  test("negative reach: unsupported languages and non-file schemes do not match the selector", async () => {
    const m = await extension();
    const selector = m.RENOWN_DOCUMENT_SELECTOR;
    const UNSUPPORTED = ["rust", "go", "ruby"];
    expect(UNSUPPORTED.length).toBe(3);
    for (const language of UNSUPPORTED) {
      expect(matches(selector, { scheme: "file", language })).toBe(false);
    }
    for (const scheme of ["git", "untitled", "vscode-userdata"]) {
      expect(matches(selector, { scheme, language: "markdown" })).toBe(false);
    }
    expect(matches(selector, { scheme: "reknown-rnd", language: "renown" })).toBe(true);
    expect(matches(selector, { scheme: "reknown-rnd", language: "markdown" })).toBe(false);
    // Sensitivity control: an always-false predicate cannot carry the rows above.
    expect(matches(selector, { scheme: "file", language: "markdown" })).toBe(true);
  });

  test("the manifest activationEvents cover pinned languages and the projection filesystem", async () => {
    await extension();
    const manifest = readManifest();
    // The absolute pin…
    expect(manifest.activationEvents).toEqual([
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
    ]);
  });
});

// ─── [ADR-0013] D2: configuration ────────────────────────────────────────────

describe("configuration (ADR-0013 D2)", () => {
  test("renown.corpusRoot unset falls back to the first workspace folder; no folder at all is a visible failure", async () => {
    expect(existsSync(CORPUS_WITH_REGISTRY)).toBe(true);

    // (a) the key is absent entirely — the documented default "" applies.
    const unset = await activateWith(() => undefined);
    expect(unset.client.clientOptions.workspaceFolder?.uri.fsPath).toBe(CORPUS_WITH_REGISTRY);
    expect(unset.client.clientOptions.workspaceFolder?.name).toBe("renown");
    expect(unset.client.clientOptions.workspaceFolder?.index).toBe(0);
    expect(warningMessages).toEqual([]);

    // (b) the key is present and empty — same resolution, read path exercised.
    const empty = await activateWith(() => {
      configValues.set("renown.corpusRoot", "");
    });
    expect(empty.client.clientOptions.workspaceFolder?.uri.fsPath).toBe(CORPUS_WITH_REGISTRY);
    expect(warningMessages).toEqual([]);

    // (c) no workspace folder at all: the client is not started and one
    // warning is shown. activate's return shape is unspecified for this case,
    // so a rejection is tolerated — the pin is "no client, one warning".
    reset();
    workspaceFolders = undefined;
    const m = await extension();
    let failure: unknown = null;
    try {
      await m.activate(fakeContext());
    } catch (error) {
      failure = error;
    }
    expect(failure === null || failure instanceof Error).toBe(true);
    expect(FakeLanguageClient.instances.length).toBe(0);
    expect(warningMessages.length).toBe(1);

    // The pure resolver agrees, filesystem-free.
    const pure = await extension();
    expect(pure.resolveCorpusRoot({ corpusRoot: "" }, "/ws", () => true)).toEqual({ root: "/ws", warning: null });
    const noFolder = pure.resolveCorpusRoot({ corpusRoot: "" }, undefined, () => true);
    expect(noFolder.root).toBe(null);
    expect(typeof noFolder.warning).toBe("string");
  });

  test("renown.corpusRoot absolute is used as-is; relative resolves against the workspace folder", async () => {
    expect(existsSync(CORPUS_WITH_REGISTRY_ALT)).toBe(true);
    expect(join(REPO_ROOT, RELATIVE_CORPUS)).toBe(CORPUS_WITH_REGISTRY);

    const absolute = await activateWith(() => {
      workspaceFolders = [folder(REPO_ROOT)];
      configValues.set("renown.corpusRoot", CORPUS_WITH_REGISTRY_ALT);
    });
    expect(absolute.client.clientOptions.workspaceFolder?.uri.fsPath).toBe(CORPUS_WITH_REGISTRY_ALT);

    const relative = await activateWith(() => {
      workspaceFolders = [folder(REPO_ROOT)];
      configValues.set("renown.corpusRoot", RELATIVE_CORPUS);
    });
    expect(relative.client.clientOptions.workspaceFolder?.uri.fsPath).toBe(CORPUS_WITH_REGISTRY);
    // The relative arm must not leak the bare setting through.
    expect(relative.client.clientOptions.workspaceFolder?.uri.fsPath).not.toBe(RELATIVE_CORPUS);

    const m = await extension();
    expect(m.resolveCorpusRoot({ corpusRoot: "/elsewhere" }, "/ws", () => true)).toEqual({
      root: "/elsewhere",
      warning: null,
    });
    expect(m.resolveCorpusRoot({ corpusRoot: "sub/dir" }, "/ws", () => true)).toEqual({
      root: join("/ws", "sub/dir"),
      warning: null,
    });
  });

  test("a renown.corpusRoot that does not exist warns once, names the value, and still starts at the workspace folder", async () => {
    expect(existsSync(MISSING_DIR)).toBe(false);
    expect(existsSync(join(CORPUS_WITH_REGISTRY, "renown-registry.json"))).toBe(true);

    const { client } = await activateWith(() => {
      configValues.set("renown.corpusRoot", MISSING_DIR);
    });
    // Exactly one warning — the sentinel is silent because the fallback root
    // does carry renown-registry.json, so this count isolates the D2 warning.
    expect(warningMessages.length).toBe(1);
    expect(warningMessages[0]!).toContain(MISSING_DIR);
    // …and the failure is not fatal: the client still starts, rooted at the
    // workspace folder.
    expect(client.clientOptions.workspaceFolder?.uri.fsPath).toBe(CORPUS_WITH_REGISTRY);
    expect(client.started).toBe(1);

    // Differential at the pure resolver: the same input with exists() true
    // must NOT warn, so an unconditionally-warning resolver is red.
    const m = await extension();
    const bad = m.resolveCorpusRoot({ corpusRoot: "/no-such-root" }, "/ws", () => false);
    expect(bad.root).toBe("/ws");
    expect(bad.warning).toContain("/no-such-root");
    expect(m.resolveCorpusRoot({ corpusRoot: "/no-such-root" }, "/ws", () => true)).toEqual({
      root: "/no-such-root",
      warning: null,
    });
  });

  test("renown.serverPath precedence is setting > env > bundled, all three arms", async () => {
    const bundled = join("/ext-root", "dist/server.js");

    // (a) setting and env both set — the setting wins.
    process.env["RENOWN_LSP_SERVER_PATH"] = "/env/server.ts";
    try {
      const winner = await activateWith(() => {
        configValues.set("renown.serverPath", "/setting/server.js");
      });
      expect(winner.client.serverOptions["run"]?.module).toBe("/setting/server.js");

      // (b) setting empty, env set — the env override still wins (this is the
      // pre-ADR-0013 behavior, preserved on purpose).
      const envArm = await activateWith(() => {
        configValues.set("renown.serverPath", "");
      });
      expect(envArm.client.serverOptions["run"]?.module).toBe("/env/server.ts");
    } finally {
      delete process.env["RENOWN_LSP_SERVER_PATH"];
    }

    // (c) neither set — the bundled path.
    const bundledArm = await activateFresh();
    expect(bundledArm.client.serverOptions["run"]?.module).toBe(bundled);

    const m = await extension();
    expect(m.resolveServerModule({ serverPath: "/s" }, { RENOWN_LSP_SERVER_PATH: "/e" }, "/b")).toBe("/s");
    expect(m.resolveServerModule({ serverPath: "" }, { RENOWN_LSP_SERVER_PATH: "/e" }, "/b")).toBe("/e");
    expect(m.resolveServerModule({ serverPath: "" }, {}, "/b")).toBe("/b");
  });
});

// ─── [ADR-0013] D4: the registry sentinel ────────────────────────────────────

describe("the registry sentinel (ADR-0013 D4)", () => {
  test("the sentinel is silent when the resolved root has renown-registry.json and warns once when it does not", async () => {
    expect(existsSync(join(CORPUS_WITH_REGISTRY, "renown-registry.json"))).toBe(true);
    expect(existsSync(join(DIR_WITHOUT_REGISTRY, "renown-registry.json"))).toBe(false);

    // (a) present at the resolved root → zero warnings.
    await activateWith(() => {
      workspaceFolders = [folder(CORPUS_WITH_REGISTRY)];
    });
    expect(warningMessages).toEqual([]);

    // (b) absent → exactly one warning, naming the resolved root and the
    // setting that fixes it. An empty registry is otherwise indistinguishable
    // from a working one: completion is empty, hover null, every occurrence
    // RN006, with no indication why.
    await activateWith(() => {
      workspaceFolders = [folder(DIR_WITHOUT_REGISTRY)];
      activeEditor = {
        document: { uri: fileUri(join(DIR_WITHOUT_REGISTRY, "draft.rn")), languageId: "renown" },
        selection: { active: { line: 0, character: 0 } },
      };
    });
    expect(warningMessages.length).toBe(1);
    expect(warningMessages[0]!).toContain(DIR_WITHOUT_REGISTRY);
    expect(warningMessages[0]!).toContain("renown.corpusRoot");

    // (c) absent at the workspace folder but present at the configured
    // corpusRoot → zero warnings. This is the arm that proves the check runs
    // against the RESOLVED root rather than the workspace folder.
    await activateWith(() => {
      workspaceFolders = [folder(DIR_WITHOUT_REGISTRY)];
      configValues.set("renown.corpusRoot", CORPUS_WITH_REGISTRY);
    });
    expect(warningMessages).toEqual([]);
  });

  test("a code document under a nested corpus starts silently from an ordinary workspace root", async () => {
    const nestedDocument = join(CORPUS_WITH_REGISTRY, "src", "sample.ts");
    expect(existsSync(join(CORPUS_WITH_REGISTRY, "renown-registry.json"))).toBe(true);
    expect(existsSync(join(REPO_ROOT, "renown-registry.json"))).toBe(false);
    await activateWith(() => {
      workspaceFolders = [folder(REPO_ROOT)];
      activeEditor = {
        document: { uri: fileUri(nestedDocument), languageId: "typescript" },
        selection: { active: { line: 0, character: 0 } },
      };
    });
    expect(warningMessages).toEqual([]);
  });

  test("an ordinary Markdown workspace starts no server and shows no Renown warning", async () => {
    reset();
    workspaceFolders = [folder(DIR_WITHOUT_REGISTRY)];
    activeEditor = {
      document: { uri: fileUri(join(DIR_WITHOUT_REGISTRY, "README.md")), languageId: "markdown" },
      selection: { active: { line: 0, character: 0 } },
    };
    const m = await extension();
    const result = await m.activate(fakeContext());
    expect(result).toBeUndefined();
    expect(FakeLanguageClient.instances).toHaveLength(0);
    expect(warningMessages).toEqual([]);
  });
});

// ─── [ADR-0013] D3: the added commands, and no silent failures ───────────────

describe("the added commands (ADR-0013 D3)", () => {
  const AUDIT_REPORT = {
    ok: true,
    schema: "renown-entities-audit/1",
    receipts: { records: 41, malformed: 1, files: 2 },
    informedUseRate: 0.62,
    rawUses: { count: 12, judged: 3, backlog: [] },
    unclassifiedEdits: 0,
    frozenHandleViolations: 0,
    findings: [{ code: "RN006", message: "undeclared rag occurrence acme-corp" }],
  };

  test("renown.showAudit sends the frozen renown/audit request and writes the envelope to a revealed output channel", async () => {
    const { client } = await activateFresh();
    // Only renown/audit is answered: a command that sends renown/card instead
    // gets null and cannot produce any of the content pinned below.
    client.responder = async (method) => (method === "renown/audit" ? AUDIT_REPORT : null);
    const showAudit = registeredCommands.get("renown.showAudit");
    if (showAudit === undefined) throw new Error("vacuity: renown.showAudit is not registered");

    // Drain the activation-time refresh first, then clear: otherwise "an audit
    // request was sent" would be satisfied by the status bar's own refresh and
    // the method pin would collude with a command that sends renown/card.
    await until(() => client.requests.some((r) => r.method === "renown/audit"), "the activation-time refresh");
    client.requests.length = 0;
    await showAudit();
    expect(client.requests.map((r) => r.method)).toEqual(["renown/audit"]);

    expect(outputChannels.length).toBe(1);
    const channel = outputChannels[0]!;
    expect(channel.name).toMatch(/renown/i);
    const text = channelText(channel);
    expect(text).toContain("renown-entities-audit/1");
    // The informed rate, however it is rendered.
    expect(text).toMatch(/0\.62|62\s*%/);
    // The receipt count and the findings, not just the schema line.
    expect(text).toContain("41");
    expect(text).toContain("RN006");
    expect(text).toContain("undeclared rag occurrence acme-corp");
    expect(channel.shown).toBeGreaterThan(0);
  });

  test("renown.showAudit on an ok:false envelope prints every error code and message verbatim, and still reveals", async () => {
    const { client } = await activateFresh();
    const message = "router subprocess failed: exit 2";
    client.responder = async (method) =>
      method === "renown/audit"
        ? { ok: false, schema: "renown-entities-audit/1", errors: [{ code: "RL002", message }] }
        : null;
    const showAudit = registeredCommands.get("renown.showAudit");
    if (showAudit === undefined) throw new Error("vacuity: renown.showAudit is not registered");

    let failure: unknown = null;
    try {
      await showAudit();
    } catch (error) {
      failure = error;
    }
    // The whole point of the command is diagnosing the "audit unavailable"
    // state a packaged install lands on by default, so it must not throw and
    // must not early-return on ok:false.
    expect(failure).toBe(null);
    const channel = outputChannels.at(-1);
    if (channel === undefined) throw new Error("vacuity: renown.showAudit created no output channel");
    const text = channelText(channel);
    expect(text).toContain("RL002");
    expect(text).toContain(message);
    expect(channel.shown).toBeGreaterThan(0);
  });

  test("renown.restartServer stops then starts the same client, in that order", async () => {
    const { client } = await activateFresh();
    expect(client.lifecycle).toEqual(["start"]);
    const restart = registeredCommands.get("renown.restartServer");
    if (restart === undefined) throw new Error("vacuity: renown.restartServer is not registered");
    await restart();
    expect(client.stopped).toBe(1);
    expect(client.started).toBe(2);
    // Counters alone cannot express "in that order".
    expect(client.lifecycle).toEqual(["start", "stop", "start"]);
  });
});

// ─── [ADR-0013] D2: the receipts toggle ──────────────────────────────────────

describe("the receipts toggle (ADR-0013 D2)", () => {
  const RECEIPT_COMMAND = {
    command: "renown.recordReceipt",
    title: "record receipt",
    arguments: [{ handle: "e_acme-corp", defVersion: "def-v2", channel: "lsp" }],
  };
  const ITEM_WITH_COMMAND = {
    label: "acme-corp",
    kind: 12,
    detail: "entity | e_acme-corp",
    documentation: "Acme Corp, the flagship receiver product line.",
    insertText: "acme-corp",
    sortText: "0000",
    data: { handle: "e_acme-corp", defVersion: "def-v2" },
    command: RECEIPT_COMMAND,
  };
  const ITEM_WITHOUT_COMMAND = { label: "orphan", kind: 12, insertText: "orphan" };

  const document = { uri: { toString: () => "file:///corpus/docs/notes.md" } };
  const position = { line: 2, character: 5 };
  const completionContext = { triggerKind: 1 };
  const token = { isCancellationRequested: false };

  async function provide(
    client: FakeLanguageClient,
    items: readonly unknown[],
  ): Promise<{ result: unknown[]; nextArgs: unknown[] }> {
    const middleware = client.clientOptions.middleware?.provideCompletionItem;
    if (middleware === undefined) {
      throw new Error("vacuity: no clientOptions.middleware.provideCompletionItem was installed");
    }
    let nextArgs: unknown[] = [];
    const next = (...args: unknown[]): unknown => {
      nextArgs = args;
      return items.map((item) => ({ ...(item as Record<string, unknown>) }));
    };
    const result = await middleware(document, position, completionContext, token, next);
    if (!Array.isArray(result)) {
      throw new Error("the middleware must preserve the shape `next` returned (an item array)");
    }
    return { result: result as unknown[], nextArgs };
  }

  test("receipts enabled passes completion items through untouched; disabled strips only `command`", async () => {
    // (a) default (key absent) → enabled → byte-identical pass-through.
    const enabled = await activateWith(() => undefined);
    const passthrough = await provide(enabled.client, [ITEM_WITH_COMMAND]);
    expect(passthrough.result.length).toBe(1);
    expect(passthrough.result[0]).toEqual(ITEM_WITH_COMMAND);
    expect((passthrough.result[0] as { command?: unknown }).command).toEqual(RECEIPT_COMMAND);
    // The middleware delegates: `next` receives the arguments it was handed.
    expect(passthrough.nextArgs).toEqual([document, position, completionContext, token]);

    // (b) disabled → the same item minus `command`, every other field
    // deep-equal. This is the differential arm: it is meaningful only because
    // (a) asserted the command survives when receipts are on.
    const disabled = await activateWith(() => {
      configValues.set("renown.receipts.enabled", false);
    });
    const stripped = await provide(disabled.client, [ITEM_WITH_COMMAND]);
    expect(stripped.result.length).toBe(1);
    const withoutCommand: Record<string, unknown> = { ...ITEM_WITH_COMMAND };
    delete withoutCommand["command"];
    expect(stripped.result[0]).toEqual(withoutCommand);
    // Removed, not set to undefined.
    expect(Object.hasOwn(stripped.result[0] as object, "command")).toBe(false);

    // (c) disabled, item that never carried a command → untouched.
    const bare = await provide(disabled.client, [ITEM_WITHOUT_COMMAND]);
    expect(bare.result.length).toBe(1);
    expect(bare.result[0]).toEqual(ITEM_WITHOUT_COMMAND);

    // (d) a non-boolean value is not "off": the documented default is true,
    // so an unreadable setting must not silently disable receipts (that would
    // make informedUseRate null by accident rather than by choice).
    const invalid = await activateWith(() => {
      configValues.set("renown.receipts.enabled", null);
    });
    const tolerated = await provide(invalid.client, [ITEM_WITH_COMMAND]);
    expect(tolerated.result.length).toBe(1);
    expect(tolerated.result[0]).toEqual(ITEM_WITH_COMMAND);
  });
});
