import {readFileSync,writeFileSync,readdirSync,existsSync,mkdirSync,lstatSync,realpathSync} from 'node:fs';
import {join,resolve,relative} from 'node:path';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {pathToFileURL} from 'node:url';

/** {<Public package exports resolve from explicit canonical roots; no implementation is copied. ^constraint>} */
async function publicPackage(root:string,name:string) {
  const directory=join(realpathSync(root),'packages',name);
  const pkg=JSON.parse(readFileSync(join(directory,'package.json'),'utf8'));
  const surface=pkg.exports['.'];
  const entry=typeof surface==='string'?surface:surface.bun??surface.default;
  if(typeof entry!=='string'||!entry.startsWith('./'))throw new Error('Public export unavailable');
  return import(pathToFileURL(resolve(directory,entry)).href);
}
const [command,directoryInput]=process.argv.slice(2);
const directory=realpathSync(directoryInput!);
const canonical=process.env.SOVERAIN2_ROOT;
const dialectical=process.env.DIALECTIC_CANDIDATE_ROOT;
if(!canonical||!dialectical)throw new Error('Explicit canonical and dialectical candidate roots required');
const core=await publicPackage(canonical,'renown-core');
const rnd=await publicPackage(canonical,'renown-rnd');
const dialectic=await publicPackage(dialectical,'dialectic-core');
const digest=(x:string|Buffer)=>createHash('sha256').update(x).digest('hex');
const normalized=(x:string)=>x.replace(/^#!renown\/1\.1\s*/,'').replace(/\s+/g,' ').trim();
const requirements=JSON.parse(readFileSync(join(directory,'requirements.json'),'utf8'));
const assembly=JSON.parse(readFileSync(join(directory,'assembly.json'),'utf8'));
const walk=(dir:string):string[]=>readdirSync(dir,{withFileTypes:true}).flatMap(e=>{
  if(e.isSymbolicLink())throw new Error('Package symlink refused');
  const path=join(dir,e.name);return e.isDirectory()?walk(path):[path];
});
function checkRN(source:string,path:string){
  const result=dialectic.countUnits(source,path);
  if(!result.ok)throw new Error(JSON.stringify({path,diagnostics:result.diagnostics}));
  const oversized=result.counts.filter((c:any)=>c.total>15);
  if(oversized.length)throw new Error(JSON.stringify({path,oversized}));
  return result;
}
function stripped(source:string,path:string){
  const result=core.stripDocument(source,{documentId:path,profile:core.markdownProfile});
  if(!result.ok)throw new Error('Projection failed '+path);
  return result.text??result.output??result.source;
}
if(command==='assemble'){
  const sources=assembly.sources.map((s:any)=>readFileSync(join(directory,s.path),'utf8'));
  sources.forEach((s:string,i:number)=>checkRN(s,assembly.sources[i].path));
  const created=rnd.createRnd(join(directory,'master.rnd'),assembly.title,sources);
  if(!created.ok)throw new Error(created.message);
  const snapshot=created.value;
  for(const [i,source] of assembly.sources.entries()){
    const member=snapshot.members[i];
    source.sequenceId=member.sequenceId; source.pinnedBlob=member.pinnedBlob;
    source.visibleHead=relative(directory,member.absolutePath);
    for(const r of requirements.filter((r:any)=>r.section===source.section)){
      r.specification={...r.specification,sequenceId:member.sequenceId,pinnedBlob:member.pinnedBlob,visibleHead:source.visibleHead};
    }
  }
  writeFileSync(join(directory,'assembly.json'),JSON.stringify(assembly,null,2)+'\n');
  writeFileSync(join(directory,'requirements.json'),JSON.stringify(requirements,null,2)+'\n');
}
if(command==='validate'||command==='assemble'){
  const errors:string[]=[];
  const files=walk(directory).filter(p=>p.endsWith('.rn')&&!p.includes('/inputs/'));
  let sequences=0,max=0;
  const rags=new Set(readdirSync(join(directory,'rags')).filter(x=>x.endsWith('.rn')).map(x=>x.slice(0,-3)));
  for(const path of files){
    try{
      const result=checkRN(readFileSync(path,'utf8'),path);sequences+=result.counts.length;
      for(const c of result.counts){max=Math.max(max,c.total);for(const name of c.ragNames)if(!rags.has(name))errors.push('Unresolved rag '+name+' in '+relative(directory,path));}
    }catch(e){errors.push(String(e));}
  }
  const inputManifest=JSON.parse(readFileSync(join(directory,'inputs/manifest.json'),'utf8'));
  for(const entry of inputManifest){if(digest(readFileSync(join(directory,entry.path)))!==entry.sha256)errors.push('Input changed '+entry.path);}
  const bibliography=JSON.parse(readFileSync(join(directory,'project/bibliography.json'),'utf8'));
  if(bibliography.entries.length!==80)errors.push('Expected 80 bibliography entries');
  const originalBibliography=JSON.parse(readFileSync(join(directory,'inputs/bibliography.json'),'utf8'));
  if(JSON.stringify(bibliography.entries)!==JSON.stringify(originalBibliography.body.entries))errors.push('Bibliography altered');
  let projection='';
  if(existsSync(join(directory,'master.rnd'))){
    const opened=rnd.openRnd(join(directory,'master.rnd'));
    if(!opened.ok)errors.push(opened.message);
    else{
      const rendered=rnd.project(opened.value);projection=rendered.text;
      const plain=stripped(projection,'master.rnd.projection.rn');
      if(typeof plain!=='string')throw new Error('Unknown canonical strip result');
      for(const r of requirements){
        const expected=normalized(r.id+'. '+r.text.replaceAll('{<','⟦').replaceAll('>}','⟧').replaceAll('^','＾'));
        if(!normalized(plain).includes(expected))errors.push('Requirement absent from readable projection '+r.id);
      }
      writeFileSync(join(directory,'evidence/master-readable.txt'),plain);
    }
  }else errors.push('Missing master.rnd');
  const evidence={schema:'midian-package-check/1',timestamp:new Date().toISOString(),passed:errors.length===0,files:files.length,sequences,maxUnits:max,requirements:requirements.length,bibliographyEntries:bibliography.entries.length,inputIntegrity:errors.every(x=>!x.startsWith('Input changed')),errors,comprehension:'See the independently evaluated comprehension evidence; structural checks do not establish it',runtimeAdmission:'not established by structural checks',counter:{root:dialectical,revision:execFileSync('git',['-C',dialectical,'rev-parse','HEAD'],{encoding:'utf8'}).trim(),strictRecordExemption:false}};
  writeFileSync(join(directory,'evidence/package-check.json'),JSON.stringify(evidence,null,2)+'\n');
  console.log(JSON.stringify(evidence));process.exitCode=evidence.passed?0:1;
}else if(command!=='assemble')throw new Error('Use assemble or validate');
