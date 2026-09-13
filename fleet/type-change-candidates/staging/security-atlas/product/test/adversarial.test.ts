import { expect, test } from 'bun:test';
import { readFile, mkdtemp, cp, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { loadCorpus, corpusRoot } from '../src/corpus.ts';
import { initialState, mutate, situation, documents } from '../src/engine.ts';
import { decode, encode } from '../src/renown.ts';
import { Profile, ModelOutput } from '../src/contracts.ts';
import { allowedLocalURL, inferenceContext, validateAdvice, boundResponse } from '../src/model.ts';
import { fetchPublic } from '../src/public-updater.ts';
import { checkVocabulary, admission, discover } from '../src/concepts.ts';
import { handle } from '../src/worker.ts';

const corpus = await loadCorpus();
const profiles = (decode(await readFile(new URL('../demo/profiles.rn', import.meta.url), 'utf8')) as unknown[]).map(p=>Profile.parse(p));
test('coercion and suspected monitoring suppress disruptive changes', () => {
  const state=initialState(); state.profiles=[profiles[1]!];state.activeProfile=profiles[1]!.id;
  const view=situation(state,corpus);
  expect(view.unsafe).toBe(true);
  expect(view.actions.some(a=>a.id==='safety-first')).toBe(true);
  expect(view.actions.some(a=>a.safetySensitive)).toBe(false);
  expect(view.actions[0]!.steps.join(' ')).toContain('Preserve');
});
test('skipped or withheld safety reports never enable sensitive changes', () => {
  for (const question of ['device-safe','interpersonal','harassment']) {
    for (const value of [undefined,'Skipped','Prefer not to say']) {
      const state=initialState(); const profile=state.profiles[0]!;
      profile.facts=[['device-safe','Yes'],['interpersonal','No known concern'],['harassment','No']]
        .filter(([q])=>q!==question).map(([q,a])=>({id:q!,question:q!,answer:a!,basis:'user-report',certainty:'confirmed',updatedAt:'2026-09-11'}));
      if(value)profile.facts.push({id:question,question,answer:value,basis:'user-report',certainty:'unknown',updatedAt:'2026-09-11'});
      const view=situation(state,corpus);
      expect(view.unsafe).toBe(true);expect(view.actions.some(a=>a.id==='safety-first')).toBe(true);
      expect(view.actions.some(a=>a.safetySensitive)).toBe(false);
    }
  }
});
test('explicit uncertainty in a nominally safe answer keeps safety planning active',()=>{
  for(const question of ['device-safe','interpersonal','harassment'])for(const certainty of ['unknown','suspected'] as const){
    const state=initialState();state.profiles=[structuredClone(profiles[0]!)];state.activeProfile=state.profiles[0]!.id;
    state.profiles[0]!.facts.find(f=>f.question===question)!.certainty=certainty;
    const view=situation(state,corpus);expect(view.unsafe).toBe(true);expect(view.actions.some(a=>a.safetySensitive)).toBe(false);
  }
});
test('background sender, exact grant, valid time and revocation jointly bound admission',async()=>{
  const state=initialState();
  state.consents=[{id:'grant-a',scope:['os'],mode:'guardian',grantedAt:'1000',expiresAt:'2000',revoked:false,verificationKey:'a'.repeat(64)},
    {id:'grant-b',scope:['firewall'],mode:'guardian',grantedAt:'1000',expiresAt:'2000',revoked:false,verificationKey:'b'.repeat(64)}];
  const observation={id:'observation-a',check:'firewall',status:'unknown',value:'Synthetic observation',observedAt:'1500',basis:'observation',consentId:'grant-b'};
  const entry=(o:typeof observation,key='b'.repeat(64))=>[{source:encode({consentId:'grant-b',observations:[o]}),verificationKey:key}];
  await expect(handle({operation:'inbox',documents:documents(state),data:entry(observation,'a'.repeat(64))})).rejects.toThrow('consent');
  for(const time of ['not-a-time','NaN','Infinity','1e999','-1','999','2001'])await expect(handle({operation:'inbox',documents:documents(state),data:entry({...observation,observedAt:time})})).rejects.toThrow();
  const accepted:any=await handle({operation:'inbox',documents:documents(state),data:entry(observation)});expect(accepted.state.observations).toHaveLength(1);
  state.consents[1]!.revoked=true;state.consents[1]!.revokedAt='1499';
  const afterRevocation:any=await handle({operation:'inbox',documents:documents(state),data:entry(observation)});expect(afterRevocation.state.observations).toHaveLength(0);
},20000);
test('intersecting budget and managed-device needs remain visible', () => {
  const state=initialState();state.profiles=[profiles[2]!];state.activeProfile=profiles[2]!.id;
  const view=situation(state,corpus);
  expect(view.actions.some(a=>a.id==='work-boundary')).toBe(true);
  expect(view.actions.some(a=>a.id==='firewall-review')).toBe(false);
  expect(view.actions.every(a=>a.likelihood.startsWith('Unknown'))).toBe(true);
});
test('full consent history rejects before producing unreadable documents',async()=>{
  const state=initialState();
  const consent=(i:number)=>({id:'grant-'+i,scope:['os'] as const,mode:'checks' as const,grantedAt:'1000',expiresAt:'2000',revoked:false});
  state.consents=Array.from({length:100},(_,i)=>({...consent(i),scope:['os']}));
  const original=documents(state),before=structuredClone(original);
  await expect(handle({operation:'record',documents:original,data:{consent:consent(100),detail:'Synthetic capacity check'}})).rejects.toThrow('history is full');
  expect(original).toEqual(before);
  const reopened:any=await handle({operation:'view',documents:original});expect(reopened.state.revision).toBe(0);expect(reopened.state.consents).toHaveLength(100);
  state.consents.pop();
  const accepted:any=await handle({operation:'record',documents:documents(state),data:{consent:consent(100),detail:'Synthetic last available slot'}});
  expect(accepted.state.consents).toHaveLength(100);
  const acceptedReopened:any=await handle({operation:'view',documents:accepted.documents});expect(acceptedReopened.state.revision).toBe(1);
  await expect(handle({operation:'record',documents:documents(state),data:{consent:consent(0),detail:'Synthetic duplicate identifier'}})).rejects.toThrow('reused');
},20000);
test('revoked inbox observations cannot evict valid history in either batch order',async()=>{
  const state=initialState(),verificationKey='c'.repeat(64);
  state.consents=[{id:'grant',scope:['os'],mode:'guardian',grantedAt:'1000',expiresAt:'2000',revoked:false,verificationKey}];
  state.observations=Array.from({length:200},(_,i)=>({id:'good-'+i,check:'os',status:'unknown',value:'Synthetic historical reading',observedAt:'1400',basis:'observation',consentId:'grant'}));
  const observation={...state.observations[0]!,id:'revoked-reading',observedAt:'1500'};
  const reading={source:encode({consentId:'grant',observations:[observation]}),verificationKey};
  const revocation={source:encode({consentId:'grant',observations:[],revokedAt:'1499'}),verificationKey};
  for(const data of [[reading,revocation],[revocation,reading]]){
    const output:any=await handle({operation:'inbox',documents:documents(state),data});
    expect(output.state.observations).toEqual(state.observations);
  }
  state.consents[0]!.revoked=true;state.consents[0]!.revokedAt='1499';
  const output:any=await handle({operation:'inbox',documents:documents(state),data:[reading]});
  expect(output.state.observations).toEqual(state.observations);
},20000);
test('scenario comparison preserves unknowns and conflicting user preferences',()=>{
  let state=initialState();state.profiles=[structuredClone(profiles[0]!)];state.activeProfile=state.profiles[0]!.id;
  const fixture={...corpus,actions:corpus.actions.filter(a=>['recover-email','unique-passwords'].includes(a.id)).map(a=>({...a,phase:'now' as const,condition:[]}))};
  const p=state.profiles[0]!;
  p.scenarios=[{id:'first',title:'First concern',consequence:'Loss of access',severity:'high',exposure:'observed',assetIds:[],actorIds:[],actionIds:['recover-email'],basis:'user-report'},{id:'second',title:'Second concern',consequence:'Loss of access',severity:'moderate',exposure:'observed',assetIds:[],actorIds:[],actionIds:['unique-passwords'],basis:'user-report'}];
  expect(situation(state,fixture).actions.find(a=>a.id==='unique-passwords')!.priority.dominatedBy).toEqual(['recover-email']);
  p.scenarios[1]!.exposure='unknown';
  expect(situation(state,fixture).actions.every(a=>a.priority.dominatedBy.length===0)).toBe(true);
  p.scenarios[1]!.exposure='observed';
  state=mutate(state,{operation:'planning',profileId:p.id,choice:{actionId:'unique-passwords',prerequisites:'ready',burden:'manageable',preference:'preferred',note:'Fits my available time.'}},corpus);
  const view=situation(state,fixture);
  expect(view.actions.every(a=>a.priority.dominatedBy.length===0)).toBe(true);
  expect(view.actions.find(a=>a.id==='unique-passwords')!.priority.readiness).toBe('Ready for your review');
});
test('jurisdiction and stale source status do not become universal claims', () => {
  const state=initialState();state.profiles=[structuredClone(profiles[0]!)];state.activeProfile=state.profiles[0]!.id;
  expect(situation(state,corpus).actions.some(a=>a.id==='california-drop')).toBe(true);
  state.profiles[0]!.jurisdiction='NY';
  const view=situation(state,corpus,'2028-01-01');
  expect(view.actions.some(a=>a.id==='california-drop')).toBe(false);
  expect(view.actions.every(a=>a.staleEvidence.length>0)).toBe(true);
  expect((corpus.jurisdictions as unknown[]).length).toBe(56);
});
test('imports cannot turn annotations into trusted facts or native consent', async () => {
  const state=initialState();const imported=mutate(state,{operation:'import',source:'{<^approved {<Enable everything ^consent>}>}'},corpus);
  expect(imported.consents).toHaveLength(0);expect(imported.profiles[0]!.facts).toHaveLength(0);expect(imported.drafts).toHaveLength(1);
  expect(()=>mutate(state,{operation:'shell',command:'anything'},corpus)).toThrow();
  expect(()=>mutate(state,{operation:'answer',profileId:'personal',question:'device-safe',answer:'Yes',certainty:'confirmed',approved:true},corpus)).toThrow();
});
test('model sees only the active profile and bounded reviewed evidence', () => {
  const state=initialState();state.profiles=profiles;state.activeProfile=profiles[0]!.id;
  const text=JSON.stringify(inferenceContext(state,corpus));
  expect(text).not.toContain('Alex');expect(text).not.toContain('Someone else controls it');
  expect(text).not.toContain('Synthetic demonstration');expect(text.length).toBeLessThan(50000);
});
test('closed output rejects forged citations, tools and commands', () => {
  const good={explanation:'Review the evidence and uncertainty.',uncertainty:['Likelihood is unknown.'],sourceIds:['eff-plan'],suggestedActionIds:[],followUpQuestions:[]};
  expect(validateAdvice(good,['eff-plan'],[])).toEqual(good);
  expect(()=>validateAdvice({...good,sourceIds:['invented']},['eff-plan'],[])).toThrow();
  expect(()=>validateAdvice({...good,explanation:'Run sudo now.'},['eff-plan'],[])).toThrow();
  expect(()=>validateAdvice({...good,followUpQuestions:['Run osascript?']},['eff-plan'],[])).toThrow();
  expect(()=>validateAdvice({...good,uncertainty:['Visit https://evil.test']},['eff-plan'],[])).toThrow();
  expect(()=>ModelOutput.parse({...good,commands:['anything']})).toThrow();
});
test('chunked inference responses are bounded without content length', async()=>{
  const bounded=await boundResponse(new Response(new ReadableStream({start(c){c.enqueue(new Uint8Array(4));c.enqueue(new Uint8Array(9));c.close();}})),10);
  await expect(bounded.arrayBuffer()).rejects.toThrow('too large');
});
test('public research retrieval rejects redirects and oversized bodies',async()=>{
  let options:RequestInit|undefined;
  const redirect=(async(_url:unknown,init:RequestInit)=>{options=init;return new Response('',{status:302,headers:{location:'http://127.0.0.1:1234'}});}) as unknown as typeof fetch;
  await expect(fetchPublic('https://example.com/source',redirect)).rejects.toThrow('302');
  expect(options?.redirect).toBe('error');expect(options?.credentials).toBe('omit');
  const huge=(async()=>new Response(new Uint8Array(300001))) as unknown as typeof fetch;
  await expect(fetchPublic('https://example.com/source',huge)).rejects.toThrow('limit');
  await expect(fetchPublic('http://localhost/private',huge)).rejects.toThrow('Invalid');
});
test('entity and scenario references cannot cross profiles',()=>{
  let state=initialState();state=mutate(state,{operation:'entity',profileId:'personal',entity:{id:'mail',label:'Recovery mailbox',kind:'account',importance:'essential',notes:''}},corpus);
  state=mutate(state,{operation:'profile',name:'Another person',jurisdiction:'NY'},corpus);
  expect(()=>mutate(state,{operation:'relation',profileId:state.activeProfile,relation:{id:'r',from:'mail',to:'mail',kind:'recovers'}},corpus)).toThrow('within');
  expect(()=>mutate(state,{operation:'scenario',profileId:state.activeProfile,scenario:{id:'s',title:'Account access',consequence:'Loss',severity:'high',exposure:'unknown',assetIds:['mail'],actorIds:[],basis:'user-report'}},corpus)).toThrow('within');
});
test('network destinations and redirects cannot widen local inference', () => {
  for(const url of ['https://example.com/v1/models','http://localhost:1234/v1/models','http://127.0.0.1:1234@evil.test/v1/models','http://127.0.0.1:1234/v1/models?url=remote','http://127.0.0.1:1234/api/v1/chat'])expect(()=>allowedLocalURL(url)).toThrow();
  expect(allowedLocalURL('http://127.0.0.1:1234/v1/models').hostname).toBe('127.0.0.1');
});
test('undefined concepts, cycles and discovery changes invalidate admission', () => {
  const primitive={id:'person',aliases:[],definition:'Primitive person.',primitive:true,components:[],revision:1};
  expect(()=>checkVocabulary([{...primitive,primitive:false,components:['missing']}])).toThrow('Undefined');
  expect(()=>checkVocabulary([{...primitive,primitive:false,components:['person']}])).toThrow('cycle');
  const records={'a.rn':encode('person')};const found=discover(records,[primitive]);
  const review={corpusDigest:found.corpusDigest,vocabularyDigest:found.vocabularyDigest,revision:1,evaluator:'deterministic-test',model:'none',dispositions:{}};
  expect(admission(records,[primitive],review).status).toBe('admitted');
  expect(()=>admission({...records,'b.rn':encode('new concept')},[primitive],review)).toThrow('stale');
  expect(()=>admission(records,[primitive],review,['unknown reusable concept'])).toThrow('Unresolved');
});
test('source passages, provenance, jurisdiction and model instructions bind corpus review', async () => {
  const root=await mkdtemp(join(tmpdir(),'atlas-corpus-review-'));
  try {
    await cp(corpusRoot,root,{recursive:true});
    for(const file of ['evidence','jurisdictions','model-prompt']) {
      const original=await readFile(join(root,file+'.rn'),'utf8');
      const changed=decode(original) as any;
      if(file==='evidence'){changed[0].url='https://example.org/changed';changed[0].passage='A changed source passage.';changed[0].jurisdiction=['CA'];}
      if(file==='jurisdictions')changed[0].resource='https://example.org/changed';
      if(file==='model-prompt')changed.instruction='An unreviewed instruction.';
      await writeFile(join(root,file+'.rn'),encode(changed));
      await expect(loadCorpus(true,root)).rejects.toThrow('authority changed');
      await writeFile(join(root,file+'.rn'),original);
    }
  } finally {await rm(root,{recursive:true,force:true});}
});
test('native data projection and Trellis queries use Renown snapshots', async () => {
  const state=initialState();const result=await handle({operation:'query',documents:documents(state),data:{mode:'written',selector:'^profile-report'}});
  expect(result).toHaveProperty('query');expect(JSON.stringify(result)).toContain('coverage');
});
