import { z } from 'zod';
import { State, Runtime, EpochSeconds } from './contracts.ts';
import { loadCorpus } from './corpus.ts';
import { initialState, documents, mutate, situation, now } from './engine.ts';
import { decode, encode, validate, type Value } from './renown.ts';
import { environment, trellis } from './authority.ts';
import { explain, verifyRuntime } from './model.ts';
import { readFile } from 'node:fs/promises';

const envelope = z.object({ operation: z.enum(['initialize', 'view', 'mutate', 'runtime', 'explain', 'inspect', 'query', 'record', 'encode', 'inbox']),
  documents: z.record(z.string(), z.string()).optional(), data: z.unknown().optional() }).strict();
export async function handle(raw: unknown) {
  const input = envelope.parse(raw);
  if (input.operation === 'encode') return { source: encode(input.data as Value, 'observation') };
  const corpus = await loadCorpus();
  if (input.operation === 'initialize') {
    const state = initialState();
    if (input.data === 'demo' || typeof input.data === 'object' && input.data !== null && 'demo' in input.data) {
      state.profiles = z.array(State.shape.profiles.element).parse(decode(await readFile(new URL('../demo/profiles.rn', import.meta.url), 'utf8')));
      const chosen = typeof input.data === 'object' && input.data !== null ? z.object({ demo: z.string() }).strict().parse(input.data).demo : '';
      state.activeProfile = state.profiles.find(p => p.id === chosen)?.id ?? state.profiles[0]!.id;
    }
    return { documents: documents(state), state, view: situation(state, corpus), corpus };
  }
  const docs = input.documents ?? {};
  const settings = decode(docs['state.rn'] ?? '') as Record<string, Value>;
  const profiles = Object.entries(docs).filter(([path]) => /^profiles\/[a-z0-9-]+\.rn$/.test(path)).map(([, source]) => decode(source));
  let state = State.parse({ ...settings, profiles });
  let extra: Record<string, unknown> = {};
  if (input.operation === 'mutate') state = mutate(state, input.data, corpus);
  if (input.operation === 'runtime') {
    const runtime = Runtime.parse(input.data);
    extra.runtime = await verifyRuntime(runtime);
    state.runtime = runtime; state.revision++;
  }
  if (input.operation === 'explain') {
    extra.explanation = await explain(state, corpus);
    state.drafts.push({ id: 'model-' + crypto.randomUUID(), at: now(), source: encode(extra.explanation as Value, 'model-interpretation'), reason: 'Local model interpretation. Independent review is required before knowledge admission.' });
    state.revision++;
  }
  if (input.operation === 'record') {
    const change = z.object({ observations: State.shape.observations.optional(), consent: State.shape.consents.element.optional(), revokeGuardian: z.boolean().optional(), action: State.shape.nativeActions.unwrap().element.optional(), lockMinutes: State.shape.lockMinutes.optional(), nextRevision: z.number().int().positive().optional(), detail: z.string().max(2000) }).strict().parse(input.data);
    if (change.observations) state.observations = [...state.observations, ...change.observations].slice(-200);
    if (change.consent) {
      if (state.consents.length >= 100) throw new Error('The consent history is full. This operation was not saved; existing records remain readable.');
      if (state.consents.some(c => c.id === change.consent!.id)) throw new Error('A consent identifier cannot be reused.');
      state.consents.push(change.consent);
    }
    if (change.revokeGuardian) state.consents = state.consents.map(c => c.mode === 'guardian' && !c.revoked ? { ...c, revoked: true, revokedAt: String(Math.floor(Date.now()/1000)) } : c);
    if (change.action) state.nativeActions = [...state.nativeActions.filter(a => a.id !== change.action!.id), change.action].slice(-100);
    if (change.lockMinutes) state.lockMinutes = change.lockMinutes;
    state.history = [...state.history.slice(-998), { id: crypto.randomUUID(), at: now(), kind: 'native-operation', detail: change.detail }]; state.revision = change.nextRevision ?? state.revision + 1;
  }
  if (input.operation === 'inbox') {
    const batch = z.object({entries:z.array(z.object({source:z.string().max(100000),verificationKey:z.string().regex(/^[a-f0-9]{64}$/)}).strict()).max(200),quarantined:z.number().int().min(0).max(200)}).strict().parse(Array.isArray(input.data)?{entries:input.data,quarantined:0}:input.data);
    const entries = batch.entries;
    const accepted: typeof state.observations = [];
    for (const {source,verificationKey} of entries) {
      const entry = z.object({ consentId: z.string(), observations: State.shape.observations, revokedAt: EpochSeconds.optional() }).strict().parse(decode(source));
      const consent = state.consents.find(c => c.id === entry.consentId && c.mode === 'guardian' && c.verificationKey === verificationKey);
      if (!consent || entry.observations.some(o => o.consentId !== consent.id || !consent.scope.includes(o.check) || Number(o.observedAt) > Number(consent.expiresAt) || Number(o.observedAt) < Number(consent.grantedAt))) throw new Error('Background observation exceeds its recorded consent.');
      accepted.push(...entry.observations);
      if (entry.revokedAt && consent) {
        if (Number(entry.revokedAt) < Number(consent.grantedAt)) throw new Error('Revocation predates its grant.');
        consent.revoked = true; consent.revokedAt = consent.revokedAt && Number(consent.revokedAt) < Number(entry.revokedAt) ? consent.revokedAt : entry.revokedAt;
      }
    }
    // {<Resolve every revocation before observations consume retention capacity. ^invariant>}
    const seen = new Set<string>();
    state.observations = [...state.observations, ...accepted].filter(o => {
      const consent = state.consents.find(c=>c.id===o.consentId);
      if (consent?.revoked && (!consent.revokedAt || Number(o.observedAt)>Number(consent.revokedAt))) return false;
      if (seen.has(o.id)) return false;
      seen.add(o.id); return true;
    }).slice(-200);
    if (batch.quarantined) state.history = [...state.history.slice(-998),{id:crypto.randomUUID(),at:now(),kind:'inbox-quarantine',detail:batch.quarantined+' unverifiable encrypted messages were identified for quarantine. Their original bytes remain retained locally.'}];
    extra.quarantined = batch.quarantined;
    state.revision++;
  }
  if (input.operation === 'inspect') {
    const data = z.object({ path: z.string(), id: z.string().optional() }).strict().parse(input.data);
    if (!docs[data.path]) throw new Error('Unknown logical document.');
    const projection = trellis.projectDocument(data.path, docs[data.path], environment);
    extra.projection = data.id ? trellis.inspectDocument(projection, data.id) : projection;
  }
  if (input.operation === 'query') {
    const data = z.object({ selector: z.string().max(100), mode: z.enum(['written', 'scope']) }).strict().parse(input.data);
    extra.query = trellis.querySnapshot(process.cwd(), docs, environment, data);
  }
  // {<Every returned private state must remain readable by the next worker. ^invariant>}
  state = State.parse(state);
  const outputDocs = { ...Object.fromEntries(Object.entries(docs).filter(([path]) => !path.startsWith('profiles/') && path !== 'state.rn')), ...documents(state) };
  // {<Saved documents reserve space for subsequent private requests. ^invariant>}
  if (!['view','inspect','query'].includes(input.operation) && Buffer.byteLength(JSON.stringify(outputDocs))>16_000_000) throw new Error('The private document capacity is full. This change was not saved.');
  Object.entries(outputDocs).forEach(([path, source]) => validate(source, path));
  return { documents: outputDocs, state: { ...state, runtime: { ...state.runtime, token: state.runtime.token ? 'configured' : '' } }, view: situation(state, corpus), corpus, ...extra };
}
if (import.meta.main) {
  try {
    const raw = await Bun.stdin.text();
    if (raw.length > 24_000_000) throw new Error('Request exceeds worker limit.');
    process.stdout.write(JSON.stringify({ ok: true, result: await handle(JSON.parse(raw)) }));
  } catch (error) {
    process.stdout.write(JSON.stringify({ ok: false, error: error instanceof z.ZodError ? 'Request did not match the closed application schema.' : error instanceof Error ? error.message.slice(0, 300) : 'Operation failed.' }));
    process.exitCode = 1;
  }
}
