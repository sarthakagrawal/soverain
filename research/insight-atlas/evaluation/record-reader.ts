import {readFileSync,realpathSync} from 'node:fs';
import {relative} from 'node:path';
import {parseDocument,markdownProfile,writtenTags,type DocumentId} from '@soverain/renown-core';
import {repositoryRoot} from '../atlas.ts';

export function readRecords(file:string,tag:string):Record<string,string[]>[]{
  const actual=realpathSync(file);
  if(!actual.startsWith(repositoryRoot+'/'))throw new Error('record file outside repository');
  const parsed=parseDocument(readFileSync(actual,'utf8'),{documentId:relative(repositoryRoot,actual) as DocumentId,profile:markdownProfile});
  if(!parsed.ok)throw new Error(JSON.stringify(parsed.diagnostics));
  const records=[...parsed.graph.sequences.values()].filter(r=>!parsed.graph.ragIds.has(r.id as never));
  return records.filter(r=>writtenTags(parsed.graph,r.id).some(t=>t.name===tag)).map(parent=>{
    const fields:Record<string,string[]>={};
    for(const child of records.filter(r=>r.sequence[0]===parent.id)){
      const tags=writtenTags(parsed.graph,child.id);
      if(tags.length!==1)throw new Error('record child requires exactly one field rag');
      (fields[String(tags[0]!.name)]??=[]).push(child.sequence[1].trim());
    }
    return fields;
  });
}
