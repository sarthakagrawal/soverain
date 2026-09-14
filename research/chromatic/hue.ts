export function parseHue(source:string) {
  const tokens = [...source.matchAll(/\s+|"(?:[^"\\]|\\.)*"|@[a-z][a-z-]*|\^[A-Za-z][A-Za-z0-9-]*|[A-Za-z][A-Za-z0-9-]*|\d+(?:\.\d+)?|[{}():;,]|./gs)].filter(m=>!/^\s+$/.test(m[0])).map(m=>m[0]);
  let i=0;
  const take=()=>{if(i>=tokens.length)throw new Error('Unexpected end of hue');return tokens[i++];};
  const expect=(s:string)=>{if(take()!==s)throw new Error(`Expected ${s} near token ${i}`);};
  const identifier=()=>{const s=take();if(!/^[a-z][a-z0-9-]*$/.test(s))throw new Error('Expected an identifier');return s;};
  const quoted=()=>{const s=take();if(!s.startsWith('"'))throw new Error('Expected a quoted string');const value=JSON.parse(s);if(!value.trim())throw new Error('Empty display string');return value;};
  const list=(end:string,tags=false)=>{const result:string[]=[];while(tokens[i]!==end){const t=take();if(!(tags?/^\^[A-Za-z][A-Za-z0-9-]*$/:/^[a-z][a-z0-9-]*$/).test(t))throw new Error('Invalid selector');result.push(tags?t.slice(1):t);if(tokens[i]!==end)expect(',');}expect(end);if(!result.length)throw new Error('Empty selector list');return result;};
  const properties=(allowed:string[])=>{const result:any={};expect('{');while(tokens[i]!=='}'){const key=identifier();if(!allowed.includes(key)||Object.hasOwn(result,key))throw new Error(`Unknown or repeated property ${key}`);expect(':');if(key==='focus'){result.roles=list(';');if(result.roles.includes('all')){if(result.roles.length!==1)throw new Error('all cannot be combined');result.roles=[];}}else{result[key]=quoted();expect(';');}}expect('}');for(const key of allowed)if(!Object.hasOwn(result,key==='focus'?'roles':key))throw new Error(`Missing property ${key}`);return result;};
  expect('@chromatic');expect('0.1');expect(';');expect('@stylesheet');const stylesheet=quoted();expect(';');if(stylesheet!=='chromatic.css')throw new Error('Prototype stylesheet must be chromatic.css');
  expect('@preserve');const preserve=list(';',true);const roles:any[]=[];const hues:any[]=[];let fallback:any=null;
  const ids=new Set<string>();
  while(i<tokens.length){const type=take();if(!['@role','@hue','@fallback'].includes(type))throw new Error(`Unknown declaration ${type}`);const id=identifier();const key=type+id;if(ids.has(key))throw new Error(`Repeated declaration ${key}`);ids.add(key);
    if(type==='@role'){expect('(');const tags=list(')',true);roles.push({id,tags,...properties(['label','mark'])});}
    else if(type==='@hue'){hues.push({id,...properties(['label','question','description','focus'])});}
    else{if(fallback)throw new Error('Repeated fallback');fallback={id,...properties(['label','mark'])};}
  }
  if(!fallback||!hues.some(h=>h.id==='read'))throw new Error('A fallback and Read hue are required');
  if(hues.some(h=>!['read','thesis','connections','evidence'].includes(h.id)))throw new Error('Unsupported prototype layout');
  if(hues.find(h=>h.id==='read').roles.length)throw new Error('Read must retain all roles');
  for(const h of hues)for(const role of h.roles)if(!roles.some(r=>r.id===role))throw new Error(`Unknown role ${role}`);
  return {collection:{name:'',title:''},version:'chromatic-prototype/0.1',stylesheet,default:'read',preserve,roles,fallback,hues};
}
