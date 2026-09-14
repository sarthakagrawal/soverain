/**
 * {<Mock is a first-class citizen and not a test double bolted on afterwards —
 * his own provider protocol in another repository keeps a mock implementation
 * beside the real ones, and the reason is the same here: the whole layer must be
 * exercisable with nothing installed. ^module ^mock ^source(delphi-llm-py)>}
 */
import { descriptorFor, type Family } from "./catalog.js";
import type { Launch, Launcher, LaunchOutcome } from "./launcher.js";
import type { Fetcher, HttpResponse } from "./fetcher.js";
import type { ChatAsk, ChatExchange, ChatProvider, ChatReply } from "./chat.js";
import { modelFor } from "./catalog.js";
import type { WorkspaceAsk, WorkspaceProvider, WorkspaceReply } from "./workspace.js";

const MOCK = descriptorFor("mock");
const MOCK_FAMILY: Family = "mock";

function mockModel(ask: { readonly tier: ChatAsk["tier"] }): string {
  return MOCK === undefined ? "mock" : modelFor(MOCK, ask.tier);
}

export function mockWorkspaceProvider(diff: string, stdout = ""): WorkspaceProvider {
  return Object.freeze({
    id: "mock",
    family: MOCK_FAMILY,
    async run(ask: WorkspaceAsk): Promise<WorkspaceReply> {
      return { kind: "done", diff, stdout, modelId: mockModel(ask) };
    },
  });
}

export function refusingWorkspaceProvider(reason: string): WorkspaceProvider {
  return Object.freeze({
    id: "mock",
    family: MOCK_FAMILY,
    async run(ask: WorkspaceAsk): Promise<WorkspaceReply> {
      return { kind: "refused", reason, modelId: mockModel(ask) };
    },
  });
}

export function mockChatProvider(content: string, validatedValue?: unknown): ChatProvider {
  return Object.freeze({
    id: "mock",
    family: MOCK_FAMILY,
    async exchange(ask: ChatAsk): Promise<ChatExchange> {
      return { kind: "ok", content, toolCalls: Object.freeze([]), modelId: mockModel(ask) };
    },
    async ask(ask: ChatAsk): Promise<ChatReply> {
      const value = validatedValue === undefined ? (JSON.parse(content) as unknown) : validatedValue;
      return { kind: "done", value, raw: content, modelId: mockModel(ask) };
    },
  });
}

export function mockLauncher(outcome: LaunchOutcome): Launcher {
  return Object.freeze({
    kind: "mock" as const,
    launch(_launch: Launch): LaunchOutcome {
      return outcome;
    },
  });
}

export function mockFetcher(response: HttpResponse): Fetcher {
  return Object.freeze({
    kind: "mock" as const,
    async fetch(): Promise<HttpResponse> {
      return response;
    },
  });
}
