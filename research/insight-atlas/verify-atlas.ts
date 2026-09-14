import {readFileSync,readdirSync,realpathSync,writeFileSync} from 'node:fs';
import {resolve,relative} from 'node:path';
import {parseDocument,markdownProfile,type DocumentId} from '@soverain/renown-core';
import {atlasRoot,repositoryRoot,parseInsights,inspectSourceReferences,digest,single} from './atlas.ts';
import {readRecords} from './evaluation/record-reader.ts';

const diagnostics:{path:string;diagnostics:unknown}[]=[],files:string[]=[];
function walk(dir:string){for(const entry of readdirSync(dir,{withFileTypes:true})){const file=resolve(dir,entry.name);if(realpathSync(file)!==file)throw new Error('atlas path escape');if(entry.isDirectory())walk(file);else if(file.endsWith('.rn'))files.push(file);}}
walk(atlasRoot);
for(const file of files){const parsed=parseDocument(readFileSync(file,'utf8'),{documentId:relative(repositoryRoot,file) as DocumentId,profile:markdownProfile});if(!parsed.ok)diagnostics.push({path:relative(repositoryRoot,file),diagnostics:parsed.diagnostics});}
const main=resolve(atlasRoot,'insights.rn'),insights=parseInsights(main),references=inspectSourceReferences(insights);
const sources=readRecords(main,'source-identity');
const changedSources=sources.filter(s=>digest(readFileSync(resolve(repositoryRoot,s.path![0]!)))!==s.digest![0]).map(s=>s.path![0]);
const counts=Object.fromEntries(['domain','origin','novelty','implementation','evidence-strength','confidence','review-verdict'].map(field=>[field,Object.fromEntries([...new Set(insights.map(i=>single(i,field)))].sort().map(value=>[value,insights.filter(i=>single(i,field)===value).length]))]));
const result={documentDigest:digest(readFileSync(main)),renownFiles:files.length,insights:insights.length,sourceFiles:sources.length,diagnostics,references,changedSources,counts};
writeFileSync(resolve(repositoryRoot,'fleet/.local/insight-atlas/atlas-verification-'+Date.now()+'.json'),JSON.stringify(result,null,2),{flag:'wx'});
process.stdout.write(JSON.stringify(result,null,2)+'\n');
if(diagnostics.length||references.length)process.exitCode=1;
