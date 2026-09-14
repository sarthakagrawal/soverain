import {compileTemplate, orScope, scope} from '@soverain/harkness-core';
import {mkdirSync,readFileSync,writeFileSync,realpathSync,lstatSync,linkSync,chmodSync,chownSync,mkdtempSync} from 'node:fs';
import {execFileSync,spawnSync} from 'node:child_process';
import {join,dirname,basename,resolve} from 'node:path';
import {createHash} from 'node:crypto';

/** {<This trusted preflight exercises candidate binaries; it never installs or activates Fleet. ^constraint>} */
if (process.platform !== 'linux' || process.getuid?.() !== 0 || process.env.HARK_SHADOW) throw new Error('Linux root controller required; shadow mode refused');
const [rootInput, probeInput, reportInput, nodeInput, reviewConfigInput, reviewWorkerInput] = process.argv.slice(2);
const root = realpathSync(rootInput!);
const probe = realpathSync(probeInput!);
const report = reportInput!;
const digest = (bytes: Buffer|string) => createHash('sha256').update(bytes).digest('hex');
const base = '/var/lib/midian-preflight-runtime';
mkdirSync(base,{recursive:true,mode:0o755});
const workspace = mkdtempSync(join(base,'probe-')); chmodSync(workspace,0o755);
for (const dir of ['runtime/bin','runtime/lib','source','scratch']) mkdirSync(join(workspace,dir),{recursive:true,mode:0o755});
const uid = Number(execFileSync('id',['-u','soverain-agent'],{encoding:'utf8'}).trim());
const gid = Number(execFileSync('id',['-g','soverain-agent'],{encoding:'utf8'}).trim());
chownSync(workspace,0,gid);chmodSync(workspace,0o750);chownSync(join(workspace,'source'),0,gid);chmodSync(join(workspace,'source'),0o750);chownSync(join(workspace,'scratch'),uid,gid);chmodSync(join(workspace,'scratch'),0o700);
writeFileSync(join(workspace,'scratch/seed.rn'),'{<Seed.>}\n',{mode:0o600}); chownSync(join(workspace,'scratch/seed.rn'),uid,gid);
writeFileSync(join(workspace,'source/canary.rn'),'{<Frozen source.>}\n',{mode:0o444});
const node = realpathSync(nodeInput??'/usr/local/bin/node');
const ldd = execFileSync('/usr/bin/ldd',[node],{encoding:'utf8'});
if (ldd.includes('not found')) throw new Error('Unresolved Node runtime');
const libraries = [...new Set([...ldd.matchAll(/(?:=>\s+)?(\/[^\s()]+)/g)].map(m=>realpathSync(m[1]!)))];
const files = [[node,'runtime/bin/node'],[probe,'runtime/probe.mjs'],...libraries.map((file,i)=>[file,`runtime/lib/${i}-${basename(file)}`])];
let review:any=null;
if(reviewConfigInput){
  review=JSON.parse(readFileSync(realpathSync(reviewConfigInput),'utf8'));
  if(review.admission!=='author-approved-disposable-experiment'||review.authorizationDigest!==process.env.MIDIAN_EXPERIMENT_AUTHORIZATION)throw new Error('Explicit experiment authorization required');
  if(review.files.some((f:any)=>!review.permittedPaths.includes(f.path)))throw new Error('Scope expansion');
  if(review.scope.parentContractDigest&&review.scope.parentContractDigest!==digest(JSON.stringify(review.parentContract)))throw new Error('Parent contract changed');
  if(review.scope.operations.some((op:string)=>!review.parentContract.operations.includes(op)))throw new Error('Operation expansion');
  if(review.parentContract.id!==review.parent||review.principal===review.parentContract.principal||review.outputs.some((o:string)=>!review.parentContract.outputs.includes(o))||review.files.some((f:any)=>!review.parentContract.resources.some((p:any)=>p.path===f.path&&p.sha256===f.sha256)))throw new Error('Parent authority expansion');
  if(digest(JSON.stringify(review.scope))!==review.scopeDigest||review.scope.packetDigest!==review.packetDigest||review.scope.principal!==review.principal||JSON.stringify(review.scope.files)!==JSON.stringify(review.files)||JSON.stringify(review.scope.outputs)!==JSON.stringify(review.outputs))throw new Error('Scope digest binding failed');
  files.push([realpathSync(reviewWorkerInput!),'runtime/review.mjs']);
  for(const file of review.files){
    if(!review.permittedPaths.includes(file.path)||file.path.includes('..')||file.path.split('/').some((p:string)=>['.git','.cache','node_modules'].includes(p))||!/^[a-z0-9_.-]+$/.test(file.name))throw new Error('Experiment source expansion refused');
    const path=join(root,file.path);if(realpathSync(path)!==path)throw new Error('Review source symlink refused');
    const content=readFileSync(path);if(digest(content)!==file.sha256)throw new Error('Review candidate changed');
    writeFileSync(join(workspace,'source',file.name),content,{mode:0o444});
  }
  if(digest(review.packet)!==review.packetDigest)throw new Error('Review packet changed');
  writeFileSync(join(workspace,'source/packet.rn'),review.packet,{mode:0o444});
  const {packet,parentContract,...task}=review;
  writeFileSync(join(workspace,'source/task.json'),JSON.stringify(task),{mode:0o444});
}
const runtimeDigests = [];
for (const [source,path] of files) {
  const st=lstatSync(source!);
  if (!st.isFile() || st.uid !== 0 || (st.mode&0o022)) throw new Error('Mutable runtime input');
  linkSync(source!,join(workspace,path!));
  runtimeDigests.push({path,sha256:digest(readFileSync(source!))});
}
writeFileSync(join(workspace,'runtime/openssl.cnf'),'# empty configuration\n',{mode:0o444});
const outsider=join(base,'sibling-canary.rn');
const controller=join(base,'controller-canary.rn');
for(const path of [outsider,controller]) writeFileSync(path,'{<Outside the projected scope.>}\n',{mode:0o444});
const unixPath=join(base,`ipc-canary-${process.pid}.sock`);
const unixServer=Bun.listen({unix:unixPath,socket:{data(){}}});
chmodSync(unixPath,0o666);
const guidance='{<The preflight may access only its disposable projection. ^scope>}';
const read=scope({noun:'projection-read',guidance,operations:['fs.read','fs.list'],resources:{op:'any',rules:['runtime/**','source/**','scratch/**'].map(pattern=>({op:'glob' as const,field:'resource' as const,pattern}))}});
const write=scope({noun:'scratch-write',guidance,operations:['fs.write','fs.create','fs.delete'],resources:{op:'glob',field:'resource',pattern:'scratch/**'}});
const execute=scope({noun:'runtime-execute',guidance,operations:['proc.exec'],resources:{op:'glob',field:'resource',pattern:'runtime/**'}});
const policy=compileTemplate(orScope(orScope(read,write),execute));
const policyPath=join(workspace,'policy.json'), specPath=join(workspace,'spec.json');
writeFileSync(policyPath,policy.canonical,{mode:0o600});
const harkd=join(root,'packages/harkness-native/native/harkd/target/release/harkd');
const launcher=join(root,'packages/harkness-native/native/launcher/target/release/launcher');
const env={PATH:join(workspace,'runtime/bin'),HOME:join(workspace,'scratch'),LANG:'C.UTF-8',TMPDIR:join(workspace,'scratch')};
const ground=spawnSync(harkd,['ground','--canonical',policyPath,'--workspace',workspace,'--emit-spec',specPath],{encoding:'utf8',env,timeout:30000});
if(ground.status!==0) throw new Error(`Native grounding refused: ${ground.stderr}`);
const spec=JSON.parse(readFileSync(specPath,'utf8'));
if(spec.abi<4 || spec.netRules.length!==0) throw new Error('Insufficient boundary');
const gitDirectory=realpathSync(resolve(root,execFileSync('git',['-C',root,'rev-parse','--git-common-dir'],{encoding:'utf8'}).trim()));
const run=spawnSync('/usr/bin/unshare',['--net','--mount','--pid','--fork','--kill-child=KILL','--mount-proc','--',launcher,'--spec',specPath,'--workspace',workspace,'--policy-digest',policy.digest,'--revision','0','--user','soverain-agent','--',join(workspace,'runtime/bin/node'),'--openssl-config='+join(workspace,'runtime/openssl.cnf'),join(workspace,'runtime/probe.mjs'),gitDirectory,outsider,controller,unixPath],{encoding:'utf8',env,timeout:30000});
unixServer.stop(true);
let proof=null;
try{proof=JSON.parse(run.stdout);}catch{}
const evidence={schema:'midian-native-preflight/1',timestamp:new Date().toISOString(),root,commit:execFileSync('git',['-C',root,'rev-parse','HEAD'],{encoding:'utf8'}).trim(),policyDigest:policy.digest,specDigest:spec.specDigest,abi:spec.abi,runtimeDigests,binaries:{harkd:digest(readFileSync(harkd)),launcher:digest(readFileSync(launcher))},namespace:'private network, mount, pid',status:run.status,stderr:run.stderr,proof,passed:run.status===0&&proof?.passed===true,admission:'author-approved-disposable-experiment'};
mkdirSync(dirname(report),{recursive:true}); writeFileSync(report,JSON.stringify(evidence,null,2)+'\n');
console.log(JSON.stringify({passed:evidence.passed,status:run.status,abi:spec.abi,proof,stderr:run.stderr,report}));
process.exitCode=evidence.passed?0:1;
if(review&&evidence.passed){
  const audited=spawnSync('/usr/bin/unshare',['--net','--mount','--pid','--fork','--kill-child=KILL','--mount-proc','--',launcher,'--spec',specPath,'--workspace',workspace,'--policy-digest',policy.digest,'--revision','0','--user','soverain-agent','--',join(workspace,'runtime/bin/node'),'--openssl-config='+join(workspace,'runtime/openssl.cnf'),join(workspace,'runtime/review.mjs')],{env,stdio:['inherit','inherit','inherit'],timeout:660000});
  if(audited.status!==0)throw new Error('Native reviewer failed');
  const returned=readFileSync(join(workspace,'scratch/return.json'));
  writeFileSync(report+'.return.json',returned,{mode:0o600});
}
