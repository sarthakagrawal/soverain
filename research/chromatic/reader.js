import { projectPassages } from './view-model.js';
(() => {
  const {doc,docs,config}=JSON.parse(document.getElementById('chromatic-data').textContent);
  const $=s=>document.querySelector(s);
  const $$=s=>[...document.querySelectorAll(s)];
  const esc=s=>String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const names=p=>p.tags.map(t=>t.name);
  const params=new URLSearchParams(location.search);
  let hue=config.hues.some(h=>h.id===params.get('hue'))?params.get('hue'):'read';
  let selected=doc.passages.find(p=>p.id===params.get('focus'))?.id??null;
  let expanded=false;
  let returnFocus=null;
  const initialInspector=$('#inspector').innerHTML;
  const say=s=>{$('#announcer').textContent=s;};
  const pageUrl=(id,mode=hue,focus=null)=>`${encodeURIComponent(id)}.html?hue=${mode}&rev=${docs.find(d=>d.id===id)?.revision??''}${focus?`&focus=${encodeURIComponent(focus)}`:''}`;
  const scopePassages=p=>[p,...p.children.flatMap(id=>{const c=doc.passages.find(x=>x.id===id);return c?scopePassages(c):[];})];
  const isRelevant=(p,h)=>h.roles.includes(p.role)||config.preserve.some(n=>names(p).includes(n));
  function writeState(replace=false){const url=new URL(location.href);url.searchParams.set('hue',hue);url.searchParams.set('rev',doc.revision);selected?url.searchParams.set('focus',selected):url.searchParams.delete('focus');history[replace?'replaceState':'pushState']({},'',url);}
  function applyHue(announce=true){
    const h=config.hues.find(x=>x.id===hue);
    document.body.classList.remove('hue-read','hue-thesis','hue-connections','hue-evidence');document.body.classList.add(`hue-${hue}`);
    $$('[data-hue]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.hue===hue)));
    $('#hue-description').textContent=h.description;
    const projection=projectPassages(doc,config,hue,selected,expanded);
    const filtered=projection.focused;
    for(const id of doc.roots){const el=document.getElementById(id);if(el)el.hidden=!projection.visibleRoots.includes(id);}
    $('#view-notice').hidden=!filtered&&!expanded;
    if(filtered||expanded){$('#view-notice').innerHTML=`<p>${filtered?`${projection.visible.length} of ${doc.passages.length} annotated passages shown. Unannotated context, assumptions, and boundaries are retained.`:'All passages and surrounding prose are visible.'}</p><button type="button" id="show-context">${expanded?'Return to focused hue':'Show every passage'}</button>`;$('#show-context').onclick=()=>{expanded=!expanded;applyHue();$('#show-context').focus();};}
    $('#connection-view').hidden=hue!=='connections';
    if(hue==='connections')connections();
    if(announce)say(`${h.label} hue. ${h.description}`);
  }
  const modifier=m=>Object.hasOwn(m,'value')?String(m.value):Object.entries(m).map(([k,v])=>`${k}: ${typeof v==='object'?JSON.stringify(v):v}`).join(', ');
  function tree(t){return `<li>${esc(t.name.replace(/-/g,' '))}${t.modifier?` · <span>Author value: ${esc(modifier(t.modifier))}</span>`:''}${t.children?.length?`<ul>${t.children.map(tree).join('')}</ul>`:''}</li>`;}
  function inspect(id,focus=true){
    const p=doc.passages.find(x=>x.id===id);if(!p)return;
    selected=id;$$('.passage.selected').forEach(el=>el.classList.remove('selected'));const el=document.getElementById(id);el?.classList.add('selected');
    for(let parent=el?.parentElement;parent;parent=parent.parentElement)if(parent.tagName==='DETAILS')parent.open=true;
    $('#context-label').textContent='Selected passage';$('#close-inspector').hidden=false;
    const parent=doc.passages.find(x=>x.id===p.parent);
    const scope=p.scope.filter(t=>t.source!==p.sequenceId);
    $('#inspector').innerHTML=`<h2 id="inspector-title" tabindex="-1">${esc(p.roleLabel)}</h2><blockquote class="source-quote">${esc(p.text)}</blockquote><div class="source-info"><dl><dt>Document</dt><dd>${esc(doc.title)}</dd><dt>Location</dt><dd>Line ${p.startLine}${p.endLine!==p.startLine?`–${p.endLine}`:''}</dd><dt>Edition</dt><dd>${doc.revision.slice(0,12)}</dd></dl><a href="#${p.id}" id="back-to-passage">Back to passage</a></div><h3>Author’s annotations</h3><ul class="annotation-list">${p.tags.map(t=>tree(t.tree)).join('')||'<li>No direct annotations</li>'}</ul>${parent?`<h3>Part of a larger idea</h3><button class="related-button" data-inspect="${parent.id}">${esc(parent.text.slice(0,140))}…</button>`:''}${p.children.length?`<h3>Ideas inside this passage</h3>${p.children.map(id=>{const c=doc.passages.find(x=>x.id===id);return `<button class="related-button" data-inspect="${id}">${esc(c.text.slice(0,150))}</button>`;}).join('')}`:''}${scope.length?`<details><summary>Annotations inside this scope</summary><p>These belong to contained ideas. They are not direct labels on the selected passage.</p><ul class="annotation-list">${scope.map(t=>`<li>${esc(t.name)} · ${esc(t.source.split('#').at(-1))}</li>`).join('')}</ul></details>`:''}<button class="related-button" id="see-connections">Explore connections</button><details><summary>Original source</summary><pre>${esc(p.source)}</pre><a href="source/${encodeURIComponent(doc.id)}" download>Download original document</a></details><p class="companion-note">Annotations come from the author. The hue chooses their presentation; it does not verify their truth.</p>`;
    $('#back-to-passage').onclick=()=>{el.focus({preventScroll:true});el.scrollIntoView({block:'center'});};
    $('#see-connections').onclick=()=>{hue='connections';expanded=false;writeState();applyHue();$('#connection-view').scrollIntoView({block:'start'});};
    applyHue(false);
    if(focus){$('#inspector-title').focus({preventScroll:true});if(matchMedia('(max-width:1220px)').matches)$('#inspector-title').scrollIntoView({block:'center'});}
  }
  function connections(){
    const p=doc.passages.find(x=>x.id===selected);
    const out=doc.links.filter(l=>l.href);
    const incoming=docs.filter(d=>d.id!==doc.id&&d.links.some(l=>l.href?.split('#')[0]===`${encodeURIComponent(doc.id)}.html`));
    const shared=p?docs.filter(d=>d.id!==doc.id).flatMap(d=>d.passages.filter(q=>q.tags.some(t=>names(p).includes(t.name))).map(q=>({d,q,shared:q.tags.map(t=>t.name).filter(n=>names(p).includes(n))}))).sort((a,b)=>b.shared.length-a.shared.length||a.d.id.localeCompare(b.d.id)):[];
    const relatives=p?[...(p.parent?[{id:p.parent,relation:'is part of'}]:[]),...p.children.map(id=>({id,relation:'contains'}))]:[];
    $('#connection-view').innerHTML=`<h2>${p?'Connections around this idea':'Where this document leads'}</h2><p>${p?'Containment and authored links are shown separately from shared annotations.':'Follow the links the author included. Lines show navigation, not proof or causation.'}</p>${p?`<div class="connection-origin">${esc(p.text.slice(0,260))}${p.text.length>260?'…':''}</div>${relatives.length?`<ul class="connection-links">${relatives.map(r=>{const c=doc.passages.find(x=>x.id===r.id);return `<li><span class="relation-label">${r.relation}</span><button data-inspect="${c.id}">${esc(c.text.slice(0,180))}</button></li>`;}).join('')}</ul>`:'<p>No nested parent or child ideas in this passage.</p>'}`:`<div class="connection-origin">${esc(doc.title)}</div>`}<div class="connection-group"><h3>Links written in this document · ${out.length}</h3>${out.length?`<ul class="connection-links">${out.map(l=>`<li><span class="relation-label">links to</span><a href="${esc(l.href)}">${esc(l.label)}</a></li>`).join('')}</ul>`:'<p>No resolvable links are written in this document.</p>'}</div>${doc.links.some(l=>!l.href)?`<p>${doc.links.filter(l=>!l.href).length} links are unavailable in this local collection. Their labels remain in the document.</p>`:''}<div class="connection-group"><h3>Documents linking here · ${incoming.length}</h3>${incoming.length?`<ul>${incoming.map(d=>`<li><a href="${pageUrl(d.id)}">${esc(d.title)}</a></li>`).join('')}</ul>`:'<p>No incoming links in this collection.</p>'}</div>${p?`<details><summary>Shared annotations · ${shared.length} related passages</summary><p>Shared labels indicate a topic overlap. They do not establish agreement, support, or a causal relationship. Ordered by the number of shared labels, then document name.</p><ol>${shared.slice(0,12).map(({d,q,shared})=>`<li><a href="${pageUrl(d.id,'read',q.id)}">${esc(d.title)}, line ${q.startLine}</a><br><span class="relation-label">${esc(shared.join(', ').replace(/-/g,' '))}</span>${esc(q.text.slice(0,140))}…</li>`).join('')}</ol>${shared.length>12?`<p>Showing the first 12 of ${shared.length} related passages.</p>`:''}</details>`:'<p>Choose Source beside an idea below to explore its nested ideas and shared topics.</p>'}`;
  }
  document.addEventListener('click',e=>{const b=e.target.closest('[data-inspect]');if(b){returnFocus=b;inspect(b.dataset.inspect);writeState();}});
  $$('[data-hue]').forEach(b=>b.onclick=()=>{hue=b.dataset.hue;expanded=false;writeState();applyHue();});
  $('#close-inspector').onclick=()=>{selected=null;$$('.passage.selected').forEach(el=>el.classList.remove('selected'));$('#inspector').innerHTML=initialInspector;$('#context-label').textContent='Reading companion';$('#close-inspector').hidden=true;writeState();applyHue(false);if(returnFocus?.isConnected&&!returnFocus.closest('[hidden]'))returnFocus.focus();else $(`[data-hue="${hue}"]`).focus();};
  $('#outline-toggle').onclick=()=>{const open=$('#outline').hidden;$('#outline').hidden=!open;$('#outline-toggle').setAttribute('aria-expanded',String(open));};
  $('#reading-options').onclick=()=>{const open=$('#preferences').hidden;$('#preferences').hidden=!open;$('#reading-options').setAttribute('aria-expanded',String(open));};
  document.addEventListener('keydown',e=>{if(e.key==='Escape'&&!$('#preferences').hidden){$('#preferences').hidden=true;$('#reading-options').setAttribute('aria-expanded','false');$('#reading-options').focus();}});
  function preferences(save=false){document.body.classList.toggle('neutral',$('#quiet-colors').checked);document.body.classList.toggle('large-text',$('#text-size').value==='large');document.body.classList.toggle('larger-text',$('#text-size').value==='larger');if(save)try{localStorage.setItem('chromatic-reading',JSON.stringify({size:$('#text-size').value,neutral:$('#quiet-colors').checked}));}catch{say('Reading options apply for this visit. Browser storage is unavailable.');}}
  try{const p=JSON.parse(localStorage.getItem('chromatic-reading')??'{}');$('#text-size').value=['standard','large','larger'].includes(p.size)?p.size:'standard';$('#quiet-colors').checked=!!p.neutral;}catch{}
  $('#text-size').onchange=()=>preferences(true);$('#quiet-colors').onchange=()=>preferences(true);$('#reset-preferences').onclick=()=>{$('#text-size').value='standard';$('#quiet-colors').checked=false;preferences(true);say('Reading options reset.');};preferences();
  if(matchMedia('(max-width:760px)').matches)$('.library-details').open=false;
  if(params.get('rev')&&params.get('rev')!==doc.revision){const warning=document.createElement('p');warning.className='revision-warning';warning.textContent='This link refers to a different source edition. The current document is shown; its passage location may have changed.';$('.document-intro').prepend(warning);selected=null;}
  window.addEventListener('popstate',()=>{const p=new URLSearchParams(location.search);hue=config.hues.some(h=>h.id===p.get('hue'))?p.get('hue'):'read';selected=doc.passages.find(x=>x.id===p.get('focus'))?.id??null;expanded=false;applyHue();if(selected)inspect(selected,false);else{$('#inspector').innerHTML=initialInspector;$('#close-inspector').hidden=true;$('#context-label').textContent='Reading companion';$$('.passage.selected').forEach(e=>e.classList.remove('selected'));}});
  applyHue(false);if(selected){inspect(selected,false);document.getElementById(selected)?.scrollIntoView({block:'center'});}writeState(true);
})();
