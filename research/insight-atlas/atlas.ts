import {parseDocument, markdownProfile, writtenTags, type DocumentId} from '@soverain/renown-core';
import {readFileSync, readdirSync, realpathSync, writeFileSync} from 'node:fs';
import {resolve, relative} from 'node:path';
import {createHash} from 'node:crypto';

export const atlasRoot = realpathSync(import.meta.dir);
export const repositoryRoot = realpathSync(resolve(atlasRoot,'../..'));
export const repeatedFields = new Set(['source','prior-art','relation','test-fact','type-reference','prior-claim']);
export const requiredFields = ['id','title','domain','origin','claim','plain-language','mechanism','relevance','applicability','non-applicability','novelty','novelty-basis','prior-art-gap','implementation','evidence-strength','limitation','falsifier','example','counterexample','design-implication','visual-model','interaction','prerequisites','glossary','confidence','next-experiment','reviewer','review-verdict'];
export const vocabularies:Record<string,readonly string[]> = {
  domain:['renown','types','memory','economics','isolation','orchestration','versioning','philosophy','interface','methodology'],
  origin:['claimed','inferred'],
  novelty:['established-foundation','distinctive-integration','candidate-novel-mechanism','speculative-hypothesis','contradicted-claim'],
  implementation:['implemented','partial','proposed','historical','unverified'],
  'evidence-strength':['normative-and-code','code-and-tests','design-only','inference-only','conflicting'],
  confidence:['high','medium','low'],
  'review-verdict':['accepted-with-limits','revised','rejected'],
};
export interface Insight {id:string; title:string; fields:Record<string,string[]>; file:string; line:number; sourceDigest:string;}
export const digest = (value:string|Uint8Array) => createHash('sha256').update(value).digest('hex');
export const single = (insight:Insight,field:string) => insight.fields[field]?.[0]??'';

export function parseInsights(path:string, validate=true):Insight[] {
  const absolute=realpathSync(resolve(path));
  if(!absolute.startsWith(repositoryRoot+'/')) throw new Error('Atlas input leaves repository');
  const bytes=readFileSync(absolute,'utf8');
  const parsed=parseDocument(bytes,{documentId:relative(repositoryRoot,absolute) as DocumentId,profile:markdownProfile});
  if(!parsed.ok) throw new Error(`${path}: ${JSON.stringify(parsed.diagnostics)}`);
  const {graph}=parsed;
  const records=[...graph.sequences.values()].filter(r=>!graph.ragIds.has(r.id as never));
  const insights:Insight[]=[];
  for(const record of records){
    if(!writtenTags(graph,record.id).some(r=>r.name==='insight'))continue;
    const fields:Record<string,string[]>={};
    for(const child of records.filter(c=>c.sequence[0]===record.id)){
      const tags=writtenTags(graph,child.id);
      if(tags.length!==1)throw new Error(`${path}:${child.span?.startLine}: expected exactly one field rag`);
      const name=String(tags[0]!.name);
      (fields[name]??=[]).push(child.sequence[1].trim());
    }
    const id=fields.id?.[0]??'';
    if(validate){
      for(const name of requiredFields)if(fields[name]?.length!==1||!fields[name]![0])throw new Error(`${id||path}: requires exactly one nonempty ${name}`);
      for(const [name,values] of Object.entries(fields)){
        if(!requiredFields.includes(name)&&!repeatedFields.has(name))throw new Error(`${id}: unknown field ${name}`);
        if(!repeatedFields.has(name)&&values.length!==1)throw new Error(`${id}: duplicate ${name}`);
        if(vocabularies[name]&&!vocabularies[name]!.includes(values[0]!))throw new Error(`${id}: invalid ${name}: ${values[0]}`);
      }
      if((fields['test-fact']?.length??0)<3)throw new Error(`${id}: requires three test facts`);
      if(!fields.source?.length||!fields['prior-art']?.length)throw new Error(`${id}: missing provenance`);
      if(!/^[a-z]+(?:-[a-z]+)*-\d+$/.test(id))throw new Error(`${id}: invalid insight identifier`);
    }
    insights.push({id,title:fields.title?.[0]??'',fields,file:relative(repositoryRoot,absolute),line:record.span?.startLine??1,sourceDigest:digest(bytes)});
  }
  return insights;
}

export function loadAnalyses():Insight[]{
  const paths=readdirSync(resolve(atlasRoot,'analyses')).filter(f=>f.endsWith('.rn')&&!f.includes('debt')).sort();
  const result=paths.flatMap(f=>parseInsights(resolve(atlasRoot,'analyses',f)));
  if(new Set(result.map(i=>i.id)).size!==result.length)throw new Error('duplicate insight ids');
  return result;
}

export function inspectSourceReferences(insights:Insight[]):string[]{
  const issues:string[]=[];
  for(const insight of insights)for(const source of insight.fields.source??[]){
    const match=/^([^|]+?):([\d,-]+)\s*\|/.exec(source);
    if(!match){issues.push(`${insight.id}: nonconforming source ${source}`);continue;}
    try{
      const path=realpathSync(resolve(repositoryRoot,match[1]!.trim()));
      if(!path.startsWith(repositoryRoot+'/'))throw new Error('source outside repository');
      const count=readFileSync(path,'utf8').split('\n').length;
      for(const span of match[2]!.split(',')){
        const [start,end=start]=span.split('-').map(Number);
        if(!start||!end||start<1||end<start||end>count)throw new Error(`source range outside ${count} lines`);
      }
    }catch(error){issues.push(`${insight.id}: ${source}: ${error}`);}
  }
  return issues;
}

if(import.meta.main){
  const insights=loadAnalyses();
  const issues=inspectSourceReferences(insights);
  const summary={insights:insights.length,domains:Object.fromEntries(vocabularies.domain!.map(d=>[d,insights.filter(i=>single(i,'domain')===d).length])),sourceIssues:issues};
  process.stdout.write(JSON.stringify(summary,null,2)+'\n');
  if(issues.length)process.exitCode=1;
}
