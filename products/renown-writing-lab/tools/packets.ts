import {readFileSync,writeFileSync,mkdirSync,realpathSync,readdirSync} from 'node:fs';
import {join,resolve,relative} from 'node:path';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {pathToFileURL} from 'node:url';

const root=realpathSync(process.argv[2]!);
const stack=realpathSync(process.env.SOVERAIN2_ROOT!);
const counterRoot=realpathSync(process.env.DIALECTIC_CANDIDATE_ROOT!);
const digest=(x:string|Buffer)=>createHash('sha256').update(x).digest('hex');
const publicImport=async(base:string,name:string)=>{
  const path=join(base,'packages',name);const pkg=JSON.parse(readFileSync(join(path,'package.json'),'utf8'));
  const entry=pkg.exports['.'];return import(pathToFileURL(resolve(path,typeof entry==='string'?entry:entry.bun??entry.default)).href);
};
const {countUnits}=await publicImport(counterRoot,'dialectic-core');
const git=(...args:string[])=>execFileSync('git',['-C',root,...args],{encoding:'utf8'}).trim();
const revision=process.argv[3];
if(!revision||!/^[0-9a-f]{40,64}$/.test(revision))throw new Error('An explicit frozen master commit is required');
const repo=git('rev-parse','--show-toplevel');
const base=relative(repo,root);
const readFrozen=(path:string)=>execFileSync('git',['-C',root,'show',`${revision}:${base}/${path}`],{encoding:'utf8'});
const manifest=JSON.parse(readFrozen('master.rnd'));
if(readFileSync(join(root,'master.rnd'),'utf8')!==readFrozen('master.rnd'))throw new Error('Master is not frozen');
const requirements=JSON.parse(readFrozen('requirements.json'));
const pieces=new Map<string,{source:string,section:string,member:string,blob:string,span:unknown}>();
for(const member of manifest.members){
  const source=execFileSync('git',['-C',root,'cat-file','blob',member.pinnedBlob],{encoding:'utf8'});
  const parsed=countUnits(source,member.sequenceId);if(!parsed.ok)throw new Error('Invalid frozen master');
  for(const req of requirements.filter((r:any)=>r.specification.sequenceId===member.sequenceId)){
    const seq=parsed.counts.find((c:any)=>c.ragNames.includes('requirement')&&c.value.trim().startsWith(req.id+'.'));
    if(!seq)throw new Error('Frozen requirement missing '+req.id);
    const span=parsed.graph.sequences.get(seq.id).span;
    pieces.set(req.id,{source:Buffer.from(source).subarray(span.startByte,span.endByte).toString('utf8'),section:req.section,member:member.sequenceId,blob:member.pinnedBlob,span});
  }
}
function rn(text:string,tags:string[]=[]):string{
  const words=text.split(/\s+/);let parts=[];
  for(let i=0;i<words.length;i+=12)parts.push('{<'+words.slice(i,i+12).join(' ')+'>}');
  while(parts.length+tags.length>15){let next=[];for(let i=0;i<parts.length;i+=14)next.push('{<'+parts.slice(i,i+14).join(' ')+'>}');parts=next;}
  return '{<'+parts.join(' ')+' '+tags.map(t=>'^'+t).join(' ')+'>}';
}
const common=requirements.map((r:any)=>r.id).filter((id:string)=>!['R005','R006','R041','R042','R045','R049'].includes(id));
const roles=[
  {id:'orchestrator',selected:requirements.map((r:any)=>r.id),task:'Plan and dispatch the blind prototype builds inside the approved native runtime. Request missing context from the parent. Dispatch fresh reviewers before accepting substantive returns. Synthesize only frozen reviewed results. Do not implement the final product before author trials.'},
  {id:'build-a',selected:[...common,'R045'],task:'Build both functional MVPs from the capabilities already available in canonical Soverain. Use the shared experiment contracts and frozen source material. Keep the other build invisible. Return source, test evidence, limitations, and your caller and agent portraits.'},
  {id:'build-b',selected:common,task:'Build both functional MVPs starting from the author’s writing and reading tasks. Use the shared experiment contracts and frozen source material. Keep the other build invisible. Return source, test evidence, limitations, and your caller and agent portraits.'},
  {id:'synthesis',selected:common,task:'Compare the two frozen reviewed build returns. Reconcile implementation contracts without inventing author preferences. Produce the working comparison lab, unresolved decision tree, and fresh-session handoff. A fresh peer reviews any substantive synthesis.'},
  {id:'comprehension',selected:['R001','R003','R007','R008','R009','R010','R011','R014','R015','R016','R018','R021','R022','R023','R024','R030','R033','R034','R035','R038','R039','R041','R043','R044','R047','R048'],task:'Independently assess whether the supplied passages and their parent contexts communicate the governing requirements. Answer the parent’s separately held questions from this packet alone. Identify missing context, ambiguity, and unsupported interpretations. Do not certify literary quality.'},
];
const contracts:any[]=[];
for(const role of roles){
  const dir=join(root,'packets',role.id);mkdirSync(join(dir,'context'),{recursive:true});
  let source='#!renown/1.1\n\n'+rn(role.task,['instruction'])+'\n\n';
  const selected=role.selected.map((id:string)=>({id,...pieces.get(id)!}));
  for(const section of [...new Set(selected.map((s:any)=>s.section))]){
    source+=rn(String(section),['context'])+'\n';
    for(const item of selected.filter((s:any)=>s.section===section))source+=item.source+'\n\n';
  }
  source+=rn('Parent: midian-controller. Caller and executing-agent portraits are required for this delegation. This packet is a draft scope, not an activated authority grant. Missing context goes to the parent. Never load sibling output, shared Git objects, global indexes, or ambient histories.',['scope'])+'\n';
  const parsed=countUnits(source,role.id);
  if(!parsed.ok||parsed.counts.some((c:any)=>c.total>15))throw new Error('Packet violates Renown '+role.id);
  writeFileSync(join(dir,'packet.rn'),source);
  const names=new Set(parsed.counts.flatMap((c:any)=>c.ragNames));names.add('definition');
  const resources:any[]=[];
  for(const name of [...names].sort()){
    const definition=readFrozen('rags/'+name+'.rn');
    writeFileSync(join(dir,'context',name+'.rn'),definition);
    resources.push({path:`packets/${role.id}/context/${name}.rn`,operations:['fs.read'],sha256:digest(definition)});
  }
  resources.push({path:`packets/${role.id}/packet.rn`,operations:['fs.read'],sha256:digest(source)});
  const outputNames=role.id.startsWith('build-')?['return.rn','implementation.tar','tests.json','caller.rn','agent.rn','review.rn']:['return.rn','caller.rn','agent.rn','review.rn'];
  for(const name of outputNames)resources.push({path:`returns/${role.id}/${name}`,operations:['fs.create','fs.write']});
  const contract={schema:'midian-scope/1',status:'draft-unadmitted',id:role.id,parent:'midian-controller',principal:`midian/${role.id}`,packetDigest:digest(source),master:{revision,manifestDigest:digest(readFrozen('master.rnd')),documentId:manifest.documentId},resources,operations:['fs.read','fs.create','fs.write','model.request','parent.request'],outputs:outputNames.map(name=>`returns/${role.id}/${name}`),sourcePassages:selected.map(({id,source,...ref}:any)=>({id,...ref,sha256:digest(source)})),relationships:selected.map((s:any)=>({from:s.id,kind:'inherits-context',to:s.member})),review:{required:true,freshPrincipal:true,sameTaskAuthority:true,bindCandidateDigest:true,changedBytesInvalidate:true,attestationTerminal:true},runtime:'verified-native-hetzner-required'};
  writeFileSync(join(dir,'scope.json'),JSON.stringify(contract,null,2)+'\n');
  writeFileSync(join(dir,'scope.rn'),'#!renown/1.1\n\n'+rn(`This draft binds packet ${contract.packetDigest} to parent midian-controller and principal ${contract.principal}.`,['scope'])+'\n'+rn('The companion scope.json lists exact resources, operations, outputs, master identity, and revision. Child authority must be a subset of the parent. A fresh peer uses the same task authority. Review binds exact candidate bytes; substantive changes require new review. Native runtime admission is required before execution.',['constraint'])+'\n');
  contracts.push(contract);
}
const resources=contracts.flatMap(c=>c.resources);
const parent={schema:'midian-scope/1',status:'draft-unadmitted',id:'midian-controller',parent:'author-request',principal:'midian/controller',packetDigest:digest(readFrozen('master.rnd')),master:{revision,manifestDigest:digest(readFrozen('master.rnd')),documentId:manifest.documentId},resources,operations:['fs.read','fs.create','fs.write','model.request','parent.request'],outputs:contracts.flatMap(c=>c.outputs),runtime:'trusted-controller-preparation-only; executing-orchestrator-requires-native-admission'};
writeFileSync(join(root,'packets/parent-scope.json'),JSON.stringify(parent,null,2)+'\n');
const freeze={schema:'midian-freeze/1',masterRevision:revision,manifestDigest:parent.master.manifestDigest,packets:contracts.map(c=>({id:c.id,packetDigest:c.packetDigest,scopeDigest:digest(readFileSync(join(root,'packets',c.id,'scope.json')))})),state:'awaiting native admission and independent semantic review'};
writeFileSync(join(root,'evidence/freeze.json'),JSON.stringify(freeze,null,2)+'\n');
console.log(JSON.stringify({masterRevision:revision,packets:contracts.length,status:freeze.state}));
