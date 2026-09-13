export function projectPassages(doc,config,hue,selected=null,expanded=false){
  const h=config.hues.find(h=>h.id===hue)??config.hues.find(h=>h.id==='read');
  const byId=new Map(doc.passages.map(p=>[p.id,p]));
  const scope=p=>[p,...p.children.flatMap(id=>byId.has(id)?scope(byId.get(id)):[])];
  const focused=h.roles.length>0&&!expanded;
  const visibleRoots=doc.roots.filter(id=>{const p=byId.get(id);return !focused||scope(p).some(x=>x.id===selected||h.roles.includes(x.role)||config.preserve.some(n=>x.tags.some(t=>t.name===n)));});
  const visible=visibleRoots.flatMap(id=>scope(byId.get(id)).map(p=>p.id));
  return {visibleRoots,visible,hidden:doc.passages.length-visible.length,focused};
}
