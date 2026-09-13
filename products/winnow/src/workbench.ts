import { readFileSync, existsSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";
import { Store, recordRenown } from "./store";
import { canonical, checkRecord, fail, hash, makeRecord, metadata, object, RELATIONS, sliceBytes, text, uid, utf8,
  type AnyRecord, type Evidence, type Format, type Metadata, type RecordOf, type Relation } from "./model";
import { bridge, extract, inferFormat } from "./extract";
import { compareText } from "./diff";
import { fetchPublic, publicUrl } from "./network";
import { grantedDirectory } from "./files";
import { bibliography, bibtex, csl, ris, type Style } from "./citations";
import { rn, stackStatus, ownedPath } from "./stack";

export class Workbench {
  constructor(public store: Store, public readRoots: string[] = []) {}
  cases() { return this.store.list("investigation"); }
  createCase(title: string, description = "", demo = false) {
    const record=makeRecord("investigation",{title:text(title,"Investigation title",300),description, demo});
    this.store.write(()=>({records:[record]}),"Create investigation"); return record;
  }
  sources(caseId: string) {
    this.store.get("investigation",caseId);
    return this.store.list("source").filter(s=>s.payload.caseId===caseId).map(s=>({...s,latest:this.store.latest(s.id)}));
  }
  versionCase(versionId:string) {
    const v=this.store.get("version",versionId);
    return this.store.get("source",v.payload.sourceId).payload.caseId;
  }
  capture(input: {caseId:string;bytes:Uint8Array;format:Format;title:string;metadata?:unknown;
    sourceId?:string;expectedVersionId?:string;key?:string;authority?:string;currentThrough?:string;metadataOrigin?:"manual"|"embedded"|"crossref"}) {
    this.store.get("investigation",input.caseId);
    const known=input.sourceId?this.store.get("source",input.sourceId):input.key?
      this.store.list("source").find(s=>s.payload.caseId===input.caseId&&s.payload.key===input.key):undefined;
    const prior=known?this.store.latest(known.id):undefined;
    const base=metadata({...prior?.payload.metadata,title:input.title,...object(input.metadata||{})},input.title);
    const extraction=extract(input.bytes,input.format,base.url);
    const merged=metadata({...base,...Object.fromEntries(Object.entries(extraction.metadata).filter(([,v])=>v && (!Array.isArray(v)||v.length))),
      ...object(input.metadata || {})},input.title);
    const rawHash=hash(input.bytes), textHash=hash(extraction.text);
    let result!: RecordOf<"version">;let duplicate=false;
    const operation=this.store.write(()=>{
      const sources=this.store.list("source");
      const old=input.sourceId?this.store.get("source",input.sourceId):sources.find(s=>s.payload.caseId===input.caseId&&s.payload.key===input.key);
      if(old&&old.payload.caseId!==input.caseId) fail("SCOPE","Source belongs to another investigation.");
      const source=old||makeRecord("source",{caseId:input.caseId,key:input.key||"upload:"+uid()});
      const previous=this.store.latest(source.id);
      if(input.sourceId&&input.expectedVersionId!==previous?.id) fail("STALE_VERSION","The source changed. Refresh before saving another version.",409);
      const authority=input.authority||previous?.payload.authority||"unavailable";
      const currentThrough=input.currentThrough??previous?.payload.currentThrough??"";
      const metadataOrigin=input.metadataOrigin||(input.metadata?"manual":input.format==="html"?"embedded":"manual");
      if(previous&&previous.payload.rawHash===rawHash&&previous.payload.textHash===textHash&&previous.payload.format===input.format&&
          previous.payload.extractor===extraction.extractor&&canonical(previous.payload.gaps)===canonical(extraction.gaps)&&
          canonical(previous.payload.references)===canonical(extraction.references)&&previous.payload.metadataOrigin===metadataOrigin&&
          canonical(previous.payload.metadata)===canonical(merged)&&previous.payload.authority===authority&&previous.payload.currentThrough===currentThrough) {
        result=previous;duplicate=true;return {records:[]};
      }
      result=makeRecord("version",{sourceId:source.id,number:(previous?.payload.number||0)+1,parentId:previous?.id||null,
        rawHash,textHash,format:input.format,metadata:merged,capturedAt:new Date().toISOString(),
        extractor:extraction.extractor,gaps:extraction.gaps,authority,currentThrough,
        metadataOrigin,references:extraction.references});
      return {records:[...(!old?[source]:[]),result],blobs:new Map([[rawHash,input.bytes],[textHash,utf8(extraction.text)]])};
    },"Capture source version");
    return {version:result,duplicate,commit:operation.commit};
  }
  async captureUrl(caseId:string,input:string,sourceId?:string,expectedVersionId?:string) {
    const identifier=input.trim();
    if(/^10\.\d{4,9}\/\S+$/i.test(identifier)||/^https?:\/\/(?:dx\.)?doi\.org\//i.test(identifier)) {
      const doi=identifier.replace(/^https?:\/\/(?:dx\.)?doi\.org\//i,"");
      const captured=await fetchPublic("https://api.crossref.org/works/"+encodeURIComponent(doi),4*1024*1024);
      const data=JSON.parse(new TextDecoder().decode(captured.bytes));
      const item=object(data.message);
      const m=crossrefMetadata(item);
      return this.capture({caseId,bytes:captured.bytes,format:"metadata",title:m.title,metadata:m,
        sourceId,expectedVersionId,key:"doi:"+doi.toLowerCase(),metadataOrigin:"crossref"});
    }
    const canonicalBill=/^(\d{1,3}):([a-z]+):(\d+):([a-z0-9]+)$/i.exec(identifier);
    const address=canonicalBill ? "https://www.congress.gov/"+canonicalBill[1]+"/bills/"+canonicalBill[2]+canonicalBill[3]+"/BILLS-"+
      canonicalBill[1]+canonicalBill[2]+canonicalBill[3]+canonicalBill[4]+".xml" : publicUrl(identifier).href;
    const captured=await fetchPublic(address);
    const format=inferFormat(captured.url,captured.contentType,captured.bytes);
    const u=new URL(captured.url);
    const official=["www.congress.gov","congress.gov","www.govinfo.gov","govinfo.gov","uscode.house.gov","docs.house.gov"].includes(u.hostname);
    const authority=format==="xml"&&official?(u.hostname==="uscode.house.gov"?"official_code":/\/comps/i.test(u.pathname)?"house_compilation":"official_bill"):"unavailable";
    return this.capture({caseId,bytes:captured.bytes,format,title:canonicalBill?identifier:(basename(u.pathname)||u.hostname),
      metadata:{url:captured.url},sourceId,expectedVersionId,key:"url:"+address,authority,metadataOrigin:"embedded"});
  }
  reviseMetadata(versionId:string,changes:unknown,context?:{authority?:string;currentThrough?:string}) {
    const prior=this.store.get("version",versionId);
    const source=this.store.get("source",prior.payload.sourceId);
    return this.capture({caseId:source.payload.caseId,sourceId:source.id,expectedVersionId:versionId,
      bytes:this.store.blob(prior.payload.rawHash),format:prior.payload.format,title:prior.payload.metadata.title,
      metadata:metadata({...prior.payload.metadata,...object(changes)}),authority:context?.authority??prior.payload.authority,
      currentThrough:context?.currentThrough??prior.payload.currentThrough});
  }
  async refresh(sourceId:string,expectedVersionId:string) {
    const source=this.store.get("source",sourceId), current=this.store.get("version",expectedVersionId);
    if(current.payload.sourceId!==sourceId) fail("SCOPE","Version does not belong to this source.");
    if(this.store.latest(sourceId)?.id!==expectedVersionId) fail("STALE_VERSION","Refresh the source view first.",409);
    const key=source.payload.key;
    if(key.startsWith("doi:")) return this.captureUrl(source.payload.caseId,key.slice(4),sourceId,expectedVersionId);
    if(key.startsWith("url:")) return this.captureUrl(source.payload.caseId,key.slice(4),sourceId,expectedVersionId);
    return fail("SOURCE_UPLOAD","Add another file or re-import the selected folder to create a new version.");
  }
  importDirectory(caseId:string,path:string) {
    this.store.get("investigation",caseId);
    const grant=grantedDirectory(path,this.readRoots);
    for(const file of grant.files)extract(file.bytes,"rn");
    const versions=grant.files.map(file=>this.capture({caseId,bytes:file.bytes,format:"rn",title:file.name,key:"local:"+hash(file.path)}));
    writeFileSync(ownedPath(this.store.root,"read-audit-"+uid()+".json"),canonical(grant.audit),{mode:0o600,flag:"wx"});
    return {imported:versions.length,versions,enforcement:grant.enforcement};
  }
  createClaim(caseId:string,statement:string,origin?:{versionId:string;start:number;end:number}) {
    this.store.get("investigation",caseId);
    if(origin) {
      if(this.versionCase(origin.versionId)!==caseId) fail("SCOPE","Claim origin belongs to another investigation.");
      sliceBytes(this.store.content(origin.versionId),origin.start,origin.end);
    }
    const record=makeRecord("claim",{caseId,statement:text(statement,"Claim"),originVersionId:origin?.versionId||null,
      originStart:origin?.start??null,originEnd:origin?.end??null});
    this.store.write(()=>({records:[record]}),"Record claim");return record;
  }
  createSourceClaim(versionId:string,quotation:string,statement?:string,start?:number,end?:number) {
    const anchor=this.anchor(versionId,quotation,start,end);
    return this.createClaim(this.versionCase(versionId),statement||quotation,{versionId,start:anchor.start,end:anchor.end});
  }
  anchor(versionId:string,quotation:string,start?:number,end?:number) {
    const content=this.store.content(versionId);
    text(quotation,"Exact passage",2*1024*1024);
    if(start===undefined) {
      const at=content.indexOf(quotation);
      if(at<0) return fail("QUOTE_MISSING","This exact passage does not occur in the selected version.");
      if(content.indexOf(quotation,at+1)>=0) return fail("QUOTE_AMBIGUOUS","This passage occurs more than once. Select its exact occurrence in the reader.");
      start=utf8(content.slice(0,at)).length;end=start+utf8(quotation).length;
    }
    if(end===undefined||sliceBytes(content,start,end)!==quotation) return fail("QUOTE_MISMATCH","The selected range and quotation disagree.");
    return {start,end,quotation};
  }
  link(input:{claimId:string;versionId:string;quotation:string;relation:Relation;reviewer?:string;rationale?:string;start?:number;end?:number;supersedes?:string}) {
    const claim=this.store.get("claim",input.claimId);
    if(this.versionCase(input.versionId)!==claim.payload.caseId) fail("SCOPE","Evidence belongs to another investigation.");
    if(!RELATIONS.includes(input.relation)) fail("VALIDATION","Choose an evidence relationship.");
    const anchor=this.anchor(input.versionId,input.quotation,input.start,input.end);
    const previous=input.supersedes?this.store.get("evidence",input.supersedes):undefined;
    if(previous&&previous.payload.claimId!==claim.id) fail("SCOPE","The earlier evidence belongs to another claim.");
    const record=makeRecord("evidence",{caseId:claim.payload.caseId,claimId:claim.id,versionId:input.versionId,...anchor,
      relation:input.relation,reviewer:text(input.reviewer||"Local reader","Reviewer",300),
      rationale:input.rationale||"",supersedes:previous?.id||null});
    this.store.write(()=>{
      if(previous&&this.store.list("evidence").some(e=>e.payload.supersedes===previous.id)) fail("STALE_VERSION","This evidence has already been superseded.",409);
      return {records:[record]};
    },"Link exact evidence");
    return record;
  }
  impact(evidence:RecordOf<"evidence">) {
    const version=this.store.get("version",evidence.payload.versionId),latest=this.store.latest(version.payload.sourceId)!;
    const superseded=this.store.list("evidence").some(e=>e.payload.supersedes===evidence.id);
    if(superseded) return {state:"superseded",latestVersionId:latest.id};
    if(latest.id===version.id) return {state:"current",latestVersionId:latest.id};
    const content=this.store.content(latest.id),quote=evidence.payload.quotation,at=content.indexOf(quote);
    return {state:"review-needed",latestVersionId:latest.id,quotationStatus:at<0?"missing":content.indexOf(quote,at+1)>=0?"ambiguous":"unchanged",
      candidate:at<0||content.indexOf(quote,at+1)>=0?null:{start:utf8(content.slice(0,at)).length,end:utf8(content.slice(0,at)+quote).length}};
  }
  reanchor(evidenceId:string,targetVersionId:string,start?:number,end?:number) {
    const earlier=this.store.get("evidence",evidenceId);
    const oldVersion=this.store.get("version",earlier.payload.versionId), target=this.store.get("version",targetVersionId);
    if(target.payload.sourceId!==oldVersion.payload.sourceId||target.id===oldVersion.id) fail("SCOPE","Choose another version of the same source.");
    return this.link({...earlier.payload,versionId:target.id,start,end,supersedes:earlier.id});
  }
  compare(beforeId:string,afterId:string) {
    if(this.versionCase(beforeId)!==this.versionCase(afterId)) fail("SCOPE","Choose documents from the same investigation.");
    const before=this.store.get("version",beforeId),after=this.store.get("version",afterId);
    const metadataChanges=(Object.keys(before.payload.metadata) as Array<keyof Metadata>).filter(key=>
      canonical(before.payload.metadata[key])!==canonical(after.payload.metadata[key])).map(key=>({field:key,before:before.payload.metadata[key],after:after.payload.metadata[key]}));
    return {before,after,metadataChanges,
      ...compareText(this.store.content(beforeId),this.store.content(afterId))};
  }
  analyze(sourceVersionId:string,targetVersionId:string,mode:string) {
    const source=this.store.get("version",sourceVersionId),target=this.store.get("version",targetVersionId);
    if(this.versionCase(source.id)!==this.versionCase(target.id)) fail("SCOPE","Choose documents from the same investigation.");
    if(source.payload.format!=="xml"||target.payload.format!=="xml") fail("UNSUPPORTED","Legislative analysis requires two captured XML sources.");
    if(!["bill-law","amendment-bill","version-version"].includes(mode)) fail("VALIDATION","Unknown legislative mode.");
    const pack=(v:RecordOf<"version">)=>({data:Buffer.from(this.store.blob(v.payload.rawHash)).toString("base64"),
      authority:v.payload.authority,currentThrough:v.payload.currentThrough,citation:v.payload.metadata.title,kind:"official_xml"});
    const result=bridge({action:"analyze",mode,source:pack(source),target:pack(target)});
    const record=makeRecord("analysis",{caseId:this.versionCase(source.id),sourceVersionId,targetVersionId,mode,result});
    this.store.write(()=>({records:[record]}),"Record legislative analysis");return record;
  }
  state(caseId?:string) {
    const cases=this.cases();
    const selected=caseId||cases[0]?.id;
    if(!selected) return {cases,caseId:null,sources:[],versions:[],claims:[],evidence:[],analyses:[],history:this.store.history()};
    const selectedSources=this.sources(selected),sourceIds=new Set(selectedSources.map(s=>s.id));
    return {cases,caseId:selected,sources:selectedSources,versions:this.store.list("version").filter(v=>sourceIds.has(v.payload.sourceId)),
      claims:this.store.list("claim").filter(c=>c.payload.caseId===selected),
      evidence:this.store.list("evidence").filter(e=>e.payload.caseId===selected).map(e=>({...e,impact:this.impact(e)})),
      analyses:this.store.list("analysis").filter(r=>r.payload.caseId===selected),history:this.store.history()};
  }
  sourceDetail(sourceId:string,versionId?:string) {
    const source=this.store.get("source",sourceId);
    const versions=this.store.list("version").filter(v=>v.payload.sourceId===sourceId).sort((a,b)=>b.payload.number-a.payload.number);
    const version=versionId?this.store.get("version",versionId):versions[0]!;
    if(version.payload.sourceId!==sourceId) fail("SCOPE","That version belongs to another source.");
    const content=this.store.content(version.id);
    const parsed=version.payload.format==="rn"?rn.parseDocument(content,{documentId:version.id as import("@soverain/renown-core").DocumentId,profile:rn.markdownProfile}):null;
    return {source,versions,version,content,renown:parsed?.ok?{
      sequences:[...parsed.graph.sequences.values()].filter(s=>s.span).map(s=>({id:s.id,span:s.span})),
      rags:[...new Set([...parsed.graph.sequences.values()].filter(s=>s.virtualKind===null&&!parsed.graph.ragIds.has(s.id as import("@soverain/renown-core").RagId))
        .flatMap(s=>rn.writtenTags(parsed.graph,s.id).map(p=>p.name)))]}:null};
  }
  search(caseId:string,query:string) {
    text(query,"Search query",1000);
    if(query.startsWith("^")) {
      const records=this.recordsFor(caseId),byId=new Map(records.map(r=>[r.id,r]));
      const queried=this.store.query(query);
      const matches=queried.result.ok?queried.result.matches.flatMap(m=>{
        const id=basename(m.span.path,".rn"),record=byId.get(id);
        if(!record)return [];
        const captured=m.span.path.startsWith("corpus/")&&record.kind==="version";
        const content=captured?this.store.content(record.id):recordRenown(record);
        const v=record.kind==="version"?record:record.kind==="evidence"?this.store.get("version",record.payload.versionId):undefined;
        return [{...m,text:sliceBytes(content,m.span.startByte,m.span.endByte),recordId:id,recordKind:record.kind,
          title:v?.payload.metadata.title||record.kind,versionId:v?.id,sourceId:v?.payload.sourceId}];
      }):[];
      return {mode:"renown",coverage:"Written Renown passages across preserved editions and records in this investigation",
        indexed:queried.indexed,result:{...queried.result,matches}};
    }
    const terms=query.toLocaleLowerCase().split(/\s+/u).filter(Boolean);
    const hits=this.sources(caseId).filter(s=>s.latest).map(s=>{
      const v=s.latest!,content=this.store.content(v.id),lower=content.toLocaleLowerCase();
      const matches=terms.filter(t=>lower.includes(t));
      const position=Math.max(0,...matches.map(t=>lower.indexOf(t)));
      return {sourceId:s.id,versionId:v.id,title:v.payload.metadata.title,matchedTerms:matches,
        score:matches.length,excerpt:content.slice(Math.max(0,position-80),position+300)};
    }).filter(h=>h.score>0).sort((a,b)=>b.score-a.score||a.title.localeCompare(b.title));
    return {mode:"literal-text",coverage:"Latest captured versions in this investigation",hits};
  }
  async discover(query:string,provider="crossref") {
    text(query,"Public search query",1000);
    let url:string;
    if(provider==="crossref") url="https://api.crossref.org/works?rows=10&query.bibliographic="+encodeURIComponent(query);
    else if(provider==="searxng"&&process.env.WINNOW_SEARCH_URL) {
      const base=publicUrl(process.env.WINNOW_SEARCH_URL);
      base.pathname=base.pathname.replace(/\/$/,"")+"/search";base.search=new URLSearchParams({q:query,format:"json"}).toString();url=base.href;
    } else return fail("PROVIDER_UNAVAILABLE","Configure a public SearXNG endpoint to use web discovery.",503);
    const captured=await fetchPublic(url,4*1024*1024),data=JSON.parse(new TextDecoder().decode(captured.bytes));
    return provider==="crossref"?{provider,coverage:"Crossref bibliographic metadata; full text has not been captured",
      results:(data.message?.items||[]).map((x:Record<string,unknown>)=>({metadata:crossrefMetadata(x),url:x.URL,doi:x.DOI}))}:
      {provider,coverage:"Configured web search provider; results require capture and review",
        results:(data.results||[]).slice(0,20).map((x:Record<string,unknown>)=>({metadata:{title:x.title},url:x.url,excerpt:x.content}))};
  }
  referenceVersions(caseId:string) {
    const versions=this.sources(caseId).filter(s=>s.latest).map(s=>s.latest!);
    const evidence=this.store.list("evidence").filter(e=>e.payload.caseId===caseId);
    const claims=this.store.list("claim").filter(c=>c.payload.caseId===caseId&&c.payload.originVersionId);
    const analyses=this.store.list("analysis").filter(a=>a.payload.caseId===caseId);
    const ids=[...evidence.map(e=>e.payload.versionId),...claims.map(c=>c.payload.originVersionId!),
      ...analyses.flatMap(a=>[a.payload.sourceVersionId,a.payload.targetVersionId])];
    const pinned=[...new Set(ids)].map(id=>this.store.get("version",id));
    const all=[...versions,...pinned.filter(v=>!versions.some(x=>x.id===v.id))];
    return all;
  }
  references(caseId:string,style:Style="apa") {
    const versions=this.referenceVersions(caseId);
    return {...bibliography(versions,style),versions};
  }
  graph(caseId:string) {
    const records=this.recordsFor(caseId);
    const nodes=records.filter(r=>["source","version","claim"].includes(r.kind)).map(r=>({
      id:r.id,kind:r.kind,label:r.kind==="claim"?r.payload.statement:r.kind==="version"?r.payload.metadata.title+" · v"+r.payload.number:
        r.kind==="source"?(this.store.latest(r.id)?.payload.metadata.title||"Source"):r.id}));
    const edges:Array<{id:string;from:string;to:string;kind:string;state?:string;quotation?:string}>=[];
    for(const r of records) {
      if(r.kind==="version") {
        edges.push({id:r.id+"-source",from:r.payload.sourceId,to:r.id,kind:"has-version"});
        if(r.payload.parentId) edges.push({id:r.id+"-parent",from:r.payload.parentId,to:r.id,kind:"next-version"});
      } else if(r.kind==="claim"&&r.payload.originVersionId) edges.push({id:r.id+"-origin",from:r.payload.originVersionId,to:r.id,kind:"states"});
      else if(r.kind==="evidence") edges.push({id:r.id,from:r.payload.versionId,to:r.payload.claimId,kind:r.payload.relation,
        state:this.impact(r).state,quotation:r.payload.quotation});
    }
    return {nodes,edges,coverage:"Captured versions and attributed evidence relationships in this investigation"};
  }
  recordsFor(caseId:string):AnyRecord[] {
    const sourceIds=new Set(this.sources(caseId).map(s=>s.id));
    return this.store.all().filter(r=>r.kind==="investigation"?r.id===caseId:r.kind==="version"?sourceIds.has(r.payload.sourceId):r.payload.caseId===caseId);
  }
  bundle(caseId:string,includeBytes=true) {
    const records=this.recordsFor(caseId);
    const hashes=[...new Set(records.filter(r=>r.kind==="version").flatMap(r=>[r.payload.rawHash,r.payload.textHash]))];
    const blobs:Record<string,string>={};
    if(includeBytes) for(const digest of hashes) blobs[digest]=Buffer.from(this.store.blob(digest)).toString("base64");
    const body={schema:"winnow-bundle/1",caseId,records,blobs,complete:includeBytes};
    return {...body,digest:hash(canonical(body))};
  }
  importBundle(value:unknown) {
    const o=object(value),{digest,...body}=o;
    if(o.schema!=="winnow-bundle/1"||o.complete!==true||digest!==hash(canonical(body))) fail("INTEGRITY","Bundle is incomplete or its digest does not match.");
    if(!Array.isArray(o.records)||o.records.length>10000) fail("INTEGRITY","Invalid bundle record count.");
    const records=o.records.map(checkRecord),encoded=object(o.blobs),blobs=new Map<string,Uint8Array>();
    let bytes=0;
    for(const [id,value] of Object.entries(encoded)) {
      if(typeof value!=="string"||value.length>24*1024*1024||!/^[a-f0-9]{64}$/.test(id)) fail("INTEGRITY","Invalid captured blob.");
      const data=Buffer.from(value,"base64");bytes+=data.length;
      if(hash(data)!==id||bytes>64*1024*1024) fail("INTEGRITY","Invalid or oversized captured bytes.");
      blobs.set(id,data);
    }
    if(!records.some(r=>r.kind==="investigation"&&r.id===o.caseId)) fail("INTEGRITY","The bundle investigation is missing.");
    if(records.some(r=>r.kind==="investigation"?r.id!==o.caseId:r.kind!=="version"&&r.payload.caseId!==o.caseId))
      fail("INTEGRITY","Bundle records leave the selected investigation.");
    const problems=verifyRecords(records,id=>{const b=blobs.get(id);if(!b)fail("INTEGRITY","Bundle source bytes are missing.");return b;});
    if(problems.length) fail("INTEGRITY",problems[0]!);
    this.store.write(()=>({records,blobs}),"Import verified evidence bundle");
    return {caseId:o.caseId,records:records.length};
  }
  verify() {
    const problems:string[]=[];
    if(!this.store.clean()) problems.push("The Writ library contains uncommitted changes.");
    try { problems.push(...verifyRecords(this.store.all(),id=>this.store.blob(id))); }
    catch(error) {problems.push(error instanceof Error?error.message:String(error));}
    return {ok:problems.length===0,problems,checkedAt:new Date().toISOString(),history:this.store.history(),
      meaning:"Checks integrity and references, not factual truth or authorship."};
  }
  export(caseId:string,format:string,style:Style="apa"): {body:string;type:string;extension:string} {
    const versions=this.referenceVersions(caseId);
    if(format==="bundle") return {body:JSON.stringify(this.bundle(caseId),null,2),type:"application/json",extension:"json"};
    if(format==="csl") return {body:JSON.stringify(versions.map(csl),null,2),type:"application/json",extension:"json"};
    if(format==="bibtex") return {body:bibtex(versions),type:"application/x-bibtex",extension:"bib"};
    if(format==="ris") return {body:ris(versions),type:"application/x-research-info-systems",extension:"ris"};
    if(format==="rn") return {body:"#!renown/1.1\n"+this.recordsFor(caseId).map(r=>recordRenown(r).replace(/^#!renown\/1.1\n/,"")).join("\n"),type:"text/plain",extension:"rn"};
    if(format==="text") return {body:this.references(caseId,style).text,type:"text/plain",extension:"txt"};
    if(format==="html") return {body:this.report(caseId,style),type:"text/html",extension:"html"};
    return fail("FORMAT","Unknown export format.");
  }
  report(caseId:string,style:Style) {
    const investigation=this.store.get("investigation",caseId),state=this.state(caseId),refs=this.references(caseId,style);
    return '<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><meta http-equiv="Content-Security-Policy" content="default-src \'none\'; style-src \'unsafe-inline\'"><title>'+
      esc(investigation.payload.title)+'</title><style>body{font:17px/1.65 system-ui;max-width:900px;margin:60px auto;padding:0 24px;color:#172d32}h1,h2{line-height:1.2}article{border-top:1px solid #bbc9ca;padding:20px 0}blockquote{border-left:3px solid #317b79;padding-left:18px}small{color:#52636a}pre{white-space:pre-wrap;overflow-wrap:anywhere}code{font-size:12px}</style><body><p>WINNOW · EVIDENCE REPORT</p><h1>'+
      esc(investigation.payload.title)+'</h1><p>'+esc(investigation.payload.description)+'</p><p>Integrity digest: <code>'+this.bundle(caseId,false).digest+
      '</code></p><p>Sources and quotations are pinned to recorded versions. A verified quotation does not establish the truth of a claim.</p><h2>Claims and evidence</h2>'+
      state.claims.map(c=>'<article><h3>'+esc(c.payload.statement)+'</h3>'+(c.payload.originVersionId?'<p>Claim origin: '+
        esc(this.store.get("version",c.payload.originVersionId).payload.metadata.title)+' · version '+c.payload.originVersionId+
        ' · UTF-8 bytes '+c.payload.originStart+'–'+c.payload.originEnd+'</p>':'<p>Claim authored in this investigation.</p>')+state.evidence.filter(e=>e.payload.claimId===c.id).map(e=>{
        const v=this.store.get("version",e.payload.versionId);
        return '<blockquote>'+esc(e.payload.quotation)+'</blockquote><p>'+esc(e.payload.relation)+' · '+esc(v.payload.metadata.title)+
          ' · version '+v.payload.number+' · '+esc(e.impact.state)+'</p><small>Reviewed by '+esc(e.payload.reviewer)+
          ' · UTF-8 bytes '+e.payload.start+'–'+e.payload.end+' · version '+v.id+'</small><p>'+esc(e.payload.rationale)+'</p>';
      }).join("")+'</article>').join("")+'<h2>Bibliography</h2><pre>'+esc(refs.text)+'</pre><h2>Source record</h2>'+
      refs.versions.map(v=>'<article><h3>'+esc(v.payload.metadata.title)+'</h3><p>'+esc(v.payload.metadata.url||"Locally supplied source")+
        '</p><p>Captured '+esc(v.payload.capturedAt)+' · version '+v.payload.number+'</p><code>'+v.payload.rawHash+
        '</code><p>Text digest: <code>'+v.payload.textHash+'</code></p><p>Extraction: '+esc(v.payload.extractor)+
        ' · metadata origin: '+esc(v.payload.metadataOrigin)+'</p><p>Recorded authority: '+esc(v.payload.authority)+
        ' · current through: '+esc(v.payload.currentThrough||"not established")+'</p><p>'+v.payload.gaps.map(esc).join("<br>")+'</p></article>').join("")+'</body></html>';
  }
}
export function esc(value:unknown):string {return String(value??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]!));}
export function crossrefMetadata(item:Record<string,unknown>):Metadata {
  const authors=(Array.isArray(item.author)?item.author:[]) as Array<{family?:string;given?:string;name?:string}>;
  const date=(item.published||item.issued) as {"date-parts"?:number[][]}|undefined;
  return metadata({title:Array.isArray(item.title)?item.title[0]||"Untitled source":"Untitled source",
    authors:authors.map(a=>a.family?[a.family,a.given].filter(Boolean).join(", "):a.name||"").filter(Boolean),
    publisher:item.publisher||"",date:(date?.["date-parts"]?.[0]||[]).map((n,i)=>i?String(n).padStart(2,"0"):String(n)).join("-"),
    doi:item.DOI||"",url:item.URL||"",type:item.type==="journal-article"?"article-journal":item.type==="book"?"book":"document",
    container:Array.isArray(item["container-title"])?item["container-title"][0]||"":"",volume:item.volume||"",issue:item.issue||"",pages:item.page||""});
}

export function verifyRecords(records:AnyRecord[],blob:(id:string)=>Uint8Array):string[] {
  const errors:string[]=[];const byId=new Map(records.map(r=>[r.id,r]));
  if(byId.size!==records.length) errors.push("Duplicate record identities.");
  const requireKind=(id:string,kind:string)=>{const r=byId.get(id);if(!r||r.kind!==kind)fail("INTEGRITY","Missing "+kind+" reference.");return r;};
  const caseForVersion=(id:string)=>{const v=requireKind(id,"version") as RecordOf<"version">;
    return (requireKind(v.payload.sourceId,"source") as RecordOf<"source">).payload.caseId;};
  for(const r of records) try {
    checkRecord(r);
    if(r.kind==="source") requireKind(r.payload.caseId,"investigation");
    if(r.kind==="version") {
      const v=r.payload;requireKind(v.sourceId,"source");
      if(hash(blob(v.rawHash))!==v.rawHash||hash(blob(v.textHash))!==v.textHash) fail("INTEGRITY","Source digest mismatch.");
      if(v.parentId) {const p=requireKind(v.parentId,"version") as RecordOf<"version">;
        if(p.payload.sourceId!==v.sourceId||p.payload.number!==v.number-1) fail("INTEGRITY","Invalid source version lineage.");}
      else if(v.number!==1) fail("INTEGRITY","Missing previous source version.");
      if(records.some(x=>x.kind==="version"&&x.id!==r.id&&x.payload.sourceId===v.sourceId&&x.payload.number===v.number)) fail("INTEGRITY","Conflicting source versions.");
    }
    if(r.kind==="claim") {
      requireKind(r.payload.caseId,"investigation");
      if(r.payload.originVersionId) {
        if(caseForVersion(r.payload.originVersionId)!==r.payload.caseId) fail("INTEGRITY","Claim origin leaves its investigation.");
        const v=byId.get(r.payload.originVersionId) as RecordOf<"version">;
        sliceBytes(new TextDecoder("utf-8",{fatal:true}).decode(blob(v.payload.textHash)),r.payload.originStart!,r.payload.originEnd!);
      }
    }
    if(r.kind==="evidence") {
      const e=r.payload,claim=requireKind(e.claimId,"claim") as RecordOf<"claim">;
      if(caseForVersion(e.versionId)!==e.caseId||claim.payload.caseId!==e.caseId) fail("INTEGRITY","Evidence leaves its investigation.");
      const v=byId.get(e.versionId) as RecordOf<"version">;
      if(sliceBytes(new TextDecoder("utf-8",{fatal:true}).decode(blob(v.payload.textHash)),e.start,e.end)!==e.quotation) fail("INTEGRITY","Quotation does not match its pinned source.");
      if(e.supersedes) {const p=requireKind(e.supersedes,"evidence") as RecordOf<"evidence">;
        if(p.payload.claimId!==e.claimId||p.id===r.id) fail("INTEGRITY","Invalid evidence successor.");
        if(records.filter(x=>x.kind==="evidence"&&x.payload.supersedes===e.supersedes).length!==1) fail("INTEGRITY","Conflicting evidence successors.");
        const seen=new Set([r.id]);let current:RecordOf<"evidence">|undefined=p;
        while(current) {
          if(seen.has(current.id))fail("INTEGRITY","Cyclic evidence successors.");
          seen.add(current.id);
          current=current.payload.supersedes?requireKind(current.payload.supersedes,"evidence") as RecordOf<"evidence">:undefined;
        }
      }
    }
    if(r.kind==="analysis") {
      if(caseForVersion(r.payload.sourceVersionId)!==r.payload.caseId||caseForVersion(r.payload.targetVersionId)!==r.payload.caseId) fail("INTEGRITY","Analysis leaves its investigation.");
    }
  } catch(error) {errors.push(r.id+": "+(error instanceof Error?error.message:String(error)));}
  return errors;
}
