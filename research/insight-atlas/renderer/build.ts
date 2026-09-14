import {readFileSync,writeFileSync,realpathSync,existsSync,lstatSync} from 'node:fs';
import {resolve,dirname} from 'node:path';
import {parseDocument,markdownProfile,writtenTags,type DocumentId} from '@soverain/renown-core';
import {parseInsights,digest,vocabularies,repositoryRoot} from '../atlas.ts';
import {type AtlasData,type PublicRecord,first,emptyFilters,safeJSON,studyPaths} from './model.ts';
import {overview,shell} from './views.ts';

const rendererRoot=realpathSync(import.meta.dir);
const sourcePath=realpathSync(resolve(rendererRoot,'../insights.rn'));
export const expectedDigest='920586ed87e3c432fbfe0b6ea6cb79f26b93a2cf49f21e68136466986f46806d';
if(!rendererRoot.startsWith(repositoryRoot+'/research/insight-atlas/'))throw Error('Renderer output boundary mismatch');
const bytes=readFileSync(sourcePath,'utf8');
export const observedDigest=digest(bytes);
export const researchFreezeMatches=observedDigest===expectedDigest;
const parsed=parseDocument(bytes,{documentId:'research/insight-atlas/insights.rn' as DocumentId,profile:markdownProfile});
if(!parsed.ok)throw Error(JSON.stringify(parsed.diagnostics));
const graph=parsed.graph;
const records=[...graph.sequences.values()].filter(r=>!graph.ragIds.has(r.id as never));
const children=new Map<string,typeof records>();
const tags=new Map(records.map(r=>[r.id,writtenTags(graph,r.id).map(t=>String(t.name))]));
for(const record of records){const parent=record.sequence[0];if(!parent)continue;const list=children.get(String(parent))??[];list.push(record);children.set(String(parent),list);}
const has=(record:typeof records[number],tag:string)=>tags.get(record.id)!.includes(tag);

function directRecord(record:typeof records[number]):PublicRecord {
  const fields:Record<string,string[]>={};
  for(const child of children.get(String(record.id))??[]){
    const names=tags.get(child.id)!;
    if(names.length!==1)throw Error(`insights.rn:${child.span?.startLine}: expected one direct field rag`);
    (fields[names[0]!]??=[]).push(child.sequence[1].trim());
  }
  return {line:record.span?.startLine??1,fields,...(Object.keys(fields).length?{}:{text:record.sequence[1].trim()})};
}

function inventory(tag:string,required:string[],repeated:string[]=[]):PublicRecord[]{
  return records.filter(r=>has(r,tag)).map(r=>{
    const result=directRecord(r);
    for(const key of required)if(result.fields[key]?.length!==1||!first(result,key))throw Error(`insights.rn:${result.line}: expected one nonempty ${key} in ${tag}`);
    for(const [key,values] of Object.entries(result.fields)){
      if(!required.includes(key)&&!repeated.includes(key))throw Error(`insights.rn:${result.line}: unknown ${tag} field ${key}`);
      if(!repeated.includes(key)&&values.length!==1)throw Error(`insights.rn:${result.line}: duplicate ${tag} field ${key}`);
      if(values.some(v=>!v))throw Error(`insights.rn:${result.line}: empty ${tag} field ${key}`);
    }
    return result;
  });
}

export function loadPublicAtlas():AtlasData {
  if(!researchFreezeMatches)throw Error('Frozen research digest mismatch; a new research review is required before rebuilding');
  const cards=parseInsights(sourcePath,true);
  if(cards.length!==148||new Set(cards.map(c=>c.id)).size!==148)throw Error('Expected 148 unique insight records');
  const known=new Set(cards.map(c=>c.id));
  const reviews:Record<string,PublicRecord[]>={};
  const reviewRecords=records.filter(r=>has(r,'review')||has(r,'insight-review'));
  for(const record of reviewRecords){
    const review=directRecord(record);
    const explicit=first(review,'insight-id');
    const candidates=explicit?[explicit]:cards.filter(card=>review.text?.startsWith(card.id+' ')).map(c=>c.id);
    if(candidates.length!==1||!known.has(candidates[0]!))throw Error(`insights.rn:${review.line}: review must identify exactly one existing insight`);
    (reviews[candidates[0]!]??=[]).push(review);
  }
  for(const card of cards)if(reviews[card.id]?.length!==1)throw Error(`insights.rn:${card.line}: expected exactly one public per-insight review`);
  const types=inventory('type-record',['name','kind','source','visibility','digest']);
  const coverage=inventory('prior-claim-record',['id','title','source','coverage-state'],['covered-by']);
  const sources=inventory('source-identity',['path','digest']);
  const glossary=inventory('glossary-entry',['term','definition','visual-instruction']);
  if(types.length!==1954||coverage.length!==137||sources.length!==182||glossary.length!==11)throw Error('Public appendix counts differ from the frozen research');
  for(const r of coverage){if(!r.fields['covered-by']?.length)throw Error(`insights.rn:${r.line}: legacy claim lacks coverage`);for(const id of r.fields['covered-by'])if(!known.has(id))throw Error(`insights.rn:${r.line}: unresolved crosswalk target ${id}`);}
  for(const r of [...types,...sources])if(!/^[0-9a-f]{64}$/.test(first(r,'digest')))throw Error(`insights.rn:${r.line}: invalid source digest`);
  for(const path of studyPaths)for(const id of path.ids)if(!known.has(id))throw Error(`Unresolved study-path target ${id}`);
  return {cards,reviews,types,coverage,sources,glossary,orientation:records.filter(r=>has(r,'orientation')).map(r=>r.sequence[1].trim()),coverageBoundary:records.filter(r=>has(r,'coverage-boundary')).map(r=>r.sequence[1].trim()).join('\n'),sourceDigest:expectedDigest,vocabularies};
}

function outputPath(name:string):string {
  const path=resolve(rendererRoot,name);
  if(realpathSync(dirname(path))!==rendererRoot)throw Error('Output path leaves renderer directory');
  if(existsSync(path)&&(lstatSync(path).isSymbolicLink()||realpathSync(path)!==path))throw Error('Refusing to overwrite a symlinked output');
  return path;
}

if(import.meta.main){
  const data=loadPublicAtlas();
  const result=await Bun.build({entrypoints:[resolve(rendererRoot,'client.ts')],target:'browser',format:'iife',minify:true,sourcemap:'none',throw:true});
  if(!result.success||result.outputs.length!==1)throw Error('Expected one successful self-contained browser bundle');
  const javascript=await result.outputs[0]!.text();
  if(/<\/script/i.test(javascript))throw Error('Browser bundle contains an unescaped script-closing sequence');
  const css=readFileSync(resolve(rendererRoot,'styles.css'),'utf8');
  if(/<\/style/i.test(css))throw Error('Styles contain a style-closing sequence');
  const initial={filters:emptyFilters(),page:1,selected:new Set<string>(),sort:'subject',query:'',appendixPage:1,kind:'',visibility:''};
  const html=`<!doctype html>\n<html lang="en" data-theme="light"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="theme-color" content="#f4f3ed"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data:; connect-src 'none'; base-uri 'none'; form-action 'none'"><title>Soverain · Research atlas</title><meta name="description" content="A local research workbench for 148 bounded analyses of Soverain: explanations, limitations, evidence, prior art, and complete reviews."><script>try{var t=localStorage.getItem('soverain-atlas-theme');document.documentElement.dataset.theme=t==='dark'||t!=='light'&&matchMedia('(prefers-color-scheme: dark)').matches?'dark':'light'}catch{}</script><style>${css}</style></head><body>${shell(data,overview(data,initial))}<script id="atlas-data" type="application/json">${safeJSON(data)}</script><script>${javascript}</script></body></html>\n`;
  const inputFiles=['build.ts','model.ts','views.ts','client.ts','styles.css'];
  const codeDigest=digest(inputFiles.map(path=>path+'\0'+readFileSync(resolve(rendererRoot,path),'utf8')).join('\0'));
  const receipt=`#!renown/1.1\n\n{< ^build-receipt ^renderer\n{<bun research/insight-atlas/renderer/build.ts ^command>}\n{<${expectedDigest} ^research-sha256>}\n{<${codeDigest} ^renderer-source-sha256>}\n{<${digest(html)} ^artifact-sha256>}\n{<${Buffer.byteLength(html)} ^artifact-bytes>}\n{<148 insight cards; 148 per-insight reviews; 137 legacy crosswalk records; 1954 type and schema declaration records; 182 source identities; 11 introductory glossary entries; 456 ordinary public learning checkpoints. ^rendered-inventory>}\n{<The canonical public Renown parser validates direct-child records; a syntax, schema, identifier, review-coverage or frozen-source digest mismatch stops the build. No runtime remote request or external asset is required. Source content is escaped as text, and embedded JSON escapes script-closing characters. ^contract>}\n{<Source digests identify reviewed versions rather than proving source claims. Declaration inventory does not establish an individual semantic audit of every declaration. Synthetic reading results are not a human accessibility certification. ^limitation>}\n>}\n`;
  const htmlPath=outputPath('index.html'),receiptPath=outputPath('build-receipt.rn');
  writeFileSync(htmlPath,html);writeFileSync(receiptPath,receipt);
  process.stdout.write(JSON.stringify({output:htmlPath,sha256:digest(html),bytes:Buffer.byteLength(html),cards:data.cards.length,reviews:Object.values(data.reviews).flat().length,types:data.types.length,coverage:data.coverage.length,sources:data.sources.length,checkpoints:data.cards.flatMap(c=>c.fields['test-fact']??[]).length})+'\n');
}
