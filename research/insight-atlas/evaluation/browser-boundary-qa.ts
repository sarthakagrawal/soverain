import {readFileSync,writeFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {atlasRoot,repositoryRoot,digest} from '../atlas.ts';
import {createObserver} from './browser-observer.ts';
const url=process.argv[2]??'http://127.0.0.1:8768';
const binding=Object.fromEntries(['index.html','styles.css'].map(file=>['/'+file,digest(readFileSync(resolve(atlasRoot,'renderer',file)))]));
const checks:Record<string,boolean>={};
try{await createObserver(url,'qa-wrong-asset',undefined,{...binding,'/index.html':'0'.repeat(64)});checks.wrongAssetRejected=false;}catch{checks.wrongAssetRejected=true;}
const observer=await createObserver(url+'#overview','qa-boundary',undefined,binding);
try{
  const first=await observer.observe('bound-overview','viewport');
  const controls=JSON.parse(first.visible.split('Current viewport controls:\n')[1]!);
  const search=controls.find((c:any)=>c.role==='searchbox');
  await observer.act({kind:'type',name:search.name,value:'iso-001'});
  await observer.observe('search-results','viewport');
  await observer.act({kind:'scroll',direction:'down'});
  const results=await observer.observe('search-results-visible','viewport');
  const entries=JSON.parse(results.visible.split('Current viewport controls:\n')[1]!);
  const link=entries.find((c:any)=>c.role==='link'&&c.name.startsWith('Read full analysis of iso-001'));
  await observer.act({kind:'click',role:'link',name:link.name});
  checks.searchAndOpen=new URL(observer.page.url()).hash==='#insight/iso-001';
  const light=await observer.page.locator('main').innerText();
  await observer.observe('card','viewport');
  await observer.act({kind:'click',role:'button',name:'Switch to dark theme'});
  checks.themePreservesText=light===await observer.page.locator('main').innerText();
  await observer.observe('dark','viewport');
  await observer.act({kind:'click',role:'button',name:'Show source evidence for iso-001'});
  const sources=await observer.observe('citations','viewport');
  checks.citationCaptured=sources.receipt.citations.some((c:any)=>c.articleId==='iso-001');
  if(!checks.citationCaptured)process.stdout.write(JSON.stringify({citationStyles:await observer.page.locator('[data-citation="source"]').evaluateAll((nodes:any[])=>nodes.map(n=>({text:n.innerText,fontSize:getComputedStyle(n).fontSize,color:getComputedStyle(n).color,opacity:getComputedStyle(n).opacity,rect:n.getBoundingClientRect().toJSON(),background:getComputedStyle(n.closest('article')).backgroundColor})) )})+'\n');
  await observer.page.locator('[data-citation="source"]').evaluateAll((nodes:any[])=>nodes.forEach(n=>n.style.opacity='0'));
  const invisible=await observer.observe('invisible-citations','viewport');
  checks.invisibleCitationRejected=invisible.receipt.citations.length===0;
  await observer.page.evaluate(()=>setTimeout(()=>{location.href='/styles.css';},180));
  await observer.page.waitForTimeout(350);
  try{await observer.observe('delayed-navigation','viewport');checks.delayedRawNavigationRejected=false;}catch{checks.delayedRawNavigationRejected=true;}
  writeFileSync(resolve(repositoryRoot,'fleet/.local/insight-atlas/browser-boundary-qa-'+Date.now()+'.json'),JSON.stringify({checks,trail:observer.trail},null,2),{flag:'wx'});
  process.stdout.write(JSON.stringify({checks,passed:Object.values(checks).every(Boolean),image:sources.image})+'\n');
  if(!Object.values(checks).every(Boolean))process.exitCode=1;
}finally{await observer.close();}
