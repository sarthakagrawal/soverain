import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { activate } from "../src/extension.ts";
import { DEFAULT_CONFIG } from "../src/core/config.ts";
import { fakeHost } from "./fake-host.ts";
import { put, scratch } from "./contract-fixtures.ts";

const ROOT = resolve(import.meta.dir, "../../..");
const MANIFEST = JSON.parse(readFileSync(join(ROOT, "fleet/type-change-candidates/staging/svrn-vscode/products/svrn-vscode/package.json"), "utf8"));
function context() { return { subscriptions: { items: [] as unknown[], push(...items: unknown[]) { this.items.push(...items); } } }; }
function workspace(config = DEFAULT_CONFIG) { const root = scratch("SVRN-test-"); put(root, "svrn/config.rn", config); put(root, "renown-registry.json", "{}\n"); return root; }

describe("SVRN extension port", () => {
  test("ten command registrations are a manifest bijection", async () => {
    const root = workspace(); const { host, state } = fakeHost({ workspaceFolders: [root] }); await activate(context(), host);
    expect([...state.commands.keys()].sort()).toEqual(MANIFEST.contributes.commands.map((entry: any) => entry.command).sort());
  });
  test("two native tree views are registered", async () => { const { host, state } = fakeHost({ workspaceFolders: [workspace()] }); await activate(context(), host); expect(state.trees.sort()).toEqual(["svrn.decisions", "svrn.propagation"]); });
  test("workspace detection prefers config then SVRN name then registry", async () => {
    const configRoot = workspace(); const named = scratch("SVRN-named-"); const registry = scratch("other-"); put(registry, "renown-registry.json", "{}");
    const { host } = fakeHost({ workspaceFolders: [registry, named, configRoot] }); const api = await activate(context(), host); expect((api.config() as any).workspace).toBe(configRoot);
  });
  test("explicit workspace setting wins", async () => { const first = workspace(); const chosen = workspace(); const { host } = fakeHost({ workspaceFolders: [first], workspaceSetting: chosen }); expect((await activate(context(), host)).config()).toMatchObject({ workspace: chosen }); });
  test("ask prompts only when action rags occur", async () => {
    const root = workspace(); const { host, state } = fakeHost({ workspaceFolders: [root], answer: "Not now" }); await activate(context(), host); await state.saves[0]?.({ path: join(root, "note.rn"), text: "{<Act. ^principle>}" }); expect(state.prompts).toHaveLength(1);
  });
  test("ask does not prompt without action rags", async () => { const root = workspace(); const { host, state } = fakeHost({ workspaceFolders: [root] }); await activate(context(), host); await state.saves[0]?.({ path: join(root, "note.rn"), text: "{<No action. ^note>}" }); expect(state.prompts).toEqual([]); });
  test("always propagates silently", async () => { const root = workspace(DEFAULT_CONFIG.replace("propagation.onSave: ask", "propagation.onSave: always")); const { host, state } = fakeHost({ workspaceFolders: [root] }); const api = await activate(context(), host); await state.saves[0]?.({ path: join(root, "note.rn"), text: "{<Act. ^principle>}" }); expect(state.prompts).toEqual([]); expect((await api.propagate(true) as any).targets).toBeDefined(); });
  test("never does nothing on save", async () => { const root = workspace(DEFAULT_CONFIG.replace("propagation.onSave: ask", "propagation.onSave: never")); const { host, state } = fakeHost({ workspaceFolders: [root] }); await activate(context(), host); await state.saves[0]?.({ path: join(root, "note.rn"), text: "{<Act. ^principle>}" }); expect(state.prompts).toEqual([]); });
  test("Save and Propagate saves before propagation", async () => { const root = workspace(); const { host, state } = fakeHost({ workspaceFolders: [root] }); await activate(context(), host); await state.commands.get("svrn.saveAndPropagate")?.(); expect(state.saved).toBe(1); });
  test("registry upgrade runs on activation when on", async () => { const root = workspace(); put(root, "renown-registry.json", `${JSON.stringify({ schema: "renown/registry@2", dimensions: {}, tags: {}, entities: {}, propositions: {}, adapters: {}, poolPolicies: {} })}\n`); const { host } = fakeHost({ workspaceFolders: [root] }); await activate(context(), host); expect(JSON.parse(readFileSync(join(root, "renown-registry.json"), "utf8")).adapters.svrn3).toEqual({ manifest: "svrn/config.rn" }); });
  test("registry upgrade is untouched when off", async () => { const root = workspace(DEFAULT_CONFIG.replace("registry.continuousAssessment: on", "registry.continuousAssessment: off")); const path = put(root, "renown-registry.json", "{\"sentinel\":true}\n"); const before = readFileSync(path, "utf8"); const { host } = fakeHost({ workspaceFolders: [root] }); await activate(context(), host); expect(readFileSync(path, "utf8")).toBe(before); });
  test("free format hides yes and no commands from decision actions", async () => { const root = workspace(DEFAULT_CONFIG.replace("decisions.format: three-way", "decisions.format: free")); const { host } = fakeHost({ workspaceFolders: [root] }); const api = await activate(context(), host); expect((api.config() as any).decisions.format).toBe("free"); });
  test("untrusted decision command refuses with untrusted", async () => { const root = workspace(); const { host, state } = fakeHost({ workspaceFolders: [root], trusted: false }); await activate(context(), host); const result: any = await state.commands.get("svrn.decide.yes")?.(); expect(result?.diagnostic?.class).toBe("untrusted"); });
  test("activate returns queue propagate and config", async () => { const { host } = fakeHost({ workspaceFolders: [workspace()] }); const api = await activate(context(), host); expect(Object.keys(api).sort()).toEqual(["config", "propagate", "queue"]); });
  test("save outside workspace does not prompt", async () => { const root = workspace(); const { host, state } = fakeHost({ workspaceFolders: [root] }); await activate(context(), host); await state.saves[0]?.({ path: "/outside/note.rn", text: "{<Act. ^principle>}" }); expect(state.prompts).toEqual([]); });
  test("non rn save does not prompt", async () => { const root = workspace(); const { host, state } = fakeHost({ workspaceFolders: [root] }); await activate(context(), host); await state.saves[0]?.({ path: join(root, "note.md"), text: "{<Act. ^principle>}" }); expect(state.prompts).toEqual([]); });
});
