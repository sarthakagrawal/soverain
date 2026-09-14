import {readFileSync,writeFileSync,readdirSync} from 'node:fs';
import {join} from 'node:path';
import {execFileSync} from 'node:child_process';
import {assertNarrow,verifyProjectedResources,sha256,type TaskScope} from './scope';

const root=process.argv[2]!;
const parent=JSON.parse(readFileSync(join(root,'packets/parent-scope.json'),'utf8')) as TaskScope;
const freeze=JSON.parse(readFileSync(join(root,'evidence/freeze.json'),'utf8'));
const checked=[];
for(const packet of freeze.packets){
  const directory=join(root,'packets',packet.id);
  const bytes=readFileSync(join(directory,'scope.json'));
  if(sha256(bytes)!==packet.scopeDigest)throw new Error('Scope differs from frozen digest');
  const scope=JSON.parse(bytes.toString());assertNarrow(parent,scope);
  const paths=verifyProjectedResources(root,scope);
  if(scope.packetDigest!==packet.packetDigest)throw new Error('Packet differs from frozen digest');
  const ids=new Set(scope.sourcePassages.map((s:any)=>s.id));
  for(const source of scope.sourcePassages){
    const blob=execFileSync('git',['-C',root,'cat-file','blob',source.blob]);
    const passage=blob.subarray(source.span.startByte,source.span.endByte);
    if(sha256(passage)!==source.sha256)throw new Error('Frozen passage does not resolve');
  }
  for(const relation of scope.relationships){
    if(!ids.has(relation.from)||!scope.sourcePassages.some((s:any)=>s.member===relation.to))throw new Error('Dangling relationship');
  }
  const actual=readdirSync(join(directory,'context')).map(name=>`packets/${packet.id}/context/${name}`);
  if(actual.some(path=>!paths.includes(path)))throw new Error('Unprojected sibling context');
  checked.push({id:packet.id,packetDigest:packet.packetDigest,scopeDigest:packet.scopeDigest,files:paths.length,passages:scope.sourcePassages.length,relationships:scope.relationships.length});
}
const report={schema:'midian-packet-check/1',timestamp:new Date().toISOString(),passed:true,masterRevision:freeze.masterRevision,checked,limitations:['Structural scope and provenance checks only.','Native runs and semantic comprehension have separate evidence under evidence/experiments.','Production admission remains distinct from author-approved disposable experiments.']};
writeFileSync(join(root,'evidence/packet-check.json'),JSON.stringify(report,null,2)+'\n');
console.log(JSON.stringify(report));
