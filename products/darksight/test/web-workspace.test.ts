import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";

// The shared web UI is deliberately dependency-free. These functions are the
// same reducer and presentation adapters loaded by both Tauri and VS Code.
// @ts-expect-error JavaScript web module intentionally has no generated declarations.
import * as Workspace from "../web/workspace.js";

const { assertCorpusSnapshot, documentViewModel, groupDocuments, initialWorkspaceState, overviewModel, workspaceTransition } = Workspace;

const corpus = {
  corpusRoot: "/corpora/darksight",
  documents: [
    { path: "research/darksight.rn", kind: "rn", role: "research", title: "darksight", writable: false },
    { path: "entities/cave.rn", kind: "rn", role: "entity-card", title: "cave", writable: false },
    { path: "notes/field.rnd", kind: "rnd", role: "research", title: "field", writable: true },
  ],
  registry: { status: "ready", digest: "abc", entities: 1, propositions: 0, tags: 0, dimensions: 0 },
  counts: { rn: 2, rnd: 1, entities: 1, propositions: 0, issues: 0 },
  entryPoints: [{ path: "research/darksight.rn", label: "darksight", kind: "research" }],
  issues: [],
  authoring: { rn: "workbench-required", rnd: "available" },
};

describe("Darksight visible-workspace story", () => {
  test("a successful open transitions from transport-ready to a populated corpus workspace", () => {
    let state = initialWorkspaceState();
    state = workspaceTransition(state, { type: "service-ready", service: { protocolVersion: 2 } });
    expect(state.phase).toBe("no-corpus");
    state = workspaceTransition(state, { type: "opening" });
    expect(state.phase).toBe("opening");
    state = workspaceTransition(state, { type: "opened", corpus });
    expect(state.phase).toBe("corpus-open");
    expect(state.corpus.documents).toHaveLength(3);
    expect(overviewModel(state.corpus).counts.map((item: { value: number }) => item.value)).toEqual([2, 1, 1, 0]);
    expect(groupDocuments(state.corpus).map((group: { documents: readonly unknown[] }) => group.documents.length)).toEqual([1, 1, 0, 1]);
  });

  test("a rejected second open preserves the visible corpus", () => {
    let state = workspaceTransition(initialWorkspaceState(), { type: "opened", corpus });
    state = workspaceTransition(state, { type: "opening" });
    state = workspaceTransition(state, { type: "open-error", error: "denied" });
    expect(state.phase).toBe("corpus-open");
    expect(state.corpus.corpusRoot).toBe("/corpora/darksight");
    expect(state.error).toBe("denied");
  });

  test("invalid service data cannot replace the current UI state", () => {
    expect(() => assertCorpusSnapshot({ corpusRoot: "/broken", documents: [] })).toThrow("invalid corpus snapshot");
  });

  test("native document adapters tell the truth about the available write boundary", () => {
    const rn = documentViewModel(corpus.documents[0], { text: "{<darkness>}\n", versionToken: "v1" });
    expect(rn).toMatchObject({ kind: "rn", writable: false, versionToken: "v1" });
    expect(rn.readonlyReason).toContain("workbench");
    const editableRn = documentViewModel(
      { ...corpus.documents[0], writable: true },
      { text: "{<darkness>}\n", versionToken: "v1", writable: true, authoring: "available" },
    );
    expect(editableRn).toMatchObject({ kind: "rn", writable: true, readonlyReason: null, versionToken: "v1" });
    const rnd = documentViewModel(corpus.documents[2], { projection: { text: "{<light>}\n", readonlyReason: null }, snapshot: { token: "v2" } });
    expect(rnd).toMatchObject({ kind: "rnd", writable: true, text: "{<light>}\n", versionToken: "v2" });
  });

  test("the shipped DOM and controller bind open results to visible workspace elements", () => {
    const html = readFileSync(new URL("../web/index.html", import.meta.url), "utf8");
    const app = readFileSync(new URL("../web/app.js", import.meta.url), "utf8");
    for (const id of ["corpus-tree", "overview", "workspace-status", "document-view", "registry-status"]) expect(html).toContain(`id="${id}"`);
    expect(app).toContain('dispatch({ type: "opened", corpus: result.corpus })');
    expect(app).toContain('rpc("document.save"');
    expect(app).toContain("versionToken: active.view.versionToken");
    expect(app).toContain("renderTree(corpus)");
    expect(app).toContain("renderOverview(corpus)");
    expect(app).not.toContain("selected ? elements.availability.textContent");
  });
});
