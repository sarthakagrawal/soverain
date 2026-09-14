import ts from 'typescript';
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync, realpathSync, statSync } from 'node:fs';
import { resolve, relative, extname } from 'node:path';
import { createHash } from 'node:crypto';

const root = realpathSync(resolve(import.meta.dir, '../..'));
const out = resolve(root, 'research/insight-atlas');
if (!realpathSync(out).startsWith(root + '/')) throw new Error('outside repository');
const files = [...new Set(execFileSync('git', ['ls-files', '-co', '--exclude-standard', '-z'], {cwd:root, encoding:'utf8'}).split('\0').filter(Boolean))].sort();
const tracked = new Set(execFileSync('git', ['ls-files', '-z'], {cwd:root, encoding:'utf8'}).split('\0'));
const excluded = /^(research\/insight-atlas\/|_to_delete\/|\.claude\/|\.worktrees\/|node_modules\/|\.renown\/)/;
const escaped = (text:string) => text.replaceAll('{<', '\\{<').replaceAll('>}', '\\>}').replaceAll('^','\\^');
const field = (name:string,text:string) => `{<${escaped(text)} ^${name}>}`;
const sha = (bytes:Buffer) => createHash('sha256').update(bytes).digest('hex');
const source:string[] = ['#!renown/1.1', '# Repository source census', '', '{<This is a deterministic inventory of current tracked and nonignored files at the time of extraction. Inventory is not close reading. Domain review records identify files actually studied. Excluded: generated and ignored artifacts, cloned worktrees, deleted scratch material, and this atlas itself. Every readable in-scope file is hashed. TypeScript type, interface, enum and named class declarations are extracted with the TypeScript parser, including local declarations. Rust declaration headers are extracted lexically; JSON schema roots and definitions are enumerated. ^method ^coverage ^limitation>}',''];
const types:string[] = ['#!renown/1.1','# Type declaration census','', '{<Each record locates a TypeScript declaration, Rust declaration header or JSON schema node and preserves its exact source digest. TypeScript export visibility is syntactic; Rust visibility is labeled lexical and schema nodes remain distinct from language declarations. This is syntax inventory; it does not certify semantics or runtime enforcement. Names defined in old proposals remain in those proposals and are not merged into the implementation type count. ^method ^coverage ^limitation>}',''];
const counts:Record<string,number> = {};
let declarations=0, total=0;
for (const path of files) {
  if(excluded.test(path)) continue;
  if(!['.rn','.rnd','.md','.ts','.tsx','.rs','.json','.sh','.py','.js','.mjs','.c','.h','.swift','.html','.css','.toml'].includes(extname(path))) continue;
  const absolute = resolve(root,path);
  let actual:string;
  try { actual=realpathSync(absolute); } catch { continue; }
  if(!actual.startsWith(root+'/') || !statSync(actual).isFile()) continue;
  const bytes=readFileSync(actual), text=bytes.toString('utf8'), digest=sha(bytes);
  if(bytes.includes(0)) continue;
  const category = path.split('/')[0]!;
  counts[category]=(counts[category]??0)+1;
  total++;
  source.push(`{< ^source-record ${field('path',path)} ${field('digest',digest)} ${field('revision-state',tracked.has(path)?'tracked-working-tree':'untracked-working-tree')} ${field('line-count',String(text.split('\n').length))} ${field('coverage-state','inventoried')} >}`);
  if(path.endsWith('.rs')) {
    for(const match of text.matchAll(/^\s*(?:pub(?:\([^)]*\))?\s+)?(struct|enum|trait|type)\s+([A-Za-z_][A-Za-z_0-9]*)/gm)) {
      declarations++;
      const line=text.slice(0,match.index).split('\n').length;
      types.push(`{< ^type-record ${field('name',match[2]!)} ${field('kind','rust-'+match[1]!)} ${field('source',path+':'+line)} ${field('visibility','lexical-declaration')} ${field('digest',digest)} >}`);
    }
  }
  if(path.endsWith('.json')) {
    try {
      const data=JSON.parse(text);
      if(data && typeof data==='object' && ('$schema' in data || path.includes('/schemas/'))) {
        for(const name of ['$',...Object.keys(data.$defs??{}).map(n=>'$defs/'+n),...Object.keys(data.definitions??{}).map(n=>'definitions/'+n)]) {
          declarations++;
          types.push(`{< ^type-record ${field('name',name)} ${field('kind','json-schema')} ${field('source',path)} ${field('visibility','schema-node')} ${field('digest',digest)} >}`);
        }
      }
    } catch {}
  }
  if(!/\.(ts|tsx)$/.test(path) || path.endsWith('.d.ts')) continue;
  const ast=ts.createSourceFile(path,text,ts.ScriptTarget.Latest,true,path.endsWith('.tsx')?ts.ScriptKind.TSX:ts.ScriptKind.TS);
  const visit=(node:ts.Node) => {
    if(ts.isTypeAliasDeclaration(node)||ts.isInterfaceDeclaration(node)||ts.isEnumDeclaration(node)||(ts.isClassDeclaration(node)&&node.name)) {
      declarations++;
      const line=ast.getLineAndCharacterOfPosition(node.getStart(ast)).line+1;
      const end=ast.getLineAndCharacterOfPosition(node.end).line+1;
      const visibility=node.modifiers?.some(m=>m.kind===ts.SyntaxKind.ExportKeyword)?'exported-declaration':'local-declaration';
      const kind=ts.isTypeAliasDeclaration(node)?'type':ts.isInterfaceDeclaration(node)?'interface':ts.isEnumDeclaration(node)?'enum':'class';
      types.push(`{< ^type-record ${field('name',node.name!.text)} ${field('kind',kind)} ${field('source',path+':'+line+'-'+end)} ${field('visibility',visibility)} ${field('digest',digest)} >}`);
    }
    ts.forEachChild(node,visit);
  };
  visit(ast);
}
source.push('',`{<${total} files inventoried. ^file-count>}`);
types.push('',`{<${declarations} declarations and schema nodes extracted, combining TypeScript syntax trees, Rust lexical declaration headers and JSON schema roots/definitions. Rust lexical extraction is an inventory aid, not a full Rust parser. ^declaration-count ^method ^limitation>}`);
writeFileSync(resolve(out,'source-census.rn'),source.join('\n')+'\n');
writeFileSync(resolve(out,'type-census.rn'),types.join('\n')+'\n');
process.stdout.write(JSON.stringify({files:total,declarations,topCategories:Object.entries(counts).sort((a,b)=>b[1]-a[1]).slice(0,12)})+'\n');
