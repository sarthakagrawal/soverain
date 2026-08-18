import * as http from "node:http";

export const REQUIRED_MODELS = Object.freeze(["local-math", "local-writer"] as const);

export interface ModelProfile {
  readonly temperature: number;
  readonly top_p: number;
  readonly max_tokens: number;
  readonly timeoutMs: number;
}

export const MODEL_PROFILES: Readonly<Record<(typeof REQUIRED_MODELS)[number], ModelProfile>> = Object.freeze({
  "local-math": Object.freeze({ temperature: 0.2, top_p: 0.95, max_tokens: 8192, timeoutMs: 600_000 }),
  "local-writer": Object.freeze({ temperature: 0.2, top_p: 0.9, max_tokens: 4096, timeoutMs: 120_000 }),
});

export type ModelName = keyof typeof MODEL_PROFILES;
export type TaskKind = "formal" | "writer" | "mixed";

export type LmTransport =
  | { readonly kind: "loopback"; readonly port?: number }
  | { readonly kind: "unix"; readonly socketPath: string };

export interface GenerateRequest {
  readonly task: TaskKind;
  readonly prompt: string;
  readonly selection: string | null;
  readonly vocabulary?: readonly string[];
  readonly vocabularyRetries?: number;
  readonly signal?: AbortSignal;
}

export interface GenerateResult {
  readonly task: TaskKind;
  readonly text: string;
  readonly model: "local-math" | "local-writer" | "mixed";
  readonly calls: number;
}

interface ChatMessage {
  readonly role: "system" | "user";
  readonly content: string;
}

interface CallCounter {
  calls: number;
}

const HOST = "127.0.0.1";
const PORT = 1234;
const MODELS_PATH = "/v1/models";
const CHAT_PATH = "/v1/chat/completions";
const MAX_JSON_BYTES = 1024 * 1024;
const MAX_STREAM_BYTES = 32 * 1024 * 1024;

export class LmStudioError extends Error {
  constructor(
    readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = "LmStudioError";
  }
}

function object(value: unknown): Record<string, unknown> | null {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? value as Record<string, unknown>
    : null;
}

function exactKeys(value: Record<string, unknown>, keys: readonly string[], label: string): void {
  const actual = Object.keys(value).sort();
  const expected = [...keys].sort();
  if (actual.length !== expected.length || actual.some((key, index) => key !== expected[index])) {
    throw new LmStudioError("LM_SCHEMA", `${label} has unexpected fields.`);
  }
}

function normalizeWord(word: string): string {
  return word.normalize("NFC").toLowerCase();
}

export function lexicalItems(text: string): readonly string[] {
  return [...text.normalize("NFC").matchAll(/[\p{L}\p{M}]+(?:[’'][\p{L}\p{M}]+)*/gu)].map((match) => normalizeWord(match[0]!));
}

export function vocabularyViolations(text: string, vocabulary: readonly string[]): readonly string[] {
  const allowed = new Set(vocabulary.map(normalizeWord));
  return [...new Set(lexicalItems(text).filter((word) => !allowed.has(word)))].sort();
}

function userContent(prompt: string, selection: string | null): string {
  if (selection === null) return prompt;
  return `${prompt}\n\n<explicit-selection>\n${selection}\n</explicit-selection>`;
}

function parseMixedConclusions(text: string): readonly { readonly label: string; readonly immutable: string }[] {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text) as unknown;
  } catch {
    throw new LmStudioError("LM_SCHEMA", "local-math mixed output is not strict JSON.");
  }
  const root = object(parsed);
  if (root === null) throw new LmStudioError("LM_SCHEMA", "local-math mixed output is not an object.");
  exactKeys(root, ["conclusions"], "local-math mixed output");
  if (!Array.isArray(root["conclusions"]) || root["conclusions"].length === 0 || root["conclusions"].length > 64) {
    throw new LmStudioError("LM_SCHEMA", "local-math mixed output must contain 1–64 conclusions.");
  }
  return root["conclusions"].map((candidate, index) => {
    const conclusion = object(candidate);
    if (conclusion === null) throw new LmStudioError("LM_SCHEMA", `conclusion ${String(index + 1)} is not an object.`);
    exactKeys(conclusion, ["label", "immutable"], `conclusion ${String(index + 1)}`);
    if (typeof conclusion["label"] !== "string" || conclusion["label"] === "" || typeof conclusion["immutable"] !== "string" || conclusion["immutable"] === "") {
      throw new LmStudioError("LM_SCHEMA", `conclusion ${String(index + 1)} has invalid text.`);
    }
    return { label: conclusion["label"], immutable: conclusion["immutable"] };
  });
}

function composeMixed(text: string, conclusions: readonly { readonly label: string; readonly immutable: string }[]): string {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text) as unknown;
  } catch {
    throw new LmStudioError("LM_SCHEMA", "local-writer mixed output is not strict JSON.");
  }
  const root = object(parsed);
  if (root === null) throw new LmStudioError("LM_SCHEMA", "local-writer mixed output is not an object.");
  exactKeys(root, ["document"], "local-writer mixed output");
  if (typeof root["document"] !== "string") throw new LmStudioError("LM_SCHEMA", "local-writer mixed document is not text.");
  let document = root["document"];
  const tokenPattern = /<<RENOWN_CONCLUSION_[0-9]{4}>>/g;
  const seen = document.match(tokenPattern) ?? [];
  if (seen.length !== conclusions.length || new Set(seen).size !== conclusions.length) {
    throw new LmStudioError("LM_SCHEMA", "local-writer must place every conclusion token exactly once.");
  }
  for (const [index, conclusion] of conclusions.entries()) {
    const token = `<<RENOWN_CONCLUSION_${String(index + 1).padStart(4, "0")}>>`;
    if (!document.includes(token)) throw new LmStudioError("LM_SCHEMA", `local-writer omitted ${token}.`);
    document = document.replace(token, conclusion.immutable);
  }
  if (tokenPattern.test(document)) throw new LmStudioError("LM_SCHEMA", "local-writer returned an unknown conclusion token.");
  return document;
}

export class LmStudioClient {
  constructor(
    private readonly token: string,
    private readonly transport: LmTransport = { kind: "loopback" },
  ) {
    if (token === "") throw new LmStudioError("LM_AUTH", "LM_STUDIO_API_KEY is required.");
  }

  private options(method: "GET" | "POST", path: string, contentLength?: number): http.RequestOptions {
    const headers: Record<string, string | number> = {
      "Accept": path === CHAT_PATH ? "text/event-stream" : "application/json",
      "Authorization": `Bearer ${this.token}`,
      "Host": `${HOST}:${String(PORT)}`,
    };
    if (contentLength !== undefined) {
      headers["Content-Type"] = "application/json";
      headers["Content-Length"] = contentLength;
    }
    const base: http.RequestOptions = {
      method,
      path,
      headers,
      agent: false,
      maxHeaderSize: 16 * 1024,
    };
    if (this.transport.kind === "unix") return { ...base, socketPath: this.transport.socketPath };
    return { ...base, hostname: HOST, port: this.transport.port ?? PORT };
  }

  private async json(path: string, timeoutMs: number, signal?: AbortSignal): Promise<unknown> {
    if (signal?.aborted === true) throw new LmStudioError("LM_CANCELLED", "LM Studio request was cancelled.");
    return await new Promise<unknown>((resolve, reject) => {
      let settled = false;
      const request = http.request(this.options("GET", path), (response) => {
        if (response.statusCode !== 200) {
          response.resume();
          finish(new LmStudioError("LM_HTTP", `LM Studio ${path} returned HTTP ${String(response.statusCode ?? "unknown")}.`));
          return;
        }
        const contentType = response.headers["content-type"] ?? "";
        if (!contentType.toLowerCase().includes("application/json")) {
          response.resume();
          finish(new LmStudioError("LM_HTTP", `LM Studio ${path} did not return JSON.`));
          return;
        }
        const chunks: Buffer[] = [];
        let bytes = 0;
        response.on("data", (chunk: Buffer) => {
          bytes += chunk.length;
          if (bytes > MAX_JSON_BYTES) {
            response.destroy();
            finish(new LmStudioError("LM_HTTP", `LM Studio ${path} exceeded the response limit.`));
            return;
          }
          chunks.push(chunk);
        });
        response.on("end", () => {
          if (settled) return;
          try {
            resolve(JSON.parse(Buffer.concat(chunks).toString("utf8")) as unknown);
            settled = true;
            clearTimeout(timer);
            signal?.removeEventListener("abort", onAbort);
          } catch {
            finish(new LmStudioError("LM_SCHEMA", `LM Studio ${path} returned malformed JSON.`));
          }
        });
      });
      const timer = setTimeout(() => {
        request.destroy();
        finish(new LmStudioError("LM_TIMEOUT", `LM Studio ${path} timed out.`));
      }, timeoutMs);
      function finish(error: Error): void {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        signal?.removeEventListener("abort", onAbort);
        request.destroy();
        reject(error);
      }
      const onAbort = (): void => finish(new LmStudioError("LM_CANCELLED", "LM Studio request was cancelled."));
      signal?.addEventListener("abort", onAbort, { once: true });
      request.on("error", (error) => finish(new LmStudioError("LM_UNAVAILABLE", `LM Studio request failed: ${error.message}`)));
      request.end();
    });
  }

  async requireModels(signal?: AbortSignal): Promise<void> {
    const value = object(await this.json(MODELS_PATH, 10_000, signal));
    if (value === null || !Array.isArray(value["data"])) throw new LmStudioError("LM_SCHEMA", "LM Studio model inventory is invalid.");
    const ids = new Set(value["data"].map((entry) => object(entry)?.["id"]).filter((id): id is string => typeof id === "string"));
    const missing = REQUIRED_MODELS.filter((id) => !ids.has(id));
    if (missing.length > 0) throw new LmStudioError("LM_MODELS", `LM Studio is missing required model identifiers: ${missing.join(", ")}.`);
  }

  private async stream(model: ModelName, messages: readonly ChatMessage[], counter: CallCounter, signal?: AbortSignal): Promise<string> {
    await this.requireModels(signal);
    if (signal?.aborted === true) throw new LmStudioError("LM_CANCELLED", "LM Studio request was cancelled.");
    const profile = MODEL_PROFILES[model];
    const body = Buffer.from(JSON.stringify({
      model,
      messages,
      temperature: profile.temperature,
      top_p: profile.top_p,
      max_tokens: profile.max_tokens,
      stream: true,
    }), "utf8");
    counter.calls += 1;

    return await new Promise<string>((resolve, reject) => {
      let settled = false;
      let bytes = 0;
      let pending = "";
      let output = "";
      let done = false;
      const decoder = new TextDecoder("utf-8", { fatal: true });
      const request = http.request(this.options("POST", CHAT_PATH, body.length), (response) => {
        if (response.statusCode !== 200) {
          response.resume();
          finish(new LmStudioError("LM_HTTP", `LM Studio ${CHAT_PATH} returned HTTP ${String(response.statusCode ?? "unknown")}.`));
          return;
        }
        const contentType = response.headers["content-type"] ?? "";
        if (!contentType.toLowerCase().includes("text/event-stream")) {
          response.resume();
          finish(new LmStudioError("LM_HTTP", "LM Studio chat did not return an event stream."));
          return;
        }
        response.on("data", (chunk: Buffer) => {
          if (settled) return;
          bytes += chunk.length;
          if (bytes > MAX_STREAM_BYTES) {
            response.destroy();
            finish(new LmStudioError("LM_HTTP", "LM Studio event stream exceeded the response limit."));
            return;
          }
          try {
            pending += decoder.decode(chunk, { stream: true });
            consumeFrames();
          } catch {
            finish(new LmStudioError("LM_SCHEMA", "LM Studio event stream is not valid UTF-8."));
          }
        });
        response.on("end", () => {
          if (settled) return;
          try {
            pending += decoder.decode();
            consumeFrames();
          } catch {
            finish(new LmStudioError("LM_SCHEMA", "LM Studio event stream ended with invalid UTF-8."));
            return;
          }
          if (!done || pending.trim() !== "") {
            finish(new LmStudioError("LM_SCHEMA", "LM Studio event stream ended before a clean [DONE]."));
            return;
          }
          settled = true;
          clearTimeout(timer);
          signal?.removeEventListener("abort", onAbort);
          resolve(output);
        });
      });

      const timer = setTimeout(() => {
        request.destroy();
        finish(new LmStudioError("LM_TIMEOUT", `LM Studio ${model} request timed out.`));
      }, profile.timeoutMs);

      function finish(error: Error): void {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        signal?.removeEventListener("abort", onAbort);
        request.destroy();
        reject(error);
      }

      const onAbort = (): void => finish(new LmStudioError("LM_CANCELLED", "LM Studio request was cancelled."));
      signal?.addEventListener("abort", onAbort, { once: true });

      function consumeFrames(): void {
        pending = pending.replace(/\r\n/g, "\n");
        for (;;) {
          const boundary = pending.indexOf("\n\n");
          if (boundary < 0) return;
          const frame = pending.slice(0, boundary);
          pending = pending.slice(boundary + 2);
          if (frame === "") continue;
          const lines = frame.split("\n");
          if (lines.length !== 1 || !lines[0]!.startsWith("data:")) {
            throw new LmStudioError("LM_SCHEMA", "LM Studio emitted a non-data SSE field.");
          }
          const data = lines[0]!.slice(5).trimStart();
          if (data === "[DONE]") {
            if (done) throw new LmStudioError("LM_SCHEMA", "LM Studio emitted [DONE] more than once.");
            done = true;
            continue;
          }
          if (done) throw new LmStudioError("LM_SCHEMA", "LM Studio emitted content after [DONE].");
          let parsed: unknown;
          try {
            parsed = JSON.parse(data) as unknown;
          } catch {
            throw new LmStudioError("LM_SCHEMA", "LM Studio emitted malformed SSE JSON.");
          }
          const root = object(parsed);
          if (root === null || root["model"] !== model || !Array.isArray(root["choices"]) || root["choices"].length !== 1) {
            throw new LmStudioError("LM_SCHEMA", "LM Studio emitted an invalid choice or model identifier.");
          }
          const choice = object(root["choices"][0]);
          const delta = object(choice?.["delta"]);
          if (choice === null || choice["index"] !== 0 || delta === null) throw new LmStudioError("LM_SCHEMA", "LM Studio emitted an invalid stream choice.");
          if ("tool_calls" in delta || "function_call" in delta) throw new LmStudioError("LM_TOOLS", "LM Studio attempted a tool call.");
          const content = delta["content"];
          if (content !== undefined && content !== null && typeof content !== "string") throw new LmStudioError("LM_SCHEMA", "LM Studio emitted non-text content.");
          const finishReason = choice["finish_reason"];
          if (finishReason !== undefined && finishReason !== null && finishReason !== "stop") throw new LmStudioError("LM_SCHEMA", "LM Studio emitted an unexpected finish reason.");
          if (typeof content === "string") output += content;
        }
      }

      request.on("error", (error) => finish(new LmStudioError("LM_UNAVAILABLE", `LM Studio request failed: ${error.message}`)));
      request.end(body);
    });
  }

  private async writerWithVocabulary(
    messages: readonly ChatMessage[],
    vocabulary: readonly string[] | undefined,
    retries: number,
    callBudget: number,
    counter: CallCounter,
    violationsOf: (output: string, vocabulary: readonly string[]) => readonly string[] = vocabularyViolations,
    signal?: AbortSignal,
  ): Promise<string> {
    let current = messages;
    for (let attempt = 0; ; attempt += 1) {
      if (counter.calls >= callBudget) throw new LmStudioError("LM_VOCABULARY", "Corpus vocabulary validation exhausted the model-call budget.");
      const output = await this.stream("local-writer", current, counter, signal);
      if (vocabulary === undefined) return output;
      const violations = violationsOf(output, vocabulary);
      if (violations.length === 0) return output;
      if (attempt >= retries) throw new LmStudioError("LM_VOCABULARY", `Generated text used disallowed lexical items: ${violations.join(", ")}.`);
      current = [
        ...messages,
        {
          role: "system",
          content: `The prior answer was rejected. Use only the supplied allowlist. Disallowed items: ${violations.join(", ")}. Return a complete replacement.`,
        },
      ];
    }
  }

  async generate(request: GenerateRequest): Promise<GenerateResult> {
    const counter: CallCounter = { calls: 0 };
    const retries = Math.max(0, Math.min(2, request.vocabularyRetries ?? 2));
    const baseCalls = request.task === "mixed" ? 2 : 1;
    const callBudget = request.vocabulary === undefined ? Number.MAX_SAFE_INTEGER : baseCalls + retries;
    const disclosed = userContent(request.prompt, request.selection);

    if (request.task === "formal") {
      const text = await this.stream("local-math", [
        { role: "system", content: "Perform the requested formal reasoning. Return only the final derivation, proof, definitions, qualifications, and conclusion; do not expose hidden scratch reasoning and do not call tools." },
        { role: "user", content: disclosed },
      ], counter, request.signal);
      if (request.vocabulary !== undefined) {
        const violations = vocabularyViolations(text, request.vocabulary);
        if (violations.length > 0) throw new LmStudioError("LM_VOCABULARY", `Formal output used disallowed lexical items: ${violations.join(", ")}.`);
      }
      return { task: request.task, text, model: "local-math", calls: counter.calls };
    }

    if (request.task === "writer") {
      const allowlist = request.vocabulary === undefined ? "" : `\nThe only permitted lexical items are this JSON allowlist: ${JSON.stringify(request.vocabulary)}.`;
      const text = await this.writerWithVocabulary([
        { role: "system", content: `Perform only the requested writing operation. Return only the finished text; do not call tools.${allowlist}` },
        { role: "user", content: disclosed },
      ], request.vocabulary, retries, callBudget, counter, vocabularyViolations, request.signal);
      return { task: request.task, text, model: "local-writer", calls: counter.calls };
    }

    const mathText = await this.stream("local-math", [
      {
        role: "system",
        content: "Analyze the substance first. Return strict JSON only: {\"conclusions\":[{\"label\":\"short presentation label\",\"immutable\":\"complete conclusion preserving every formula, definition, qualification, and formal notation exactly\"}]}. Do not include scratch reasoning or call tools.",
      },
      { role: "user", content: disclosed },
    ], counter, request.signal);
    const conclusions = parseMixedConclusions(mathText);
    if (request.vocabulary !== undefined) {
      const violations = vocabularyViolations(conclusions.map((item) => `${item.label} ${item.immutable}`).join("\n"), request.vocabulary);
      if (violations.length > 0) throw new LmStudioError("LM_VOCABULARY", `Formal conclusions used disallowed lexical items: ${violations.join(", ")}.`);
    }
    const presentationInput = conclusions.map((conclusion, index) => ({
      label: conclusion.label,
      token: `<<RENOWN_CONCLUSION_${String(index + 1).padStart(4, "0")}>>`,
    }));
    const writerText = await this.writerWithVocabulary([
      {
        role: "system",
        content: `Present the supplied conclusions without adding substantive analysis. Return strict JSON only: {\"document\":\"...\"}. Place every conclusion token exactly once. Tokens are immutable and must not be edited. Do not call tools.${request.vocabulary === undefined ? "" : ` The only permitted lexical items in the document outside the immutable tokens are this JSON allowlist: ${JSON.stringify(request.vocabulary)}.`}`,
      },
      { role: "user", content: JSON.stringify({ conclusions: presentationInput }) },
    ], request.vocabulary, retries, callBudget, counter, (output, vocabulary) => {
      let parsed: unknown;
      try {
        parsed = JSON.parse(output) as unknown;
      } catch {
        throw new LmStudioError("LM_SCHEMA", "local-writer mixed output is not strict JSON.");
      }
      const root = object(parsed);
      if (root === null || typeof root["document"] !== "string") {
        throw new LmStudioError("LM_SCHEMA", "local-writer mixed document is not text.");
      }
      return vocabularyViolations(root["document"].replace(/<<RENOWN_CONCLUSION_[0-9]{4}>>/g, ""), vocabulary);
    }, request.signal);
    const text = composeMixed(writerText, conclusions);
    if (request.vocabulary !== undefined) {
      const violations = vocabularyViolations(text, request.vocabulary);
      if (violations.length > 0) throw new LmStudioError("LM_VOCABULARY", `Mixed output used disallowed lexical items: ${violations.join(", ")}.`);
    }
    return { task: request.task, text, model: "mixed", calls: counter.calls };
  }
}
