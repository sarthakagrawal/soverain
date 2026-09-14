import {spawn} from 'node:child_process';
import {mkdirSync,writeFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {join} from 'node:path';
import {encode} from './product/src/renown.ts';
const candidate=process.env.ATLAS_CHECKOUT??process.env.SOVERAIN2_ROOT!;
const groups:Record<string,string[]>={
  'typescript-build':['bunx','tsc','-b','--force'],
  'build-health':['bun','test','conformance/build-health.test.ts'],
  'fleet-protected':['bun','test','fleet/test/protected.test.ts','fleet/test/protected-change.test.ts'],
  'fleet-stack':['bun','test','fleet/test'],
  'trellis':['bun','test','packages/trellis-core/test','packages/renown-index/test/document-input.test.ts'],
  'atlas':['bun','test','products/security-atlas/test'],
  'atlas-types':['bunx','tsc','-p','products/security-atlas'],
  'native-crypto':['cargo','test','--offline','--manifest-path','products/security-atlas/src-tauri/Cargo.toml','--lib'],
  'native-flow':['cargo','test','--offline','--manifest-path','products/security-atlas/src-tauri/Cargo.toml','--lib','integration_tests','--','--ignored','--test-threads=1'],
  'renown-targeted':['bun','test','packages/renown-core/test','packages/renown-index/test','packages/renown-algebra/test','packages/renown-profiles-code/test','packages/renown-identity/test','packages/renown-lsp/test','packages/renown-mcp/test','products/renown-vscode/test','conformance/renown','conformance/renown-index','conformance/renown-profiles','conformance/renown-identity','conformance/renown-mcp','conformance/renown-e2e'],
};
const selected=process.argv.slice(2);for(const id of selected){
  if(!groups[id])throw new Error('Unknown qualification check.');const argv=groups[id]!,started=Date.now();
  if(id==='trellis')mkdirSync(join(candidate,'fleet/.local/trellis'),{recursive:true});
  const result=await new Promise<{code:number|null;output:string;timedOut:boolean}>(resolve=>{let output='',timedOut=false;const child=spawn(argv[0]!,argv.slice(1),{cwd:candidate,env:{...process.env,SOVERAIN2_ROOT:candidate},stdio:['ignore','pipe','pipe']});const timer=setTimeout(()=>{timedOut=true;child.kill('SIGTERM');},300000);child.stdout.on('data',b=>output+=b);child.stderr.on('data',b=>output+=b);child.on('exit',code=>{clearTimeout(timer);resolve({code,output,timedOut});});child.on('error',error=>{clearTimeout(timer);resolve({code:null,output:String(error),timedOut});});});
  const record={id,candidate,argv,status:result.code===0&&!result.timedOut?'pass':'fail',exitCode:result.code,timedOut:result.timedOut,elapsedMs:Date.now()-started,observedAt:new Date().toISOString(),outputDigest:createHash('sha256').update(result.output).digest('hex'),outputTail:result.output.slice(-9000)};
  const dir=join(import.meta.dir,'verification',candidate.split('/').at(-1)!);mkdirSync(dir,{recursive:true});writeFileSync(join(dir,id+'.rn'),encode(record,'qualification'));
  console.log(JSON.stringify({id,status:record.status,elapsedMs:record.elapsedMs}));
  if(record.status==='fail')console.log(result.output.slice(-5000));
}
