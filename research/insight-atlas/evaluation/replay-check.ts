import {readFileSync,realpathSync} from 'node:fs';
import {resolve,dirname} from 'node:path';
import {repositoryRoot,digest} from '../atlas.ts';
import {readerArgs,readerRuntime} from './luna-runner.ts';
import {strictUtf8,verifyCaptureEvidence} from './subprocess-capture.ts';
import {checkInvocation,checkReaderInput} from './invocation-check.ts';
import {finalObject} from './grader.ts';
import {publicQuestion} from './transfer-cases.ts';
import type {Question} from './build-bank.ts';
import {answerSchemaText,checkAnswerForm} from './response-schema.ts';

const state=resolve(repositoryRoot,'fleet/.local/insight-atlas');
const equal=(a:unknown,b:unknown)=>JSON.stringify(a)===JSON.stringify(b);
export function replayInvocation(label:string,questions:Question[],freeze:any,persona:string,target?:string){
  const bytes=readFileSync(resolve(state,label+'.request.json')),request=JSON.parse(bytes.toString());
  const status=JSON.parse(readFileSync(resolve(state,label+'.status.json'),'utf8'));
  const outputBytes=readFileSync(resolve(state,label+'.jsonl')),stderrBytes=readFileSync(resolve(state,label+'.stderr.log'));
  if(status.label!==label||status.requestDigest!==digest(bytes)||status.outputDigest!==digest(outputBytes)||status.stderrDigest!==digest(stderrBytes))throw new Error('invocation receipt mismatch');
  const stdout=strictUtf8(outputBytes);strictUtf8(stderrBytes);
  if(!checkInvocation({stdout,exitCode:status.exitCode,lifecycle:status.lifecycle}).eligible)throw new Error('reader invocation ineligible');
  verifyCaptureEvidence(status.lifecycle,outputBytes,stderrBytes,readFileSync(resolve(state,label+'.lifecycle.jsonl')));
  if(!equal(request.runtime,readerRuntime(label))||request.runtime.version!==freeze.bunVersion||!equal(status.lifecycle.limits,request.runtime.limits)||!equal(status.lifecycle.runtime,{engine:request.runtime.engine,version:request.runtime.version})||status.closedAt!==status.lifecycle.endedAt)throw new Error('subprocess runtime attribution mismatch');
  const prompt=strictUtf8(Buffer.from(request.promptUtf8Base64,'base64'));
  if(digest(prompt)!==request.promptDigest)throw new Error('prompt identity mismatch');
  checkReaderInput(prompt);
  const payload=JSON.parse(prompt.slice(prompt.lastIndexOf('\n\n')+2));
  if(!equal(payload.questions,questions.map(publicQuestion)))throw new Error('public questions differ from frozen projection');
  if(target){
    if(request.responseSchema!==null)throw new Error('unexpected navigation response schema');
  }else{
    const schemaText=answerSchemaText(questions.map(q=>q.id));
    const path=resolve(state,label+'.response-schema.json');
    if(!equal(request.responseSchema,{path,digest:digest(schemaText)})||realpathSync(path)!==path||readFileSync(path,'utf8')!==schemaText)throw new Error('public response schema differs from frozen questions');
  }
  if(request.model!=='gpt-5.6-luna'||request.reasoningEffort!=='max'||!equal(request.args,readerArgs(request.images,request.responseSchema??undefined)))throw new Error('reader settings mismatch');
  if(target&&payload.target?.id!==target)throw new Error('navigation target mismatch');
  const binding=Object.fromEntries(freeze.records.filter((r:any)=>r.served).map((r:any)=>['/'+r.path,r.digest]));
  if(!Array.isArray(request.images)||!request.images.length)throw new Error('missing rendered images');
  const observations=request.images.map((image:any)=>{
    if(realpathSync(image.path)!==image.path||!image.path.startsWith(resolve(state,'observations',persona)+'/'))throw new Error('observation path mismatch');
    const receipt=JSON.parse(readFileSync(resolve(dirname(image.path),'receipt.json'),'utf8'));
    const visible=readFileSync(resolve(dirname(image.path),'visible.txt'),'utf8');
    if(digest(readFileSync(image.path))!==image.digest||receipt.observationDigests['viewport.png']!==image.digest||digest(visible)!==receipt.observationDigests['visible.txt'])throw new Error('observation bytes differ');
    if(!equal(receipt.assetBinding,binding)||receipt.errors.length||receipt.loadedAssets['/index.html']!==binding['/index.html']||Object.entries(receipt.loadedAssets).some(([path,hash])=>binding[path]!==hash))throw new Error('observation asset attribution mismatch');
    return {receipt,visible,image};
  });
  const latest=target?payload.imageTurns.indexOf(Math.max(...payload.imageTurns)):0;
  if(latest<0||latest>=observations.length)throw new Error('latest observation missing');
  if((target?payload.latestViewportObservation:payload.renderedWebsiteObservation)!==observations[latest].visible)throw new Error('prompt presentation differs from admitted observation');
  const response=finalObject(stdout);
  if(!target&&!checkAnswerForm(questions.map(q=>q.id),response).valid)throw new Error('reader response violates bound public answer form');
  return {response,request,status,payload,stdout,observations};
}
