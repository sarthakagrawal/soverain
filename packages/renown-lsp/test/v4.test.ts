import { expect, test } from "bun:test";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

import { createServerState, resolveDocumentCorpus } from "../src/server.js";
import { definitionAt, documentDiagnostics, hoverAt } from "../src/features.js";

const CORPUS = new URL("../../../conformance/fixtures/renown-r3/corpus/", import.meta.url).pathname;

test("nearest registries select independent corpus contexts unless an override is configured", () => {
  const root = mkdtempSync(join(tmpdir(), "renown-lsp-v4-roots-"));
  const outer = join(root, "outer");
  const inner = join(outer, "nested");
  mkdirSync(join(inner, "docs"), { recursive: true });
  const registry = '{"schemaVersion":"renown/registry@2","dimensions":{},"tags":{}}\n';
  writeFileSync(join(outer, "renown-registry.json"), registry);
  writeFileSync(join(inner, "renown-registry.json"), registry);
  const document = join(inner, "docs", "note.rn");
  writeFileSync(document, "{<Note.>}\n");
  expect(resolveDocumentCorpus(document)).toBe(realpathSync(inner));
  expect(resolveDocumentCorpus(document, outer)).toBe(realpathSync(outer));
});

test("as-composed hover and definition select the explicit historical version", () => {
  const root = mkdtempSync(join(tmpdir(), "renown-lsp-v4-lens-"));
  cpSync(CORPUS, root, { recursive: true });
  const state = createServerState(root, process.env);
  const text = "{<Pinned. ^e_acme-corp(def-v1)>}\n";
  const doc = { uri: pathToFileURL(join(root, "docs", "pinned.rn")).href, path: "docs/pinned.rn", text };
  const position = { line: 0, character: text.indexOf("e_acme") + 2 };
  const composed = hoverAt(state, doc, position, { mode: "as-composed" });
  const defaultLens = hoverAt(state, doc, position);
  const latest = hoverAt(state, doc, position, { mode: "latest" });
  expect(composed?.contents.value).toContain("def-v1");
  expect(defaultLens?.contents.value).toContain("def-v1");
  expect(latest?.contents.value).toContain("def-v2");
  const composedLocation = definitionAt(state, doc, position, { mode: "as-composed" });
  const latestLocation = definitionAt(state, doc, position, { mode: "latest" });
  expect(composedLocation?.range).not.toEqual(latestLocation?.range);
});

test("frozen handles reject unpinned new composition while explicitly pinned history remains navigable", () => {
  const root = mkdtempSync(join(tmpdir(), "renown-lsp-v4-frozen-"));
  cpSync(CORPUS, root, { recursive: true });
  const registryPath = join(root, "renown-registry.json");
  const registry = JSON.parse(readFileSync(registryPath, "utf8")) as { entities: Record<string, unknown> };
  registry.entities.e_pipe = { card: "entities/e_pipe.rn" };
  registry.entities["e_pipe-a"] = { card: "entities/e_pipe-a.rn" };
  registry.entities["e_pipe-b"] = { card: "entities/e_pipe-b.rn" };
  writeFileSync(registryPath, JSON.stringify(registry));
  writeFileSync(join(root, "entities", "e_pipe.rn"), "# e_pipe\n\n{<Pipe before split. ^def-v1(edit(split),drift(referent-split[0.9](judge(model-x))))>}\n\nJudgments:\n\n{<Successors. ^split-into(e_pipe-a,e_pipe-b,effective(def-v1))>}\n");
  writeFileSync(join(root, "entities", "e_pipe-a.rn"), "# e_pipe-a\n\n{<A. ^def-v1(active)>}\n");
  writeFileSync(join(root, "entities", "e_pipe-b.rn"), "# e_pipe-b\n\n{<B. ^def-v1(active)>}\n");
  const state = createServerState(root, process.env);
  const unpinnedText = "{<New use. ^e_pipe>}\n";
  const unpinned = { uri: pathToFileURL(join(root, "docs", "new.rn")).href, path: "docs/new.rn", text: unpinnedText };
  expect(documentDiagnostics(state, unpinned).some((diagnostic) => diagnostic.code === "frozen-handle")).toBe(true);
  const pinnedText = "{<Historical use. ^e_pipe(def-v1)>}\n";
  const pinned = { uri: pathToFileURL(join(root, "docs", "old.rn")).href, path: "docs/old.rn", text: pinnedText };
  expect(documentDiagnostics(state, pinned).some((diagnostic) => diagnostic.code === "frozen-handle")).toBe(false);
  const position = { line: 0, character: pinnedText.indexOf("e_pipe") + 2 };
  expect(hoverAt(state, pinned, position)?.contents.value).toContain("def-v1");
  expect(hoverAt(state, pinned, position, { mode: "custom", versions: { e_pipe: 1 } })?.contents.value).toContain("def-v1");
  expect(hoverAt(state, pinned, position, { mode: "latest" })?.contents.value).toContain("frozen");
  expect(definitionAt(state, pinned, position)?.range).not.toEqual({ start: { line: 0, character: 0 }, end: { line: 0, character: 0 } });
});
