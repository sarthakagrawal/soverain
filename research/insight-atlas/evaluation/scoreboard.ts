import {readFileSync,writeFileSync,existsSync,mkdirSync} from 'node:fs';
import {resolve} from 'node:path';
import {repositoryRoot,atlasRoot,digest} from '../atlas.ts';
import {bankPath,personas,type Question,type ReaderSet} from './build-bank.ts';
import {grade,finalObject} from './grader.ts';
import {readRecords} from './record-reader.ts';
import {replayInvocation} from './replay-check.ts';

const state=resolve(repositoryRoot,'fleet/.local/insight-atlas');
function exactSet(a:string[],b:string[]){return a.length===b.length&&new Set(a).size===a.length&&[...a].sort().join('\n')===[...b].sort().join('\n');}
export function assessVersion(version:string){
  if(!/^v[1-9]\d*$/.test(version))throw new Error('invalid renderer version');
  const freeze=JSON.parse(readFileSync(resolve(state,'renderer-freezes',version,'freeze.json'),'utf8'));
  const bank=JSON.parse(readFileSync(bankPath,'utf8')) as {sets:ReaderSet[]};
  if(digest(JSON.stringify(bank))!==freeze.bankDigest)throw new Error('bank differs from frozen bank');
  for(const [file,hash] of Object.entries(freeze.evaluator))if(digest(readFileSync(resolve(atlasRoot,file)))!==hash)throw new Error('assessment evaluator differs from frozen version: '+file);
  if(digest(readFileSync(resolve(atlasRoot,'insights.rn')))!==freeze.documentDigest)throw new Error('document differs from frozen version');
  const tasks=readRecords(resolve(atlasRoot,'evaluation/navigation-tasks.rn'),'navigation-task');
  const cells:any[]=[],navigation:any[]=[];
  function bound(result:any){
    return result.version===version&&result.bankDigest===freeze.bankDigest&&result.rendererDigest===freeze.rendererDigest&&result.documentDigest===freeze.documentDigest;
  }
  function exposureVerified(persona:string,startedAt:string){
    const root=resolve(state,'heldout-exposures',freeze.bankDigest);
    const cohort=JSON.parse(readFileSync(resolve(root,'cohort.json'),'utf8'));
    const entry=JSON.parse(readFileSync(resolve(root,persona+'.json'),'utf8'));
    const began=Date.parse(startedAt),first=Date.parse(cohort.firstExposedAt),exposed=Date.parse(entry.exposedAt);
    return cohort.version===version&&cohort.bankDigest===freeze.bankDigest&&entry.version===version&&entry.persona===persona&&Number.isFinite(began)&&Number.isFinite(first)&&Number.isFinite(exposed)&&first<=exposed&&exposed<=began;
  }
  for(const persona of personas){
    const set=bank.sets.find(s=>s.persona===persona)!;
    for(const phase of ['main','heldout'] as const){
      const questions=set.questions.filter(q=>q.phase===phase),label=`${version}-${phase}-${persona}`,path=resolve(state,label+'.result.json');
      if(!existsSync(path)){cells.push({persona,phase,complete:false,passes:false,correct:0,total:questions.length});continue;}
      try{
        const result=JSON.parse(readFileSync(path,'utf8')),replay=replayInvocation(label,questions,freeze,persona);
        const score=grade(questions,replay.response.answers);
        const eligible=bound(result)&&result.eligible&&result.persona===persona&&result.phase===phase&&exactSet(result.questionIds,questions.map(q=>q.id))&&replay.status.outputDigest===result.outputDigest&&replay.status.exitCode===result.exitCode&&replay.request.promptDigest===result.promptDigest&&(phase!=='heldout'||exposureVerified(persona,replay.request.startedAt));
        cells.push({persona,phase,complete:true,eligible,passes:eligible&&score.passes99,correct:score.correct,total:score.total,categories:score.categories,failed:score.items.filter(i=>!i.correct).map(i=>i.id),extra:score.extra});
      }catch(error){cells.push({persona,phase,complete:true,eligible:false,passes:false,correct:0,total:questions.length,error:String(error)});}
    }
    const label=`${version}-navigation-${persona}`,path=resolve(state,label+'.result.json');
    if(!existsSync(path)){navigation.push({persona,complete:false,passes:false});continue;}
    try{
      const result=JSON.parse(readFileSync(path,'utf8'));
      const target=tasks.find(t=>t.persona?.[0]===persona)?.target?.[0];
      if(!target||result.target!==target||result.persona!==persona||result.phase!=='navigation')throw new Error('navigation task does not match frozen assignment');
      const all=bank.sets.flatMap(s=>s.questions);
      const questions:Question[]=['facets','boundary','evidence'].map(category=>({...all.find(q=>q.category===category&&q.derivation[0]?.insight===target)!,id:'nav-'+category,persona}));
      const replays=result.history.map((turn:any,i:number)=>{
        if(turn.turn!==i+1)throw new Error('non-contiguous navigation history');
        const replay=replayInvocation(label+'-turn-'+turn.turn,questions,freeze,persona,target);
        if(replay.status.outputDigest!==turn.outputDigest||replay.status.exitCode!==turn.exitCode||JSON.stringify(replay.response)!==JSON.stringify(turn.response)||JSON.stringify(replay.payload.history)!==JSON.stringify(result.history.slice(0,i)))throw new Error('navigation replay differs from recorded history');
        return replay;
      });
      const score=grade(questions,replays.at(-1).response.answers);
      const observations=replays.flatMap((r:any)=>r.observations);
      const citation=result.evidenceCaptures?.length>0&&result.evidenceCaptures.every((c:any)=>observations.some((o:any)=>o.image.path===c.image&&o.image.digest===c.digest&&o.receipt.citations.some((known:any)=>known.articleId===target&&JSON.stringify(known)===JSON.stringify(c.citation))));
      const opened=observations.some((o:any)=>new URL(o.receipt.url).hash==='#insight/'+target);
      const eligible=bound(result)&&result.eligible&&citation&&opened&&result.actions>0&&result.observationTrail.filter((t:any)=>t.kind==='action').length===result.actions;
      navigation.push({persona,complete:true,eligible,passes:eligible&&score.passes99&&result.completed,correct:score.correct,total:score.total,turns:result.turns,actions:result.actions,violation:result.violation});
    }catch(error){navigation.push({persona,complete:true,eligible:false,passes:false,error:String(error)});}
  }
  const main=cells.filter(c=>c.phase==='main'),heldout=cells.filter(c=>c.phase==='heldout');
  const total=cells.reduce((n,c)=>n+c.total,0),correct=cells.reduce((n,c)=>n+c.correct,0);
  const readyForHeldout=main.every(c=>c.passes)&&navigation.every(c=>c.passes);
  return {version,documentDigest:freeze.documentDigest,bankDigest:freeze.bankDigest,rendererDigest:freeze.rendererDigest,cells,navigation,readyForHeldout,accepted:readyForHeldout&&heldout.every(c=>c.passes)&&correct*100>=total*99,correct,total,score:correct/total};
}

export function beginHeldout(version:string,persona:string){
  if(!personas.includes(persona))throw new Error('unknown held-out persona');
  const assessment=assessVersion(version);
  if(!assessment.readyForHeldout)throw new Error('all main and navigation perspectives must pass before held-out dispatch');
  const root=resolve(state,'heldout-exposures',assessment.bankDigest);mkdirSync(root,{recursive:true});
  const cohortPath=resolve(root,'cohort.json');
  try{writeFileSync(cohortPath,JSON.stringify({version,bankDigest:assessment.bankDigest,firstExposedAt:new Date().toISOString()}),{flag:'wx'});}catch(error){if(!existsSync(cohortPath))throw error;}
  const cohort=JSON.parse(readFileSync(cohortPath,'utf8'));
  if(cohort.version!==version)throw new Error('held-out bank already exposed to another renderer version; a new unexposed bank is required');
  writeFileSync(resolve(root,persona+'.json'),JSON.stringify({version,persona,exposedAt:new Date().toISOString()}),{flag:'wx'});
}

if(import.meta.main){
  const assessment=assessVersion(process.argv[2]??'v1');
  process.stdout.write(JSON.stringify(assessment,null,2)+'\n');
  if(!assessment.accepted)process.exitCode=1;
}
