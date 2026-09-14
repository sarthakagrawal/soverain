import {readFileSync,writeFileSync,mkdirSync,realpathSync,existsSync} from 'node:fs';
import {resolve,dirname,basename} from 'node:path';
import {repositoryRoot,digest} from '../atlas.ts';
import {stripDocument,markdownProfile} from '@soverain/renown-core';
import {captureProcess,captureSchema} from './subprocess-capture.ts';
import {checkInvocation} from './invocation-check.ts';
import {answerSchemaText} from './response-schema.ts';

const state=resolve(repositoryRoot,'fleet/.local/insight-atlas');
const disabled=['shell_tool','unified_exec','view_image','apps','plugins','browser_use','browser_use_external','browser_use_full_cdp_access','computer_use','in_app_browser','code_mode_host','code_mode','code_mode_only','multi_agent','hooks','skill_search','workspace_dependencies','image_generation','goals','sleep_tool','memories','request_permissions_tool','tool_suggest'];
export interface AdmittedImage {path:string;digest:string;}
export interface ResponseSchemaRecord {path:string;digest:string;}
export function readerRuntime(label:string){
  return {schema:captureSchema,engine:'bun',version:Bun.version,limits:{wallTimeoutMs:/-navigation-.*-turn-\d+$/.test(label)?600_000:1_800_000,termGraceMs:2_000,killGraceMs:2_000,pollMs:50,maxBytesPerStream:33_554_432}};
}
export function readerArgs(images:AdmittedImage[],responseSchema?:ResponseSchemaRecord){
  const args=['exec','--ephemeral','--ignore-user-config','--skip-git-repo-check','--sandbox','read-only','-C','/private/tmp','-m','gpt-5.6-luna','-c','model_reasoning_effort="max"','-c',`log_dir=${JSON.stringify(state+'/codex-logs')}`,'-c',`sqlite_home=${JSON.stringify(state+'/codex-state')}`,'-c','tools.view_image=false','-c','features.skip_host_skill_discovery=true','-c','project_doc_max_bytes=0','-c','web_search="disabled"'];
  for(const feature of disabled)args.push('-c',`features.${feature}=false`);
  for(const image of images)args.push('--image',image.path);
  if(responseSchema)args.push('--output-schema',responseSchema.path);
  args.push('--json','-');
  return args;
}
export async function invokeLuna(prompt:string,label:string,images:AdmittedImage[]=[],questionIds?:readonly string[]){
  if(!/^[a-z0-9-]+$/.test(label))throw new Error('invalid run label');
  if(existsSync(resolve(state,label+'.jsonl'))||existsSync(resolve(state,label+'.request.json')))throw new Error('run label already used');
  for(const image of images){
    const actual=realpathSync(image.path);
    if(!actual.startsWith(state+'/observations/'))throw new Error('image outside observation root');
    if(actual!==image.path||!actual.endsWith('.png')||digest(readFileSync(actual))!==image.digest)throw new Error('admitted image identity changed');
  }
  if(realpathSync(state)!==state)throw new Error('reader state path is not canonical');
  const schemaText=questionIds?answerSchemaText(questionIds):null;
  const responseSchema=schemaText===null?null:{path:resolve(state,label+'.response-schema.json'),digest:digest(schemaText)};
  if(responseSchema)writeFileSync(responseSchema.path,schemaText!,{flag:'wx',mode:0o400});
  const args=readerArgs(images,responseSchema??undefined);
  const runtime=readerRuntime(label);
  const request=JSON.stringify({model:'gpt-5.6-luna',reasoningEffort:'max',args,runtime,responseSchema,promptDigest:digest(prompt),promptUtf8Base64:Buffer.from(prompt).toString('base64'),images,startedAt:new Date().toISOString()},null,2);
  writeFileSync(resolve(state,label+'.request.json'),request,{flag:'wx'});
  const run=await captureProcess({cmd:['codex',...args],cwd:repositoryRoot,prefix:resolve(state,label),stdin:Buffer.from(prompt),limits:runtime.limits});
  writeFileSync(resolve(state,label+'.status.json'),JSON.stringify({label,exitCode:run.exitCode,requestDigest:digest(request),outputDigest:digest(run.stdoutBytes),stderrDigest:digest(run.stderrBytes),closedAt:run.lifecycle.endedAt,lifecycle:run.lifecycle},null,2),{flag:'wx',mode:0o400});
  if(responseSchema&&digest(readFileSync(responseSchema.path))!==responseSchema.digest)throw new Error('response schema changed during invocation');
  return run;
}

if(import.meta.main){
  const promptPath=process.argv[2],label=process.argv[3];
  if(!promptPath||!label)throw new Error('prompt path and label required');
  const authored=readFileSync(promptPath,'utf8');
  const stripped=stripDocument(authored,{profile:markdownProfile});
  if(!stripped.ok)throw new Error(JSON.stringify(stripped));
  const images=process.argv.slice(4).map(path=>{
    const actual=realpathSync(path);
    const receipt=JSON.parse(readFileSync(resolve(dirname(actual),'receipt.json'),'utf8'));
    const imageDigest=receipt.observationDigests?.[basename(actual)];
    if(typeof imageDigest!=='string')throw new Error('image admission receipt missing');
    return {path:actual,digest:imageDigest};
  });
  const result=await invokeLuna(stripped.output.replace(/^#!renown\/[^\n]+\n/,''),label,images);
  process.stdout.write(JSON.stringify({exitCode:result.exitCode,label})+'\n');
  for(const line of result.stdout.split('\n')){
    try{const event=JSON.parse(line); if(event.item?.type==='agent_message'||event.type==='error')process.stdout.write(JSON.stringify(event)+'\n');}catch{}
  }
  process.exitCode=checkInvocation(result).eligible?0:1;
}
