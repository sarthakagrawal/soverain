import {test,expect} from 'bun:test';
import {readFileSync} from 'node:fs';
import {expectedDigest,loadPublicAtlas,observedDigest,researchFreezeMatches} from './build.ts';
import {requiredFields,repeatedFields} from '../atlas.ts';
import {escapeHTML,emptyFilters,filterCards,parseIds,safeJSON,studyPaths,explicitTypeReference} from './model.ts';
import {fullCard,displayValue,reading,typeResults,coverageResults,sourceResults,studyOverview,studyFacetDirectory} from './views.ts';

const rendererReason=`{<Insight Atlas renderer checks skipped because current insights.rn digest ${observedDigest} differs from reviewed freeze ${expectedDigest}; a new research review must authorize rebuilding. ^skip ^reason ^review-freeze>}`;
const rendererTest=researchFreezeMatches?test:test.skip;
if(!researchFreezeMatches)console.log(rendererReason);
const data=researchFreezeMatches?loadPublicAtlas():(undefined as never);
const state=()=>({filters:emptyFilters(),page:1,selected:new Set<string>(),sort:'subject',query:'',appendixPage:1,kind:'',visibility:''});

rendererTest('the frozen atlas provides complete one-to-one public review coverage',()=>{
  expect(data.cards).toHaveLength(148);
  expect(Object.keys(data.reviews)).toHaveLength(148);
  expect(data.types).toHaveLength(1954);
  expect(data.coverage).toHaveLength(137);
  expect(data.sources).toHaveLength(182);
  expect(data.cards.flatMap(c=>c.fields['test-fact']??[])).toHaveLength(456);
});

rendererTest('every full card exposes all authored fields and all substantive values',()=>{
  for(const card of data.cards){
    const html=fullCard(data,card,new Set());
    expect(html).toContain(`<article class="full-card" id="${card.id}"`);
    for(const key of [...requiredFields,...repeatedFields]){
      expect(html).toContain(`data-field="${key}"`);
      for(const raw of card.fields[key]??[]){
        if(key==='source'){
          const parts=raw.split('|');for(const part of parts)expect(html).toContain(escapeHTML(part.trim()));
        }else if(key==='prior-art'){
          const match=/^(https?:\/\/\S+)\s*\|?\s*([\s\S]*)$/.exec(raw);
          if(match){expect(html).toContain(escapeHTML(match[1]!));if(match[2])expect(html).toContain(escapeHTML(match[2]));}
          else expect(html).toContain(escapeHTML(raw));
        }else expect(html).toContain(escapeHTML(displayValue(key,raw)));
      }
    }
    for(const review of data.reviews[card.id]!){
      if(review.text)expect(html).toContain(escapeHTML(review.text));
      else for(const [key,values] of Object.entries(review.fields))for(const raw of values)expect(html).toContain(escapeHTML(displayValue(key,raw)));
    }
    expect(html.indexOf('data-field="plain-language"')).toBeLessThan(html.indexOf('data-field="mechanism"'));
    expect(html.indexOf('data-field="limitation"')).toBeLessThan(html.indexOf('data-field="mechanism"'));
    expect((html.match(/data-citation="source"/g)??[])).toHaveLength(card.fields.source!.length);
    expect(html).not.toContain('<details');
  }
});

rendererTest('a study collection preserves complete cards in its chosen order',()=>{
  const ids=['me-015','iso-005','rn-025'];const html=reading(data,ids,state(),true);
  let last=-1;
  for(const id of ids){const start=html.indexOf(`<article class="full-card" id="${id}"`);expect(start).toBeGreaterThan(last);last=start;expect(html).toContain(`Return to collection overview from insight ${id}`);}
  expect((html.match(/data-field="falsifier"/g)??[])).toHaveLength(3);
  expect((html.match(/data-field="test-fact"/g)??[])).toHaveLength(3);
  expect(html).not.toContain('<details');
});

rendererTest('the study matrix gives every selected card one semantic row and six labeled cells in order',()=>{
  const ids=data.cards.map(c=>c.id).reverse();const html=studyOverview(data,ids);
  expect(html).toContain('class="study-matrix" role="table"');
  expect(html).toContain(`${ids.length} insights in this collection · ${ids.length} complete rows`);
  const fields=['origin','implementation','evidence-strength','novelty','confidence','review-verdict'];
  for(const field of fields)expect(html).toContain(`role="columnheader" scope="col" id="study-column-${field}"`);
  let last=-1;
  for(const id of ids){
    const card=data.cards.find(c=>c.id===id)!;const start=html.indexOf(`data-summary-insight="${id}"`);expect(start).toBeGreaterThan(last);last=start;
    const next=html.indexOf('</tr>',start);const row=html.slice(start,next);
    expect(row).toContain(`href="#insight/${id}"`);expect(row).toContain(`data-target="${id}-title"`);
    expect(row).toContain(escapeHTML(displayValue('domain',card.fields.domain![0]!)));
    expect(row).toContain(`role="rowheader" scope="row" id="${id}--matrix-row"`);
    let previousCell=-1;
    for(const field of fields){
      expect(row).toContain(`role="cell" data-field="${field}" headers="${id}--matrix-row study-column-${field}"`);
      expect(row).toContain(escapeHTML(displayValue(field,card.fields[field]![0]!)));
      const cell=row.indexOf(`data-field="${field}"`);expect(cell).toBeGreaterThan(previousCell);previousCell=cell;
    }
  }
  expect((html.match(/data-summary-insight=/g)??[])).toHaveLength(ids.length);
});

rendererTest('every full card connects the four reading destinations and lower-section returns',()=>{
  for(const card of data.cards){
    const html=fullCard(data,card,new Set());
    for(const key of ['overview','status','limits','evidence']){
      expect(html).toContain(`aria-label="Read ${key} for ${card.id}"`);
      expect(html).toContain(`data-target="${card.id}--${key}"`);
      expect(html).toContain(`id="${card.id}--${key}"`);
    }
    expect(html.indexOf(`id="${card.id}-title"`)).toBeLessThan(html.indexOf(`id="${card.id}--nav-overview"`));
    expect(html.indexOf(`id="${card.id}--nav-evidence"`)).toBeLessThan(html.indexOf('data-action="select"'));
    expect((html.match(/data-action="return-reading"/g)??[])).toHaveLength(6);
    expect(html).toContain(`Return to overview and reading navigation for ${card.id} from Evidence and source traces`);
  }
});

rendererTest('the facet directory partitions only the current collection completely for every independent field',()=>{
  const fields=['origin','implementation','evidence-strength','novelty','confidence','review-verdict'];
  const collections=[data.cards.map(c=>c.id).reverse(),data.cards.filter((_,index)=>index%11===0).map(c=>c.id).reverse(),[data.cards.at(-1)!.id]];
  for(const ids of collections){
    const cards=ids.map(id=>data.cards.find(c=>c.id===id)!);const html=studyFacetDirectory(data,ids);
    expect(html).toContain(`all ${ids.length} insights in this collection`);
    expect(html).toContain('Combine conditions with AND:');expect(html).toContain('Exclude a category:');
    expect(html).not.toContain('<details');
    expect((html.match(/data-member-insight=/g)??[])).toHaveLength(ids.length*fields.length);
    for(const key of fields){
      const start=html.indexOf(`data-directory-field="${key}"`);expect(start).toBeGreaterThan(-1);
      const block=html.slice(start,html.indexOf('</section>',start));
      const groups=[...block.matchAll(/<div class="facet-value" data-field="([^"]+)" data-facet-value="([^"]+)">([\s\S]*?)<\/div>/g)];
      expect(groups.map(group=>group[2])).toEqual([...new Set(cards.map(card=>card.fields[key]![0]!))].sort());
      const seen:string[]=[];
      for(const group of groups){
        const raw=group[2]!;const members=cards.filter(card=>card.fields[key]![0]===raw);const body=group[3]!;
        expect(group[1]).toBe(key);expect(body).toContain(escapeHTML(displayValue(key,raw)));
        expect(body).toContain(`data-facet-count="${members.length}"`);
        const observed=[...body.matchAll(/data-member-insight="([^"]+)"/g)].map(match=>match[1]!);
        expect(observed).toEqual(members.map(card=>card.id));seen.push(...observed);
        for(const card of members){expect(body).toContain(`href="#insight/${card.id}"`);expect(body).toContain(`data-target="${card.id}-title"`);}
      }
      expect(seen.sort()).toEqual([...ids].sort());
      expect(new Set(seen).size).toBe(ids.length);
    }
  }
});

rendererTest('search reaches mechanisms, examples, evidence, and separate status filters',()=>{
  for(const card of data.cards){
    for(const field of ['title','plain-language','mechanism','example','glossary','source']){
      const q=card.fields[field]![0]!;const filters={...emptyFilters(),q};expect(filterCards(data.cards,filters).some(c=>c.id===card.id)).toBe(true);
    }
  }
  const filters={...emptyFilters(),domain:'renown',implementation:'proposed',novelty:'contradicted-claim'};
  const result=filterCards(data.cards,filters);expect(result.length).toBeGreaterThan(0);
  expect(result.every(c=>c.fields.domain![0]==='renown'&&c.fields.implementation![0]==='proposed'&&c.fields.novelty![0]==='contradicted-claim')).toBe(true);
  expect(filterCards(data.cards,{...emptyFilters(),q:'zzzzzz-no-matching-insight-zzzzzz'})).toHaveLength(0);
  expect(filterCards(data.cards,emptyFilters())).toHaveLength(148);
});

rendererTest('route identifiers are exact and invalid collections fail closed',()=>{
  expect(parseIds('rn-001,iso-005,rn-001',data.cards).ids).toEqual(['rn-001','iso-005']);
  for(const raw of ['','rn-999','RN-001',' rn-001','rn-001,','rn-001,<script>','%ZZ','%3Cscript%3E','../insights.rn','__proto__']){
    expect(parseIds(raw,data.cards).error).toBeTruthy();expect(parseIds(raw,data.cards).ids).toEqual([]);
  }
  for(const path of studyPaths)expect(parseIds(path.ids.join(','),data.cards).error).toBeUndefined();
});

rendererTest('type-reference links require an explicit declaration name and source',()=>{
  expect(explicitTypeReference('Sequence, Rag from package; packages/example/types.ts:35-99.','Sequence','packages/example/types.ts')).toBe(true);
  expect(explicitTypeReference('RagSequence from package; packages/example/types.ts:35-99.','Sequence','packages/example/types.ts')).toBe(false);
  expect(explicitTypeReference('Sequence from package; packages/other/types.ts:35-99.','Sequence','packages/example/types.ts')).toBe(false);
});

rendererTest('source text cannot become executable HTML or end the JSON script',()=>{
  const hostile='</script><script>alert("x")</script><img src=x onerror=alert(1)>&\u2028\u2029';
  const encoded=safeJSON({hostile});expect(encoded).not.toContain('<');expect(JSON.parse(encoded).hostile).toBe(hostile);
  const card=structuredClone(data.cards[0]!);card.fields['plain-language']=[hostile];card.fields['prior-art']=['javascript:alert(1) | hostile scheme'];card.fields['test-fact']=['repeat-sentinel','repeat-sentinel','repeat-sentinel'];
  const html=fullCard(data,card,new Set());expect(html).toContain(escapeHTML(hostile));expect(html).not.toContain('<img');expect(html).not.toContain('<script');expect(html).not.toContain('href="javascript:');
  expect((html.match(/repeat-sentinel/g)??[])).toHaveLength(3);
});

rendererTest('appendix queries and pagination retain searchable complete records',()=>{
  for(const [records,render,key] of [[data.types,typeResults,'name'],[data.coverage,coverageResults,'id'],[data.sources,sourceResults,'path']] as const){
    const firstRecord=records[0]!;const s={...state(),query:firstRecord.fields[key]![0]!};
    expect(render(data,s)).toContain(escapeHTML(firstRecord.fields[key]![0]!));
    const absent={...state(),query:'zzzzzzzz-no-record-zzzzzzzz'};expect(render(data,absent)).toContain('empty-state');
    const page={...state(),appendixPage:99999};render(data,page);expect(page.appendixPage).toBeLessThan(99999);
  }
});

rendererTest('repeated appendix links identify their owning records',()=>{
  const linked=new Map<string,typeof data.coverage>();
  for(const record of data.coverage)for(const id of record.fields['covered-by']??[]){const owners=linked.get(id)??[];owners.push(record);linked.set(id,owners);}
  const [id,owners]=[...linked].find(([,owners])=>owners.length>1)!;
  const html=coverageResults({...data,coverage:owners},{...state(),query:id});
  for(const owner of owners)expect(html).toContain(escapeHTML('from earlier claim '+owner.fields.id![0]!));
  const names=[...html.matchAll(/aria-label="(Open insight [^"]+)"/g)].map(m=>m[1]!);
  expect(new Set(names).size).toBe(names.length);
  for(const rendered of [typeResults(data,state()),sourceResults(data,state())]){
    const links=[...rendered.matchAll(/aria-label="(Open insight [^"]+)"/g)].map(m=>m[1]!);
    expect(new Set(links).size).toBe(links.length);
  }
});

test('the shipped reader has no external asset or connection dependency',()=>{
  const html=readFileSync(new URL('./index.html',import.meta.url),'utf8');
  expect(html).toContain("connect-src 'none'");
  expect(html).not.toMatch(/<(?:script|link|img)[^>]+(?:src|href)="https?:/i);
  expect(html).not.toMatch(/<script[^>]+src=/i);
  expect(html).not.toContain('sourceMappingURL=');
  expect(html).toContain('id="atlas-data" type="application/json"');
});
