import {readFileSync,writeFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {createObserver} from './browser-observer.ts';
import {atlasRoot,repositoryRoot,digest,parseInsights} from '../atlas.ts';
import {bankPath} from './build-bank.ts';
const bank=JSON.parse(readFileSync(bankPath,'utf8'));
const set=bank.sets.find((s:any)=>s.persona==='narrow-screen-reader');
const ids=set.ids as string[];
const url=(process.argv[2]??'http://127.0.0.1:8768')+'#study/'+ids.join(',');
const binding=Object.fromEntries(['index.html','styles.css'].map(file=>['/'+file,digest(readFileSync(resolve(atlasRoot,'renderer',file)))]));
const observer=await createObserver(url,'qa-study',{width:390,height:844},binding);
try{
  const observation=await observer.observe('study','reading-text');
  const graph=new Map(parseInsights(resolve(atlasRoot,'insights.rn')).map(i=>[i.id,i]));
  const missing=ids.filter(id=>!observation.visible.includes(id)||!observation.visible.includes(graph.get(id)!.title));
  const result={image:observation.image,claims:ids.length,articles:await observer.page.locator('article').count(),missing,characters:observation.visible.length,overflow:await observer.page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),errors:observer.errors};
  writeFileSync(resolve(repositoryRoot,'fleet/.local/insight-atlas/study-qa-'+Date.now()+'.json'),JSON.stringify(result,null,2),{flag:'wx'});
  process.stdout.write(JSON.stringify(result)+'\n');
  if(missing.length||result.overflow||result.errors.length)process.exitCode=1;
}finally{await observer.close();}
