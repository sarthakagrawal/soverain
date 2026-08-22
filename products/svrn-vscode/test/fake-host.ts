import type { HostApi } from "../src/host.ts";

export interface FakeHostState {
  readonly commands: Map<string, (...args: unknown[]) => unknown>;
  readonly trees: string[];
  readonly prompts: string[];
  readonly warnings: string[];
  readonly saves: Array<(document: { readonly path: string; readonly text: string }) => unknown>;
  saved: number;
}

export function fakeHost(options: { trusted?: boolean; workspaceFolders?: readonly string[]; workspaceSetting?: string; answer?: string } = {}): { host: HostApi; state: FakeHostState } {
  const state: FakeHostState = { commands: new Map(), trees: [], prompts: [], warnings: [], saves: [], saved: 0 };
  const host: HostApi = {
    trusted: options.trusted ?? true,
    workspaceFolders: options.workspaceFolders ?? [],
    readSetting: () => options.workspaceSetting ?? "",
    registerCommand: (id, handler) => { state.commands.set(id, handler); return { dispose() { state.commands.delete(id); } }; },
    registerTree: (id) => { state.trees.push(id); return { dispose() {} }; },
    onDidSave: (handler) => { state.saves.push(handler); return { dispose() {} }; },
    showInformation: async (message) => { state.prompts.push(message); return options.answer; },
    showWarning: async (message) => { state.warnings.push(message); return undefined; },
    input: async () => options.answer,
    saveActive: async () => { state.saved += 1; return true; },
  };
  return { host, state };
}
