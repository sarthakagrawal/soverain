type Any = any;
const $=(s:string)=>document.querySelector(s) as HTMLElement;
const esc=(v:unknown)=>String(v??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]!));
let token="",readRoots:string[]=[],state:Any={cases:[],sources:[],versions:[],claims:[],evidence:[]};
let view="sources",selected:Any=null,comparison:Any=null,graph:Any=null,refs:Any=null,search:Any=null,style="apa";
let passage:Any=null,modalContext:Any=null,toastTimer:any;
async function api(path:string,body?:unknown) {
  const response=await fetch(path,{method:body===undefined?"GET":"POST",headers:body===undefined?{}:{"Content-Type":"application/json","X-Winnow-Token":token},body:body===undefined?undefined:JSON.stringify(body)});
  const result=await response.json();if(!response.ok)throw new Error(result.error?.message||"The operation could not be completed.");return result;
}
function notify(message:string,persistent=false){clearTimeout(toastTimer);$("#toast").textContent=message;$("#toast").classList.add("visible");if(!persistent)toastTimer=setTimeout(()=>$("#toast").classList.remove("visible"),4200);}
async function update(){state=await api("/api/state"+(state.caseId?"?case="+encodeURIComponent(state.caseId):""));if(state.caseId)localStorage.setItem("winnow-investigation",state.caseId);refs=null;graph=null;}
const version=(id:string)=>state.versions?.find((v:Any)=>v.id===id);
const shortDate=(s:string)=>new Date(s).toLocaleDateString(undefined,{month:"short",day:"numeric",year:"numeric"});
function heading(kicker:string,title:string,description:string,action=""){return '<div class="page-heading"><div><div class="eyebrow">'+esc(kicker)+'</div><h1>'+esc(title)+'</h1><p>'+esc(description)+'</p></div><div class="toolbar">'+action+'</div></div>';}
function button(action:string,label:string,extra="",className=""){return '<button type="button" class="'+className+'" data-action="'+action+'" '+extra+'>'+label+"</button>";}
function empty(title:string,description:string,buttons=""){return '<div class="empty"><h2>'+esc(title)+'</h2><p>'+esc(description)+'</p><div class="toolbar">'+buttons+"</div></div>";}
function badges(v:Any){return '<span class="badge neutral">'+esc(v.payload.format.toUpperCase())+'</span> <span class="badge neutral">Edition '+v.payload.number+"</span>";}
function layout(content:string) {
  const current=state.cases.find((c:Any)=>c.id===state.caseId);
  const review=state.evidence.filter((e:Any)=>e.impact.state==="review-needed").length;
  const nav=[["sources","▤","Sources",state.sources.length],["claims","◇","Claims",state.claims.length],["changes","⇄","Changes",review],["graph","⌘","Provenance",""],["references","¶","References",""]];
  $("#app").innerHTML='<div class="shell"><aside class="rail"><div class="logo"><span class="brand-mark">w</span>Winnow</div><div class="eyebrow">Investigation</div>'+
    '<select id="case-picker" aria-label="Current investigation">'+(state.cases.length?state.cases.map((c:Any)=>'<option value="'+c.id+'" '+(c.id===state.caseId?"selected":"")+'>'+esc(c.payload.title)+'</option>').join(""):'<option>No investigation yet</option>')+'</select>'+
    button("new-case","+ New investigation","","new-case quiet")+'<nav class="nav" aria-label="Workspace">'+nav.map(([id,icon,label,count])=>'<button data-action="nav" data-view="'+id+'" class="'+(view===id?"active":"")+'" '+(view===id?'aria-current="page"':"")+'><span class="symbol" aria-hidden="true">'+icon+'</span>'+label+(count?'<span class="count">'+count+'</span>':"")+'</button>').join("")+
    '</nav><div class="rail-bottom">'+button("history","View library history","","quiet small full-width")+button("verify","Check source integrity","","quiet small full-width")+
    '<p><span class="local-dot"></span>Your library stays local.<br>Sources keep their history.</p></div></aside><div class="main-wrap"><header class="topbar"><div class="crumb"><span>Your library</span><span> / </span><strong>'+esc(current?.payload.title||"New investigation")+
    '</strong></div><div class="toolbar">'+button("export","Export","","small")+button("add-source","+ Add source","","primary small")+'</div></header><main id="main">'+
    (current?.payload.demo?'<div class="demo-banner"><span class="badge warn">GUIDED EXAMPLE</span><span>These are synthetic sources. Explore the evidence, or start your own investigation.</span>'+button("new-case","Start yours","","quiet small")+'</div>':"")+content+
    '<p class="footer-note">A source can support a claim. An integrity check verifies the record—not the truth of the claim.</p></main></div></div>';
}
function renderSources() {
  if(selected)return renderReader();
  const needs=state.evidence.filter((e:Any)=>e.impact.state==="review-needed").length;
  let out=heading("Source library","Follow the evidence.","Capture a source once. Keep every edition. Know exactly what your claims refer to.",button("discover","Find public sources","","small"));
  if(!state.caseId)return out+empty("Begin with a question.","Create an investigation to collect documents, connect exact passages to claims, and follow how the evidence changes.",button("new-case","New investigation","","primary")+button("demo","Explore an example"));
  out+='<div class="stats"><div class="stat"><strong>'+state.sources.length+'</strong><span>Sources captured</span></div><div class="stat"><strong>'+state.versions.length+'</strong><span>Preserved editions</span></div><div class="stat"><strong>'+state.claims.length+'</strong><span>Claims to examine</span></div><div class="stat"><strong>'+needs+'</strong><span>Citations to revisit</span></div></div>';
  out+='<form id="search-form" class="searchbar"><input name="query" aria-label="Search captured sources" placeholder="Search your sources, or query a Renown rag such as ^evidence"><button type="submit">Search library</button>'+button("directory","Connect Renown folder","","small")+'</form>';
  if(search) {
    const hits=search.hits||[];
    out+='<section class="panel"><div class="section-line"><h2>Search results</h2>'+button("clear-search","Clear","","quiet small")+'</div><p class="muted">'+esc(search.coverage||"Renown query over the captured library")+'</p>';
    if(search.mode==="renown") {
      const results=search.result?.matches||[];
      out+='<p>'+results.length+' matching structured passages.</p><ul class="result-list">'+results.slice(0,20).map((m:Any)=>'<li><h3>'+esc(m.title)+'</h3><p>'+esc(m.text)+'</p><small>'+esc(m.recordKind)+' · bytes '+m.span.startByte+'–'+m.span.endByte+'</small><br>'+(m.versionId?button("open-version","Inspect edition",'data-id="'+m.versionId+'"',"small"):"")+'</li>').join("")+'</ul>';
    } else out+='<ul class="result-list">'+hits.map((h:Any)=>'<li><h3>'+esc(h.title)+'</h3><p>'+esc(h.excerpt)+'</p><small class="muted">Matched: '+esc(h.matchedTerms.join(", "))+'</small><br>'+button("open-source","Read source",'data-id="'+h.sourceId+'"',"small")+'</li>').join("")+'</ul>'+(hits.length?"":"<p>No literal matches in the captured sources.</p>");
    out+="</section>";
  }
  out+='<div class="section-line"><h2>All sources</h2><span class="eyebrow">Originals preserved</span></div>';
  if(!state.sources.length)return out+empty("Add your first source.","Paste a public URL or DOI, bring a document, or connect a Renown folder.",button("add-source","Add a source","","primary"));
  return out+'<div class="source-grid">'+state.sources.map((s:Any)=>{
    const v=s.latest,p=v.payload,count=state.versions.filter((x:Any)=>x.payload.sourceId===s.id).length;
    const pending=state.evidence.some((e:Any)=>version(e.payload.versionId)?.payload.sourceId===s.id&&e.impact.state==="review-needed");
    return '<button class="source-card" data-action="open-source" data-id="'+s.id+'"><span class="card-arrow">↗</span><span class="format">'+esc(p.format.toUpperCase())+
      '</span><h3>'+esc(p.metadata.title)+'</h3><p>'+esc(p.metadata.authors.join(" · ")||"Author not recorded")+'</p><div class="card-bottom"><span class="badge '+(pending?"warn":"neutral")+'">'+
      (pending?"Evidence needs review":count+" "+(count===1?"edition":"editions"))+'</span><span>'+shortDate(p.capturedAt)+'</span></div></button>';
  }).join("")+"</div>";
}
function renderReader() {
  const v=selected.version,p=v.payload;
  return button("back-sources","← All sources","","quiet small")+heading(p.format==="rn"?"Renown document":"Source document",p.metadata.title,"You are reading a preserved edition. Select an exact passage to connect it to a claim.",
    button("new-edition","Add edition","","small")+button("refresh-source","Check for updates","","small"))+
    '<div class="reader-layout"><section class="reader-sheet"><div class="reader-top"><span>'+badges(v)+'</span><div class="toolbar">'+button("source-claim","Record source claim","","small")+button("passage","Link a passage","","small")+'</div></div>'+
    '<pre id="source-text" class="reader-text" tabindex="0">'+esc(selected.content||"Only bibliographic metadata is available. Capture the full source before linking evidence.")+
    '</pre><div class="reader-footer">Captured '+shortDate(p.capturedAt)+' · '+esc(p.metadataOrigin==="manual"?"Metadata supplied by reader":p.metadataOrigin==="crossref"?"Metadata from Crossref":"Metadata extracted from source")+'</div></section>'+
    '<aside class="reader-side"><section class="panel"><h2>Source details</h2><dl class="detail-list"><dt>Author</dt><dd>'+esc(p.metadata.authors.join("; ")||"Not recorded")+
    '</dd><dt>Published</dt><dd>'+esc(p.metadata.date||"Not recorded")+'</dd><dt>Source</dt><dd>'+esc(p.metadata.url||"Locally supplied document")+
    '</dd>'+(p.format==="xml"?'<dt>Recorded authority</dt><dd>'+esc(p.authority.replaceAll("_"," "))+'</dd><dt>Current through</dt><dd>'+esc(p.currentThrough||"Not established")+'</dd>':"")+'</dl><div class="toolbar">'+button("metadata","Edit metadata","","small quiet")+button("raw","Original file","","small quiet")+'</div>'+
    (selected.renown?.rags.length?'<div class="section-line"><h2>Written rags</h2></div><div class="tags">'+selected.renown.rags.map((r:string)=>'<span class="tag">^'+esc(r)+'</span>').join("")+'</div>':"")+
    '</section><section class="panel"><h2>Edition history</h2>'+selected.versions.map((x:Any)=>'<button class="history-item '+(x.id===v.id?"active":"")+'" data-action="edition" data-id="'+x.id+'">Edition '+x.payload.number+
    '<br><span class="muted">'+shortDate(x.payload.capturedAt)+'</span></button>').join("")+'</section><section class="panel"><h2>Capture notes</h2>'+p.gaps.map((g:string)=>'<p>'+esc(g)+'</p>').join("")+
    '<p class="digest">'+esc(p.rawHash)+'</p></section>'+(p.references.length?'<section class="panel"><h2>Linked source candidates</h2><p class="muted">Links found in this document. Capture and review each source before treating it as evidence.</p>'+p.references.slice(0,10).map((url:string)=>'<p class="digest">'+esc(url)+'</p>'+button("capture-reference","Capture linked source",'data-url="'+esc(url)+'"',"small")).join("")+'</section>':"")+'</aside></div>';
}
function renderClaims() {
  let out=heading("Claims & evidence","What supports this?","Keep assertions, quotations, and your interpretation of their relationship distinct.",button("new-claim","+ New claim","","primary small"));
  if(!state.claims.length)return out+empty("A claim starts the inquiry.","Write an assertion, then attach exact supporting, contradictory, or contextual passages.",button("new-claim","Add a claim","","primary"));
  return out+state.claims.map((c:Any)=>{
    const links=state.evidence.filter((e:Any)=>e.payload.claimId===c.id);
    return '<article class="claim-card" id="claim-'+c.id+'"><div class="claim-head"><div><div class="eyebrow">Claim · '+links.filter((e:Any)=>e.impact.state!=="superseded").length+' evidence links</div><h2>'+
      esc(c.payload.statement)+'</h2>'+(c.payload.originVersionId?'<p class="muted">Claim recorded from '+esc(version(c.payload.originVersionId)?.payload.metadata.title)+' · edition '+version(c.payload.originVersionId)?.payload.number+'</p>'+button("open-version","Inspect claim origin",'data-id="'+c.payload.originVersionId+'"',"quiet small"):"")+'</div>'+button("attach","Attach evidence",'data-claim="'+c.id+'"',"small")+'</div>'+
      (links.length?links.map((e:Any)=>{
        const v=version(e.payload.versionId),impact=e.impact,rel=e.payload.relation;
        return '<section class="evidence '+esc(rel)+'"><div class="evidence-meta"><div><span class="badge '+(rel==="contradicts"?"contra":"neutral")+'">'+esc(rel)+'</span> '+
          '<span class="badge '+(impact.state==="review-needed"?"warn":"neutral")+'">'+esc(impact.state.replaceAll("-"," "))+'</span></div><span class="source-label">'+
          esc(v?.payload.metadata.title||"Source")+' · edition '+(v?.payload.number||"")+'</span></div><blockquote>'+esc(e.payload.quotation)+'</blockquote><p class="rationale">'+
          esc(e.payload.rationale||"No interpretation note added.")+'</p><div class="evidence-meta"><small class="muted">Reviewed by '+esc(e.payload.reviewer)+'</small><div class="toolbar">'+
          button("open-version","Inspect source",'data-id="'+e.payload.versionId+'"',"quiet small")+
          (impact.state==="review-needed"?button("compare-evidence","See changes",'data-id="'+e.id+'"',"quiet small"):"")+
          (impact.state==="review-needed"&&impact.quotationStatus==="unchanged"?button("reanchor","Confirm in new edition",'data-id="'+e.id+'"',"small"):"")+'</div></div>'+
          (impact.state==="review-needed"?'<div class="review-notice">A newer edition exists. This quotation is '+esc(impact.quotationStatus)+' there. Your citation still points to the edition you examined.</div>':"")+'</section>';
      }).join(""):'<section class="evidence"><p class="muted">No evidence linked yet.</p></section>')+"</article>";
  }).join("");
}
function versionOptions(value?:string,xml=false){return (state.versions||[]).filter((v:Any)=>!xml||v.payload.format==="xml").map((v:Any)=>'<option value="'+v.id+'" '+(v.id===value?"selected":"")+'>'+esc(v.payload.metadata.title)+' · edition '+v.payload.number+"</option>").join("");}
function renderChanges() {
  let out=heading("Version comparison","See what changed.","Compare exact captured text, then revisit the claims that depend on it.");
  if((state.versions?.length||0)<2)return out+empty("Bring another edition.","Add a revised document or another source to compare their captured text.",button("add-source","Add source","","primary"));
  const newest=state.versions.find((v:Any)=>v.payload.parentId),before=comparison?.before.id||newest?.payload.parentId||state.versions[0].id;
  const after=comparison?.after.id||newest?.id||state.versions[1].id;
  out+='<section class="panel"><form id="compare-form" class="compare-controls"><label>Earlier or baseline<select name="before">'+versionOptions(before)+'</select></label><span class="arrow">→</span><label>Later or comparison<select name="after">'+versionOptions(after)+'</select></label><button class="primary" type="submit">Compare</button></form></section>';
  if(comparison)out+='<section class="panel"><div class="section-line"><h2>Exact text changes</h2><span class="badge neutral">'+comparison.addedBytes+' bytes added · '+comparison.removedBytes+' removed</span></div>'+
    '<div class="legend"><span>Added</span><span>Removed</span></div>'+(comparison.coarse?'<p class="warning-list">Large changes use a coarser comparison. Original text is preserved exactly.</p>':"")+
    '<pre class="diff-output">'+comparison.chunks.map((c:Any)=>c.kind==="same"?esc(c.text):c.kind==="added"?"<ins>"+esc(c.text)+"</ins>":"<del>"+esc(c.text)+"</del>").join("")+"</pre></section>";
  if(comparison?.metadataChanges?.length)out+='<section class="panel"><h2>Bibliographic changes</h2>'+comparison.metadataChanges.map((change:Any)=>'<div class="reference-record"><div><h3>'+esc(change.field)+'</h3><p><del>'+esc(String(change.before)||"Not recorded")+'</del> → <ins>'+esc(String(change.after)||"Not recorded")+'</ins></p></div></div>').join("")+'</section>';
  if(state.versions.filter((v:Any)=>v.payload.format==="xml").length>=2)out+='<section class="panel"><h2>Legislative analysis</h2><p class="muted">Use Winnow’s legislative reader with captured XML. Missing or ambiguous baselines remain unresolved.</p><form id="legislation-form" class="form-grid"><label>Instruction or first XML<select name="sourceVersionId">'+versionOptions(undefined,true)+'</select></label><label>Baseline or second XML<select name="targetVersionId">'+versionOptions(undefined,true)+'</select></label><label>Reading mode<select name="mode"><option value="bill-law">Bill against baseline</option><option value="amendment-bill">Amendment against bill</option><option value="version-version">XML version comparison</option></select></label><div class="toolbar"><button type="submit">Analyze legislation</button></div></form></section>';
  for(const run of (state.analyses||[]).slice().reverse()) {
    const result=run.payload.result;
    out+='<section class="panel"><h2>Legislative reading · '+esc(run.payload.mode)+'</h2><p class="warning-list">'+(result.coverage_gaps||[]).map(esc).join("<br>")+'</p>'+
      (result.changes||[]).map((c:Any)=>'<article class="reference-record"><div><span class="badge neutral">'+esc(c.operation)+'</span> <span class="badge '+(c.match_status==="unique"?"neutral":"warn")+'">'+
        esc(c.match_status)+'</span><p><del>'+esc(c.before_text)+'</del></p><p><ins>'+esc(c.after_text)+'</ins></p></div></article>').join("")+'</section>';
  }
  return out;
}
function renderGraph() {
  let out=heading("Provenance map","A visible chain of evidence.","Follow sources through their editions to the claims they support or challenge.");
  if(!state.caseId)return out+empty("Begin an investigation.","Its sources, editions, and evidence will appear here.",button("new-case","New investigation","","primary"));
  if(!graph)return out+'<div class="loading">Drawing the captured evidence…</div>';
  if(!graph.nodes.length)return out+empty("Your evidence map starts with a source.","Source editions and evidence links will appear here.");
  const nodes=graph.nodes.slice(0,80),positions=new Map<string,{x:number;y:number}>();
  const columns=["source","version","claim"],height=Math.max(...columns.map(k=>nodes.filter((n:Any)=>n.kind===k).length))*85+90;
  columns.forEach((kind,col)=>nodes.filter((n:Any)=>n.kind===kind).forEach((n:Any,i:number)=>positions.set(n.id,{x:25+col*290,y:75+i*85})));
  const edges=graph.edges.filter((e:Any)=>positions.has(e.from)&&positions.has(e.to));
  out+='<section class="panel graph-panel"><svg class="graph-svg" viewBox="0 0 880 '+height+'" role="img" aria-label="Provenance graph linking sources, editions, and claims">'+
    columns.map((c,i)=>'<text x="'+(25+i*290)+'" y="29" class="graph-heading">'+({source:"SOURCES",version:"PRESERVED EDITIONS",claim:"CLAIMS"}[c])+'</text>').join("")+
    edges.map((e:Any)=>{const a=positions.get(e.from)!,b=positions.get(e.to)!;
      const x1=a.x+210,y1=a.y+24,x2=b.x,y2=b.y+24;
      return '<path class="graph-line '+esc(e.kind)+'" d="M '+x1+' '+y1+' C '+(x1+65)+' '+y1+', '+(x2-65)+' '+y2+', '+x2+' '+y2+'"/>'+
        (e.kind!=="has-version"&&e.kind!=="next-version"?'<text class="edge-label" x="'+((x1+x2)/2-12)+'" y="'+((y1+y2)/2-7)+'">'+esc(e.kind)+(e.state==="review-needed"?" · review":e.state==="superseded"?" · earlier":"")+'</text>':"");}).join("")+
    nodes.map((n:Any)=>{const p=positions.get(n.id)!;
      return '<g class="graph-node '+n.kind+'" role="button" tabindex="0" aria-label="'+esc(n.label)+'" data-action="graph-node" data-kind="'+n.kind+'" data-id="'+n.id+'">'+
        '<rect x="'+p.x+'" y="'+p.y+'" width="210" height="57"/><text class="node-kind" x="'+(p.x+13)+'" y="'+(p.y+17)+'">'+n.kind.toUpperCase()+
        '</text><text x="'+(p.x+13)+'" y="'+(p.y+37)+'">'+esc(n.label.length>30?n.label.slice(0,29)+"…":n.label)+'</text></g>';}).join("")+"</svg></section>"+
    '<p class="muted">'+esc(graph.coverage)+(graph.nodes.length>80?" · Showing 80 of "+graph.nodes.length+" nodes; the export retains the full graph.":"")+'</p>';
  return out;
}
function renderReferences() {
  let out=heading("Citation workbench","References you can trace.","Format your bibliography while retaining the exact source editions behind it.");
  if(!state.caseId)return out+empty("Begin an investigation.","Capture source metadata to format your bibliography.",button("new-case","New investigation","","primary"));
  out+='<section class="panel"><div class="section-line"><h2>Bibliography</h2><label><span class="eyebrow">Citation style</span><select id="style-picker" aria-label="Citation style"><option value="apa" '+(style==="apa"?"selected":"")+'>APA</option><option value="mla" '+(style==="mla"?"selected":"")+'>MLA</option><option value="chicago" '+(style==="chicago"?"selected":"")+'>Chicago</option></select></label></div>';
  if(!refs)return out+'<div class="loading">Formatting references…</div></section>';
  out+='<pre class="references">'+esc(refs.text||"Add a source to begin your bibliography.")+'</pre><div class="export-row">'+
    [["text","Bibliography"],["bibtex","BibTeX"],["ris","RIS"],["csl","CSL-JSON"],["html","Evidence report"],["bundle","Portable bundle"]].map(([format,label])=>button("download",label!,'data-format="'+format+'"',"small")).join("")+
    '</div>'+(refs.warnings.length?'<p class="warning-list">'+refs.warnings.map(esc).join("<br>")+'</p>':"")+'</section><section class="panel"><h2>Referenced editions</h2>';
  out+=(refs.versions||[]).map((v:Any)=>'<div class="reference-record"><div><h3>'+esc(v.payload.metadata.title)+'</h3><p>Edition '+v.payload.number+' · captured '+shortDate(v.payload.capturedAt)+'</p></div>'+
    button("open-version","Inspect",'data-id="'+v.id+'"',"quiet small")+'</div>').join("")+'</section>';return out;
}
function render(){layout(view==="sources"?renderSources():view==="claims"?renderClaims():view==="changes"?renderChanges():view==="graph"?renderGraph():renderReferences());}
async function navigate(name:string){view=name;selected=null;search=null;render();if(name==="graph"&&state.caseId){graph=await api("/api/graph?case="+state.caseId);render();}if(name==="references"&&state.caseId){refs=await api("/api/references?case="+state.caseId+"&style="+style);render();}}
async function openSource(id:string,edition?:string){selected=await api("/api/source?id="+id+(edition?"&version="+edition:""));view="sources";render();}
function showDialog(title:string,body:string,kind:string,submit="Save") {
  const dialog=$("#dialog") as HTMLDialogElement;
  dialog.innerHTML='<form data-kind="'+kind+'"><div class="dialog-head"><h2>'+esc(title)+'</h2>'+button("close","×","aria-label=\"Close dialog\"","quiet")+
    '</div><div class="dialog-body">'+body+'<div class="form-error" role="alert"></div></div><div class="dialog-footer">'+button("close","Cancel","","quiet")+
    (kind!=="info"?'<button type="submit" class="primary">'+submit+'</button>':"")+"</div></form>";dialog.showModal();
}
function closeDialog(){($("#dialog") as HTMLDialogElement).close();}
function sourceDialog(revision=false) {
  modalContext=revision?{sourceId:selected.source.id,expectedVersionId:selected.version.id}:null;
  showDialog(revision?"Add a new edition":"Add a source",(!revision?'<label>Public URL, DOI, or congressional identifier<input name="url" placeholder="https://… or 10.…"></label><div class="or-divider">or bring a document</div>':"<p>The earlier edition and every citation to it will be preserved.</p>")+
    '<div class="form-grid"><label class="full">Document file<input type="file" name="file" accept=".rn,.txt,.md,.html,.htm,.xml,.pdf"><small>Renown, text, HTML, XML, or text-bearing PDF · up to 16 MB</small></label>'+
    '<label>Source title<input name="title" placeholder="A title you will recognize" value="'+esc(revision?selected.version.payload.metadata.title:"")+'"></label><label>Pasted content type<select name="format"><option value="rn">Renown</option><option value="txt">Plain text</option><option value="md">Markdown</option><option value="html">HTML</option><option value="xml">XML</option></select></label>'+
    '<label class="full">Or paste source text<textarea name="content" rows="6" placeholder="Keep the source’s original wording…"></textarea></label></div>',"source","Capture source");
}
function selectedPassage() {
  const selection=window.getSelection(),pre=$("#source-text");
  if(!selection?.rangeCount||!selection.toString()||!pre?.contains(selection.anchorNode))return null;
  const range=selection.getRangeAt(0);
  if(!pre.contains(range.endContainer))return null;
  const before=range.cloneRange();before.selectNodeContents(pre);before.setEnd(range.startContainer,range.startOffset);
  const start=new TextEncoder().encode(before.toString()).length,quotation=range.toString();
  return {versionId:selected.version.id,start,end:start+new TextEncoder().encode(quotation).length,quotation};
}
function evidenceDialog(claimId?:string,usePassage=false) {
  passage=usePassage?selectedPassage():null;
  modalContext={claimId,versionId:passage?.versionId||selected?.version.id};
  const existing=state.claims.map((c:Any)=>'<option value="'+c.id+'" '+(claimId===c.id?"selected":"")+'>'+esc(c.payload.statement)+'</option>').join("");
  showDialog("Connect evidence","<p>A relationship is your reviewed interpretation. The quotation will be checked against the exact captured edition.</p>"+
    '<div class="form-grid"><label class="full">Claim<select name="claimId"><option value="">Create a new claim</option>'+existing+'</select></label>'+
    '<label class="full">New claim statement<textarea name="statement" rows="2" placeholder="What does this evidence help you examine?"></textarea></label>'+
    '<label class="full">Source edition<select name="versionId">'+versionOptions(modalContext.versionId)+'</select></label>'+
    '<label class="full">Exact quotation<textarea name="quotation" rows="4" required>'+esc(passage?.quotation||"")+'</textarea><small>Select a passage in the reader to disambiguate repeated words.</small></label>'+
    '<label>Relationship<select name="relation"><option value="context">Provides context</option><option value="supports">Supports</option><option value="contradicts">Contradicts</option><option value="quotation">Quoted from</option><option value="derivation">Derived from</option></select></label>'+
    '<label>Reviewed by<input name="reviewer" value="Local reader" required></label><label class="full">Why this relationship?<textarea name="rationale" rows="2"></textarea></label></div>',"evidence","Link evidence");
}
function metadataDialog(){
  const m=selected.version.payload.metadata;modalContext={versionId:selected.version.id};
  showDialog("Source metadata","<p>Corrections create a new recorded edition. Existing citations retain the metadata they used.</p><div class=\"form-grid\">"+
    '<label class="full">Title<input name="title" value="'+esc(m.title)+'" required></label><label class="full">Authors<textarea name="authors" rows="2">'+esc(m.authors.join("\n"))+'</textarea><small>One per line. Use “Family, Given” for people; ordinary text for organizations.</small></label>'+
    ["date","publisher","container","doi","url","volume","issue","pages"].map(k=>'<label>'+({date:"Publication date",publisher:"Publisher",container:"Journal or collection",doi:"DOI",url:"Source URL",volume:"Volume",issue:"Issue",pages:"Pages"}[k])+
      '<input name="'+k+'" value="'+esc(m[k])+'"></label>').join("")+
    '<label class="full">Source type<select name="type">'+["document","webpage","article-journal","book","chapter","report","legislation","dataset"].map(t=>'<option '+(m.type===t?"selected":"")+' value="'+t+'">'+t.replaceAll("-"," ")+'</option>').join("")+'</select></label>'+
    (selected.version.payload.format==="xml"?'<div class="full"><h3>Legislative source context</h3><p>Record the source classification and currency you established. These reader-supplied annotations do not certify current law.</p></div><label>Recorded authority<select name="authority">'+["unavailable","official_code","official_bill","house_compilation"].map(a=>'<option value="'+a+'" '+(selected.version.payload.authority===a?"selected":"")+'>'+a.replaceAll("_"," ")+'</option>').join("")+'</select></label><label>Current through<input name="currentThrough" value="'+esc(selected.version.payload.currentThrough)+'" placeholder="Date or explicitly unresolved"></label>':"")+'</div>',"metadata","Save new edition");
}
async function download(format:string){
  if(!state.caseId)return;
  const response=await fetch("/api/export?case="+state.caseId+"&format="+format+"&style="+style);
  if(!response.ok){const result=await response.json();throw Error(result.error?.message||"The export failed.");}
  const address=URL.createObjectURL(await response.blob()),link=document.createElement("a");
  link.href=address;link.download=/filename="([^"]+)"/.exec(response.headers.get("Content-Disposition")||"")?.[1]||"winnow-export";
  document.body.append(link);link.click();link.remove();setTimeout(()=>URL.revokeObjectURL(address),10000);
  notify("Export prepared. Your investigation remains open.");
}
document.addEventListener("click",async event=>{
  const target=(event.target as Element).closest("[data-action]") as HTMLElement|null;if(!target)return;
  event.preventDefault();const action=target.dataset.action!;
  try {
    if(action==="close"){closeDialog();return;}
    if(action==="nav"){await navigate(target.dataset.view!);return;}
    if(action==="new-case"){showDialog("New investigation",'<div class="form-grid"><label class="full">Title<input name="title" required placeholder="The question you want to examine"></label><label class="full">Description<textarea name="description" rows="3" placeholder="What would good evidence help establish?"></textarea></label></div>',"case","Create investigation");return;}
    if(action==="demo"){notify("Preparing the example…",true);const c=await api("/api/demo",{});state.caseId=c.id;await update();render();notify("The example is ready.");return;}
    if(action==="add-source"||action==="new-edition"){if(!state.caseId){notify("Create an investigation first.");return;}sourceDialog(action==="new-edition");return;}
    if(action==="open-source"){await openSource(target.dataset.id!);return;}
    if(action==="open-version"){const v=version(target.dataset.id!);await openSource(v.payload.sourceId,v.id);return;}
    if(action==="back-sources"){selected=null;render();return;}
    if(action==="edition"){await openSource(selected.source.id,target.dataset.id);return;}
    if(action==="metadata"){metadataDialog();return;}
    if(action==="raw"){window.location.href="/api/raw?version="+selected.version.id;return;}
    if(action==="refresh-source"){notify("Checking the source…",true);await api("/api/sources/refresh",{sourceId:selected.source.id,expectedVersionId:selected.version.id});await update();await openSource(selected.source.id);notify("Source checked; captured editions are preserved.");return;}
    if(action==="passage"){evidenceDialog(undefined,true);return;}
    if(action==="source-claim"){
      passage=selectedPassage();modalContext={versionId:selected.version.id};
      showDialog("Record a claim from this source",'<p>Preserve where the assertion was made, then attach evidence from this or another source.</p><label>Exact source passage<textarea name="quotation" rows="4" required>'+esc(passage?.quotation||"")+'</textarea></label><label>Claim statement<textarea name="statement" rows="3" placeholder="Leave blank to use the exact source passage."></textarea></label>',"source-claim","Record source claim");return;
    }
    if(action==="capture-reference"){
      sourceDialog();(($("#dialog") as HTMLDialogElement).querySelector('[name="url"]') as HTMLInputElement).value=target.dataset.url!;return;
    }
    if(action==="attach"){evidenceDialog(target.dataset.claim);return;}
    if(action==="new-claim"){if(!state.caseId){notify("Create an investigation first.");return;}showDialog("Record a claim",'<label>Statement<textarea name="statement" rows="4" required placeholder="Write the assertion you want to examine."></textarea></label>',"claim","Record claim");return;}
    if(action==="compare-evidence"){const e=state.evidence.find((x:Any)=>x.id===target.dataset.id);comparison=await api("/api/compare?before="+e.payload.versionId+"&after="+e.impact.latestVersionId);await navigate("changes");return;}
    if(action==="reanchor"){const e=state.evidence.find((x:Any)=>x.id===target.dataset.id);await api("/api/evidence/reanchor",{evidenceId:e.id,versionId:e.impact.latestVersionId});await update();render();notify("Linked to the new edition. Earlier evidence is preserved.");return;}
    if(action==="download"){await download(target.dataset.format!);return;}
    if(action==="export"){showDialog("Export this investigation","<p>Download a portable record with exact source editions and evidence. Nothing is published automatically.</p><div class=\"export-row\">"+
      [["bundle","Complete evidence bundle"],["html","Readable report"],["rn","Renown record"],["text","Bibliography"],["bibtex","BibTeX"],["ris","RIS"],["csl","CSL-JSON"]].map(([f,l])=>button("download",l!,'data-format="'+f+'"',"small")).join("")+
      '</div><div class="or-divider">bring an existing investigation</div>'+button("import-bundle","Import evidence bundle","","small"),"info");return;}
    if(action==="import-bundle"){showDialog("Import evidence bundle",'<p>Source digests, quotations, and relationships are checked before any records are added.</p><label>Winnow JSON bundle<input type="file" name="file" accept=".json" required></label>',"bundle","Verify and import");return;}
    if(action==="clear-search"){search=null;render();return;}
    if(action==="directory"){showDialog("Connect a Renown folder",'<p>Files are read into preserved snapshots. The original folder is never changed.</p><label>Folder path<input name="path" required placeholder="/path/to/your/Renown/folder"></label><p>Selected read roots: '+esc(readRoots.join(", ")||"None. Restart Winnow with a read root to connect a folder.")+'</p>',"directory","Import snapshots");return;}
    if(action==="discover"){showDialog("Find public sources",'<p>Your query is sent only when you search. Results remain candidates until you capture their source.</p><div class="form-grid"><label class="full">Search query<input name="query" required placeholder="Title, author, DOI, or research question"></label><label>Search collection<select name="provider"><option value="crossref">Crossref scholarly metadata</option><option value="searxng">Configured web search</option></select></label></div><div id="discovery-results"></div>',"discover","Search");return;}
    if(action==="capture-discovered"){notify("Capturing selected source…",true);await api("/api/sources/url",{caseId:state.caseId,url:target.dataset.url});await update();closeDialog();selected=null;view="sources";render();notify("Source metadata captured. Full text may still be needed.");return;}
    if(action==="verify"){notify("Checking captured records…",true);const checked=await api("/api/verify");showDialog("Source integrity",'<p>'+(checked.ok?"All captured digests and evidence references passed.":"Some records need attention.")+'</p><ul class="warning-list">'+checked.problems.map((p:string)=>"<li>"+esc(p)+"</li>").join("")+'</ul><p>'+esc(checked.meaning)+'</p>',"info");notify(checked.ok?"Integrity checks passed.":"Integrity checks found a problem.");return;}
    if(action==="history"){showDialog("Library history","<p>Every recorded operation has a preserved Writ version.</p>"+state.history.map((h:Any)=>'<div class="timeline-row"><code>'+esc(h.commit.slice(0,12))+'</code><p>'+esc(h.subject)+'</p><small>'+esc(new Date(h.date).toLocaleString())+'</small></div>').join(""),"info");return;}
    if(action==="graph-node"){if(target.dataset.kind==="source")await openSource(target.dataset.id!);else if(target.dataset.kind==="version"){const v=version(target.dataset.id!);await openSource(v.payload.sourceId,v.id);}else{await navigate("claims");document.getElementById("claim-"+target.dataset.id)?.scrollIntoView();}return;}
  } catch(error){notify(error instanceof Error?error.message:String(error));}
});
document.addEventListener("keydown",event=>{if(event.key==="Enter"&&(event.target as Element).matches(".graph-node"))(event.target as HTMLElement).dispatchEvent(new MouseEvent("click",{bubbles:true}));});
document.addEventListener("change",async event=>{
  const target=event.target as HTMLSelectElement;
  try{
    if(target.id==="case-picker"){state.caseId=target.value;selected=null;comparison=null;await update();await navigate(view);}
    if(target.id==="style-picker"){style=target.value;refs=null;render();refs=await api("/api/references?case="+state.caseId+"&style="+style);render();}
  }catch(error){notify((error as Error).message);}
});
document.addEventListener("submit",async event=>{
  event.preventDefault();const form=event.target as HTMLFormElement,fd=new FormData(form);
  const get=(key:string)=>String(fd.get(key)||"");
  const submit=form.querySelector('[type="submit"]') as HTMLButtonElement|null;
  if(submit)submit.disabled=true;
  const errorBox=form.querySelector(".form-error");if(errorBox)errorBox.textContent="";
  try {
    if(form.id==="search-form"){search=await api("/api/search?case="+state.caseId+"&q="+encodeURIComponent(get("query")));render();return;}
    if(form.id==="compare-form"){comparison=await api("/api/compare?before="+get("before")+"&after="+get("after"));render();return;}
    if(form.id==="legislation-form"){notify("Reading the captured XML…",true);await api("/api/legislation",{sourceVersionId:get("sourceVersionId"),targetVersionId:get("targetVersionId"),mode:get("mode")});await update();render();notify("Legislative reading recorded.");return;}
    const kind=form.dataset.kind;
    if(kind==="case"){const c=await api("/api/investigations",{title:get("title"),description:get("description")});state.caseId=c.id;selected=null;view="sources";}
    if(kind==="claim")await api("/api/claims",{caseId:state.caseId,statement:get("statement")});
    if(kind==="source-claim"){
      const offsets=passage&&get("quotation")===passage.quotation?{start:passage.start,end:passage.end}:{};
      await api("/api/claims/from-source",{versionId:modalContext.versionId,quotation:get("quotation"),statement:get("statement")||undefined,...offsets});view="claims";selected=null;
    }
    if(kind==="source"){
      let result;
      if(get("url"))result=await api("/api/sources/url",{caseId:state.caseId,url:get("url")});
      else{
        const file=fd.get("file") as File|null;let data;
        if(file?.size){
          if(file.size>16*1024*1024)throw Error("Choose a source smaller than 16 MB.");
          data=await new Promise<string>((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve(String(reader.result).split(",")[1]!);reader.onerror=reject;reader.readAsDataURL(file);});
        }
        const suffix=file?.size?file.name.split(".").pop()!.toLowerCase():get("format");
        const format=({htm:"html",markdown:"md"} as Record<string,string>)[suffix]||suffix;
        result=await api("/api/sources/capture",{caseId:state.caseId,title:get("title")||file?.name||"Untitled source",
          ...(data?{data}:{content:get("content")}),format,...(modalContext||{})});
      }
      await update();selected=await api("/api/source?id="+result.version.payload.sourceId);view="sources";
    }
    if(kind==="metadata"){
      const m:Any={};for(const [k,v] of fd.entries())if(!["authority","currentThrough"].includes(k))m[k]=String(v);m.authors=get("authors").split("\n").map(s=>s.trim()).filter(Boolean);
      const result=await api("/api/sources/metadata",{versionId:modalContext.versionId,metadata:m,...(fd.has("authority")?{authority:get("authority"),currentThrough:get("currentThrough")}: {})});await update();selected=await api("/api/source?id="+result.version.payload.sourceId);
    }
    if(kind==="evidence"){
      let claimId=get("claimId");if(!claimId){
        const c=await api("/api/claims",{caseId:state.caseId,statement:get("statement")});claimId=c.id;
        const picker=form.elements.namedItem("claimId") as HTMLSelectElement;
        picker.add(new Option(c.payload.statement,c.id,true,true));
      }
      const offsets=passage&&get("versionId")===passage.versionId&&get("quotation")===passage.quotation?{start:passage.start,end:passage.end}:{};
      await api("/api/evidence",{claimId,versionId:get("versionId"),quotation:get("quotation"),relation:get("relation"),reviewer:get("reviewer"),rationale:get("rationale")||undefined,...offsets});
      view="claims";selected=null;
    }
    if(kind==="directory"){notify("Capturing the selected Renown folder…",true);await api("/api/sources/directory",{caseId:state.caseId,path:get("path")});selected=null;view="sources";}
    if(kind==="bundle"){const f=fd.get("file") as File;if(!f?.size||f.size>64*1024*1024)throw Error("Choose a Winnow bundle smaller than 64 MB.");const r=await api("/api/bundles/import",{bundle:JSON.parse(await f.text())});state.caseId=r.caseId;selected=null;view="sources";}
    if(kind==="discover"){
      const result=await api("/api/discover",{query:get("query"),provider:get("provider")});
      $("#discovery-results").innerHTML='<div class="or-divider">Candidates</div><p>'+esc(result.coverage)+'</p><ul class="result-list">'+result.results.map((r:Any)=>'<li><h3>'+esc(r.metadata.title)+'</h3><p>'+
        esc(r.metadata.authors?.join("; ")||r.excerpt||r.doi||r.url)+'</p>'+button("capture-discovered","Capture candidate",'data-url="'+esc(r.doi||r.url)+'"',"small")+'</li>').join("")+"</ul>";return;
    }
    await update();closeDialog();render();notify("Recorded in your library.");
  } catch(error){const message=error instanceof Error?error.message:String(error);if(errorBox)errorBox.textContent=message;notify(message);}
  finally{if(submit)submit.disabled=false;}
});
(async()=>{try{const session=await api("/api/session");token=session.token;readRoots=session.readRoots;
  state=await api("/api/state");const saved=localStorage.getItem("winnow-investigation");if(state.cases.some((c:Any)=>c.id===saved))state.caseId=saved;
  await update();render();}
  catch(error){$("#app").innerHTML='<div class="startup"><h1>Winnow</h1><p>'+esc((error as Error).message)+'</p><p>Reload to reconnect to your local library.</p></div>';}})();
