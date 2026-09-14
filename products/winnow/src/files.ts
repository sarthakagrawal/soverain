import { lstatSync, readFileSync, readdirSync, realpathSync, statSync } from "node:fs";
import { basename, join, relative } from "node:path";
import { hark, harkRun, inside } from "./stack";
import { fail } from "./model";

export function grantedDirectory(path: string, roots: string[]) {
  const root = realpathSync(path);
  if (!roots.some(r => inside(realpathSync(r),root))) return fail("GRANT", "This directory is outside the read roots selected when Winnow started.");
  if (lstatSync(path).isSymbolicLink() || !statSync(root).isDirectory()) return fail("PATH", "Select an ordinary directory.");
  const found: string[] = [];
  function walk(dir: string) {
    for (const entry of readdirSync(dir,{withFileTypes:true})) {
      if (entry.name.startsWith(".") || ["node_modules","dist","build","target","vendor"].includes(entry.name) || entry.isSymbolicLink()) continue;
      const file=join(dir,entry.name);
      if (!inside(root,realpathSync(file))) fail("PATH","A source leaves the selected directory.");
      if (entry.isDirectory()) walk(file);
      else if (entry.isFile() && /\.rn$/i.test(entry.name)) {
        if (found.length >= 300) fail("TOO_LARGE","Import a smaller directory: at most 300 Renown files per import.");
        found.push(file);
      }
    }
  }
  walk(root);
  if(!found.length) fail("NO_SOURCES","No Renown files were found in this folder.");
  const audit: unknown[] = [];
  const options = { clock: {now:()=>new Date().toISOString()}, sink:{append:(record:unknown)=>audit.push(record)},
    principal:{principal:"local-reader",tool:"winnow"} };
  const template=hark.scope({noun:"source-reader",guidance:"Read only selected Renown files without changing originals.",
    operations:["fs.read"],resources:{op:"in",field:"resource",values:new Set(found.map(f=>relative(root,f)))}});
  const grounded=hark.ground(template,{root},new harkRun.LocalBroker(options),options);
  if (!grounded.ok) return fail("GRANT","Harkness could not ground the source read scope.");
  let total=0;
  const files=found.sort().map(path=>{
    if (!inside(root,realpathSync(path)) || lstatSync(path).isSymbolicLink()) fail("PATH","Source identity changed during import.");
    const decision=grounded.scope.allows({operation:"fs.read",resource:relative(root,path)});
    if (!decision.allowed) fail("GRANT","The source read scope rejected this file.");
    const bytes=readFileSync(path);total+=bytes.length;
    if (bytes.length>16*1024*1024 || total>64*1024*1024) fail("TOO_LARGE","The selected corpus exceeds the import limit.");
    return {path,name:basename(path),bytes};
  });
  return {files,audit,enforcement:grounded.scope.manifest.enforcement};
}
