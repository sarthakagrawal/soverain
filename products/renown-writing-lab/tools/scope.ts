import {lstatSync,readFileSync,realpathSync} from 'node:fs';
import {join,relative,resolve} from 'node:path';
import {createHash} from 'node:crypto';

export const sha256=(bytes:string|Buffer)=>createHash('sha256').update(bytes).digest('hex');
export interface Resource {path:string;operations:string[];sha256?:string}
export interface TaskScope {id:string;parent:string;principal:string;packetDigest:string;operations:string[];resources:Resource[];outputs:string[];status:string;master:{revision:string;manifestDigest:string;documentId:string}}
const demand:(ok:unknown,message:string)=>asserts ok=(ok,message)=>{if(!ok)throw new Error(message);};
export function pathIn(root:string,path:string){
  demand(path.length>0&&!path.startsWith('/')&&!path.includes('\\'),'Relative scope path required');
  demand(path.split('/').every(p=>p!=='.'&&p!=='..'&&!['.git','node_modules','.cache'].includes(p)),'Ambient or traversal path refused');
  const target=resolve(root,path);demand(relative(root,target)===path,'Noncanonical scope path refused');
  let cursor=realpathSync(root);
  for(const part of path.split('/')){
    cursor=join(cursor,part);
    try{demand(!lstatSync(cursor).isSymbolicLink(),'Scope symlink refused');}
    catch(error){if((error as NodeJS.ErrnoException).code!=='ENOENT')throw error;}
  }
  return target;
}
export function assertNarrow(parent:TaskScope,child:TaskScope){
  demand(child.parent===parent.id,'Wrong parent identity');
  demand(child.principal!==parent.principal,'Child principal must be distinct');
  demand(JSON.stringify(child.master)===JSON.stringify(parent.master),'Frozen master changed');
  demand(child.operations.every(op=>parent.operations.includes(op)),'Operation expansion refused');
  const unique=new Set(child.resources.map(r=>r.path));demand(unique.size===child.resources.length,'Duplicate resource refused');
  for(const resource of child.resources){
    const allowed=parent.resources.find(r=>r.path===resource.path);
    demand(allowed&&resource.operations.every(op=>allowed.operations.includes(op)),'Resource authority expansion refused');
    demand(!allowed.sha256||resource.sha256===allowed.sha256,'Frozen resource digest changed');
  }
  for(const output of child.outputs){
    const resource=child.resources.find(r=>r.path===output);
    demand(resource&&resource.operations.includes('fs.write')&&parent.outputs.includes(output),'Output authority expansion refused');
  }
}
export function verifyProjectedResources(root:string,scope:TaskScope){
  const actual=[];
  for(const resource of scope.resources.filter(r=>r.operations.includes('fs.read'))){
    const path=pathIn(root,resource.path);const stat=lstatSync(path);
    demand(stat.isFile()&&stat.size<=2_000_000,'Invalid projected resource');
    demand(resource.sha256&&sha256(readFileSync(path))===resource.sha256,'Projected bytes changed');
    actual.push(resource.path);
  }
  const packet=scope.resources.find(r=>r.path.endsWith('/packet.rn'));
  demand(packet?.sha256===scope.packetDigest,'Packet binding failed');
  return actual;
}
/** {<This label guard does not verify signatures or grant execution authority. ^constraint>} */
export function assertAdmitted(scope:TaskScope,proof:{passed:boolean;admission:string}){
  demand(scope.status==='admitted','Draft scope cannot execute');
  demand(proof.passed&&proof.admission==='fleet-admitted','Candidate tests do not establish runtime admission');
}
export interface Review {reviewer:string;author:string;candidateDigest:string;scopeDigest:string;verdict:'accept'|'revise';kind:'attestation'}
export function verifyReview(review:Review,candidate:Buffer|string,scopeBytes:Buffer|string){
  demand(review.reviewer!==review.author,'Independent reviewer required');
  demand(review.kind==='attestation'&&review.verdict==='accept','Accepted terminal attestation required');
  demand(review.candidateDigest===sha256(candidate),'Changed candidate invalidates review');
  demand(review.scopeDigest===sha256(scopeBytes),'Review scope changed');
}
