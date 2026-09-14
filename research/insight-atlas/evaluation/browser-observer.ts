import {mkdirSync,writeFileSync,readFileSync,realpathSync} from 'node:fs';
import {resolve} from 'node:path';
import {randomUUID} from 'node:crypto';
import {repositoryRoot,digest} from '../atlas.ts';
import {observationScope} from './observation-scope.ts';

const runtime=resolve(repositoryRoot,'fleet/.local/insight-atlas/browser-runtime/node_modules/playwright/index.mjs');
export type ReaderAction={kind:'click';role:'button'|'link'|'checkbox'|'combobox'|'tab'|'textbox'|'searchbox';name:string}|{kind:'type';name:string;value:string}|{kind:'select';name:string;value:string}|{kind:'scroll';direction:'up'|'down'}|{kind:'key';key:'Tab'|'Shift+Tab'|'Enter'|'Space'|'Escape'|'ArrowDown'|'ArrowUp'|'Home'|'End'}|{kind:'back'};
export type AssetBinding=Record<string,string>;
export function readingLocation(url:string,origin:string){
  const target=new URL(url);
  return target.origin===origin&&['/','/index.html'].includes(target.pathname)&&!target.search;
}
export function assetKey(url:string){const path=new URL(url).pathname;return path==='/'?'/index.html':path;}

export async function createObserver(url:string,persona:string,viewport={width:1360,height:960},binding?:AssetBinding){
  const permitted=new URL(url);
  if(permitted.protocol!=='http:'||!['127.0.0.1','localhost'].includes(permitted.hostname))throw new Error('only local rendered site is permitted');
  if(!readingLocation(url,permitted.origin))throw new Error('initial location is not a rendered reading route');
  const errors:string[]=[],loadedAssets:Record<string,string>={};
  const {chromium}=await import(runtime);
  const browser=await chromium.launch({executablePath:'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',headless:true,chromiumSandbox:true,args:['--no-first-run','--disable-default-apps']});
  const context=await browser.newContext({viewport,colorScheme:'light',serviceWorkers:'block'});
  await context.route('**/*',async(route:any)=>{
    const request=route.request(),target=new URL(request.url());
    if(target.origin!==permitted.origin||target.search||(request.isNavigationRequest()&&!readingLocation(target.href,permitted.origin))){
      errors.push('request outside rendered surface: '+target.pathname);await route.abort();return;
    }
    if(!binding){await route.continue();return;}
    const key=assetKey(target.href),expected=binding[key];
    if(!expected){errors.push('asset outside frozen manifest: '+key);await route.abort();return;}
    try{
      const response=await route.fetch({maxRedirects:0}),body=await response.body(),actual=digest(body);
      if(!response.ok()||actual!==expected){errors.push('served asset differs from frozen manifest: '+key);await route.abort();return;}
      loadedAssets[key]=actual;
      await route.fulfill({response,body});
    }catch(error){errors.push('asset verification failed: '+String(error));await route.abort();}
  });
  const page=await context.newPage();
  context.on('page',(other:any)=>{if(other!==page)void other.close();});
  page.on('pageerror',(error:Error)=>errors.push(error.message));
  try{await page.goto(url,{waitUntil:'networkidle'});}catch(error){await browser.close();throw error;}
  let serial=0;
  const session=randomUUID();
  let visibleControls:{role:string;name:string;options?:string[];focused?:boolean}[]=[];
  const trail:unknown[]=[];
  async function visibleCitations(){
    return await page.locator('[data-citation="source"]').evaluateAll((nodes:any[])=>nodes.flatMap(node=>{
      const text=String(node.innerText??'').trim(),style=getComputedStyle(node);
      if(text.length<12||!/:\d/.test(text)||parseFloat(style.fontSize)<14)return [];
      for(let parent=node;parent;parent=parent.parentElement){
        const css=getComputedStyle(parent);
        if(css.visibility!=='visible'||css.display==='none'||parseFloat(css.opacity)<0.99||css.filter!=='none'||css.clipPath!=='none')return [];
      }
      const rgb=(value:string)=>value.match(/[\d.]+/g)?.map(Number)??[];
      const foreground=rgb(style.color);
      if(foreground.length<3||(foreground.length>3&&foreground[3]!<0.99))return [];
      let background:number[]=[255,255,255];
      for(let parent=node;parent;parent=parent.parentElement){const color=rgb(getComputedStyle(parent).backgroundColor);if(color.length===3||color.length===4&&color[3]===1){background=color;break;}}
      const luminance=(color:number[])=>color.slice(0,3).map(v=>v/255).map(v=>v<=0.04045?v/12.92:((v+0.055)/1.055)**2.4).reduce((sum,v,i)=>sum+v*[0.2126,0.7152,0.0722][i]!,0);
      const a=luminance(foreground),b=luminance(background),contrast=(Math.max(a,b)+0.05)/(Math.min(a,b)+0.05);
      if(contrast<4.5)return [];
      const range=document.createRange();range.selectNodeContents(node);
      const rects=[...range.getClientRects()].filter(r=>r.width>0&&r.height>0);
      if(!rects.length||rects.some(r=>r.x<0||r.y<0||r.right>innerWidth||r.bottom>innerHeight||r.height<8))return [];
      for(const r of rects)for(const dx of [0.1,0.5,0.9]){
        const hit=document.elementFromPoint(r.x+r.width*dx,r.y+r.height/2);
        if(!hit||!(hit===node||node.contains(hit)))return [];
      }
      return [{articleId:node.closest('article')?.id,text,fontSize:style.fontSize,contrast,rects:rects.map(r=>({x:r.x,y:r.y,width:r.width,height:r.height}))}];
    }));
  }
  async function observe(label='page',mode:'page'|'reading-text'|'reading-accessible'|'viewport'='page'){
    if(!/^[a-z0-9-]+$/.test(label))throw new Error('invalid observation label');
    if(!readingLocation(page.url(),permitted.origin)||errors.length)throw new Error('browser surface is not eligible: '+errors.join('; '));
    if(binding&&!loadedAssets['/index.html'])throw new Error('rendered document was not bound to the frozen bytes');
    serial++;
    const dir=resolve(repositoryRoot,'fleet/.local/insight-atlas/observations',persona,session,`${String(serial).padStart(3,'0')}-${label}`);
    mkdirSync(dir,{recursive:true});
    const surface=page.locator(['page','viewport'].includes(mode)?'body':'main');
    const text=mode==='viewport'?'':await surface.innerText();
    const accessibility=mode==='viewport'?'':await surface.ariaSnapshot();
    visibleControls=[];
    for(const role of ['button','link','checkbox','combobox','tab','textbox','searchbox']){
      const controls=page.getByRole(role);
      for(let i=0;i<await controls.count();i++){
        const control=controls.nth(i);
        if(!await control.isVisible())continue;
        const box=await control.boundingBox();
        if(mode==='viewport'&&(!box||box.x+box.width<=0||box.y+box.height<=0||box.x>=viewport.width||box.y>=viewport.height))continue;
        const name=await control.getAttribute('aria-label')||await control.getAttribute('placeholder')||await control.innerText();
        const options=role==='combobox'?await control.locator('option').evaluateAll((nodes:any[])=>nodes.filter(n=>!n.disabled).map(n=>String(n.value))):undefined;
        const focused=await control.evaluate((node:any)=>node===document.activeElement);
        if(name?.trim())visibleControls.push({role,name:name.trim().replace(/\s+/g,' '),...(options?{options}:{}),focused});
      }
    }
    const content=mode==='viewport'?`Current viewport controls:\n${JSON.stringify(visibleControls)}`:mode==='reading-text'?text:mode==='reading-accessible'?accessibility:`Rendered text:\n${text}\n\nAccessible presentation:\n${accessibility}\n\nObserved controls:\n${JSON.stringify(visibleControls)}`;
    writeFileSync(resolve(dir,'visible.txt'),`Page title: ${await page.title()}\nLocation: ${page.url()}\nViewport: ${viewport.width} by ${viewport.height}\nObservation mode: ${mode}\nVisible layout content can extend below the viewport and require scrolling.\n\n${content}`);
    const citationsBefore=await visibleCitations(),scrollBefore=await page.evaluate(()=>({x:scrollX,y:scrollY}));
    await page.screenshot({path:resolve(dir,'viewport.png'),fullPage:false,animations:'disabled'});
    const citationsAfter=await visibleCitations(),scrollAfter=await page.evaluate(()=>({x:scrollX,y:scrollY}));
    const citations=JSON.stringify(citationsBefore)===JSON.stringify(citationsAfter)&&JSON.stringify(scrollBefore)===JSON.stringify(scrollAfter)?citationsAfter:[];
    const granted=observationScope(dir,persona,['visible.txt','viewport.png']);
    const visible=granted.read('visible.txt').toString();
    const screenshot=granted.read('viewport.png');
    if(!readingLocation(page.url(),permitted.origin)||errors.length)throw new Error('surface changed during capture');
    const receipt={session,url:page.url(),viewport,mode,browserVersion:browser.version(),assetBinding:binding??null,loadedAssets:{...loadedAssets},citationCapture:{before:citationsBefore,after:citationsAfter,scrollBefore,scrollAfter},citations,observationDigests:granted.observationDigests,manifest:granted.manifest,probes:granted.probes,boundary:granted.boundary,audit:granted.audit,errors:[...errors]};
    writeFileSync(resolve(dir,'receipt.json'),JSON.stringify(receipt,null,2));
    trail.push({kind:'observation',label,receipt});
    return {visible,image:resolve(dir,'viewport.png'),imageDigest:digest(screenshot),receipt};
  }
  async function act(action:ReaderAction){
    if(!action||typeof action!=='object')throw new Error('invalid action');
    const keys=Object.keys(action).sort().join(',');
    if(action.kind==='click'){
      if(persona==='keyboard-reader')throw new Error('keyboard perspective requires keyboard actions');
      if(keys!=='kind,name,role'||!visibleControls.some(c=>c.role===action.role&&c.name===action.name))throw new Error('unobserved control');
      const element=page.getByRole(action.role,{name:action.name,exact:true});
      if(await element.count()!==1||!await element.isVisible())throw new Error('ambiguous or invisible control');
      if(action.role==='link'){
        const href=await element.getAttribute('href');
        const target=new URL(href||'',page.url());
        if(target.origin!==permitted.origin||!['/','/index.html'].includes(target.pathname))throw new Error('source or external navigation denied');
      }
      await element.click();
    }else if(action.kind==='type'){
      const matches=visibleControls.filter(c=>['textbox','searchbox'].includes(c.role)&&c.name===action.name);
      if(keys!=='kind,name,value'||typeof action.value!=='string'||action.value.length>300||matches.length!==1)throw new Error('invalid text action');
      const element=page.getByRole(matches[0]!.role,{name:action.name,exact:true});
      if(persona==='keyboard-reader'){
        if(!await element.evaluate((node:any)=>node===document.activeElement))throw new Error('textbox is not focused');
        await page.keyboard.type(action.value);
      }else await element.fill(action.value);
    }else if(action.kind==='select'){
      if(persona==='keyboard-reader')throw new Error('keyboard perspective requires keyboard actions');
      if(keys!=='kind,name,value'||!visibleControls.some(c=>c.role==='combobox'&&c.name===action.name&&c.options?.includes(action.value)))throw new Error('invalid selection');
      await page.getByRole('combobox',{name:action.name,exact:true}).selectOption(action.value);
    }else if(action.kind==='scroll'){
      if(persona==='keyboard-reader')throw new Error('keyboard perspective requires keyboard actions');
      if(keys!=='direction,kind'||!['up','down'].includes(action.direction))throw new Error('invalid scroll');
      await page.mouse.wheel(0,action.direction==='down'?700:-700);
    }else if(action.kind==='key'){
      if(keys!=='key,kind'||!['Tab','Shift+Tab','Enter','Space','Escape','ArrowDown','ArrowUp','Home','End'].includes(action.key))throw new Error('key outside allowlist');
      await page.keyboard.press(action.key);
    }else if(action.kind==='back'){
      if(keys!=='kind')throw new Error('invalid back');
      await page.goBack({waitUntil:'domcontentloaded'});
    }else throw new Error('action outside closed vocabulary');
    await page.waitForTimeout(120);
    if(!readingLocation(page.url(),permitted.origin)||errors.length)throw new Error('navigation escaped permitted reading routes');
    trail.push({kind:'action',action,url:page.url()});
  }
  return {page,observe,act,trail,errors,close:()=>browser.close()};
}

if(import.meta.main){
  const url=process.argv[2],persona=process.argv[3]??'observer-probe';
  if(!url)throw new Error('local URL required');
  const observer=await createObserver(url,persona);
  try{const record=await observer.observe();process.stdout.write(JSON.stringify({image:record.image,visibleCharacters:record.visible.length,errors:observer.errors})+'\n');}finally{await observer.close();}
}
