import {type AtlasData,type Filters,emptyFilters,filterFields,parseIds,studyPaths,value} from './model.ts';
import {type ViewState,overview,overviewHref,catalogResults,reading,paths,selection,comparison,subjectMap,orientation,guide,types,typeResults,coverage,coverageResults,sources,sourceResults,errorView} from './views.ts';

const data: AtlasData=JSON.parse(document.getElementById('atlas-data')!.textContent!);
const known=new Set(data.cards.map(c=>c.id));
const storage={get(key: string){try{return localStorage.getItem(key);}catch{return null;}},set(key: string,value: string){try{localStorage.setItem(key,value);}catch{}}};
let saved: unknown=[];
try{saved=JSON.parse(storage.get('soverain-atlas-selection')??'[]');}catch{}
const state: ViewState={filters:emptyFilters(),page:1,selected:new Set(Array.isArray(saved)?saved.filter(v=>typeof v==='string'&&known.has(v)):[]),sort:'subject',query:'',appendixPage:1,kind:'',visibility:''};
let current='overview';
const main=document.getElementById('main')!;
const announce=(message: string)=>{document.getElementById('announcer')!.textContent=message;};

function scrollToReadingTarget(node: HTMLElement){
  const card=node.closest<HTMLElement>('.full-card');
  const header=node.closest<HTMLElement>('.article-header,.facet-directory-heading,.study-overview>header');
  const topbar=document.querySelector<HTMLElement>('.topbar');
  const navigation=card?.querySelector<HTMLElement>('.reading-navigation');
  const offset=(topbar?.getBoundingClientRect().height??0)+(card&&!header?(navigation?.getBoundingClientRect().height??0):0)+16;
  const target=header??node;
  window.scrollTo({top:window.scrollY+target.getBoundingClientRect().top-offset,behavior:'instant'});
}

function focusAt(id: string,scroll=true){
  const node=document.getElementById(id);if(!node)return;
  if(!node.hasAttribute('tabindex')&&!node.matches('button,a,input,select,summary'))node.setAttribute('tabindex','-1');
  if(scroll)scrollToReadingTarget(node);
  node.focus({preventScroll:true});
}

function closeMenu(returnFocus=false){
  document.body.classList.remove('navigation-open');
  const button=document.getElementById('menu-toggle')!;
  button.setAttribute('aria-expanded','false');button.setAttribute('aria-label','Open subject navigation');
  if(returnFocus)button.focus();
}

function syncTheme(){
  const dark=document.documentElement.dataset.theme==='dark';
  const button=document.getElementById('theme-toggle')!;
  button.setAttribute('aria-pressed',String(dark));button.setAttribute('aria-label',`Switch to ${dark?'light':'dark'} theme`);
  document.getElementById('theme-label')!.textContent=dark?'Light theme':'Dark theme';
  document.getElementById('theme-icon')!.textContent=dark?'☀':'◐';
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content',dark?'#141719':'#f4f3ed');
}

function syncSelection(){
  storage.set('soverain-atlas-selection',JSON.stringify([...state.selected]));
  for(const node of document.querySelectorAll<HTMLElement>('[data-action="select"]')){
    const id=node.dataset.id!,card=data.cards.find(c=>c.id===id)!;const on=state.selected.has(id);
    node.setAttribute('aria-pressed',String(on));node.setAttribute('aria-label',`${on?'Remove':'Select'} ${id} ${card.title} ${on?'from':'for'} comparison or study`);
    node.classList.toggle('chosen',on);node.firstElementChild!.textContent=on?'✓':'+';
    node.querySelector('.select-label')!.textContent=on?'Selected':node.closest('.preview-card')||node.closest('.comparison-table')?'Select':'Add to study';
  }
  document.getElementById('selection-count')!.textContent=String(state.selected.size);
  document.querySelectorAll('.selection-total').forEach(n=>n.textContent=String(state.selected.size));
  const tray=document.getElementById('selection-tray')!;tray.hidden=state.selected.size===0;
  const ids=[...state.selected].join(',');
  tray.innerHTML=state.selected.size?`<a href="#selection" aria-label="Edit ${state.selected.size} selected insights"><strong>${state.selected.size}</strong> selected</a><a class="button primary" href="#study/${ids}" aria-label="Read all ${state.selected.size} selected insights">Read selected ↗</a>${state.selected.size>1?`<a class="button" href="#compare/${ids}" aria-label="Compare all ${state.selected.size} selected insights">Compare</a>`:''}<button class="text-button" type="button" data-action="clear-selection" aria-label="Clear entire study selection">Clear</button>`:'';
  document.body.classList.toggle('has-selection',state.selected.size>0);
}

function syncNavigation(){
  document.querySelectorAll<HTMLAnchorElement>('[data-nav]').forEach(n=>{const active=n.dataset.nav===current||(n.dataset.nav==='selection'&&['study','compare'].includes(current));if(active)n.setAttribute('aria-current','page');else n.removeAttribute('aria-current');});
  document.querySelectorAll<HTMLAnchorElement>('[data-domain-link]').forEach(n=>{const active=current==='overview'&&state.filters.domain===n.dataset.domainLink;if(active)n.setAttribute('aria-current','true');else n.removeAttribute('aria-current');});
  document.querySelectorAll<HTMLAnchorElement>('[data-nav="overview"]').forEach(n=>n.href=overviewHref(state.filters));
}

function renderRoute(initial=false){
  const hash=location.hash.slice(1)||'overview';const question=hash.indexOf('?');const path=question<0?hash:hash.slice(0,question);const params=new URLSearchParams(question<0?'':hash.slice(question+1));
  const slash=path.indexOf('/');current=slash<0?path:path.slice(0,slash);const raw=slash<0?'':path.slice(slash+1);
  state.query=params.get('query')??'';state.appendixPage=1;state.kind=params.get('kind')??'';state.visibility=params.get('visibility')??'';
  let content='';
  if(current==='overview'){
    state.filters=emptyFilters();state.page=1;
    state.filters.q=params.get('q')??'';
    for(const f of filterFields){const v=params.get(f)??'';if(data.vocabularies[f]?.includes(v))state.filters[f]=v;}
    content=overview(data,state);
  }else if(['insight','study','compare'].includes(current)){
    const parsed=parseIds(raw,data.cards);
    content=parsed.error?errorView(parsed.error):current==='insight'&&parsed.ids.length!==1?errorView('An insight link must name exactly one existing insight.'):current==='compare'&&parsed.ids.length<2?errorView('Select at least two insights to compare their complete facets.'):current==='compare'?comparison(data,parsed.ids,state):reading(data,parsed.ids,state,current==='study');
  }else if(current==='paths')content=paths(data);
  else if(current==='selection')content=selection(data,state);
  else if(current==='map')content=subjectMap(data);
  else if(current==='orientation')content=orientation(data);
  else if(current==='guide')content=guide(data);
  else if(current==='types')content=types(data,state);
  else if(current==='coverage')content=coverage(data,state);
  else if(current==='sources')content=sources(data,state);
  else content=errorView('This view is not part of the research atlas. Open the subject index or choose an existing reading collection.');
  main.innerHTML=content;
  document.title=`${main.querySelector('h1')?.textContent??'Research atlas'} · Soverain`;
  syncSelection();syncNavigation();closeMenu();
  const insightTitle=current==='insight'?main.querySelector<HTMLElement>('.full-card .article-header h2'):null;
  if(insightTitle)focusAt(insightTitle.id);
  else if(!initial||['study','compare'].includes(current)){window.scrollTo(0,0);const heading=main.querySelector<HTMLElement>('h1');heading?.focus({preventScroll:true});}
}

function updateCatalog(){
  document.getElementById('catalog-results')!.innerHTML=catalogResults(data,state);
  history.replaceState(null,'',overviewHref(state.filters));syncSelection();syncNavigation();
}

function updateAppendix(){
  document.getElementById('appendix-results')!.innerHTML=current==='types'?typeResults(data,state):current==='coverage'?coverageResults(data,state):sourceResults(data,state);
  const params=new URLSearchParams();if(state.query)params.set('query',state.query);if(state.kind)params.set('kind',state.kind);if(state.visibility)params.set('visibility',state.visibility);
  history.replaceState(null,'','#'+current+(params.size?'?'+params.toString():''));
}

document.addEventListener('input',event=>{
  const input=event.target as HTMLInputElement;
  if(input.id==='insight-search'){state.filters.q=input.value;state.page=1;updateCatalog();}
  if(input.id==='appendix-search'){state.query=input.value;state.appendixPage=1;updateAppendix();}
});

document.addEventListener('change',event=>{
  const input=event.target as HTMLSelectElement;
  if(input.dataset.filter){const f=input.dataset.filter as keyof Filters;if(filterFields.includes(f as never)){state.filters[f]=input.value;state.page=1;updateCatalog();}}
  if(input.id==='catalog-sort'){state.sort=input.value;state.page=1;updateCatalog();document.getElementById('catalog-sort')?.focus();}
  if(input.id==='type-kind'||input.id==='type-visibility'){if(input.id==='type-kind')state.kind=input.value;else state.visibility=input.value;state.appendixPage=1;updateAppendix();}
});

document.addEventListener('click',async event=>{
  const target=(event.target as Element).closest<HTMLElement>('button,a');if(!target)return;
  if(target.id==='theme-toggle'){
    const theme=document.documentElement.dataset.theme==='dark'?'light':'dark';document.documentElement.dataset.theme=theme;storage.set('soverain-atlas-theme',theme);syncTheme();announce(`${theme==='dark'?'Dark':'Light'} theme. Research content and actions are unchanged.`);return;
  }
  if(target.id==='menu-toggle'){
    const open=!document.body.classList.contains('navigation-open');document.body.classList.toggle('navigation-open',open);target.setAttribute('aria-expanded',String(open));target.setAttribute('aria-label',`${open?'Close':'Open'} subject navigation`);if(open)document.querySelector<HTMLElement>('.sidebar a')?.focus();return;
  }
  const action=target.dataset.action;
  if(action==='skip'){event.preventDefault();focusAt('main');return;}
  if(action==='jump'){
    if(target.matches('a')&&(event.metaKey||event.ctrlKey||event.shiftKey||event.altKey))return;
    event.preventDefault();focusAt(target.dataset.target!);return;
  }
  if(action==='read-section'){
    const section=document.getElementById(target.dataset.target!);if(section)scrollToReadingTarget(section);
    target.focus({preventScroll:true});announce(`${target.textContent?.trim()} shown for the selected insight. Tab continues through its reading navigation.`);return;
  }
  if(action==='return-reading'){
    const id=target.dataset.id!;if(!known.has(id))return;
    focusAt(id+'--overview');document.getElementById(id+'--nav-overview')!.focus({preventScroll:true});return;
  }
  if(action==='select'){
    const id=target.dataset.id!;if(!known.has(id))return;const added=!state.selected.has(id);if(added)state.selected.add(id);else state.selected.delete(id);syncSelection();announce(`${id} ${added?'added to':'removed from'} study selection. ${state.selected.size} selected.`);
    if(current==='selection'){main.innerHTML=selection(data,state);syncSelection();const focus=main.querySelector<HTMLElement>('[data-action="select"],h1');focus?.focus();}return;
  }
  if(action==='select-path'){
    const path=studyPaths.find(p=>p.id===target.dataset.path);path?.ids.forEach(id=>state.selected.add(id));syncSelection();announce(`${path?.name} path added. ${state.selected.size} selected.`);return;
  }
  if(action==='clear-selection'){
    state.selected.clear();syncSelection();if(current==='selection'){main.innerHTML=selection(data,state);main.querySelector<HTMLElement>('h1')?.focus();}else if(!target.isConnected)document.getElementById('header-selection')!.focus();announce('Study selection cleared.');return;
  }
  if(action==='clear-search'||action==='reset'||action==='clear-filter'){
    if(action==='reset')state.filters=emptyFilters();else if(action==='clear-search')state.filters.q='';else state.filters[target.dataset.fieldName as keyof Filters]='';
    state.page=1;(document.getElementById('insight-search') as HTMLInputElement).value=state.filters.q;
    document.querySelectorAll<HTMLSelectElement>('[data-filter]').forEach(n=>n.value=state.filters[n.dataset.filter as keyof Filters]);updateCatalog();document.getElementById('insight-search')!.focus();return;
  }
  if(action==='clear-appendix'||action==='reset-appendix'){
    state.query='';if(action==='reset-appendix'){state.kind='';state.visibility='';document.querySelectorAll<HTMLSelectElement>('.appendix-filters select').forEach(n=>n.value='');}
    state.appendixPage=1;(document.getElementById('appendix-search') as HTMLInputElement).value='';updateAppendix();document.getElementById('appendix-search')!.focus();return;
  }
  if(action==='page'){
    const page=Number(target.dataset.page);if(!Number.isSafeInteger(page)||page<1)return;
    if(current==='overview'){state.page=page;updateCatalog();focusAt('catalog-heading');}else{state.appendixPage=page;updateAppendix();focusAt('appendix-results');}return;
  }
  if(action==='copy-link'){
    const id=target.dataset.id!;if(!known.has(id))return;const link=location.href.split('#')[0]+'#insight/'+id;
    try{await navigator.clipboard.writeText(link);announce(`Reading link for ${id} copied.`);target.textContent='Link copied';}
    catch{let box=target.parentElement!.querySelector<HTMLInputElement>('.copy-link-fallback');if(!box){box=document.createElement('input');box.className='copy-link-fallback';box.readOnly=true;box.setAttribute('aria-label',`Reading link for ${id}; select and copy this URL`);target.parentElement!.append(box);}box.value=link;box.focus();box.select();announce('Select and copy the displayed reading link.');}return;
  }
  if(target.matches('.sidebar a'))closeMenu();
});

document.addEventListener('keydown',event=>{if(event.key==='Escape'&&document.body.classList.contains('navigation-open')){event.preventDefault();closeMenu(true);}});
window.addEventListener('hashchange',()=>renderRoute());
syncTheme();renderRoute(true);
