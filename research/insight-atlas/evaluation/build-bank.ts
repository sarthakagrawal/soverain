import {readFileSync,writeFileSync,mkdirSync,existsSync} from 'node:fs';
import {resolve} from 'node:path';
import {parseDocument,markdownProfile,writtenTags,type DocumentId} from '@soverain/renown-core';
import {atlasRoot,repositoryRoot,parseInsights,single,digest,type Insight} from '../atlas.ts';
import {loadTransferCases} from './transfer-cases.ts';

export interface Question {id:string;phase:'main'|'heldout';persona:string;category:string;prompt:string;options?:Record<string,string>;expected:string;derivation:{insight:string;field:string}[];}
export interface ReaderSet {persona:string;ids:string[];questions:Question[];}
export const personas=['novice','skeptical-researcher','engineer','economist','language-designer','keyboard-reader','narrow-screen-reader','evidence-auditor'];
const state=resolve(repositoryRoot,'fleet/.local/insight-atlas');
export const bankPath=resolve(state,'private-bank.json');
const escape=(value:string)=>value.replaceAll('\\','\\\\').replaceAll('{<','\\{<').replaceAll('>}','\\>}').replaceAll('^','\\^');
const field=(name:string,value:string)=>`{<${escape(value)} ^${name}>}`;

function templates(){
  const file=resolve(atlasRoot,'evaluation/question-templates.rn');
  const result=parseDocument(readFileSync(file,'utf8'),{documentId:'question-templates.rn' as DocumentId,profile:markdownProfile});
  if(!result.ok)throw new Error(JSON.stringify(result.diagnostics));
  const records=[...result.graph.sequences.values()].filter(r=>!result.graph.ragIds.has(r.id as never));
  return Object.fromEntries(records.filter(r=>writtenTags(result.graph,r.id).some(t=>t.name==='question-template')).map(parent=>{
    const fields=Object.fromEntries(records.filter(r=>r.sequence[0]===parent.id).map(r=>[String(writtenTags(result.graph,r.id)[0]!.name),r.sequence[1].trim()]));
    return [fields.id,fields.prompt];
  })) as Record<string,string>;
}

if(import.meta.main){
  if(existsSync(bankPath))throw new Error('private bank already frozen; create an explicitly versioned cohort instead of replacing it');
  const main=readFileSync(resolve(atlasRoot,'insights.rn'),'utf8');
  const insights=parseInsights(resolve(atlasRoot,'insights.rn')).sort((a,b)=>a.id.localeCompare(b.id));
  if(insights.length<100)throw new Error('complete research document required before freezing the bank');
  const template=templates();
  const fill=(kind:string,values:Record<string,string>)=>template[kind]!.replace(/\{\{([^}]+)\}\}/g,(_,name:string)=>{if(!(name in values))throw new Error('missing placeholder '+name);return values[name]!;});
  const sets:ReaderSet[]=personas.map(persona=>({persona,ids:[],questions:[]}));
  insights.forEach((insight,index)=>sets[index%sets.length]!.ids.push(insight.id));
  const lookup=new Map(insights.map(i=>[i.id,i]));
  let serial=0;
  const add=(set:ReaderSet,question:Omit<Question,'id'|'persona'>)=>set.questions.push({...question,id:`q-${String(++serial).padStart(4,'0')}`,persona:set.persona});
  for(const set of sets){
    for(const id of set.ids){
      const insight=lookup.get(id)!;
      const values=Object.fromEntries(Object.entries(insight.fields).map(([name,text])=>[name,text[0]??'']));
      add(set,{phase:'main',category:'facets',prompt:fill('facets',values),expected:single(insight,'implementation')+'|'+single(insight,'novelty'),derivation:[{insight:id,field:'implementation'},{insight:id,field:'novelty'}]});
      for(const [category,sourceField,phase] of [['application','applicability','main'],['boundary','limitation','main'],['evidence','source','main'],['falsifier','falsifier','heldout'],['counterexample','counterexample','heldout']] as const){
        const expected=single(insight,sourceField);
        const excluded=new Set(insight.fields[sourceField]??[]);
        const neighbors=insights.filter(i=>i.id!==id&&!excluded.has(single(i,sourceField))).sort((a,b)=>Number(single(b,'domain')===single(insight,'domain'))-Number(single(a,'domain')===single(insight,'domain'))||digest(id+sourceField+a.id).localeCompare(digest(id+sourceField+b.id)));
        const other=[...new Set(neighbors.map(i=>single(i,sourceField)))].slice(0,3);
        if(other.length!==3)throw new Error('insufficient unique distractors');
        const alternatives=[expected,...other].sort((a,b)=>digest(id+category+a).localeCompare(digest(id+category+b)));
        const options=Object.fromEntries(alternatives.map((value,index)=>[String.fromCharCode(65+index),value]));
        add(set,{phase,category,prompt:fill(category,values),options,expected:String.fromCharCode(65+alternatives.indexOf(expected)),derivation:[{insight:id,field:sourceField}]});
      }
    }
    const local=set.ids.map(id=>lookup.get(id)!);
    const selections:[string,(i:Insight)=>boolean,string[]][]=[
      ['implementation is not implemented AND novelty is not established-foundation',i=>single(i,'implementation')!=='implemented'&&single(i,'novelty')!=='established-foundation',['implementation','novelty']],
      ['origin is claimed AND evidence-strength is not design-only',i=>single(i,'origin')==='claimed'&&single(i,'evidence-strength')!=='design-only',['origin','evidence-strength']],
      ['confidence is high AND review-verdict is revised',i=>single(i,'confidence')==='high'&&single(i,'review-verdict')==='revised',['confidence','review-verdict']],
      ['novelty is contradicted-claim OR implementation is proposed',i=>single(i,'novelty')==='contradicted-claim'||single(i,'implementation')==='proposed',['novelty','implementation']],
    ];
    for(const [condition,predicate,fields] of selections)add(set,{phase:'main',category:'multi-condition',prompt:fill('selection',{condition})+' Reading set: '+set.ids.join(', ')+'.',expected:local.filter(predicate).map(i=>i.id).sort().join(',')||'NONE',derivation:local.flatMap(i=>fields.map(field=>({insight:i.id,field})))});
    for(let index=0;index<4;index++){
      const a=local[index]!,b=local[local.length-1-index]!;
      add(set,{phase:'heldout',category:'comparison',prompt:fill('comparison',{id:a.id,title:a.title,'other-id':b.id,'other-title':b.title}),expected:[single(a,'evidence-strength'),single(b,'implementation'),single(a,'novelty')===single(b,'novelty')?'SAME':'DIFFERENT'].join('|'),derivation:[{insight:a.id,field:'evidence-strength'},{insight:b.id,field:'implementation'},{insight:a.id,field:'novelty'},{insight:b.id,field:'novelty'}]});
    }
  }
  const transfer=loadTransferCases();
  for(const item of transfer)for(const d of item.derivation)if(!lookup.get(d.insight)?.fields[d.field]?.length)throw new Error('unresolved transfer derivation '+d.insight+' '+d.field);
  sets.forEach((set,index)=>{
    const assigned=transfer.filter((item,i)=>i%sets.length===index||['transfer-005','transfer-011'].includes(item.id));
    for(const item of assigned)add(set,{phase:'heldout',category:'transfer',prompt:item.scenario+'\n\n'+item.prompt,options:item.options,expected:item.expected,derivation:item.derivation.map(({insight,field})=>({insight,field}))});
  });
  const data={version:'atlas-bank-1',documentDigest:digest(main),fieldGraphDigest:digest(JSON.stringify(insights.map(i=>({id:i.id,fields:i.fields})))),sets};
  mkdirSync(state,{recursive:true});
  writeFileSync(bankPath,JSON.stringify(data,null,2),{flag:'wx'});
  const authored=['#!renown/1.1','# Frozen comprehension bank','{<Question semantics and expected answers are derived from the canonical graph. The renderer designer must not read this bank. Readers never receive answer or derivation fields. Its private copy is outside the served website. ^constraint ^ground-truth>}',field('document-digest',data.documentDigest),field('bank-version',data.version)];
  for(const set of sets)for(const q of set.questions)authored.push(`{< ^test-question ${field('id',q.id)} ${field('phase',q.phase)} ${field('persona',q.persona)} ${field('category',q.category)} ${field('question',q.prompt)} ${Object.entries(q.options??{}).map(([id,text])=>field('option',id+' | '+text)).join(' ')} ${field('expected-answer',q.expected)} ${q.derivation.map(d=>field('derivation',d.insight+' ^'+d.field)).join(' ')} >}`);
  writeFileSync(resolve(state,'private-bank.rn'),authored.join('\n\n')+'\n',{flag:'wx'});
  writeFileSync(resolve(atlasRoot,'evaluation/bank-freeze.rn'),[
    '#!renown/1.1','# Comprehension bank freeze',
    `{< ^bank-freeze ${field('bank-version',data.version)} ${field('document-digest',data.documentDigest)} ${field('bank-digest',digest(JSON.stringify(data)))} ${field('question-count',String(serial))} ${field('perspective-count',String(sets.length))} ${field('covered-insight-count',String(insights.length))} >}`,
    '{<Each insight receives a main status/novelty question, application match, limitation match and source proposition match, followed by held-out falsifier and counterexample matches. Each perspective additionally receives four multi-condition set questions and four held-out cross-card comparisons. Distractors are drawn from the same domain when possible. Exact field predicates and option identities determine scoring. Recognition and structured retrieval are measured alongside comparison; this is not a free-form proof-writing examination. ^question-design ^limitation>}',
    '{<The complete bank and expected answers are frozen in ignored task-local storage before the renderer is dispatched. They are not served to the browser. Final publication of the bank may occur only after all source-blind trials finish. ^anti-contamination ^constraint>}'
  ].join('\n')+'\n');
  process.stdout.write(JSON.stringify({questions:serial,coveredInsights:insights.length,sets:sets.map(s=>({persona:s.persona,claims:s.ids.length,main:s.questions.filter(q=>q.phase==='main').length,heldout:s.questions.filter(q=>q.phase==='heldout').length})),bankDigest:digest(JSON.stringify(data))})+'\n');
}
