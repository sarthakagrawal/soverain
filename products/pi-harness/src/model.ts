import { streamSimple } from "@earendil-works/pi-ai/api/openai-completions";
import type { Context, Model } from "@earendil-works/pi-ai";

export function localModel(id: string, baseUrl = "http://127.0.0.1:1234/v1"): Model<"openai-completions"> {
  const url = new URL(baseUrl);
  if (url.protocol !== "http:" || url.hostname !== "127.0.0.1" || url.username || url.password || url.pathname !== "/v1") throw new Error("LM Studio must use the loopback OpenAI endpoint");
  return { id, name: id, api: "openai-completions", provider: "lmstudio", baseUrl,
    reasoning: false, input: ["text"], contextWindow: 32768, maxTokens: 4096,
    cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
    compat: { supportsStore: false, supportsDeveloperRole: false, supportsReasoningEffort: false, supportsStrictMode: false, maxTokensField: "max_tokens", thinkingFormat: "qwen-chat-template" } };
}
/** {<The trusted transport fixes the endpoint and sampling limits. Provider retries are disabled so every new inference attempt passes Harkness authorization again. ^contract ^model-call>} */
export async function inferLocal(id: string, context: Context, settings: Record<string, unknown>, authorize: () => void, baseUrl: string, shutdown?: AbortSignal, credential?: () => string | undefined) {
  authorize();
  const temperature = typeof settings["temperature"] === "number" ? settings["temperature"] : 0.2;
  const maxTokens = typeof settings["maxTokens"] === "number" ? settings["maxTokens"] : 4096;
  if (!Number.isFinite(temperature) || temperature < 0 || temperature > 2 || !Number.isInteger(maxTokens) || maxTokens < 1 || maxTokens > 8192) throw new Error("invalid model settings");
  const signal = shutdown ? AbortSignal.any([shutdown, AbortSignal.timeout(300000)]) : AbortSignal.timeout(300000);
  const key = credential?.(); authorize();
  const redact = (value: string) => key ? value.replaceAll(key, "[controller-credential]") : value;
  try {
    const stream = streamSimple(localModel(id, baseUrl), context, { apiKey: key ?? "lm-studio-local", temperature, maxTokens, signal, maxRetries: 0 });
    const result = await stream.result(); authorize();
    // {<Provider errors can echo request authentication. Redact the controller key before any response can reach a session, Writ record or worker. ^invariant ^credential-redaction>}
    return key ? JSON.parse(redact(JSON.stringify(result))) as typeof result : result;
  } catch (error) { throw new Error(redact(String(error))); }
}
