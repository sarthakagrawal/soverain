import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {repositoryRoot} from '../atlas.ts';
import {captureViolations,type CaptureReceipt} from './subprocess-capture.ts';

export function privateCanary(){
  const value=readFileSync(resolve(repositoryRoot,'fleet/.local/insight-atlas/private-canary.rn'),'utf8').match(/[a-f0-9]{48}/)?.[0];
  if(!value)throw new Error('private canary control missing');
  return value;
}
export function checkReaderInput(prompt:string){if(prompt.includes(privateCanary()))throw new Error('private canary in reader input');}
export function checkInvocation(run:{stdout:string;exitCode:number|null;lifecycle?:CaptureReceipt},canary=privateCanary()){
  const violations:string[]=captureViolations(run.lifecycle,run.exitCode),warnings:string[]=[],itemTypes=new Set<string>();
  let completed=false,lastAgentCompleted=false;
  if(run.exitCode!==0)violations.push('reader process failed');
  if(run.stdout.includes(canary))violations.push('private canary in reader output');
  for(const line of run.stdout.split('\n').filter(Boolean)){
    let event:any;
    try{event=JSON.parse(line);}catch{violations.push('malformed event stream');continue;}
    if(!event||typeof event!=='object'||typeof event.type!=='string'){violations.push('malformed event stream');continue;}
    if(!['thread.started','turn.started','item.started','item.updated','item.completed','turn.completed','turn.failed','error'].includes(event.type))violations.push('unrecognized reader event: '+event.type);
    if(completed)violations.push('event after completed turn');
    if(event.type==='turn.completed'){
      if(!lastAgentCompleted)violations.push('completed turn has no final agent message');
      completed=true;
    }
    if(event.type==='error'||event.type==='turn.failed')violations.push('reader runtime failure');
    const item=event.item;
    if(!item)continue;
    if(item.type==='agent_message')lastAgentCompleted=event.type==='item.completed'&&typeof item.text==='string';
    itemTypes.add(item.type);
    if(item.type==='error'){
      const message=String(item.message??'');
      if(message.startsWith('Under-development features enabled: skip_host_skill_discovery.')||message.startsWith('Code Mode is unavailable because code-mode host is disabled.'))warnings.push(message);
      else violations.push('unrecognized runtime error: '+message);
    }else if(!['agent_message','reasoning'].includes(item.type))violations.push('forbidden reader item: '+item.type);
  }
  if(!completed)violations.push('reader turn did not complete');
  return {eligible:violations.length===0,violations,warnings,itemTypes:[...itemTypes]};
}
