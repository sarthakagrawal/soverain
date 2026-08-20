import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process";
import { randomBytes } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { createInterface } from "node:readline";

import * as vscode from "vscode";

import { hostWorkspaceOpenParams } from "../host/workspace-policy.js";

interface RpcRequest {
  readonly jsonrpc: "2.0";
  readonly id: string | number;
  readonly method: string;
  readonly params?: unknown;
}

interface RpcResponse {
  readonly jsonrpc: "2.0";
  readonly id: string | number | null;
  readonly result?: unknown;
  readonly error?: { readonly code: number; readonly message: string; readonly data?: unknown };
}

function isRequest(value: unknown): value is RpcRequest {
  if (typeof value !== "object" || value === null) return false;
  const record = value as Record<string, unknown>;
  return record.jsonrpc === "2.0" && (typeof record.id === "string" || typeof record.id === "number") && typeof record.method === "string";
}

class ServiceClient implements vscode.Disposable {
  readonly #child: ChildProcessWithoutNullStreams;
  readonly #pending = new Map<string | number, { resolve(value: RpcResponse): void; reject(error: Error): void }>();
  readonly #lines;
  readonly #ready: Promise<void>;

  constructor(context: vscode.ExtensionContext) {
    const override = process.env.DARKSIGHT_SERVICE_PATH;
    const packaged = context.asAbsolutePath(`bin/darksight-service-${process.platform}-${process.arch}`);
    const plain = context.asAbsolutePath("bin/darksight-service");
    const source = context.asAbsolutePath("src/service/server.ts");
    const development = context.extensionMode === vscode.ExtensionMode.Development;
    const command = override ?? (!development && existsSync(packaged) ? packaged : !development && existsSync(plain) ? plain : "bun");
    const args = command === "bun" ? [source] : [];
    this.#child = spawn(command, args, { cwd: context.extensionPath, env: process.env, stdio: ["pipe", "pipe", "pipe"] });
    this.#lines = createInterface({ input: this.#child.stdout, crlfDelay: Infinity });
    this.#lines.on("line", (line) => {
      let response: RpcResponse;
      try { response = JSON.parse(line) as RpcResponse; }
      catch { return; }
      if (response.id === null) return;
      const pending = this.#pending.get(response.id);
      if (pending === undefined) return;
      this.#pending.delete(response.id);
      pending.resolve(response);
    });
    const fail = (message: string): void => {
      for (const pending of this.#pending.values()) pending.reject(new Error(message));
      this.#pending.clear();
    };
    this.#child.once("error", (error) => fail(`Darksight service failed: ${error.message}`));
    this.#child.once("exit", (code) => fail(`Darksight service exited (${String(code)})`));
    this.#child.stderr.on("data", (chunk: Buffer) => console.error(`[darksight-service] ${chunk.toString("utf8").trimEnd()}`));
    this.#ready = this.#send({ jsonrpc: "2.0", id: "__darksight_host_handshake__", method: "system.hello", params: {} }).then((response) => {
      const result = typeof response.result === "object" && response.result !== null ? response.result as Record<string, unknown> : null;
      if (result?.protocolVersion !== 2) {
        throw new Error(`Darksight protocol mismatch: host requires 2, service reported ${String(result?.protocolVersion ?? "none")}. Rebuild the service and restart VS Code.`);
      }
    });
  }

  async #send(request: RpcRequest): Promise<RpcResponse> {
    return await new Promise<RpcResponse>((resolveRequest, reject) => {
      this.#pending.set(request.id, { resolve: resolveRequest, reject });
      this.#child.stdin.write(`${JSON.stringify(request)}\n`, (error) => {
        if (error === null || error === undefined) return;
        this.#pending.delete(request.id);
        reject(error);
      });
    });
  }

  async request(request: RpcRequest): Promise<RpcResponse> {
    await this.#ready;
    return await this.#send(request);
  }

  dispose(): void {
    this.#lines.close();
    this.#child.kill();
  }
}

function restrictedResponse(request: RpcRequest, message: string): RpcResponse {
  return { jsonrpc: "2.0", id: request.id, error: { code: -32050, message } };
}

class DarksightView implements vscode.WebviewViewProvider, vscode.Disposable {
  #client: ServiceClient | null = null;
  #view: vscode.WebviewView | null = null;

  constructor(private readonly context: vscode.ExtensionContext) {}

  resolveWebviewView(view: vscode.WebviewView): void {
    this.#view = view;
    const webRoot = vscode.Uri.joinPath(this.context.extensionUri, "web");
    view.webview.options = { enableScripts: true, localResourceRoots: [webRoot] };
    view.webview.html = this.#html(view.webview, webRoot);
    view.webview.onDidReceiveMessage((message: unknown) => void this.#message(message), undefined, this.context.subscriptions);
  }

  reveal(): void {
    if (this.#view !== null) this.#view.show(true);
    else void vscode.commands.executeCommand("workbench.view.extension.darksight");
  }

  async #message(message: unknown): Promise<void> {
    const record = typeof message === "object" && message !== null ? message as Record<string, unknown> : null;
    if (record?.type !== "request" || !isRequest(record.request)) return;
    const request = record.request;
    let forwarded = request;
    if (request.method === "workspace.open") {
      const params = typeof request.params === "object" && request.params !== null ? request.params as Record<string, unknown> : {};
      const path = params.path;
      if (typeof path !== "string") {
        await this.#view?.webview.postMessage({ response: restrictedResponse(request, "A corpus path is required.") });
        return;
      }
      forwarded = {
        ...request,
        params: hostWorkspaceOpenParams(params, {
          trusted: vscode.workspace.isTrusted,
          workspaceRoots: (vscode.workspace.workspaceFolders ?? []).map((folder) => folder.uri.fsPath),
        }),
      };
    }
    try {
      this.#client ??= new ServiceClient(this.context);
      const response = await this.#client.request(forwarded);
      await this.#view?.webview.postMessage({ response });
    } catch (error) {
      await this.#view?.webview.postMessage({
        response: restrictedResponse(request, error instanceof Error ? error.message : String(error)),
      });
    }
  }

  #html(webview: vscode.Webview, webRoot: vscode.Uri): string {
    const htmlPath = vscode.Uri.joinPath(webRoot, "index.html").fsPath;
    const styleUri = webview.asWebviewUri(vscode.Uri.joinPath(webRoot, "styles.css")).toString();
    const scriptUri = webview.asWebviewUri(vscode.Uri.joinPath(webRoot, "app.js")).toString();
    const nonce = randomBytes(18).toString("base64");
    return readFileSync(htmlPath, "utf8")
      .replace('href="./styles.css"', `href="${styleUri}"`)
      .replace(/<script type="module" src="\.\/app\.js[^\"]*"><\/script>/, `<script type="module" nonce="${nonce}" src="${scriptUri}"></script>`)
      .replace(
        /<meta http-equiv="Content-Security-Policy"[^>]+>/,
        `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src ${webview.cspSource}; script-src 'nonce-${nonce}' ${webview.cspSource}; img-src ${webview.cspSource} data:; font-src ${webview.cspSource};">`,
      );
  }

  dispose(): void { this.#client?.dispose(); }
}

export function activate(context: vscode.ExtensionContext): void {
  const view = new DarksightView(context);
  context.subscriptions.push(
    view,
    vscode.window.registerWebviewViewProvider("darksight.overlay", view, { webviewOptions: { retainContextWhenHidden: true } }),
    vscode.commands.registerCommand("darksight.open", () => view.reveal()),
  );
}

export function deactivate(): void {}
