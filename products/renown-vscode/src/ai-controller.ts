import * as vscode from "vscode";

import {
  requestAgent,
  type AgentHello,
  type AgentPreview,
  type RenownAiMode,
  type RenownAiTask,
} from "./ai-client.js";

type AiCommand =
  | "renown.ai.preview"
  | "renown.ai.proposeInsertion"
  | "renown.ai.createMachineZone"
  | "renown.ai.showSessionAudit";

class PreviewDocuments implements vscode.TextDocumentContentProvider, vscode.Disposable {
  private readonly content = new Map<string, string>();
  private readonly changed = new vscode.EventEmitter<vscode.Uri>();
  readonly onDidChange = this.changed.event;

  put(uri: vscode.Uri, text: string): void {
    this.content.set(uri.toString(), text);
    this.changed.fire(uri);
  }

  provideTextDocumentContent(uri: vscode.Uri): string {
    return this.content.get(uri.toString()) ?? "";
  }

  dispose(): void {
    this.changed.dispose();
    this.content.clear();
  }
}

export interface AiController extends vscode.Disposable {
  run(command: AiCommand, mode: Exclude<RenownAiMode, "off">): Promise<void>;
}

function taskFromLabel(label: string): RenownAiTask {
  if (label.startsWith("Formal")) return "formal";
  if (label.startsWith("Mixed")) return "mixed";
  return "writer";
}

export function createAiController(context: vscode.ExtensionContext): AiController {
  const output = vscode.window.createOutputChannel("Renown AI");
  const status = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Right, 99);
  status.name = "Renown AI";
  const previews = new PreviewDocuments();
  const provider = vscode.workspace.registerTextDocumentContentProvider("renown-ai-preview", previews);
  const disposables: vscode.Disposable[] = [output, status, previews, provider];
  context.subscriptions.push(...disposables);

  async function hello(mode: Exclude<RenownAiMode, "off">): Promise<AgentHello> {
    return await requestAgent<AgentHello>(mode, "hello", {}, 5_000);
  }

  async function requireCertified(mode: Exclude<RenownAiMode, "off">): Promise<AgentHello | null> {
    if (mode !== "certified-linux") {
      void vscode.window.showErrorMessage("Renown AI: this command requires certified-linux mode.");
      return null;
    }
    const state = await hello(mode);
    if (!state.certified) {
      const missing = Object.entries(state.prerequisites)
        .filter(([, ready]) => !ready)
        .map(([name]) => name)
        .sort();
      void vscode.window.showErrorMessage(`Renown AI: certified-linux is unavailable${missing.length === 0 ? "." : `; missing ${missing.join(", ")}.`}`);
      return null;
    }
    return state;
  }

  async function preview(mode: Exclude<RenownAiMode, "off">): Promise<void> {
    if (mode !== "local-preview") {
      void vscode.window.showErrorMessage("Renown AI: preview is available only in local-preview mode.");
      return;
    }
    if (process.platform !== "darwin") {
      void vscode.window.showErrorMessage("Renown AI: local-preview requires the Mac extension host.");
      return;
    }
    const label = await vscode.window.showQuickPick(
      ["Writer — language and corpus work", "Formal — logic and mathematics", "Mixed — formal conclusions, writer presentation"],
      { placeHolder: "Choose the explicit local model route" },
    );
    if (label === undefined) return;
    const prompt = await vscode.window.showInputBox({
      title: "Renown AI local preview",
      prompt: "Enter or paste the exact text to disclose to LM Studio.",
      ignoreFocusOut: true,
    });
    if (prompt === undefined || prompt === "") return;

    let selection: string | null = null;
    const editor = vscode.window.activeTextEditor;
    if (editor !== undefined && !editor.selection.isEmpty) {
      const disclosure = await vscode.window.showQuickPick(["Prompt only", "Include current selection"], {
        placeHolder: "Choose the exact disclosure",
      });
      if (disclosure === undefined) return;
      if (disclosure === "Include current selection") selection = editor.document.getText(editor.selection);
    }

    status.text = "$(sync~spin) Renown AI: local preview";
    status.tooltip = "Uncertified local preview; no corpus write or apply capability";
    status.show();
    try {
      const result = await requestAgent<AgentPreview>(
        mode,
        "preview",
        { task: taskFromLabel(label), prompt, selection },
        label.startsWith("Formal") || label.startsWith("Mixed") ? 620_000 : 140_000,
      );
      const uri = vscode.Uri.parse(`renown-ai-preview:/${Date.now().toString()}-${result.task}.md`);
      previews.put(uri, result.text);
      const document = await vscode.workspace.openTextDocument(uri);
      await vscode.window.showTextDocument(document, { preview: true, preserveFocus: false });
      status.text = "$(check) Renown AI: preview ready";
      output.appendLine(`preview complete: task=${result.task} model=${result.model}`);
    } catch (error) {
      status.text = "$(error) Renown AI: unavailable";
      const message = error instanceof Error ? error.message : String(error);
      output.appendLine(message);
      output.show(true);
      void vscode.window.showErrorMessage(message);
    }
  }

  async function run(command: AiCommand, mode: Exclude<RenownAiMode, "off">): Promise<void> {
    if (command === "renown.ai.preview") {
      await preview(mode);
      return;
    }
    const state = await requireCertified(mode);
    if (state === null) return;
    if (command === "renown.ai.showSessionAudit") {
      const report = await requestAgent<unknown>(mode, "audit.status", {}, 5_000);
      output.appendLine(JSON.stringify(report, null, 2));
      output.show(true);
      return;
    }
    void vscode.window.showErrorMessage("Renown AI: the certified apply service has not admitted this operation.");
  }

  return {
    run,
    dispose: () => {
      for (const disposable of [...disposables].reverse()) {
        try {
          disposable.dispose();
        } catch {
          // AI disposal must never interfere with the Renown language client.
        }
      }
    },
  };
}
