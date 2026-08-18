import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { isAbsolute, relative, sep } from "node:path";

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

interface SaveBarrier {
  readonly ok: boolean;
  readonly head?: string;
  readonly digest?: string;
  readonly message?: string;
}

export interface CertifiedEditorContext {
  readonly corpusRoot: string;
  readonly repositoryRoot: string;
  readonly targetPath: string;
  readonly repositoryTargetPath: string;
  barrier(): SaveBarrier;
  reload(): void;
}

export interface AiControllerHost {
  certifiedContext(document: vscode.TextDocument): CertifiedEditorContext | null;
}

interface SessionOpened {
  readonly sessionId: string;
  readonly head: string;
  readonly paths: readonly string[];
}

interface DisclosureDescriptor {
  readonly schemaVersion: "renown/disclosure-descriptor@1";
  readonly sessionId: string;
  readonly challenge: string;
  readonly checkpointDigest: string;
  readonly receiptDigest: string;
  readonly head: string;
  readonly fragments: readonly { readonly path: string; readonly startByte: number; readonly endByte: number; readonly contentSha256: string }[];
}

interface ProposalResponse {
  readonly schemaVersion: "renown/proposal-response@1";
  readonly proposal: {
    readonly schemaVersion: "renown/insertion-proposal@1";
    readonly targetPath: string;
    readonly baseSha256: string;
    readonly bytePosition: number;
    readonly insertionBase64: string;
    readonly insertionSha256: string;
    readonly finalSha256: string;
    readonly proposalDigest: string;
  };
  readonly approvalToken: string;
}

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

function sha256(value: Buffer): string { return createHash("sha256").update(value).digest("hex"); }

function relativePath(root: string, path: string): string | null {
  const value = relative(root, path).split(sep).join("/");
  return value !== "" && !isAbsolute(value) && value !== ".." && !value.startsWith("../") ? value : null;
}

function strictText(bytes: Buffer): string {
  try { return new TextDecoder("utf-8", { fatal: true }).decode(bytes); }
  catch { throw new Error("The certified proposal did not contain strict UTF-8."); }
}

function canonicalBase64(value: string): Buffer {
  const decoded = Buffer.from(value, "base64");
  if (decoded.toString("base64") !== value) throw new Error("The certified proposal contained non-canonical bytes.");
  return decoded;
}

function validHello(value: AgentHello): boolean {
  const root = value as unknown as Record<string, unknown>;
  const prerequisiteNames = [
    "auditV2", "identityCheckpoints", "nativeHarkness", "sessionRevocation",
    "witnessedAudit", "writRenown", "writtenEnforcement",
  ];
  const evidence = value.evidence as unknown;
  return Object.keys(root).sort().join(",") === "certified,evidence,prerequisites,protocol,quarantined,serviceMode"
    && value.protocol === "renown-agent/1" && value.serviceMode === "certified-linux"
    && typeof value.certified === "boolean" && typeof value.quarantined === "boolean"
    && value.prerequisites !== null && typeof value.prerequisites === "object" && !Array.isArray(value.prerequisites)
    && Object.keys(value.prerequisites).sort().join(",") === prerequisiteNames.join(",")
    && Object.values(value.prerequisites).every((ready) => typeof ready === "boolean")
    && evidence !== null && typeof evidence === "object" && !Array.isArray(evidence)
    && Object.values(evidence as Record<string, unknown>).every((digest) => typeof digest === "string" && /^[0-9a-f]{64}$/u.test(digest));
}

function validPreview(value: AgentPreview): boolean {
  const root = value as unknown as Record<string, unknown>;
  return Object.keys(root).sort().join(",") === "model,task,text"
    && (value.task === "formal" || value.task === "writer" || value.task === "mixed")
    && (value.model === "local-math" || value.model === "local-writer" || value.model === "mixed")
    && typeof value.text === "string";
}

export function createAiController(context: vscode.ExtensionContext, host: AiControllerHost): AiController {
  const output = vscode.window.createOutputChannel("Renown AI");
  const status = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Right, 99);
  status.name = "Renown AI";
  const previews = new PreviewDocuments();
  const provider = vscode.workspace.registerTextDocumentContentProvider("renown-ai-preview", previews);
  const disposables: vscode.Disposable[] = [output, status, previews, provider];
  let activeCancellation: vscode.CancellationTokenSource | null = null;
  context.subscriptions.push(...disposables);

  async function hello(mode: Exclude<RenownAiMode, "off">): Promise<AgentHello> {
    const state = await requestAgent<AgentHello>(mode, "hello", {}, 15_000);
    if (mode === "certified-linux" && !validHello(state)) throw new Error("Certified broker returned an invalid status contract.");
    return state;
  }

  async function requireCertified(mode: Exclude<RenownAiMode, "off">): Promise<AgentHello | null> {
    if (mode !== "certified-linux") {
      void vscode.window.showErrorMessage("Renown AI: this command requires certified-linux mode.");
      return null;
    }
    const state = await hello(mode);
    if (!state.certified || state.quarantined) {
      const missing = Object.entries(state.prerequisites)
        .filter(([, ready]) => !ready)
        .map(([name]) => name)
        .sort();
      void vscode.window.showErrorMessage(`Renown AI: certified-linux is unavailable${state.quarantined ? "; the broker is quarantined" : missing.length === 0 ? "" : `; missing ${missing.join(", ")}`}.`);
      return null;
    }
    return state;
  }

  function requireTrustedMutation(): boolean {
    if (vscode.workspace.isTrusted !== false) return true;
    void vscode.window.showErrorMessage("Renown AI: trust this workspace before creating a machine zone or publishing an insertion.");
    return false;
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
    activeCancellation = new vscode.CancellationTokenSource();
    try {
      const result = await requestAgent<AgentPreview>(
        mode, "preview", { task: taskFromLabel(label), prompt, selection },
        label.startsWith("Formal") || label.startsWith("Mixed") ? 620_000 : 140_000,
        activeCancellation.token,
      );
      if (!validPreview(result)) throw new Error("Local preview broker returned an invalid result contract.");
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
    } finally {
      activeCancellation.dispose(); activeCancellation = null;
    }
  }

  function editorSnapshot(corpusRoot: string): { readonly schemaVersion: "renown/editor-snapshot@1"; readonly complete: true; readonly documents: readonly unknown[] } {
    const documents = (vscode.workspace.textDocuments ?? []).flatMap((document) => {
      if (document.uri.scheme !== "file" || !document.uri.fsPath.endsWith(".rn")) return [];
      const path = relativePath(corpusRoot, document.uri.fsPath);
      if (path === null) return [];
      const bytes = document.isDirty ? Buffer.from(document.getText(), "utf8") : readFileSync(document.uri.fsPath);
      return [{ path, dirty: document.isDirty, bytesSha256: sha256(bytes) }];
    });
    return { schemaVersion: "renown/editor-snapshot@1", complete: true, documents };
  }

  function cleanEditor(editor: vscode.TextEditor, certified: CertifiedEditorContext, session: SessionOpened, baseSha256: string): Record<string, unknown> {
    if (editor.document.isDirty) throw new Error("Save the target before creating or applying a certified proposal.");
    const disk = readFileSync(editor.document.uri.fsPath);
    if (sha256(disk) !== baseSha256) throw new Error("The target bytes changed after proposal preparation.");
    const barrier = certified.barrier();
    if (!barrier.ok || barrier.digest === undefined || barrier.head !== session.head) throw new Error(`The Renown save queue barrier failed${barrier.message === undefined ? "." : `: ${barrier.message}.`}`);
    return {
      schemaVersion: "renown/editor-clean@1", targetPath: certified.targetPath, baseSha256,
      repositoryHead: session.head, saveQueueBarrierDigest: barrier.digest,
      documentVersion: editor.document.version, clean: true, observedAt: new Date().toISOString(),
    };
  }

  async function chooseScope(corpusRoot: string, targetPath: string): Promise<readonly string[] | null> {
    const choices = [...new Set([
      targetPath,
      ...(vscode.workspace.textDocuments ?? []).flatMap((document) => {
        if (document.uri.scheme !== "file" || !document.uri.fsPath.endsWith(".rn")) return [];
        const path = relativePath(corpusRoot, document.uri.fsPath);
        return path === null ? [] : [path];
      }),
    ])].sort().map((path) => ({ label: path, picked: path === targetPath }));
    const picked = await vscode.window.showQuickPick(choices, {
      canPickMany: true, ignoreFocusOut: true,
      placeHolder: "Select the exact committed .rn files this one session may disclose",
    });
    if (picked === undefined || picked.length === 0) return null;
    return picked.map((item) => item.label).sort();
  }

  async function createMachineZone(): Promise<void> {
    if (!requireTrustedMutation()) return;
    const editor = vscode.window.activeTextEditor;
    if (editor === undefined || editor.document.uri.scheme !== "file" || !editor.document.uri.fsPath.endsWith(".rn")) {
      void vscode.window.showErrorMessage("Renown AI: open a native .rn file to create a machine zone.");
      return;
    }
    if (!editor.selection.isEmpty) {
      void vscode.window.showErrorMessage("Renown AI: machine-zone creation is insertion-only; clear the selection first.");
      return;
    }
    const start = editor.selection.active;
    const inserted = "{< ^machine-zone1>}\n";
    const accepted = await editor.edit((builder) => builder.insert(start, inserted), { undoStopBefore: true, undoStopAfter: true });
    if (!accepted) throw new Error("VS Code refused the user-authored machine-zone insertion.");
    editor.selection = new vscode.Selection(start.translate(0, 2), start.translate(0, 2));
  }

  async function propose(mode: Exclude<RenownAiMode, "off">): Promise<void> {
    if (!requireTrustedMutation()) return;
    if (await requireCertified(mode) === null) return;
    const editor = vscode.window.activeTextEditor;
    if (editor === undefined || editor.document.uri.scheme !== "file" || !editor.document.uri.fsPath.endsWith(".rn")) throw new Error("Open a native .rn file before proposing an insertion.");
    if (!editor.selection.isEmpty || editor.document.isDirty) throw new Error("Certified proposals require an empty cursor selection in a saved, clean .rn document.");
    const certified = host.certifiedContext(editor.document);
    if (certified === null) throw new Error("The active document is outside the resolved corpus or Git repository.");
    const scopePaths = await chooseScope(certified.corpusRoot, certified.targetPath);
    if (scopePaths === null) return;
    const taskLabel = await vscode.window.showQuickPick(
      ["Writer — language and corpus work", "Formal — logic and mathematics", "Mixed — formal conclusions, writer presentation"],
      { placeHolder: "Choose the exact certified model route" },
    );
    if (taskLabel === undefined) return;
    const prompt = await vscode.window.showInputBox({ title: "Certified insertion request", prompt: "Describe the complete Renown sequence(s) to propose.", ignoreFocusOut: true });
    if (prompt === undefined || prompt === "") return;
    const vocabulary = await vscode.window.showQuickPick(["Allow normal model vocabulary", "Use only words from the disclosed corpus"], {
      placeHolder: "Choose the code-enforced vocabulary policy",
    });
    if (vocabulary === undefined) return;
    const insertionPolicy = vscode.workspace.getConfiguration("renown").get<string>("ai.insertionPolicy", "machine-zones");
    const retries = vscode.workspace.getConfiguration("renown").get<number>("ai.vocabularyRetries", 2);
    const before = readFileSync(editor.document.uri.fsPath);
    const editorBytes = Buffer.from(editor.document.getText(), "utf8");
    if (!editorBytes.equals(before)) throw new Error("VS Code's clean document bytes do not exactly match disk; reload it before certified use.");
    const offset = editor.document.offsetAt(editor.selection.active);
    const bytePosition = Buffer.byteLength(editor.document.getText().slice(0, offset), "utf8");
    const scopeRevision = `scope-${Date.now().toString()}-${createHash("sha256").update(scopePaths.join("\0")).digest("hex").slice(0, 12)}`;
    let session: SessionOpened | null = null;
    activeCancellation = new vscode.CancellationTokenSource();
    status.text = "$(sync~spin) Renown AI: certified proposal"; status.show();
    try {
      session = await requestAgent<SessionOpened>(mode, "session.open", {
        repositoryRoot: certified.repositoryRoot, corpusRoot: certified.corpusRoot,
        scopeRevision, policyRevision: "renown-vscode-certified-v1", paths: scopePaths, query: null,
        insertionPolicy,
      }, 30_000, activeCancellation.token);
      if (typeof session.sessionId !== "string" || !/^[0-9a-zA-Z._:-]+$/u.test(session.sessionId)
        || !/^[0-9a-f]{40,64}$/u.test(session.head) || session.paths.join("\0") !== scopePaths.join("\0")) throw new Error("Certified broker returned an invalid session binding.");
      const disclosure = await requestAgent<DisclosureDescriptor>(mode, "disclosure.prepare", {
        sessionId: session.sessionId, editor: editorSnapshot(certified.corpusRoot),
      }, 60_000, activeCancellation.token);
      if (disclosure.schemaVersion !== "renown/disclosure-descriptor@1" || disclosure.sessionId !== session.sessionId
        || disclosure.head !== session.head || !Array.isArray(disclosure.fragments)) throw new Error("Certified broker returned an invalid disclosure descriptor.");
      const detail = disclosure.fragments.map((fragment) => `${fragment.path} bytes ${String(fragment.startByte)}–${String(fragment.endByte)} sha256:${fragment.contentSha256}`).join("\n");
      const consent = await vscode.window.showWarningMessage(
        "This is one-way consent to disclose the exact committed fragments below to LM Studio. Revocation can restore future agent identity state, but cannot make the model forget disclosed bytes.",
        { modal: true, detail }, "Disclose once",
      );
      if (consent !== "Disclose once") return;
      const baseSha256 = sha256(before);
      const response = await requestAgent<ProposalResponse>(mode, "proposal.create", {
        sessionId: session.sessionId, challenge: disclosure.challenge, oneWayConsent: true,
        targetPath: certified.targetPath, bytePosition,
        editor: cleanEditor(editor, certified, session, baseSha256), task: taskFromLabel(taskLabel), prompt,
        corpusVocabularyOnly: vocabulary.startsWith("Use only"), vocabularyRetries: retries,
      }, 1_900_000, activeCancellation.token);
      const proposal = response.proposal;
      if (response.schemaVersion !== "renown/proposal-response@1" || proposal.schemaVersion !== "renown/insertion-proposal@1"
        || proposal.targetPath !== certified.targetPath || proposal.baseSha256 !== baseSha256 || proposal.bytePosition !== bytePosition
        || typeof response.approvalToken !== "string" || response.approvalToken === "") throw new Error("Certified broker returned an invalid proposal binding.");
      const insertion = canonicalBase64(proposal.insertionBase64);
      const final = Buffer.concat([before.subarray(0, bytePosition), insertion, before.subarray(bytePosition)]);
      if (sha256(insertion) !== proposal.insertionSha256 || sha256(final) !== proposal.finalSha256) throw new Error("Certified proposal bytes failed local commitment verification.");
      const previewUri = vscode.Uri.parse(`renown-ai-preview:/${Date.now().toString()}-${certified.targetPath.replace(/[^a-zA-Z0-9._-]/gu, "_")}`);
      previews.put(previewUri, strictText(final));
      await vscode.workspace.openTextDocument(previewUri);
      await vscode.commands.executeCommand("vscode.diff", editor.document.uri, previewUri, `Renown AI proposal — ${certified.targetPath}`, { preview: true });
      const approval = await vscode.window.showWarningMessage(
        "Apply this exact insertion and provenance sidecar as one Git commit? No existing source byte may be replaced or deleted.",
        { modal: true, detail: `proposal sha256:${proposal.proposalDigest}\nfinal sha256:${proposal.finalSha256}` }, "Apply exact insertion",
      );
      if (approval !== "Apply exact insertion") return;
      const applied = await requestAgent<Record<string, unknown>>(mode, "proposal.apply", {
        proposalDigest: proposal.proposalDigest, approvalToken: response.approvalToken,
        editor: cleanEditor(editor, certified, session, baseSha256),
      }, 90_000, activeCancellation.token);
      if (applied["ok"] !== true || typeof applied["commit"] !== "string") throw new Error(typeof applied["message"] === "string" ? applied["message"] : "The apply authority rejected the insertion.");
      certified.reload();
      if (vscode.window.activeTextEditor?.document.uri.toString() === editor.document.uri.toString() && !editor.document.isDirty) {
        await vscode.commands.executeCommand("workbench.action.files.revert");
      }
      status.text = "$(check) Renown AI: insertion committed";
      output.appendLine(`certified apply complete: proposal=${proposal.proposalDigest} commit=${applied["commit"]}`);
      void vscode.window.showInformationMessage(`Renown AI committed the approved insertion (${String(applied["commit"]).slice(0, 12)}).`);
    } finally {
      activeCancellation.dispose(); activeCancellation = null;
      if (session !== null) {
        try {
          await requestAgent(mode, "session.narrow", { sessionId: session.sessionId, retainedPaths: [] }, 60_000);
          output.appendLine(`certified session revoked: ${session.sessionId}`);
        } catch (error) {
          status.text = "$(error) Renown AI: revocation failed";
          const message = error instanceof Error ? error.message : String(error);
          output.appendLine(`REVOCATION FAILURE: ${message}`); output.show(true);
          void vscode.window.showErrorMessage(`Renown AI revocation failed; certified service is unavailable pending operator recovery. ${message}`);
        }
      }
    }
  }

  async function run(command: AiCommand, mode: Exclude<RenownAiMode, "off">): Promise<void> {
    if (command === "renown.ai.preview") { await preview(mode); return; }
    if (command === "renown.ai.createMachineZone") { await createMachineZone(); return; }
    if (command === "renown.ai.proposeInsertion") { await propose(mode); return; }
    if (await requireCertified(mode) === null) return;
    const report = await requestAgent<unknown>(mode, "audit.status", {}, 15_000);
    output.appendLine(JSON.stringify(report, null, 2)); output.show(true);
  }

  return {
    run,
    dispose: () => {
      activeCancellation?.cancel(); activeCancellation?.dispose(); activeCancellation = null;
      for (const disposable of [...disposables].reverse()) {
        try { disposable.dispose(); } catch { /* AI disposal must never interfere with Renown's language client. */ }
      }
    },
  };
}
