import {test,expect} from 'bun:test';
import {checkInvocation} from './invocation-check.ts';
import {readingLocation,assetKey} from './browser-observer.ts';
import {captureProcess} from './subprocess-capture.ts';
import {mkdirSync} from 'node:fs';
import {resolve} from 'node:path';
import {randomUUID} from 'node:crypto';
const encode=(item:any)=>JSON.stringify({type:'item.completed',item});
const message=encode({type:'agent_message',text:'{}'}),completion=JSON.stringify({type:'turn.completed'});
test('reader output requires an observed untainted exit and a terminal completed turn',async()=>{
  const root=resolve(import.meta.dir,'../../../fleet/.local/insight-atlas/runtime-audit');mkdirSync(root,{recursive:true});
  const run=await captureProcess({cmd:[process.execPath,'-e','process.stdout.write(process.argv[1])',message+'\n'+completion+'\n'],cwd:root,prefix:resolve(root,'invocation-unit-'+randomUUID()),stdin:new Uint8Array(),limits:{wallTimeoutMs:2000,termGraceMs:100,killGraceMs:100,pollMs:10,maxBytesPerStream:1048576}});
  const check=(stdout:string)=>checkInvocation({...run,stdout},'secret');
  expect(check(run.stdout).eligible).toBe(true);
  expect(check(encode({type:'error',message:'Code Mode is unavailable because code-mode host is disabled.'})+'\n'+run.stdout).eligible).toBe(true);
  for(const type of ['mcp_tool_call','command_execution','web_search','file_change','future_tool'])expect(check(encode({type})+'\n'+run.stdout).eligible).toBe(false);
  expect(check(encode({type:'agent_message',text:'secret'})+'\n'+completion).eligible).toBe(false);
  expect(check(encode({type:'error',message:'unexpected runtime failure'})+'\n'+run.stdout).eligible).toBe(false);
  for(const output of [message,completion,run.stdout+'\n'+message,run.stdout+'\n'+completion,'null\n'+run.stdout,message+'\n'+JSON.stringify({type:'item.updated',item:{type:'agent_message',text:'incomplete'}})+'\n'+completion])expect(check(output).eligible).toBe(false);
  expect(checkInvocation({exitCode:0,stdout:run.stdout},'secret').eligible).toBe(false);
  const tainted=structuredClone(run.lifecycle);tainted.interventions.push({reason:'wall-timeout',at:new Date().toISOString(),elapsedMs:2500});
  expect(checkInvocation({...run,lifecycle:tainted},'secret').eligible).toBe(false);
});
test('reading routes exclude raw same-origin assets and queries',()=>{
  expect(readingLocation('http://127.0.0.1:8768/#insight/iso-001','http://127.0.0.1:8768')).toBe(true);
  for(const url of ['http://127.0.0.1:8768/app.js','http://127.0.0.1:8768/index.html?source','http://localhost:8768/'])expect(readingLocation(url,'http://127.0.0.1:8768')).toBe(false);
  expect(assetKey('http://127.0.0.1:8768/#overview')).toBe('/index.html');
});
