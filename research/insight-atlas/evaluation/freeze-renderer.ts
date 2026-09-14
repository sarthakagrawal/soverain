import {readFileSync,writeFileSync,mkdirSync,readdirSync,realpathSync,statSync,copyFileSync,constants} from 'node:fs';
import {resolve,relative,dirname,extname} from 'node:path';
import {execFileSync} from 'node:child_process';
import {atlasRoot,repositoryRoot,digest} from '../atlas.ts';
import {bankPath} from './build-bank.ts';

export function freezeRenderer(version:string){
  if(!/^v[1-9]\d*$/.test(version))throw new Error('renderer version must be v followed by a positive integer');
  const source=realpathSync(resolve(atlasRoot,'renderer'));
  const parent=resolve(repositoryRoot,'fleet/.local/insight-atlas/renderer-freezes');
  mkdirSync(parent,{recursive:true});
  const target=resolve(parent,version);
  mkdirSync(target);
  const assets=resolve(target,'site');
  mkdirSync(assets);
  const bank=JSON.parse(readFileSync(bankPath,'utf8'));
  const documentDigest=digest(readFileSync(resolve(atlasRoot,'insights.rn')));
  if(documentDigest!==bank.documentDigest)throw new Error('document no longer matches frozen question bank');
  const records:{path:string;digest:string;served:boolean}[]=[];
  function walk(dir:string){
    for(const name of readdirSync(dir).sort()){
      if(name.startsWith('.')||name==='node_modules')continue;
      const path=resolve(dir,name),actual=realpathSync(path);
      if(actual!==path||!actual.startsWith(source+'/'))throw new Error('renderer path escape');
      if(statSync(path).isDirectory()){walk(path);continue;}
      const rel=relative(source,path),bytes=readFileSync(path),served=['.html','.css','.js','.png','.svg','.woff2'].includes(extname(path));
      records.push({path:rel,digest:digest(bytes),served});
      const archived=resolve(target,'renderer-sources',rel);mkdirSync(dirname(archived),{recursive:true});copyFileSync(path,archived,constants.COPYFILE_EXCL);
      if(served){const destination=resolve(assets,rel);mkdirSync(dirname(destination),{recursive:true});copyFileSync(path,destination,constants.COPYFILE_EXCL);}
    }
  }
  walk(source);
  if(!records.some(r=>r.path==='index.html'&&r.served))throw new Error('renderer has no static index');
  const evaluationFiles=['atlas.ts','evaluation/build-bank.ts','evaluation/question-templates.rn','evaluation/evaluation-audit.rn','evaluation/transfer-cases.ts','evaluation/grader.ts','evaluation/reader-instructions.rn','evaluation/reader-perspectives.rn','evaluation/luna-runner.ts','evaluation/observation-scope.ts','evaluation/browser-observer.ts','evaluation/run-reading.ts','evaluation/run-navigation.ts','evaluation/navigation-tasks.rn','evaluation/record-reader.ts','evaluation/serve.ts','evaluation/invocation-check.ts','evaluation/scoreboard.ts','evaluation/freeze-renderer.ts'];
  evaluationFiles.push('evaluation/replay-check.ts','evaluation/subprocess-capture.ts','evaluation/response-schema.ts','evaluation/trial-integrity.rn','evaluation/dogfooding-principles.rn','evaluation/publish-results.ts','evaluation/verify-bank.ts');
  const evaluator=Object.fromEntries(evaluationFiles.map(path=>[path,digest(readFileSync(resolve(atlasRoot,path)))]));
  for(const file of evaluationFiles){const destination=resolve(target,'evaluator',file);mkdirSync(dirname(destination),{recursive:true});copyFileSync(resolve(atlasRoot,file),destination,constants.COPYFILE_EXCL);}
  copyFileSync(resolve(atlasRoot,'insights.rn'),resolve(target,'insights.rn'),constants.COPYFILE_EXCL);
  copyFileSync(bankPath,resolve(target,'question-bank.json'),constants.COPYFILE_EXCL);
  const receipt={version,documentDigest,fieldGraphDigest:bank.fieldGraphDigest,bankDigest:digest(JSON.stringify(bank)),rendererDigest:digest(JSON.stringify(records)),records,evaluator,cliVersion:execFileSync('codex',['--version'],{encoding:'utf8'}).trim(),bunVersion:Bun.version,model:'gpt-5.6-luna',reasoningEffort:'max',createdAt:new Date().toISOString(),assetRoot:assets};
  writeFileSync(resolve(target,'freeze.json'),JSON.stringify(receipt,null,2),{flag:'wx'});
  const out=resolve(atlasRoot,'evaluation/render-freezes');
  mkdirSync(out,{recursive:true});
  writeFileSync(resolve(out,version+'.rn'),[
    '#!renown/1.1',`# Renderer ${version} freeze`,
    `{<${documentDigest} ^document-digest>}`,
    `{<${receipt.bankDigest} ^bank-digest>}`,
    `{<${receipt.rendererDigest} ^renderer-digest>}`,
    `{<${receipt.cliVersion} ^runtime-version>}`,
    '{<The static serving directory is an exclusive versioned copy of the compiled assets. Every renderer source and asset is hashed, and the evaluator components are hashed in the private receipt and checked before dispatch. Every invocation separately binds its exact prompt, model arguments, observations and output. Later rendering changes require a new version directory. This is a workflow freeze, not an operating-system immutability claim. ^freeze-contract ^constraint ^limitation>}'
  ].join('\n')+'\n',{flag:'wx'});
  return receipt;
}

if(import.meta.main)process.stdout.write(JSON.stringify(freezeRenderer(process.argv[2]??'v1'))+'\n');
