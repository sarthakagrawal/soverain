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
 * Task 4, subtask 1 of 2: 9 tests + the R1 amendment leg = 10 (14 for
 * the task).
 */
import { describe, test, expect, mock } from "bun:test";
import { join } from "node:path";

const EXTENSION_URL = new URL("../src/extension.ts", import.meta.url);

// ─── The pinned mock seam (§2.3) ─────────────────────────────────────────────

interface StatusBar { alignment: unknown; text: string; tooltip: string; shown: number }
interface Panel { viewType: string; column: unknown; webview: { html: string } }

const registeredCommands = new Map<string, (...args: unknown[]) => unknown>();
const statusBars: StatusBar[] = [];
const panels: Panel[] = [];
const infoMessages: string[] = [];

const TransportKind = { stdio: 90, ipc: 91, pipe: 92, socket: 93 };

class FakeLanguageClient {
  static instances: FakeLanguageClient[] = [];
  started = 0;
  stopped = 0;
  readonly requests: { method: string; params: unknown }[] = [];
  readonly notificationHandlers = new Map<string, (params: unknown) => void>();
  responder: (method: string, params: unknown) => Promise<unknown> = async () => null;

  constructor(
    readonly id: string,
    readonly name: string,
    readonly serverOptions: Record<string, { module?: string; transport?: unknown; runtime?: string }>,
    readonly clientOptions: { documentSelector?: unknown },
  ) {
    FakeLanguageClient.instances.push(this);
  }

  start(): Promise<void> {
    this.started += 1;
    return Promise.resolve();
  }

  stop(): Promise<void> {
    this.stopped += 1;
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
    showInformationMessage: (message: string) => {
      infoMessages.push(message);
      return Promise.resolve(undefined);
    },
    activeTextEditor: {
      document: { uri: { toString: () => "file:///corpus/docs/notes.md" } },
      selection: { active: { line: 2, character: 5 } },
    },
  },
  commands: {
    registerCommand: (id: string, handler: (...args: unknown[]) => unknown) => {
      registeredCommands.set(id, handler);
      return { dispose: () => undefined };
    },
  },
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
  FakeLanguageClient.instances.length = 0;
}

interface ExtensionModule {
  activate(context: unknown): Promise<{ client: FakeLanguageClient }> | { client: FakeLanguageClient };
  deactivate(): Promise<void> | void;
}

async function extension(): Promise<ExtensionModule> {
  return (await import(EXTENSION_URL.href)) as unknown as ExtensionModule;
}

function fakeContext(): { subscriptions: unknown[]; asAbsolutePath: (p: string) => string } {
  return { subscriptions: [], asAbsolutePath: (p: string) => join("/ext-root", p) };
}

async function activateFresh(): Promise<{ client: FakeLanguageClient; context: ReturnType<typeof fakeContext> }> {
  reset();
  const m = await extension();
  const context = fakeContext();
  const result = await m.activate(context);
  const client = FakeLanguageClient.instances.at(-1);
  if (client === undefined) throw new Error("vacuity: activate constructed no LanguageClient");
  expect(result.client).toBe(client);
  return { client, context };
}

async function until(predicate: () => boolean, label: string, timeout = 2_000): Promise<void> {
  const start = Date.now();
  while (!predicate()) {
    if (Date.now() - start > timeout) throw new Error(`timed out waiting for ${label}`);
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
}

describe("activation and client wiring (§2.2.1)", () => {
  test("one stdio LanguageClient on the renown selector over the bundled server, started, returned", async () => {
    const { client, context } = await activateFresh();
    expect(client.id).toBe("renown");
    expect(client.name).toBe("Renown");
    expect(client.clientOptions.documentSelector).toEqual([{ language: "renown" }]);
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

  test("a null card result informs instead of opening a panel", async () => {
    const { client } = await activateFresh();
    client.responder = async () => null;
    const showCard = registeredCommands.get("renown.showCard");
    if (showCard === undefined) throw new Error("vacuity: renown.showCard is not registered");
    await showCard();
    expect(panels.length).toBe(0);
    expect(infoMessages).toContain("No entity card at cursor");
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
