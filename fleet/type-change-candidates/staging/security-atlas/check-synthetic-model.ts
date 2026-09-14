import {readFileSync,writeFileSync,realpathSync} from 'node:fs';
import {join} from 'node:path';
import {createHash} from 'node:crypto';
import {createRequire} from 'node:module';
import {encode,decode} from './product/src/renown.ts';
import {loadCorpus} from './product/src/corpus.ts';
import {initialState} from './product/src/engine.ts';
import {Profile,ModelOutput} from './product/src/contracts.ts';
import {inferenceContext,validateAdvice} from './product/src/model.ts';
const root=realpathSync(join(import.meta.dir,'../../../..'));
const {z}=createRequire(new URL('./product/package.json',import.meta.url))('zod');
const destination=realpathSync(join(root,'fleet/.local/security-atlas/model-check'));
const corpus=await loadCorpus();
const profiles=(decode(readFileSync(join(import.meta.dir,'product/demo/profiles.rn'),'utf8')) as unknown[]).map(p=>Profile.parse(p));
for(const profile of profiles){
  const state=initialState();state.profiles=[profile];state.activeProfile=profile.id;
  const context=inferenceContext(state,corpus),system=JSON.stringify({instructions:corpus.prompt,outputSchema:z.toJSONSchema(ModelOutput)});
  const input={profileId:profile.id,system,context,source:'https://lmstudio.ai/docs/cli/local-models/chat',scope:'Supplemental local CLI test using synthetic demonstration records. This does not qualify the authenticated HTTP connection or private inference.'};
  writeFileSync(join(destination,profile.id+'-input.rn'),encode(input,'synthetic-evaluation'));
  const started=Date.now();let timedOut=false;
  const child=Bun.spawn(['/Users/atlantic-01/.lmstudio/bin/lms','chat','security-atlas-qwen','--dont-fetch-catalog','--stats','--system-prompt',system,'--prompt',JSON.stringify(context)],{stdin:'ignore',stdout:'pipe',stderr:'pipe',env:{...process.env,NO_COLOR:'1'}});
  const timer=setTimeout(()=>{timedOut=true;child.kill('SIGINT');},180000);
  const [stdout,stderr,code]=await Promise.all([new Response(child.stdout).text(),new Response(child.stderr).text(),child.exited]);clearTimeout(timer);
  let output:unknown=null,validation='No closed output could be parsed.';
  const plain=stdout.replace(/\u001b\[[0-9;]*m/g,'');
  const first=plain.indexOf('{'),last=plain.lastIndexOf('}');
  try{output=validateAdvice(JSON.parse(plain.slice(first,last+1)),context.evidence.map(e=>e.id),context.actions.map(a=>a.id));validation='Closed schema and allowed source/action identifiers passed. Advice quality remains unreviewed.';}catch(error){validation=error instanceof Error?error.message:'Validation failed.';}
  const result={profileId:profile.id,at:new Date().toISOString(),elapsedMs:Date.now()-started,exitCode:code,timedOut,stdout,stderr,output,validation,inputDigest:createHash('sha256').update(JSON.stringify(input)).digest('hex'),scope:input.scope};
  writeFileSync(join(destination,profile.id+'-output.rn'),encode(result,'synthetic-evaluation'));
  console.log(JSON.stringify({profileId:profile.id,exitCode:code,timedOut,elapsedMs:result.elapsedMs,validation}));
  if(timedOut||code!==0)break;
}
