import {parseDocument,markdownProfile,writtenTags,type DocumentId} from '@soverain/renown-core';
import {readFileSync,writeFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {atlasRoot,repositoryRoot,loadAnalyses,digest} from './atlas.ts';

const file='design_questions/contributions-and-conjectures/contributions-and-conjectures.rn';
const bytes=readFileSync(resolve(repositoryRoot,file),'utf8');
const parsed=parseDocument(bytes,{documentId:file as DocumentId,profile:markdownProfile});
if(!parsed.ok)throw new Error(JSON.stringify(parsed.diagnostics));
const old=[...parsed.graph.sequences.values()].filter(r=>!parsed.graph.ragIds.has(r.id as never)&&writtenTags(parsed.graph,r.id).some(t=>t.name==='claim')).map(r=>{
  const match=/###\s+([A-Z]-\d+)\s+—\s+([^\n]+)/.exec(r.sequence[1]);
  if(!match)throw new Error('legacy claim missing heading');
  return {id:match[1]!,title:match[2]!,line:r.span!.startLine,end:r.span!.endLine};
});
const insights=loadAnalyses();
const lines=['#!renown/1.1','# Crosswalk to the prior contributions and conjectures census','',`{<The source catalog contains ${old.length} claims. Its exact source digest is ${digest(bytes)}. Mapping is explicit through each new insight's prior-claim rag; a missing mapping remains visible as pending and is not a claim of completed research. ^coverage ^method ^constraint>}`,''];
let mapped=0;
for(const claim of old){
  const matches=insights.filter(i=>i.fields['prior-claim']?.includes(claim.id)).map(i=>i.id);
  if(matches.length)mapped++;
  lines.push(`{< ^prior-claim-record {<${claim.id} ^id>} {<${claim.title.replaceAll('^','\\^')} ^title>} {<${file}:${claim.line}-${claim.end} ^source>} {<${matches.length?'reconciled':'pending'} ^coverage-state>} ${matches.map(id=>`{<${id} ^covered-by>}`).join(' ')} >}`);
}
lines.push('',`{<${mapped} of ${old.length} legacy claims have explicit mappings; ${old.length-mapped} remain pending. ^coverage-result>}`);
writeFileSync(resolve(atlasRoot,'prior-census-crosswalk.rn'),lines.join('\n')+'\n');
process.stdout.write(JSON.stringify({legacy:old.length,mapped,pending:old.filter(c=>!insights.some(i=>i.fields['prior-claim']?.includes(c.id))).map(c=>c.id)})+'\n');
