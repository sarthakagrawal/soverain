import { Agent, type AgentMessage, type AgentTool } from "@earendil-works/pi-agent-core";
import type { AssistantMessage, Context, Message } from "@earendil-works/pi-ai";
import { createAssistantMessageEventStream } from "@earendil-works/pi-ai/utils/event-stream";
import { Type } from "typebox";
import { randomUUID } from "node:crypto";
import { localModel } from "./model.js";
import { encodeReply, type Call, type ControllerTransport, type Reply, type ScopeBinding } from "./protocol.js";
import { parseRenown, renown, sha256 } from "./renown.js";

export interface EngineOptions {
  readonly transport: ControllerTransport;
  readonly binding: ScopeBinding;
  readonly model: string;
  readonly placement: "mac" | "hetzner";
  readonly settings?: Record<string, unknown>;
  readonly maxCalls?: number;
  readonly progress?: (message: string) => void;
}
interface Session {
  messages: AgentMessage[]; checks: string[];
  metrics: { placement: string; model: string; settings: Record<string, unknown>; calls: number; repairs: number; denials: number; tokens: number; startedAt: number; memoirs: number };
}
const system = renown("You are Soverain Pi. Operate only through the explicit remote tools. Every assistant text block must be a complete Renown 1.1 document containing bounded claims and meaningful rags. Final answers require ^result. Source code retains its native format; its comments use bounded Renown. Developer prose is .rn. Use read before write and preserve the expected predecessor. Run approved checks, use scoped search, and consult supplied memoirs. A tool denial grants no authority. Do not invent check results. The controller publishes your answer only after a Writ CompletionReturn checkpoint.", ["instruction", "constraint"]);
const methodSchemas = {
  read: Type.Object({ path: Type.String() }),
  search: Type.Object({ question: Type.String() }),
  write: Type.Object({ path: Type.String(), expected: Type.Union([Type.String(), Type.Null()]), content: Type.Union([Type.String(), Type.Null()]), executable: Type.Optional(Type.Boolean()) }),
  check: Type.Object({ id: Type.String() }),
  import: Type.Object({ checkRequest: Type.String(), path: Type.String(), expected: Type.Union([Type.String(), Type.Null()]) }),
  history: Type.Object({ path: Type.String() }),
} as const;

export class PiEngine {
  private binding: ScopeBinding;
  private readonly agent: Agent;
  private session: Session;
  private fatal: string | undefined;
  constructor(private readonly options: EngineOptions) {
    this.binding = options.binding;
    this.session = { messages: [], checks: [], metrics: { placement: options.placement, model: options.model,
      settings: options.settings ?? { temperature: 0.2, maxTokens: 4096 }, calls: 0, repairs: 0, denials: 0, tokens: 0, startedAt: Date.now(), memoirs: 0 } };
    const tools: AgentTool[] = Object.entries(methodSchemas).map(([name, parameters]) => ({
      name, label: name, description: renown(`Execute the scoped remote ${name} operation. Persistent edits and evidence use Writ.`, ["tool", "contract"]), parameters, replay: "safe", executionMode: "sequential",
      execute: async (id, params) => {
        const request = `tool-${sha256(id).slice(0, 40)}`;
        const reply = await this.call(name as Call["method"], params as Record<string, unknown>, request);
        if (name === "check" && reply.value) this.session.checks.push(request);
        if (reply.status === "denied") this.session.metrics.denials += 1;
        if (reply.status === "pending") { this.fatal = reply.error ?? "Persistent request is pending"; throw new Error(renown(this.fatal, ["failure", "pending"])); }
        return { content: [{ type: "text" as const, text: encodeReply({ ...reply, value: { request, outcome: reply.value } }) }], details: reply };
      },
    }));
    this.agent = new Agent({ initialState: { systemPrompt: system, model: localModel(options.model), tools, thinkingLevel: "off" },
      toolExecution: "sequential",
      convertToLlm: messages => this.convert(messages),
      transformContext: async messages => {
        const chars = JSON.stringify(messages).length;
        if (chars > 90_000) throw new Error(renown("Context limit reached; resume with a narrower approved corpus. No unscoped compaction was attempted.", ["failure", "context-limit"]));
        return messages;
      },
      streamFn: async (_model, context) => {
        const stream = createAssistantMessageEventStream();
        try {
          const message = await this.infer(context);
          if (message.stopReason === "error" || message.stopReason === "aborted") stream.push({ type: "error", reason: message.stopReason, error: message });
          else if (message.stopReason === "pending") stream.push({ type: "error", reason: "error", error: this.errorMessage("Model generation remains pending") });
          else stream.push({ type: "done", reason: message.stopReason, message });
        } catch (error) {
          this.fatal = String(error);
          const message = this.errorMessage(this.fatal);
          stream.push({ type: "error", reason: "error", error: message });
        }
        return stream;
      },
      beforeToolCall: async () => {
        if (this.fatal) return { block: true, reason: renown(this.fatal, ["failure"]), terminate: true };
        const reply = await this.call("scope", {});
        if (!reply.ok) return { block: true, reason: encodeReply(reply), terminate: true };
        return undefined;
      },
      shouldStopAfterTurn: () => Boolean(this.fatal) || this.session.metrics.calls >= (this.options.maxCalls ?? 32),
    });
    this.agent.subscribe(async event => {
      if (event.type === "message_end") {
        await this.saveSession();
      }
    });
  }
  private async saveSession(): Promise<void> {
    this.session.messages = [...this.agent.state.messages];
    const saved = renown("This semantic session can resume against a freshly authorized Harkness binding.", ["session", "scope"], this.session);
    const reply = await this.call("save-session", { session: saved }, `session-${sha256(saved).slice(0, 40)}`);
    if (!reply.ok) { this.fatal = reply.error ?? "Session persistence pending"; throw new Error(this.fatal); }
  }
  /** {<A saved assistant tool batch may be only partly acknowledged. Reuse its original tool identifiers so the controller reconciles Writ intents before Pi continues. ^invariant ^resume>} */
  private async recoverTools(): Promise<void> {
    const messages = this.agent.state.messages;
    const index = messages.findLastIndex(message => message.role === "assistant");
    if (index < 0) return;
    const assistant = messages[index] as AssistantMessage;
    const completed = new Set(messages.slice(index + 1).filter(message => message.role === "toolResult").map(message => message.toolCallId));
    for (const call of assistant.content.filter(part => part.type === "toolCall")) {
      if (completed.has(call.id)) continue;
      const authorized = await this.call("scope", {});
      if (!authorized.ok) throw new Error(encodeReply(authorized));
      const tool = this.agent.state.tools.find(tool => tool.name === call.name);
      if (!tool) throw new Error("resumed tool is not in the explicit tool set");
      const result = await tool.execute(call.id, call.arguments);
      this.agent.state.messages = [...this.agent.state.messages, { role: "toolResult", toolCallId: call.id, toolName: call.name, content: result.content, details: result.details, isError: false, timestamp: Date.now() }];
      await this.saveSession();
    }
  }
  private async call(method: Call["method"], params: Record<string, unknown>, request: string = randomUUID()): Promise<Reply> {
    const reply = await this.options.transport.call({ binding: this.binding, request, method, params });
    if (reply.binding) this.binding = reply.binding;
    return reply;
  }
  private convert(messages: AgentMessage[]): Message[] {
    return messages.map(message => {
      if (message.role === "toolResult") return { ...message, content: message.content.map(part => part.type === "text" ? { type: "text" as const, text: (() => { try { parseRenown(part.text); return part.text; } catch { return renown("Pi reported a tool failure.", ["tool-result", "failure", "evidence"], { error: part.text }); } })() } : part) };
      return message as Message;
    });
  }
  private errorMessage(reason: string): AssistantMessage {
    return { role: "assistant", api: "openai-completions", provider: "lmstudio", model: this.options.model,
      content: [{ type: "text", text: renown(reason, ["result", "failure"]) }], stopReason: "error", errorMessage: reason,
      usage: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, totalTokens: 0, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } }, timestamp: Date.now() };
  }
  private async infer(context: Context): Promise<AssistantMessage> {
    let working = context;
    for (let repair = 0; repair <= 2; repair += 1) {
      if (this.session.metrics.calls >= (this.options.maxCalls ?? 32)) return this.errorMessage("The approved model-call budget was reached.");
      this.session.metrics.calls += 1;
      const reply = await this.call("model", { id: this.options.model, context: working, settings: this.session.metrics.settings });
      this.options.progress?.(`Model call ${this.session.metrics.calls} completed.`);
      if (!reply.ok) throw new Error(encodeReply(reply));
      const message = reply.value as AssistantMessage;
      this.session.metrics.tokens += message.usage.totalTokens;
      try {
        const texts = message.content.filter(part => part.type === "text");
        if (!texts.length && !message.content.some(part => part.type === "toolCall")) throw new Error("empty model response");
        for (const part of texts) parseRenown(part.text, message.content.some(p => p.type === "toolCall") ? [] : ["result"]);
        if (message.content.some(part => part.type === "thinking")) throw new Error("unstructured model reflection");
        return message;
      } catch (error) {
        if (repair === 2) return this.errorMessage(`Renown validation failed after two scoped repair attempts: ${String(error)}`);
        this.session.metrics.repairs += 1;
        working = { ...context, messages: [...context.messages, { role: "user", timestamp: Date.now(), content: renown("Repair the attributed model response into valid Renown 1.1 with bounded claims and the required result rag. Preserve the intended tool call or answer.", ["instruction", "repair", "evidence"], { error: String(error), response: message }) }] };
      }
    }
    throw new Error("unreachable repair state");
  }
  async run(prompt: string, resume = false): Promise<Reply> {
    parseRenown(prompt, ["request"]);
    const context = await this.call("context", {});
    if (!context.ok) return context;
    const state = context.value as { sources: string[]; observations: unknown[]; session: Session | null; completed?: Reply };
    if (state.completed) return state.completed;
    this.session.metrics.memoirs = state.observations.length;
    if (resume && state.session) {
      this.session = state.session; this.agent.state.messages = state.session.messages;
    }
    const contextMessage = renown("Use these explicitly scoped instructions and prior observations for this run.", ["instruction", "memoir", "scope"], { sources: state.sources, observations: state.observations });
    try {
      if (resume && state.session && this.agent.state.messages.length) {
        await this.recoverTools();
        const last = this.agent.state.messages.at(-1)!;
        if (last.role !== "assistant") await this.agent.continue();
      } else await this.agent.prompt([{ role: "user", content: contextMessage, timestamp: Date.now() }, { role: "user", content: prompt, timestamp: Date.now() }]);
    } catch (error) { this.fatal = String(error); }
    const last = [...this.agent.state.messages].reverse().find(message => message.role === "assistant") as AssistantMessage | undefined;
    let result = last?.content.filter(part => part.type === "text").map(part => part.text).join("\n") ?? "";
    let failed = Boolean(this.fatal) || !last || last.stopReason === "error" || last.stopReason === "aborted" || last.stopReason === "length" || last.content.some(part => part.type === "toolCall");
    try { parseRenown(result, ["result"]); } catch { failed = true; result = renown(this.fatal ?? "The loop ended without a valid deliverable.", ["result", "failure"]); }
    if (this.fatal) result = renown(this.fatal, ["result", "failure"]);
    return await this.call("finish", { result, status: failed ? "failed" : "passed", checks: [...new Set(this.session.checks)], metrics: { ...this.session.metrics, elapsedMs: Date.now() - this.session.metrics.startedAt } }, "finish");
  }
  abort(): void { this.agent.abort(); }
}
