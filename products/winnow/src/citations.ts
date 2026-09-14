import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { fail, hash, type RecordOf } from "./model";
import { productRoot } from "./stack";

export const STYLES = { apa: "apa.csl", mla: "modern-language-association.csl", chicago: "chicago-author-date.csl" } as const;
export type Style = keyof typeof STYLES;
export function csl(version: RecordOf<"version">): Record<string, unknown> {
  const m = version.payload.metadata;
  const authors = m.authors.map(name => {
    if (!name.includes(",")) return { literal: name };
    const [family, ...given] = name.split(",");
    return { family: family!.trim(), given: given.join(",").trim() };
  });
  const date = m.date.match(/^(\d{4})(?:[-/](\d{1,2}))?(?:[-/](\d{1,2}))?/);
  const issued = date ? { "date-parts": [date.slice(1).filter(Boolean).map(Number)] } : undefined;
  const type = ["article-journal","book","chapter","report","webpage","legislation","dataset"].includes(m.type) ? m.type :
    version.payload.format === "html" ? "webpage" : version.payload.format === "xml" ? "legislation" : "document";
  return { id: version.id, type, title: m.title, ...(authors.length ? { author: authors } : {}),
    ...(issued ? { issued } : {}), ...(m.publisher ? { publisher: m.publisher } : {}),
    ...(m.container ? { "container-title": m.container } : {}), ...(m.url ? { URL: m.url } : {}),
    ...(m.doi ? { DOI: m.doi } : {}), ...(m.volume ? { volume: m.volume } : {}),
    ...(m.issue ? { issue: m.issue } : {}), ...(m.pages ? { page: m.pages } : {}) };
}
export function bibliography(versions: RecordOf<"version">[], style: Style = "apa") {
  if (!(style in STYLES)) return fail("STYLE", "Choose APA, MLA, or Chicago.");
  const items = versions.map(csl);
  const warnings = versions.flatMap(v => {
    const m = v.payload.metadata, missing = [!m.authors.length && "author", !m.date && "publication date"].filter(Boolean);
    return missing.length ? [m.title + ": missing " + missing.join(" and ") + "."] : [];
  });
  if (!items.length) return { style, text: "", items, warnings };
  const manifest = JSON.parse(readFileSync(join(productRoot, "styles/manifest.json"), "utf8")) as Array<{file:string;sha256:string}>;
  const stylePath = join(productRoot, "styles", STYLES[style]);
  if (hash(readFileSync(stylePath)) !== manifest.find(m=>m.file===STYLES[style])?.sha256)
    return fail("INTEGRITY", "The citation style differs from its recorded source.");
  const temporary = mkdtempSync(join(tmpdir(), "winnow-citations-"));
  try {
    const file = join(temporary, "references.json");
    writeFileSync(file, JSON.stringify(items), { mode: 0o600 });
    const run = spawnSync(process.env.WINNOW_PANDOC || "pandoc",
      ["--from=markdown", "--to=plain", "--citeproc", "--bibliography", file, "--csl", stylePath, "--wrap=none"],
      { input: "---\nnocite: '@*'\n---\n", encoding: "utf8", timeout: 15000, maxBuffer: 4 * 1024 * 1024 });
    if (run.status !== 0) return fail("CITATION_ENGINE", "Pandoc is required for CSL bibliography formatting.", 503);
    return { style, text: run.stdout.trim(), items, warnings };
  } finally { rmSync(temporary, { recursive: true, force: true }); }
}
function bibText(value: string): string { return value.replace(/\\/g,"\\textbackslash{}").replace(/[{}%&#_]/g, m => "\\"+m).replace(/[\r\n]+/g," "); }
export function bibtex(versions: RecordOf<"version">[]): string {
  return versions.map(v => {
    const m=v.payload.metadata;
    const pairs: Array<[string,string]> = [["title",m.title],["author",m.authors.map(a=>a.includes(",")?bibText(a):"{"+bibText(a)+"}").join(" and ")],
      ["year",m.date.match(/^\d{4}/)?.[0] || ""],["publisher",m.publisher],["journal",m.container],
      ["doi",m.doi],["url",m.url],["volume",m.volume],["number",m.issue],["pages",m.pages]];
    return "@"+(m.type==="article-journal"?"article":m.type==="book"?"book":"misc")+"{winnow_"+v.id.replaceAll("-","").slice(0,12)+",\n"+
      pairs.filter(([,s])=>s).map(([k,s])=>"  "+k+" = {"+(k==="author"?s:bibText(s))+"}").join(",\n")+"\n}";
  }).join("\n\n")+"\n";
}
export function ris(versions: RecordOf<"version">[]): string {
  const clean=(s:string)=>s.replace(/[\r\n]+/g," ");
  return versions.map(v=>{
    const m=v.payload.metadata;
    return ["TY  - "+(m.type==="article-journal"?"JOUR":m.type==="book"?"BOOK":"GEN"),"ID  - "+v.id,"TI  - "+clean(m.title),
      ...m.authors.map(a=>"AU  - "+clean(a)),...(m.date?["PY  - "+clean(m.date)]:[]),
      ...(m.doi?["DO  - "+clean(m.doi)]:[]),...(m.url?["UR  - "+clean(m.url)]:[]),"ER  - "].join("\n");
  }).join("\n\n")+"\n";
}
