import type {Question} from './build-bank.ts';

export function normalizedAnswer(question:Pick<Question,'category'>,value:unknown):string|null{
  if(typeof value!=='string')return null;
  const text=value.trim();
  if(question.category==='multi-condition'){
    if(text.toUpperCase()==='NONE')return 'NONE';
    const items=text.toLowerCase().split(',').map(v=>v.trim());
    if(items.some(v=>!v)||new Set(items).size!==items.length)return null;
    return items.sort().join(',');
  }
  if(['facets','comparison'].includes(question.category))return text.split('|').map(v=>v.trim().toLowerCase().replace(/[\s_]+/g,'-')).join('|');
  return /^[A-D]$/i.test(text)?text.toUpperCase():null;
}

export function grade(questions:Question[],answers:unknown){
  const object=answers&&typeof answers==='object'&&!Array.isArray(answers)?answers as Record<string,unknown>:{};
  const known=new Set(questions.map(q=>q.id));
  const extra=Object.keys(object).filter(id=>!known.has(id));
  const items=questions.map(q=>{
    const supplied=Object.hasOwn(object,q.id)?object[q.id]:null;
    const actual=normalizedAnswer(q,supplied),expected=normalizedAnswer(q,q.expected);
    if(expected===null)throw new Error(`invalid ground truth ${q.id}`);
    return {id:q.id,category:q.category,correct:actual!==null&&actual===expected,supplied,actual,expected,derivation:q.derivation};
  });
  const correct=items.filter(i=>i.correct).length;
  const total=questions.length+extra.length;
  const categories=Object.fromEntries([...new Set(questions.map(q=>q.category))].map(category=>{
    const rows=items.filter(i=>i.category===category);
    return [category,{correct:rows.filter(r=>r.correct).length,total:rows.length}];
  }));
  return {correct,total,answered:items.filter(i=>i.supplied!==null).length,extra,score:total?correct/total:0,passes99:total>0&&correct*100>=total*99,categories,items};
}

export function finalObject(stdout:string):Record<string,unknown>{
  const messages:string[]=[];
  for(const line of stdout.split('\n')){
    try{const event=JSON.parse(line);if(event.item?.type==='agent_message'&&typeof event.item.text==='string')messages.push(event.item.text);}catch{}
  }
  if(!messages.length)throw new Error('reader returned no agent message');
  const text=messages.at(-1)!.trim().replace(/^```(?:json)?\s*/,'').replace(/\s*```$/,'');
  const value=JSON.parse(text);
  if(!value||typeof value!=='object'||Array.isArray(value))throw new Error('reader final is not an object');
  return value;
}
