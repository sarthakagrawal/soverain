import { randomUUID } from 'node:crypto';
import { State, Mutation, type StateData, type ProfileData } from './contracts.ts';
import { encode, validate, type Value } from './renown.ts';
import type { Corpus } from './corpus.ts';

export const now = () => new Date().toISOString();
export function initialState(name = 'My situation'): StateData {
  return State.parse({ schema: 'security-atlas/1', revision: 0, activeProfile: 'personal',
    profiles: [{ id: 'personal', name, jurisdiction: 'US', facts: [], completed: [], notes: '' }],
    observations: [], consents: [], history: [], drafts: [], lockMinutes: 5,
    runtime: { endpoint: 'http://127.0.0.1:1234/v1', model: 'security-atlas-qwen', token: '', context: 32768, attested: false },
  });
}
export function answer(profile: ProfileData, question: string) { return profile.facts.find(f => f.question === question)?.answer; }
export function situation(state: StateData, corpus: Corpus, today = now()) {
  const profile = state.profiles.find(p => p.id === state.activeProfile)!;
  const get = (q: string) => answer(profile, q);
  const confirmed = (q:string) => profile.facts.find(f=>f.question===q)?.certainty === 'confirmed';
  const unsafe = !['device-safe','interpersonal','harassment'].every(confirmed) || get('device-safe') !== 'Yes' || get('interpersonal') !== 'No known concern' ||
    !['No', 'Online harassment'].includes(get('harassment') ?? '') || get('incident') === 'Immediate personal danger';
  const pending = corpus.questions.filter(q => !profile.facts.some(f => f.question === q.id) && (!q.prerequisite || q.prerequisite.values.includes(get(q.prerequisite.question)!)));
  const applicable = corpus.actions.filter(a => {
    if (a.id === 'safety-first') return unsafe;
    if (unsafe && a.safetySensitive) return false;
    if (a.id === 'california-drop' && profile.jurisdiction !== 'CA') return false;
    if (a.id === 'firewall-review' && get('managed-device') !== 'No') return false;
    return a.condition.every(c => c.values.includes(get(c.question)!));
  }).map(a => ({ ...a,
    planning: profile.planning.find(p=>p.actionId===a.id) ?? {actionId:a.id,prerequisites:'unreviewed' as const,burden:'unknown' as const,preference:'unranked' as const,note:''},
    scenarioBasis: profile.scenarios.filter(s=>s.actionIds.includes(a.id)),
    completed: profile.completed.includes(a.id),
    reasons: a.condition.map(c => profile.facts.find(f => f.question === c.question)!),
    assumptions: a.condition.length ? [] : ['This is a generally useful consideration; verify applicability before changing anything.'],
    likelihood: 'Unknown; no personal attack probability has been estimated.',
    staleEvidence: a.sourceIds.filter(id => corpus.evidence.find(e => e.id === id)!.reviewDue < today.slice(0, 10)),
    evidence: a.sourceIds.map(id => corpus.evidence.find(e => e.id === id)!),
  }));
  const phases = { now: 0, next: 1, maintain: 2 };
  const severity = {critical:3,high:2,moderate:1};
  const describe = (a: typeof applicable[number]) => {
    const scenarios=a.scenarioBasis;
    return { severity:scenarios.length?Math.max(...scenarios.map(s=>severity[s.severity])):null,
      exposure:scenarios.length && scenarios.every(s=>s.exposure!=='unknown')?Math.max(...scenarios.map(s=>s.exposure==='observed'?2:1)):null,
      ready:a.planning.prerequisites==='unreviewed'?null:a.planning.prerequisites==='ready'?1:0,
      burden:a.planning.burden==='unknown'?null:a.planning.burden==='manageable'?1:0,
      preferred:a.planning.preference==='unranked'?null:a.planning.preference==='preferred'?1:0,
      current:a.staleEvidence.length===0?1:0 };
  };
  const dominates = (a:typeof applicable[number], b:typeof applicable[number]) => {
    if(a.phase!==b.phase || a.completed!==b.completed)return false;
    const x=Object.values(describe(a)),y=Object.values(describe(b));let better=false;
    for(let i=0;i<x.length;i++){if(x[i]===null||y[i]===null){if(x[i]!==y[i])return false;continue;}if(x[i]!<y[i]!)return false;if(x[i]!>y[i]!)better=true;}
    return better;
  };
  const dominance = new Map(applicable.map(a=>[a.id,applicable.filter(b=>dominates(b,a)).map(b=>b.id)]));
  const depth = (id:string):number => Math.max(0,...dominance.get(id)!.map(parent=>depth(parent)+1));
  applicable.sort((a,b)=>Number(a.completed)-Number(b.completed)||phases[a.phase]-phases[b.phase]||depth(a.id)-depth(b.id));
  const prioritized = applicable.map(a=>({...a,priority:{tier:depth(a.id)+1,dominatedBy:dominance.get(a.id)!,
    readiness:a.planning.preference==='defer'||a.planning.prerequisites==='blocked'||a.planning.burden==='too-much'?'Deferred by your constraints':a.planning.prerequisites==='ready'&&a.planning.burden==='manageable'?'Ready for your review':'Prerequisites or burden need your review',
    evidenceKinds:[...new Set(a.evidence.map(e=>e.strength))],
    basis:['Your linked scenarios state consequences and exposure; likelihood remains unknown.','Only choices comparable across every declared dimension are ordered.','Source type describes support; it is not a guarantee of truth.']}}));
  const nodes = [
    { id: 'you', label: profile.name, kind: 'person', detail: 'Your reports determine this view.' },
    ...profile.facts.map(f => ({ id: f.id, label: corpus.questions.find(q => q.id === f.question)?.title ?? f.question, kind: f.basis, detail: f.answer, fact: f })),
    ...applicable.map(a => ({ id: a.id, label: a.title, kind: 'recommendation', detail: a.summary })),
    ...profile.entities.map(e => ({ id: e.id, label: e.label, kind: e.kind, detail: e.notes })),
  ];
  const edges = [
    ...profile.facts.map(f => ({ from: 'you', to: f.id, label: 'reports' })),
    ...applicable.flatMap(a => a.reasons.length ? a.reasons.map(f => ({ from: f.id, to: a.id, label: 'informs' })) : [{ from: 'you', to: a.id, label: 'consider' }]),
    ...profile.relations.map(r => ({from:r.from,to:r.to,label:r.kind})),
  ];
  return { profile, unsafe, pending, actions: prioritized, nodes, edges, sources: corpus.evidence,
    completedCount: applicable.filter(a => a.completed).length,
    unknowns: ['Attack likelihood remains unknown.', 'A settings check cannot establish the absence of monitoring.',
      'State-specific legal rights have not been assessed; consult the official jurisdiction directory.',
      ...(get('budget') === 'Free options only' ? ['Prioritize free choices and essential accounts.'] : []),
      ...(get('age-context') && get('age-context') !== 'No' ? ['Consent and safe support need individual consideration; do not assume every guardian or helper is safe.'] : [])],
    priorities: { method: 'Within each phase, compare reported severity and exposure, reviewed prerequisites, manageable burden, stated preference and evidence freshness. An unknown dimension prevents ordering it against a known one. Other choices remain incomparable.', budget: get('budget') ?? 'Unknown', pace: get('burden') ?? 'Unknown' },
  };
}

export function mutate(input: StateData, raw: unknown, corpus: Corpus): StateData {
  const state = State.parse(structuredClone(input));
  const request = Mutation.parse(raw);
  const profile = 'profileId' in request ? state.profiles.find(p => p.id === request.profileId) : undefined;
  if ('profileId' in request && !profile) throw new Error('Unknown profile.');
  switch (request.operation) {
    case 'planning': {
      if(!corpus.actions.some(a=>a.id===request.choice.actionId))throw new Error('Unknown reviewed action.');
      profile!.planning=profile!.planning.filter(p=>p.actionId!==request.choice.actionId);profile!.planning.push(request.choice);break;
    }
    case 'entity': {
      profile!.entities=profile!.entities.filter(e=>e.id!==request.entity.id); profile!.entities.push(request.entity); break;
    }
    case 'relation': {
      if (![request.relation.from,request.relation.to].every(id=>profile!.entities.some(e=>e.id===id))) throw new Error('Relationships must stay within their profile.');
      profile!.relations=profile!.relations.filter(r=>r.id!==request.relation.id);profile!.relations.push(request.relation);break;
    }
    case 'scenario': {
      if (![...request.scenario.assetIds,...request.scenario.actorIds].every(id=>profile!.entities.some(e=>e.id===id))) throw new Error('Scenario references must stay within their profile.');
      if (request.scenario.actionIds.some(id=>!corpus.actions.some(a=>a.id===id))) throw new Error('Scenario actions must reference the reviewed catalog.');
      profile!.scenarios=profile!.scenarios.filter(s=>s.id!==request.scenario.id);profile!.scenarios.push(request.scenario);break;
    }
    case 'remove-entity': {
      profile!.entities=profile!.entities.filter(e=>e.id!==request.entityId);profile!.relations=profile!.relations.filter(r=>r.from!==request.entityId&&r.to!==request.entityId);
      profile!.scenarios=profile!.scenarios.map(s=>({...s,assetIds:s.assetIds.filter(id=>id!==request.entityId),actorIds:s.actorIds.filter(id=>id!==request.entityId)}));break;
    }
    case 'answer': {
      const q = corpus.questions.find(q => q.id === request.question);
      if (!q || ![...q.options, 'Skipped'].includes(request.answer)) throw new Error('Invalid assessment answer.');
      profile!.facts = profile!.facts.filter(f => f.question !== request.question);
      profile!.facts.push({ id: request.question, question: request.question, answer: request.answer, basis: 'user-report', certainty: request.certainty, updatedAt: now() });
      break;
    }
    case 'profile': {
      const id = 'p-' + randomUUID();
      state.profiles.push({ id, name: request.name, jurisdiction: request.jurisdiction, facts: [], completed: [], notes: '', entities:[],relations:[],scenarios:[],planning:[] });
      state.activeProfile = id; break;
    }
    case 'switch': state.activeProfile = request.profileId; break;
    case 'complete': {
      if (!corpus.actions.some(a => a.id === request.actionId)) throw new Error('Unknown action.');
      profile!.completed = profile!.completed.filter(id => id !== request.actionId);
      if (request.completed) profile!.completed.push(request.actionId);
      break;
    }
    case 'notes': profile!.notes = request.notes; break;
    case 'import': {
      validate(request.source, 'import.rn');
      state.drafts.push({ id: 'draft-' + randomUUID(), source: request.source, at: now(), reason: 'Untrusted import. Structural validation does not grant truth, consent or execution authority. Semantic review is required.' });
      break;
    }
    case 'delete-profile': {
      if (state.profiles.length === 1) throw new Error('Create another profile before deleting this one.');
      state.profiles = state.profiles.filter(p => p.id !== request.profileId);
      if (state.activeProfile === request.profileId) state.activeProfile = state.profiles[0]!.id;
      break;
    }
  }
  state.revision++;
  state.history = [...state.history.slice(-998), { id: randomUUID(), at: now(), kind: request.operation, detail: 'User operation recorded at revision ' + state.revision + '.' }];
  return State.parse(state);
}

export function documents(state: StateData) {
  const docs: Record<string, string> = {};
  const { profiles, ...settings } = state;
  docs['state.rn'] = encode(settings as Value, 'application-state');
  for (const profile of profiles) docs['profiles/' + profile.id + '.rn'] = encode(profile as Value, 'profile-report');
  return docs;
}
