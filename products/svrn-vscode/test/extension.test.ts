import { describe, expect, test } from "bun:test";
import { existsSync, readFileSync } from "node:fs";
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
  test("free format hides yes and no commands from decision actions", async () => {
    const root = workspace(DEFAULT_CONFIG.replace("decisions.format: three-way", "decisions.format: free")); put(root, "decision.rn", `{<record: design-question\nschema: soverain/design-question@1\nid: free\nkind: question\nstatus: open\ntitle: Free\nrecommendation: yes\nanswer:\n^design-question>}`);
    const { host, state } = fakeHost({ workspaceFolders: [root] }); await activate(context(), host); const provider: any = state.treeProviders.get("svrn.decisions"); const nodes = await provider.getChildren(); const record = nodes[0].children[0].children[0];
    const yesNo = MANIFEST.contributes.menus["view/item/context"].filter((entry: any) => entry.command === "svrn.decide.yes" || entry.command === "svrn.decide.no");
    const matches = yesNo.filter((entry: any) => new RegExp(entry.when.match(/\/(.*)\//)[1]).test(record.contextValue));
    expect(record.contextValue).toBe("question-open-free"); expect(matches).toEqual([]);
  });
  test("untrusted decision command refuses with untrusted", async () => { const root = workspace(); const { host, state } = fakeHost({ workspaceFolders: [root], trusted: false }); await activate(context(), host); const result: any = await state.commands.get("svrn.decide.yes")?.(); expect(result?.diagnostic?.class).toBe("untrusted"); });
  test("untrusted activation performs no registry write", async () => {
    const root = workspace(); const path = put(root, "renown-registry.json", "{\"sentinel\":true}\n"); const before = readFileSync(path, "utf8"); const { host } = fakeHost({ workspaceFolders: [root], trusted: false }); await activate(context(), host); expect(readFileSync(path, "utf8")).toBe(before);
  });
  test("untrusted propagateNow refuses with untrusted and writes nothing", async () => {
    const root = workspace(); put(root, "guidance.rn", "{<Act. ^principle>}"); const { host, state } = fakeHost({ workspaceFolders: [root], trusted: false }); await activate(context(), host); const result: any = await state.commands.get("svrn.propagateNow")?.();
    expect(result?.diagnostics?.[0]?.class).toBe("untrusted"); expect(existsSync(join(root, ".claude", "CLAUDE.md"))).toBe(false);
  });
  test("openDecision shows the record's document at its span", async () => {
    const root = workspace(); const path = put(root, "decision.rn", `{<record: design-question\nschema: soverain/design-question@1\nid: open\nkind: question\nstatus: open\ntitle: Open\nrecommendation: yes\nanswer:\n^design-question>}`); const { host, state } = fakeHost({ workspaceFolders: [root] }); const api = await activate(context(), host); const record: any = api.queue()[0]; await state.commands.get("svrn.openDecision")?.(record);
    expect(state.shownDocuments).toEqual([{ path, startByte: record.startByte }]);
  });
  test("status bar shows open count and sync state in three states", async () => {
    const root = workspace(DEFAULT_CONFIG.replace("id: claude-global\nkind: markdown-region\nform: md+rn", "id: claude-global\nkind: markdown-region\nform: md")); put(root, "decision.rn", `{<record: design-question\nschema: soverain/design-question@1\nid: status\nkind: question\nstatus: open\ntitle: Status\nrecommendation: yes\nanswer:\n^design-question>}`); const { host, state } = fakeHost({ workspaceFolders: [root] }); await activate(context(), host); const item = state.statusBars[0]!;
    expect(item.command).toBe("svrn.refresh"); expect(item.text).toMatch(/^SVRN: 1 open · [1-9][0-9]* pending$/);
    await state.commands.get("svrn.propagateNow")?.(); expect(item.text).toBe("SVRN: 1 open · in sync");
    put(root, "guidance.rn", "{<Maybe. ^to(claude-global) ^confidence[0.4]>}"); await state.commands.get("svrn.refresh")?.(); expect(item.text).toBe("SVRN: 1 open · 1 refused");
  });
  test("ruling and propagation fire both tree refresh events", async () => {
    const root = workspace(); put(root, "decision.rn", `{<record: design-question\nschema: soverain/design-question@1\nid: refresh\nkind: question\nstatus: open\ntitle: Refresh\nrecommendation: yes\nanswer:\n^design-question>}`); const { host, state } = fakeHost({ workspaceFolders: [root] }); const api = await activate(context(), host); state.treeRefreshes.length = 0; await state.commands.get("svrn.decide.yes")?.(api.queue()[0]); await state.commands.get("svrn.propagateNow")?.();
    expect(state.treeRefreshes).toEqual(["svrn.decisions", "svrn.propagation", "svrn.decisions", "svrn.propagation"]);
  });
  test("activate returns queue propagate and config", async () => { const { host } = fakeHost({ workspaceFolders: [workspace()] }); const api = await activate(context(), host); expect(Object.keys(api).sort()).toEqual(["config", "propagate", "queue"]); });
  test("save outside workspace does not prompt", async () => { const root = workspace(); const { host, state } = fakeHost({ workspaceFolders: [root] }); await activate(context(), host); await state.saves[0]?.({ path: "/outside/note.rn", text: "{<Act. ^principle>}" }); expect(state.prompts).toEqual([]); });
  test("non rn save does not prompt", async () => { const root = workspace(); const { host, state } = fakeHost({ workspaceFolders: [root] }); await activate(context(), host); await state.saves[0]?.({ path: join(root, "note.md"), text: "{<Act. ^principle>}" }); expect(state.prompts).toEqual([]); });
});
