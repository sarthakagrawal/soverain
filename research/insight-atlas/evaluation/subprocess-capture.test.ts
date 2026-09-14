import {test,expect} from 'bun:test';
import {mkdirSync,writeFileSync,readFileSync,statSync} from 'node:fs';
import {resolve} from 'node:path';
import {randomUUID} from 'node:crypto';
import {captureProcess,captureViolations,verifyCaptureEvidence,type ProcessLauncher} from './subprocess-capture.ts';

const root=resolve(import.meta.dir,'../../../fleet/.local/insight-atlas/runtime-audit','v4-'+randomUUID());
mkdirSync(root,{recursive:true});
const fixture=resolve(root,'fixture.ts');
writeFileSync(fixture,`import {writeSync,readFileSync} from 'node:fs';
const mode=process.argv[2];
const complete=JSON.stringify({type:'item.completed',item:{type:'agent_message',text:'{"answers":{"unit":"A"},"text":"🌊"}'}})+'\\n'+JSON.stringify({type:'turn.completed'})+'\\n';
if(mode==='holder'){setTimeout(()=>{writeSync(1,'late descendant bytes\\n');process.exit(0);},650);}
else if(mode==='descendant'){const p=Bun.spawn({cmd:[process.execPath,import.meta.path,'holder'],stdin:'ignore',stdout:1,stderr:2});p.unref();writeSync(1,complete);process.exit(0);}
else if(mode==='utf8'){const bytes=Buffer.from(complete),cut=bytes.indexOf(Buffer.from('🌊'))+2;writeSync(1,bytes.subarray(0,cut));setTimeout(()=>{writeSync(1,bytes.subarray(cut));},30);}
else if(mode==='term-zero'||mode==='ignore-term'){process.on('SIGTERM',()=>{if(mode==='term-zero')process.exit(0);});writeSync(1,complete);writeSync(2,'ready\\n');setInterval(()=>{},1000);}
else if(mode==='invalid-utf8'){writeSync(1,Buffer.from([0xf0,0x9f]));}
else if(mode==='echo'){writeSync(1,readFileSync(0));}
else{writeSync(1,complete);writeSync(2,'diagnostic\\n');process.exit(mode==='nonzero'?7:0);}
`,{flag:'wx'});
const defaults={wallTimeoutMs:2000,termGraceMs:100,killGraceMs:100,pollMs:10,maxBytesPerStream:1_048_576};
async function capture(mode:string,extra:{launch?:ProcessLauncher;limits?:Partial<typeof defaults>;cmd?:string[];collision?:boolean;stdin?:Uint8Array}={}){
  const prefix=resolve(root,mode+'-'+randomUUID());
  if(extra.collision)writeFileSync(prefix+'.jsonl','preserved collision',{flag:'wx'});
  const result=await captureProcess({cmd:extra.cmd??[process.execPath,fixture,mode],cwd:root,prefix,stdin:extra.stdin??Buffer.from('input 🌊'),limits:{...defaults,...extra.limits}},extra.launch);
  writeFileSync(prefix+'.result.json',JSON.stringify({exitCode:result.exitCode,lifecycle:result.lifecycle},null,2),{flag:'wx'});
  return {...result,prefix};
}
test('raw snapshots preserve Unicode, stderr and an independently observed successful exit',async()=>{
  const run=await capture('utf8');
  expect(run.exitCode).toBe(0);expect(run.stdout).toContain('🌊');expect(run.stdout).not.toContain('�');
  expect(captureViolations(run.lifecycle,run.exitCode)).toEqual([]);
  expect(readFileSync(run.prefix+'.jsonl')).toEqual(run.stdoutBytes);
  verifyCaptureEvidence(run.lifecycle,run.stdoutBytes,run.stderrBytes,readFileSync(run.prefix+'.lifecycle.jsonl'));
  expect(statSync(run.prefix+'.jsonl').mode&0o222).toBe(0);
});
test('native typed-array stdin delivers exact bytes and EOF',async()=>{
  const input=Buffer.from('input 🌊\n'.repeat(25000)),run=await capture('echo',{stdin:input});
  expect(run.stdoutBytes).toEqual(input);expect(run.exitCode).toBe(0);
  expect(captureViolations(run.lifecycle,run.exitCode)).toEqual([]);
});
test('inherited live writers cannot delay exit or change the sealed snapshot',async()=>{
  const run=await capture('descendant');const snapshot=readFileSync(run.prefix+'.jsonl');
  expect(run.lifecycle.elapsedMs).toBeLessThan(600);expect(captureViolations(run.lifecycle,run.exitCode)).toEqual([]);
  await Bun.sleep(750);
  expect(readFileSync(run.prefix+'.stdout.live','utf8')).toContain('late descendant bytes');
  expect(readFileSync(run.prefix+'.jsonl')).toEqual(snapshot);
});
test('TERM followed by actual exit zero remains ineligible and preserves partial bytes',async()=>{
  const run=await capture('term-zero',{limits:{wallTimeoutMs:180}});
  expect(run.exitCode).toBe(0);expect(run.lifecycle.exit?.source).toMatch(/^bun\./);
  expect(run.lifecycle.interventions.some(i=>i.reason==='wall-timeout')).toBe(true);
  expect(run.stderr).toBe('ready\n');expect(run.stdout).toContain('turn.completed');
  expect(captureViolations(run.lifecycle,run.exitCode)).toContain('subprocess watchdog intervened');
});
test('ignored TERM escalates to KILL with actual signal evidence within the bound',async()=>{
  const run=await capture('ignore-term',{limits:{wallTimeoutMs:180}});
  expect(run.lifecycle.signals.map(s=>s.signal)).toEqual(['SIGTERM','SIGKILL']);
  expect(run.lifecycle.exit?.signal).not.toBeNull();expect(run.lifecycle.elapsedMs).toBeLessThan(900);
  expect(captureViolations(run.lifecycle,run.exitCode).length).toBeGreaterThan(0);
});
test('a lost exit promise is recovered from the native exit property',async()=>{
  const launch:ProcessLauncher=options=>{const p=Bun.spawn(options);return {pid:p.pid,exited:new Promise(()=>{}),get exitCode(){return p.exitCode;},get signalCode(){return p.signalCode;},kill:s=>p.kill(s),unref:()=>p.unref()};};
  const run=await capture('normal',{launch});
  expect(run.lifecycle.exit?.source).toBe('bun.exitCode');expect(run.exitCode).toBe(0);
  expect(captureViolations(run.lifecycle,run.exitCode)).toEqual([]);
});
test('missing exit promise and properties return bounded unknown exit rather than invented success',async()=>{
  const launch:ProcessLauncher=options=>{const p=Bun.spawn(options);return {pid:p.pid,exited:new Promise(()=>{}),get exitCode(){return null;},get signalCode(){return null;},kill:s=>p.kill(s),unref:()=>p.unref()};};
  const run=await capture('normal',{launch,limits:{wallTimeoutMs:100}});
  expect(run.exitCode).toBeNull();expect(run.lifecycle.exit).toBeNull();expect(run.lifecycle.elapsedMs).toBeLessThan(700);
  expect(run.stdout).toContain('turn.completed');expect(captureViolations(run.lifecycle,run.exitCode).length).toBeGreaterThan(0);
});
test('spawn failure is distinct from a real nonzero exit',async()=>{
  const missing=await capture('missing',{cmd:[resolve(root,'missing-executable')]});
  expect(missing.lifecycle.spawnError).toContain('ENOENT');expect(missing.lifecycle.exit).toBeNull();expect(missing.exitCode).toBeNull();
  const nonzero=await capture('nonzero');expect(nonzero.lifecycle.exit?.code).toBe(7);expect(nonzero.lifecycle.spawnError).toBeNull();
  expect(captureViolations(nonzero.lifecycle,nonzero.exitCode).length).toBeGreaterThan(0);
});
test('snapshot collisions and invalid UTF-8 fail closed without replacing evidence',async()=>{
  const collision=await capture('normal',{collision:true});
  expect(collision.lifecycle.ioErrors.length).toBeGreaterThan(0);expect(readFileSync(collision.prefix+'.jsonl','utf8')).toBe('preserved collision');
  expect(captureViolations(collision.lifecycle,collision.exitCode).length).toBeGreaterThan(0);
  const invalid=await capture('invalid-utf8');expect(readFileSync(invalid.prefix+'.jsonl')).toEqual(Buffer.from([0xf0,0x9f]));
  expect(invalid.lifecycle.ioErrors.some(e=>e.startsWith('stdout UTF-8'))).toBe(true);
});
test('a bounded snapshot cannot score a stream beyond its byte limit',async()=>{
  const run=await capture('normal',{limits:{maxBytesPerStream:20}});
  expect(run.lifecycle.snapshots.stdout?.truncated).toBe(true);expect(run.stdoutBytes.length).toBe(20);
  expect(captureViolations(run.lifecycle,run.exitCode).length).toBeGreaterThan(0);
});
process.stdout.write(JSON.stringify({syntheticRuntimeEvidence:root})+'\n');
