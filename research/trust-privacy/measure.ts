import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { candidatePlugin } from "../../packages/trust-core/test/candidate-environment.ts";
import { ROOT, HERE, writeOwned, rnRecord, digest, readInside } from "./lib.ts";

/** {<The existing Trust candidate harness exposes staged public exports only inside this disposable measurement artifact. It is neither installed nor shipped in the viewer. ^contract ^candidate-verification>} */
const temporary = mkdtempSync(join(tmpdir(), "trust-privacy-measure-"));
try {
  const built=await Bun.build({entrypoints:[resolve(HERE,"measure-entry.ts")],outdir:temporary,target:"bun",plugins:[candidatePlugin]});
  if(!built.success)throw new AggregateError(built.logs,"Measurement build failed");
  const child=Bun.spawn([process.execPath,built.outputs[0]!.path],{cwd:ROOT,env:{...process.env,SOVERAIN2_ROOT:ROOT},stdout:"pipe",stderr:"pipe"});
  const [stdout,stderr,exit]=await Promise.all([new Response(child.stdout).text(),new Response(child.stderr).text(),child.exited]);
  if(exit!==0)throw new Error(stderr||"Measurement failed");
  const result=JSON.parse(stdout);
  const support=["packages/trust-core/src/projection.ts","packages/trust-core/src/identity.ts","packages/trust-core/src/sealed-message.ts","fleet/type-change-candidates/staging/sovereign-mesh/packages/trust-core/src/index.ts","packages/trust-core/test/candidate-environment.ts","research/trust-privacy/measure-entry.ts"].map(path=>({path,sha256:digest(readInside(path))}));
  writeOwned("measurements.json",JSON.stringify({...result,demoSource:undefined,support},null,2)+"\n");
  writeOwned("demo-disclosed.rn",result.demoSource);
  let text="#!renown/1.1\n# Observed local measurements\n\n";
  text+=rnRecord("environment",{id:"measurement-environment",...result.environment,scope:"One process on this machine; purposive sample; no network or browser rendering; first-call timing is process-relative, not a cold disk or browser launch.",excludes:"Grant chains, production requests/responses, HTTP, TLS, Tor, padding, queues, retries, and rendering."},["measurement","evidence","uncertainty"])+"\n";
  for(const row of result.observations)text+=rnRecord("measurement",{id:row.id,title:row.label,path:row.path,kind:row.kind,sha256:row.sha256,"raw-bytes":row.rawBytes,"projection-bytes":row.projectionBytes,"gzip-source-bytes":row.gzipRawBytes,"gzip-projection-bytes":row.gzipProjectionBytes,"signed-sealed-bytes":row.sealedBytes,passages:row.passages,"first-project-ms":row.firstProjectMs,trials:row.project.n,"project-p50-ms":row.project.p50,"project-p95-ms":row.project.p95,"sign-seal-p50-ms":row.crypto.p50,"sign-seal-p95-ms":row.crypto.p95,"open-verify-p50-ms":row.verify.p50,"open-verify-p95-ms":row.verify.p95,scope:"Signed/sealed bytes are a test envelope, not a full production exchange; compressed/minimal body columns are proposed encodings."},["measurement","evidence","performance"])+"\n";
  for(let i=0;i<support.length;i++)text+=rnRecord("measurement-support",{id:`support-${i+1}`,...support[i]!},["source","measurement"])+"\n";
  writeOwned("measurements.rn",text);
  console.log(JSON.stringify({ok:true,samples:result.observations.length,trials:12,environment:result.environment,minimumSource:Math.min(...result.observations.map((x:any)=>x.rawBytes)),maximumSource:Math.max(...result.observations.map((x:any)=>x.rawBytes))}));
} finally { rmSync(temporary,{recursive:true,force:true}); }
