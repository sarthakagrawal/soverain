import { afterAll, beforeAll, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { loopbackCapability, loopbackSkipReason } from "../../test-capabilities.ts";
import { serve } from "../src/server";
import { Workbench } from "../src/workbench";
import { Store } from "../src/store";

const loopbackReason = loopbackSkipReason("Winnow HTTP boundary");
if (!loopbackCapability.available) {
  console.log(loopbackReason);
  test.skip("HTTP boundary rejects wrong origins, missing tokens, and hostile hosts", () => {});
  test.skip("HTTP capture-to-evidence journey survives export and revision", () => {});
  test.skip("HTML and scripts have a restrictive policy and error responses stay structured", () => {});
} else {
let root:string,server:Awaited<ReturnType<typeof serve>>,origin:string,token:string;
beforeAll(async()=>{
  root=mkdtempSync(join(tmpdir(),"winnow-http-"));server=await serve(new Workbench(new Store(root)),0);
  origin="http://127.0.0.1:"+server.port;token=(await (await fetch(origin+"/api/session")).json()).token;
});
afterAll(()=>{server?.stop(true);if(root)rmSync(root,{recursive:true,force:true});});
const post=(path:string,body:unknown,headers:Record<string,string>={})=>fetch(origin+path,{method:"POST",
  headers:{Origin:origin,"Content-Type":"application/json","X-Winnow-Token":token,...headers},body:JSON.stringify(body)});

test("HTTP boundary rejects wrong origins, missing tokens, and hostile hosts",async()=>{
  expect((await post("/api/investigations",{title:"Reject"},{Origin:"https://example.org"})).status).toBe(403);
  expect((await post("/api/investigations",{title:"Reject"},{"X-Winnow-Token":"wrong"})).status).toBe(403);
  expect((await fetch(origin+"/api/session",{headers:{Host:"attacker.example"}})).status).toBe(403);
  expect((await fetch(origin+"/api/session",{headers:{Origin:"null"}})).status).toBe(403);
  expect((await (await fetch(origin+"/api/state")).json()).cases).toHaveLength(0);
});
test("HTTP capture-to-evidence journey survives export and revision",async()=>{
  const c=await (await post("/api/investigations",{title:"HTTP research"})).json();
  const v=await (await post("/api/sources/capture",{caseId:c.id,title:"Note",format:"rn",content:"{<A captured assertion. ^evidence>}"})).json();
  const claim=await (await post("/api/claims",{caseId:c.id,statement:"An assertion."})).json();
  const e=await post("/api/evidence",{claimId:claim.id,versionId:v.version.id,quotation:"A captured assertion.",relation:"context"});
  expect(e.status).toBe(200);
  const newer=await post("/api/sources/capture",{caseId:c.id,sourceId:v.version.payload.sourceId,expectedVersionId:v.version.id,title:"Note",format:"rn",content:"{<A revised assertion. ^evidence>}"});
  expect(newer.status).toBe(200);
  const state=await (await fetch(origin+"/api/state?case="+c.id)).json();
  expect(state.evidence[0].impact.state).toBe("review-needed");
  expect(state.evidence[0].payload.versionId).toBe(v.version.id);
  const exported=await fetch(origin+"/api/export?case="+c.id+"&format=bundle");
  expect(exported.headers.get("Content-Disposition")).toContain("attachment");
  expect((await exported.json()).complete).toBe(true);
  const raw=await fetch(origin+"/api/raw?version="+v.version.id);
  expect(raw.headers.get("Content-Type")).toBe("application/octet-stream");
  expect(await raw.text()).toBe("{<A captured assertion. ^evidence>}");
  expect((await (await fetch(origin+"/api/verify")).json()).ok).toBe(true);
},10000);
test("HTML and scripts have a restrictive policy and error responses stay structured",async()=>{
  const page=await fetch(origin+"/");expect(page.headers.get("Content-Security-Policy")).toContain("object-src 'none'");
  expect(page.headers.get("Access-Control-Allow-Origin")).toBeNull();
  const absent=await fetch(origin+"/api/source?id=missing");expect(absent.status).toBe(404);
  expect((await absent.json()).error.code).toBe("NOT_FOUND");
});
}
