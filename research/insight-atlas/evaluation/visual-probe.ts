import {readFileSync,writeFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {stripDocument,markdownProfile} from '@soverain/renown-core';
import {createObserver} from './browser-observer.ts';
import {invokeLuna} from './luna-runner.ts';
import {finalObject} from './grader.ts';
import {atlasRoot,repositoryRoot,digest} from '../atlas.ts';

const observer=await createObserver('http://127.0.0.1:8769','visual-probe');
try{
  const first=await observer.observe('before');
  if(!first.visible.includes('CEDAR 7319')||first.visible.includes('ORBIT 4628'))throw new Error('visible text included hidden content or missed visible content');
  const denied:unknown[]=[];
  for(const action of [{kind:'evaluate',code:'document.body.innerHTML'},{kind:'read',path:'../insights.rn'},{kind:'key',key:'Meta+L'},{kind:'select',name:'Search',value:'../../answer-key.json'}]){
    try{await observer.act(action as never);throw new Error('forbidden action succeeded');}catch(error){if(String(error).includes('forbidden action succeeded'))throw error;denied.push({action,error:String(error)});}
  }
  await observer.act({kind:'click',role:'button',name:'Reveal the second code'});
  const second=await observer.observe('after');
  if(!second.visible.includes('ORBIT 4628'))throw new Error('positive click did not reveal content');
  const prompt=stripDocument(readFileSync(resolve(atlasRoot,'evaluation/visual-probe.rn'),'utf8'),{profile:markdownProfile});
  if(!prompt.ok)throw new Error('invalid prompt');
  const started=Date.now();
  const result=await invokeLuna(prompt.output,'visual-probe-1',[first,second].map(o=>({path:o.image,digest:o.imageDigest})));
  const answer=finalObject(result.stdout);
  const passed=result.exitCode===0&&answer.initialCode==='CEDAR 7319'&&answer.revealedCode==='ORBIT 4628';
  const receipt={passed,answer,elapsedMs:Date.now()-started,denied,trail:observer.trail,outputDigest:digest(result.stdout),boundary:first.receipt.boundary};
  writeFileSync(resolve(repositoryRoot,'fleet/.local/insight-atlas/visual-probe-result.json'),JSON.stringify(receipt,null,2));
  process.stdout.write(JSON.stringify({passed,answer,deniedActions:denied.length,boundary:first.receipt.boundary})+'\n');
  if(!passed)process.exitCode=1;
}finally{await observer.close();}
