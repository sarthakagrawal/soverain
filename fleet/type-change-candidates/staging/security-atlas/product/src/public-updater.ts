import { mkdir, readFile, rename, writeFile, realpath } from 'node:fs/promises';
import { resolve } from 'node:path';
import { loadCorpus } from './corpus.ts';
import { encode, decode, digest, type Value } from './renown.ts';

export async function fetchPublic(url: string, fetcher: typeof fetch = fetch) {
  const parsed = new URL(url);
  if (parsed.protocol !== 'https:' || parsed.username || parsed.password || parsed.search) throw new Error('Invalid public source URL.');
  const response = await fetcher(parsed, { redirect: 'error', credentials: 'omit', referrerPolicy: 'no-referrer', headers: { Accept: 'text/html,text/plain,application/pdf', 'User-Agent': 'SecurityAtlas-PublicResearch/1' }, signal: AbortSignal.timeout(12000) });
  if (!response.ok) throw new Error('Source returned status ' + response.status);
  const reader = response.body?.getReader(); if (!reader) throw new Error('Source returned no body.');
  const chunks: Uint8Array[] = []; let size = 0;
  while (true) { const part = await reader.read(); if (part.done) break; size += part.value.length; if (size > 300000) { await reader.cancel(); throw new Error('Source exceeds the staged retrieval limit.'); } chunks.push(part.value); }
  const bytes = Buffer.concat(chunks);
  const type = response.headers.get('content-type') ?? 'unknown';
  return { retrieved: new Date().toISOString(), etag: response.headers.get('etag'), contentType: type, digest: digest(bytes),
    source: /html|text/.test(type) ? new TextDecoder('utf8',{fatal:true}).decode(bytes) : null,
    limitation: /html|text/.test(type) ? 'Untrusted source bytes. Publication date, applicability, source changes and concepts require review.' : 'Binary source was fingerprinted; textual extraction and review remain pending.' };
}
if (import.meta.main) {
  const supplied=process.env.ATLAS_PUBLIC_ROOT; if(!supplied)throw new Error('Public staging root is required.');
  await mkdir(supplied,{recursive:true,mode:0o700}); const root=await realpath(supplied); if(root!==resolve(supplied))throw new Error('Public staging cannot escape its directory.');
  const schedule=resolve(root,'schedule.rn');
  try {const previous=decode(await readFile(schedule,'utf8')) as {next:number};if(previous.next>Date.now())process.exit(0);}catch{}
  const corpus=await loadCorpus();const results=[];
  for(const source of corpus.evidence){
    let update: Value;
    try{update={id:source.id,url:source.url,status:'draft',...await fetchPublic(source.url)};}catch(error){update={id:source.id,url:source.url,status:'unresolved',retrieved:new Date().toISOString(),error:error instanceof Error?error.message:'Retrieval failed.'};}
    const name=source.id+'-'+new Date().toISOString().slice(0,10)+'.rn';const temp=resolve(root,name+'.pending');
    await writeFile(temp,encode(update,'research-draft'),{mode:0o600});await rename(temp,resolve(root,name));results.push({id:source.id,status:(update as any).status});
  }
  await writeFile(schedule,encode({last:Date.now(),next:Date.now()+86400000,results},'public-update-schedule'),{mode:0o600});
}
