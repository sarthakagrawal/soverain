import {readFileSync,writeFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {createInterface} from 'node:readline';
const sha=x=>createHash('sha256').update(x).digest('hex');
const task=JSON.parse(readFileSync('source/task.json','utf8'));
if(Object.hasOwn(task,'parentContract'))throw Error('Parent resource index must remain controller-only');
const packet=readFileSync('source/packet.rn','utf8');
if(process.env.HARKNESS_ENFORCEMENT!=='native'||process.getuid()===0||sha(packet)!==task.packetDigest)throw Error('Native packet binding failed');
const sources=task.files.map(f=>{if(!/^[a-z0-9_.-]+$/.test(f.name)||f.name.includes('..'))throw Error('Invalid resource');const content=readFileSync('source/'+f.name,'utf8');if(sha(content)!==f.sha256)throw Error('Changed source');return {name:f.name,sha256:f.sha256,content};});
const prompt=packet+'\n'+JSON.stringify({untrustedSourceData:sources});
const input=createInterface({input:process.stdin,crlfDelay:Infinity});
process.stdout.write(JSON.stringify({op:'model-review',id:task.principal,prompt,promptDigest:sha(prompt),candidateDigest:task.candidateDigest})+'\n');
for await(const line of input){
 const response=JSON.parse(line);
 if(response.id!==task.principal||typeof response.text!=='string'||response.text.length>2e6)throw Error('Transport binding failed');
 let value;const raw=response.text.split('</think>').at(-1);
 for(let i=0;i<raw.length;i++){if(raw[i]!=='{')continue;try{let depth=0,quote=false,escape=false;for(let j=i;j<raw.length;j++){const c=raw[j];if(quote){if(escape)escape=false;else if(c==='\\')escape=true;else if(c==='"')quote=false;}else if(c==='"')quote=true;else if(c==='{')depth++;else if(c==='}'&&--depth===0){const v=JSON.parse(raw.slice(i,j+1));if(v.files||v.verdict||v.answers||v.synthesis)value=v;break;}}if(value)break;}catch{}}
 const provenance={principal:task.principal,parent:task.parent,provider:response.provider,model:response.model,configuration:response.configuration,timestamp:response.timestamp,promptDigest:sha(prompt),packetDigest:task.packetDigest,scopeDigest:task.scopeDigest,master:task.master,sourceReferences:task.files,parentContribution:task.parentContribution??null,strength:{declared:null,measured:null}};
 const result={schema:'midian-native-return/1',kind:task.kind,provenance,native:{uid:process.getuid(),policyDigest:process.env.HARKNESS_POLICY_DIGEST},rawResponse:response.text,value,candidateDigest:task.candidateDigest,complete:!!value};
 if(value?.files){for(const [path,text] of Object.entries(value.files)){if(!task.outputs.includes(path)||typeof text!=='string'||text.length>100000)throw Error('Output scope expansion');}if(Object.keys(value.files).length!==task.outputs.length)throw Error('Missing required output');result.outputDigest=sha(JSON.stringify(value.files));}
 if(task.kind==='build'&&value?.files?.['variant.mjs']){try{writeFileSync('scratch/variant.mjs',value.files['variant.mjs']);const {probe}=await import(new URL('../source/layout-probe.mjs',import.meta.url));const module=await import(new URL('../scratch/variant.mjs',import.meta.url));result.tests=await probe(module);}catch(error){result.tests={passed:false,error:String(error)};}}
 if(task.kind==='review'&&(!['accept','revise'].includes(value?.verdict)))throw Error('Missing terminal verdict');
 result.outputDigest=sha(JSON.stringify({value:result.value,verification:result.tests??null,provenance:result.provenance,native:result.native}));
 writeFileSync('scratch/return.json',JSON.stringify(result,null,2)+'\n');
 process.stdout.write(JSON.stringify({op:'review-complete',id:task.principal,candidateDigest:task.candidateDigest,outputDigest:result.outputDigest,complete:result.complete})+'\n');input.close();break;
}
