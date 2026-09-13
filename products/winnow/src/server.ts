import { existsSync, mkdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { randomBytes } from "node:crypto";
import { Workbench } from "./workbench";
import { createDemo } from "./demo";
import { inferFormat } from "./extract";
import { fail, object, text, WinnowError, type Format, type Relation } from "./model";
import { productRoot, stackRoot, stackStatus } from "./stack";
import type { Style } from "./citations";

export async function serve(app:Workbench,port=4387) {
  const assetRoot=join(stackRoot,"fleet/.local/winnow-runtime/ui");
  mkdirSync(assetRoot,{recursive:true});
  const built=await Bun.build({entrypoints:[join(productRoot,"web/app.ts")],outdir:assetRoot,target:"browser",minify:true});
  if(!built.success) throw new Error("The interface could not be built: "+built.logs.join("\n"));
  const token=randomBytes(32).toString("hex");
  const csp="default-src 'self'; script-src 'self'; style-src 'self'; connect-src 'self'; img-src 'self' data:; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'";
  let server:ReturnType<typeof Bun.serve>;
  let writes=Promise.resolve<unknown>(undefined);
  const json=(value:unknown,status=200)=>new Response(JSON.stringify(value),{status,headers:{
    "Content-Type":"application/json; charset=utf-8","Cache-Control":"no-store","X-Content-Type-Options":"nosniff","Content-Security-Policy":csp}});
  const field=(body:Record<string,unknown>,key:string,optional=false,max=10000)=>{
    if(optional&&body[key]===undefined)return undefined;
    return text(body[key],key,max);
  };
  async function mutation(path:string,b:Record<string,unknown>) {
    if(path==="/api/investigations")return app.createCase(field(b,"title")!,String(b.description||""));
    if(path==="/api/demo")return createDemo(app);
    if(path==="/api/sources/url")return app.captureUrl(field(b,"caseId")!,field(b,"url")!,
      field(b,"sourceId",true),field(b,"expectedVersionId",true));
    if(path==="/api/sources/capture") {
      const name=field(b,"title")!,caseId=field(b,"caseId")!;
      if(typeof b.data==="string"&&Buffer.from(b.data,"base64").toString("base64")!==b.data)fail("VALIDATION","Document bytes must use valid base64 encoding.");
      const bytes=typeof b.data==="string"?Buffer.from(b.data,"base64"):new TextEncoder().encode(field(b,"content",false,16*1024*1024)!);
      const format=String(b.format||inferFormat(name)) as Format;
      if(!["rn","txt","md","html","xml","pdf"].includes(format))fail("VALIDATION","Unsupported source type.");
      return app.capture({caseId,title:name,bytes,format,metadata:b.metadata,sourceId:field(b,"sourceId",true),
        expectedVersionId:field(b,"expectedVersionId",true)});
    }
    if(path==="/api/sources/metadata")return app.reviseMetadata(field(b,"versionId")!,b.metadata,{
      authority:field(b,"authority",true,100),currentThrough:b.currentThrough===undefined?undefined:String(b.currentThrough)});
    if(path==="/api/sources/refresh")return app.refresh(field(b,"sourceId")!,field(b,"expectedVersionId")!);
    if(path==="/api/sources/directory")return app.importDirectory(field(b,"caseId")!,field(b,"path")!);
    if(path==="/api/claims") {
      const origin=b.origin?object(b.origin):undefined;
      return app.createClaim(field(b,"caseId")!,field(b,"statement")!,origin?{
        versionId:field(origin,"versionId")!,start:Number(origin.start),end:Number(origin.end)}:undefined);
    }
    if(path==="/api/claims/from-source")return app.createSourceClaim(field(b,"versionId")!,field(b,"quotation",false,2*1024*1024)!,
      field(b,"statement",true),b.start===undefined?undefined:Number(b.start),b.end===undefined?undefined:Number(b.end));
    if(path==="/api/evidence")return app.link({claimId:field(b,"claimId")!,versionId:field(b,"versionId")!,
      quotation:field(b,"quotation",false,2*1024*1024)!,relation:field(b,"relation") as Relation,
      reviewer:field(b,"reviewer",true,300),rationale:field(b,"rationale",true),
      start:b.start===undefined?undefined:Number(b.start),end:b.end===undefined?undefined:Number(b.end)});
    if(path==="/api/evidence/reanchor")return app.reanchor(field(b,"evidenceId")!,field(b,"versionId")!,
      b.start===undefined?undefined:Number(b.start),b.end===undefined?undefined:Number(b.end));
    if(path==="/api/legislation")return app.analyze(field(b,"sourceVersionId")!,field(b,"targetVersionId")!,field(b,"mode")!);
    if(path==="/api/bundles/import")return app.importBundle(b.bundle);
    if(path==="/api/discover")return app.discover(field(b,"query")!,field(b,"provider",true)||"crossref");
    fail("NOT_FOUND","This operation does not exist.",404);
  }
  server=Bun.serve({
    hostname:"127.0.0.1",port,idleTimeout:255,maxRequestBodySize:70*1024*1024,
    async fetch(request) {
      const origin="http://127.0.0.1:"+server.port;
      const host="127.0.0.1:"+server.port;
      try {
        const url=new URL(request.url),path=url.pathname,q=url.searchParams;
        if(request.headers.get("host")!==host)fail("HOST","Unrecognized local host.",403);
        if(request.headers.has("origin")&&request.headers.get("origin")!==origin)fail("ORIGIN","Cross-origin requests are not accepted.",403);
        if(request.method==="POST") {
          if(request.headers.get("origin")!==origin||request.headers.get("x-winnow-token")!==token)fail("CSRF","Reload the workbench before making changes.",403);
          if(!request.headers.get("content-type")?.startsWith("application/json"))fail("VALIDATION","Use JSON for this operation.");
          let decoded:unknown;
          try {decoded=await request.json();}catch{fail("VALIDATION","The request body must contain valid JSON.");}
          const body=object(decoded);
          const work=writes.then(()=>mutation(path,body));writes=work.catch(()=>undefined);
          return json(await work);
        }
        if(request.method!=="GET")fail("METHOD","This method is not supported.",405);
        if(path==="/api/session")return json({token,readRoots:app.readRoots});
        if(path==="/api/state")return json(app.state(q.get("case")||undefined));
        if(path==="/api/source")return json(app.sourceDetail(q.get("id")||"",q.get("version")||undefined));
        if(path==="/api/compare")return json(app.compare(q.get("before")||"",q.get("after")||""));
        if(path==="/api/search")return json(app.search(q.get("case")||"",q.get("q")||""));
        if(path==="/api/graph")return json(app.graph(q.get("case")||""));
        if(path==="/api/references")return json(app.references(q.get("case")||"",(q.get("style")||"apa") as Style));
        if(path==="/api/verify")return json(app.verify());
        if(path==="/api/status")return json(stackStatus());
        if(path==="/api/export") {
          const result=app.export(q.get("case")||"",q.get("format")||"bundle",(q.get("style")||"apa") as Style);
          return new Response(result.body,{headers:{"Content-Type":result.type+"; charset=utf-8",
            "Content-Disposition":'attachment; filename="winnow-report.'+result.extension+'"',"Cache-Control":"no-store",
            "Content-Security-Policy":csp,"X-Content-Type-Options":"nosniff"}});
        }
        if(path==="/api/raw") {
          const version=app.store.get("version",q.get("version")||"");
          return new Response(Buffer.from(app.store.blob(version.payload.rawHash)),{headers:{"Content-Type":"application/octet-stream",
            "Content-Disposition":'attachment; filename="source.'+version.payload.format+'"',"Cache-Control":"no-store",
            "X-Content-Type-Options":"nosniff"}});
        }
        const file=path==="/"?join(productRoot,"web/index.html"):path==="/app.js"?join(assetRoot,"app.js"):
          path==="/style.css"?join(productRoot,"web/style.css"):null;
        if(!file||!existsSync(file))fail("NOT_FOUND","Page not found.",404);
        return new Response(readFileSync(file),{headers:{"Content-Type":path.endsWith(".js")?"text/javascript":path.endsWith(".css")?"text/css":"text/html; charset=utf-8",
          "Content-Security-Policy":csp,"Cache-Control":"no-store","X-Content-Type-Options":"nosniff"}});
      } catch(error) {
        if(error instanceof WinnowError)return json({error:{code:error.code,message:error.message}},error.status);
        return json({error:{code:"OPERATION_FAILED",message:error instanceof Error?error.message:"The operation failed."}},500);
      }
    }
  });
  return server;
}
