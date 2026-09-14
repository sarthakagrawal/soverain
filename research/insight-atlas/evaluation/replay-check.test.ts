import {test,expect} from 'bun:test';
import {existsSync,mkdirSync,readFileSync,writeFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {randomUUID} from 'node:crypto';
import {repositoryRoot,digest} from '../atlas.ts';
import {readerArgs,readerRuntime} from './luna-runner.ts';
import {captureProcess} from './subprocess-capture.ts';
import {replayInvocation} from './replay-check.ts';
import type {Question} from './build-bank.ts';
import {answerSchemaText} from './response-schema.ts';

const canaryPath=resolve(repositoryRoot,'fleet/.local/insight-atlas/private-canary.rn');
const replayReason='{<Insight Atlas replay checks skipped because the private negative-control canary is absent; create fleet/.local/insight-atlas/private-canary.rn through the evaluation setup and rerun. ^skip ^reason ^private-canary>}';
const replayTest=existsSync(canaryPath)?test:test.skip;
if(!existsSync(canaryPath))console.log(replayReason);

for(const schemaValid of [true,false])replayTest('replay binds raw native capture and rejects changed questions, observations, lifecycle, exits and form: '+schemaValid,async()=>{
  const state=resolve(repositoryRoot,'fleet/.local/insight-atlas'),label='replay-unit-'+randomUUID(),persona='replay-unit';
  const directory=resolve(state,'observations',persona,label);mkdirSync(directory,{recursive:true});
  const visible='unit rendered observation',image=Buffer.from('unit image fixture'),imagePath=resolve(directory,'viewport.png');
  writeFileSync(imagePath,image,{flag:'wx'});writeFileSync(resolve(directory,'visible.txt'),visible,{flag:'wx'});
  const binding={'/index.html':'unit-asset-digest'};
  const receipt={observationDigests:{'viewport.png':digest(image),'visible.txt':digest(visible)},assetBinding:binding,loadedAssets:binding,errors:[]};
  writeFileSync(resolve(directory,'receipt.json'),JSON.stringify(receipt),{flag:'wx'});
  const question:Question={id:'unit-question',persona,phase:'main',category:'boundary',prompt:'unit prompt',options:{A:'unit option'},expected:'A',derivation:[]};
  const payload={renderedWebsiteObservation:visible,questions:[{id:question.id,prompt:question.prompt,options:question.options}]};
  const images=[{path:imagePath,digest:digest(image)}];
  const schemaText=answerSchemaText([question.id]);
  const responseSchema={path:resolve(state,label+'.response-schema.json'),digest:digest(schemaText)};
  writeFileSync(responseSchema.path,schemaText,{flag:'wx'});
  const response=schemaValid?{answers:{'unit-question':'A'},findings:[]}:{answers:{'unit-question':'A'}};
  const stdout=JSON.stringify({type:'item.completed',item:{type:'agent_message',text:JSON.stringify(response)}})+'\n'+JSON.stringify({type:'turn.completed'})+'\n';
  const runtime=readerRuntime(label);
  const run=await captureProcess({cmd:[process.execPath,'-e','process.stdout.write(await new Response(Bun.stdin.stream()).text())'],cwd:state,prefix:resolve(state,label),stdin:Buffer.from(stdout),limits:runtime.limits});
  function save(input:unknown,exitCode=0,lifecycle=run.lifecycle){
    const prompt='unit instructions\n\n'+JSON.stringify(input);
    const request=JSON.stringify({model:'gpt-5.6-luna',reasoningEffort:'max',args:readerArgs(images,responseSchema),runtime,responseSchema,promptDigest:digest(prompt),promptUtf8Base64:Buffer.from(prompt).toString('base64'),images,startedAt:new Date().toISOString()});
    writeFileSync(resolve(state,label+'.request.json'),request);
    writeFileSync(resolve(state,label+'.status.json'),JSON.stringify({label,exitCode,requestDigest:digest(request),outputDigest:digest(stdout),stderrDigest:digest(''),closedAt:lifecycle.endedAt,lifecycle}));
  }
  const freeze={bunVersion:Bun.version,records:[{path:'index.html',digest:binding['/index.html'],served:true}]};
  save(payload);
  if(!schemaValid){expect(()=>replayInvocation(label,[question],freeze,persona)).toThrow('reader response violates bound public answer form');return;}
  expect(replayInvocation(label,[question],freeze,persona).response.answers).toEqual({'unit-question':'A'});
  save({...payload,questions:[{...payload.questions[0],prompt:'different prompt'}]});expect(()=>replayInvocation(label,[question],freeze,persona)).toThrow('public questions differ');
  save({...payload,renderedWebsiteObservation:'unadmitted text'});expect(()=>replayInvocation(label,[question],freeze,persona)).toThrow('prompt presentation differs');
  save(payload,1);expect(()=>replayInvocation(label,[question],freeze,persona)).toThrow('reader invocation ineligible');
  const tainted=structuredClone(run.lifecycle);tainted.interventions.push({reason:'wall-timeout',at:new Date().toISOString(),elapsedMs:runtime.limits.wallTimeoutMs});
  save(payload,0,tainted);expect(()=>replayInvocation(label,[question],freeze,persona)).toThrow('reader invocation ineligible');
  const forged=structuredClone(run.lifecycle);forged.exit!.observedAt=new Date(0).toISOString();
  save(payload,0,forged);expect(()=>replayInvocation(label,[question],freeze,persona)).toThrow('lifecycle summary differs');
  save(payload);expect(()=>replayInvocation(label,[question],{...freeze,bunVersion:'wrong'},persona)).toThrow('subprocess runtime attribution mismatch');
  save(payload);writeFileSync(responseSchema.path,answerSchemaText(['different-question']));expect(()=>replayInvocation(label,[question],freeze,persona)).toThrow('public response schema differs');
  writeFileSync(responseSchema.path,schemaText);
  save(payload);writeFileSync(resolve(directory,'receipt.json'),JSON.stringify({...receipt,assetBinding:{'/index.html':'wrong'}}));expect(()=>replayInvocation(label,[question],freeze,persona)).toThrow('observation asset attribution mismatch');
});
