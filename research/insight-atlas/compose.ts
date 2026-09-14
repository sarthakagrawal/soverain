import {readFileSync,writeFileSync,readdirSync,realpathSync} from 'node:fs';
import {resolve} from 'node:path';
import {execFileSync} from 'node:child_process';
import {parseDocument,markdownProfile,type DocumentId} from '@soverain/renown-core';
import {atlasRoot,repositoryRoot,loadAnalyses,inspectSourceReferences,single,digest,vocabularies} from './atlas.ts';

const insights=loadAnalyses();
const issues=inspectSourceReferences(insights);
if(issues.length)throw new Error(issues.join('\n'));
const escape=(value:string)=>value.replaceAll('\\','\\\\').replaceAll('{<','\\{<').replaceAll('>}','\\>}').replaceAll('^','\\^');
const field=(name:string,value:string)=>`{<${escape(value)} ^${name}>}`;
const read=(name:string)=>readFileSync(resolve(atlasRoot,name),'utf8').replace(/^#!renown\/[^\n]+\n/,'');
const base=execFileSync('git',['rev-parse','HEAD'],{cwd:repositoryRoot,encoding:'utf8'}).trim();
const sources=[...new Set(insights.flatMap(i=>i.fields.source??[]).map(s=>s.split('|')[0]!.trim().replace(/:[\d,-]+$/,'')))].sort();
const sourceRecords=sources.map(path=>{
  const actual=realpathSync(resolve(repositoryRoot,path));
  if(!actual.startsWith(repositoryRoot+'/'))throw new Error('source escape');
  return {path,digest:digest(readFileSync(actual))};
});
const domains=Object.fromEntries(vocabularies.domain!.map(d=>[d,insights.filter(i=>single(i,'domain')===d).length]));
const main=[
  '#!renown/1.1',
  '# Soverain research atlas',
  '',
  '{<This atlas explains what the repository claims, what the inspected implementation supports, what can be inferred, and what remains to be tested. An insight is a claim with its mechanism, usefulness, boundaries, evidence, novelty assessment and a way to disprove it. The atlas does not certify historical priority, mathematical truth merely because a label says theorem, or security merely because a type says protected. ^purpose ^constraint>}',
  '{<The central research question is how a team of people and models can preserve inspectable meaning, bounded authority, remembered evidence and revisable value while work changes. Renown attaches queryable structure to text; the type system limits the kinds of valid composition; Harkness describes and grounds permitted action; Writ records work states; Sprint records structured execution; memory folds and Will evaluate past outcomes under explicit rules. The parts are useful together only when their different guarantees remain visible. ^synthesis ^orientation>}',
  '{<Read in four layers. First read the everyday explanation and the limitation. Then inspect the mechanism and worked example. Then compare applicability, counterexample and alternatives. Finally inspect implementation status, source references, novelty basis and falsifier. A proposed idea can be useful, an implemented idea can be wrong, and a familiar mechanism can be a valuable integration. These labels answer different questions. ^reading-path ^design-contract>}',
  field('snapshot-base',base),
  field('insight-count',String(insights.length)),
  field('domain-counts',JSON.stringify(domains)),
  read('snapshot-policy.rn'),
  '{<The source census inventories files and syntax declarations across the current working tree. Domain agents close-read the mechanisms cited in their cards and review records. Inventory is not proof that every line was read, every untagged idea was found, or every novel idea worldwide was compared. The legacy crosswalk explicitly reconciles the earlier 137-item contributions catalog. Source hashes below identify the actual bytes used even when the shared working tree contains concurrent changes. ^coverage ^limitation>}',
  '{<Each card was analyzed by a GPT-6 Astra agent at max reasoning in a bounded domain task. This is agent analysis, not independent credentialed peer review. Tests, counterexamples and primary-source comparisons carry more weight than reviewer identity or confident wording. ^review-method ^limitation>}',
  read('authoring-contract.rn'),
  read('designer-brief.rn'),
];
for(const name of readdirSync(resolve(atlasRoot,'analyses')).filter(n=>n.endsWith('.rn')&&!n.includes('debt')).sort())main.push(read('analyses/'+name));
main.push('# Review and verification records');
for(const name of readdirSync(resolve(atlasRoot,'reviews')).filter(n=>n.endsWith('.rn')).sort())main.push(read('reviews/'+name));
main.push(read('prior-census-crosswalk.rn'));
main.push(read('type-census.rn'));
main.push('# Source identity ledger','{<Each digest is SHA-256 of the entire referenced source file at composition time. Line citations describe evidence; a digest identifies bytes and does not establish their correctness. ^evidence-rule ^limitation>}');
for(const record of sourceRecords)main.push(`{< ^source-identity ${field('path',record.path)} ${field('digest',record.digest)} >}`);
main.push(read('evaluation/research-protocol.rn'));
const output=main.join('\n\n')+'\n';
const parsed=parseDocument(output,{documentId:'research/insight-atlas/insights.rn' as DocumentId,profile:markdownProfile});
if(!parsed.ok)throw new Error(JSON.stringify(parsed.diagnostics));
writeFileSync(resolve(atlasRoot,'insights.rn'),output);
const graph=insights.slice().sort((a,b)=>a.id.localeCompare(b.id)).map(i=>({id:i.id,fields:i.fields}));
writeFileSync(resolve(atlasRoot,'composition-receipt.rn'),[
  '#!renown/1.1','# Composition receipt',
  `{< ^composition ${field('base-commit',base)} ${field('document-digest',digest(output))} ${field('field-graph-digest',digest(JSON.stringify(graph)))} ${field('insight-count',String(insights.length))} ${field('referenced-source-count',String(sourceRecords.length))} ${field('parser-diagnostics','0')} >}`,
  '{<Composition validates syntax, required fields, closed field values, unique identifiers and citation line bounds. It does not mechanically prove natural-language claims. The source identity ledger and domain reviews supply the inspection trail. ^verification ^limitation>}'
].join('\n')+'\n');
process.stdout.write(JSON.stringify({insights:insights.length,referencedSources:sourceRecords.length,documentDigest:digest(output),bytes:Buffer.byteLength(output),domains})+'\n');
