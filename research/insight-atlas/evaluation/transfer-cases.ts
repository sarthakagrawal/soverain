import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {parseDocument,markdownProfile,writtenTags,type DocumentId} from '@soverain/renown-core';
import {atlasRoot} from '../atlas.ts';

export interface TransferCase {id:string;scenario:string;prompt:string;options:Record<string,string>;expected:string;derivation:{insight:string;field:string;reason:string}[];}
export function loadTransferCases():TransferCase[]{
  const file=resolve(atlasRoot,'evaluation/evaluation-audit.rn');
  const parsed=parseDocument(readFileSync(file,'utf8'),{documentId:'evaluation-audit.rn' as DocumentId,profile:markdownProfile});
  if(!parsed.ok)throw new Error(JSON.stringify(parsed.diagnostics));
  const records=[...parsed.graph.sequences.values()].filter(r=>!parsed.graph.ragIds.has(r.id as never));
  return records.filter(r=>writtenTags(parsed.graph,r.id).some(t=>t.name==='transfer-case')).map(parent=>{
    const fields:Record<string,string[]>={};
    for(const child of records.filter(r=>r.sequence[0]===parent.id)){
      const name=String(writtenTags(parsed.graph,child.id)[0]!.name);
      (fields[name]??=[]).push(child.sequence[1].trim());
    }
    for(const name of ['id','scenario','prompt','expected'])if(fields[name]?.length!==1)throw new Error('invalid transfer case '+name);
    const options=Object.fromEntries(fields.option!.map(value=>{const split=value.indexOf('|');return [value.slice(0,split).trim(),value.slice(split+1).trim()];}));
    const expected=fields.expected![0]!;
    if(Object.keys(options).sort().join('')!=='ABCD'||!(expected in options))throw new Error('invalid transfer options');
    const derivation=fields.derivation!.map(value=>{const [insight,field,...rest]=value.split('|').map(v=>v.trim());return {insight:insight!,field:field!,reason:rest.join('|')};});
    return {id:fields.id![0]!,scenario:fields.scenario![0]!,prompt:fields.prompt![0]!,options,expected,derivation};
  });
}

export function publicQuestion(question:{id:string;prompt:string;options?:Record<string,string>}){
  return {id:question.id,prompt:question.prompt,...(question.options?{options:question.options}:{})};
}
