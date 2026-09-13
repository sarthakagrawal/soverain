import { generateText, Output } from 'ai';
import { createOpenAICompatible } from '@ai-sdk/openai-compatible';
import { z } from 'zod';
import { ModelOutput, type StateData } from './contracts.ts';
import type { Corpus } from './corpus.ts';
import { situation } from './engine.ts';

export function allowedLocalURL(raw: string) {
  const url = new URL(raw);
  if (url.origin !== 'http://127.0.0.1:1234' || url.username || url.password || url.search || url.hash || !['/v1/models', '/api/v1/models', '/v1/chat/completions'].includes(url.pathname)) throw new Error('Only the authenticated local model endpoint is allowed.');
  return url;
}
const boundedFetch = (fn: (...args: Parameters<typeof fetch>) => ReturnType<typeof fetch>): typeof fetch => Object.assign(fn, { preconnect: (url: string | URL) => { allowedLocalURL(String(url)); } });
export async function boundResponse(response: Response, limit = 2_000_000) {
  if (Number(response.headers.get('content-length') ?? 0) > limit) throw new Error('Model response is too large.');
  if (!response.body) return response;
  const reader = response.body.getReader(); let size = 0;
  const body = new ReadableStream<Uint8Array>({
    async pull(controller) {
      try { const part = await reader.read(); if (part.done) { controller.close(); return; }
        size += part.value.length;
        if (size > limit) { await reader.cancel(); controller.error(new Error('Model response is too large.')); return; }
        controller.enqueue(part.value);
      } catch (error) { controller.error(error); }
    }, cancel(reason) { return reader.cancel(reason); },
  });
  return new Response(body, { status: response.status, statusText: response.statusText, headers: response.headers });
}
const localFetch = boundedFetch(async (input, init) => {
  const url = allowedLocalURL(input instanceof Request ? input.url : String(input));
  const response = await fetch(url, { ...init, redirect: 'error', credentials: 'omit', cache: 'no-store' });
  return boundResponse(response);
});
const RuntimeModel = z.object({ key: z.string(), format: z.literal('mlx'), quantization: z.object({ bits_per_weight: z.literal(8) }),
  loaded_instances: z.array(z.object({ id: z.string(), config: z.object({ context_length: z.literal(32768), parallel: z.number().optional() }) })) });
export async function verifyRuntime(runtime: StateData['runtime']) {
  if (!runtime.token) throw new Error('Add a dedicated LM Studio API token first.');
  const anonymous = await localFetch(runtime.endpoint + '/models', { signal: AbortSignal.timeout(4000) });
  if (![401, 403].includes(anonymous.status)) throw new Error('LM Studio must reject requests without authentication.');
  const response = await localFetch('http://127.0.0.1:1234/api/v1/models', { headers: { Authorization: 'Bearer ' + runtime.token }, signal: AbortSignal.timeout(5000) });
  if (!response.ok) throw new Error('Local runtime verification failed. Check the token and server settings.');
  const raw = z.object({ models: z.array(z.unknown()).max(200) }).parse(await response.json());
  const found = raw.models.map(m => RuntimeModel.safeParse(m)).find(m => m.success && /qwen3[.\-_]?6.*27b/i.test(m.data.key) && m.data.loaded_instances.some(instance => instance.id === runtime.model && (instance.config.parallel ?? 1) === 1));
  if (!found?.success) throw new Error('Load Qwen3.6-27B MLX 8-bit with 32,768 context and one parallel generation.');
  return { model: found.data.key, format: found.data.format, bits: 8, context: 32768, verifiedAt: new Date().toISOString(), logging: 'Requires separate local runtime inspection.' };
}
export function inferenceContext(state: StateData, corpus: Corpus) {
  const view = situation(state, corpus), selected = view.actions.slice(0, 8);
  const sourceIds = new Set(selected.flatMap(a => a.sourceIds));
  return { reports: view.profile.facts, inventory: view.profile.entities.slice(0,30), relations: view.profile.relations.slice(0,50), scenarios:view.profile.scenarios.slice(0,10), safetyPlanning: view.unsafe, unknowns: view.unknowns,
    actions: selected.map(({ id, title, summary, prerequisites, adverseEffects, sourceIds }) => ({ id, title, summary, prerequisites, adverseEffects, sourceIds })),
    evidence: corpus.evidence.filter(e => sourceIds.has(e.id)) };
}
export function validateAdvice(raw: unknown, allowedSources: string[], allowedActions: string[]) {
  const result = ModelOutput.parse(raw);
  if (result.sourceIds.some(id => !allowedSources.includes(id)) || result.suggestedActionIds.some(id => !allowedActions.includes(id))) throw new Error('Model returned an unsupported citation or action.');
  if ([result.explanation, ...result.uncertainty, ...result.followUpQuestions].some(value => /\b(curl|sudo|osascript|powershell|rm\s+-rf)\b|\beval\s*\(|https?:\/\//i.test(value))) throw new Error('Model output contains an unapproved command or link.');
  return result;
}
export async function explain(state: StateData, corpus: Corpus) {
  if (!state.runtime.attested) throw new Error('Private inference requires the runtime privacy checks first.');
  const runtime = await verifyRuntime(state.runtime), context = inferenceContext(state, corpus);
  const prompt = JSON.stringify(context);
  if (Buffer.byteLength(prompt) > 50_000) throw new Error('Retrieved context exceeds the local inference budget.');
  const provider = createOpenAICompatible({ name: 'lmstudio', baseURL: state.runtime.endpoint, apiKey: state.runtime.token, supportsStructuredOutputs: true,
    fetch: boundedFetch(async (input, init) => {
      if (typeof init?.body === 'string') {
        const body = JSON.parse(init.body);
        if (body.tools || body.integrations || body.tool_choice) throw new Error('Model tools are disabled.');
        body.store = false; body.chat_template_kwargs = { enable_thinking: false };
        init = { ...init, body: JSON.stringify(body) };
      }
      return localFetch(input, init);
    }) });
  const started = performance.now();
  const result = await generateText({ model: provider.chatModel(state.runtime.model), system: JSON.stringify(corpus.prompt), prompt,
    output: Output.object({ schema: ModelOutput }), maxOutputTokens: 1800, maxRetries: 0, temperature: 0.2, abortSignal: AbortSignal.timeout(180_000) });
  const output = validateAdvice(result.output, context.evidence.map(e => e.id), context.actions.map(a => a.id));
  return { ...output, runtime, elapsedMs: Math.round(performance.now() - started), basis: 'model-interpretation', admission: 'draft-requires-independent-review' };
}
