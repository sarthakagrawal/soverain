/**
 * {<The chat kind. Messages go out, a value comes back, and harkness owns the
 * tool loop rather than the vendor: the adapter performs one round trip and
 * returns whatever tool calls the model asked for, and the loop above decides
 * whether to serve them. ^module ^chat ^harkness-owns-the-loop>}
 *
 * {<One integration covers the aggregators and the local servers, which is why
 * the aggregators were selected and the first-party APIs were declined. The one
 * wire that is not OpenAI-shaped is the local generate endpoint, and it is a
 * variant of this adapter rather than a second one. ^one-integration>}
 *
 * {<A reply is never trusted. It is parsed, validated against the schema the
 * move named, and a validation failure is a result with a reason — never an
 * exception, and never a value passed through unchecked. ^validation>}
 */
import type { Tier } from "@soverain/harkness-protocol/tier";

import { modelFor, type Family, type ProviderDescriptor } from "./catalog.js";
import type { Fetcher } from "./fetcher.js";

export interface ChatMessage {
  readonly role: "system" | "user" | "assistant" | "tool";
  readonly content: string;
  /** {<Set on a tool message to answer a specific call. ^field>} */
  readonly toolCallId?: string;
}

export interface ToolSpec {
  readonly name: string;
  readonly description: string;
  readonly parameters: unknown;
}

export interface ToolCall {
  readonly id: string;
  readonly name: string;
  readonly argumentsJson: string;
}

export interface ChatAsk {
  readonly tier: Tier;
  readonly messages: readonly ChatMessage[];
  /** {<The schema name the move asked for; resolved through the validators. ^field>} */
  readonly expects: string;
  readonly timeoutMs: number;
  readonly tools?: readonly ToolSpec[];
  readonly maxTokens?: number;
}

export type ChatExchange =
  | {
      readonly kind: "ok";
      readonly content: string;
      readonly toolCalls: readonly ToolCall[];
      readonly modelId: string;
    }
  | { readonly kind: "refused" | "timeout" | "error"; readonly reason: string; readonly modelId: string };

export type ChatReply =
  | { readonly kind: "done"; readonly value: unknown; readonly raw: string; readonly modelId: string }
  | { readonly kind: "refused" | "timeout" | "error"; readonly reason: string; readonly modelId: string };

export type Validation = { readonly ok: true; readonly value: unknown } | { readonly ok: false; readonly reason: string };
export type Validator = (value: unknown) => Validation;

export interface ChatProvider {
  readonly id: string;
  readonly family: Family;
  /** {<One round trip, tool calls surfaced rather than served. ^method>} */
  exchange(ask: ChatAsk): Promise<ChatExchange>;
  /** {<A validated single value, for a move that expects an answer and not a conversation. ^method>} */
  ask(ask: ChatAsk): Promise<ChatReply>;
}

export interface ChatOptions {
  readonly descriptor: ProviderDescriptor;
  readonly fetcher: Fetcher;
  readonly validators: ReadonlyMap<string, Validator>;
  /** {<Read for the key NAME the descriptor declares; the key itself never lands in a field here. ^field>} */
  readonly env?: Readonly<Record<string, string | undefined>>;
}

/** {<JSON in a fenced block is the common failure mode; unwrap before parsing. ^function>} */
export function unfence(text: string): string {
  const fenced = /```(?:json)?\s*([\s\S]*?)```/.exec(text);
  return (fenced?.[1] ?? text).trim();
}

function validate(validators: ReadonlyMap<string, Validator>, expects: string, raw: string): Validation {
  const validator = validators.get(expects);
  if (validator === undefined) return { ok: false, reason: `no validator registered for schema ${expects}` };
  let parsed: unknown;
  try {
    parsed = JSON.parse(unfence(raw));
  } catch {
    return { ok: false, reason: `reply for ${expects} is not JSON` };
  }
  return validator(parsed);
}

interface OpenAiReply {
  readonly choices?: readonly {
    readonly message?: {
      readonly content?: string | null;
      readonly tool_calls?: readonly { readonly id?: string; readonly function?: { readonly name?: string; readonly arguments?: string } }[];
    };
  }[];
  readonly error?: { readonly message?: string };
}

function wireMessages(messages: readonly ChatMessage[]): unknown[] {
  return messages.map((message) =>
    message.toolCallId === undefined
      ? { role: message.role, content: message.content }
      : { role: message.role, content: message.content, tool_call_id: message.toolCallId },
  );
}

/**
 * {<The OpenAI-compatible adapter, which is also the local adapter for every
 * server that speaks that wire. The key is read from the environment by the NAME
 * the descriptor declares, so no configuration file in this product ever holds
 * one. ^function ^openai-compatible>}
 */
export function openAiCompatibleProvider(options: ChatOptions): ChatProvider {
  const { descriptor, fetcher, validators } = options;
  const env = options.env ?? process.env;
  const provider: ChatProvider = Object.freeze({
    id: descriptor.id,
    family: descriptor.family,
    async exchange(ask: ChatAsk): Promise<ChatExchange> {
      const modelId = modelFor(descriptor, ask.tier);
      if (descriptor.baseUrl === undefined) {
        return { kind: "error", reason: `${descriptor.id} declares no base URL`, modelId };
      }
      const key = descriptor.apiKeyEnv === undefined ? undefined : env[descriptor.apiKeyEnv];
      const body = JSON.stringify({
        model: descriptor.models[ask.tier] === "" ? undefined : descriptor.models[ask.tier],
        messages: wireMessages(ask.messages),
        ...(ask.maxTokens === undefined ? {} : { max_tokens: ask.maxTokens }),
        ...(ask.tools === undefined
          ? {}
          : {
              tools: ask.tools.map((tool) => ({
                type: "function",
                function: { name: tool.name, description: tool.description, parameters: tool.parameters },
              })),
            }),
      });
      const response = await fetcher.fetch({
        url: `${descriptor.baseUrl}/chat/completions`,
        headers: {
          "content-type": "application/json",
          ...(key === undefined || key === "" ? {} : { authorization: `Bearer ${key}` }),
        },
        body,
        timeoutMs: ask.timeoutMs,
      });
      if (response.status === 0) return { kind: "error", reason: `transport failure: ${response.body.slice(0, 500)}`, modelId };
      if (response.status === 401 || response.status === 403) {
        return { kind: "refused", reason: `${descriptor.id} rejected the credential (${String(response.status)})`, modelId };
      }
      if (response.status === 408 || response.status === 504) {
        return { kind: "timeout", reason: `${descriptor.id} timed out (${String(response.status)})`, modelId };
      }
      if (response.status >= 400) {
        return { kind: "error", reason: `${descriptor.id} answered ${String(response.status)}: ${response.body.slice(0, 500)}`, modelId };
      }
      let parsed: OpenAiReply;
      try {
        parsed = JSON.parse(response.body) as OpenAiReply;
      } catch {
        return { kind: "error", reason: `${descriptor.id} answered with non-JSON`, modelId };
      }
      const message = parsed.choices?.[0]?.message;
      if (message === undefined) {
        return { kind: "error", reason: parsed.error?.message ?? `${descriptor.id} answered with no message`, modelId };
      }
      const toolCalls = (message.tool_calls ?? []).map((call, index) => ({
        id: call.id ?? `call-${String(index)}`,
        name: call.function?.name ?? "",
        argumentsJson: call.function?.arguments ?? "{}",
      }));
      return { kind: "ok", content: message.content ?? "", toolCalls: Object.freeze(toolCalls), modelId };
    },
    async ask(ask: ChatAsk): Promise<ChatReply> {
      const exchange = await provider.exchange(ask);
      if (exchange.kind !== "ok") return exchange;
      const checked = validate(validators, ask.expects, exchange.content);
      if (!checked.ok) return { kind: "error", reason: checked.reason, modelId: exchange.modelId };
      return { kind: "done", value: checked.value, raw: exchange.content, modelId: exchange.modelId };
    },
  });
  return provider;
}

interface OllamaReply {
  readonly response?: string;
  readonly error?: string;
}

/**
 * {<The one wire that is not OpenAI-shaped: a local generate endpoint, prompt
 * flattened from the messages, no tool calls. Marginal cost near zero, which is
 * what makes this family the natural home for the cheap referee rather than for
 * a builder. ^function ^local ^cheap-referee>}
 */
export function ollamaProvider(options: ChatOptions): ChatProvider {
  const { descriptor, fetcher, validators } = options;
  const provider: ChatProvider = Object.freeze({
    id: descriptor.id,
    family: descriptor.family,
    async exchange(ask: ChatAsk): Promise<ChatExchange> {
      const modelId = modelFor(descriptor, ask.tier);
      if (descriptor.baseUrl === undefined) {
        return { kind: "error", reason: `${descriptor.id} declares no base URL`, modelId };
      }
      const prompt = ask.messages.map((message) => `${message.role}: ${message.content}`).join("\n\n");
      const response = await fetcher.fetch({
        url: `${descriptor.baseUrl}/api/generate`,
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          model: descriptor.models[ask.tier] === "" ? undefined : descriptor.models[ask.tier],
          prompt,
          stream: false,
        }),
        timeoutMs: ask.timeoutMs,
      });
      if (response.status === 0) return { kind: "error", reason: `transport failure: ${response.body.slice(0, 500)}`, modelId };
      if (response.status >= 400) {
        return { kind: "error", reason: `${descriptor.id} answered ${String(response.status)}`, modelId };
      }
      let parsed: OllamaReply;
      try {
        parsed = JSON.parse(response.body) as OllamaReply;
      } catch {
        return { kind: "error", reason: `${descriptor.id} answered with non-JSON`, modelId };
      }
      if (typeof parsed.response !== "string" || parsed.response === "") {
        return { kind: "error", reason: parsed.error ?? `${descriptor.id} answered with no text`, modelId };
      }
      return { kind: "ok", content: parsed.response, toolCalls: Object.freeze([]), modelId };
    },
    async ask(ask: ChatAsk): Promise<ChatReply> {
      const exchange = await provider.exchange(ask);
      if (exchange.kind !== "ok") return exchange;
      const checked = validate(validators, ask.expects, exchange.content);
      if (!checked.ok) return { kind: "error", reason: checked.reason, modelId: exchange.modelId };
      return { kind: "done", value: checked.value, raw: exchange.content, modelId: exchange.modelId };
    },
  });
  return provider;
}

export type ToolHandler = (argumentsJson: string) => string;

export interface ToolLoopOptions {
  readonly provider: ChatProvider;
  readonly ask: ChatAsk;
  readonly handlers: ReadonlyMap<string, ToolHandler>;
  readonly validators: ReadonlyMap<string, Validator>;
  readonly maxTurns: number;
}

/**
 * {<The tool loop, owned here rather than by a vendor's agent runtime. A call to
 * a tool nobody registered is answered to the model as an error string instead
 * of throwing, because a model that asked for the wrong tool should be told so
 * and get another turn. The turn cap is the brake. ^function ^tool-loop>}
 */
export async function runToolLoop(options: ToolLoopOptions): Promise<ChatReply> {
  const { provider, handlers, validators, maxTurns } = options;
  let messages: readonly ChatMessage[] = options.ask.messages;
  let lastModelId = "unknown";
  for (let turn = 0; turn < maxTurns; turn += 1) {
    const exchange = await provider.exchange({ ...options.ask, messages });
    if (exchange.kind !== "ok") return exchange;
    lastModelId = exchange.modelId;
    if (exchange.toolCalls.length === 0) {
      const checked = validate(validators, options.ask.expects, exchange.content);
      if (!checked.ok) return { kind: "error", reason: checked.reason, modelId: exchange.modelId };
      return { kind: "done", value: checked.value, raw: exchange.content, modelId: exchange.modelId };
    }
    const answers: ChatMessage[] = [{ role: "assistant", content: exchange.content }];
    for (const call of exchange.toolCalls) {
      const handler = handlers.get(call.name);
      const content =
        handler === undefined ? `error: no tool named ${call.name} is available` : handler(call.argumentsJson);
      answers.push({ role: "tool", content, toolCallId: call.id });
    }
    messages = [...messages, ...answers];
  }
  return { kind: "error", reason: `the tool loop did not settle within ${String(maxTurns)} turns`, modelId: lastModelId };
}
