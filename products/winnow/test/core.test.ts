import { afterEach, describe, expect, test } from "bun:test";
import { mkdtempSync, readFileSync, rmSync, writeFileSync, mkdirSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Workbench } from "../src/workbench";
import { Store } from "../src/store";
import { canonical, hash, utf8, sliceBytes } from "../src/model";
import { compareText } from "../src/diff";
import { publicAddress, publicUrl, fetchPublic } from "../src/network";
import { productRoot } from "../src/stack";
import { bibliography } from "../src/citations";
import { winnowSourceAdapterCapability, winnowSourceAdapterSkipReason } from "../../test-capabilities.ts";

const roots:string[]=[];
const sourceAdapterTest = winnowSourceAdapterCapability.available ? test : test.skip;
if (!winnowSourceAdapterCapability.available) console.log(winnowSourceAdapterSkipReason("Winnow source extraction cases"));
function app() {const root=mkdtempSync(join(tmpdir(),"winnow-test-"));roots.push(root);return new Workbench(new Store(root));}
afterEach(()=>{for(const root of roots.splice(0))rmSync(root,{recursive:true,force:true});});
function add(a:Workbench,caseId:string,content:string,format:"rn"|"txt"="txt") {
  return a.capture({caseId,bytes:utf8(content),format,title:"Research note",metadata:{title:"Research note",authors:["Reader, Alex"],date:"2026-09-10"}});
}
test("Writ preserves versions and canonical Renown queries find claims",()=>{
  const a=app(),c=a.createCase("Research");
  const one=add(a,c.id,"#!renown/1.1\n{<Funding is $10. ^funding ^evidence>}\n","rn");
  const claim=a.createClaim(c.id,"Funding is $10.");
  a.link({claimId:claim.id,versionId:one.version.id,quotation:"Funding is $10.",relation:"supports"});
  expect(a.store.history().length).toBe(5);
  expect(a.verify().ok).toBe(true);
  const queried=JSON.stringify(a.store.query("^funding"));
  expect(queried).toContain("matches");
  expect(queried).toContain("funding");
  const reopened=new Workbench(new Store(a.store.root));
  expect(reopened.store.content(one.version.id)).toContain("$10");
});
test("old evidence stays pinned and requires explicit re-anchoring",()=>{
  const a=app(),c=a.createCase("Versions"),first=add(a,c.id,"Evidence remains. Extra.");
  const claim=a.createClaim(c.id,"The evidence remains.");
  const link=a.link({claimId:claim.id,versionId:first.version.id,quotation:"Evidence remains.",relation:"context"});
  const second=a.capture({caseId:c.id,sourceId:first.version.payload.sourceId,expectedVersionId:first.version.id,
    bytes:utf8("Evidence remains. Extra changed."),format:"txt",title:"Research note",metadata:first.version.payload.metadata});
  expect(a.impact(link).state).toBe("review-needed");
  expect(a.store.get("evidence",link.id).payload.versionId).toBe(first.version.id);
  const next=a.reanchor(link.id,second.version.id);
  expect(next.payload.supersedes).toBe(link.id);
  expect(a.impact(link).state).toBe("superseded");
  expect(a.impact(next).state).toBe("current");
});
test("changed and duplicate quotations do not silently re-anchor",()=>{
  const a=app(),c=a.createCase("Quotes"),v=add(a,c.id,"same same");
  const claim=a.createClaim(c.id,"A claim.");
  expect(()=>a.link({claimId:claim.id,versionId:v.version.id,quotation:"same",relation:"supports"})).toThrow("more than once");
  expect(()=>a.link({claimId:claim.id,versionId:v.version.id,quotation:"missing",relation:"supports"})).toThrow("does not occur");
  expect(a.link({claimId:claim.id,versionId:v.version.id,quotation:"same",start:5,end:9,relation:"context"}).payload.start).toBe(5);
});
test("Unicode byte anchors reject a split code point",()=>{
  expect(sliceBytes("a🦊b",1,5)).toBe("🦊");
  expect(()=>sliceBytes("a🦊b",2,5)).toThrow("Unicode");
});
test("same capture is idempotent and stale metadata writes fail",()=>{
  const a=app(),c=a.createCase("Identity"),one=add(a,c.id,"A source.");
  const common={caseId:c.id,sourceId:one.version.payload.sourceId,expectedVersionId:one.version.id,
    bytes:utf8("A source."),format:"txt" as const,title:"Research note",metadata:one.version.payload.metadata};
  expect(a.capture(common).duplicate).toBe(true);
  const revised=a.reviseMetadata(one.version.id,{title:"Corrected title"});
  expect(revised.version.payload.parentId).toBe(one.version.id);
  expect(()=>a.capture(common)).toThrow("changed");
  expect(a.store.list("version")).toHaveLength(2);
});
test("source evidence cannot cross investigation boundaries",()=>{
  const a=app(),c=a.createCase("One"),d=a.createCase("Two"),v=add(a,c.id,"A fact."),claim=a.createClaim(d.id,"A fact.");
  expect(()=>a.link({claimId:claim.id,versionId:v.version.id,quotation:"A fact.",relation:"supports"})).toThrow("another investigation");
});
test("portable bundles survive round trip and reject changed evidence",()=>{
  const a=app(),c=a.createCase("Portable"),v=add(a,c.id,"Precise source.");
  const claim=a.createClaim(c.id,"A claim.");
  a.link({claimId:claim.id,versionId:v.version.id,quotation:"Precise",relation:"quotation"});
  const bundle=a.bundle(c.id),b=app();
  b.importBundle(bundle);
  expect(b.verify().ok).toBe(true);
  expect(b.bundle(c.id).digest).toBe(bundle.digest);
  const tampered=structuredClone(bundle);
  tampered.records.find(r=>r.kind==="evidence")!.payload.quotation="Invented";
  expect(()=>b.importBundle(tampered)).toThrow("digest");
});
test("rehashed forged quote is rejected before any records are written",()=>{
  const a=app(),c=a.createCase("Forgery"),v=add(a,c.id,"Actual source.");
  const claim=a.createClaim(c.id,"A claim.");
  a.link({claimId:claim.id,versionId:v.version.id,quotation:"Actual",relation:"context"});
  const bundle=a.bundle(c.id);
  const evidence=bundle.records.find(r=>r.kind==="evidence")!;
  if(evidence.kind!=="evidence")throw Error("fixture");
  evidence.payload.quotation="Forged";
  const {digest:recordDigest,...body}=evidence;evidence.digest=hash(canonical(body));
  const {digest:bundleDigest,...outer}=bundle;bundle.digest=hash(canonical(outer));
  const b=app();
  expect(()=>b.importBundle(bundle)).toThrow("Quotation");
  expect(b.cases()).toHaveLength(0);
});
test("verify detects changed source bytes and uncommitted data",()=>{
  const a=app(),c=a.createCase("Integrity"),v=add(a,c.id,"Intact.");
  writeFileSync(join(a.store.library.root,"blobs",v.version.payload.rawHash),"Corrupt.");
  expect(a.verify().ok).toBe(false);
  expect(()=>a.createClaim(c.id,"Must not write.")).toThrow("pending");
});
test("owned library never adopts the parent repository",()=>{
  const a=app();expect(a.store.library.root).toBe(join(a.store.root,"library"));
  expect(a.store.clean()).toBe(true);
});
test("all diff chunks reconstruct both byte-exact documents",()=>{
  for(const [before,after] of [["x  y\n","x y\nz"],["a🦊\r\n","a🌊\r\n"],["","new"],["gone",""],["abc","abc"]]) {
    const diff=compareText(before!,after!);
    expect(diff.chunks.filter(c=>c.kind!=="added").map(c=>c.text).join("")).toBe(before);
    expect(diff.chunks.filter(c=>c.kind!=="removed").map(c=>c.text).join("")).toBe(after);
  }
});
test("large diff fallback preserves exact data",()=>{
  const a="one ".repeat(2000),b="two ".repeat(2000),d=compareText(a,b);
  expect(d.coarse).toBe(true);
  expect(d.chunks.filter(c=>c.kind!=="added").map(c=>c.text).join("")).toBe(a);
});
test("URL and address guard rejects private, reserved, and credentialled destinations",async()=>{
  for(const ip of ["127.0.0.1","10.1.2.3","192.168.1.1","169.254.169.254","100.64.0.1","::1","::ffff:127.0.0.1","fc00::1","2001:db8::1"])expect(publicAddress(ip)).toBe(false);
  expect(publicAddress("8.8.8.8")).toBe(true);
  for(const url of ["file:///etc/passwd","http://localhost","http://127.1","https://a:b@example.org","http://example.org:22"])expect(()=>publicUrl(url)).toThrow();
  await expect(fetchPublic("http://127.0.0.1")).rejects.toThrow();
});
sourceAdapterTest("HTML is inert and scripts do not become evidence",()=>{
  const a=app(),c=a.createCase("HTML");
  const v=a.capture({caseId:c.id,title:"Page",format:"html",bytes:utf8("<html><head><title>Captured title</title></head><body><p>Visible evidence.</p><script>steal()</script></body></html>")});
  expect(a.store.content(v.version.id)).toBe("Visible evidence.");
  expect(v.version.payload.metadata.title).toBe("Captured title");
  expect(v.version.payload.gaps.length).toBeGreaterThan(0);
});
sourceAdapterTest("original Winnow legislative engine runs on pinned XML versions",()=>{
  const a=app(),c=a.createCase("Legislation");
  const source=a.capture({caseId:c.id,title:"Bill",format:"xml",bytes:readFileSync(join(productRoot,"legislation/tests/fixtures/bill.xml")),authority:"official_bill"});
  const target=a.capture({caseId:c.id,title:"Code",format:"xml",bytes:readFileSync(join(productRoot,"legislation/tests/fixtures/code.xml")),authority:"official_code",currentThrough:"fixture baseline"});
  const run=a.analyze(source.version.id,target.version.id,"bill-law");
  expect((run.payload.result as {changes:unknown[]}).changes.length).toBeGreaterThan(0);
  expect(JSON.stringify(run)).not.toContain("cache_path");
  expect(a.verify().ok).toBe(true);
});
test("CSL processor produces real APA, MLA, and Chicago bibliographies",()=>{
  const a=app(),c=a.createCase("References"),v=add(a,c.id,"A source.");
  for(const style of ["apa","mla","chicago"] as const) {
    const result=bibliography([v.version],style);
    expect(result.text.toLowerCase()).toContain("research note");expect(result.text).toContain("Reader");
    expect(result.text).not.toContain("citeproc");
  }
  expect(a.export(c.id,"bibtex").body).toContain("@misc");
  expect(a.export(c.id,"ris").body).toContain("ER  -");
});
test("claim and evidence text containing Renown syntax remains recordable",()=>{
  const a=app(),c=a.createCase("Escapes");
  const claim=a.createClaim(c.id,"The literal {<x ^rag>} is part of this claim.");
  expect(a.store.get("claim",claim.id).payload.statement).toContain("^rag");
});
