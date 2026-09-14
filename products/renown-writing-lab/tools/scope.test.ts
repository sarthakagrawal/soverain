import {test,expect} from 'bun:test';
import {mkdtempSync,writeFileSync,symlinkSync,rmSync,mkdirSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {sha256,pathIn,assertNarrow,verifyProjectedResources,assertAdmitted,verifyReview,type TaskScope} from './scope';

const resource={path:'packets/a/packet.rn',operations:['fs.read'],sha256:sha256('packet')};
const master={revision:'frozen',manifestDigest:'master',documentId:'document'};
const parent:TaskScope={id:'parent',parent:'author',principal:'controller',packetDigest:'master',operations:['fs.read','fs.write','fs.create'],resources:[resource,{path:'returns/a/return.rn',operations:['fs.write','fs.create']}],outputs:['returns/a/return.rn'],status:'draft-unadmitted',master};
const child:TaskScope={...parent,id:'a',parent:'parent',principal:'worker',packetDigest:resource.sha256};
test('Narrowing rejects resource, operation, parent, output, and revision expansion',()=>{
  assertNarrow(parent,child);
  for(const changed of [
    {...child,parent:'sibling'}, {...child,principal:'controller'},
    {...child,operations:[...child.operations,'network.connect']},
    {...child,resources:[...child.resources,{path:'sibling/output',operations:['fs.read']}]},
    {...child,resources:[{...resource,sha256:'changed'}]},
    {...child,outputs:['elsewhere/result']},
    {...child,master:{...master,revision:'other'}},
  ])expect(()=>assertNarrow(parent,changed)).toThrow();
});
test('Projection rejects traversal, Git access, symlinks, and changed packet bytes',()=>{
  const dir=mkdtempSync(join(tmpdir(),'midian-scope-'));
  try{
    for(const path of ['../sibling','/etc/passwd','.git/objects/x','a/../b','node_modules/private','a\\b'])expect(()=>pathIn(dir,path)).toThrow();
    symlinkSync('/etc',join(dir,'escape'));expect(()=>pathIn(dir,'escape/passwd')).toThrow();
    mkdirSync(join(dir,'packets/a'),{recursive:true});writeFileSync(join(dir,'packets/a/packet.rn'),'packet');
    expect(verifyProjectedResources(dir,child)).toEqual(['packets/a/packet.rn']);
    writeFileSync(join(dir,'packets/a/packet.rn'),'modified');expect(()=>verifyProjectedResources(dir,child)).toThrow();
  }finally{rmSync(dir,{recursive:true,force:true});}
});
test('A passing native canary does not admit a draft runtime or scope',()=>{
  expect(()=>assertAdmitted(child,{passed:true,admission:'candidate-test-only'})).toThrow();
  expect(()=>assertAdmitted({...child,status:'admitted'},{passed:true,admission:'candidate-test-only'})).toThrow();
  assertAdmitted({...child,status:'admitted'},{passed:true,admission:'fleet-admitted'});
});
test('Review is invalid after any candidate or scope change and cannot self-review',()=>{
  const review={author:'a',reviewer:'fresh',kind:'attestation' as const,verdict:'accept' as const,candidateDigest:sha256('bytes'),scopeDigest:sha256('scope')};
  verifyReview(review,'bytes','scope');
  expect(()=>verifyReview(review,'changed','scope')).toThrow();
  expect(()=>verifyReview(review,'bytes','changed')).toThrow();
  expect(()=>verifyReview({...review,reviewer:'a'},'bytes','scope')).toThrow();
});
