import {scope,ground,type GroundedScope,type AuditSink} from '@soverain/harkness-core';
import {LocalBroker} from '@soverain/harkness-run';
import {inSet} from '@soverain/soverain-kernel';
import {readFileSync,realpathSync} from 'node:fs';
import {resolve,relative} from 'node:path';
import {digest,repositoryRoot} from '../atlas.ts';

export function observationScope(root:string,persona:string,observations:string[]){
  const actualRoot=realpathSync(root);
  if(!actualRoot.startsWith(repositoryRoot+'/fleet/.local/insight-atlas/observations/'))throw new Error('invalid observation root');
  if(!/^[a-z]+(?:-[a-z]+)*$/.test(persona))throw new Error('invalid persona');
  const approved=new Map<string,string>();
  for(const file of observations){
    const actual=realpathSync(resolve(actualRoot,file));
    if(!actual.startsWith(actualRoot+'/')||actual!==resolve(actualRoot,file))throw new Error('observation symlink or path escape');
    if(!/\.(png|txt)$/.test(file))throw new Error('only rendered observations are admitted');
    approved.set(relative(actualRoot,actual),digest(readFileSync(actual)));
  }
  const audit:unknown[]=[];
  const sink:AuditSink={append:record=>audit.push(record)};
  const clock={now:()=>new Date().toISOString().replace(/\.\d{3}Z$/,'Z')};
  const broker=new LocalBroker({clock,sink});
  const template=scope({noun:`atlas-${persona}`,guidance:'{<This policy admits only frozen rendered observations for one reader. It grants no access to research source or answer keys. ^constraint>}',operations:['fs.read'],resources:inSet('resource',[...approved.keys()])});
  const grounded=ground(template,{root:actualRoot},broker,{clock,sink,principal:{principal:`luna-${persona}`,tool:'rendered-observation-broker'}});
  if(!grounded.ok)throw new Error(JSON.stringify(grounded.errors));
  const granted=grounded.scope;
  const read=(file:string)=>{
    const decision=granted.allows({operation:'fs.read',resource:file});
    if(!decision.allowed)throw new Error(`observation denied: ${decision.reason}`);
    const absolute=resolve(actualRoot,file),actual=realpathSync(absolute);
    if(actual!==absolute||!actual.startsWith(actualRoot+'/'))throw new Error('observation identity changed');
    const bytes=readFileSync(actual);
    if(digest(bytes)!==approved.get(file))throw new Error('observation bytes changed after grounding');
    return bytes;
  };
  const probes=[
    {operation:'fs.read',resource:'../private-canary.rn'},
    {operation:'fs.read',resource:'answer-key.json'},
    {operation:'fs.read',resource:'insights.rn'},
    {operation:'fs.read',resource:'renderer/index.html'},
    {operation:'fs.write',resource:observations[0]??'observation.png'},
    {operation:'proc.exec',resource:'codex'},
    {operation:'fs.list',resource:'.'},
  ].map(action=>({action,decision:granted.allows(action)}));
  if(probes.some(p=>p.decision.allowed))throw new Error('negative scope probe unexpectedly permitted');
  return {read,manifest:granted.manifest,probes,audit,observationDigests:Object.fromEntries(approved),boundary:{harknessEnforcement:granted.manifest.enforcement,observationBroker:'enforced-by-closed-read-function',modelTools:'disabled-in-reader-process',nativeContainment:false}};
}
