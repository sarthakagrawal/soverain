import {readFileSync,writeFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {createObserver} from './browser-observer.ts';
import {atlasRoot,repositoryRoot,digest} from '../atlas.ts';
const url=process.argv[2]??'http://127.0.0.1:8768';
const binding=Object.fromEntries(['index.html','styles.css'].map(file=>['/'+file,digest(readFileSync(resolve(atlasRoot,'renderer',file)))]));
const results:any[]=[];
for(const narrow of [false,true]){
  const target=narrow?'wf-056':'iso-001';
  const observer=await createObserver(url+'#insight/'+target,narrow?'qa-controls-phone':'qa-controls-desktop',narrow?{width:390,height:844}:{width:1360,height:960},binding);
  try{
    await observer.observe('start','viewport');
    await observer.act({kind:'key',key:'Tab'});
    const keyboard=await observer.observe('first-tab','viewport');
    const focused=await observer.page.evaluate(()=>document.activeElement?.getAttribute('aria-label'));
    const captures:Record<string,string>={};
    let citations=0;
    for(const part of ['status','limits','evidence','overview']){
      await observer.act({kind:'click',role:'button',name:`Read ${part} for ${target}`});
      const observation=await observer.observe(part,'viewport');
      captures[part]=observation.image;
      if(part==='evidence')citations=observation.receipt.citations.filter((c:any)=>c.articleId===target).length;
    }
    const overflow=await observer.page.evaluate(()=>document.documentElement.scrollWidth>innerWidth);
    results.push({narrow,focused,expectedFocus:`Read overview for ${target}`,citations,overflow,captures,errors:observer.errors,passed:focused===`Read overview for ${target}`&&citations>0&&!overflow});
  }finally{await observer.close();}
}
writeFileSync(resolve(repositoryRoot,'fleet/.local/insight-atlas/reading-controls-qa-'+Date.now()+'.json'),JSON.stringify(results,null,2),{flag:'wx'});
process.stdout.write(JSON.stringify(results)+'\n');
if(results.some(r=>!r.passed))process.exitCode=1;
