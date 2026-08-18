import { readFileSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import * as vscode from "vscode";

import { markdownProfile, stripDocument } from "../../../packages/renown-core/src/index.ts";
import { nearestCorpusRoot, corpusRelativePath } from "./corpus-context.js";
import {
  RND_PACKAGE_MANIFEST,
  adoptReknownPackage,
  createReknownPackage,
  projectionForPackage,
  readReknownPackage,
  saveReknownProjection,
  type ReknownProjection,
  type ReknownSaveResult,
} from "./rnd-package.js";

const RND_SCHEME = "reknown-rnd";
const PREVIEW_SCHEME = "reknown-preview";

interface CachedProjection {
  readonly root: string;
  readonly projection: ReknownProjection;
  readonly mtime: number;
}

export interface RndProviderOptions {
  readonly registerProjection: (projection: {
    readonly uri: string;
    readonly corpusRoot: string;
    readonly logicalPath: string;
    readonly spans: readonly {
      readonly projectionStartByte: number;
      readonly projectionEndByte: number;
      readonly memberId: string;
      readonly memberPath: string;
      readonly memberStartByte: number;
      readonly memberEndByte: number;
    }[];
  }) => void;
  readonly onSaved?: (root: string, result: ReknownSaveResult) => void;
}

export class ReknownRndFileSystemProvider implements vscode.FileSystemProvider, vscode.Disposable {
  readonly #change = new vscode.EventEmitter<vscode.FileChangeEvent[]>();
  readonly onDidChangeFile = this.#change.event;
  readonly #cache = new Map<string, CachedProjection>();

  constructor(private readonly options: RndProviderOptions) {}

  watch(): vscode.Disposable { return new vscode.Disposable(() => undefined); }
  readDirectory(): [string, vscode.FileType][] { return []; }
  createDirectory(): void { throw vscode.FileSystemError.NoPermissions("Create a Reknown Note with its command."); }
  delete(): void { throw vscode.FileSystemError.NoPermissions("Package deletion is not available in this build."); }
  rename(): void { throw vscode.FileSystemError.NoPermissions("Package rename is not available through the projection."); }

  stat(uri: vscode.Uri): vscode.FileStat {
    const entry = this.load(uri);
    return { type: vscode.FileType.File, ctime: entry.mtime, mtime: entry.mtime, size: Buffer.byteLength(entry.projection.text, "utf8") };
  }

  readFile(uri: vscode.Uri): Uint8Array {
    return Buffer.from(this.load(uri).projection.text, "utf8");
  }

  writeFile(uri: vscode.Uri, content: Uint8Array): void {
    const root = this.rootOf(uri);
    const saved = saveReknownProjection(root, Buffer.from(content).toString("utf8"));
    if (!saved.ok) throw vscode.FileSystemError.Unavailable(saved.message);
    if (!saved.value.changed) return;
    this.#cache.delete(uri.toString());
    const entry = this.load(uri);
    this.#change.fire([{ type: vscode.FileChangeType.Changed, uri }]);
    this.options.onSaved?.(root, saved.value);
    this.register(uri, entry);
  }

  uriFor(root: string): vscode.Uri {
    const uri = vscode.Uri.from({ scheme: RND_SCHEME, path: root });
    const entry = this.load(uri);
    this.register(uri, entry);
    return uri;
  }

  private rootOf(uri: vscode.Uri): string {
    if (uri.scheme !== RND_SCHEME) throw vscode.FileSystemError.Unavailable("Not a reknown-rnd URI.");
    return uri.path;
  }

  private load(uri: vscode.Uri): CachedProjection {
    const key = uri.toString();
    const cached = this.#cache.get(key);
    if (cached !== undefined) return cached;
    const root = this.rootOf(uri);
    const snapshot = readReknownPackage(root);
    if (!snapshot.ok) throw vscode.FileSystemError.Unavailable(snapshot.message);
    const loaded = { root, projection: projectionForPackage(snapshot.value), mtime: Date.now() };
    this.#cache.set(key, loaded);
    return loaded;
  }

  private register(uri: vscode.Uri, entry: CachedProjection): void {
    const corpusRoot = nearestCorpusRoot(entry.root);
    if (corpusRoot === null) return;
    const logicalPath = corpusRelativePath(corpusRoot, entry.root) ?? `${basename(entry.root)}.rn`;
    this.options.registerProjection({
      uri: uri.toString(),
      corpusRoot,
      logicalPath,
      spans: entry.projection.spans.map((span) => ({
        ...span,
        memberPath: corpusRelativePath(corpusRoot, span.memberPath) ?? span.memberPath,
      })),
    });
  }

  dispose(): void {
    this.#change.dispose();
    this.#cache.clear();
  }
}

class ReknownPreviewProvider implements vscode.TextDocumentContentProvider, vscode.Disposable {
  readonly #change = new vscode.EventEmitter<vscode.Uri>();
  readonly onDidChange = this.#change.event;
  readonly #content = new Map<string, string>();

  set(uri: vscode.Uri, content: string): void {
    this.#content.set(uri.toString(), content);
    this.#change.fire(uri);
  }

  provideTextDocumentContent(uri: vscode.Uri): string {
    return this.#content.get(uri.toString()) ?? "";
  }

  dispose(): void { this.#change.dispose(); this.#content.clear(); }
}

class ReknownNoteItem {
  readonly description: string;
  readonly contextValue = "reknownNote";
  readonly command: vscode.Command;
  readonly resourceUri: vscode.Uri;
  constructor(readonly root: string, title: string) {
    this.label = title;
    this.description = basename(root);
    this.command = { command: "renown.openReknownNote", title: "Open Reknown Note", arguments: [vscode.Uri.file(root)] };
    this.resourceUri = vscode.Uri.file(root);
  }
  readonly label: string;
}

export class ReknownNotesTree implements vscode.TreeDataProvider<ReknownNoteItem>, vscode.Disposable {
  readonly #change = new vscode.EventEmitter<ReknownNoteItem | undefined>();
  readonly onDidChangeTreeData = this.#change.event;
  getTreeItem(item: ReknownNoteItem): vscode.TreeItem {
    const treeItem = new vscode.TreeItem(item.label, vscode.TreeItemCollapsibleState.None);
    treeItem.description = item.description;
    treeItem.contextValue = item.contextValue;
    treeItem.command = item.command;
    treeItem.resourceUri = item.resourceUri;
    return treeItem;
  }
  async getChildren(): Promise<ReknownNoteItem[]> {
    const workspace = vscode.workspace as unknown as Record<string, unknown>;
    if (typeof workspace["findFiles"] !== "function") return [];
    const manifests = await vscode.workspace.findFiles(`**/*.rnd/${RND_PACKAGE_MANIFEST}`);
    const items: ReknownNoteItem[] = [];
    for (const manifest of manifests) {
      const root = dirname(manifest.fsPath);
      const snapshot = readReknownPackage(root);
      if (snapshot.ok) items.push(new ReknownNoteItem(root, snapshot.value.package.title));
    }
    return items.sort((a, b) => a.label.localeCompare(b.label));
  }
  refresh(): void { this.#change.fire(undefined); }
  dispose(): void { this.#change.dispose(); }
}

export function installReknownPackages(context: vscode.ExtensionContext, options: RndProviderOptions): ReknownRndFileSystemProvider | null {
  const workspace = vscode.workspace as unknown as Record<string, unknown>;
  if (typeof workspace["registerFileSystemProvider"] !== "function") return null;
  const provider = new ReknownRndFileSystemProvider(options);
  const preview = new ReknownPreviewProvider();
  const notes = new ReknownNotesTree();
  context.subscriptions.push(
    provider,
    preview,
    notes,
    vscode.workspace.registerFileSystemProvider(RND_SCHEME, provider, { isCaseSensitive: true, isReadonly: false }),
    vscode.workspace.registerTextDocumentContentProvider(PREVIEW_SCHEME, preview),
    vscode.window.registerTreeDataProvider("renown.reknownNotes", notes),
  );

  const openRoot = async (uri?: vscode.Uri): Promise<void> => {
    let root = uri?.fsPath;
    if (root === undefined) {
      const selected = await vscode.window.showOpenDialog({ canSelectFiles: false, canSelectFolders: true, canSelectMany: false, openLabel: "Open Reknown Note" });
      root = selected?.[0]?.fsPath;
    }
    if (root === undefined) return;
    const packageUri = provider.uriFor(root);
    const document = await vscode.workspace.openTextDocument(packageUri);
    await vscode.languages.setTextDocumentLanguage(document, "renown");
    await vscode.window.showTextDocument(document, { preview: false });
  };

  context.subscriptions.push(vscode.commands.registerCommand("renown.createReknownNote", async () => {
    const target = await vscode.window.showSaveDialog({ saveLabel: "Create Reknown Note", filters: { "Reknown Note": ["rnd"] } });
    if (target === undefined) return;
    const root = target.fsPath.endsWith(".rnd") ? target.fsPath : `${target.fsPath}.rnd`;
    const title = await vscode.window.showInputBox({ prompt: "Reknown Note title", value: basename(root, ".rnd") });
    if (title === undefined || title.trim().length === 0) return;
    const created = createReknownPackage(root, title.trim(), ["{<New note.>}\n"]);
    if (!created.ok) { void vscode.window.showErrorMessage(created.message); return; }
    notes.refresh();
    await openRoot(vscode.Uri.file(root));
  }));
  context.subscriptions.push(vscode.commands.registerCommand("renown.openReknownNote", openRoot));
  context.subscriptions.push(vscode.commands.registerCommand("renown.adoptReknownNote", async () => {
    const files = await vscode.window.showOpenDialog({ canSelectFiles: true, canSelectFolders: false, canSelectMany: true, filters: { Renown: ["rn"] }, openLabel: "Adopt in this order" });
    if (files === undefined || files.length === 0) return;
    const previewOrder = files.map((file, index) => `${String(index + 1)}. ${basename(file.fsPath)}`).join("\n");
    const confirmed = await vscode.window.showInformationMessage(`Adopt these files in order?\n${previewOrder}`, { modal: true }, "Adopt");
    if (confirmed !== "Adopt") return;
    const target = await vscode.window.showSaveDialog({ saveLabel: "Create Reknown Note", filters: { "Reknown Note": ["rnd"] } });
    if (target === undefined) return;
    const root = target.fsPath.endsWith(".rnd") ? target.fsPath : `${target.fsPath}.rnd`;
    const title = await vscode.window.showInputBox({ prompt: "Reknown Note title", value: basename(root, ".rnd") });
    if (title === undefined || title.trim().length === 0) return;
    const adopted = adoptReknownPackage(root, title.trim(), files.map((file) => file.fsPath));
    if (!adopted.ok) { void vscode.window.showErrorMessage(adopted.message); return; }
    notes.refresh();
    await openRoot(vscode.Uri.file(root));
  }));
  context.subscriptions.push(vscode.commands.registerCommand("renown.previewReknownNote", async (uri?: vscode.Uri) => {
    const root = uri?.fsPath ?? (vscode.window.activeTextEditor?.document.uri.scheme === RND_SCHEME ? vscode.window.activeTextEditor.document.uri.path : undefined);
    if (root === undefined) return;
    const snapshot = readReknownPackage(root);
    if (!snapshot.ok) { void vscode.window.showErrorMessage(snapshot.message); return; }
    const projection = projectionForPackage(snapshot.value);
    const stripped = stripDocument(projection.text, { documentId: `${basename(root)}.rn` as never, profile: markdownProfile });
    if (!stripped.ok) { void vscode.window.showErrorMessage("Renown: the package does not parse for preview."); return; }
    const previewUri = vscode.Uri.from({ scheme: PREVIEW_SCHEME, path: `${root}.txt` });
    preview.set(previewUri, stripped.output);
    await vscode.window.showTextDocument(await vscode.workspace.openTextDocument(previewUri), { preview: true, viewColumn: vscode.ViewColumn.Beside });
  }));
  return provider;
}
