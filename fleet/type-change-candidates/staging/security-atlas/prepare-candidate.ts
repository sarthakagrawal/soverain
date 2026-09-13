import {readFileSync,writeFileSync,mkdirSync,readdirSync,lstatSync,realpathSync,chmodSync} from 'node:fs';
import {join,relative,dirname} from 'node:path';
import {spawnSync} from 'node:child_process';
import {createHash,randomUUID} from 'node:crypto';
import {canonicalCandidateDigest,prepareProtectedChange} from '../../../src/protected-change.ts';

const root=realpathSync(join(import.meta.dir,'../../../..'));
const stage=realpathSync(import.meta.dir), product=join(stage,'product'), dependency=join(root,'.worktrees/trellis-research');
const sha=(bytes:string|Buffer)=>createHash('sha256').update(bytes).digest('hex');
const git=(args:string[])=>{const p=spawnSync('git',args,{cwd:root,encoding:'utf8'});if(p.status!==0)throw new Error(p.stderr);return p.stdout.trim();};
const base=git(['rev-parse','HEAD']);const changeId=process.env.ATLAS_CHANGE_ID??'security-atlas-r1';
const target=join(root,'.worktrees/protected-'+changeId);
function write(path:string,bytes:string|Buffer){mkdirSync(dirname(path),{recursive:true});writeFileSync(path,bytes);}
function files(dir:string):string[]{return readdirSync(dir).flatMap(name=>{if(['node_modules','target','dist','out-tsc','.local','gen','android','ios'].includes(name)||name.endsWith('.tsbuildinfo'))return[];const file=join(dir,name);const stat=lstatSync(file);if(stat.isSymbolicLink())throw new Error('Source symlink is not admitted: '+file);return stat.isDirectory()?files(file):[file];});}
const sources=new Map<string,string>();
for(const path of files(product)){const name=relative(product,path);if(name.startsWith('src-tauri/icons/')&&!['32x32.png','128x128.png','128x128@2x.png'].includes(name.split('/').at(-1)!))continue;sources.set('products/security-atlas/'+name,relative(root,path));}
for(const path of files(join(dependency,'packages/trellis-core')))sources.set(relative(dependency,path),relative(root,path));
for(const name of ['packages/renown-index/src/index.ts','packages/renown-index/src/indexer.ts','packages/renown-index/test/document-input.test.ts','specs/contracts/trellis-toolchain.rn','research/trellis/workspace/focus.rn','research/trellis/viewer/studio/examples/focus.rn'])sources.set(name,relative(root,join(dependency,name)));
sources.set('specs/contracts/trellis-toolchain.rn',relative(root,join(stage,'stack/trellis-toolchain.rn')));
sources.set('packages/renown-index/src/indexer.ts',relative(root,join(stage,'stack/indexer.ts')));
const config=JSON.parse(readFileSync(join(root,'tsconfig.json'),'utf8'));
config.references.push({path:'./packages/trellis-core/tsconfig.build.json'});
write(join(stage,'stack/tsconfig.json'),JSON.stringify(config,null,2)+'\n');sources.set('tsconfig.json',relative(root,join(stage,'stack/tsconfig.json')));
const lock=join(stage,'lock-workspace');mkdirSync(lock,{recursive:true});
for(const name of ['package.json','bun.lock',...git(['ls-tree','-r','--name-only',base]).split('\n').filter(p=>/^(packages|products)\/[^/]+\/package.json$/.test(p)), 'conformance/package.json']){
  if(process.argv.includes('--lock-inputs-only')){const result=spawnSync('git',['show',base+':'+name],{cwd:root});if(result.status===0)write(join(lock,name),result.stdout);}
}
write(join(lock,'products/security-atlas/package.json'),readFileSync(join(product,'package.json')));
write(join(lock,'packages/trellis-core/package.json'),readFileSync(join(dependency,'packages/trellis-core/package.json')));
if(process.argv.includes('--lock-inputs-only')){console.log(JSON.stringify({status:'lock-inputs-ready',root:lock}));process.exit(0);}
write(join(stage,'stack/bun.lock'),readFileSync(join(lock,'bun.lock')));sources.set('bun.lock',relative(root,join(stage,'stack/bun.lock')));
sources.set('specs/contracts/security-atlas.rn',relative(root,join(product,'records/implementation.rn')));
const payloadPaths=[...sources].map(([path,source])=>{const bytes=readFileSync(join(root,source));const before=spawnSync('git',['cat-file','-e',base+':'+path],{cwd:root});return{path,operation:before.status===0?'modify':'add',mode:lstatSync(join(root,source)).mode&0o111?'100755':'100644',sha256:sha(bytes)};}).sort((a,b)=>a.path.localeCompare(b.path));
const prefix='fleet/protected-changes/'+changeId;
const manifest:any={schema:'protected-change-manifest@1',changeId,repository:{root:target,baseCommit:base},proposal:{path:'products/security-atlas/records/accepted-plan.rn',sha256:sha(readFileSync(join(product,'records/accepted-plan.rn')))},payloadPaths,controllerArtifacts:{manifest:prefix+'/manifest.json',audit:prefix+'/audit.json',evidence:prefix+'/evidence.json',approval:prefix+'/approval.json',approvalSignature:prefix+'/approval.json.sig'},implementerId:'/root',auditorId:process.env.ATLAS_AUDITOR??'/root/security_atlas_r4_review',requiredGateIds:['typescript-build','build-health','fleet-protected','fleet-stack','renown-targeted','impacted-consumers-linux'],guarantees:['EXACT-IDENTITY','PROVENANCE','REVISION-SAFETY','LOCAL-PATH-BOUNDARY','HUMAN-MODEL-PARITY','SOURCE-DIST-PARITY'],candidateDigest:'',nonce:randomUUID(),expiresAt:'2026-09-17T23:59:00.000Z',commitSubject:'Add local Security Atlas with encrypted Renown and Trellis'};
manifest.candidateDigest=canonicalCandidateDigest(manifest);
const manifestBytes=JSON.stringify(manifest,null,2)+'\n',manifestPath=join(stage,changeId+'-manifest.json');write(manifestPath,manifestBytes);
const input={schema:'protected-change-preparation@1',manifest:{path:relative(root,manifestPath),sha256:sha(manifestBytes)},sources:[...sources].map(([path,source])=>({path,source}))};
const inputPath=join(stage,changeId+'-preparation.json');write(inputPath,JSON.stringify(input,null,2)+'\n');
const result=prepareProtectedChange({root,changeId,inputPath:relative(root,inputPath),execute:process.argv.includes('--execute')});
console.log(JSON.stringify({status:result.status,candidateRoot:result.candidateRoot,candidateDigest:result.candidateDigest,payloadCount:result.payloadPaths.length,frozen:result.frozen},null,2));
