import { describe, expect, test } from "bun:test";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import { DarksightRuntime } from "../src/service/runtime.js";
import { handleLine } from "../src/service/server.js";

function request(id: number, method: string, params: unknown = {}): string {
  return JSON.stringify({ jsonrpc: "2.0", id, method, params });
}

const FIXTURES = new URL("./fixtures/", import.meta.url);

async function isolatedHome<T>(run: () => Promise<T>): Promise<T> {
  const prior = process.env.SOVERAIN_HOME;
  process.env.SOVERAIN_HOME = mkdtempSync(join(tmpdir(), "darksight-home-"));
  try { return await run(); }
  finally {
    if (prior === undefined) delete process.env.SOVERAIN_HOME;
    else process.env.SOVERAIN_HOME = prior;
  }
}

describe("Darksight runtime", () => {
  test("reports the current Renown baseline without claiming an unearned receipt", async () => {
    const response = await handleLine(new DarksightRuntime(), request(1, "system.hello"));
    expect(response).toMatchObject({
      jsonrpc: "2.0",
      id: 1,
      result: { name: "darksight", protocolVersion: 2, compatibility: "uncertified", receipt: null },
    });
  });

  test("opens an .rn-only corpus as a populated workspace snapshot", async () => {
    await isolatedHome(async () => {
      const root = mkdtempSync(join(tmpdir(), "darksight-rn-only-"));
      cpSync(fileURLToPath(new URL("rn-only/", FIXTURES)), root, { recursive: true });
      const response = await handleLine(new DarksightRuntime(), request(2, "workspace.open", { path: root }));
      expect(response).toMatchObject({
        result: {
          corpus: {
            corpusRoot: realpathSync(root),
            registry: { status: "ready", entities: 1, propositions: 1 },
            counts: { rn: 3, rnd: 0, entities: 1, propositions: 1, issues: 0 },
            authoring: { rn: "workbench-required", rnd: "available" },
          },
        },
      });
      const corpus = (response as { result: { corpus: { documents: readonly { path: string; role: string }[] } } }).result.corpus;
      expect(corpus.documents.map((document) => [document.path, document.role])).toEqual([
        ["entities/cave.rn", "entity-card"],
        ["entities/prop_light-casts-shadow.rn", "proposition-card"],
        ["research/darksight.rn", "research"],
      ]);
    });
  });

  test("inventories .rnd files and legacy .rnd directories without following their contents", async () => {
    await isolatedHome(async () => {
      const root = mkdtempSync(join(tmpdir(), "darksight-mixed-"));
      cpSync(fileURLToPath(new URL("mixed/", FIXTURES)), root, { recursive: true });
      cpSync(fileURLToPath(new URL("legacy/old.rnd", FIXTURES)), join(root, "old.rnd"), { recursive: true });
      const response = await handleLine(new DarksightRuntime(), request(20, "workspace.open", { path: root }));
      expect(response).toMatchObject({ result: { corpus: { counts: { rn: 1, rnd: 2 } } } });
      const documents = (response as { result: { corpus: { documents: readonly { path: string; kind: string }[] } } }).result.corpus.documents;
      expect(documents.map((document) => [document.path, document.kind])).toEqual([
        ["document.rnd", "rnd"],
        ["old.rnd", "legacy-rnd"],
        ["research.rn", "rn"],
      ]);
    });
  });

  test("reports an invalid registry inside the corpus snapshot", async () => {
    await isolatedHome(async () => {
      const root = mkdtempSync(join(tmpdir(), "darksight-invalid-registry-"));
      cpSync(fileURLToPath(new URL("invalid-registry/", FIXTURES)), root, { recursive: true });
      const response = await handleLine(new DarksightRuntime(), request(21, "workspace.open", { path: root }));
      expect(response).toMatchObject({ result: { corpus: { registry: { status: "invalid" }, counts: { issues: 1 } } } });
    });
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

  test("opens .rn text with a version token and fails closed before workbench-backed saves", async () => {
    await isolatedHome(async () => {
      const root = mkdtempSync(join(tmpdir(), "darksight-document-"));
      writeFileSync(join(root, "note.rn"), "{<A note. ^idea>}\n");
      const runtime = new DarksightRuntime();
      await handleLine(runtime, request(30, "workspace.open", { path: root }));
      const opened = await handleLine(runtime, request(31, "document.open", { path: "note.rn" }));
      expect(opened).toMatchObject({ result: { path: "note.rn", text: "{<A note. ^idea>}\n", writable: false, authoring: "workbench-required" } });
      expect((opened as { result: { versionToken: string } }).result.versionToken).toMatch(/^[0-9a-f]{64}$/);
      const save = await handleLine(runtime, request(32, "document.save", { path: "note.rn", text: "changed", versionToken: "stale" }));
      expect(save).toMatchObject({ error: { code: -32040, data: { operation: "workbench.documentSave" } } });
    });
  });

  test("records an issued completion receipt without trusting a browser-supplied receipt", async () => {
    await isolatedHome(async () => {
      const root = mkdtempSync(join(tmpdir(), "darksight-completion-receipt-"));
      cpSync(fileURLToPath(new URL("../../../conformance/fixtures/renown-r3/corpus/", import.meta.url)), root, { recursive: true });
      const path = "docs/notes.md";
      const text = readFileSync(join(root, path), "utf8");
      const at = text.indexOf("e_acme-corp") + 3;
      const before = text.slice(0, at);
      const position = { line: before.split("\n").length - 1, character: at - before.lastIndexOf("\n") - 1 };
      const runtime = new DarksightRuntime();
      await handleLine(runtime, request(33, "workspace.open", { path: root }));
      const completed = await handleLine(runtime, request(34, "lsp.completions", { path, text, position }));
      if (!("result" in completed) || !Array.isArray(completed.result)) throw new Error("Expected completion results");
      const item = completed.result.find((candidate) => candidate.label === "e_acme-corp");
      expect(item?.command?.command).toBe("renown.recordReceipt");

      const accepted = await handleLine(runtime, request(35, "lsp.acceptCompletion", { path, text, item }));
      expect(accepted).toMatchObject({ result: { recorded: true } });
      const records = readFileSync(join(root, ".renown", "receipts", "lsp.jsonl"), "utf8").trim().split("\n").map((line) => JSON.parse(line));
      expect(records).toHaveLength(1);
      expect(records[0]).toMatchObject({ channel: "lsp", writer: "darksight-service/0.6.0", handle: "e_acme-corp", document: path });

      const forged = structuredClone(item);
      forged.command.arguments[0].contextSha256 = "0".repeat(64);
      const ignoredForgery = await handleLine(runtime, request(36, "lsp.acceptCompletion", { path, text, item: forged }));
      expect(ignoredForgery).toMatchObject({ result: { recorded: true } });
      const afterForgery = readFileSync(join(root, ".renown", "receipts", "lsp.jsonl"), "utf8").trim().split("\n").map((line) => JSON.parse(line));
      expect(afterForgery).toHaveLength(2);
      expect(afterForgery[1].contextSha256).not.toBe("0".repeat(64));

      const stale = structuredClone(item);
      stale.textEdit.newText = "forged-handle";
      const rejected = await handleLine(runtime, request(37, "lsp.acceptCompletion", { path, text, item: stale }));
      expect(rejected).toMatchObject({ error: { code: -32602 } });
      expect(readFileSync(join(root, ".renown", "receipts", "lsp.jsonl"), "utf8").trim().split("\n")).toHaveLength(2);
    });
  });

  test("rejects malformed reconciliation choices before invoking the RND engine", async () => {
    const root = mkdtempSync(join(tmpdir(), "darksight-rnd-validation-"));
    const runtime = new DarksightRuntime();
    await handleLine(runtime, request(40, "workspace.open", { path: root }));
    const identities = await handleLine(runtime, request(41, "rnd.save", {
      snapshotToken: "token",
      text: "{<projection>}",
      identities: [{ ambiguityId: "", retainedNextIndex: -1 }],
    }));
    expect(identities).toMatchObject({ error: { code: -32602 } });
    const divergences = await handleLine(runtime, request(42, "rnd.save", {
      snapshotToken: "token",
      text: "{<projection>}",
      divergences: { sequence: "overwrite-everything" },
    }));
    expect(divergences).toMatchObject({ error: { code: -32602 } });
  });

  test("compiles .rnd Markdown and derives revision actions through public Renown packages", async () => {
    const root = mkdtempSync(join(tmpdir(), "darksight-rnd-workbench-"));
    const initialized = Bun.spawnSync(["git", "init", "--quiet", root]);
    expect(initialized.exitCode).toBe(0);
    const runtime = new DarksightRuntime();
    await handleLine(runtime, request(50, "workspace.open", { path: root }));
    const created = await handleLine(runtime, request(51, "rnd.create", {
      path: "destiny.rnd",
      title: "Monochrome destiny",
      sources: ["{<The shadows are cast by glorious light. ^cave>}\n"],
    }));
    expect(created).not.toHaveProperty("error");
    const preview = await handleLine(runtime, request(52, "rnd.preview", { path: "destiny.rnd" }));
    expect(preview).toMatchObject({ result: { path: "destiny.rnd", markdown: "# Monochrome destiny\n\nThe shadows are cast by glorious light.\n", lints: [] } });
    const updates = await handleLine(runtime, request(53, "rnd.inspectUpdates", { path: "destiny.rnd" }));
    expect(updates).toMatchObject({ result: { path: "destiny.rnd", legacy: false, updates: [] } });
  });

  test("persists atomic settings and remembers only successfully opened trusted corpora", async () => {
    await isolatedHome(async () => {
      const root = mkdtempSync(join(tmpdir(), "darksight-settings-corpus-"));
      const runtime = new DarksightRuntime();
      const opened = await handleLine(runtime, request(60, "workspace.open", { path: root, remember: true }));
      expect(opened).not.toHaveProperty("error");
      const updated = await handleLine(runtime, request(61, "settings.updateMany", { values: {
        "renown.receipts.enabled": false,
        "renown.inlineDiagnostics.enabled": false,
        "renown.inlineDiagnostics.maxLength": 64,
      } }));
      expect(updated).toMatchObject({ result: { settings: {
        "renown.corpusRoot": realpathSync(root),
        "renown.receipts.enabled": false,
        "renown.inlineDiagnostics.enabled": false,
        "renown.inlineDiagnostics.maxLength": 64,
      } } });
      const invalid = await handleLine(runtime, request(62, "settings.updateMany", { values: {
        "renown.receipts.enabled": true,
        "renown.inlineDiagnostics.maxLength": 12,
      } }));
      expect(invalid).toMatchObject({ error: { code: -32602 } });
      const restarted = await handleLine(new DarksightRuntime(), request(63, "settings.get"));
      expect(restarted).toMatchObject({ result: { settings: {
        "renown.receipts.enabled": false,
        "renown.inlineDiagnostics.maxLength": 64,
      } } });
    });
  });
});
