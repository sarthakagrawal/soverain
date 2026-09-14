import { afterEach, expect, test } from "bun:test";
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, symlinkSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { EventEmitter } from "node:events";
import { Workbench } from "../src/workbench";
import { Store } from "../src/store";
import { canonical, hash, utf8 } from "../src/model";
import { rn } from "../src/stack";
import { fetchPublic, publicAddress, type FetchIO } from "../src/network";
import { winnowSourceAdapterCapability, winnowSourceAdapterSkipReason } from "../../test-capabilities.ts";

const roots:string[]=[];
const sourceAdapterTest = winnowSourceAdapterCapability.available ? test : test.skip;
if (!winnowSourceAdapterCapability.available) console.log(winnowSourceAdapterSkipReason("Winnow PDF extraction case"));
function temporary(){const root=mkdtempSync(join(tmpdir(),"winnow-boundary-"));roots.push(root);return root;}
const app=()=>new Workbench(new Store(temporary()));
afterEach(()=>{for(const root of roots.splice(0))rmSync(root,{recursive:true,force:true});});
const capture=(a:Workbench,caseId:string,content="A precise source.")=>a.capture({caseId,title:"Note",bytes:utf8(content),format:"rn"});
function rehash(o:Record<string,unknown>){const {digest,...body}=o;o.digest=hash(canonical(body));}

test("Renown retrieval exposes exact passages and stays within an investigation",()=>{
  const a=app(),one=a.createCase("One"),two=a.createCase("Two");
  const v=capture(a,one.id,"{<Only in one. ^unique>}");
  capture(a,two.id,"{<Only in two. ^unique>}");
  const result=a.search(one.id,"^unique") as {result:{matches:Array<{text:string;versionId:string}>}};
  expect(result.result.matches).toHaveLength(1);
  expect(result.result.matches[0]?.text).toContain("Only in one.");
  expect(result.result.matches[0]?.versionId).toBe(v.version.id);
});
test("Renown bundles parse as one document and reports escape imported markup",()=>{
  const a=app(),c=a.createCase("<script>alert(1)</script>");
  capture(a,c.id,"{<An assertion. ^evidence>}");
  const exported=a.export(c.id,"rn").body;
  expect(exported.match(/#!renown\/1.1/g)).toHaveLength(1);
  expect(rn.parseDocument(exported,{documentId:"report.rn" as import("@soverain/renown-core").DocumentId,profile:rn.markdownProfile}).ok).toBe(true);
  const report=a.export(c.id,"html").body;
  expect(report).not.toContain("<script>");
  expect(report).toContain("&lt;script&gt;");
});
test("Harkness directory grants preserve originals and skip symlink targets",()=>{
  const root=temporary(),outside=temporary();
  writeFileSync(join(root,"source.rn"),"{<Original. ^evidence>}");
  writeFileSync(join(root,"ignored.txt"),"Not Renown.");
  writeFileSync(join(outside,"private.rn"),"{<Outside. ^evidence>}");
  symlinkSync(join(outside,"private.rn"),join(root,"link.rn"));
  const a=new Workbench(new Store(temporary()),[root]),c=a.createCase("Folder");
  const imported=a.importDirectory(c.id,root);
  expect(imported.imported).toBe(1);
  expect(imported.enforcement).toBe("advisory");
  expect(readFileSync(join(root,"source.rn"),"utf8")).toBe("{<Original. ^evidence>}");
  expect(()=>a.importDirectory(c.id,outside)).toThrow("outside");
  expect(a.importDirectory(c.id,root).versions[0]?.duplicate).toBe(true);
});
test("directory extraction errors are caught before any snapshots are recorded",()=>{
  const root=temporary();
  writeFileSync(join(root,"a.rn"),"{<Valid. ^evidence>}");
  writeFileSync(join(root,"z.rn"),Buffer.from([0xff,0xfe]));
  const a=new Workbench(new Store(temporary()),[root]),c=a.createCase("Folder");
  expect(()=>a.importDirectory(c.id,root)).toThrow("UTF-8");
  expect(a.sources(c.id)).toHaveLength(0);
});
test("a symlink cannot redirect an owned blob write outside the library",()=>{
  const a=app(),outside=temporary();
  rmSync(join(a.store.library.root,"blobs"),{recursive:true});
  symlinkSync(outside,join(a.store.library.root,"blobs"));
  expect(()=>a.store.blob("a".repeat(64))).toThrow("Symlink");
});
test("cyclic evidence successors are rejected even with recomputed checksums",()=>{
  const a=app(),c=a.createCase("Cycle"),v=capture(a,c.id),claim=a.createClaim(c.id,"A claim.");
  const one=a.link({claimId:claim.id,versionId:v.version.id,quotation:"precise",relation:"context"});
  const two=a.link({claimId:claim.id,versionId:v.version.id,quotation:"source",relation:"quotation",supersedes:one.id});
  const bundle=a.bundle(c.id),record=bundle.records.find(r=>r.id===one.id)!;
  if(record.kind!=="evidence")throw Error("fixture");
  record.payload.supersedes=two.id;rehash(record);rehash(bundle);
  const target=app();expect(()=>target.importBundle(bundle)).toThrow("Cyclic");expect(target.cases()).toHaveLength(0);
});
test("foreign investigation records and colliding immutable records fail before import",()=>{
  const a=app(),c=a.createCase("One"),d=a.createCase("Two");capture(a,c.id);
  const bundle=a.bundle(c.id);bundle.records.push(d);rehash(bundle);
  const target=app();expect(()=>target.importBundle(bundle)).toThrow("leave");expect(target.cases()).toHaveLength(0);
  const valid=a.bundle(c.id);target.importBundle(valid);
  const changed=valid.records.find(r=>r.kind==="investigation")!;
  if(changed.kind!=="investigation")throw Error("fixture");changed.payload.title="A rewritten past";rehash(changed);rehash(valid);
  expect(()=>target.importBundle(valid)).toThrow("immutable");expect(target.cases()[0]?.payload.title).toBe("One");
});

function pdfFixture(content:string) {
  const stream="BT /F1 12 Tf 72 720 Td ("+content+") Tj ET";
  const objects=["<< /Type /Catalog /Pages 2 0 R >>","<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>",
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>","<< /Length "+stream.length+" >>\nstream\n"+stream+"\nendstream"];
  let out="%PDF-1.4\n";const offsets=[0];
  objects.forEach((object,i)=>{offsets.push(out.length);out+=(i+1)+" 0 obj\n"+object+"\nendobj\n";});
  const xref=out.length;
  out+="xref\n0 6\n0000000000 65535 f \n"+offsets.slice(1).map(n=>String(n).padStart(10,"0")+" 00000 n \n").join("");
  return utf8(out+"trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n"+xref+"\n%%EOF\n");
}
sourceAdapterTest("PDF evidence uses a disclosed text projection and retains original bytes",()=>{
  const a=app(),c=a.createCase("PDF"),bytes=pdfFixture("Exact PDF evidence.");
  const v=a.capture({caseId:c.id,title:"PDF",format:"pdf",bytes});
  expect(a.store.content(v.version.id)).toContain("Exact PDF evidence.");
  expect(hash(a.store.blob(v.version.payload.rawHash))).toBe(hash(bytes));
  expect(v.version.payload.gaps.join(" ")).toContain("projection");
  expect(()=>a.capture({caseId:c.id,title:"Scanned",format:"pdf",bytes:pdfFixture("")})).toThrow("no extractable text");
});
test("metadata-only records cannot be passed off as full-text evidence",()=>{
  const a=app(),c=a.createCase("Metadata");
  const v=a.capture({caseId:c.id,title:"Metadata",format:"metadata",bytes:utf8('{"title":"A finding"}'),metadataOrigin:"crossref"});
  const claim=a.createClaim(c.id,"A finding");
  expect(v.version.payload.gaps[0]).toContain("only");
  expect(()=>a.link({claimId:claim.id,versionId:v.version.id,quotation:"A finding",relation:"supports"})).toThrow("does not occur");
});
test("claims trace back to one document while evidence comes from another",()=>{
  const a=app(),c=a.createCase("Cross-document provenance");
  const claimSource=capture(a,c.id,"{<The review takes 30 days. ^claim>}");
  const evidenceSource=capture(a,c.id,"{<Reviews take 45 days. ^evidence>}");
  const claim=a.createSourceClaim(claimSource.version.id,"The review takes 30 days.");
  a.link({claimId:claim.id,versionId:evidenceSource.version.id,quotation:"Reviews take 45 days.",relation:"contradicts"});
  const graph=a.graph(c.id);
  expect(graph.edges.some(e=>e.kind==="states"&&e.from===claimSource.version.id&&e.to===claim.id)).toBe(true);
  expect(graph.edges.some(e=>e.kind==="contradicts"&&e.from===evidenceSource.version.id&&e.to===claim.id)).toBe(true);
  expect(a.verify().ok).toBe(true);
});
test("a new document edition retains corrected bibliographic metadata",()=>{
  const a=app(),c=a.createCase("Metadata history"),one=capture(a,c.id);
  const corrected=a.reviseMetadata(one.version.id,{authors:["Research Office"],date:"2026-09-10"});
  const updated=a.capture({caseId:c.id,sourceId:one.version.payload.sourceId,expectedVersionId:corrected.version.id,title:"Note",format:"rn",bytes:utf8("{<A revised note. ^evidence>}")});
  expect(updated.version.payload.metadata.authors).toEqual(["Research Office"]);
  expect(updated.version.payload.metadata.date).toBe("2026-09-10");
});

function fakeNetwork(replies:Array<{status?:number;headers?:Record<string,string>;body?:string}>,addresses=[{address:"8.8.8.8",family:4}]) {
  const calls:Array<{url:string;address:string}>=[];
  const request=((url:URL,options:any,callback:any)=>{
    expect(options.servername).toBe(url.hostname);
    expect(options.rejectUnauthorized).toBe(true);
    expect(options.headers.Host).toBe(url.host);
    const req:any=new EventEmitter();
    req.destroy=(error?:Error)=>{if(error)req.emit("error",error);req.emit("close");};
    req.end=()=>queueMicrotask(()=>{
      options.lookup(url.hostname,{all:true},(_e:any,addresses:Array<{address:string}>)=>calls.push({url:url.href,address:addresses[0]!.address}));
      const reply=replies.shift()||{},res:any=new EventEmitter();let destroyed=false;
      res.headers=reply.headers||{};res.statusCode=reply.status||200;
      res.destroy=()=>{destroyed=true;req.emit("close");};callback(res);
      if(!destroyed){res.emit("data",Buffer.from(reply.body||""));if(!destroyed)res.emit("end");req.emit("close");}
    });return req;
  }) as unknown as FetchIO["httpRequest"];
  const io:FetchIO={lookup:(async()=>addresses) as unknown as FetchIO["lookup"],httpRequest:request,httpsRequest:request};
  return {io,calls};
}
test("public fetch pins DNS and validates a redirect before connecting again",async()=>{
  const fake=fakeNetwork([{status:302,headers:{location:"http://127.0.0.1/private"}}]);
  await expect(fetchPublic("https://example.org/source",1024,fake.io)).rejects.toThrow("public");
  expect(fake.calls).toEqual([{url:"https://example.org/source",address:"8.8.8.8"}]);
  const ok=fakeNetwork([{body:"Captured source"}]);
  expect(new TextDecoder().decode((await fetchPublic("https://example.org",1024,ok.io)).bytes)).toBe("Captured source");
});
test("mixed private DNS answers and oversized transfers fail closed",async()=>{
  const mixed=fakeNetwork([],[{address:"8.8.8.8",family:4},{address:"127.0.0.1",family:4}]);
  await expect(fetchPublic("https://example.org",1024,mixed.io)).rejects.toThrow("non-public");expect(mixed.calls).toHaveLength(0);
  const large=fakeNetwork([{body:"too many bytes"}]);
  await expect(fetchPublic("https://example.org",3,large.io)).rejects.toThrow("limit");
  for(const ip of ["2001:0db8::1","2001:0000:1234::1","2002:7f00:1::","3fff::1"])expect(publicAddress(ip)).toBe(false);
  expect(publicAddress("2001:4860:4860::8888")).toBe(true);
});
