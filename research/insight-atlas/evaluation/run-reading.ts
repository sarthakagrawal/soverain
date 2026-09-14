import {readFileSync,writeFileSync,existsSync} from 'node:fs';
import {resolve} from 'node:path';
import {stripDocument,parseDocument,markdownProfile,writtenTags,type DocumentId} from '@soverain/renown-core';
import {atlasRoot,repositoryRoot,parseInsights,digest} from '../atlas.ts';
import {bankPath,type ReaderSet,type Question,personas} from './build-bank.ts';
import {createObserver} from './browser-observer.ts';
import {invokeLuna} from './luna-runner.ts';
import {publicQuestion} from './transfer-cases.ts';
import {grade,finalObject} from './grader.ts';
import {checkReaderInput,checkInvocation} from './invocation-check.ts';
import {beginHeldout} from './scoreboard.ts';
import {checkAnswerForm} from './response-schema.ts';

const state=resolve(repositoryRoot,'fleet/.local/insight-atlas');
function perspectiveTask(persona:string){
  const parsed=parseDocument(readFileSync(resolve(atlasRoot,'evaluation/reader-perspectives.rn'),'utf8'),{documentId:'reader-perspectives.rn' as DocumentId,profile:markdownProfile});
  if(!parsed.ok)throw new Error('invalid perspectives');
  const records=[...parsed.graph.sequences.values()].filter(r=>!parsed.graph.ragIds.has(r.id as never));
  for(const parent of records.filter(r=>writtenTags(parsed.graph,r.id).some(t=>t.name==='reader-perspective'))){
    const fields=Object.fromEntries(records.filter(r=>r.sequence[0]===parent.id).map(r=>[String(writtenTags(parsed.graph,r.id)[0]!.name),r.sequence[1].trim()]));
    if(fields.id===persona)return fields.task!;
  }
  throw new Error('unknown perspective');
}

export function verifyFreeze(version:string){
  const path=resolve(state,'renderer-freezes',version,'freeze.json');
  const freeze=JSON.parse(readFileSync(path,'utf8'));
  const bank=JSON.parse(readFileSync(bankPath,'utf8'));
  if(digest(readFileSync(resolve(atlasRoot,'insights.rn')))!==freeze.documentDigest||digest(JSON.stringify(bank))!==freeze.bankDigest)throw new Error('research or bank changed after freeze');
  for(const record of freeze.records.filter((r:any)=>r.served))if(digest(readFileSync(resolve(freeze.assetRoot,record.path)))!==record.digest)throw new Error('served renderer changed');
  for(const [file,hash] of Object.entries(freeze.evaluator))if(digest(readFileSync(resolve(atlasRoot,file)))!==hash)throw new Error('evaluator changed after freeze: '+file);
  return {freeze,bank:bank as {sets:ReaderSet[];documentDigest:string}};
}

export async function runReading(url:string,version:string,phase:'main'|'heldout',persona:string){
  if(!/^v[1-9]\d*$/.test(version)||!['main','heldout'].includes(phase)||!personas.includes(persona))throw new Error('invalid trial coordinates');
  const {freeze,bank}=verifyFreeze(version);
  const set=bank.sets.find(s=>s.persona===persona)!;
  const questions=set.questions.filter(q=>q.phase===phase);
  const ids=[...new Set([...set.ids,...questions.flatMap(q=>q.derivation.map(d=>d.insight))])].sort();
  const graph=new Map(parseInsights(resolve(atlasRoot,'insights.rn')).map(i=>[i.id,i]));
  const label=`${version}-${phase}-${persona}`;
  const resultPath=resolve(state,label+'.result.json');
  if(existsSync(resultPath)||existsSync(resolve(state,label+'.request.json')))throw new Error('trial coordinates already used');
  const viewport=persona==='narrow-screen-reader'?{width:390,height:844}:{width:1360,height:960};
  const binding=Object.fromEntries(freeze.records.filter((r:any)=>r.served).map((r:any)=>['/'+r.path,r.digest]));
  const observer=await createObserver(url+'#study/'+ids.join(','),persona,viewport,binding);
  const began=Date.now();
  try{
    await observer.page.waitForSelector('article#'+ids[0]);
    const mode=persona==='keyboard-reader'?'reading-accessible':'reading-text';
    const first=await observer.observe('study',mode);
    for(const id of ids){
      if(!first.visible.includes(graph.get(id)!.title)||!first.visible.includes(id))throw new Error('missing rendered insight '+id);
      if(!await observer.page.locator('article#'+id).isVisible())throw new Error('study insight is hidden '+id);
    }
    const images=[{path:first.image,digest:first.imageDigest}];
    for(const [name,id] of [['middle',ids[Math.floor(ids.length/2)]!],['last',ids.at(-1)!]]){
      await observer.page.locator('article#'+id).scrollIntoViewIfNeeded();
      const observation=await observer.observe(name!,mode);
      images.push({path:observation.image,digest:observation.imageDigest});
    }
    const source=stripDocument(readFileSync(resolve(atlasRoot,'evaluation/reader-instructions.rn'),'utf8'),{profile:markdownProfile});
    if(!source.ok)throw new Error('invalid reader instructions');
    const instructions=source.output.replace(/^#!renown\/[^\n]+\n/,'');
    const publicItems=questions.map(publicQuestion);
    if(publicItems.some(q=>Object.keys(q).some(k=>!['id','prompt','options'].includes(k))))throw new Error('private question data projected');
    const prompt=instructions+'\n\n'+JSON.stringify({perspective:perspectiveTask(persona),renderedWebsiteObservation:first.visible,questions:publicItems});
    checkReaderInput(prompt);
    verifyFreeze(version);
    if(phase==='heldout')beginHeldout(version,persona);
    process.stdout.write(JSON.stringify({started:label,questions:questions.length,insights:ids.length,observationCharacters:first.visible.length})+'\n');
    const run=await invokeLuna(prompt,label,images,publicItems.map(q=>q.id));
    if(images.some(i=>digest(readFileSync(i.path))!==i.digest))throw new Error('image changed during reader invocation');
    let answer:Record<string,unknown>={},parseError:string|null=null;
    try{answer=finalObject(run.stdout);}catch(error){parseError=String(error);}
    const score=grade(questions,answer.answers);
    const invocation=checkInvocation(run);
    const responseForm=checkAnswerForm(publicItems.map(q=>q.id),answer);
    const eligible=invocation.eligible&&!parseError&&responseForm.valid&&observer.errors.length===0;
    verifyFreeze(version);
    const result={version,phase,persona,label,questionIds:questions.map(q=>q.id),insightIds:ids,eligible,score,answers:answer.answers,findings:answer.findings,parseError,responseForm,invocation,exitCode:run.exitCode,elapsedMs:Date.now()-began,viewport,mode,rendererDigest:freeze.rendererDigest,documentDigest:freeze.documentDigest,bankDigest:freeze.bankDigest,promptDigest:digest(prompt),observationTrail:observer.trail,outputDigest:digest(run.stdout),boundary:first.receipt.boundary};
    writeFileSync(resultPath,JSON.stringify(result,null,2),{flag:'wx'});
    process.stdout.write(JSON.stringify({finished:label,eligible,correct:score.correct,total:score.total,passes99:eligible&&score.passes99,failed:score.items.filter(i=>!i.correct).map(i=>i.id),findings:result.findings})+'\n');
    return result;
  }finally{await observer.close();}
}

if(import.meta.main){
  const [url,version,phase,persona]=process.argv.slice(2);
  if(!url||!version||!phase||!persona)throw new Error('URL version phase persona required');
  if(persona==='all'){
    let failed=false;
    for(let i=0;i<personas.length;i+=3){
      const outcomes=await Promise.allSettled(personas.slice(i,i+3).map(p=>runReading(url,version,phase as 'main'|'heldout',p)));
      for(const outcome of outcomes){if(outcome.status==='rejected'){failed=true;process.stdout.write(JSON.stringify({error:String(outcome.reason)})+'\n');}else if(!outcome.value.eligible||!outcome.value.score.passes99)failed=true;}
    }
    if(failed)process.exitCode=1;
  }else{
    const result=await runReading(url,version,phase as 'main'|'heldout',persona);
    if(!result.eligible||!result.score.passes99)process.exitCode=1;
  }
}
