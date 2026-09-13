import type {Insight} from '../atlas.ts';
import {type AtlasData,type Filters,type PublicRecord,domainNames,domainDescriptions,escapeHTML as e,first,value,human,labels,valueLabels,meanings,filterFields,filterCards,studyPaths,explicitTypeReference} from './model.ts';

export interface ViewState { filters: Filters; page: number; selected: Set<string>; sort: string; query: string; appendixPage: number; kind: string; visibility: string; }
export const displayValue = (field: string, text: string) => field === 'domain' ? domainNames[text] ?? human(text) : valueLabels[text] ?? text;
const text = (s: string) => `<p>${e(s)}</p>`;
const number = (n: number) => n.toLocaleString('en-US');
const byId = (data: AtlasData,id: string) => data.cards.find(c=>c.id===id)!;
const route = (kind: string, ids: string[]) => `#${kind}/${ids.join(',')}`;
export const overviewHref = (f: Filters) => {
  const p = new URLSearchParams();
  for(const [k,v] of Object.entries(f)) if(v) p.set(k,v);
  return '#overview'+(p.size?'?'+p.toString():'');
};

export function selectionButton(card: Insight, selected: Set<string>, compact=false): string {
  const on=selected.has(card.id);
  return `<button class="select-button${on?' chosen':''}" type="button" data-action="select" data-id="${e(card.id)}" aria-pressed="${on}" aria-label="${on?'Remove':'Select'} ${e(card.id)} ${e(card.title)} ${on?'from':'for'} comparison or study"><span aria-hidden="true">${on?'✓':'+'}</span> <span class="select-label">${on?'Selected':compact?'Select':'Add to study'}</span></button>`;
}

export function cardLink(data: AtlasData,id: string,context=''): string {
  const card=data.cards.find(c=>c.id===id);
  return card ? `<a href="#insight/${e(id)}" aria-label="Open insight ${e(id)} ${e(card.title)}${context?' from '+e(context):''}"><span class="mono">${e(id)}</span> ${e(card.title)}</a>` : `<span class="unresolved">Unresolved insight: ${e(id)}</span>`;
}

function relationContent(data: AtlasData,s: string): string {
  const ids=[...new Set(s.match(/\b[a-z]+(?:-[a-z]+)*-\d+\b/g)??[])];
  return `${text(s)}${ids.length?`<ul class="related-links">${ids.map(id=>`<li>${cardLink(data,id)}</li>`).join('')}</ul>`:''}`;
}

function priorArt(s: string): string {
  const match=/^(https?:\/\/\S+)\s*\|?\s*([\s\S]*)$/.exec(s);
  if(!match) return text(s);
  let url: URL;
  try{url=new URL(match[1]!);}catch{return text(s);}
  if(!['https:','http:'].includes(url.protocol)||url.username||url.password) return text(s);
  return `<p><a href="${e(url.href)}" target="_blank" rel="noopener noreferrer" aria-label="Open primary source ${e(match[1]!)} in a new tab">${e(match[1]!)}</a>${match[2]?` <span class="citation-divider">|</span> ${e(match[2])}`:''}</p>`;
}

function sourceContent(data: AtlasData,s: string): string {
  const split=s.indexOf('|');
  const location=(split<0?s:s.slice(0,split)).trim();
  const proposition=split<0?'':s.slice(split+1).trim();
  const path=location.replace(/:[\d,-]+$/,'');
  const identity=data.sources.find(r=>first(r,'path')===path);
  return `<p><span class="source-location" data-citation="source">${e(location)}</span>${proposition?` <span class="citation-divider">|</span> ${e(proposition)}`:''}</p>${identity?`<a class="small-link" href="#sources?query=${encodeURIComponent(path)}" aria-label="Inspect frozen source identity for ${e(path)}">Inspect source identity <span aria-hidden="true">↗</span></a>`:'<p class="support-note">No separate source-identity record is included for this citation.</p>'}`;
}

function fieldContent(data: AtlasData,field: string,values: string[]): string {
  const content=(s: string) => field==='source'?sourceContent(data,s):field==='prior-art'?priorArt(s):field==='relation'?relationContent(data,s):field==='prior-claim'?`<p><a href="#coverage?query=${encodeURIComponent(s)}" aria-label="Find earlier claim ${e(s)} in the legacy crosswalk">${e(s)}</a></p>`:text(displayValue(field,s));
  if(!values.length)return '<p class="support-note">No value authored for this optional field.</p>';
  return values.length>1?`<ol class="value-list ${field==='test-fact'?'checkpoints':''}">${values.map(s=>`<li>${content(s)}</li>`).join('')}</ol>`:content(values[0]!);
}

function field(data: AtlasData,card: Insight,key: string,heading=4): string {
  return `<div class="field" data-field="${e(key)}"><h${heading}>${e(labels[key]??human(key))}</h${heading}>${fieldContent(data,key,card.fields[key]??[])}</div>`;
}

function statuses(card: Insight,withMeaning=false): string {
  return `<dl class="status-grid${withMeaning?' detailed-status':''}">${['implementation','novelty','evidence-strength','origin','confidence','review-verdict'].map(key=>`<div data-field="${key}"><dt>${e(labels[key]!)}</dt><dd><span class="status-value ${e(value(card,key))}">${e(displayValue(key,value(card,key)))}</span>${withMeaning&&meanings[value(card,key)]?`<p class="status-meaning">${e(meanings[value(card,key)]!)}</p>`:''}</dd></div>`).join('')}</dl>`;
}

function jumpButton(card: Insight,id: string,label: string): string {
  return `<button class="text-button" type="button" data-action="jump" data-target="${e(card.id+'--'+id)}" aria-label="Jump to ${e(label)} in ${e(card.id)}">${e(label)}</button>`;
}

function readingNavigation(card: Insight,collectionHref=''): string {
  return `<nav class="reading-navigation" aria-label="Reading navigation for insight ${e(card.id)}"><span class="reading-navigation-context"><span class="mono">${e(card.id)}</span> ${collectionHref?`<a class="study-overview-return" href="${e(collectionHref)}" data-action="jump" data-target="study-overview-title" aria-label="Return to collection overview from insight ${e(card.id)}">Collection overview ↑</a>`:'<span>Read this insight</span>'}</span><div class="reading-navigation-controls">${[['overview','Overview'],['status','Status'],['limits','Limits'],['evidence','Evidence']].map(([id,label])=>`<button type="button" id="${e(card.id)}--nav-${id}" data-action="read-section" data-target="${e(card.id)}--${id}" aria-controls="${e(card.id)}--${id}" aria-label="Read ${label!.toLowerCase()} for ${e(card.id)}">${label}</button>`).join('')}</div></nav>`;
}

function returnToReading(card: Insight,context: string): string {
  return `<div class="reading-return"><button class="text-button" type="button" data-action="return-reading" data-id="${e(card.id)}" aria-label="Return to overview and reading navigation for ${e(card.id)} from ${e(context)}">↑ Back to overview</button><span>Overview · Status · Limits · Evidence</span></div>`;
}

function group(data: AtlasData,card: Insight,id: string,title: string,keys: string[]): string {
  return `<section class="analysis-group" aria-labelledby="${e(card.id+'--'+id)}"><h3 id="${e(card.id+'--'+id)}" tabindex="-1">${e(title)}</h3>${returnToReading(card,title)}${keys.map(k=>field(data,card,k)).join('')}</section>`;
}

export function fullCard(data: AtlasData,card: Insight,selected: Set<string>,collectionHref=''): string {
  const reviews=data.reviews[card.id]??[];
  return `<article class="full-card" id="${e(card.id)}" aria-labelledby="${e(card.id)}-title">
    <header class="article-header"><div class="eyebrow"><span data-field="id">${e(card.id)}</span><span aria-hidden="true"> / </span><span data-field="domain">${e(domainNames[value(card,'domain')]!)}</span></div>
    <h2 id="${e(card.id)}-title" data-field="title" tabindex="-1">${e(card.title)}</h2></header>
    ${readingNavigation(card,collectionHref)}
    <div class="article-actions article-utilities">${selectionButton(card,selected)}<button class="text-button" type="button" data-action="jump" data-target="${e(card.id)}--evidence" aria-label="Show source evidence for ${e(card.id)}">Sources ↓</button><button class="text-button" type="button" data-action="copy-link" data-id="${e(card.id)}" aria-label="Copy reading link for ${e(card.id)} ${e(card.title)}">Copy insight link</button><a href="#guide" aria-label="Understand the research status labels for ${e(card.id)}">About these labels</a></div>
    <div class="opening-explanation" id="${e(card.id)}--overview" tabindex="-1" role="region" aria-label="Plain-language overview of insight ${e(card.id)}">${field(data,card,'plain-language',3)}</div>
    <div class="limitation" id="${e(card.id)}--limits" tabindex="-1" role="region" aria-label="Main limitation of insight ${e(card.id)}">${field(data,card,'limitation',3)}</div>
    <section class="claim-status" id="${e(card.id)}--status" tabindex="-1" aria-label="Independent status labels for ${e(card.id)}"><h3 class="status-heading">Independent research status</h3>${statuses(card,true)}<p class="support-note">Reviewer confidence is qualitative confidence in this bounded characterization, not a calibrated probability. Review verdicts record the analysis; they are not institutional endorsements.</p></section>
    <nav class="article-jumps" aria-label="Sections in insight ${e(card.id)}">${[['mechanism','Mechanism & use'],['comparison','Novelty & prior art'],['evidence','Evidence'],['test','Challenge the claim'],['design','Design'],['review','Review & checkpoints']].map(([id,label])=>jumpButton(card,id!,label!)).join('')}</nav>
    <div class="reading-body">
    ${group(data,card,'mechanism','Mechanism and use',['claim','mechanism','relevance','applicability','non-applicability','example','counterexample'])}
    ${group(data,card,'comparison','Novelty and prior art',['novelty-basis','prior-art-gap','prior-art'])}
    ${group(data,card,'evidence','Evidence and source traces',['source','type-reference','relation','prior-claim'])}
    ${group(data,card,'test','Challenge the claim',['falsifier','next-experiment','prerequisites','glossary'])}
    ${group(data,card,'design','Implications for design',['design-implication','visual-model','interaction'])}
    <section class="analysis-group" aria-labelledby="${e(card.id)}--review"><h3 id="${e(card.id)}--review" tabindex="-1">Review and learning checkpoints</h3>${returnToReading(card,'Review and learning checkpoints')}
    ${field(data,card,'reviewer')}${field(data,card,'test-fact')}
    <div class="review-records"><h4>Per-insight review record</h4><p class="support-note">The complete public reviewer record is reproduced below. Challenges describe ways to contest a claim, not established findings.</p>${reviews.map(r=>`<section class="review-record" aria-label="Review recorded at research line ${r.line}">${r.text?text(r.text):Object.entries(r.fields).map(([k,vs])=>`<div class="field" data-review-field="${e(k)}"><h5>${e(labels[k]??human(k))}</h5>${fieldContent(data,k,vs)}</div>`).join('')}<p class="research-location">Review location: insights.rn:${r.line}</p></section>`).join('')}</div></section>
    </div><footer class="article-footer"><p class="research-location">Research location: ${e(card.file)}:${card.line}<br>Frozen on 8 September 2026. Evidence characterizes the surveyed version.</p><button class="text-button" type="button" data-action="jump" data-target="${e(card.id)}-title" aria-label="Back to the beginning of insight ${e(card.id)}">Back to insight title ↑</button></footer>
  </article>`;
}

function matchingExcerpt(card: Insight,q: string): string {
  const term=q.trim().toLocaleLowerCase('en').split(/\s+/)[0];
  if(!term)return '';
  for(const [key,values] of Object.entries(card.fields)){
    for(const s of values){const at=s.toLocaleLowerCase('en').indexOf(term);if(at<0)continue;
      const start=Math.max(0,at-65),end=Math.min(s.length,at+term.length+135);
      return `<p class="match-excerpt"><span class="match-label">Matched in ${e(labels[key]??human(key))}</span>${start?'…':''}${e(s.slice(start,at))}<mark>${e(s.slice(at,at+term.length))}</mark>${e(s.slice(at+term.length,end))}${end<s.length?'…':''}</p>`;
    }
  }
  return '';
}

function previewCard(data: AtlasData,card: Insight,state: ViewState): string {
  return `<article class="preview-card" id="${e(card.id)}"><div class="preview-top"><span class="eyebrow"><span data-field="id">${e(card.id)}</span> / <span data-field="domain">${e(domainNames[value(card,'domain')]!)}</span></span>${selectionButton(card,state.selected,true)}</div><h3 data-field="title"><a href="#insight/${e(card.id)}" aria-label="Open insight ${e(card.id)} ${e(card.title)}">${e(card.title)}</a></h3><div class="preview-explanation" data-field="plain-language">${text(value(card,'plain-language'))}</div><div class="preview-limit" data-field="limitation"><h4>Main limitation</h4>${text(value(card,'limitation'))}</div>${statuses(card)}${matchingExcerpt(card,state.filters.q)}<a class="read-link" href="#insight/${e(card.id)}" aria-label="Read full analysis of ${e(card.id)} ${e(card.title)}">Read full analysis <span aria-hidden="true">↗</span></a></article>`;
}

function options(values: readonly string[],selected: string,key: string): string {
  return values.map(v=>`<option value="${e(v)}"${selected===v?' selected':''}>${e(displayValue(key,v))}</option>`).join('');
}

export function pagination(page: number,total: number,size: number,context: string): string {
  const pages=Math.ceil(total/size);if(pages<2)return '';
  return `<nav class="pagination" aria-label="${e(context)} pages"><button type="button" data-action="page" data-context="${e(context)}" data-page="${page-1}"${page<=1?' disabled':''} aria-label="Previous page of ${e(context)}">← Previous</button><span>Page <strong>${page}</strong> of ${pages}</span><button type="button" data-action="page" data-context="${e(context)}" data-page="${page+1}"${page>=pages?' disabled':''} aria-label="Next page of ${e(context)}">Next →</button></nav>`;
}

export function catalogResults(data: AtlasData,state: ViewState): string {
  const cards=filterCards(data.cards,state.filters);
  const rank=Object.keys(domainNames);
  cards.sort((a,b)=>state.sort==='title'?a.title.localeCompare(b.title,'en'):state.sort==='id'?a.id.localeCompare(b.id,'en'):rank.indexOf(value(a,'domain'))-rank.indexOf(value(b,'domain'))||a.id.localeCompare(b.id,'en'));
  state.page=Math.max(1,Math.min(state.page,Math.ceil(cards.length/12)||1));
  const active=Object.entries(state.filters).filter(([,v])=>v);
  const chips=active.length?`<div class="filter-chips" aria-label="Active insight filters">${active.map(([key,val])=>`<button type="button" data-action="clear-filter" data-field-name="${e(key)}" aria-label="Clear ${e(key==='q'?'search':labels[key]??key)} filter ${e(displayValue(key,val))}">${e(key==='q'?'Search':labels[key]??key)}: ${e(displayValue(key,val))} <span aria-hidden="true">×</span></button>`).join('')}<button class="text-button" type="button" data-action="reset" aria-label="Reset search and all insight filters">Reset all</button></div>`:'';
  return `<div class="results-top"><p class="result-count" role="status" aria-live="polite"><strong>${cards.length}</strong> of ${data.cards.length} insights${active.length?' match your selection':''}</p><label class="sort-control">Order<select id="catalog-sort" aria-label="Order insights"><option value="subject"${state.sort==='subject'?' selected':''}>Subject, then identifier</option><option value="title"${state.sort==='title'?' selected':''}>Title</option><option value="id"${state.sort==='id'?' selected':''}>Identifier</option></select></label></div>${chips}${cards.length?`<div class="catalog-grid">${cards.slice((state.page-1)*12,state.page*12).map(c=>previewCard(data,c,state)).join('')}</div>${pagination(state.page,cards.length,12,'insights')}`:`<section class="empty-state"><h3>No insights match these filters</h3><p>${active.map(([k,v])=>`${e(k==='q'?'Search':labels[k]??k)}: ${e(displayValue(k,v))}`).join(' · ')}</p><p>Try a broader phrase or clear an individual filter.</p><button type="button" data-action="reset" aria-label="Reset search and all insight filters">Show all ${data.cards.length} insights</button></section>`}`;
}

export function overview(data: AtlasData,state: ViewState): string {
  const intro=byId(data,'rn-001');
  return `<section class="overview-intro"><div><p class="eyebrow">A research atlas / 8 September 2026</p><h1 tabindex="-1">Ideas, with their limits.</h1><p class="lede">Explore how Soverain connects writing, memory, value, and permitted action. Read what each idea proposes, what exists, and what the evidence leaves open.</p><div class="intro-links"><a href="#orientation">Start with the vocabulary ↗</a><a href="#map">See how the ideas connect ↗</a></div></div><aside class="start-note" aria-label="A first idea"><p class="eyebrow">Begin with a distinction</p><h2>${e(intro.title)}</h2>${text(value(intro,'plain-language'))}<p class="support-note"><strong>The limit:</strong> ${e(value(intro,'limitation'))}</p><a href="#insight/rn-001" aria-label="Read full analysis of rn-001 ${e(intro.title)}">Read rn-001 ↗</a></aside></section>
    <section class="catalog" aria-labelledby="catalog-heading"><div class="section-heading"><h2 id="catalog-heading" tabindex="-1">Explore the insights</h2><span>${data.cards.length} insights · ${Object.keys(domainNames).length} subjects</span></div>
    <div class="search-panel"><label class="search-label" for="insight-search">Search the research</label><div class="search-row"><span aria-hidden="true" class="search-icon">⌕</span><input id="insight-search" type="search" aria-label="Search insights" placeholder="Try a concept, claim, example, or source…" value="${e(state.filters.q)}" autocomplete="off"><button type="button" data-action="clear-search" aria-label="Clear insight search">Clear</button></div>
    <div class="filter-grid">${filterFields.map(key=>`<label>${e(labels[key]??key)}<select data-filter="${key}" aria-label="Filter insights by ${e(labels[key]!.toLowerCase())}"><option value="">All ${key==='domain'?'subjects':key==='origin'?'origins':key==='confidence'?'confidence levels':key==='implementation'?'implementation states':key==='novelty'?'novelty assessments':'evidence kinds'}</option>${options(data.vocabularies[key]!,state.filters[key],key)}</select></label>`).join('')}</div><p class="support-note filter-note">These labels describe different things. <a href="#guide">Read the label guide</a></p></div>
    <div id="catalog-results">${catalogResults(data,state)}</div></section>`;
}

const collectionFacets=[['origin','Origin'],['implementation','Implementation'],['evidence-strength','Evidence strength'],['novelty','Novelty'],['confidence','Confidence'],['review-verdict','Review verdict']] as const;

function collectionJump(ids: string[],target: string,label: string,name: string): string {
  return `<a href="${route('study',ids)}" data-action="jump" data-target="${e(target)}" aria-label="${e(name)}">${e(label)}</a>`;
}

export function studyFacetDirectory(data: AtlasData,ids: string[]): string {
  const cards=ids.map(id=>byId(data,id));
  return `<section class="collection-facets" aria-labelledby="study-facets-title"><header class="facet-directory-heading"><p class="eyebrow">The same collection / grouped by field</p><h3 id="study-facets-title" tabindex="-1">Collection facet directory</h3><p>Each field accounts for all ${ids.length} insights in this collection. Every ID appears in exactly one value list per field. Follow an ID to its complete card.</p><div class="facet-instructions"><p><strong>Combine conditions with AND:</strong> keep only the IDs that appear in every chosen list.</p><p><strong>Exclude a category:</strong> use the IDs in all the other value lists for that same field. Then apply any additional conditions by matching IDs.</p><p>Counts help you check each list's size. Lists preserve this collection's reading order.</p></div><nav class="facet-index" aria-label="Collection facet directory fields">${collectionFacets.map(([key,label])=>collectionJump(ids,'study-facet-'+key,label,`Browse ${label} groups in this collection`)).join('')}</nav>${collectionJump(ids,'study-matrix-caption','Go to comparison matrix ↓','Read the comparison matrix from the facet directory')}</header>${collectionFacets.map(([key,label])=>{
    const values=[...new Set(cards.map(card=>value(card,key)))].sort();
    return `<section class="collection-facet" data-directory-field="${key}" aria-labelledby="study-facet-${key}"><header><h4 id="study-facet-${key}" tabindex="-1">${label}</h4><p>${values.length} ${values.length===1?'value':'values'} · ${ids.length} insights accounted for</p></header>${values.map(raw=>{
      const members=cards.filter(card=>value(card,key)===raw);const shown=displayValue(key,raw);
      return `<div class="facet-value" data-field="${key}" data-facet-value="${e(raw)}"><header><h5><span class="status-value ${e(raw)}">${e(shown)}</span></h5><p class="facet-count"><strong data-facet-count="${members.length}">${members.length}</strong> ${members.length===1?'insight':'insights'}</p></header><ul class="facet-members" aria-label="All ${members.length} insight IDs with ${label}: ${e(shown)}">${members.map(card=>`<li><a href="#insight/${e(card.id)}" data-action="jump" data-target="${e(card.id)}-title" data-member-insight="${e(card.id)}" aria-label="Read complete insight ${e(card.id)} ${e(card.title)} from ${label}: ${e(shown)} in this collection">${e(card.id)}</a></li>`).join('')}</ul><p class="facet-return">${collectionJump(ids,'study-facets-title','Directory index ↑',`Return to the facet directory index from ${label}: ${shown}`)}</p></div>`;
    }).join('')}</section>`;
  }).join('')}</section>`;
}

export function studyOverview(data: AtlasData,ids: string[]): string {
  const facets=collectionFacets;
  return `<section class="study-overview" aria-labelledby="study-overview-title"><header><p class="eyebrow">This collection / in reading order</p><h2 id="study-overview-title">Collection overview</h2><nav class="collection-view-links" aria-label="Ways to compare this collection">${collectionJump(ids,'study-matrix-caption','Comparison matrix','Read the collection comparison matrix')}${collectionJump(ids,'study-facets-title','Facet directory','Browse the collection facet directory')}</nav><p>Compare one property down its column, or read across one insight's row. The facet directory groups the same members by each field. Follow a title or ID to the complete expanded card below.</p><p id="study-matrix-explanation" class="study-matrix-guide">Origin identifies who made the claim. Confidence is the reviewer's qualitative confidence, not a probability or implementation state. A contradicted claim is defeated as stated; a speculative hypothesis is untested. Each column describes a separate property.</p></header>${studyFacetDirectory(data,ids)}<table class="study-matrix" role="table" aria-describedby="study-matrix-explanation"><caption id="study-matrix-caption" tabindex="-1"><strong>${ids.length} insights in this collection · ${ids.length} complete rows</strong><span>Every insight in this collection appears below in the chosen reading order.</span>${collectionJump(ids,'study-facets-title','Browse the facet directory ↑','Return to the facet directory from the comparison matrix')}</caption><thead role="rowgroup"><tr role="row"><th role="columnheader" scope="col" id="study-column-insight">Insight and subject</th>${facets.map(([key,label])=>`<th role="columnheader" scope="col" id="study-column-${key}">${label}</th>`).join('')}</tr></thead><tbody role="rowgroup">${ids.map((id,index)=>{
    const card=byId(data,id);
    return `<tr role="row" data-summary-insight="${e(id)}"><th role="rowheader" scope="row" id="${e(id)}--matrix-row"><p class="eyebrow">Row ${index+1} / <span class="mono">${e(id)}</span></p><h3><a href="#insight/${e(id)}" data-action="jump" data-target="${e(id)}-title" aria-label="Read complete insight ${e(id)} ${e(card.title)} from collection overview">${e(card.title)} <span aria-hidden="true">↓</span></a></h3><p class="study-overview-subject"><span>Subject</span> ${e(domainNames[value(card,'domain')]!)}</p></th>${facets.map(([key,label])=>`<td role="cell" data-field="${key}" headers="${e(id)}--matrix-row study-column-${key}"><span class="matrix-mobile-label" aria-hidden="true">${label}</span><span class="status-value ${e(value(card,key))}">${e(displayValue(key,value(card,key)))}</span></td>`).join('')}</tr>`;
  }).join('')}</tbody></table></section>`;
}

export function reading(data: AtlasData,ids: string[],state: ViewState,isStudy: boolean): string {
  return `<header class="page-heading"><p class="eyebrow">${isStudy?'A collection to read':'Complete research analysis'}</p><h1 tabindex="-1">${isStudy?'Study collection':'Insight'}</h1><p class="lede">${isStudy?`${ids.length} insights in this collection, in this order. Every section is expanded, including caveats, source evidence, and the complete public review.`:'Read the explanation and limitation together, then follow the evidence and the challenge to the claim.'}</p><div class="intro-links"><a href="${e(overviewHref(state.filters))}">← Back to the subject index</a>${ids.length>1?`<a href="${route('compare',ids)}" aria-label="Compare all ${ids.length} insights in this study collection">Compare this collection</a>`:''}<a href="#selection" aria-label="Edit the separate saved selection on this device">Edit saved selection</a></div>${isStudy?'<p class="support-note">Saved selection is your separate working list on this device.</p>':''}</header>${isStudy?studyOverview(data,ids):''}${ids.map(id=>fullCard(data,byId(data,id),state.selected,isStudy?route('study',ids):'')).join('')}`;
}

export function paths(data: AtlasData): string {
  return `<header class="page-heading"><p class="eyebrow">Six ways into the same research</p><h1 tabindex="-1">Choose a study path</h1><p class="lede">A suggested reading order changes the emphasis, while keeping every fact and limitation. These paths are navigation aids; they do not infer who you are.</p></header><div class="path-grid">${studyPaths.map((p,index)=>`<section class="path-card"><p class="eyebrow">Path ${String(index+1).padStart(2,'0')} / ${p.ids.length} insights</p><h2>${e(p.name)}</h2><p>${e(p.aim)}</p><ol>${p.ids.map(id=>`<li>${cardLink(data,id,'study path '+p.name)}</li>`).join('')}</ol><div class="path-actions"><a class="button primary" href="${route('study',p.ids)}" aria-label="Read the complete ${e(p.name)} study path">Read this path ↗</a><button type="button" data-action="select-path" data-path="${e(p.id)}" aria-label="Add the ${e(p.name)} path to study selection">Add to selection</button></div></section>`).join('')}</div>`;
}

export function selection(data: AtlasData,state: ViewState): string {
  const ids=[...state.selected];
  return `<header class="page-heading"><p class="eyebrow">Your reading workbench</p><h1 tabindex="-1">Compare and study</h1><p class="lede">Select insights in the catalog, then read them as a complete collection or compare their full facets side by side. Your saved selection stays on this device when local storage is available.</p></header>${ids.length?`<div class="selection-actions"><strong>${ids.length} selected</strong><a class="button primary" href="${route('study',ids)}" aria-label="Read all ${ids.length} selected insights in a study collection">Read selected ↗</a>${ids.length>1?`<a class="button" href="${route('compare',ids)}" aria-label="Compare all ${ids.length} selected insights">Compare selected</a>`:'<span class="support-note">Select at least two insights for comparison.</span>'}<button type="button" data-action="clear-selection" aria-label="Clear the entire study selection">Clear selection</button></div><ol class="selection-list">${ids.map(id=>{const c=byId(data,id);return `<li><div>${cardLink(data,id)}<p>${e(value(c,'plain-language'))}</p><p class="support-note"><strong>Main limitation:</strong> ${e(value(c,'limitation'))}</p></div>${selectionButton(c,state.selected)}</li>`;}).join('')}</ol>`:`<section class="empty-state"><h2>Your collection is ready to begin</h2><p>Use Add to study on an insight, Select in the catalog, or start with a suggested path.</p><div class="intro-links"><a class="button primary" href="${e(overviewHref(state.filters))}">Explore the insights</a><a class="button" href="#paths">Choose a study path</a></div></section>`}`;
}

export function comparison(data: AtlasData,ids: string[],state: ViewState): string {
  const keys=['plain-language','limitation','implementation','novelty','evidence-strength','origin','confidence','review-verdict','claim','mechanism','relevance','applicability','non-applicability','example','counterexample','novelty-basis','prior-art-gap','prior-art','source','falsifier','next-experiment','prerequisites','glossary','type-reference','relation','prior-claim','design-implication','visual-model','interaction','reviewer','test-fact'];
  return `<header class="page-heading"><p class="eyebrow">The same facets, side by side</p><h1 tabindex="-1">Compare ${ids.length} insights</h1><p class="lede">Keep the mechanism, evidence, and central limit together. A contradicted claim is defeated as stated; an untested hypothesis is a different assessment.</p><div class="intro-links"><a href="${route('study',ids)}" aria-label="Read all ${ids.length} compared insights with full review records">Read as a complete collection</a><a href="#selection">Edit selection</a><a href="#guide">Label guide</a></div><p class="support-note">Scroll the table horizontally to compare columns. Each cell contains the complete authored facet. Per-insight review records are in the complete reading collection.</p></header><div class="comparison-scroll" tabindex="0" role="region" aria-label="Full insight comparison table; scroll horizontally to see every selected insight"><table class="comparison-table"><caption>Complete authored facets for ${ids.map(e).join(', ')}</caption><thead><tr><th scope="col">Facet</th>${ids.map(id=>`<th scope="col"><span class="eyebrow">${e(id)} / ${e(domainNames[value(byId(data,id),'domain')]!)}</span>${cardLink(data,id)}${selectionButton(byId(data,id),state.selected,true)}</th>`).join('')}</tr></thead><tbody>${keys.map(key=>`<tr><th scope="row">${e(labels[key]??human(key))}</th>${ids.map(id=>`<td data-field="${e(key)}" data-insight="${e(id)}">${fieldContent(data,key,byId(data,id).fields[key]??[])}${meanings[value(byId(data,id),key)]?`<p class="support-note">${e(meanings[value(byId(data,id),key)]!)}</p>`:''}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`;
}

export function subjectMap(data: AtlasData): string {
  const models=[
    {title:'Renown · annotations have roles',steps:['Bounded passage','Annotation','Annotation about an annotation'],arrows:['carries','can itself carry'],limit:'Containment describes scope. Attaching a label does not make an assertion true, and a label about a label does not label the whole passage.',ids:['rn-001','rn-002','rn-005']},
    {title:'Memoir · record and interpretation',steps:['Recorded material (mem)','Attributed interpretation (moir)','Selected memoir view'],arrows:['is interpreted through','is selected and ranked in'],limit:'A record and its interpretation remain distinct. The current implementation lives in the Renown algebra fold; Memore is a historical project name. This is not a guarantee of true or complete memory.',ids:['me-001','me-003','me-004','me-005']},
    {title:'Will · keep the evaluator visible',steps:['Declared evidence and influence','A particular evaluator’s house','Advisory value'],arrows:['is evaluated within','produces'],limit:'The arrows describe evaluator-relative accounting. They do not establish causal contribution, payout, a person’s worth, or permission to act.',ids:['me-007','me-009','me-018','me-023','me-027']},
    {title:'Harkness · three separate boundaries',steps:['Policy template','Grounded decision','Mediated operation'],arrows:['binds to workspace and revision as','requires separate enforcement for'],limit:'Grounding and a cooperative denial do not establish operating-system containment. The enforcement mechanism and its controls need their own evidence.',ids:['iso-001','iso-005','iso-006','iso-008']},
    {title:'Writ · record, then select a view',steps:['Content and changes','Recorded version or history','Desk selection'],arrows:['are recorded in','can supply'],limit:'The arrows describe a conceptual role, not one shipped API spanning every Writ generation. A desk selects content; it does not grant access.',ids:['wf-001','wf-003','wf-004']},
    {title:'Sprint · execution meets judgment',steps:['Pinned executable gate','Attributed judgment','Recorded outcome'],arrows:['admits a result for','may reduce the admitted result into'],limit:'The arrows describe the bounded Sprint model. A successful gate cannot prove every outcome claim; deterministic execution can still interpret meaning.',ids:['wf-008','wf-009','wf-012']},
  ];
  const relations=data.cards.filter(c=>c.fields.relation?.length);
  return `<header class="page-heading"><p class="eyebrow">A conceptual subject map</p><h1 tabindex="-1">How the ideas connect</h1><p class="lede">Each diagram teaches one relationship. The verbs describe a conceptual role; they do not imply that the whole stack is implemented or that one successful step proves the next.</p></header><div class="model-grid">${models.map(m=>`<figure class="model-card"><h2>${e(m.title)}</h2><div class="flow" role="group" aria-label="${e(m.steps.map((s,i)=>s+(m.arrows[i]?' '+m.arrows[i]+' ':'' )).join(''))}">${m.steps.map((s,i)=>`<div class="flow-step">${e(s)}</div>${m.arrows[i]?`<div class="flow-arrow"><span>${e(m.arrows[i]!)}</span><span aria-hidden="true">→</span></div>`:''}`).join('')}</div><figcaption>${e(m.limit)}</figcaption><ul class="related-links">${m.ids.map(id=>`<li>${cardLink(data,id,'subject model '+m.title)}</li>`).join('')}</ul></figure>`).join('')}</div><section class="analysis-group"><h2>Relationships authored in the research</h2><p>These are the source’s exact relationship statements. Follow the named insight to inspect its conditions; proximity in this list is not a dependency.</p><div class="relation-list">${relations.map(c=>`<section><h3>${cardLink(data,c.id)}</h3>${(c.fields.relation??[]).map(s=>relationContent(data,s)).join('')}</section>`).join('')}</div></section>`;
}

export function orientation(data: AtlasData): string {
  return `<header class="page-heading"><p class="eyebrow">A way to begin</p><h1 tabindex="-1">Names, roles, and boundaries</h1><p class="lede">Start with a few distinctions. A type declaration, a successful validation, and an enforced restriction are three different things.</p></header><div class="orientation-notes">${data.orientation.map((s,i)=>`<section>${i===0?'<h2>The central research question</h2>':i===1?'<h2>The one-minute orientation</h2>':i===2?'<h2>A running example</h2>':`<h2>${['','','','Names across design generations','From policy to operation','Memory and value'][i]??'Another useful distinction'}</h2>`}${text(s)}</section>`).join('')}</div><section class="analysis-group"><h2>Essential vocabulary</h2><div class="glossary-grid">${data.glossary.map(r=>`<section><h3>${e(first(r,'term'))}</h3>${text(first(r,'definition'))}${first(r,'visual-instruction')?`<div class="visual-guidance"><h4>How to represent it</h4>${text(first(r,'visual-instruction'))}</div>`:''}</section>`).join('')}</div></section><a class="button primary" href="#paths">Choose a study path ↗</a>`;
}

export function guide(data: AtlasData): string {
  return `<header class="page-heading"><p class="eyebrow">Different questions, different labels</p><h1 tabindex="-1">Read the research labels</h1><p class="lede">An implemented idea can be old, a new idea can be false, and provenance can be accurate while the underlying claim is mistaken. There is no combined quality score.</p></header>${['implementation','novelty','evidence-strength'].map(key=>`<section class="analysis-group"><h2>${e(labels[key]!)}</h2><dl class="label-guide">${data.vocabularies[key]!.map(v=>`<div><dt>${e(displayValue(key,v))}</dt><dd>${e(meanings[v]??'')}</dd></div>`).join('')}</dl></section>`).join('')}<section class="analysis-group"><h2>Claim origin</h2><dl class="label-guide"><div><dt>Claimed in the repository</dt><dd>The source repository itself makes the claim.</dd></div><div><dt>Inferred in this review</dt><dd>The research reviewer draws the inference; this is distinct from a claim made by the repository.</dd></div></dl><h2>Reviewer confidence</h2><p>High, medium, and low are the reviewer’s qualitative confidence in the bounded characterization, not calibrated probabilities and not implementation states.</p><h2>Review verdict</h2><p>Accepted with limits, revised, and rejected are the separate review outcomes. A verdict is audit metadata, not an endorsement by an institution. Read the per-insight review record for the reasoning.</p><h2>Research boundary</h2>${text(data.coverageBoundary)}<p>Synthetic reading checks can reveal inaccessible facts and misleading labels. They cannot certify human usability, disability access, or lasting understanding.</p></section>`;
}

function appendixSearch(kind: string,state: ViewState,placeholder: string): string {
  return `<div class="search-panel"><label class="search-label" for="appendix-search">Search ${e(kind)}</label><div class="search-row"><span class="search-icon" aria-hidden="true">⌕</span><input id="appendix-search" type="search" aria-label="Search ${e(kind)}" value="${e(state.query)}" placeholder="${e(placeholder)}" autocomplete="off"><button type="button" data-action="clear-appendix" aria-label="Clear ${e(kind)} search">Clear</button></div></div>`;
}

const recordMatches=(r: PublicRecord,q: string)=>q.trim().toLocaleLowerCase('en').split(/\s+/).every(term=>Object.values(r.fields).flat().join(' ').toLocaleLowerCase('en').includes(term));

export function typeResults(data: AtlasData,state: ViewState): string {
  const records=data.types.filter(r=>recordMatches(r,state.query)&&(!state.kind||first(r,'kind')===state.kind)&&(!state.visibility||first(r,'visibility')===state.visibility));
  state.appendixPage=Math.max(1,Math.min(state.appendixPage,Math.ceil(records.length/40)||1));
  return `<p class="result-count" role="status" aria-live="polite"><strong>${number(records.length)}</strong> of ${number(data.types.length)} declaration records</p>${records.length?`<div class="record-table"><table><caption>Type and schema declaration inventory</caption><thead><tr><th scope="col">Declaration</th><th scope="col">Location and visibility</th><th scope="col">Source identity and explicit card references</th></tr></thead><tbody>${records.slice((state.appendixPage-1)*40,state.appendixPage*40).map(r=>{const name=first(r,'name'),path=first(r,'source').replace(/:[\d,-]+$/,'');const links=data.cards.filter(c=>(c.fields['type-reference']??[]).some(ref=>explicitTypeReference(ref,name,path)));return `<tr><th scope="row"><span class="declaration-name">${e(name)}</span><span class="kind-label">${e(human(first(r,'kind')))}</span></th><td><span class="source-location">${e(first(r,'source'))}</span><span class="visibility-label">${e(human(first(r,'visibility')))}</span></td><td><details><summary aria-label="Show source SHA-256 for ${e(name)} at ${e(first(r,'source'))}">Source SHA-256</summary><p class="digest">${e(first(r,'digest'))}</p></details>${links.length?`<p class="support-note">Explicit type-reference fields:</p><ul class="related-links">${links.map(c=>`<li>${cardLink(data,c.id,'declaration '+name+' at '+first(r,'source'))}</li>`).join('')}</ul>`:'<p class="support-note">No matching explicit card type-reference.</p>'}</td></tr>`;}).join('')}</tbody></table></div>${pagination(state.appendixPage,records.length,40,'type declarations')}`:`<section class="empty-state"><h2>No declaration records match</h2><p>Search: ${e(state.query)||'Any'} · Kind: ${e(state.kind)||'Any'} · Visibility: ${e(human(state.visibility))||'Any'}</p><button type="button" data-action="reset-appendix" aria-label="Clear all type declaration filters">Reset type search and filters</button></section>`}`;
}

export function types(data: AtlasData,state: ViewState): string {
  return `<header class="page-heading"><p class="eyebrow">Reference appendix / ${number(data.types.length)} declarations</p><h1 tabindex="-1">Types and schemas</h1><p class="lede">An inventory of declaration names, syntax kinds, visibility, locations, and source digests. Inclusion does not establish that every declaration was semantically audited or that it is an independent research contribution.</p><p class="support-note">Public and internal declarations both appear. Card links require an explicit type-reference field naming the declaration and source; they are not inferred from nearby content.</p></header>${appendixSearch('type declarations',state,'Declaration name, source path, kind, or digest…')}<div class="appendix-filters"><label>Syntax kind<select id="type-kind" aria-label="Filter type declarations by syntax kind"><option value="">All syntax kinds</option>${[...new Set(data.types.map(r=>first(r,'kind')))].sort().map(k=>`<option value="${e(k)}"${state.kind===k?' selected':''}>${e(human(k))}</option>`).join('')}</select></label><label>Visibility<select id="type-visibility" aria-label="Filter type declarations by visibility"><option value="">All visibility states</option>${[...new Set(data.types.map(r=>first(r,'visibility')))].sort().map(k=>`<option value="${e(k)}"${state.visibility===k?' selected':''}>${e(human(k))}</option>`).join('')}</select></label></div><div id="appendix-results">${typeResults(data,state)}</div>`;
}

export function coverageResults(data: AtlasData,state: ViewState): string {
  const records=data.coverage.filter(r=>recordMatches(r,state.query)||(r.fields['covered-by']??[]).some(id=>byId(data,id)?.title.toLocaleLowerCase('en').includes(state.query.trim().toLocaleLowerCase('en'))));
  state.appendixPage=Math.max(1,Math.min(state.appendixPage,Math.ceil(records.length/25)||1));
  return `<p class="result-count" role="status" aria-live="polite"><strong>${records.length}</strong> of ${data.coverage.length} earlier claims</p>${records.length?`<div class="coverage-list">${records.slice((state.appendixPage-1)*25,state.appendixPage*25).map(r=>`<section><div class="eyebrow">${e(first(r,'id'))} / ${e(human(first(r,'coverage-state')))}</div><h2>${e(first(r,'title'))}</h2><p class="source-location">${e(first(r,'source'))}</p><h3>Reviewed in these insights</h3><ul>${(r.fields['covered-by']??[]).map(id=>`<li>${cardLink(data,id,'earlier claim '+first(r,'id'))}<p class="support-note">Novelty: ${e(displayValue('novelty',value(byId(data,id),'novelty')))} · Review verdict: ${e(displayValue('review-verdict',value(byId(data,id),'review-verdict')))}</p></li>`).join('')}</ul></section>`).join('')}</div>${pagination(state.appendixPage,records.length,25,'earlier claims')}`:`<section class="empty-state"><h2>No earlier claims match</h2><p>Search: ${e(state.query)}</p><button type="button" data-action="clear-appendix" aria-label="Clear legacy crosswalk search">Show all earlier claims</button></section>`}`;
}

export function coverage(data: AtlasData,state: ViewState): string {
  return `<header class="page-heading"><p class="eyebrow">${data.coverage.length} earlier claims / an explicit reconciliation</p><h1 tabindex="-1">Legacy claim crosswalk</h1><p class="lede">Follow an earlier claim into the current review. Reconciled means mapped to an analysis; it does not mean that the earlier claim was accepted.</p>${text(data.coverageBoundary)}</header>${appendixSearch('legacy claims',state,'Earlier identifier, title, source, or insight…')}<div id="appendix-results">${coverageResults(data,state)}</div>`;
}

export function sourceResults(data: AtlasData,state: ViewState): string {
  const records=data.sources.filter(r=>recordMatches(r,state.query));
  state.appendixPage=Math.max(1,Math.min(state.appendixPage,Math.ceil(records.length/30)||1));
  return `<p class="result-count" role="status" aria-live="polite"><strong>${records.length}</strong> of ${data.sources.length} source identities</p>${records.length?`<div class="source-records">${records.slice((state.appendixPage-1)*30,state.appendixPage*30).map(r=>{const path=first(r,'path');const cs=data.cards.filter(c=>(c.fields.source??[]).some(s=>s.startsWith(path+':')));return `<section><h2 class="source-location">${e(path)}</h2><p class="small-caps">Frozen source SHA-256</p><p class="digest">${e(first(r,'digest'))}</p>${cs.length?`<h3>Evidence cited by</h3><ul class="related-links">${cs.map(c=>`<li>${cardLink(data,c.id,'source '+path)}</li>`).join('')}</ul>`:'<p class="support-note">This is a source-identity record. It is not directly cited in a card’s source field.</p>'}</section>`;}).join('')}</div>${pagination(state.appendixPage,records.length,30,'source identities')}`:`<section class="empty-state"><h2>No source identities match</h2><p>Search: ${e(state.query)}</p><button type="button" data-action="clear-appendix" aria-label="Clear source identity search">Show all source identities</button></section>`}`;
}

export function sources(data: AtlasData,state: ViewState): string {
  return `<header class="page-heading"><p class="eyebrow">The evidence trail</p><h1 tabindex="-1">Frozen source identities</h1><p class="lede">A source trail identifies the version behind a statement. It does not prove the statement true. Open an insight for its exact line spans and the proposition each citation supports.</p><div class="snapshot-note"><strong>Research snapshot · 8 September 2026</strong><p>Atlas SHA-256</p><p class="digest">${e(data.sourceDigest)}</p><p class="support-note">Repository source paths are reference locations, not downloads. This reader makes no remote requests; primary-source links open only when you choose them.</p></div></header>${appendixSearch('source identities',state,'Repository path or SHA-256…')}<div id="appendix-results">${sourceResults(data,state)}</div>`;
}

export function errorView(message: string): string {
  return `<section class="empty-state route-error"><p class="eyebrow">Reading link unavailable</p><h1 tabindex="-1">We couldn’t open this view</h1><p>${e(message)}</p><div class="intro-links"><a class="button primary" href="#overview">Open the subject index</a><a class="button" href="#selection">Review study selection</a></div></section>`;
}

export function shell(data: AtlasData,content: string): string {
  return `<a class="skip-link" href="#main" data-action="skip">Skip to main content</a><div class="app-shell"><aside class="sidebar" id="subject-navigation"><a class="brand" href="#overview" aria-label="Soverain research atlas overview"><span class="brand-mark" aria-hidden="true">s<span>·</span></span><span>Soverain<small>Research atlas</small></span></a><nav aria-label="Research atlas views"><a data-nav="overview" href="#overview">Overview <span aria-hidden="true">↗</span></a><a data-nav="map" href="#map">Subject map</a><a data-nav="paths" href="#paths">Study paths</a><a data-nav="selection" href="#selection">Compare & study <span id="selection-count">0</span></a></nav><nav class="subject-index" aria-label="Subject index"><h2>Subjects</h2>${Object.keys(domainNames).map((d,i)=>`<a href="#overview?domain=${e(d)}" data-domain-link="${d}" aria-label="Explore ${e(domainNames[d]!)} insights"><span class="subject-number">${String(i+1).padStart(2,'0')}</span><span>${e(domainNames[d]!)}</span><span class="subject-count">${data.cards.filter(c=>value(c,'domain')===d).length}</span></a>`).join('')}</nav><nav class="reference-nav" aria-label="Research references"><h2>Reference</h2><a data-nav="orientation" href="#orientation">Names & vocabulary</a><a data-nav="guide" href="#guide">Research label guide</a><a data-nav="types" href="#types">Types & schemas <span>${number(data.types.length)}</span></a><a data-nav="coverage" href="#coverage">Legacy crosswalk <span>${data.coverage.length}</span></a><a data-nav="sources" href="#sources">Source identities</a></nav><div class="sidebar-foot"><span class="snapshot-dot" aria-hidden="true"></span><span>Frozen research<br><strong>8 September 2026</strong></span></div></aside><div class="workspace"><header class="topbar"><div class="topbar-left"><button id="menu-toggle" type="button" aria-label="Open subject navigation" aria-expanded="false" aria-controls="subject-navigation">☰ <span>Index</span></button><span class="topbar-title">Research <span aria-hidden="true">/</span> Insight atlas</span></div><div class="topbar-actions"><a class="small-link" href="#selection" id="header-selection" aria-label="Open saved selection on this device">Saved selection <span class="selection-total">0</span></a><button id="theme-toggle" type="button" aria-label="Switch to dark theme" aria-pressed="false"><span aria-hidden="true" id="theme-icon">◐</span><span id="theme-label">Dark theme</span></button></div></header><main id="main" tabindex="-1">${content}</main><footer class="site-footer"><span>Soverain research atlas</span><p>148 bounded analyses. A frozen interpretation, open to correction.</p><a href="#sources">Inspect the source trail ↗</a></footer></div></div><div id="selection-tray" class="selection-tray" hidden role="region" aria-label="Current study selection"></div><div id="announcer" class="sr-only" role="status" aria-live="polite"></div><noscript><div class="noscript-note">The initial catalog is readable without JavaScript. Interactive search and complete reading routes require JavaScript in this offline file.</div></noscript>`;
}
