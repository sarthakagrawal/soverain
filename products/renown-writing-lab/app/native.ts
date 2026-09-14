import {readFileSync,realpathSync} from 'node:fs';import {join,resolve} from 'node:path';import {pathToFileURL} from 'node:url';
async function surface(root:string,name:string){const dir=join(realpathSync(root),'packages',name);const pkg=JSON.parse(readFileSync(join(dir,'package.json'),'utf8'));const e=pkg.exports['.'];const entry=typeof e==='string'?e:e.bun??e.default;if(typeof entry!=='string'||!entry.startsWith('./'))throw Error('Public export missing');return import(pathToFileURL(resolve(dir,entry)).href);}
const root=process.env.SOVERAIN2_ROOT;if(!root)throw Error('SOVERAIN2_ROOT is required');
export const core=await surface(root,'renown-core');export const rnd=await surface(root,'renown-rnd');
export const dialectic=await surface(process.env.DIALECTIC_CANDIDATE_ROOT||root,'dialectic-core');
export function prose(text:string){
 const tokens=text.match(/\S+\s*/g)||[''];let chunks:string[]=[];
 for(let i=0;i<tokens.length;i+=10){const t=tokens.slice(i,i+10).join('').replace(/\{<|>}|\^/g,x=>'\\'+x);chunks.push('{<'+t+'>}');}
 while(chunks.length>12){const next=[];for(let i=0;i<chunks.length;i+=12)next.push('{<'+chunks.slice(i,i+12).join('')+'>}');chunks=next;}
 return '#!renown/1.1\n{<'+chunks.join('')+'>}\n';
}
export function validate(text:string,id:string){const count=dialectic.countUnits(text,id);if(!count.ok||count.counts.some((x:any)=>x.total>15))throw Error('Renown sequence exceeds fifteen units or is invalid');return {sequences:count.counts.length,maxUnits:Math.max(0,...count.counts.map((x:any)=>x.total))};}
export function plain(text:string,id:string){const stripped=core.stripDocument(text,{documentId:id,profile:core.markdownProfile});if(!stripped.ok)throw Error('Invalid Renown');return stripped.output;}
