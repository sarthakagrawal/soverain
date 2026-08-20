import { expect, test } from "bun:test";
import { cpSync, mkdtempSync, readFileSync, realpathSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

import { DarksightRuntime } from "../src/service/runtime.js";
import { handleLine } from "../src/service/server.js";
import { loadPublicPackage } from "../src/service/public-package.js";

const LSP_PACKAGE = "@soverain/renown-lsp";

test("Darksight and the public Renown LSP produce the same hover trace", async () => {
  const corpusSource = new URL("../../../conformance/fixtures/renown-r3/corpus/", import.meta.url);
  const root = mkdtempSync(join(tmpdir(), "darksight-trace-"));
  cpSync(corpusSource, root, { recursive: true });
  const corpusRoot = realpathSync(root);
  const documentPath = join(corpusRoot, "docs/notes.md");
  const text = readFileSync(documentPath, "utf8");
  const at = text.indexOf("e_acme-corp") + 3;
  const before = text.slice(0, at);
  const position = { line: before.split("\n").length - 1, character: at - (before.lastIndexOf("\n") + 1) };
  const lsp = await loadPublicPackage<{
    createServerState(root: string, env: Readonly<Record<string, string | undefined>>): unknown;
    hoverAt(state: unknown, document: { readonly uri: string; readonly path: string; readonly text: string }, position: { readonly line: number; readonly character: number }): unknown;
  }>(LSP_PACKAGE);
  const env = { ...process.env, SOVERAIN_HOME: mkdtempSync(join(tmpdir(), "darksight-trace-home-")) };
  const direct = lsp.hoverAt(lsp.createServerState(corpusRoot, env), { uri: pathToFileURL(documentPath).href, path: "docs/notes.md", text }, position);

  const priorHome = process.env.SOVERAIN_HOME;
  process.env.SOVERAIN_HOME = env.SOVERAIN_HOME;
  try {
    const runtime = new DarksightRuntime();
    await handleLine(runtime, JSON.stringify({ jsonrpc: "2.0", id: 1, method: "workspace.open", params: { path: root } }));
    const response = await handleLine(runtime, JSON.stringify({ jsonrpc: "2.0", id: 2, method: "lsp.hover", params: { path: "docs/notes.md", position } }));
    expect("result" in response ? response.result : response).toEqual(direct);
  } finally {
    if (priorHome === undefined) delete process.env.SOVERAIN_HOME;
    else process.env.SOVERAIN_HOME = priorHome;
  }
});
