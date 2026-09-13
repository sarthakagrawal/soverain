import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {repositoryRoot,digest} from '../atlas.ts';
import {readRecords} from './record-reader.ts';
import {bankPath,type ReaderSet} from './build-bank.ts';
export function verifyRenownBank(){
  const bank=JSON.parse(readFileSync(bankPath,'utf8')) as {sets:ReaderSet[]};
  const file=resolve(repositoryRoot,'fleet/.local/insight-atlas/private-bank.rn');
  const records=readRecords(file,'test-question');
  const expected=bank.sets.flatMap(s=>s.questions).map(q=>({id:[q.id],phase:[q.phase],persona:[q.persona],category:[q.category],question:[q.prompt],...(q.options?{option:Object.entries(q.options).map(([id,text])=>id+' | '+text)}:{}),'expected-answer':[q.expected],derivation:q.derivation.map(d=>d.insight+' ^'+d.field)}));
  if(records.length!==expected.length||records.some((record,index)=>JSON.stringify(record)!==JSON.stringify(expected[index])))throw new Error('Renown answer bank differs from frozen JSON questions');
  return {questions:records.length,digest:digest(readFileSync(file)),jsonDigest:digest(JSON.stringify(bank))};
}
if(import.meta.main)process.stdout.write(JSON.stringify(verifyRenownBank())+'\n');
