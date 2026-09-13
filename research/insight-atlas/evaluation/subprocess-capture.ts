import {openSync,closeSync,readSync,writeSync,readFileSync,fstatSync,fsyncSync,fchmodSync,realpathSync} from 'node:fs';
import {resolve,dirname} from 'node:path';
import {createHash} from 'node:crypto';

export const captureSchema='captured-process/v1';
export interface CaptureLimits {wallTimeoutMs:number;termGraceMs:number;killGraceMs:number;pollMs:number;maxBytesPerStream:number;}
export interface ObservedExit {code:number|null;signal:string|null;bunExitedResult:number|null;source:'bun.exited'|'bun.exitCode'|'bun.signalCode';observedAt:string;elapsedMs:number;}
export interface Intervention {reason:string;at:string;elapsedMs:number;}
export interface RawSnapshot {bytes:number;digest:string;cutoffBytes:number;cutoffAt:string;truncated:boolean;}
export interface CaptureReceipt {
  schema:typeof captureSchema;runtime:{engine:'bun';version:string};limits:CaptureLimits;
  pid:number|null;startedAt:string;endedAt:string;elapsedMs:number;exit:ObservedExit|null;
  interventions:Intervention[];signals:{signal:string;at:string;error:string|null}[];
  spawnError:string|null;ioErrors:string[];processErrors:string[];
  snapshots:{stdout:RawSnapshot|null;stderr:RawSnapshot|null};journal:{bytes:number;digest:string}|null;
}
export interface CapturedChild {
  pid:number;exited:Promise<number>;readonly exitCode:number|null;readonly signalCode:string|number|null;
  kill(signal:'SIGTERM'|'SIGKILL'):void;unref():void;
}
export interface CaptureOptions {cmd:string[];cwd:string;prefix:string;stdin:Uint8Array;limits:CaptureLimits;}
export type ProcessLauncher=(options:{cmd:string[];cwd:string;stdin:Uint8Array;stdout:number;stderr:number})=>CapturedChild;
const sha=(bytes:Uint8Array)=>createHash('sha256').update(bytes).digest('hex');
const delay=(ms:number)=>new Promise<void>(done=>setTimeout(done,ms));
export function strictUtf8(bytes:Uint8Array){return new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(bytes);}
export function captureSummary(receipt:CaptureReceipt){
  const {schema,runtime,limits,pid,startedAt,endedAt,elapsedMs,exit,interventions,signals,spawnError,ioErrors,processErrors,snapshots}=receipt;
  return {schema,runtime,limits,pid,startedAt,endedAt,elapsedMs,exit,interventions,signals,spawnError,ioErrors,processErrors,snapshots};
}
export function captureViolations(receipt:CaptureReceipt|undefined,exitCode:number|null){
  if(!receipt||receipt.schema!==captureSchema)return ['missing subprocess lifecycle receipt'];
  const errors:string[]=[];
  const observed=receipt.exit;
  if(!observed||!['bun.exited','bun.exitCode','bun.signalCode'].includes(observed.source)||observed.code!==0||observed.signal!==null||exitCode!==observed.code)errors.push('successful child exit was not observed');
  if(!Number.isInteger(receipt.pid)||receipt.pid!<=0||!Number.isFinite(receipt.elapsedMs)||receipt.elapsedMs<0||!Number.isFinite(Date.parse(receipt.startedAt))||!Number.isFinite(Date.parse(receipt.endedAt)))errors.push('invalid subprocess lifecycle evidence');
  if(!Number.isFinite(receipt.limits?.wallTimeoutMs)||!observed||!Number.isFinite(observed.elapsedMs)||observed.elapsedMs<0||observed.elapsedMs>=receipt.limits.wallTimeoutMs||!Number.isFinite(Date.parse(observed.observedAt)))errors.push('child exit missed the observation deadline');
  if(observed?.source==='bun.exited'&&observed.bunExitedResult!==0)errors.push('unsuccessful native exit result');
  if(!Array.isArray(receipt.interventions)||receipt.interventions.length||!Array.isArray(receipt.signals)||receipt.signals.length)errors.push('subprocess watchdog intervened');
  if(receipt.spawnError!==null||!Array.isArray(receipt.ioErrors)||receipt.ioErrors.length||!Array.isArray(receipt.processErrors)||receipt.processErrors.length)errors.push('subprocess capture failed');
  for(const stream of ['stdout','stderr'] as const){
    const snapshot=receipt.snapshots?.[stream];
    if(!snapshot||snapshot.truncated||snapshot.bytes!==snapshot.cutoffBytes||!Number.isSafeInteger(snapshot.bytes)||snapshot.bytes<0||!/^[a-f0-9]{64}$/.test(snapshot.digest))errors.push('incomplete '+stream+' snapshot');
  }
  if(!receipt.journal||!Number.isSafeInteger(receipt.journal.bytes)||receipt.journal.bytes<=0||!/^[a-f0-9]{64}$/.test(receipt.journal.digest))errors.push('missing lifecycle journal');
  return errors;
}
export function verifyCaptureEvidence(receipt:CaptureReceipt,stdout:Uint8Array,stderr:Uint8Array,journal:Uint8Array){
  if(receipt.journal?.bytes!==journal.byteLength||receipt.journal.digest!==sha(journal))throw new Error('lifecycle journal identity mismatch');
  for(const [stream,bytes] of [['stdout',stdout],['stderr',stderr]] as const){
    if(receipt.snapshots?.[stream]?.bytes!==bytes.byteLength||receipt.snapshots[stream]!.digest!==sha(bytes))throw new Error(stream+' raw snapshot identity mismatch');
  }
  const events=strictUtf8(journal).split('\n').filter(Boolean).map(line=>JSON.parse(line));
  if(JSON.stringify(events.at(-1))!==JSON.stringify({kind:'settled',receipt:captureSummary(receipt)}))throw new Error('lifecycle summary differs from journal');
  const exits=events.filter(event=>event.kind==='exit');
  if(!receipt.exit||exits.length!==1||JSON.stringify(exits[0].exit)!==JSON.stringify(receipt.exit))throw new Error('actual child exit evidence missing');
  if(JSON.stringify(events.filter(event=>event.kind==='intervention').map(event=>event.intervention))!==JSON.stringify(receipt.interventions))throw new Error('watchdog history differs from journal');
  if(events.filter(event=>event.kind==='spawned').length!==1||events.find(event=>event.kind==='spawned').pid!==receipt.pid)throw new Error('child identity differs from journal');
}

export async function captureProcess(options:CaptureOptions,launch:ProcessLauncher=options=>Bun.spawn(options)){
  const limits={...options.limits};
  for(const [key,value] of Object.entries(limits))if(!Number.isSafeInteger(value)||value<=0||value>2_147_483_647)throw new Error('invalid capture limit '+key);
  if(limits.pollMs>1000)throw new Error('capture poll interval is too large');
  const prefix=resolve(options.prefix);
  if(prefix!==options.prefix||realpathSync(dirname(prefix))!==dirname(prefix))throw new Error('capture path is not canonical');
  const began=performance.now(),elapsed=()=>performance.now()-began;
  const receipt:CaptureReceipt={schema:captureSchema,runtime:{engine:'bun',version:Bun.version},limits,pid:null,startedAt:new Date().toISOString(),endedAt:'',elapsedMs:0,exit:null,interventions:[],signals:[],spawnError:null,ioErrors:[],processErrors:[],snapshots:{stdout:null,stderr:null},journal:null};
  let journalFd:number|undefined,stdoutFd:number|undefined,stderrFd:number|undefined,child:CapturedChild|undefined,sealed=false;
  let stdoutBytes=Buffer.alloc(0),stderrBytes=Buffer.alloc(0),stdout='',stderr='';
  const ioFailure=(operation:string,error:unknown)=>{receipt.ioErrors.push(operation+': '+String(error));};
  function append(event:unknown){
    if(journalFd===undefined||sealed)return;
    try{
      const bytes=Buffer.from(JSON.stringify(event)+'\n');
      let offset=0;
      while(offset<bytes.length){const written=writeSync(journalFd,bytes,offset,bytes.length-offset);if(!written)throw new Error('zero-byte journal write');offset+=written;}
      fsyncSync(journalFd);
    }catch(error){ioFailure('lifecycle journal',error);}
  }
  function intervene(reason:string){
    if(receipt.interventions.some(item=>item.reason===reason))return;
    const intervention={reason,at:new Date().toISOString(),elapsedMs:elapsed()};
    receipt.interventions.push(intervention);append({kind:'intervention',intervention});
  }
  function observeExit(source:ObservedExit['source'],bunExitedResult:number|null=null){
    if(sealed||receipt.exit||!child)return;
    try{
      const code=child.exitCode,signal=child.signalCode==null?null:String(child.signalCode);
      if(source!=='bun.exited'&&code===null&&signal===null)return;
      if(elapsed()>=limits.wallTimeoutMs)intervene('wall-timeout');
      receipt.exit={code,signal,bunExitedResult,source,observedAt:new Date().toISOString(),elapsedMs:elapsed()};
      append({kind:'exit',exit:receipt.exit});
    }catch(error){receipt.processErrors.push('exit observation: '+String(error));intervene('process-error');}
  }
  function signal(signal:'SIGTERM'|'SIGKILL'){
    const record={signal,at:new Date().toISOString(),error:null as string|null};
    try{child!.kill(signal);}catch(error){record.error=String(error);receipt.processErrors.push('signal delivery: '+String(error));}
    receipt.signals.push(record);append({kind:'signal',...record});
  }
  function readPrefix(fd:number,size:number){
    const bytes=Buffer.alloc(size);let offset=0;
    while(offset<size){const count=readSync(fd,bytes,offset,size-offset,offset);if(!count)throw new Error('raw stream shortened during snapshot');offset+=count;}
    return bytes;
  }
  function snapshot(stream:'stdout'|'stderr',fd:number|undefined,suffix:string){
    if(fd===undefined)return Buffer.alloc(0);
    try{
      const cutoffBytes=fstatSync(fd).size,cutoffAt=new Date().toISOString(),size=Math.min(cutoffBytes,limits.maxBytesPerStream);
      const bytes=readPrefix(fd,size);
      if(fstatSync(fd).size!==cutoffBytes)throw new Error('raw stream changed during snapshot');
      const output=openSync(prefix+suffix,'wx',0o600);
      try{
        let offset=0;
        while(offset<bytes.length){const written=writeSync(output,bytes,offset,bytes.length-offset);if(!written)throw new Error('zero-byte snapshot write');offset+=written;}
        fsyncSync(output);fchmodSync(output,0o400);
      }finally{closeSync(output);}
      receipt.snapshots[stream]={bytes:size,digest:sha(bytes),cutoffBytes,cutoffAt,truncated:size!==cutoffBytes};
      append({kind:'snapshot',stream,...receipt.snapshots[stream]});
      return bytes;
    }catch(error){ioFailure(stream+' snapshot',error);return Buffer.alloc(0);}
  }
  try{
    journalFd=openSync(prefix+'.lifecycle.jsonl','ax',0o600);
    append({kind:'started',runtime:receipt.runtime,limits,startedAt:receipt.startedAt});
    stdoutFd=openSync(prefix+'.stdout.live','ax+',0o600);
    stderrFd=openSync(prefix+'.stderr.live','ax+',0o600);
    if(receipt.ioErrors.length)throw new Error('capture initialization failed');
    try{
      child=launch({cmd:options.cmd,cwd:options.cwd,stdin:options.stdin,stdout:stdoutFd,stderr:stderrFd});
      receipt.pid=child.pid;append({kind:'spawned',pid:child.pid});
      child.exited.then(code=>observeExit('bun.exited',code),error=>{
        if(sealed)return;
        receipt.processErrors.push('exit promise rejected: '+String(error));intervene('process-error');
      });
    }catch(error){receipt.spawnError=String(error);append({kind:'spawn-error',error:receipt.spawnError});}
    // {<Exit observation never waits for pipe EOF or the Node-compatible close event. Every intervention permanently disqualifies the capture, including a subsequent zero exit. ^invariant ^watchdog>}
    while(child&&!receipt.exit){
      if(elapsed()>=limits.wallTimeoutMs)intervene('wall-timeout');
      observeExit('bun.exitCode');
      if(receipt.exit)break;
      try{if(fstatSync(stdoutFd).size>limits.maxBytesPerStream||fstatSync(stderrFd).size>limits.maxBytesPerStream)intervene('output-limit');}catch(error){ioFailure('live output inspection',error);}
      if(receipt.ioErrors.length)intervene('io-error');
      if(receipt.interventions.length){
        const since=elapsed()-receipt.interventions[0]!.elapsedMs;
        if(!receipt.signals.some(item=>item.signal==='SIGTERM'))signal('SIGTERM');
        if(since>=limits.termGraceMs&&!receipt.signals.some(item=>item.signal==='SIGKILL'))signal('SIGKILL');
        if(since>=limits.termGraceMs+limits.killGraceMs)break;
      }
      await delay(limits.pollMs);
    }
  }catch(error){ioFailure('capture setup or monitor',error);}
  if(child&&!receipt.exit){
    intervene('exit-unobserved');
    while(!receipt.exit){
      observeExit('bun.exitCode');
      if(receipt.exit)break;
      const since=elapsed()-receipt.interventions[0]!.elapsedMs;
      if(!receipt.signals.some(item=>item.signal==='SIGTERM'))signal('SIGTERM');
      if(since>=limits.termGraceMs&&!receipt.signals.some(item=>item.signal==='SIGKILL'))signal('SIGKILL');
      if(since>=limits.termGraceMs+limits.killGraceMs)break;
      await delay(limits.pollMs);
    }
  }
  // {<Snapshots are exclusive copies of the raw prefix at the recorded cutoff. Live descriptors may remain inherited by descendants; later writes cannot change scored snapshot bytes. This does not assert descendant termination or stream EOF. ^contract ^capture-limit>}
  stdoutBytes=snapshot('stdout',stdoutFd,'.jsonl');stderrBytes=snapshot('stderr',stderrFd,'.stderr.log');
  try{stdout=strictUtf8(stdoutBytes);}catch(error){ioFailure('stdout UTF-8',error);}
  try{stderr=strictUtf8(stderrBytes);}catch(error){ioFailure('stderr UTF-8',error);}
  for(const [name,fd] of [['stdout',stdoutFd],['stderr',stderrFd]] as const){
    if(fd!==undefined)try{fsyncSync(fd);closeSync(fd);}catch(error){ioFailure(name+' live descriptor close',error);}
  }
  if(child)try{child.unref();}catch(error){receipt.processErrors.push('child unref: '+String(error));}
  receipt.endedAt=new Date().toISOString();receipt.elapsedMs=elapsed();
  append({kind:'settled',receipt:captureSummary(receipt)});
  if(journalFd!==undefined){
    try{fchmodSync(journalFd,0o400);closeSync(journalFd);const bytes=readFileSync(prefix+'.lifecycle.jsonl');receipt.journal={bytes:bytes.length,digest:sha(bytes)};}catch(error){ioFailure('lifecycle seal',error);}
  }
  sealed=true;
  return {exitCode:receipt.exit?.code??null,stdout,stderr,stdoutBytes,stderrBytes,lifecycle:receipt};
}
