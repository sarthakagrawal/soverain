import { beforeAll, test, expect } from "bun:test";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { compile, safeHref, markdown, digest } from "./compiler";
import { parseHue } from "./hue";
import { projectPassages } from "./view-model.js";

const hueSource=readFileSync(new URL('./reading.hue',import.meta.url),'utf8');
const config=parseHue(hueSource);
const known=new Set(['a.rn','b.rn']);
const render=(s:string)=>compile(`#!renown/1.1\n${s}`,'a.rn',known,config);
const repositoryRoot=resolve(import.meta.dir,"../..");

beforeAll(()=>{
 const built=Bun.spawnSync([process.execPath,resolve(import.meta.dir,"build.ts")],{cwd:repositoryRoot,env:{...process.env,SOVERAIN2_ROOT:repositoryRoot,CHROMATIC_CORPUS:resolve(repositoryRoot,"research/trellis"),CHROMATIC_OUTPUT:"dist"}});
 if(built.exitCode!==0)throw new Error(`{<Chromatic test fixture build failed with exit ${built.exitCode}: ${new TextDecoder().decode(built.stderr)} ^failure ^build-prerequisite>}`);
});

async function textContent(html:string){let text='';await new HTMLRewriter().on('*',{text(t){text+=t.text;}}).transform(new Response(html)).text();return text.replace(/&(amp|lt|gt|quot|#39);/g,(_,n)=>({amp:"&",lt:"<",gt:">",quot:'"',"#39":"'"}[n]!));}

test('T01-canonical-nesting-and-unicode',async()=>{
 const source='# Unicode\n\n{<αβ before {<repeat phrase ^evidence>} repeat phrase after ^claim>}';
 const d=render(source);expect(d.passages).toHaveLength(2);const [parent,child]=d.passages;
 expect(parent.role).toBe('proposal');expect(child.role).toBe('evidence');expect(child.parent).toBe(parent.id);
 expect(Buffer.from(d.source).subarray(child.startByte,child.endByte).toString()).toBe(child.source);
 expect(child.source).toBe('{<repeat phrase ^evidence>}');
 expect(await textContent(d.html)).toContain('αβ before');
 expect((await textContent(d.html)).match(/repeat phrase/g)).toHaveLength(2);
 expect(parent.tags.map((x:any)=>x.name)).toEqual(['claim']);expect(parent.scope.some((x:any)=>x.name==='evidence'&&x.source===child.sequenceId)).toBe(true);
});

test('T02-modifiers-duplicates-and-open-vocabulary',()=>{
 const d=render('{<Text ^unknown[0.6](nested) ^unknown[0.6](nested)>}');const p=d.passages[0];
 expect(p.role).toBe('annotation');expect(p.tags).toHaveLength(2);expect(p.tags[0].tree.children[0].name).toBe('nested');expect(p.tags[0].modifier.value).toBe('0.6');expect(p.source).toContain('^unknown[0.6]');
});

test('T03-code-and-literal-html-stay-inert',async()=>{
 const d=render('# Safety\n\n<script>alert(1)</script>\n\n```rn\n{<example ^claim>}\n```\n\n{<A **strong** claim with *emphasis*. ^claim>}');
 expect(d.html).not.toContain('<script>');expect(d.html).toContain('&lt;script&gt;');expect(d.html).toContain('<strong>strong</strong>');expect(d.html).toContain('<em>emphasis</em>');expect(d.passages).toHaveLength(1);
 expect(await textContent(d.html)).toContain('{<example ^claim>}');
});

test('T04-urls-and-local-links',()=>{
 for(const h of ['javascript:alert(1)','data:text/html,test','file:///etc/passwd','//evil.invalid','../outside.rn','missing.rn','https://name:secret@example.com'])expect(safeHref(h,'a.rn',known)).toBeNull();
 expect(safeHref('b.rn#topic','a.rn',known)).toBe('b.rn.html#section-topic');expect(safeHref('https://example.com/p','a.rn',known)).toBe('https://example.com/p');
 const h=markdown('[unsafe](javascript:alert%281%29) and [missing](missing.rn)','a.rn',known);expect(h).not.toContain('href="javascript');expect(h).toContain('link unavailable');
});

test('T05-source-context-and-unannotated-prose',async()=>{
 const d=render('# Test\n\nUntagged introduction.\n\n{<Proposal ^claim>}\n\nUntagged important qualifier.\n\n{<Observation ^evidence>}\n\n## Next\n\nClosing words.');
 expect(await textContent(d.html)).toContain('Untagged important qualifier.');expect(d.headings.map((h:any)=>h.id)).toEqual(['section-test','section-next']);expect(d.revision).toBe(digest(d.source));
});

test('T06-filter-keeps-nested-qualifications-and-selection',()=>{
 const d=render('{<Outer {<Assumption ^assumption>} Tail ^unknown>}\n\n{<Evidence ^evidence>}\n\n{<Suggestion ^claim>}');
 const projection=projectPassages(d,config,'thesis');expect(projection.visible).toContain(d.passages[0].id);expect(projection.visible).toContain(d.passages[1].id);expect(projection.hidden).toBe(1);
 const chosen=d.passages.find((p:any)=>p.role==='evidence');expect(projectPassages(d,config,'thesis',chosen.id).hidden).toBe(0);
 expect(projectPassages(d,config,'read').hidden).toBe(0);expect(projectPassages(d,config,'thesis',null,true).hidden).toBe(0);
});

test('T07-no-fabricated-thesis-and-empty-relations',()=>{
 const d=render('# Observation\n\n{<An observation. ^evidence>}');expect(projectPassages(d,config,'thesis').visible).toHaveLength(0);expect(d.links).toHaveLength(0);expect(d.passages.some((p:any)=>p.role==='proposal')).toBe(false);
});

test('T08-hue-grammar-rejects-partial-and-ambiguous-input',()=>{
 expect(config.hues.map((h:any)=>h.id)).toEqual(['read','thesis','connections','evidence']);
 const invalid=[hueSource.replace('@chromatic 0.1','@chromatic 1.0'),hueSource+'junk',hueSource.replace('focus: all;','focus: proposal;'),hueSource.replace('focus: proposal, decision, purpose;','focus: missing;'),hueSource.replace('label: "Read";','label: "Read"; label: "Again";'),hueSource.replace('@fallback annotation','@nonsense annotation'),hueSource.replace('chromatic.css','https://evil.invalid/a.css'),hueSource+' @hue read {label: "Duplicate";}'];
 for(const s of invalid)expect(()=>parseHue(s)).toThrow();
});

test('T09-malformed-renown-rejects',()=>{expect(()=>render('{<unclosed')).toThrow();});

test('T10-thesis-never-hides-protected-roles',()=>{
 for(const tag of config.preserve){const d=render(`{<Caution ^${tag}>}`);expect(projectPassages(d,config,'thesis').hidden).toBe(0);}
});

test('T11-repeated-headings-and-authored-anchors',()=>{
 const d=render('# Intro\n\n## Topic\n\nText\n\n## Topic\n\n[here](#topic)');expect(d.headings.map((h:any)=>h.id)).toEqual(['section-intro','section-topic','section-topic-2']);expect(d.html).toContain('href="#section-topic"');
});

test('T12-all-corpus-editions-match-their-downloads',()=>{
 const manifest=JSON.parse(readFileSync(new URL('./dist/manifest.json',import.meta.url),'utf8'));
 expect(manifest.documents.length).toBeGreaterThanOrEqual(12);
 for(const d of manifest.documents){const source=readFileSync(new URL(`./dist/source/${encodeURIComponent(d.id)}`,import.meta.url),'utf8');expect(digest(source)).toBe(d.revision);const html=readFileSync(new URL(`./dist/${encodeURIComponent(d.id)}.html`,import.meta.url),'utf8');expect(html).toContain('id="document"');expect(html).toContain('Skip to document');}
});

test('T13-critical-contrast-pairs',()=>{
 const css=readFileSync(new URL('./chromatic.css',import.meta.url),'utf8');const token=(n:string)=>css.match(new RegExp(`--${n}:(#[a-f0-9]{6})`))![1];
 const lum=(hex:string)=>{const c=hex.slice(1).match(/../g)!.map(h=>parseInt(h,16)/255).map(c=>c<=.04045?c/12.92:((c+.055)/1.055)**2.4);return c[0]*.2126+c[1]*.7152+c[2]*.0722;};
 const contrast=(a:string,b:string)=>{const [light,dark]=[lum(a),lum(b)].sort((a,b)=>b-a);return(light+.05)/(dark+.05);};
 for(const role of ['ink','muted','accent','proposal','assumption','evidence','constraint','caution'])for(const bg of ['paper','canvas','accent-soft'])expect(contrast(token(role),token(bg))).toBeGreaterThanOrEqual(4.5);
});
