import { createHash } from "node:crypto";
import { watch as watchFs, type FSWatcher } from "node:fs";
import { basename, dirname, join } from "node:path";
import * as vscode from "vscode";

import { markdownProfile, stripDocument } from "../../../packages/renown-core/src/index.ts";
import {
  RND_SEQUENCE_INDEX_FILE,
  RndEngine,
  adoptReknownPackage,
  convertRnToRnd,
  createReknownPackage,
  project,
  publishLegacyMigration,
  recordLooseHead,
  type IdentityResolution,
  type OpenRndSnapshot,
  type PlanPublishOptions,
  type Projection,
  type PublishResult,
  type ReconcileRequired,
  type RndSnapshot,
} from "./rnd-package.js";
import { nearestCorpusRoot, corpusRelativePath } from "./corpus-context.js";

export const RND_SCHEME = "reknown-rnd";
const PREVIEW_SCHEME = "reknown-preview";
const RND_CUSTOM_EDITOR = "renown.rndDocument";

interface CachedProjection {
  readonly root: string;
  readonly snapshot: OpenRndSnapshot;
  readonly projection: Projection;
  readonly mtime: number;
}

export interface RndProviderOptions {
  readonly registerProjection: (projection: {
    readonly uri: string;
    readonly corpusRoot: string;
    readonly logicalPath: string;
    readonly text: string;
    readonly spans: readonly {
      readonly projectionStartByte: number;
      readonly projectionEndByte: number;
      readonly sequenceId: string;
      readonly memberId: string;
      readonly pinnedBlob: string;
      readonly currentPath: string | null;
      readonly memberPath: string;
      readonly memberStartByte: number;
      readonly memberEndByte: number;
    }[];
  }) => void;
  readonly onSaved?: (root: string, result: PublishResult) => void;
  readonly onLooseHeadRecorded?: (path: string) => void;
  readonly preparePublish?: (root: string, text: string) =>
    | { readonly ok: true; readonly supplementalWrites: NonNullable<PlanPublishOptions["supplementalWrites"]> }
    | { readonly ok: false; readonly message: string };
}

function documentFor(uri: vscode.Uri): vscode.TextDocument | undefined {
  return vscode.workspace.textDocuments.find((document) => document.uri.toString() === uri.toString());
}

function trusted(): boolean {
  return (vscode.workspace as typeof vscode.workspace & { isTrusted?: boolean }).isTrusted !== false;
}

function excerpt(source: string): string {
  const value = source.replace(/\s+/g, " ").replace(/[{}<>]/g, "").trim();
  return value.length <= 70 ? value : `${value.slice(0, 67)}…`;
}

export class ReknownRndFileSystemProvider implements vscode.FileSystemProvider, vscode.Disposable {
  readonly #change = new vscode.EventEmitter<vscode.FileChangeEvent[]>();
  readonly onDidChangeFile = this.#change.event;
  readonly #cache = new Map<string, CachedProjection>();
  readonly #engine = new RndEngine();
  readonly #watchers = new Set<FSWatcher>();
  readonly #conflicts = new Set<string>();

  constructor(private readonly options: RndProviderOptions) {}

  watch(uri: vscode.Uri): vscode.Disposable {
    const entry = this.load(uri);
    const targets = entry.snapshot.kind === "v2"
      ? [entry.root, join(entry.snapshot.corpusRoot, RND_SEQUENCE_INDEX_FILE), ...entry.snapshot.members.flatMap((member) => member.absolutePath === null ? [] : [member.absolutePath])]
      : [entry.root];
    const watchers: FSWatcher[] = [];
    for (const target of new Set(targets)) {
      try {
        const watcher = watchFs(target, { persistent: false }, () => this.externalChange(uri));
        watcher.on("error", () => undefined);
        watchers.push(watcher);
        this.#watchers.add(watcher);
      } catch { /* A missing loose head is already represented in snapshot state. */ }
    }
    return new vscode.Disposable(() => {
      for (const watcher of watchers) { watcher.close(); this.#watchers.delete(watcher); }
    });
  }

  readDirectory(): [string, vscode.FileType][] { return []; }
  createDirectory(): void { throw vscode.FileSystemError.NoPermissions("Create a Reknown document with its command."); }
  delete(): void { throw vscode.FileSystemError.NoPermissions("Document deletion is not available through the projection."); }
  rename(): void { throw vscode.FileSystemError.NoPermissions("Rename the physical manifest and its parts from the Explorer."); }

  stat(uri: vscode.Uri): vscode.FileStat {
    const entry = this.load(uri);
    return { type: vscode.FileType.File, ctime: entry.mtime, mtime: entry.mtime, size: Buffer.byteLength(entry.projection.text, "utf8") };
  }

  readFile(uri: vscode.Uri): Uint8Array {
    return Buffer.from(this.load(uri).projection.text, "utf8");
  }

  async writeFile(uri: vscode.Uri, content: Uint8Array): Promise<void> {
    if (!trusted()) throw vscode.FileSystemError.NoPermissions("Untrusted workspaces can inspect Reknown documents but cannot publish revisions.");
    const entry = this.load(uri);
    if (entry.snapshot.kind === "legacy") throw vscode.FileSystemError.NoPermissions("Legacy .rnd packages are read-only. Run Reknown: Migrate Legacy Document after reviewing the preview.");
    const text = Buffer.from(content).toString("utf8");
    let options: PlanPublishOptions = {};
    let planned = this.#engine.planPublish(entry.snapshot.token, text, options);
    if (!planned.ok) throw vscode.FileSystemError.Unavailable(planned.message);
    if (planned.value.kind === "reconcile") {
      const reconciled = await this.reconcile(entry.snapshot, text, planned.value, options);
      if (reconciled === null) throw vscode.FileSystemError.Unavailable("Save cancelled: sequence revisions require reconciliation.");
      options = reconciled;
    }
    const prepared = this.options.preparePublish?.(entry.root, text);
    if (prepared !== undefined && !prepared.ok) throw vscode.FileSystemError.Unavailable(prepared.message);
    if (prepared !== undefined) options = { ...options, supplementalWrites: prepared.supplementalWrites };
    planned = this.#engine.planPublish(entry.snapshot.token, text, options);
    if (!planned.ok) throw vscode.FileSystemError.Unavailable(planned.message);
    if (planned.value.kind !== "publish") throw vscode.FileSystemError.Unavailable(planned.value.message);
    const saved = this.#engine.publish(planned.value);
    if (!saved.ok) { this.#conflicts.add(entry.root); throw vscode.FileSystemError.Unavailable(saved.message); }
    if (!saved.value.changed) return;
    const loaded: CachedProjection = { root: entry.root, snapshot: saved.value.snapshot, projection: project(saved.value.snapshot), mtime: Date.now() };
    this.#cache.set(uri.toString(), loaded);
    this.#conflicts.delete(entry.root);
    this.#change.fire([{ type: vscode.FileChangeType.Changed, uri }]);
    this.options.onSaved?.(entry.root, saved.value);
    this.register(uri, loaded);
  }

  uriFor(root: string): vscode.Uri {
    const uri = vscode.Uri.from({ scheme: RND_SCHEME, path: root });
    const entry = this.load(uri);
    this.register(uri, entry);
    return uri;
  }

  snapshotFor(root: string): OpenRndSnapshot | null {
    try { return this.load(this.uriFor(root)).snapshot; } catch { return null; }
  }

  hasConflict(root: string): boolean { return this.#conflicts.has(root); }

  refreshRepository(repositoryRoot: string): void {
    for (const [key, entry] of this.#cache) {
      if (entry.snapshot.kind !== "v2" || entry.snapshot.repositoryRoot !== repositoryRoot) continue;
      const refreshed = this.#engine.openRnd(entry.root);
      if (refreshed.ok) this.#cache.set(key, { root: entry.root, snapshot: refreshed.value, projection: project(refreshed.value), mtime: Date.now() });
      this.#conflicts.delete(entry.root);
      this.#change.fire([{ type: vscode.FileChangeType.Changed, uri: vscode.Uri.parse(key) }]);
    }
  }

  refreshCorpus(corpusRoot: string): void {
    for (const entry of this.#cache.values()) {
      if (entry.snapshot.kind === "v2" && entry.snapshot.corpusRoot === corpusRoot) {
        this.refreshRepository(entry.snapshot.repositoryRoot);
        return;
      }
    }
  }

  async applyUpdates(root: string, sequenceIds: readonly string[]): Promise<PublishResult | null> {
    if (!trusted()) { void vscode.window.showErrorMessage("Trust this workspace before applying a Reknown revision."); return null; }
    const uri = this.uriFor(root);
    const entry = this.load(uri);
    if (entry.snapshot.kind !== "v2") return null;
    const applied = this.#engine.applyUpdates(entry.snapshot.token, sequenceIds);
    if (!applied.ok) { void vscode.window.showErrorMessage(applied.message); return null; }
    const loaded: CachedProjection = { root, snapshot: applied.value.snapshot, projection: project(applied.value.snapshot), mtime: Date.now() };
    this.#cache.set(uri.toString(), loaded);
    this.#conflicts.delete(root);
    this.#change.fire([{ type: vscode.FileChangeType.Changed, uri }]);
    this.options.onSaved?.(root, applied.value);
    this.register(uri, loaded);
    return applied.value;
  }

  async compareSequence(root: string, sequenceId: string): Promise<void> {
    const snapshot = this.snapshotFor(root);
    if (snapshot?.kind !== "v2") return;
    const member = snapshot.members.find((item) => item.sequenceId === sequenceId);
    if (member === undefined || member.looseSource === null) return;
    const pinned = await vscode.workspace.openTextDocument({ language: "renown", content: member.pinnedSource });
    const loose = await vscode.workspace.openTextDocument({ language: "renown", content: member.looseSource });
    await vscode.window.showTextDocument(pinned, { preview: true });
    await vscode.window.showTextDocument(loose, { preview: true, viewColumn: vscode.ViewColumn.Beside });
  }

  invalidateRoot(root: string): void {
    const uri = vscode.Uri.from({ scheme: RND_SCHEME, path: root });
    this.externalChange(uri);
  }

  invalidateForLooseHead(path: string): void {
    for (const [key, entry] of this.#cache) {
      if (entry.snapshot.kind !== "v2" || !entry.snapshot.members.some((member) => member.absolutePath === path)) continue;
      const uri = vscode.Uri.parse(key);
      const document = documentFor(uri);
      if (document?.isDirty !== true) { this.#cache.delete(key); this.#conflicts.delete(entry.root); }
      else this.#conflicts.add(entry.root);
      this.#change.fire([{ type: vscode.FileChangeType.Changed, uri }]);
    }
  }

  handlePhysicalChange(path: string): void {
    for (const [key, entry] of this.#cache) {
      const relevant = path === entry.root || (entry.snapshot.kind === "v2" && (
        path === join(entry.snapshot.corpusRoot, RND_SEQUENCE_INDEX_FILE)
        || entry.snapshot.members.some((member) => member.absolutePath === path)
      ));
      if (!relevant) continue;
      const uri = vscode.Uri.parse(key);
      const document = documentFor(uri);
      if (document?.isDirty !== true) { this.#cache.delete(key); this.#conflicts.delete(entry.root); }
      else this.#conflicts.add(entry.root);
      this.#change.fire([{ type: vscode.FileChangeType.Changed, uri }]);
    }
  }

  private async reconcile(snapshot: RndSnapshot, text: string, required: ReconcileRequired, base: PlanPublishOptions): Promise<PlanPublishOptions | null> {
    const identities: IdentityResolution[] = [...(base.identities ?? [])];
    const divergences: Record<string, "projection" | "loose"> = { ...(base.divergences ?? {}) };
    for (const ambiguity of required.ambiguities) {
      if (ambiguity.kind === "many-to-many") {
        void vscode.window.showErrorMessage("Several sequences were split/merged together. Undo to isolate one structural change, or merge manually and retry.");
        return null;
      }
      if (ambiguity.kind === "split") {
        const body = text.slice(text.indexOf("\n") + 1);
        const choices: (vscode.QuickPickItem & { readonly index: number })[] = ambiguity.nextIndexes.map((index) => ({ label: `Keep identity on sequence ${String(index + 1)}`, description: excerpt(body), index }));
        const selected = await vscode.window.showQuickPick(choices, { title: "A sequence was split", placeHolder: "Choose which result keeps the prior identity" });
        if (selected === undefined) return null;
        identities.push({ ambiguityId: ambiguity.id, retainedNextIndex: selected.index });
      } else {
        const choices: (vscode.QuickPickItem & { readonly sequenceId: string })[] = ambiguity.oldSequenceIds.map((sequenceId) => {
          const member = snapshot.members.find((item) => item.sequenceId === sequenceId)!;
          return { label: excerpt(member.pinnedSource), description: sequenceId, sequenceId };
        });
        const selected = await vscode.window.showQuickPick(choices, { title: "Sequences were merged", placeHolder: "Choose the identity retained by the merged sequence" });
        if (selected === undefined) return null;
        identities.push({ ambiguityId: ambiguity.id, retainedSequenceId: selected.sequenceId });
      }
    }
    for (const divergence of required.divergences) {
      const choices: { label: string; description: string; value: "projection" | "loose" | "compare" }[] = [
        { label: "Keep projection", description: "Publish the editor text; the other Git revision remains reachable.", value: "projection" },
        ...(divergence.recorded ? [{ label: "Use loose head", description: "Advance this document to the recorded .rn revision.", value: "loose" as const }] : []),
        { label: "Compare", description: "Open both versions side by side, then save again.", value: "compare" },
      ];
      const selected = await vscode.window.showQuickPick(choices, { title: "Projection and loose head both changed", placeHolder: divergence.recorded ? "Choose a revision or compare" : "The loose head must be recorded before it can be applied" });
      if (selected === undefined) return null;
      if (selected.value === "compare") {
        const base = snapshot.members.find((member) => member.sequenceId === divergence.sequenceId)?.pinnedSource ?? "";
        await vscode.window.showTextDocument(await vscode.workspace.openTextDocument({ language: "renown", content: base }), { preview: true, viewColumn: vscode.ViewColumn.One });
        await vscode.window.showTextDocument(await vscode.workspace.openTextDocument({ language: "renown", content: divergence.looseSource }), { preview: true, viewColumn: vscode.ViewColumn.Two });
        const projectionDocument = documentFor(vscode.Uri.from({ scheme: RND_SCHEME, path: snapshot.manifestPath }));
        if (projectionDocument !== undefined) await vscode.window.showTextDocument(projectionDocument, { preview: false, viewColumn: vscode.ViewColumn.Three });
        return null;
      }
      divergences[divergence.sequenceId] = selected.value;
    }
    return { identities, divergences };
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
    const snapshot = this.#engine.openRnd(root);
    if (!snapshot.ok) throw vscode.FileSystemError.Unavailable(snapshot.message);
    const loaded = { root, snapshot: snapshot.value, projection: project(snapshot.value), mtime: Date.now() };
    this.#cache.set(key, loaded);
    return loaded;
  }

  private externalChange(uri: vscode.Uri): void {
    const document = documentFor(uri);
    const root = this.rootOf(uri);
    if (document?.isDirty !== true) { this.#cache.delete(uri.toString()); this.#conflicts.delete(root); }
    else this.#conflicts.add(root);
    this.#change.fire([{ type: vscode.FileChangeType.Changed, uri }]);
  }

  private register(uri: vscode.Uri, entry: CachedProjection): void {
    const corpusRoot = entry.snapshot.kind === "v2" ? entry.snapshot.corpusRoot : nearestCorpusRoot(entry.root);
    if (corpusRoot === null) return;
    const logicalPath = corpusRelativePath(corpusRoot, entry.root) ?? basename(entry.root);
    this.options.registerProjection({
      uri: uri.toString(),
      corpusRoot,
      logicalPath,
      text: entry.projection.text,
      spans: entry.projection.spans.map((span) => ({
        ...span,
        memberPath: span.currentPath ?? span.memberPath,
      })),
    });
  }

  dispose(): void {
    for (const watcher of this.#watchers) watcher.close();
    this.#watchers.clear();
    this.#change.dispose();
    this.#cache.clear();
    this.#conflicts.clear();
  }
}

class ReknownPreviewProvider implements vscode.TextDocumentContentProvider, vscode.Disposable {
  readonly #change = new vscode.EventEmitter<vscode.Uri>();
  readonly onDidChange = this.#change.event;
  readonly #content = new Map<string, string>();
  set(uri: vscode.Uri, content: string): void { this.#content.set(uri.toString(), content); this.#change.fire(uri); }
  provideTextDocumentContent(uri: vscode.Uri): string { return this.#content.get(uri.toString()) ?? ""; }
  dispose(): void { this.#change.dispose(); this.#content.clear(); }
}

class ReknownNoteItem {
  readonly description: string;
  readonly contextValue = "reknownNote";
  readonly command: vscode.Command;
  readonly resourceUri: vscode.Uri;
  readonly label: string;
  constructor(readonly root: string, title: string, updates: number, legacy: boolean) {
    this.label = title;
    this.description = `${basename(root)}${legacy ? " · migration required" : updates > 0 ? ` · ${String(updates)} update${updates === 1 ? "" : "s"}` : ""}`;
    this.command = { command: "renown.openReknownNote", title: "Open Reknown Document", arguments: [vscode.Uri.file(root)] };
    this.resourceUri = vscode.Uri.file(root);
  }
}

export class ReknownNotesTree implements vscode.TreeDataProvider<ReknownNoteItem>, vscode.Disposable {
  readonly #change = new vscode.EventEmitter<ReknownNoteItem | undefined>();
  readonly onDidChangeTreeData = this.#change.event;
  readonly #engine = new RndEngine();
  getTreeItem(item: ReknownNoteItem): vscode.TreeItem {
    const treeItem = new vscode.TreeItem(item.label, vscode.TreeItemCollapsibleState.None);
    treeItem.description = item.description; treeItem.contextValue = item.contextValue; treeItem.command = item.command; treeItem.resourceUri = item.resourceUri;
    return treeItem;
  }
  async getChildren(): Promise<ReknownNoteItem[]> {
    if (typeof (vscode.workspace as unknown as Record<string, unknown>)["findFiles"] !== "function") return [];
    const [v2, legacy] = await Promise.all([vscode.workspace.findFiles("**/*.rnd"), vscode.workspace.findFiles("**/*.rnd/reknown-package.json")]);
    const paths = new Set([...v2.map((uri) => uri.fsPath), ...legacy.map((uri) => dirname(uri.fsPath))]);
    const items: ReknownNoteItem[] = [];
    for (const root of paths) {
      const snapshot = this.#engine.openRnd(root);
      if (!snapshot.ok) continue;
      const title = snapshot.value.kind === "v2" ? snapshot.value.manifest.title : snapshot.value.title;
      const updates = snapshot.value.kind === "v2" ? this.#engine.inspectUpdates(snapshot.value).filter((item) => item.state === "newer" || item.state === "unrecorded").length : 0;
      items.push(new ReknownNoteItem(root, title, updates, snapshot.value.kind === "legacy"));
    }
    return items.sort((a, b) => a.label.localeCompare(b.label));
  }
  refresh(): void { this.#change.fire(undefined); }
  dispose(): void { this.#change.dispose(); }
}

export function installReknownPackages(context: vscode.ExtensionContext, options: RndProviderOptions): ReknownRndFileSystemProvider | null {
  if (typeof (vscode.workspace as unknown as Record<string, unknown>)["registerFileSystemProvider"] !== "function") return null;
  const provider = new ReknownRndFileSystemProvider(options);
  const preview = new ReknownPreviewProvider();
  const notes = new ReknownNotesTree();
  context.subscriptions.push(
    provider,
    preview,
    notes,
    vscode.workspace.registerFileSystemProvider(RND_SCHEME, provider, { isCaseSensitive: true, isReadonly: !trusted() }),
    vscode.workspace.registerTextDocumentContentProvider(PREVIEW_SCHEME, preview),
    vscode.window.registerTreeDataProvider("renown.reknownNotes", notes),
  );

  const openRoot = async (uri?: vscode.Uri): Promise<void> => {
    let root = uri?.fsPath;
    if (root === undefined) root = (await vscode.window.showOpenDialog({ canSelectFiles: true, canSelectFolders: true, canSelectMany: false, openLabel: "Open Reknown Document", filters: { "Reknown Document": ["rnd"] } }))?.[0]?.fsPath;
    if (root === undefined) return;
    try {
      const document = await vscode.workspace.openTextDocument(provider.uriFor(root));
      await vscode.languages.setTextDocumentLanguage(document, "renown");
      await vscode.window.showTextDocument(document, { preview: false });
    } catch (error) { void vscode.window.showErrorMessage(error instanceof Error ? error.message : String(error)); }
  };

  const guardWrite = (): boolean => {
    if (trusted()) return true;
    void vscode.window.showErrorMessage("Trust this workspace before creating, migrating, recording, or applying Reknown revisions.");
    return false;
  };

  context.subscriptions.push(vscode.commands.registerCommand("renown.createReknownNote", async () => {
    if (!guardWrite()) return;
    const target = await vscode.window.showSaveDialog({ saveLabel: "Create Reknown Document", filters: { "Reknown Document": ["rnd"] } });
    if (target === undefined) return;
    const root = target.fsPath.endsWith(".rnd") ? target.fsPath : `${target.fsPath}.rnd`;
    const title = await vscode.window.showInputBox({ prompt: "Reknown document title", value: basename(root, ".rnd") });
    if (title === undefined || title.trim().length === 0) return;
    const created = createReknownPackage(root, title.trim(), ["{<New note.>}\n"]);
    if (!created.ok) { void vscode.window.showErrorMessage(created.message); return; }
    notes.refresh(); await openRoot(vscode.Uri.file(root));
  }));
  context.subscriptions.push(vscode.commands.registerCommand("renown.openReknownNote", openRoot));
  context.subscriptions.push(vscode.commands.registerCommand("renown.adoptReknownNote", async () => {
    if (!guardWrite()) return;
    const files = await vscode.window.showOpenDialog({ canSelectFiles: true, canSelectFolders: false, canSelectMany: true, filters: { Renown: ["rn"] }, openLabel: "Compose in this order" });
    if (files === undefined || files.length === 0) return;
    const confirmed = await vscode.window.showInformationMessage(`Compose these files without deleting them?\n${files.map((file, index) => `${String(index + 1)}. ${basename(file.fsPath)}`).join("\n")}`, { modal: true }, "Compose");
    if (confirmed !== "Compose") return;
    const target = await vscode.window.showSaveDialog({ saveLabel: "Create Reknown Document", filters: { "Reknown Document": ["rnd"] } });
    if (target === undefined) return;
    const root = target.fsPath.endsWith(".rnd") ? target.fsPath : `${target.fsPath}.rnd`;
    const title = await vscode.window.showInputBox({ prompt: "Reknown document title", value: basename(root, ".rnd") });
    if (title === undefined || title.trim().length === 0) return;
    const adopted = adoptReknownPackage(root, title.trim(), files.map((file) => file.fsPath));
    if (!adopted.ok) { void vscode.window.showErrorMessage(adopted.message); return; }
    notes.refresh(); await openRoot(vscode.Uri.file(root));
  }));
  context.subscriptions.push(vscode.commands.registerCommand("renown.convertRnToRnd", async (uri?: vscode.Uri) => {
    if (!guardWrite()) return;
    const source = uri?.fsPath ?? (vscode.window.activeTextEditor?.document.uri.scheme === "file" && vscode.window.activeTextEditor.document.uri.fsPath.endsWith(".rn") ? vscode.window.activeTextEditor.document.uri.fsPath : undefined);
    if (source === undefined) { void vscode.window.showInformationMessage("Open a .rn source before converting it."); return; }
    const target = await vscode.window.showSaveDialog({ saveLabel: "Convert to Reknown Document", filters: { "Reknown Document": ["rnd"] } });
    if (target === undefined) return;
    const root = target.fsPath.endsWith(".rnd") ? target.fsPath : `${target.fsPath}.rnd`;
    const title = await vscode.window.showInputBox({ prompt: "Reknown document title", value: basename(root, ".rnd") });
    if (title === undefined || title.trim().length === 0) return;
    const confirmed = await vscode.window.showInformationMessage(`Create ${basename(root)} with visible sequence heads? ${basename(source)} will remain unchanged.`, { modal: true }, "Convert");
    if (confirmed !== "Convert") return;
    const converted = convertRnToRnd(source, root, title.trim());
    if (!converted.ok) { void vscode.window.showErrorMessage(converted.message); return; }
    notes.refresh(); await openRoot(vscode.Uri.file(root));
  }));
  context.subscriptions.push(vscode.commands.registerCommand("renown.previewReknownNote", async (uri?: vscode.Uri) => {
    const root = uri?.fsPath ?? (vscode.window.activeTextEditor?.document.uri.scheme === RND_SCHEME ? vscode.window.activeTextEditor.document.uri.path : undefined);
    if (root === undefined) return;
    const snapshot = provider.snapshotFor(root);
    if (snapshot === null) return;
    const projection = project(snapshot);
    const stripped = stripDocument(projection.text, { documentId: `${basename(root)}.rn` as never, profile: markdownProfile });
    if (!stripped.ok) { void vscode.window.showErrorMessage("Renown: the document does not parse for preview."); return; }
    const previewUri = vscode.Uri.from({ scheme: PREVIEW_SCHEME, path: `${root}.txt`, query: createHash("sha256").update(projection.text).digest("hex").slice(0, 12) });
    preview.set(previewUri, stripped.output);
    await vscode.window.showTextDocument(await vscode.workspace.openTextDocument(previewUri), { preview: true, viewColumn: vscode.ViewColumn.Beside });
  }));
  context.subscriptions.push(vscode.commands.registerCommand("renown.recordSequenceRevision", async (uri?: vscode.Uri) => {
    if (!guardWrite()) return;
    const path = uri?.fsPath ?? (vscode.window.activeTextEditor?.document.uri.scheme === "file" ? vscode.window.activeTextEditor.document.uri.fsPath : undefined);
    if (path === undefined) return;
    const recorded = recordLooseHead(path);
    if (!recorded.ok) { void vscode.window.showErrorMessage(recorded.message); return; }
    if (recorded.value.changed) { options.onLooseHeadRecorded?.(path); notes.refresh(); void vscode.window.showInformationMessage("Recorded a new loose-head revision. Pinned .rnd documents were not advanced."); }
  }));
  context.subscriptions.push(vscode.commands.registerCommand("renown.applySequenceUpdate", async (root?: vscode.Uri, sequenceId?: string) => {
    const path = root?.fsPath ?? (vscode.window.activeTextEditor?.document.uri.scheme === RND_SCHEME ? vscode.window.activeTextEditor.document.uri.path : undefined);
    if (path === undefined) return;
    const snapshot = provider.snapshotFor(path);
    if (snapshot?.kind !== "v2") return;
    const available = new RndEngine().inspectUpdates(snapshot).filter((item) => item.applicable && (sequenceId === undefined || item.sequenceId === sequenceId));
    const selected = sequenceId === undefined ? await vscode.window.showQuickPick(available.map((item) => ({ label: item.currentPath ?? item.sequenceId, description: `${item.pinnedBlob.slice(0, 10)} → ${item.currentBlob?.slice(0, 10)}`, sequenceId: item.sequenceId })), { canPickMany: true, title: "Apply recorded sequence updates" }) : available.map((item) => ({ sequenceId: item.sequenceId }));
    if (selected === undefined || selected.length === 0) return;
    await provider.applyUpdates(path, selected.map((item) => item.sequenceId)); notes.refresh();
  }));
  context.subscriptions.push(vscode.commands.registerCommand("renown.compareSequenceRevision", async (root?: vscode.Uri, sequenceId?: string) => {
    const path = root?.fsPath ?? (vscode.window.activeTextEditor?.document.uri.scheme === RND_SCHEME ? vscode.window.activeTextEditor.document.uri.path : undefined);
    if (path === undefined || sequenceId === undefined) return;
    await provider.compareSequence(path, sequenceId);
  }));
  context.subscriptions.push(vscode.commands.registerCommand("renown.migrateLegacyRnd", async (uri?: vscode.Uri) => {
    if (!guardWrite()) return;
    const root = uri?.fsPath
      ?? (vscode.window.activeTextEditor?.document.uri.scheme === RND_SCHEME ? vscode.window.activeTextEditor.document.uri.path : undefined)
      ?? (await vscode.window.showOpenDialog({ canSelectFiles: false, canSelectFolders: true, canSelectMany: false, openLabel: "Select legacy .rnd package" }))?.[0]?.fsPath;
    if (root === undefined) return;
    const engine = new RndEngine();
    const migration = engine.migrateLegacy(root);
    if (!migration.ok) { void vscode.window.showErrorMessage(migration.message); return; }
    const confirmed = await vscode.window.showWarningMessage(`Migrate ${basename(root)} to a regular Git-pinned manifest? The legacy package will remain recoverable at ${migration.value.recoveryPath}.`, { modal: true }, "Migrate");
    if (confirmed !== "Migrate") return;
    const published = publishLegacyMigration(migration.value);
    if (!published.ok) { void vscode.window.showErrorMessage(published.message); return; }
    notes.refresh(); await openRoot(vscode.Uri.file(root));
  }));

  const workspaceEvents = vscode.workspace as typeof vscode.workspace & { onDidSaveTextDocument?: (listener: (document: vscode.TextDocument) => unknown) => vscode.Disposable };
  if (typeof workspaceEvents.onDidSaveTextDocument === "function") context.subscriptions.push(workspaceEvents.onDidSaveTextDocument((document) => {
    if (!trusted() || document.uri.scheme !== "file" || document.languageId !== "renown") return;
    const recorded = recordLooseHead(document.uri.fsPath);
    if (!recorded.ok) { void vscode.window.showErrorMessage(recorded.message); return; }
    if (!recorded.value.changed) return;
    provider.invalidateForLooseHead(document.uri.fsPath);
    options.onLooseHeadRecorded?.(document.uri.fsPath);
    notes.refresh();
  }));

  if (typeof (vscode.workspace as unknown as Record<string, unknown>)["createFileSystemWatcher"] === "function") {
    for (const pattern of ["**/*.rnd", "**/*.rnd.parts/*.rn", "**/.renown/sequences.json", "**/.renown/sequence-lineage.jsonl"]) {
      const watcher = vscode.workspace.createFileSystemWatcher(pattern);
      const changed = (uri: vscode.Uri): void => { provider.handlePhysicalChange(uri.fsPath); notes.refresh(); };
      context.subscriptions.push(watcher, watcher.onDidCreate(changed), watcher.onDidChange(changed), watcher.onDidDelete(changed));
    }
  }

  const custom = vscode.window as typeof vscode.window & { registerCustomEditorProvider?: typeof vscode.window.registerCustomEditorProvider };
  if (typeof custom.registerCustomEditorProvider === "function") context.subscriptions.push(custom.registerCustomEditorProvider(RND_CUSTOM_EDITOR, {
    resolveCustomTextEditor(document, panel): void {
      panel.webview.html = "<!doctype html><html><body><p>Opening the native Reknown projection…</p></body></html>";
      void openRoot(document.uri).finally(() => panel.dispose());
    },
  }));

  const workspace = vscode.workspace as typeof vscode.workspace & { onDidGrantWorkspaceTrust?: (listener: () => unknown) => vscode.Disposable };
  if (typeof workspace.onDidGrantWorkspaceTrust === "function") context.subscriptions.push(workspace.onDidGrantWorkspaceTrust(() => notes.refresh()));
  return provider;
}
