import { expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, realpathSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { WritingMonitor } from "../src/writing-monitor.js";
import { compareWritingSessions, parseWritingSnapshot, readWritingSessions, renderWritingHistory } from "../src/writing-report.js";
import { WritingSession } from "../src/writing-session.js";

test("the editor monitor is explicit, document-scoped, and persists native sign metrics without prose", async () => {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "renown-monitor-host-")));
  for (const path of ["dist/extension.js", "dist/server.js", "media/renown-multimodal.swift", "media/signrep-worker.py"]) {
    mkdirSync(dirname(join(root, path)), { recursive: true }); writeFileSync(join(root, path), "fixture artifact");
  }
  let change: (event: any) => void = () => {};
  let close: (document: any) => void = () => {};
  const commands = new Map<string, () => unknown>();
  const uri = (text: string) => ({ toString: () => text });
  const document = { uri: uri("file:///private-novel.rn"), languageId: "renown", getText: () => "Secret novel text", isClosed: false };
  const context: any = { subscriptions: [], globalStorageUri: { fsPath: join(root, "storage") }, asAbsolutePath: (path: string) => join(root, path) };
  const api: any = {
    StatusBarAlignment: { Right: 1 }, ViewColumn: { Beside: 2 }, Uri: { file: uri },
    window: { state: { focused: true }, activeTextEditor: { document },
      createStatusBarItem: () => ({ show() {}, hide() {}, dispose() {} }),
      showQuickPick: async (items: any[]) => items.find((item) => item.frictionKind === "annotations"),
      showInformationMessage() {}, showWarningMessage() {}, showErrorMessage() {},
    },
    workspace: { isTrusted: true,
      onDidChangeTextDocument: (fn: any) => { change = fn; return { dispose() {} }; },
      onDidCloseTextDocument: (fn: any) => { close = fn; return { dispose() {} }; },
    },
    commands: { registerCommand: (name: string, fn: any) => { commands.set(name, fn); return { dispose() {} }; } },
  };
  const monitor = new WritingMonitor(context, api, () => {});
  try {
    expect(monitor.state().active).toBe(false);
    change({ document, contentChanges: [{ text: "ignored", rangeLength: 0 }] });
    await monitor.start(document as never, "fluid-voice");
    expect(monitor.state().active).toBe(true);
    change({ document: { ...document, uri: uri("file:///unrelated.rn") }, contentChanges: [{ text: "unrelated", rangeLength: 0 }] });
    change({ document, contentChanges: [{ text: "private dictation", rangeLength: 2 }], reason: 1 });
    monitor.metric(document.uri.toString(), { kind: "sign", outcome: "uncertain", latencyMs: 120 });
    monitor.metric("file:///unrelated.rn", { kind: "sign", outcome: "insertion-failed" });
    expect(commands.size).toBe(0);
    await monitor.perform("friction");
    await monitor.stop();
    const result = await readWritingSessions(join(root, "storage/writing-sessions-v1"));
    expect(result.rejected).toBe(0);
    expect(result.sessions).toHaveLength(1);
    expect(result.sessions[0]).toMatchObject({ inputSource: "fluid-voice", status: "stopped", editorChanges: 1, undoEvents: 1, signs: { uncertain: 1, "insertion-failed": 0 }, friction: { annotations: 1 } });
    expect(JSON.stringify(result)).not.toContain("private");
    expect(JSON.stringify(result)).not.toContain("Secret");
    await monitor.start(document as never, "fluid-voice");
    close(document);
    await monitor.shutdown();
    expect((await readWritingSessions(join(root, "storage/writing-sessions-v1"))).sessions.some((item) => item.status === "document-closed")).toBe(true);
    api.workspace.isTrusted = false;
    await monitor.start(document as never, "fluid-voice");
    expect(monitor.state().active).toBe(false);
  } finally { await monitor.shutdown(); monitor.dispose(); }
});

test("a report can start before the first session without creating storage and then read the first checkpoint", async () => {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "renown-monitor-first-session-")));
  const directory = join(root, "writing-sessions-v1");
  expect(await readWritingSessions(directory)).toEqual({ sessions: [], rejected: 0 });
  expect(existsSync(directory)).toBe(false);
  const snapshot = new WritingSession("first-build", 0, 1_000, "fluid-voice").snapshot(2_000);
  mkdirSync(directory);
  const path = join(directory, `${snapshot.sessionId}.json`);
  writeFileSync(path, JSON.stringify(snapshot));
  expect(await readWritingSessions(directory)).toEqual({ sessions: [snapshot], rejected: 0 });
  await expect(readWritingSessions(path)).rejects.toMatchObject({ code: "ENOTDIR" });
});

test("history rejects malformed measurements and compares only a previous build with the same input", () => {
  const old = new WritingSession("old-build", 0, 1_000, "fluid-voice").snapshot(2_000);
  const current = new WritingSession("new-build", 0, 3_000, "fluid-voice").snapshot(4_000);
  const otherInput = new WritingSession("native-build", 0, 2_500, "renown").snapshot(3_000);
  expect(parseWritingSnapshot(old)).not.toBeNull();
  expect(parseWritingSnapshot({ ...old, focusedMs: -1 })).toBeNull();
  expect(parseWritingSnapshot({ ...old, signs: {} })).toBeNull();
  expect(parseWritingSnapshot({ ...old, manuscript: "must not be accepted" })).toBeNull();
  expect(parseWritingSnapshot({ ...old, signs: { ...old.signs, text: "must not be accepted" } })).toBeNull();
  expect(parseWritingSnapshot({ ...old, speechLatency: { ...old.speechLatency, count: 5 } })).toBeNull();
  expect(parseWritingSnapshot({ ...old, build: "bad>} ^injection" })).toBeNull();
  expect(compareWritingSessions(old, otherInput)).toContain("Input sources differ");
  const history = renderWritingHistory([old, otherInput, current], 2);
  expect(history).toContain(old.sessionId);
  expect(history).toContain("excluded 2 malformed");
  expect(history).not.toContain(otherInput.sessionId);
  expect(history).toContain("not proof");
});
