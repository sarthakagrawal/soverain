import {test,expect} from 'bun:test';
import {grade,normalizedAnswer} from './grader.ts';
import type {Question} from './build-bank.ts';

const question=(id:string,category:string,expected:string):Question=>({id,category,expected,phase:'main',persona:'probe',prompt:'',derivation:[]});

test('presentation-normalization-preserves-label-identity',()=>{
  const q=question('q-1','facets','partial|distinctive-integration');
  expect(grade([q],{'q-1':'Partial | Distinctive integration'}).passes99).toBe(true);
  expect(grade([q],{'q-1':'Implemented | Distinctive integration'}).correct).toBe(0);
});

test('set-order-is-free-but-duplicates-and-omissions-fail',()=>{
  const q=question('q-1','multi-condition','iso-001,rn-002');
  expect(grade([q],{'q-1':'rn-002, iso-001'}).correct).toBe(1);
  expect(grade([q],{'q-1':'rn-002,iso-001,iso-001'}).correct).toBe(0);
  expect(grade([q],{'q-1':'rn-002'}).correct).toBe(0);
});

test('missing-invalid-and-extra-answers-cost-points',()=>{
  const qs=[question('q-1','application','A'),question('q-2','application','B')];
  expect(grade(qs,{'q-1':'A','q-2':'B','q-extra':'C'})).toMatchObject({correct:2,total:3,passes99:false});
  expect(grade(qs,{'q-1':'A'})).toMatchObject({correct:1,total:2,passes99:false});
  expect(grade(qs,{'q-1':['A'],'q-2':'UNKNOWN'}).correct).toBe(0);
});

test('99-percent-threshold-uses-integer-comparison',()=>{
  const qs=Array.from({length:100},(_,i)=>question(`q-${i}`,'application','A'));
  const answers=Object.fromEntries(qs.map(q=>[q.id,'A']));
  answers['q-99']='B';
  expect(grade(qs,answers).passes99).toBe(true);
  answers['q-98']='B';
  expect(grade(qs,answers).passes99).toBe(false);
});
