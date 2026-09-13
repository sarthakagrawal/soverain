import { mkdtemp, mkdir, writeFile, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { resolve, join } from "node:path";
import { candidatePlugin, STAGED } from "./candidate-environment.ts";

/** {<Compile disposable Node artifacts from the same canonical source and staged public exports, then exercise their actual package exports. This is Node parity evidence for the candidate, not Fleet activation or external consumer verification. ^contract ^node-parity>} */
const directory = await mkdtemp(join(tmpdir(), "trust-node-candidate-"));
try {
  await writeFile(join(directory, "package.json"), '{"type":"module"}');
  for (const name of ["trust-core", "chromatic"]) {
    const packageRoot = join(directory, "node_modules/@soverain", name); await mkdir(join(packageRoot, "dist"), { recursive: true });
    await writeFile(join(packageRoot, "package.json"), await readFile(resolve(STAGED, `packages/${name}/package.json`)));
    const entry = join(directory, `${name}.ts`); await writeFile(entry, `export * from "@soverain/${name}";`);
    const result = await Bun.build({ entrypoints: [entry], outdir: join(packageRoot, "dist"), naming: "index.js", target: "node", packages: "bundle", external: ["bun:sqlite", "node:*"], plugins: [candidatePlugin] });
    if (!result.success) throw new AggregateError(result.logs, "Node candidate build failed");
  }
  const script = join(directory, "verify.mjs");
  await writeFile(script, `import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { writeFile, mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import * as trust from '@soverain/trust-core';
import * as chromatic from '@soverain/chromatic';
assert(Number(process.versions.node.split('.')[0]) >= 24);
assert.equal(typeof globalThis.Bun, 'undefined');
const identity = trust.createIdentity(), encryption = await trust.createEncryptionIdentity();
const resource = {houseId:identity.house,kind:'documents',id:'node-idea'};
const projected = trust.projectDocument('{<A portable idea {<hidden ^private>} ^evidence>}',resource,[{...trust.OWNER_DISCLOSURE,deniedTags:['private']}]);
assert(!JSON.stringify(projected).includes('hidden'));
const index = new trust.DisclosedRenownIndex('trust://local/library');
try {index.replace([projected]);assert.equal(index.select('^evidence').size,1);assert.equal(index.select('^private').size,0);} finally {index.close();}
const sealed = await trust.sealMessage(identity.house,encryption.publicKey,new TextEncoder().encode(projected.source));
assert.equal(new TextDecoder().decode(await trust.openMessage(identity.house,encryption,sealed)),projected.source);
assert.equal(chromatic.chromaticView(projected.passages,chromatic.parseHue(chromatic.DEFAULT_READING_HUE),'evidence').hue.id,'evidence');
const library = join(import.meta.dirname,'library'); await mkdir(library);await writeFile(join(library,'note.rn'),'#!renown/1.1\\n{<Local Node reading ^evidence>}\\n');
const key=randomBytes(32), state=new trust.EncryptedLocalState(join(import.meta.dirname,'state'),key);
const service=await trust.NativeMeshService.create({state,key,disks:async()=>[{id:'test',path:library,label:'Test',local:true,authorized:true}],hueSource:chromatic.DEFAULT_READING_HUE,openWillAdapter:trust.openMeshWillAdapter});
try {let result=await service.handle({method:'library'});for(let i=0;i<100&&result.scan.running;i++){await new Promise(resolve=>setTimeout(resolve,10));result=await service.handle({method:'library'});}assert.equal(result.library.total,1);const read=await service.handle({method:'resolve',address:result.library.items[0].address});assert(read.resource.source.includes('Local Node reading'));await service.handle({method:'settings',settings:{home:'trust://local/library',view:'files'}});}finally{await service.close();state.close();}
console.log(JSON.stringify({runtime:process.version,publicExports:true,canonicalQuery:true,disclosure:true,hpke:true,chromatic:true,nativeService:true}));
`);
  const runtime = Bun.spawn([process.env.TRUST_NODE ?? "node", script], { cwd: directory, stdout: "inherit", stderr: "inherit" });
  process.exitCode = await runtime.exited;
} finally { await rm(directory, { recursive: true, force: true }); }
