import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { actionRagRanges, effectsFromAdapters } from "../src/action-rags-model.ts";
import { installActionRagHighlight } from "../src/action-rags.ts";

const effects = `{<record: effects
schema: renown/effects@1
adapter: svrn3
rags: to | principle | instruction
^effects>}`;

function fixture() {
  const adapters = new Map([["svrn3", { name: "svrn3", manifest: "svrn/config.rn" }], ["ignored", { name: "ignored", manifest: "adapter.json" }]]);
  return { adapters, readFile: (path: string) => path.endsWith("config.rn") ? effects : "{}" };
}

function fakeApi() {
  const decorations: unknown[] = []; const applied: unknown[][] = []; const changes: Array<() => void> = []; let disposed = 0;
  const editor = { document: { uri: { scheme: "file", fsPath: "/corpus/note.rn", toString: () => "file:///corpus/note.rn" }, getText: () => "{<Act. ^principle>}" }, setDecorations: (_type: unknown, ranges: unknown[]) => applied.push(ranges) };
  const api = {
    window: { visibleTextEditors: [editor], createTextEditorDecorationType: (value: unknown) => { decorations.push(value); return { dispose: () => { disposed += 1; } }; }, onDidChangeVisibleTextEditors: () => ({ dispose() {} }) },
    workspace: { onDidChangeTextDocument: (handler: () => void) => { changes.push(handler); return { dispose() {} }; }, onDidChangeConfiguration: () => ({ dispose() {} }) },
    Range: class { constructor(readonly start: unknown, readonly end: unknown) {} },
    Position: class { constructor(readonly line: number, readonly character: number) {} },
  };
  return { api, decorations, applied, changes, disposed: () => disposed };
}

describe("Renown action-rag highlight", () => {
  test("effectsFromAdapters reads a Renown adapter manifest", () => {
    const { adapters, readFile } = fixture(); const result = effectsFromAdapters("/corpus", { adapters }, readFile); expect(result.diagnostics).toEqual([]); expect(result.rags).toEqual(new Set(["to", "principle", "instruction"]));
  });
  test("ranges cover direct and meta rag positions", () => {
    const text = "{<A. ^principle ^to(agent(child))>}"; const ranges = actionRagRanges(text, "note.rn", new Set(["principle", "to", "child"])); expect(ranges.map((range) => range.name)).toEqual(["principle", "to", "child"]); expect(ranges.map((range) => Buffer.from(text).subarray(range.startByte, range.endByte).toString())).toEqual(["principle", "to", "child"]);
  });
  test("rag outside effects set is not ranged", () => expect(actionRagRanges("{<A. ^principle ^note>}", "note.rn", new Set(["principle"])).map((range) => range.name)).toEqual(["principle"]));
  test("one decoration type uses pinned light dark colours and weight", () => {
    const fake = fakeApi(); installActionRagHighlight({ subscriptions: { push() {} } }, { api: fake.api, corpusRoot: "/corpus", environment: { adapters: fixture().adapters }, readFile: fixture().readFile }); expect(fake.decorations).toEqual([{ light: { color: "#6924A8", fontWeight: "600" }, dark: { color: "#D7B7FF", fontWeight: "600" } }]);
  });
  test("ranges refresh on document change", () => { const fake = fakeApi(); installActionRagHighlight({ subscriptions: { push() {} } }, { api: fake.api, corpusRoot: "/corpus", environment: { adapters: fixture().adapters }, readFile: fixture().readFile }); const before = fake.applied.length; fake.changes[0]?.(); expect(fake.applied.length).toBeGreaterThan(before); });
  test("no adapters produces no decoration and no error", () => { const fake = fakeApi(); expect(() => installActionRagHighlight({ subscriptions: { push() {} } }, { api: fake.api, corpusRoot: "/corpus", environment: { adapters: new Map() }, readFile: fixture().readFile })).not.toThrow(); expect(fake.applied.flat()).toEqual([]); });
  test("dispose releases the one decoration type", () => { const fake = fakeApi(); const highlight = installActionRagHighlight({ subscriptions: { push() {} } }, { api: fake.api, corpusRoot: "/corpus", environment: { adapters: fixture().adapters }, readFile: fixture().readFile }); highlight.dispose(); expect(fake.disposed()).toBe(1); });
  test("Darksight mirror owns both new sources", () => { const root = resolve(import.meta.dir, "../../.."); const mirror = JSON.parse(readFileSync(join(root, "fleet/darksight/source-ownership.json"), "utf8")); expect(mirror["extension-semantics"]).toContain("action-rags-model.ts"); expect(mirror["host-adapter"]).toContain("action-rags.ts"); });
});
