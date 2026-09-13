import { readFileSync, readdirSync } from "node:fs";
import { resolve } from "node:path";
import { createHash } from "node:crypto";
import { ROOT, HERE, chromatic, config, records, readInside, writeOwned, rnRecord, digest, scriptJson, escape } from "./lib.ts";

function git(args: string[]) {
  const result=Bun.spawnSync(["git",...args],{cwd:ROOT,env:{...process.env,GIT_OPTIONAL_LOCKS:"0"}});
  if(result.exitCode!==0)throw new Error(result.stderr.toString());
  return result.stdout.toString().trim();
}

export function validateLinks(rows: ReturnType<typeof records>) {
  const ids=new Set<string>();
  for(const row of rows){if(ids.has(row.id))throw new Error(`Duplicate record ${row.id}`);ids.add(row.id);}
  const byKind=(kind:string)=>new Set(rows.filter(r=>r.record===kind).map(r=>r.id));
  for(const [field,kind] of [["sources","source"],["experiment","experiment"],["protections","protection"]] as const) {
    const allowed=byKind(kind);
    for(const row of rows)for(const id of (row[field]??"").split(",").filter(Boolean))if(!allowed.has(id.trim()))throw new Error(`Unknown ${field} reference ${id} in ${row.id}`);
  }
  const protectionFields=["title","area","stage","tier","attacker","benefit","limit","dependency","performance","experience","confidence","experiment","sources"];
  for(const row of rows.filter(r=>r.record==="protection"))for(const field of protectionFields)if(!row[field]?.trim())throw new Error(`Missing ${field} on ${row.id}`);
}

export async function build() {
  const created=new Date().toISOString();
  const head=git(["rev-parse","HEAD"]), catHead=git(["-C",resolve(ROOT,".worktrees/catscript"),"rev-parse","HEAD"]);
  const sources=records(readInside("research/trust-privacy/sources.rn"),"sources.rn").filter(r=>r.record==="source").map(row=>{
    const source=readInside(row.path!);const lines=source.split("\n");
    const start=Number(row.start),end=Math.min(Number(row.end),lines.length);
    if(!Number.isSafeInteger(start)||start<1||end<start)throw new Error(`Bad source span ${row.id}`);
    return {...row,start:String(start),end:String(end),sha256:digest(source),checkout:row.path!.startsWith(".worktrees/catscript/")?catHead:head,gitState:git(["status","--short","--",row.path!])||"Tracked; no change reported",excerpt:lines.slice(start-1,end).map((line,i)=>`${start+i}  ${line}`).join("\n")};
  });
  let inventory="#!renown/1.1\n# Source snapshot for the privacy atlas\n\n";
  inventory+=rnRecord("snapshot",{id:"snapshot",observed:created,head,"catscript-head":catHead,boundary:"Exact observed source bytes; dirty and untracked candidates remain distinct from activated artifacts. No whole-checkout atomic snapshot is claimed."},["evidence","source-snapshot","constraint"])+"\n";
  for(const s of sources)inventory+=rnRecord("source-pin",{id:`pin-${s.id}`,reference:s.id,path:s.path!,start:s.start,end:s.end,sha256:s.sha256,checkout:s.checkout,"git-state":s.gitState},["source","evidence"])+"\n";
  writeOwned("inventory.rn",inventory);
  const ids=readdirSync(HERE).filter(n=>n.endsWith(".rn")&&n!=="demo-source.rn").sort();
  const known=new Set(ids);
  const documents=ids.map(id=>chromatic.compile(readInside(`research/trust-privacy/${id}`),id,known,config));
  const rows=documents.flatMap(doc=>records(doc.source,doc.id));
  validateLinks(rows);
  const demo=documents.find(d=>d.id==="demo-disclosed.rn");
  if(!demo||demo.source.includes("PRIVATE-DEMO-SENTINEL"))throw new Error("A verified disclosed demo is required");
  const measurements=JSON.parse(readFileSync(resolve(HERE,"measurements.json"),"utf8"));
  for(const support of measurements.support)if(digest(readInside(support.path))!==support.sha256)throw new Error(`Measurement support changed: ${support.path}`);
  for(const m of measurements.observations)if(m.kind==="repository sample"&&digest(readInside(m.path))!==m.sha256)throw new Error(`Measured source changed: ${m.path}`);
  const measurementRows=rows.filter(r=>r.record==="measurement");
  if(measurementRows.length!==measurements.observations.length)throw new Error("Measurement source/data count differs");
  for(const m of measurements.observations) {
    const row=measurementRows.find(r=>r.id===m.id);
    if(!row||row.sha256!==m.sha256||Number(row["raw-bytes"])!==m.rawBytes||Number(row["signed-sealed-bytes"])!==m.sealedBytes)throw new Error(`Measurement source/data differs: ${m.id}`);
  }
  const payload={created,head,catHead,rows,sources,documents,config,demo,measurements};
  const browser=await Bun.build({entrypoints:[resolve(HERE,"app.ts")],target:"browser",format:"iife",minify:true});
  if(!browser.success)throw new AggregateError(browser.logs,"Browser bundle failed");
  const script=await browser.outputs[0]!.text(),css=readFileSync(resolve(HERE,"style.css"),"utf8");
  if(/<\/script/i.test(script)||/<\/style/i.test(css))throw new Error("Unsafe embedded asset");
  const hash=(s:string)=>createHash("sha256").update(s).digest("base64");
  const csp=`default-src 'none'; script-src 'sha256-${hash(script)}'; style-src 'sha256-${hash(css)}'; img-src data:; connect-src 'none'; font-src 'none'; object-src 'none'; frame-src 'none'; worker-src 'none'; base-uri 'none'; form-action 'none'`;
  const html=`<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="Content-Security-Policy" content="${escape(csp)}"><meta name="referrer" content="no-referrer"><title>Trust — Privacy Atlas</title><style>${css}</style></head>
<body><a class="skip" href="#main">Skip to content</a>
<aside class="sidebar"><a class="brand" href="#overview" aria-label="Trust Privacy Atlas home"><span class="brand-mark" aria-hidden="true">✳</span><span>TRUST<span class="brand-sub">PRIVACY ATLAS</span></span></a>
<div class="side-caption">A browser that belongs<br>to its reader.</div>
<nav aria-label="Atlas sections"><a href="#overview" data-nav="overview">01 <span>The architecture</span></a><a href="#catalog" data-nav="catalog">02 <span>Protection catalog</span><span class="nav-count">${rows.filter(r=>r.record==="protection").length}</span></a><a href="#tiers" data-nav="tiers">03 <span>Privacy tiers</span></a><a href="#cost" data-nav="cost">04 <span>Cost lab</span></a><a href="#reader" data-nav="reader">05 <span>Your view, locally</span></a><a href="#roadmap" data-nav="roadmap">06 <span>What to build</span></a><a href="#evidence" data-nav="evidence">07 <span>Evidence & records</span></a></nav>
<div class="side-foot"><span class="offline-dot"></span> Entirely offline<div>No accounts. No telemetry.<br>Reader choices stay in this session.</div><small>Source snapshot ${created.slice(0,10)}<br>${head.slice(0,12)}</small></div></aside>
<main id="main" tabindex="-1"><header class="topbar"><span>RESEARCH / SYSTEM DESIGN</span><button class="plain" data-doc="model.rn">A working model of us ↗</button></header><div id="view"></div><footer>Renown is the source. This is one view.<button class="plain" data-doc="activity.rn">Work log</button><button class="plain" data-doc="retrieval.rn">Retrieval record</button><span id="snapshot-label">Local snapshot · no live network measurements</span></footer></main>
<dialog id="inspector" aria-labelledby="inspector-title"><div class="dialog-head"><div><div class="eyebrow">SOURCE & CONTEXT</div><h2 id="inspector-title">Evidence</h2></div><button id="close-inspector" class="icon-button" aria-label="Close source inspector">×</button></div><div id="inspector-body"></div></dialog>
<noscript><div class="no-script">This viewer's local controls require JavaScript. Read the adjacent Renown records directly. No network connection is required.</div></noscript><script id="atlas-data" type="application/json">${scriptJson(payload)}</script><script>${script}</script></body></html>`;
  if(html.includes("PRIVATE-DEMO-SENTINEL"))throw new Error("Denied demo marker reached the viewer");
  writeOwned("viewer.html",html);
  writeOwned("manifest.json",JSON.stringify({created,head,catHead,html:digest(html),bytes:Buffer.byteLength(html),documents:documents.map(d=>({id:d.id,sha256:d.revision})),sourceCount:sources.length,protectionCount:rows.filter(r=>r.record==="protection").length},null,2)+"\n");
  console.log(JSON.stringify({ok:true,path:resolve(HERE,"viewer.html"),bytes:Buffer.byteLength(html),documents:documents.length,sources:sources.length,protections:rows.filter(r=>r.record==="protection").length}));
  return payload;
}
if(import.meta.main)await build();
