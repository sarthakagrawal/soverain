/**
 * {<The two bridges that make graceful degradation true rather than claimed. A
 * user who has only an authenticated agent binary must be able to run a move
 * that wanted structured chat, and a user who has only a key must be able to run
 * a move that wanted a workspace. ^module ^bridge ^either-family-any-tier>}
 *
 * {<Downward: an agent CLI answering a chat move. Its reply is text, so it is
 * unfenced, parsed and validated exactly as a chat reply is; no tool calls, since
 * the binary runs its own loop. ^bridge ^cli-as-chat>}
 *
 * {<Upward: a chat provider serving a workspace move. Harkness owns the loop, so
 * the file tools are supplied by whoever owns the worktree and the diff is read
 * from the tree afterwards — the same way the agent-CLI adapter reads it. A
 * caller that supplies no tools gets a refusal, not a silent no-op.
 * ^bridge ^chat-as-workspace>}
 */
import { agentArgv, modelFor, type Family, type ProviderDescriptor } from "./catalog.js";
import {
  runToolLoop,
  unfence,
  type ChatAsk,
  type ChatExchange,
  type ChatProvider,
  type ChatReply,
  type ToolHandler,
  type ToolSpec,
  type Validator,
} from "./chat.js";
import type { Launcher } from "./launcher.js";
import type { DiffReader, WorkspaceAsk, WorkspaceProvider, WorkspaceReply } from "./workspace.js";

export interface CliChatOptions {
  readonly descriptor: ProviderDescriptor;
  readonly launcher: Launcher;
  readonly validators: ReadonlyMap<string, Validator>;
  /** {<Where the binary runs. A read-only ask still needs a directory to sit in. ^field>} */
  readonly cwd: string;
}

function flatten(messages: readonly { readonly role: string; readonly content: string }[]): string {
  return messages.map((message) => `${message.role}: ${message.content}`).join("\n\n");
}

/** {<An authenticated binary serving a chat move — the route a subscription pays for. ^function>} */
export function cliChatProvider(options: CliChatOptions): ChatProvider {
  const { descriptor, launcher, validators, cwd } = options;
  const provider: ChatProvider = Object.freeze({
    id: descriptor.id,
    family: descriptor.family,
    async exchange(ask: ChatAsk): Promise<ChatExchange> {
      const modelId = modelFor(descriptor, ask.tier);
      if (descriptor.binary === undefined) {
        return { kind: "error", reason: `${descriptor.id} declares no binary`, modelId };
      }
      let args: readonly string[];
      try {
        args = agentArgv(descriptor, ask.tier, flatten(ask.messages));
      } catch (error) {
        return { kind: "error", reason: error instanceof Error ? error.message : String(error), modelId };
      }
      const outcome = launcher.launch({ command: descriptor.binary, args, stdin: "", cwd, timeoutMs: ask.timeoutMs });
      if (outcome.kind === "denied") return { kind: "refused", reason: outcome.reason, modelId };
      if (outcome.timedOut) return { kind: "timeout", reason: `${descriptor.id} exceeded ${String(ask.timeoutMs)}ms`, modelId };
      if (outcome.exitCode !== 0) {
        return { kind: "error", reason: `${descriptor.id} exited ${String(outcome.exitCode)}: ${outcome.stderr.slice(0, 2_000)}`, modelId };
      }
      return { kind: "ok", content: outcome.stdout, toolCalls: Object.freeze([]), modelId };
    },
    async ask(ask: ChatAsk): Promise<ChatReply> {
      const exchange = await provider.exchange(ask);
      if (exchange.kind !== "ok") return exchange;
      const validator = validators.get(ask.expects);
      if (validator === undefined) {
        return { kind: "error", reason: `no validator registered for schema ${ask.expects}`, modelId: exchange.modelId };
      }
      let parsed: unknown;
      try {
        parsed = JSON.parse(unfence(exchange.content));
      } catch {
        return { kind: "error", reason: `reply for ${ask.expects} is not JSON`, modelId: exchange.modelId };
      }
      const checked = validator(parsed);
      if (!checked.ok) return { kind: "error", reason: checked.reason, modelId: exchange.modelId };
      return { kind: "done", value: checked.value, raw: exchange.content, modelId: exchange.modelId };
    },
  });
  return provider;
}

/**
 * {<The tool names a workspace move needs when a chat model is the one doing the
 * work. The specs are declared here so every bridge asks for the same three; the
 * handlers are not, because only the caller knows which worktree they may touch.
 * ^constant ^tools>}
 */
export const WORKSPACE_TOOLS: readonly ToolSpec[] = Object.freeze([
  Object.freeze({
    name: "listFiles",
    description: "list files under a path inside the workspace",
    parameters: { type: "object", properties: { path: { type: "string" } }, required: ["path"] },
  }),
  Object.freeze({
    name: "readFile",
    description: "read one file inside the workspace",
    parameters: { type: "object", properties: { path: { type: "string" } }, required: ["path"] },
  }),
  Object.freeze({
    name: "writeFile",
    description: "write one file inside the workspace",
    parameters: {
      type: "object",
      properties: { path: { type: "string" }, contents: { type: "string" } },
      required: ["path", "contents"],
    },
  }),
]);

export interface ChatWorkspaceOptions {
  readonly chat: ChatProvider;
  readonly diffReader: DiffReader;
  readonly handlers: ReadonlyMap<string, ToolHandler>;
  readonly validators: ReadonlyMap<string, Validator>;
  readonly maxTurns: number;
  /** {<Schema the bridge asks the model to finish with; defaults to a summary. ^field>} */
  readonly expects?: string;
}

/**
 * {<A chat provider serving a workspace move. The result is still a diff read
 * from the tree rather than whatever the model claimed it did, which is the only
 * honest way to answer a workspace move. ^function ^diff-is-the-evidence>}
 */
export interface ChatWorkspaceRun extends ChatWorkspaceOptions {
  readonly ask: WorkspaceAsk;
  readonly systemMessage?: string;
}

/**
 * {<The asynchronous form, which is the one callers use. It exists beside the
 * synchronous `WorkspaceProvider` shape because an agent CLI is a blocking
 * subprocess and a chat bridge is a loop of awaited round trips; pretending both
 * are the same shape would mean lying in one of them. ^function ^honest-shapes>}
 */
export async function runChatWorkspace(run: ChatWorkspaceRun): Promise<WorkspaceReply> {
  if (run.handlers.size === 0) {
    return { kind: "refused", reason: "no workspace tool handlers were supplied to the chat bridge", modelId: "unknown" };
  }
  const expects = run.expects ?? "workspace-summary@1";
  const reply = await runToolLoop({
    provider: run.chat,
    ask: {
      tier: run.ask.tier,
      messages: [
        ...(run.systemMessage === undefined ? [] : [{ role: "system" as const, content: run.systemMessage }]),
        { role: "user" as const, content: run.ask.prompt },
      ],
      expects,
      timeoutMs: run.ask.timeoutMs,
      tools: WORKSPACE_TOOLS,
    },
    handlers: run.handlers,
    validators: run.validators,
    maxTurns: run.maxTurns,
  });
  if (reply.kind !== "done") return { kind: reply.kind, reason: reply.reason, modelId: reply.modelId };
  const diff = run.diffReader.read(run.ask.cwd, run.ask.timeoutMs);
  if (!diff.ok) return { kind: "error", reason: diff.reason, modelId: reply.modelId };
  return { kind: "done", diff: diff.diff, stdout: reply.raw, modelId: reply.modelId };
}

/**
 * {<A chat provider presented as a workspace provider, so the registry holds one
 * kind of thing per transport and the bridge is invisible above it. The result is
 * a diff read from the tree rather than whatever the model claimed it did, which
 * is the only honest way to answer a workspace move.
 * ^function ^diff-is-the-evidence>}
 */
export function chatWorkspaceProvider(options: ChatWorkspaceOptions & { readonly systemMessage?: string }): WorkspaceProvider {
  const family: Family = options.chat.family;
  return Object.freeze({
    id: options.chat.id,
    family,
    async run(ask: WorkspaceAsk): Promise<WorkspaceReply> {
      return runChatWorkspace({ ...options, ask });
    },
  });
}
