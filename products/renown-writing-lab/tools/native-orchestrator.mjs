import {readFileSync,writeFileSync} from 'node:fs';
import {createHash,randomUUID} from 'node:crypto';
import {createInterface} from 'node:readline';
const sha=x=>createHash('sha256').update(x).digest('hex');
const task=JSON.parse(readFileSync('source/task.json','utf8'));
if(process.env.HARKNESS_ENFORCEMENT!=='native'||process.getuid()===0)throw Error('Native orchestrator required');
const packet=readFileSync('source/packet.rn','utf8');if(sha(packet)!==task.packetDigest)throw Error('Frozen parent packet changed');
const input=createInterface({input:process.stdin,crlfDelay:Infinity});
const iterator=input[Symbol.asyncIterator]();const events=[];
for(const child of task.plan){
 if(child.parentContractDigest&&child.parentContractDigest!==task.scope.delegationDigest)throw Error('Child exceeds frozen parent contract');
 if(!task.children.includes(child.id))throw Error('Unknown child');
 process.stdout.write(JSON.stringify({op:'dispatch',id:child.id,parent:task.principal,scopeDigest:child.scopeDigest})+'\n');
 const result=JSON.parse((await iterator.next()).value);
 if(result.id!==child.id||!result.outputDigest||!result.native?.policyDigest||result.scopeDigest!==child.scopeDigest)throw Error('Child return binding failed');
 const reviewer=child.id+'-peer-'+randomUUID();
 process.stdout.write(JSON.stringify({op:'dispatch-review',id:reviewer,task:child.id,parent:task.principal,candidateDigest:result.outputDigest,scopeDigest:child.scopeDigest})+'\n');
 const review=JSON.parse((await iterator.next()).value);
 if(review.id!==reviewer||review.author!==child.id||review.candidateDigest!==result.outputDigest||review.scopeDigest!==child.scopeDigest||review.kind!=='attestation'||review.verdict!=='accept')throw Error('Fresh accepted review required');
 events.push({task:child.id,candidate:result.outputDigest,scopeDigest:child.scopeDigest,reviewer,attestation:review});
 writeFileSync('scratch/progress.json',JSON.stringify({events,parent:task.principal,complete:false},null,2));
}
writeFileSync('scratch/return.json',JSON.stringify({schema:'midian-orchestration/1',native:{uid:process.getuid(),policyDigest:process.env.HARKNESS_POLICY_DIGEST},master:task.master,packetDigest:task.packetDigest,events,complete:true},null,2)+'\n');
process.stdout.write(JSON.stringify({op:'orchestration-complete',events:events.length})+'\n');input.close();
