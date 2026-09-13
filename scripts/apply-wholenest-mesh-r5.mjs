#!/usr/bin/env node
import {constants,openSync,closeSync,readFileSync,readSync,writeSync,ftruncateSync,fsyncSync,fstatSync,lstatSync,realpathSync,mkdtempSync,mkdirSync,writeFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {dirname,join,resolve,relative,isAbsolute} from 'node:path';
import {tmpdir} from 'node:os';
import {fileURLToPath} from 'node:url';

/** {<This human-invoked helper applies four exact reviewed browser-source files after validating every precondition. Default execution is read-only. It preserves originals in an OS-temporary backup and issues no protected approval, build, native acceptance, signing or activation. ^contract ^wholenest-apply ^exact-scope ^verification-boundary>} */
const entries=[
  {
    "path": "products/nested/packages/browser-shell/client/src/MeshBrowser.tsx",
    "source": ".worktrees/protected-wholenest-sovereign-mesh-20260911-r5/fleet/type-change-candidates/staging/sovereign-mesh/consumers/wholenest/products/nested/packages/browser-shell/client/src/MeshBrowser.tsx",
    "before": "21f3fcf48591f1f8390cc417eaa27b1409b0aeeb3d175add7ff63cc5cb603623",
    "after": "08f40cf4b1f76284a73636ba191699afd78985548761d7aef103040724748ce1"
  },
  {
    "path": "products/nested/packages/browser-shell/package.json",
    "source": ".worktrees/protected-wholenest-sovereign-mesh-20260911-r5/fleet/type-change-candidates/staging/sovereign-mesh/consumers/wholenest/products/nested/packages/browser-shell/package.json",
    "before": "9413a5d6aaa0539731d47e2737a3019a13d4b642b8db7ca667288f47857fea20",
    "after": "fa2184ce45e2fdeea6068ea94d219d1579a9d67ab2dd5f6bf2ab18946e52726b"
  },
  {
    "path": "package-lock.json",
    "source": ".worktrees/protected-wholenest-sovereign-mesh-20260911-r5/fleet/type-change-candidates/staging/sovereign-mesh/consumers/wholenest/package-lock.json",
    "before": "0cb023e0c97061e1514e98334f4ce4a17a750bcff8473d222e072ea8c409dbd6",
    "after": "38f2c56e27dc8f7b78070af444a994de1045265298a1c1130af4275102716353"
  },
  {
    "path": "tests/gecko-browser-boundary.test.mjs",
    "source": ".worktrees/protected-wholenest-sovereign-mesh-20260911-r5/fleet/type-change-candidates/staging/sovereign-mesh/consumers/wholenest/tests/gecko-browser-boundary.test.mjs",
    "before": "7d57748c2f5a6afa66a7c22acec6edc52878ea2426d9a5d8f13959a6b975ad7d",
    "after": "0af2d984ec45953da774999d5eb53c37c8d2398e7472e1990b423caf55174e67"
  }
];

const root=realpathSync(resolve(dirname(fileURLToPath(import.meta.url)),'..')),consumer='/Users/atlantic-01/dev/wholenest',sha=b=>createHash('sha256').update(b).digest('hex');
const args=process.argv.slice(2);if(args.length>1||args.some(a=>a!=='--apply'))throw new Error('Usage: node apply-wholenest-mesh-r5.mjs [--apply]');
function contained(base,path){const target=resolve(base,path),within=relative(base,target);if(isAbsolute(within)||within==='..'||within.startsWith('../'))throw new Error('Path escape');let cursor=base;for(const part of within.split('/')){cursor=join(cursor,part);if(lstatSync(cursor).isSymbolicLink())throw new Error('Symlink rejected: '+cursor);}if(!lstatSync(target).isFile())throw new Error('Expected regular file: '+target);return target;}
function readOpened(fd){const size=fstatSync(fd).size,bytes=Buffer.alloc(size);let offset=0;while(offset<size){const n=readSync(fd,bytes,offset,size-offset,offset);if(!n)throw new Error('File changed while reading');offset+=n;}return bytes;}
function writeOpened(fd,bytes){let offset=0;while(offset<bytes.length){const n=writeSync(fd,bytes,offset,bytes.length-offset,offset);if(!n)throw new Error('Write did not advance');offset+=n;}ftruncateSync(fd,bytes.length);fsyncSync(fd);}
if(realpathSync(consumer)!==consumer)throw new Error('Consumer root changed');
const prepared=entries.map(entry=>{const source=contained(root,entry.source),target=contained(consumer,entry.path),bytes=readFileSync(source),current=readFileSync(target);if(sha(bytes)!==entry.after)throw new Error('Frozen source changed: '+entry.path);const digest=sha(current);if(digest!==entry.before&&digest!==entry.after)throw new Error('Installed source changed: '+entry.path);return {...entry,target,bytes,needed:digest!==entry.after};});
const changes=prepared.filter(e=>e.needed);
if(!args.includes('--apply')){console.log(JSON.stringify({status:changes.length?'ready':'already-applied',candidate:'wholenest-sovereign-mesh-20260911-r5',writes:0,files:prepared.map(({path,before,after,needed})=>({path,before,after,needed}))},null,2));process.exit(0);}
if(!changes.length){console.log('All four reviewed files are already applied.');process.exit(0);}
const opened=[];let backup;
try{
  for(const entry of changes){const fd=openSync(entry.target,constants.O_RDWR|constants.O_NOFOLLOW);const item={...entry,fd};opened.push(item);const stat=fstatSync(fd),named=lstatSync(entry.target);if(stat.dev!==named.dev||stat.ino!==named.ino||stat.nlink!==1||sha(readOpened(fd))!==entry.before)throw new Error('Target changed before application: '+entry.path);item.original=readOpened(fd);item.stat=stat;}
  backup=mkdtempSync(join(tmpdir(),'wholenest-mesh-r5-backup-'));
  for(const entry of opened){const path=join(backup,entry.path);mkdirSync(dirname(path),{recursive:true});writeFileSync(path,entry.original,{flag:'wx',mode:0o600});}
  for(const entry of opened){const named=lstatSync(entry.target);if(named.dev!==entry.stat.dev||named.ino!==entry.stat.ino||sha(readOpened(entry.fd))!==entry.before)throw new Error('Concurrent target change: '+entry.path);writeOpened(entry.fd,entry.bytes);if(sha(readFileSync(entry.target))!==entry.after)throw new Error('Write verification failed: '+entry.path);}
  console.log(JSON.stringify({status:'applied',files:changes.map(({path,after})=>({path,sha256:after})),backup,built:false,activated:false},null,2));
}catch(error){if(backup)process.stderr.write('Original files are preserved at '+backup+'. Some files may have been applied before the failure.\n');throw error;}finally{for(const entry of opened)closeSync(entry.fd);}
