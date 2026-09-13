import {readFileSync,writeFileSync} from 'node:fs';
import {parse,validate,encode,words} from './product/src/renown.ts';
const original=readFileSync(new URL('../../../../.worktrees/trellis-research/specs/contracts/trellis-toolchain.rn',import.meta.url),'utf8');
const parsed=parse(original),bytes=Buffer.from(original);
const roots=[...parsed.graph.sequences.values()].filter(r=>r.sequence[0]===parsed.documentRootId&&!parsed.graph.ragIds.has(r.id as never));
const output=roots.map(row=>{
  const source=bytes.subarray(row.span!.startByte,row.span!.endByte).toString();
  const at=source.indexOf(' ^contract');if(at<0)throw new Error('Unexpected contract shape.');
  const content=source.slice(2,at),rags=source.slice(at,-2);
  const boundaries=words(content).map(w=>w.index),parts:string[]=[];let from=0;
  for(let i=15;i<boundaries.length;i+=15){const end=boundaries[i]!;parts.push('{<'+content.slice(from,end)+'>}');from=end;}
  parts.push('{<'+content.slice(from)+'>}');
  const result='{<'+parts.join('')+rags+'>}';validate(result);
  const after=parse(result),claim=[...after.graph.sequences.values()].find(r=>r.sequence[0]===after.documentRootId)!;
  if(claim.sequence[1]!==row.sequence[1])throw new Error('Contract literal content changed.');
  const names=(p:ReturnType<typeof parse>,row:any)=>row.sequence[2].map((id:string)=>p.graph.sequences.get(id as never)!.sequence[1]);
  if(JSON.stringify(names(parsed,row))!==JSON.stringify(names(after,claim)))throw new Error('Contract annotations changed.');
  return result;
});
const title=encode(original.slice(0,roots[0]!.span!.startByte),'title');
const result=title+output.join('\n\n')+'\n';validate(result);
writeFileSync(new URL('./stack/trellis-toolchain.rn',import.meta.url),result);
console.log('Seven contract claims retain their literal content and attached rags.');
