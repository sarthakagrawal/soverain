import { expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { cpSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { ensureCanonicalDefinitionCards } from "../src/definition-repair.js";
import {
  DefinitionViewerController,
  RENOWN_SIDECAR_VIEW_ID,
  buildDefinitionViewerModel,
  renderDefinitionViewerHtml,
} from "../src/definition-viewer.js";
import { mintDefinitionVersion } from "../src/registry-write.js";

const FIXTURE = new URL("../../../conformance/fixtures/renown-r3/corpus/", import.meta.url).pathname;

function corpus(): string {
  const root = mkdtempSync(join(tmpdir(), "renown-definition-viewer-"));
  cpSync(FIXTURE, root, { recursive: true });
  const git = (...args: string[]): void => {
    const result = spawnSync("git", ["-C", root, ...args], { encoding: "utf8" });
    if (result.status !== 0) throw new Error(String(result.stderr));
  };
  git("init", "-q");
  git("config", "user.name", "Human Author");
  git("config", "user.email", "human@example.test");
  git("add", ".");
  git("commit", "-qm", "baseline");
  return root;
}

test("focused rags are unique, first-occurrence ordered, nested, and rendered as literal sequences", () => {
  const root = corpus();
  const path = join(root, "docs", "viewer.rn");
  const text = "{<A note. ^scope-narrowed[0.8] ^wink(happy,curious(kind)) ^wink>}\n";
  const model = buildDefinitionViewerModel(root, path, text, { kind: "current" }, process.env, `file://${path}`);
  expect(model.ok).toBe(true);
  if (!model.ok) return;
  const focused = model.rows.filter((row) => row.current);
  expect(focused.map((row) => row.handle)).toEqual(["scope-narrowed", "wink", "happy", "curious", "kind"]);
  expect(focused.map((row) => row.depth)).toEqual([0, 0, 1, 1, 2]);
  expect(focused.find((row) => row.handle === "wink")?.useCount).toBe(2);
  expect(focused.every((row) => row.section === "Needs Definition Here" && row.repairable && row.editable)).toBe(true);

  const html = renderDefinitionViewerHtml(model, "nonce", "vscode-resource:");
  expect(html).toContain('id="source" class="source" title="docs/viewer.rn">docs/viewer.rn');
  expect(html).toContain("^scope-narrowed");
  expect(html).toContain("^def-v1(active)");
  expect(html).toContain("corpus archive");
  expect(html.match(/repair missing cards/g)?.length).toBe(1);
  expect(html).not.toContain("<textarea");
  expect(html).not.toContain("Renown Definitions");
  expect(html).not.toContain("createWebviewPanel");
  expect(html).not.toContain("linear-gradient");
  expect(html).not.toContain("Voice + sign input");
  const multimodalHtml = renderDefinitionViewerHtml(model, "nonce", "vscode-resource:", true);
  expect(multimodalHtml).toContain('aria-label="Voice and sign input"');
  expect(multimodalHtml).toContain('data-action="multimodal-teach"');
});

test("active definitions edit inline, historical lenses do not, and hostile meanings are escaped", () => {
  const root = corpus();
  const path = join(root, "docs", "viewer.rn");
  const current = buildDefinitionViewerModel(root, path, "{<A note. ^e_acme-corp(def-v1)>}\n", { kind: "current" }, process.env);
  if (!current.ok) throw new Error(current.message);
  const active = current.rows.find((row) => row.handle === "e_acme-corp")!;
  expect(active.activeVersion).toBe(2);
  expect(active.selectedVersion).toBe(2);
  expect(active.editable).toBe(true);

  const historical = buildDefinitionViewerModel(root, path, "{<A note. ^e_acme-corp(def-v1)>}\n", { kind: "as-written" }, process.env);
  if (!historical.ok) throw new Error(historical.message);
  const prior = historical.rows.find((row) => row.handle === "e_acme-corp")!;
  expect(prior.selectedVersion).toBe(1);
  expect(prior.historical).toBe(true);
  expect(prior.editable).toBe(false);
  expect(prior.readOnlyReason).toBe("historical definition lens");

  const hostile = {
    ...current,
    rows: current.rows.map((row) => row.handle === "e_acme-corp" ? { ...row, definition: '</script><img src=x onerror="boom">' } : row),
  };
  const html = renderDefinitionViewerHtml(hostile, "nonce", "vscode-resource:");
  expect(html).not.toContain('</script><img src=x onerror="boom">');
  expect(html).toContain("&lt;/script&gt;&lt;img src=x onerror=&quot;boom&quot;&gt;");
});

test("the compact document outline exposes pinned paths and accessible compare/apply update actions", () => {
  const root = corpus();
  const path = join(root, "docs", "outline.rnd");
  const model = buildDefinitionViewerModel(root, path, "# Outline\n\n{<A note. ^e_acme-corp(def-v2)>}\n", { kind: "current" }, process.env, `reknown-rnd:${path}`, {
    title: "Outline",
    path: "docs/outline.rnd",
    status: "pinned · saved",
    readonly: false,
    sequences: [{
      sequenceId: "11111111-1111-4111-8111-111111111111",
      excerpt: "A note.",
      sourcePath: "docs/outline.rnd.parts/a-note--11111111.rn",
      pinnedBlob: "a".repeat(40),
      updateState: "newer",
    }],
  });
  if (!model.ok) throw new Error(model.message);
  const html = renderDefinitionViewerHtml(model, "nonce", "vscode-resource:");
  expect(html).toContain('aria-label="Document outline"');
  expect(html).toContain("docs/outline.rnd.parts/a-note--11111111.rn");
  expect(html).toContain('data-action="compare-sequence"');
  expect(html).toContain('data-action="apply-sequence"');
  expect(html).toContain("@media (forced-colors:active)");
  expect(html).not.toContain("font-size:clamp(23px");
});

test("batch repair leaves empty meanings inline and the first authored meaning becomes def-v1", () => {
  const root = corpus();
  const path = join(root, "docs", "viewer.rn");
  const text = "{<A note. ^topic ^outer(inner)>}\n";
  const repaired = ensureCanonicalDefinitionCards(root, [{ handle: "topic" }, { handle: "outer" }, { handle: "inner" }]);
  expect(repaired.ok && repaired.changed).toBe(true);
  const placeholders = buildDefinitionViewerModel(root, path, text, { kind: "current" }, process.env);
  if (!placeholders.ok) throw new Error(placeholders.message);
  expect(placeholders.rows.filter((row) => row.current).every((row) => row.section === "Needs Definition Here" && !row.repairable && row.editable)).toBe(true);
  expect(renderDefinitionViewerHtml(placeholders, "nonce", "vscode-resource:")).toContain('data-action="repair" hidden');
  const minted = mintDefinitionVersion(root, "inner", "entities/inner.rn", "The nested meaning.");
  expect(minted.ok && minted.version === 1).toBe(true);
  const defined = buildDefinitionViewerModel(root, path, text, { kind: "current" }, process.env);
  if (!defined.ok) throw new Error(defined.message);
  const inner = defined.rows.find((row) => row.handle === "inner");
  expect(inner?.section).toBe("Defined Here");
  expect(inner?.activeVersion).toBe(1);
  expect(inner?.definition).toBe("The nested meaning.");
  expect(inner?.editable).toBe(true);
});

test("the URI-keyed provider follows eligible sources and batches writing edits while preserving focus", async () => {
  const root = corpus();
  const document = (name: string, handle: string, languageId = "renown") => {
    let text = `{<${name}. ^${handle}>}\n`;
    const fsPath = join(root, "docs", `${name}.rn`);
    return {
      uri: { scheme: "file", fsPath, toString: () => `file://${fsPath}` },
      languageId,
      getText: () => text,
      setText: (next: string) => { text = next; },
      positionAt: (offset: number) => ({ line: 0, character: offset }),
    };
  };
  const a = document("a", "alpha");
  const b = document("b", "beta");
  const markdown = document("notes", "markdown-rag", "markdown");
  const cardPath = join(root, "entities", "e_acme-corp.rn");
  const card = { uri: { scheme: "file", fsPath: cardPath, toString: () => `file://${cardPath}` }, languageId: "renown", getText: () => "" };
  const editorA = { document: a };
  const editorB = { document: b };
  const editorMarkdown = { document: markdown };
  const editorCard = { document: card };
  let active: any = editorA;
  const activeEvents: ((editor: any) => void)[] = [];
  const documentEvents: ((event: any) => void)[] = [];
  let provider: any;
  const commands: string[] = [];
  const multimodalActions: string[] = [];
  const api = {
    window: {
      get activeTextEditor() { return active; },
      onDidChangeActiveTextEditor(listener: (editor: any) => void) { activeEvents.push(listener); return { dispose() {} }; },
      registerWebviewViewProvider(id: string, next: any, options: any) {
        expect(id).toBe(RENOWN_SIDECAR_VIEW_ID);
        expect(options.webviewOptions.retainContextWhenHidden).toBe(true);
        provider = next;
        return { dispose() {} };
      },
      showInformationMessage() { return Promise.resolve(undefined); },
      showErrorMessage() { return Promise.resolve(undefined); },
      showTextDocument() { return Promise.resolve(undefined); },
    },
    workspace: {
      onDidChangeTextDocument(listener: (event: any) => void) { documentEvents.push(listener); return { dispose() {} }; },
    },
    commands: { executeCommand(id: string) { commands.push(id); return Promise.resolve(undefined); } },
    Range: class {},
    Selection: class {},
    TextEditorRevealType: { InCenterIfOutsideViewport: 0 },
  };
  const controller = new DefinitionViewerController({
    corpusFor: () => root,
    lensFor: () => ({ kind: "current" }),
    corpusChanged: (changedRoot) => controller.notifyCorpusChanged(changedRoot),
    multimodalAction: (action) => { multimodalActions.push(action); },
  }, api as never);
  controller.install({ subscriptions: [] } as never);

  const messages: any[] = [];
  const messageEvents: ((message: any) => void)[] = [];
  const visibilityEvents: (() => void)[] = [];
  const disposeEvents: (() => void)[] = [];
  const view: any = {
    title: "wrong",
    visible: true,
    webview: {
      options: {}, html: "", cspSource: "vscode-resource:",
      postMessage(message: any) { messages.push(message); return Promise.resolve(true); },
      onDidReceiveMessage(listener: (message: any) => void) { messageEvents.push(listener); return { dispose() {} }; },
    },
    onDidChangeVisibility(listener: () => void) { visibilityEvents.push(listener); return { dispose() {} }; },
    onDidDispose(listener: () => void) { disposeEvents.push(listener); return { dispose() {} }; },
  };
  provider.resolveWebviewView(view);
  expect(view.title).toBe("renown");
  expect(view.webview.html).toContain("^alpha");
  expect(view.webview.html).toContain('data-action="multimodal-start"');
  messageEvents[0]?.({ type: "multimodal-start" });
  expect(multimodalActions).toEqual(["start"]);

  active = editorB;
  for (const listener of activeEvents) listener(editorB);
  expect(messages.at(-1)?.model.document).toBe("docs/b.rn");
  expect(messages.at(-1)?.model.rows.some((row: any) => row.handle === "beta" && row.current)).toBe(true);
  const afterB = messages.length;
  for (const listener of activeEvents) listener(undefined);
  active = editorMarkdown;
  for (const listener of activeEvents) listener(editorMarkdown);
  active = editorCard;
  for (const listener of activeEvents) listener(editorCard);
  expect(messages).toHaveLength(afterB);

  a.setText("{<Changed A. ^old-alpha>}\n");
  for (const listener of documentEvents) listener({ document: a });
  expect(messages).toHaveLength(afterB);
  b.setText("{<Changed B. ^new-beta>}\n");
  for (const listener of documentEvents) listener({ document: b });
  const beforeRefresh = messages.length;
  for (let i = 0; i < 20; i++) for (const listener of documentEvents) listener({ document: b });
  expect(messages).toHaveLength(beforeRefresh);
  await new Promise((resolve) => setTimeout(resolve, 220));
  expect(messages).toHaveLength(beforeRefresh + 1);
  expect(messages.at(-1)?.model.rows.some((row: any) => row.handle === "new-beta" && row.current)).toBe(true);

  view.visible = false;
  b.setText("{<Changed while hidden. ^hidden-beta>}\n");
  for (const listener of documentEvents) listener({ document: b });
  const hiddenCount = messages.length;
  await new Promise((resolve) => setTimeout(resolve, 220));
  expect(messages).toHaveLength(hiddenCount);
  view.visible = true;
  for (const listener of visibilityEvents) listener();
  expect(messages.at(-1)?.model.rows.some((row: any) => row.handle === "hidden-beta" && row.current)).toBe(true);

  controller.reveal();
  expect(commands).toEqual([`${RENOWN_SIDECAR_VIEW_ID}.focus`]);
  for (const listener of visibilityEvents) listener();
  expect(messages.at(-1)?.model.document).toBe("docs/b.rn");
  controller.dispose();
  for (const listener of disposeEvents) listener();
});
