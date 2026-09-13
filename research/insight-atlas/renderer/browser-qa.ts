import {createRequire} from 'node:module';
import {mkdtempSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import assert from 'node:assert/strict';
import {loadPublicAtlas} from './build.ts';
import {displayValue} from './views.ts';

const require=createRequire(import.meta.url);
const {chromium}=require('/Users/atlantic-01/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright');
const data=loadPublicAtlas();
const ids=data.cards.map(c=>c.id);
const fields=['origin','implementation','evidence-strength','novelty','confidence','review-verdict'];
const facetLabels=['Origin','Implementation','Evidence strength','Novelty','Confidence','Review verdict'];
const base='http://127.0.0.1:8768/index.html';
const output=mkdtempSync(join(tmpdir(),'soverain-renderer-facets-'));
const browser=await chromium.launch({headless:true,args:['--disable-background-networking']});
const report:{output:string;checks:unknown[];screenshots:string[]}={output,checks:[],screenshots:[]};

try{
  for(const viewport of [{width:1440,height:1000},{width:390,height:844}]){
    const context=await browser.newContext({viewport,colorScheme:'light'});
    const page=await context.newPage();const errors:string[]=[];
    page.on('pageerror',(error:Error)=>errors.push(String(error)));
    const capture=async(name:string)=>{const path=join(output,`${viewport.width}-${name}.png`);await page.screenshot({path});report.screenshots.push(path);};
    await page.goto(base+'#study/'+ids.join(','),{waitUntil:'load'});
    const observed=await page.evaluate(()=>({
      rows:[...document.querySelectorAll<HTMLTableRowElement>('.study-matrix tbody tr')].map(row=>({id:row.dataset.summaryInsight,cells:[...row.querySelectorAll<HTMLElement>('td')].map(cell=>({field:cell.dataset.field,headers:cell.getAttribute('headers'),value:cell.querySelector('.status-value')!.textContent,font:Number.parseFloat(getComputedStyle(cell.querySelector('.status-value')!).fontSize)}))})),
      caption:document.querySelector('.study-matrix caption')!.textContent,
      articles:document.querySelectorAll('article.full-card').length,
      pageOverflow:document.documentElement.scrollWidth-window.innerWidth,
      directory:[...document.querySelectorAll<HTMLElement>('[data-directory-field]')].map(section=>({
        field:section.dataset.directoryField,
        groups:[...section.querySelectorAll<HTMLElement>('[data-facet-value]')].map(group=>({value:group.dataset.facetValue,count:Number(group.querySelector<HTMLElement>('[data-facet-count]')!.dataset.facetCount),members:[...group.querySelectorAll<HTMLElement>('[data-member-insight]')].map(link=>({id:link.dataset.memberInsight,font:Number.parseFloat(getComputedStyle(link).fontSize),name:link.getAttribute('aria-label')}))})),
      })),
    }));
    assert.deepEqual(observed.rows.map((row:any)=>row.id),ids);
    assert.equal(observed.articles,ids.length);assert.ok(observed.pageOverflow<=0);
    assert.ok(observed.caption?.includes(`${ids.length} insights in this collection`));
    assert.equal(await page.getByRole('link',{name:'Open saved selection on this device',exact:true}).textContent(),'Saved selection 0');
    assert.equal(await page.getByText('Saved selection is your separate working list on this device.',{exact:true}).count(),1);
    observed.rows.forEach((row:any,i:number)=>{
      assert.deepEqual(row.cells.map((cell:any)=>cell.field),fields);
      row.cells.forEach((cell:any)=>{assert.equal(cell.value,displayValue(cell.field,data.cards[i]!.fields[cell.field]![0]!));assert.equal(cell.headers,`${row.id}--matrix-row study-column-${cell.field}`);assert.ok(cell.font>=14);});
    });
    assert.deepEqual(observed.directory.map((section:any)=>section.field),fields);
    const memberNames:string[]=[];
    observed.directory.forEach((section:any)=>{
      assert.deepEqual(section.groups.map((group:any)=>group.value),[...new Set(data.cards.map(card=>card.fields[section.field]![0]!))].sort());
      const seen:string[]=[];
      section.groups.forEach((group:any)=>{
        const expected=data.cards.filter(card=>card.fields[section.field]![0]===group.value).map(card=>card.id);
        assert.equal(group.count,expected.length);assert.deepEqual(group.members.map((member:any)=>member.id),expected);
        group.members.forEach((member:any)=>{assert.ok(member.font>=14);assert.ok(member.name?.includes(member.id));memberNames.push(member.name);});
        seen.push(...expected);
      });
      assert.deepEqual(seen.sort(),[...ids].sort());assert.equal(new Set(seen).size,ids.length);
    });
    assert.equal(new Set(memberNames).size,ids.length*fields.length);
    const cdp=await context.newCDPSession(page);
    const tree=await cdp.send('Accessibility.getFullAXTree');
    const roles=Object.fromEntries(['table','row','rowheader','columnheader','cell'].map(role=>[role,tree.nodes.filter((node:any)=>!node.ignored&&node.role?.value===role).length]));
    assert.equal(roles.table,1);assert.equal(roles.row,ids.length+1);assert.equal(roles.rowheader,ids.length);assert.equal(roles.columnheader,7);assert.equal(roles.cell,ids.length*fields.length);
    await page.getByRole('link',{name:'Browse the collection facet directory',exact:true}).click();
    assert.equal(await page.evaluate(()=>document.activeElement?.id),'study-facets-title');
    await capture('facet-directory-light');
    for(const [index,key] of fields.entries()){
      await page.getByRole('link',{name:`Browse ${facetLabels[index]} groups in this collection`,exact:true}).click();
      assert.equal(await page.evaluate(()=>document.activeElement?.id),'study-facet-'+key);
      const visibleHeading=await page.evaluate(key=>{
        const node=document.getElementById('study-facet-'+key)!;const box=node.getBoundingClientRect();const topbar=document.querySelector('.topbar')!.getBoundingClientRect();
        const hit=document.elementFromPoint(box.left+10,box.top+10);
        return {unoccluded:hit===node||node.contains(hit),gap:box.top-topbar.bottom,overflow:document.documentElement.scrollWidth-window.innerWidth};
      },key);
      assert.equal(visibleHeading.unoccluded,true);assert.ok(visibleHeading.gap>=14&&visibleHeading.gap<=18);assert.ok(visibleHeading.overflow<=0);
      if(key==='origin'||key==='novelty')await capture('facet-'+key+'-light');
    }
    const firstMember=observed.directory[0]!.groups[0]!.members[0]!;
    await page.getByRole('link',{name:firstMember.name!,exact:true}).click();
    assert.equal(await page.evaluate(()=>document.activeElement?.id),firstMember.id+'-title');
    assert.ok(page.url().includes('#study/'));
    await page.getByRole('link',{name:`Return to collection overview from insight ${firstMember.id}`,exact:true}).click();
    await page.getByRole('link',{name:'Read the collection comparison matrix',exact:true}).click();
    assert.equal(await page.evaluate(()=>document.activeElement?.id),'study-matrix-caption');
    await capture('matrix-light');
    const lightValues=await page.locator('.study-matrix .status-value').allTextContents();
    const lightDirectory=await page.locator('.facet-value').allTextContents();
    await page.getByRole('button',{name:'Switch to dark theme',exact:true}).click();
    assert.deepEqual(await page.locator('.study-matrix .status-value').allTextContents(),lightValues);
    assert.deepEqual(await page.locator('.facet-value').allTextContents(),lightDirectory);
    await capture('matrix-dark');
    await page.getByRole('link',{name:'Return to the facet directory from the comparison matrix',exact:true}).click();
    await capture('facet-directory-dark');
    await page.getByRole('link',{name:'Browse Origin groups in this collection',exact:true}).click();
    await capture('facet-origin-dark');
    await page.getByRole('button',{name:'Switch to light theme',exact:true}).click();
    const id=ids[0]!;
    await page.getByRole('link',{name:`Read complete insight ${id} ${data.cards[0]!.title} from collection overview`,exact:true}).click();
    assert.equal(await page.evaluate(()=>document.activeElement?.id),`${id}-title`);
    await capture('study-card-title');
    const sectionChecks=[];
    for(const [label,target] of [['status','status'],['limits','limits'],['evidence','evidence']] as const){
      await page.getByRole('button',{name:`Read ${label} for ${id}`,exact:true}).click();
      const position=await page.evaluate(({id,target})=>{
        const nav=document.querySelector(`#${id} .reading-navigation`)!.getBoundingClientRect();
        const content=document.getElementById(`${id}--${target}`)!.getBoundingClientRect();
        return {navigationTop:nav.top,navigationBottom:nav.bottom,targetTop:content.top,pageOverflow:document.documentElement.scrollWidth-window.innerWidth};
      },{id,target});
      assert.ok(position.targetTop>=position.navigationBottom-1);assert.ok(position.targetTop-position.navigationBottom<=18);assert.ok(position.pageOverflow<=0);sectionChecks.push({target,...position});
      await capture('study-card-'+target);
    }
    await page.getByRole('link',{name:`Return to collection overview from insight ${id}`,exact:true}).click();
    assert.equal(await page.evaluate(()=>document.activeElement?.id),'study-overview-title');
    assert.ok(page.url().includes('#study/'));
    const nextId=ids[1]!;
    await page.getByRole('link',{name:`Read complete insight ${nextId} ${data.cards[1]!.title} from collection overview`,exact:true}).click();
    const titlePosition=await page.evaluate(id=>{
      const heading=document.getElementById(id+'-title')!;const title=heading.getBoundingClientRect();
      const topbar=document.querySelector('.topbar')!.getBoundingClientRect();
      const hit=document.elementFromPoint(title.left+Math.min(20,title.width/2),title.top+10);
      return {titleTop:title.top,topbarBottom:topbar.bottom,titleUnoccluded:hit===heading||heading.contains(hit),pageOverflow:document.documentElement.scrollWidth-window.innerWidth};
    },nextId);
    assert.ok(titlePosition.titleTop>=titlePosition.topbarBottom);assert.equal(titlePosition.titleUnoccluded,true);assert.ok(titlePosition.pageOverflow<=0);
    await capture('study-next-card-title');
    const single=await context.newPage();await single.goto(base+'#insight/'+id,{waitUntil:'load'});
    assert.equal(await single.evaluate(()=>document.activeElement?.id),id+'-title');
    await single.keyboard.press('Tab');assert.equal(await single.evaluate(()=>document.activeElement?.getAttribute('aria-label')),`Read overview for ${id}`);
    const singlePath=join(output,`${viewport.width}-single-card.png`);await single.screenshot({path:singlePath});report.screenshots.push(singlePath);
    assert.deepEqual(errors,[]);
    report.checks.push({viewport,rows:observed.rows.length,articles:observed.articles,pageOverflow:observed.pageOverflow,roles,directory:observed.directory.map((section:any)=>({field:section.field,values:section.groups.length,members:section.groups.reduce((sum:number,group:any)=>sum+group.count,0)})),sectionChecks,themeFacetParity:true,directoryThemeParity:true,initialFocus:true,errors});
    await context.close();
  }
}finally{await browser.close();}
writeFileSync(join(output,'inspection.json'),JSON.stringify(report,null,2));
process.stdout.write(JSON.stringify(report,null,2)+'\n');
