export const SCHEMA='midian-events/1';
export const REGISTERS=['narrative','poetry','logic','empiricism','letter'];
export const blank=()=>({sequence:0,works:{},contributions:{},events:{},conflicts:[],feedback:[],research:{},decisions:[],annotations:[],lineage:[]});
const identity=x=>typeof x==='string'&&/^[a-zA-Z0-9_-]{1,100}$/.test(x)&&!['__proto__','prototype','constructor'].includes(x);
export function apply(state,event){
 if(!event||!identity(event.id)||typeof event.at!=='string'||!Number.isFinite(Date.parse(event.at)))throw Error('Invalid event identity');
 if(Object.hasOwn(state.events,event.id)){if(JSON.stringify(state.events[event.id])!==JSON.stringify(event))throw Error('Duplicate identity with different bytes');return {state,duplicate:true};}
 const s=structuredClone(state);s.events[event.id]=event;s.sequence=(s.sequence||0)+1;const p=event.payload||{};
 if(p.workId!==undefined&&!identity(p.workId))throw Error('Invalid work identity');
 if(p.text!==undefined&&typeof p.text!=='string')throw Error('Text must be a string');
 const work=()=>{if(!identity(p.workId))throw Error('Work identity required');if(!Object.hasOwn(s.works,p.workId))s.works[p.workId]={id:p.workId,text:'',revision:0,segments:[]};return s.works[p.workId];};
 const human=(text,type)=>{s.contributions[event.id]={id:event.id,origin:'human',text,type,createdAt:event.at,tool:event.tool||'Midian writing desk',capture:event.capture||null,workId:p.workId,parent:p.parent||null};};
 if(event.type==='work.create'){if(Object.hasOwn(s.works,p.workId))throw Error('Work already exists');const w=work();w.text=p.text||'';w.source=p.source||null;}
 if(['input.raw','speech.partial','speech.final','speech.error','speech.audio','correction','edit'].includes(event.type)){human(p.text||'',event.type);}
 if(event.type==='edit'||event.type==='correction'){
  const w=work();if(p.baseRevision!==w.revision)s.conflicts.push({eventId:event.id,workId:w.id,reason:'concurrent-edit',proposedText:p.text,canonicalRevision:w.revision});
  else{w.text=p.text;w.revision++;w.segments.push({eventId:event.id,kind:'human-revision'});}
 }
 if(event.type==='speech.final'){
  const w=work();w.text+=(w.text&&!/\s$/.test(w.text)?' ':'')+p.text;w.revision++;w.segments.push({eventId:event.id,kind:'human-dictation'});
 }
 if(event.type==='proposal'){
  const m=p.provenance;
  if(!m||!m.provider||!m.model||!m.timestamp||!m.promptRevision||!m.configuration||!Array.isArray(m.sources))throw Error('Incomplete AI provenance');
  s.contributions[event.id]={id:event.id,origin:'ai',text:p.text,workId:p.workId,baseRevision:p.baseRevision,status:'proposed',provenance:m,parent:m.parentContribution??null};
 }
 if(event.type==='accept'){
  const w=work(),c=s.contributions[p.contributionId];
  if(!c||c.origin!=='ai'||c.workId!==w.id)throw Error('Unknown contribution');
  if(c.status!=='proposed'||p.baseRevision!==w.revision||c.baseRevision!==w.revision)s.conflicts.push({eventId:event.id,workId:w.id,reason:'stale-suggestion',contributionId:c.id});
  else{const before=w.text;w.text+=(w.text?'\n\n':'')+c.text;w.revision++;w.segments.push({eventId:event.id,contributionId:c.id,kind:'accepted-ai'});c.status='accepted';c.acceptance={eventId:event.id,before,revision:w.revision};}
 }
 if(event.type==='undo-accept'){
  const w=work(),c=s.contributions[p.contributionId];
  if(!c||c.status!=='accepted'||c.workId!==w.id)throw Error('No accepted contribution in this work');
  if(c.acceptance.revision!==w.revision||p.baseRevision!==w.revision)s.conflicts.push({eventId:event.id,workId:w.id,reason:'undo-needs-reconciliation',contributionId:c.id});
  else{w.text=c.acceptance.before;w.revision++;c.status='reverted';c.reversal={eventId:event.id,at:event.at};w.segments.push({eventId:event.id,kind:'reversal'});}
 }
 if(event.type==='reject'){
  const c=s.contributions[p.contributionId];if(!c||c.origin!=='ai'||c.status!=='proposed')throw Error('No pending contribution');c.status='rejected';
 }
 if(event.type==='feedback'){
  if(p.usefulness!==null&&(!Number.isFinite(p.usefulness)||p.usefulness<0||p.usefulness>1))throw Error('Explicit usefulness must be zero through one');
  if(!s.contributions[p.contributionId]&&!p.passageId)throw Error('Unknown feedback target');s.feedback.push({...p,eventId:event.id,at:event.at});
 }
 if(event.type==='research.request')s.research[event.id]={id:event.id,...p,status:'pending',createdAt:event.at,results:[],contradictions:[]};
 if(event.type==='research.result'){
  const j=s.research[p.jobId];if(!j)throw Error('Unknown research job');j.status=p.status;j.results=p.results;j.contradictions=p.contradictions||[];j.updatedAt=event.at;
 }
 if(event.type==='decision'){
  if(!['A','B','neither'].includes(p.choice)||!p.experiment||!p.build)throw Error('Invalid trial choice');s.decisions.push({...p,eventId:event.id,at:event.at});
 }
 if(event.type==='annotation')s.annotations.push({...p,eventId:event.id,at:event.at});
 if(event.type==='lineage'){
  if(!['split','merge'].includes(p.operation)||!p.parents?.length||!p.children?.length)throw Error('Invalid lineage');s.lineage.push({...p,eventId:event.id,at:event.at});
 }
 return {state:s,duplicate:false,conflict:s.conflicts.find(c=>c.eventId===event.id)||null};
}
export function authorExamples(state){
 const ai=Object.values(state.contributions).filter(c=>c.origin==='ai');
 return Object.values(state.contributions).filter(c=>c.origin==='human'&&!c.workId?.startsWith('trial-')&&c.tool!=='automated-verification'&&['edit','correction','speech.final'].includes(c.type)&&!state.conflicts.some(x=>x.eventId===c.id)&&!ai.some(a=>a.workId===c.workId&&a.text&&c.text.includes(a.text))&&!state.works[c.workId]?.segments.some(x=>x.kind==='accepted-ai')).map(c=>({id:c.id,text:c.text,origin:c.origin}));
}
export function conceptDistance(left,right,representation){
 const edges=representation.edges,frontier=left.map(x=>[x,0]),seen=new Set(left),targets=new Set(right);
 for(let i=0;i<frontier.length;i++){const [id,d]=frontier[i];if(targets.has(id))return d;for(const [a,b] of edges){const n=a===id?b:b===id?a:null;if(n&&!seen.has(n)){seen.add(n);frontier.push([n,d+1]);}}}
 return null;
}
export function explore(passages,from,representation,minUsefulness=.15){return passages.filter(p=>p.id!==from.id).map(p=>({...p,distance:conceptDistance(from.concepts,p.concepts,representation),usefulness:p.estimatedUsefulness,calibration:'uncalibrated',representation:representation.version})).filter(p=>p.usefulness>=minUsefulness).sort((a,b)=>(a.distance??Infinity)-(b.distance??Infinity));}
export function learning(state,incumbent='prompt-1'){
 const latest=new Map();for(const f of state.feedback)if(f.contributionId)latest.set(f.contributionId,f);
 const rated=[...latest.values()].filter(f=>typeof f.usefulness==='number'&&state.contributions[f.contributionId]?.origin==='ai'&&!state.contributions[f.contributionId].workId?.startsWith('trial-'));
 const groups={};for(const f of rated){const c=state.contributions[f.contributionId],v=c.provenance.promptVersion||incumbent;(groups[v]??=[]).push(f);}
 const samples=groups[incumbent]||[];return {incumbent,candidate:samples.length>=5?'prompt-2':null,status:samples.length>=5?'collect-comparison-feedback':'insufficient-feedback',groups,authorExamples:authorExamples(state),promotionRequires:'Five distinct explicit ratings per candidate and incumbent, improved observed usefulness, and fresh independent review',absenceOfFeedback:'unknown'};
}
export function compileChoices(decisions){return ['writing','reading'].map(experiment=>{const trials=decisions.filter(d=>d.experiment===experiment);return {experiment,observations:trials,choice:trials.at(-1)?.choice??null,status:trials.length?'author-choice-recorded':'unanswered',next:trials.at(-1)?.choice==='neither'?'Build the smallest targeted revision':'Collect actual trial observations'};});}
