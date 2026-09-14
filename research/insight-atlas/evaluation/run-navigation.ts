import {readFileSync,writeFileSync,existsSync} from 'node:fs';
import {resolve} from 'node:path';
import {stripDocument,markdownProfile} from '@soverain/renown-core';
import {atlasRoot,repositoryRoot,digest,parseInsights} from '../atlas.ts';
import {readRecords} from './record-reader.ts';
import {verifyFreeze} from './run-reading.ts';
import {createObserver,type ReaderAction} from './browser-observer.ts';
import {invokeLuna} from './luna-runner.ts';
import {grade,finalObject} from './grader.ts';
import {publicQuestion} from './transfer-cases.ts';
import {personas,type Question} from './build-bank.ts';
import {checkReaderInput,checkInvocation} from './invocation-check.ts';

const state=resolve(repositoryRoot,'fleet/.local/insight-atlas');
export async function runNavigation(url:string,version:string,persona:string){
  const {freeze,bank}=verifyFreeze(version);
  const task=readRecords(resolve(atlasRoot,'evaluation/navigation-tasks.rn'),'navigation-task').find(t=>t.persona?.[0]===persona);
  if(!task)throw new Error('unknown navigation perspective');
  const target=task.target![0]!,start=task.start![0]!;
  const label=`${version}-navigation-${persona}`;
  const resultPath=resolve(state,label+'.result.json');
  if(existsSync(resultPath))throw new Error('navigation trial already recorded');
  const insight=parseInsights(resolve(atlasRoot,'insights.rn')).find(i=>i.id===target)!;
  const all=bank.sets.flatMap(s=>s.questions);
  const questions:Question[]=['facets','boundary','evidence'].map(category=>{
    const q=all.find(q=>q.category===category&&q.derivation[0]?.insight===target)!;
    if(!q)throw new Error('anchor question missing');
    return {...q,id:'nav-'+category,persona};
  });
  const raw=stripDocument(readFileSync(resolve(atlasRoot,'evaluation/reader-instructions.rn'),'utf8'),{profile:markdownProfile});
  if(!raw.ok)throw new Error('invalid instructions');
  const instructions=raw.output.replace(/^#!renown\/[^\n]+\n/,'');
  const viewport=persona==='narrow-screen-reader'?{width:390,height:844}:{width:1360,height:960};
  const binding=Object.fromEntries(freeze.records.filter((r:any)=>r.served).map((r:any)=>['/'+r.path,r.digest]));
  const observer=await createObserver(url+'#'+start,persona,viewport,binding);
  const history:unknown[]=[];
  const observations:Awaited<ReturnType<typeof observer.observe>>[]=[];
  let cardAnchor=-1,answer:Record<string,unknown>|null=null,violation:string|null=null,exitCode:number|null=0,evidenceVisible=false;
  const evidenceCaptures:unknown[]=[],invocations:unknown[]=[];
  const observeEvidence=async(observation:Awaited<ReturnType<typeof observer.observe>>)=>{
    if(new URL(observer.page.url()).hash!=='#insight/'+target)return;
    for(const citation of observation.receipt.citations.filter((c:any)=>c.articleId===target)){
      evidenceVisible=true;evidenceCaptures.push({citation,image:observation.image,digest:observation.imageDigest,turn:observations.length});
    }
  };
  const began=Date.now();
  try{
    for(let turn=0;turn<(persona==='keyboard-reader'?32:22);turn++){
      const observation=await observer.observe('turn-'+String(turn+1),'viewport');
      observations.push(observation);
      if(cardAnchor<0&&new URL(observer.page.url()).hash==='#insight/'+target)cardAnchor=turn;
      await observeEvidence(observation);
      const selected=[...new Set([0,...(cardAnchor>=0?[cardAnchor]:[]),...observations.map((_,i)=>i).slice(-4)])];
      const images=selected.map(i=>({path:observations[i]!.image,digest:observations[i]!.imageDigest}));
      const prompt=instructions+'\n\n'+JSON.stringify({mode:'interactive-navigation',task:task.task![0],target:{id:target,title:insight.title},questions:questions.map(publicQuestion),history,latestViewportObservation:observation.visible,imageTurns:selected.map(i=>i+1),turn:turn+1});
      checkReaderInput(prompt);
      verifyFreeze(version);
      const run=await invokeLuna(prompt,label+'-turn-'+String(turn+1),images);
      if(images.some(i=>digest(readFileSync(i.path))!==i.digest)){violation='image changed during reader invocation';break;}
      exitCode=run.exitCode;
      const invocation=checkInvocation(run);invocations.push(invocation);
      if(!invocation.eligible){violation=invocation.violations.join('; ');break;}
      let response:Record<string,unknown>;
      try{response=finalObject(run.stdout);}catch(error){violation=String(error);break;}
      history.push({turn:turn+1,response,exitCode:run.exitCode,outputDigest:digest(run.stdout),url:observer.page.url()});
      if(response.answers){answer=response;break;}
      if(!response.action){violation='neither an action nor answers were returned';break;}
      try{await observer.act(response.action as ReaderAction);}catch(error){violation=String(error);break;}
    }
    if(!answer&&!violation)violation='turn budget exhausted';
    const opened=cardAnchor>=0;
    const score=grade(questions,answer?.answers);
    const actions=observer.trail.filter((r:any)=>r.kind==='action');
    const eligible=!violation&&exitCode===0&&observer.errors.length===0&&actions.length>0;
    const completed=eligible&&opened&&evidenceVisible&&score.passes99;
    verifyFreeze(version);
    const result={version,phase:'navigation',persona,label,target,eligible,completed,opened,evidenceVisible,evidenceCaptures,score,answers:answer?.answers,invocations,violation,findings:answer?.findings??[],turns:history.length,actions:actions.length,elapsedMs:Date.now()-began,viewport,rendererDigest:freeze.rendererDigest,documentDigest:freeze.documentDigest,bankDigest:freeze.bankDigest,history,observationTrail:observer.trail,boundary:observations[0]?.receipt.boundary};
    writeFileSync(resultPath,JSON.stringify(result,null,2),{flag:'wx'});
    process.stdout.write(JSON.stringify({label,eligible,completed,opened,evidenceVisible,correct:score.correct,total:score.total,turns:history.length,violation,findings:result.findings})+'\n');
    return result;
  }finally{await observer.close();}
}

if(import.meta.main){
  const [url,version,persona]=process.argv.slice(2);
  if(!url||!version||!persona)throw new Error('URL version persona required');
  if(persona==='all'){
    let failed=false;
    for(let i=0;i<personas.length;i+=3){
      const outcomes=await Promise.allSettled(personas.slice(i,i+3).map(p=>runNavigation(url,version,p)));
      for(const result of outcomes){if(result.status==='rejected'){failed=true;process.stdout.write(JSON.stringify({error:String(result.reason)})+'\n');}else if(!result.value.completed)failed=true;}
    }
    if(failed)process.exitCode=1;
  }else if(!(await runNavigation(url,version,persona)).completed)process.exitCode=1;
}
