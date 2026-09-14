import { mkdirSync, writeFileSync, readFileSync, readdirSync, realpathSync, existsSync, copyFileSync } from "node:fs";
import { resolve, sep, basename } from "node:path";
import { compile, readCanonical, label } from "./compiler";
import { shell } from "./shell";
import { parseHue } from "./hue";

const own = realpathSync(import.meta.dir);
const out=resolve(own,process.env.CHROMATIC_OUTPUT ?? "dist");
function owned(path:string) {const resolved=existsSync(path)?realpathSync(path):resolve(realpathSync(resolve(path,"..")),path.split(sep).at(-1)!); if(!resolved.startsWith(own+sep)) throw new Error("Output escapes owned directory"); return path;}
owned(out); mkdirSync(out,{recursive:true});
owned(resolve(out,"source"));mkdirSync(resolve(out,"source"),{recursive:true});
/** {<Chromatic's default input is the canonical in-tree Trellis research corpus. A caller may still pin another corpus explicitly, but a fresh clone never depends on a sibling worktree. ^invariant ^build-input ^fresh-clone>} */
const repositoryRoot=realpathSync(process.env.SOVERAIN2_ROOT ?? resolve(own,"../.."));
const corpus=realpathSync(process.env.CHROMATIC_CORPUS ?? resolve(repositoryRoot,"research/trellis"));
const config=parseHue(readFileSync(resolve(own,"reading.hue"),"utf8"));
const collectionName=process.env.CHROMATIC_COLLECTION ?? label(basename(corpus));
config.collection={name:collectionName,title:collectionName+' collection'};
const sourceNames=readdirSync(corpus).filter(n=>n.endsWith('.rn'));
const preferred=['start-here.rn','integration-baseline.rn','foundations.rn','architectures.rn','recommendations.rn','experience.rn','worked-example.rn','experiments.rn','sources.rn'];
const order=[...preferred.filter(n=>sourceNames.includes(n)),...sourceNames.filter(n=>!preferred.includes(n))];
const ownNames=['design-system.rn','research.rn','evaluation.rn','language.rn','transfer-demo.rn','checks.rn'].filter(n=>existsSync(resolve(own,n)));
if(ownNames.some(id=>sourceNames.includes(id)))throw new Error("Corpus document names collide with Chromatic supporting documents");
const sources=[...order.map(id=>({id,source:readCanonical(resolve(corpus,id))})),...ownNames.map(id=>({id,source:readCanonical(resolve(own,id))}))];
const known=new Set(sources.map(s=>s.id));
const docs=sources.map(({id,source})=>compile(source,id,known,config));
for(const doc of docs){ writeFileSync(owned(resolve(out,`${doc.id}.html`)),shell(doc,docs,config));writeFileSync(owned(resolve(out,'source',doc.id)),doc.source); }
writeFileSync(owned(resolve(out,'index.html')),shell(docs[0],docs,config));
copyFileSync(resolve(own,'chromatic.css'),owned(resolve(out,'chromatic.css')));
const browser=await Bun.build({entrypoints:[resolve(own,'reader.js')],target:'browser',format:'iife',minify:false});
if(!browser.success)throw new Error(String(browser.logs));
writeFileSync(owned(resolve(out,'reader.js')),await browser.outputs[0].text());
writeFileSync(owned(resolve(out,'manifest.json')),JSON.stringify({schema:config.version,documents:docs.map(d=>({id:d.id,revision:d.revision,passages:d.passages.length,links:d.links.length})),canonicalRoot:repositoryRoot},null,2));
console.log(JSON.stringify({ok:true,documents:docs.length,passages:docs.reduce((n,d)=>n+d.passages.length,0),out}));
