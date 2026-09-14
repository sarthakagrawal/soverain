export function answerSchema(ids:readonly string[]){
  if(!ids.length||new Set(ids).size!==ids.length||ids.some(id=>!/^\w[\w-]{1,79}$/.test(id)||id==='__proto__'))throw new Error('invalid public question identifiers');
  return {
    type:'object',
    properties:{
      answers:{type:'object',properties:Object.fromEntries(ids.map(id=>[id,{type:'string'}])),required:[...ids],additionalProperties:false},
      findings:{type:'array',items:{type:'string'}},
    },
    required:['answers','findings'],
    additionalProperties:false,
  };
}

export function answerSchemaText(ids:readonly string[]){return JSON.stringify(answerSchema(ids),null,2)+'\n';}

export function checkAnswerForm(ids:readonly string[],response:unknown){
  answerSchema(ids);
  const errors:string[]=[];
  const object=(value:unknown):value is Record<string,unknown>=>typeof value==='object'&&value!==null&&!Array.isArray(value);
  if(!object(response))return {valid:false,errors:['response must be an object']};
  const keys=Object.keys(response);
  if(keys.length!==2||!keys.includes('answers')||!keys.includes('findings'))errors.push('response must contain exactly answers and findings');
  if(!object(response.answers))errors.push('answers must be an object');
  else{
    const answerIds=Object.keys(response.answers);
    if(answerIds.length!==ids.length||ids.some(id=>!Object.hasOwn(response.answers,id)))errors.push('answers must contain exactly the public question identifiers');
    if(answerIds.some(id=>typeof response.answers[id]!=='string'))errors.push('every answer must be a string');
  }
  if(!Array.isArray(response.findings)||response.findings.some(value=>typeof value!=='string'))errors.push('findings must be an array of strings');
  return {valid:errors.length===0,errors};
}
