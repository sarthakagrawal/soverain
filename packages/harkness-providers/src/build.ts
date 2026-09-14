/**
 * {<The factory: a configuration and whatever seams the caller owns, in; provider
 * entries, out. His own provider protocol in another repository ends in exactly
 * such a function, and the shape is kept. ^module ^factory ^source(delphi-llm-py)>}
 *
 * {<A provider is built for a transport only when the seams that transport needs
 * were supplied. A missing seam yields no entry rather than an entry that fails at
 * dispatch, so a refusal is decided while resolving and carries a reason the user
 * can act on. ^no-half-built-entries>}
 */
import { TIER_ABILITY, TIERS, type Tier } from "@soverain/harkness-protocol/tier";

import { type ProviderDescriptor } from "./catalog.js";
import { descriptorsFrom, type ProvidersConfig } from "./config.js";
import { chatWorkspaceProvider, cliChatProvider } from "./bridge.js";
import { ollamaProvider, openAiCompatibleProvider, type ChatProvider, type ToolHandler, type Validator } from "./chat.js";
import type { Fetcher } from "./fetcher.js";
import type { Launcher } from "./launcher.js";
import { agentCliProvider, type DiffReader, type WorkspaceProvider } from "./workspace.js";
import { mockChatProvider, mockWorkspaceProvider } from "./mock.js";
import type { ProviderEntry } from "./registry.js";

export interface BuildDeps {
  readonly validators: ReadonlyMap<string, Validator>;
  readonly launcher?: Launcher;
  readonly fetcher?: Fetcher;
  readonly diffReader?: DiffReader;
  /** {<The file tools a chat model needs to serve a workspace move; only the caller knows its worktree. ^field>} */
  readonly toolHandlers?: ReadonlyMap<string, ToolHandler>;
  readonly env?: Readonly<Record<string, string | undefined>>;
  /** {<Where a binary answering a chat move runs. ^field>} */
  readonly cwd?: string;
  readonly maxTurns?: number;
  /** {<Canned answers, so the mock entry is usable without touching anything. ^field>} */
  readonly mockDiff?: string;
  readonly mockChatContent?: string;
}

function chatFor(descriptor: ProviderDescriptor, deps: BuildDeps): ChatProvider | undefined {
  if (descriptor.family === "mock") {
    return deps.mockChatContent === undefined ? undefined : mockChatProvider(deps.mockChatContent);
  }
  if (descriptor.family === "agent-cli") {
    if (deps.launcher === undefined) return undefined;
    return cliChatProvider({
      descriptor,
      launcher: deps.launcher,
      validators: deps.validators,
      cwd: deps.cwd ?? process.cwd(),
    });
  }
  if (deps.fetcher === undefined) return undefined;
  const options = {
    descriptor,
    fetcher: deps.fetcher,
    validators: deps.validators,
    ...(deps.env === undefined ? {} : { env: deps.env }),
  };
  return descriptor.nativeWire === "ollama" ? ollamaProvider(options) : openAiCompatibleProvider(options);
}

function workspaceFor(descriptor: ProviderDescriptor, deps: BuildDeps, chat: ChatProvider | undefined): WorkspaceProvider | undefined {
  if (descriptor.family === "mock") {
    return deps.mockDiff === undefined ? undefined : mockWorkspaceProvider(deps.mockDiff);
  }
  if (descriptor.family === "agent-cli") {
    if (deps.launcher === undefined || deps.diffReader === undefined) return undefined;
    return agentCliProvider({ descriptor, launcher: deps.launcher, diffReader: deps.diffReader });
  }
  // A chat-only provider still serves a workspace move, through the bridge: the
  // loop writes files with the caller's own tools and the diff is read from the
  // tree. This is what lets a user with nothing but a key run every heat.
  if (chat === undefined || deps.diffReader === undefined || deps.toolHandlers === undefined) return undefined;
  return chatWorkspaceProvider({
    chat,
    diffReader: deps.diffReader,
    handlers: deps.toolHandlers,
    validators: deps.validators,
    maxTurns: deps.maxTurns ?? 8,
  });
}

export function buildEntries(config: ProvidersConfig, deps: BuildDeps): readonly ProviderEntry[] {
  const entries: ProviderEntry[] = [];
  for (const descriptor of descriptorsFrom(config)) {
    const chat = chatFor(descriptor, deps);
    const workspace = workspaceFor(descriptor, deps, chat);
    if (chat === undefined && workspace === undefined) continue;
    entries.push(
      Object.freeze({
        descriptor,
        ...(chat === undefined ? {} : { chat }),
        ...(workspace === undefined ? {} : { workspace }),
      }),
    );
  }
  return Object.freeze(entries);
}

/** {<Which tiers this build can serve on which transport — the answer to "will heat turn for me?". ^function ^report>} */
export function coverage(entries: readonly ProviderEntry[]): Readonly<Record<"workspace" | "chat", readonly Tier[]>> {
  const tiers: readonly Tier[] = TIERS;
  const reach = (transport: "workspace" | "chat"): readonly Tier[] =>
    tiers.filter((tier) =>
      entries.some((entry) => {
        const provider = transport === "workspace" ? entry.workspace : entry.chat;
        if (provider === undefined) return false;
        return TIER_ABILITY[entry.descriptor.ceiling] >= TIER_ABILITY[tier];
      }),
    );
  return Object.freeze({ workspace: reach("workspace"), chat: reach("chat") });
}
