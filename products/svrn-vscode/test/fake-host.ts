import type { HostApi } from "../src/host.ts";

export interface FakeHostState {
  readonly commands: Map<string, (...args: unknown[]) => unknown>;
  readonly trees: string[];
  readonly treeProviders: Map<string, any>;
  readonly treeRefreshes: string[];
  readonly prompts: string[];
  readonly warnings: string[];
  readonly saves: Array<(document: { readonly path: string; readonly text: string }) => unknown>;
  readonly shownDocuments: Array<{ readonly path: string; readonly startByte?: number }>;
  readonly statusBars: Array<{ text: string; command: unknown; shown: boolean }>;
  saved: number;
}

export function fakeHost(options: { trusted?: boolean; workspaceFolders?: readonly string[]; workspaceSetting?: string; answer?: string } = {}): { host: HostApi; state: FakeHostState } {
  const state: FakeHostState = { commands: new Map(), trees: [], treeProviders: new Map(), treeRefreshes: [], prompts: [], warnings: [], saves: [], shownDocuments: [], statusBars: [], saved: 0 };
  const host: HostApi = {
    trusted: options.trusted ?? true,
    workspaceFolders: options.workspaceFolders ?? [],
    readSetting: () => options.workspaceSetting ?? "",
    registerCommand: (id, handler) => { state.commands.set(id, handler); return { dispose() { state.commands.delete(id); } }; },
    registerTree: (id, provider) => { state.trees.push(id); state.treeProviders.set(id, provider); return { dispose() {} }; },
    createTreeChangeEmitter: (id: string) => ({ event: Symbol(id), fire: () => { state.treeRefreshes.push(id); }, dispose() {} }),
    createStatusBarItem: () => {
      const item = { text: "", command: undefined as unknown, shown: false, show() { item.shown = true; }, dispose() {} };
      state.statusBars.push(item);
      return item;
    },
    showTextDocument: async (path: string, startByte?: number) => { state.shownDocuments.push(startByte === undefined ? { path } : { path, startByte }); },
    onDidSave: (handler) => { state.saves.push(handler); return { dispose() {} }; },
    showInformation: async (message) => { state.prompts.push(message); return options.answer; },
    showWarning: async (message) => { state.warnings.push(message); return undefined; },
    input: async () => options.answer,
    saveActive: async () => { state.saved += 1; return true; },
  };
  return { host, state };
}
