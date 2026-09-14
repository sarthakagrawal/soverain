import { readFileSync } from "node:fs";
import { basename, join, resolve } from "node:path";
import { Store } from "./store";
import { Workbench } from "./workbench";
import { stackRoot } from "./stack";
import { createDemo } from "./demo";
import { inferFormat } from "./extract";
import { serve } from "./server";
import { fail } from "./model";
import type { Style } from "./citations";

const args=process.argv.slice(2),command=args.shift()||"serve";
if(command==="help"||command==="--help"||args.includes("--help")) {
  console.log("Winnow provenance workbench\n\n"+
    "bun products/winnow/src/main.ts <command> [options]\n\n"+
    "serve         Open the local app: --port 4387 --demo --allow-root /selected/folder\n"+
    "demo          Create the synthetic demonstration investigation\n"+
    "import        Capture --file, --url, or --corpus; optionally --case or --title\n"+
    "import-bundle Verify and import --file bundle.json\n"+
    "query         Query --selector '^evidence'; optionally --mode scope\n"+
    "compare       Compare --before VERSION_ID --after VERSION_ID\n"+
    "verify        Check library integrity and pending changes\n"+
    "export        Export --case ID --format bundle|html|rn|csl|bibtex|ris|text --style apa|mla|chicago\n\n"+
    "All commands accept --data /workspace. The default is fleet/.local/winnow/workspace.");
  process.exit(0);
}
function option(key:string,fallback?:string):string|undefined {
  const at=args.indexOf("--"+key);return at>=0?args[at+1]:fallback;
}
const data=resolve(option("data",join(stackRoot,"fleet/.local/winnow/workspace"))!);
const readRoots=args.flatMap((s,i)=>s==="--allow-root"?[resolve(args[i+1]!)]:[]);
try {
  const app=new Workbench(new Store(data,command==="verify"),readRoots);
  const emit=(value:unknown)=>process.stdout.write(JSON.stringify(value,null,2)+"\n");
  if(command==="serve") {
    if(args.includes("--demo"))createDemo(app);
    const server=await serve(app,Number(option("port","4387")));
    console.log("Winnow is ready at http://127.0.0.1:"+server.port);
  } else if(command==="demo")emit(createDemo(app));
  else if(command==="verify") {const result=app.verify();emit(result);if(!result.ok)process.exitCode=1;}
  else if(command==="query")emit(app.store.query(option("selector","^evidence")!,option("mode")==="scope"?"scope":"written"));
  else if(command==="compare")emit(app.compare(option("before")!,option("after")!));
  else if(command==="export") {
    const id=option("case")||app.cases()[0]?.id;
    if(!id)fail("NOT_FOUND","Create an investigation first.");
    process.stdout.write(app.export(id,option("format","bundle")!,option("style","apa") as Style).body);
  } else if(command==="import") {
    const id=option("case")||app.createCase(option("title","Imported sources")!).id;
    const file=option("file"),url=option("url"),corpus=option("corpus");
    if(file)emit(app.capture({caseId:id,title:basename(file),format:inferFormat(file),bytes:readFileSync(resolve(file))}));
    else if(url)emit(await app.captureUrl(id,url));
    else if(corpus)emit(app.importDirectory(id,corpus));
    else fail("VALIDATION","Use --file, --url, or --corpus.");
  } else if(command==="import-bundle")emit(app.importBundle(JSON.parse(readFileSync(option("file")!,"utf8"))));
  else fail("COMMAND","Commands: serve, demo, import, import-bundle, query, compare, verify, export.");
} catch(error) {console.error(error instanceof Error?error.message:String(error));process.exitCode=1;}
