import { afterEach, expect, test } from "bun:test";
import { execFileSync } from "node:child_process";
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import type { AssistantMessage } from "@earendil-works/pi-ai";
import { VersionedWorkspace } from "@soverain/writ-core";
import { Controller } from "../src/controller.js";
import { PiEngine } from "../src/engine.js";
import { ScopeAuthority, type ApprovedScope } from "../src/scope.js";
import { parseRenown, renown, payload, sha256 } from "../src/renown.js";
import { evaluateMemoir, reflection } from "../src/memoir.js";
import type { Call } from "../src/protocol.js";

const temps: string[] = [];
afterEach(() => { temps.splice(0).forEach(path => rmSync(path, { recursive: true, force: true })); });
function message(content: AssistantMessage["content"]): AssistantMessage {
  return { role: "assistant", api: "openai-completions", provider: "lmstudio", model: "qwen-local", content,
    usage: { input: 4, output: 2, cacheRead: 0, cacheWrite: 0, totalTokens: 6, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } },
    stopReason: content.some(p => p.type === "toolCall") ? "toolUse" : "stop", timestamp: 1700000000000 };
}
function fixture(responses: AssistantMessage[]) {
  const temporary = mkdtempSync(join(tmpdir(), "pi-lifecycle-")); temps.push(temporary);
  const root = join(temporary, "candidate"); mkdirSync(root);
  const git = (...args: string[]) => execFileSync("git", ["-C", root, ...args], { encoding: "utf8" }).trim();
  git("init", "-q", "-b", "experiment/pi/test"); git("config", "user.name", "Test"); git("config", "user.email", "test@invalid");
  writeFileSync(join(root, "instructions.rn"), renown("Complete the task with scoped tools.", ["instruction"]));
  writeFileSync(join(root, "prior-memoir.rn"), reflection("previous", 1600000000000, { confirmed: true, passed: true, evidence: "verified" }));
  writeFileSync(join(root, "app.ts"), "export const value = 1;\n");
  mkdirSync(join(root, "records/pi"), { recursive: true });
  writeFileSync(join(root, "records/pi/record.rn"), renown("Experiment record corpus.", ["contract"]));
  git("add", "."); git("commit", "-qm", "base");
  const approved: ApprovedScope = { id: "approved-test", principal: "test", workspace: "candidate-test", revision: "1", expiresAt: "2099-01-01T00:00:00Z",
    instructions: ["instructions.rn"], corpus: ["instructions.rn", "prior-memoir.rn", "app.ts"], models: ["qwen-local"], checks: ["unit"], clauses: [
      { noun: "read-source", guidance: renown("Read the approved candidate.", ["scope"]), operations: ["fs.read", "fs.list"], resources: { op: "glob", field: "resource", pattern: "**" } },
      { noun: "write-source", guidance: renown("Write the approved candidate.", ["scope"]), operations: ["fs.write", "fs.create", "fs.delete"], resources: { op: "glob", field: "resource", pattern: "records/**" } },
      { noun: "edit-source", guidance: renown("Edit the fixture source.", ["scope"]), operations: ["fs.write"], resources: { op: "eq", field: "resource", value: "app.ts" } },
      { noun: "invoke-fixture", guidance: renown("Invoke approved model and check capabilities.", ["scope"]), operations: ["proc.exec"], resources: { op: "any", rules: [{ op: "eq", field: "resource", value: "models/qwen-local" }, { op: "eq", field: "resource", value: "checks/unit" }] } },
    ] };
  for (const name of ["calls", "checks", "retrieval", "versions"]) mkdirSync(join(root, "records/pi/test", name), { recursive: true });
  const scope = new ScopeAuthority(approved, root, "test", () => approved);
  const workspace = new VersionedWorkspace({ root, stateDirectory: join(temporary, "state"), branch: "experiment/pi/test", run: "test", process: "test", instant: () => 1700000000000 });
  const calls: Call[] = [];
  const controller = new Controller({ workspace, authority: scope, temporaryDirectory: temporary, now: () => 1700000000000,
    assertWritable: path => { if (path === "AGENTS.md") throw new Error("protected"); },
    model: async (_id, _context, _settings, authorize) => { authorize(); const next = responses.shift(); if (!next) throw new Error("fixture exhausted"); return next; },
    check: async (_id, authorize) => { authorize(); return { status: "passed", stdout: "unit pass", stderr: "", exitCode: 0, nativeSpecDigest: "fixture-only-not-native" }; },
  });
  const transport = { call: (call: Call) => { calls.push(call); return controller.call(call); } };
  return { root, git, controller, transport, workspace, scope, approved, calls };
}
test("real Pi loop uses memoir, Writ, checks and CompletionReturn", async () => {
  const final = renown("The local fixture completed.", ["result", "evidence"]);
  const { root, git, transport, scope, calls } = fixture([
    message([{ type: "toolCall", id: "check-1", name: "check", arguments: { id: "unit" } }]),
    message([{ type: "text", text: final }]),
  ]);
  const engine = new PiEngine({ transport, binding: scope.binding, model: "qwen-local", placement: "mac" });
  const result = await engine.run(renown("Run the unit check.", ["request"]));
  if (result.status === "pending") throw new Error(JSON.stringify(result));
  expect(result.status).toBe("ok");
  expect((result.value as { commit: string }).commit).toBe(git("rev-parse", "HEAD"));
  expect(git("rev-list", "--count", "HEAD")).toBe("2");
  expect(calls.filter(call => call.method === "model")).toHaveLength(2);
  expect(calls.every(call => call.binding.scope === "approved-test")).toBe(true);
  const delivery = payload<{ metrics: { memoirs: number } }>(readFileSync(join(root, "records/pi/test/delivery.rn"), "utf8"));
  expect(delivery.metrics.memoirs).toBe(1);
  parseRenown(readFileSync(join(root, "records/pi/test/memoir.rn"), "utf8"));
});
test("two scoped output repairs then a checkpointed failure", async () => {
  const { transport, scope, calls, git } = fixture([message([{ type: "text", text: "invalid" }]), message([{ type: "text", text: "invalid" }]), message([{ type: "text", text: "invalid" }])]);
  const result = await new PiEngine({ transport, binding: scope.binding, model: "qwen-local", placement: "hetzner" }).run(renown("Give a result.", ["request"]));
  if (result.status === "pending") throw new Error(JSON.stringify(result));
  expect(result.status).toBe("failed");
  expect(calls.filter(call => call.method === "model")).toHaveLength(3);
  expect((result.value as { commit: string }).commit).toBe(git("rev-parse", "HEAD"));
});
test("stale scopes deny before inference and Will replay stays deterministic", async () => {
  const { controller, scope } = fixture([]);
  const reply = await controller.call({ request: "bad", method: "model", params: {}, binding: { ...scope.binding, groundingRevision: "old" } });
  expect(reply.status).toBe("denied");
  const source = reflection("replay", 1700000000000, { confirmed: true, passed: true, evidence: "actual check" });
  expect(evaluateMemoir(source, 1700000002000)).toEqual(evaluateMemoir(source, 1700000002000));
});
test("resume reuses an applied tool write whose acknowledgment was interrupted", async () => {
  const { controller, transport, scope, workspace, git } = fixture([message([{ type: "toolCall", id: "resume-check", name: "check", arguments: { id: "unit" } }]), message([{ type: "text", text: renown("The resumed edit is complete.", ["result"]) }])]);
  const params = { path: "app.ts", expected: workspace.read("app.ts").expected, content: "export const value = 2;\n" };
  const tool = message([{ type: "toolCall", id: "pending-1", name: "write", arguments: params }]);
  const session = { messages: [{ role: "user", content: renown("Edit the fixture.", ["request"]), timestamp: 1700000000000 }, tool], checks: [], metrics: { placement: "mac", model: "qwen-local", settings: {}, calls: 1, repairs: 0, denials: 0, tokens: 6, startedAt: Date.now(), memoirs: 0 } };
  const saved = await controller.call({ binding: scope.binding, request: "saved", method: "save-session", params: { session: renown("A tool batch is pending.", ["session", "scope"], session) } });
  expect(saved.ok).toBe(true);
  const write = await controller.call({ binding: scope.binding, request: `tool-${sha256("pending-1").slice(0, 40)}`, method: "write", params });
  expect(write.ok).toBe(true);
  const reply = await new PiEngine({ transport, binding: scope.binding, model: "qwen-local", placement: "mac" }).run(renown("Resume.", ["request"]), true);
  if (reply.status !== "ok") throw new Error(JSON.stringify(reply));
  expect(workspace.history("app.ts")).toHaveLength(1);
  expect(workspace.witnessReport().covered).toBe(true);
  expect(git("rev-list", "--count", "HEAD")).toBe("2");
});
test("completed run inspection and resume return the same checkpoint", async () => {
  const { transport, scope, controller, git } = fixture([message([{ type: "text", text: renown("Read-only task complete.", ["result"]) }])]);
  const engine = new PiEngine({ transport, binding: scope.binding, model: "qwen-local", placement: "mac" });
  const original = await engine.run(renown("Give a read-only answer.", ["request"]));
  expect(original.ok).toBe(true);
  const history = await controller.call({ binding: scope.binding, request: "inspect", method: "history", params: { path: "app.ts" } });
  expect(history.ok).toBe(true);
  const resumed = await new PiEngine({ transport, binding: scope.binding, model: "qwen-local", placement: "mac" }).run(renown("Resume.", ["request"]), true);
  expect((resumed.value as { commit: string }).commit).toBe((original.value as { commit: string }).commit);
  expect(git("rev-list", "--count", "HEAD")).toBe("2");
});
test("generated scratch artifacts become mode-preserving Writ imports", async () => {
  const { controller: original, scope, workspace } = fixture([]);
  const content = "export const value = 3;\n";
  const controller = new Controller({ ...original.options, check: async (_id, authorize) => {
    authorize(); return { status: "passed", stdout: "generated", stderr: "", exitCode: 0, nativeSpecDigest: "fixture-only-not-native", generated: [{ path: "app.ts", content, digest: sha256(content), executable: true }] };
  } });
  const checked = await controller.call({ binding: scope.binding, request: "generate", method: "check", params: { id: "unit" } });
  expect(checked.ok).toBe(true);
  const call = { binding: scope.binding, request: "imported", method: "import" as const, params: { path: "app.ts", checkRequest: "generate", expected: workspace.read("app.ts").expected } };
  expect((await controller.call(call)).ok).toBe(true);
  expect(workspace.read("app.ts").mode).toBe(0o100755);
  expect(Buffer.from(workspace.read("app.ts").content).toString()).toBe(content);
  expect((await controller.call({ ...call, binding: scope.binding })).ok).toBe(true);
  expect(workspace.history("app.ts")).toHaveLength(1);
});
test("mutated and revoked approvals cannot authorize further work", async () => {
  const { controller, scope, approved } = fixture([]);
  (approved as { expiresAt: string }).expiresAt = "2000-01-01T00:00:00Z";
  expect((await controller.call({ binding: scope.binding, request: "expired", method: "read", params: { path: "app.ts" } })).status).toBe("denied");
  const other = fixture([]); other.scope.revoke();
  expect(() => other.scope.allows("app.ts")).toThrow();
});
test("passing verification cannot attest a later source edit", async () => {
  const { controller, scope, workspace, git } = fixture([]);
  expect((await controller.call({ binding: scope.binding, request: "before", method: "check", params: { id: "unit" } })).ok).toBe(true);
  expect((await controller.call({ binding: scope.binding, request: "later", method: "write", params: { path: "app.ts", expected: workspace.read("app.ts").expected, content: "export const value = 99;\n" } })).ok).toBe(true);
  const reply = await controller.call({ binding: scope.binding, request: "end", method: "finish", params: { result: renown("The edit is complete.", ["result"]), status: "passed" } });
  expect(reply.status).toBe("failed");
  expect((reply.value as { verification: { current: boolean }[] }).verification[0]!.current).toBe(false);
  expect((reply.value as { commit: string }).commit).toBe(git("rev-parse", "HEAD"));
});
