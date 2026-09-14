import { readFileSync, realpathSync } from "node:fs";
import { resolve, sep } from "node:path";
import { gzipSync } from "node:zlib";
import { createHash } from "node:crypto";
import { platform, arch, cpus } from "node:os";
import { projectDocument, OWNER_DISCLOSURE, createIdentity, createEncryptionIdentity, signMessage, sealMessage, openMessage, verifyMessage } from "@soverain/trust-core";

const root = realpathSync(process.env.SOVERAIN2_ROOT!);
const read = (path: string) => {
  const real = realpathSync(resolve(root, path));
  if (!real.startsWith(root + sep)) throw new Error("Measurement source escapes repository");
  return readFileSync(real, "utf8");
};
const paths = ["research/chromatic/transfer-demo.rn", "research/chromatic/language.rn", "fleet/visions/wholenest-studio-browser.rn", "research/chromatic/design-system.rn", "research/chromatic/research.rn", "research/chromatic/evaluation.rn", "plans/PLAN_wholenest-sovereign-mesh_20260908.rn", "packages/trust-core/protocol.rn", "packages/trust-core/integration.rn", ".worktrees/catscript/catscript/CATSCRIPT.rn", ".worktrees/catscript/catscript/mathematics.rn", "research/trust-privacy/overview.rn"];
const sha = (value: string) => createHash("sha256").update(value).digest("hex");
const sender = createIdentity(), recipient = createIdentity(), encryption = await createEncryptionIdentity();
const quantile = (values: number[], p: number) => [...values].sort((a,b)=>a-b)[Math.max(0, Math.ceil(values.length * p) - 1)]!;
const summary = (values: number[]) => ({ n: values.length, p50: +quantile(values, .5).toFixed(4), p95: +quantile(values, .95).toFixed(4), min: +Math.min(...values).toFixed(4), max: +Math.max(...values).toFixed(4) });
const inputs = paths.map(path => ({ path, label: path.split("/").at(-1)!, source: read(path), kind: "repository sample" }));
for (const count of [10, 100, 1000]) inputs.push({path:`synthetic:${count}-passages`,label:`${count} synthetic passages`,kind:"synthetic",source:"#!renown/1.1\n# Synthetic measured corpus\n\n"+Array.from({length:count},(_,i)=>`{<Passage ${i}. A stable source contains Unicode café 🌿 and explicit structure for local reading. ^evidence ^sample[0.5]>}`).join("\n\n")});
inputs.push({path:"synthetic:nested",label:"12 levels of nesting",kind:"synthetic",source:"#!renown/1.1\n"+Array.from({length:12},(_,i)=>`{<Level ${i}. `).join("")+"Inner evidence "+Array.from({length:12},()=>" ^evidence>}").join("")});
const observations = [];
for (let index=0;index<inputs.length;index++) {
  const item = inputs[index]!;
  const identity = {houseId:sender.house,kind:"documents" as const,id:`sample-${index}`};
  const started = performance.now();
  const projection = projectDocument(item.source,identity,[OWNER_DISCLOSURE]);
  const firstProject = performance.now()-started;
  const json = JSON.stringify(projection), bytes = Buffer.byteLength(json);
  const projectTimes:number[] = [], cryptoTimes:number[] = [], verifyTimes:number[] = [];
  let envelopeBytes = 0;
  for (let trial=0;trial<13;trial++) {
    const pstart=performance.now(); projectDocument(item.source,identity,[OWNER_DISCLOSURE]); const ptime=performance.now()-pstart;
    const issuedAt="2026-09-13T00:00:00.000Z", expiresAt="2026-09-14T00:00:00.000Z";
    const cstart=performance.now();
    const signed=signMessage(sender,{audience:recipient.house,issuedAt,expiresAt,kind:"measurement",body:projection});
    const sealed=await sealMessage(recipient.house,encryption.publicKey,Buffer.from(JSON.stringify(signed)));
    const ctime=performance.now()-cstart;
    envelopeBytes=Buffer.byteLength(JSON.stringify(sealed));
    const vstart=performance.now();
    const opened=await openMessage(recipient.house,encryption,sealed);
    const checked=verifyMessage(JSON.parse(Buffer.from(opened).toString()),sender.publicKey,recipient.house,issuedAt);
    if ((checked.body as any).edition !== projection.edition) throw new Error("Envelope parity failed");
    const vtime=performance.now()-vstart;
    if(trial>0){projectTimes.push(ptime);cryptoTimes.push(ctime);verifyTimes.push(vtime);}
  }
  observations.push({id:`m${String(index+1).padStart(2,"0")}`,...item,source:undefined,sha256:sha(item.source),rawBytes:Buffer.byteLength(item.source),projectionBytes:bytes,gzipRawBytes:gzipSync(item.source).byteLength,gzipProjectionBytes:gzipSync(json).byteLength,sealedBytes:envelopeBytes,passages:projection.passages.length,firstProjectMs:+firstProject.toFixed(4),project:summary(projectTimes),crypto:summary(cryptoTimes),verify:summary(verifyTimes)});
}
const original=read("research/trust-privacy/demo-source.rn");
const demo=projectDocument(original,{houseId:sender.house,kind:"documents",id:"reading-garden"},[{documentRead:true,deniedTags:["private"],deniedSequences:[],includedRoots:null}]);
if (JSON.stringify(demo).includes("PRIVATE-DEMO-SENTINEL")) throw new Error("Demo leaked denied content");
process.stdout.write(JSON.stringify({environment:{time:new Date().toISOString(),runtime:process.version,bun:Bun.version,platform:platform(),arch:arch(),cpu:cpus()[0]?.model,trials:12},observations,demoSource:demo.source}));
