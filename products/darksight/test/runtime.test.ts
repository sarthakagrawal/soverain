import { describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, realpathSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { DarksightRuntime } from "../src/service/runtime.js";
import { handleLine } from "../src/service/server.js";

function request(id: number, method: string, params: unknown = {}): string {
  return JSON.stringify({ jsonrpc: "2.0", id, method, params });
}

describe("Darksight runtime", () => {
  test("reports the v0.5 baseline without claiming an unearned receipt", async () => {
    const response = await handleLine(new DarksightRuntime(), request(1, "system.hello"));
    expect(response).toMatchObject({
      jsonrpc: "2.0",
      id: 1,
      result: { name: "darksight", compatibility: "uncertified", receipt: null },
    });
  });

  test("opens a regular corpus and inventories .rnd documents", async () => {
    const root = mkdtempSync(join(tmpdir(), "darksight-runtime-"));
    mkdirSync(join(root, "notes"));
    writeFileSync(join(root, "notes", "research.rnd"), "{}\n");
    const response = await handleLine(new DarksightRuntime(), request(2, "workspace.open", { path: root }));
    expect(response).toMatchObject({ result: { corpusRoot: realpathSync(root), reknownNotes: [{ path: "notes/research.rnd", title: "research" }] } });
  });

  test("fails closed at protected workbench boundaries", async () => {
    const runtime = new DarksightRuntime();
    const response = await handleLine(runtime, request(3, "capability.execute", { capabilityId: "renown.splitDefinition", input: {} }));
    expect(response).toMatchObject({ error: { code: -32040 } });
  });

  test("blocks mutations before loading Renown packages in untrusted workspaces", async () => {
    const root = mkdtempSync(join(tmpdir(), "darksight-untrusted-"));
    const runtime = new DarksightRuntime();
    await handleLine(runtime, request(4, "workspace.open", { path: root, trusted: false, allowedRoots: [root] }));
    const response = await handleLine(runtime, request(5, "rnd.create", { path: "note.rnd", title: "Note", sources: ["{<one ^idea>}"] }));
    expect(response).toMatchObject({ error: { code: -32050 } });
  });

  test("fails closed when an untrusted host supplies no workspace roots", async () => {
    const root = mkdtempSync(join(tmpdir(), "darksight-no-workspace-"));
    const response = await handleLine(new DarksightRuntime(), request(6, "workspace.open", {
      path: root,
      trusted: false,
      allowedRoots: [],
    }));
    expect(response).toMatchObject({ error: { code: -32002, data: { allowedRoots: [] } } });
  });

  test("preserves the active corpus when a later open is rejected", async () => {
    const original = mkdtempSync(join(tmpdir(), "darksight-original-"));
    const denied = mkdtempSync(join(tmpdir(), "darksight-denied-"));
    const runtime = new DarksightRuntime();
    await handleLine(runtime, request(7, "workspace.open", { path: original }));

    const response = await handleLine(runtime, request(8, "workspace.open", {
      path: denied,
      trusted: false,
      allowedRoots: [original],
    }));

    expect(response).toMatchObject({ error: { code: -32002 } });
    expect(runtime.corpusRoot).toBe(realpathSync(original));
    const stillOpen = await handleLine(runtime, request(9, "rnd.list"));
    expect(stillOpen).toMatchObject({ result: [] });
    const trustWasAlsoPreserved = await handleLine(runtime, request(12, "rnd.create", {
      path: "note.rnd",
      title: "Note",
      sources: ["{<one ^idea>}"],
    }));
    expect(trustWasAlsoPreserved).not.toMatchObject({ error: { code: -32050 } });
  });

  test("rejects directories for operations that require regular files", async () => {
    const root = mkdtempSync(join(tmpdir(), "darksight-file-kind-"));
    mkdirSync(join(root, "notes"));
    const runtime = new DarksightRuntime();
    await handleLine(runtime, request(10, "workspace.open", { path: root }));
    const response = await handleLine(runtime, request(11, "document.open", { path: "notes" }));
    expect(response).toMatchObject({ error: { code: -32004, message: "Path is not a regular file" } });
  });
});
