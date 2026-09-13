import {test,expect} from 'bun:test';
import {answerSchema,answerSchemaText,checkAnswerForm} from './response-schema.ts';

test('the answer form requires every public identifier and leaves answer content unconstrained',()=>{
  const ids=['q-0001','q-0002','q-0003'];const schema=answerSchema(ids);
  expect(schema.properties.answers.required).toEqual(ids);
  expect(Object.keys(schema.properties.answers.properties)).toEqual(ids);
  expect(schema.properties.answers.additionalProperties).toBe(false);
  for(const property of Object.values(schema.properties.answers.properties))expect(property).toEqual({type:'string'});
  expect(schema.additionalProperties).toBe(false);
  expect(schema.required).toEqual(['answers','findings']);
});

test('schema bytes depend only on public IDs and never on answer keys or prose',()=>{
  const first=[{id:'q-0001',expected:'A',prompt:'first source'}];
  const second=[{id:'q-0001',expected:'D',prompt:'different source'}];
  expect(answerSchemaText(first.map(q=>q.id))).toBe(answerSchemaText(second.map(q=>q.id)));
  expect(answerSchemaText(first.map(q=>q.id))).not.toContain('source');
  for(const ids of [[],['q-0001','q-0001'],['../secret'],['__proto__']])expect(()=>answerSchema(ids)).toThrow();
});

test('form validation preserves answers and rejects incomplete or wrong-shaped responses',()=>{
  const ids=['q-0001','q-0002'];
  const valid={answers:{'q-0001':'UNKNOWN','q-0002':''},findings:['fallible observation']};
  const before=JSON.stringify(valid);
  expect(checkAnswerForm(ids,valid)).toEqual({valid:true,errors:[]});
  expect(JSON.stringify(valid)).toBe(before);
  const invalid=[null,[],{answers:valid.answers},{...valid,extra:true},{answers:{'q-0001':'A'},findings:[]},{answers:{...valid.answers,'q-0003':'A'},findings:[]},{answers:{...valid.answers,'q-0001':1},findings:[]},{...valid,answers:[]},{...valid,findings:'none'},{...valid,findings:[1]}];
  for(const response of invalid){const bytes=JSON.stringify(response);expect(checkAnswerForm(ids,response).valid).toBe(false);expect(JSON.stringify(response)).toBe(bytes);}
});
