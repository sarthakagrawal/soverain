class Element{
 constructor(tag){this.tagName=tag;this.children=[];this.parentNode=null;this.style={};this.dataset={};this.attributes={};this.textContent='';this.listeners={};this.className='';this.hidden=false;this.classList={add(){},remove(){},toggle(){}};}
 append(...nodes){for(const n of nodes)this.appendChild(n);}
 appendChild(n){if(!(n instanceof Element))throw Error('A widget is undefined');if(n.parentNode)n.parentNode.removeChild(n);this.children.push(n);n.parentNode=this;return n;}
 removeChild(n){const i=this.children.indexOf(n);if(i<0)throw Error('Missing node');this.children.splice(i,1);n.parentNode=null;return n;}
 remove(){this.parentNode?.removeChild(this);}
 replaceChildren(...nodes){for(const n of [...this.children])this.removeChild(n);this.append(...nodes);}
 setAttribute(k,v){this.attributes[k]=v;}
 addEventListener(k,f){this.listeners[k]=f;}
 removeEventListener(k){delete this.listeners[k];}
 contains(node){return this===node||this.children.some(x=>x.contains(node));}
 click(){this.onclick?.();this.listeners.click?.();}
 get innerHTML(){return '';}
 set innerHTML(v){if(v!=='')throw Error('Unsafe HTML');this.replaceChildren();}
}
export async function probe(module){
 globalThis.document={createElement:t=>new Element(t),createTextNode:t=>{const n=new Element('#text');n.textContent=t;return n;}};
 const names=['editor','suggestions','research','models','outline','provenance','reader','exploration','lenses','annotations'];const widgets=Object.fromEntries(names.map(n=>[n,new Element(n)]));const text=new Element('textarea');text.value='Preserved author writing';widgets.editor.append(text);const ui=Object.fromEntries(names.map(n=>[n,()=>widgets[n]]));const root=new Element('main');const tests=[];
 for(const experience of ['writing','reading'])for(const variant of ['A','B']){
  const dispose=module.mount(root,{experience,variant,ui});if(typeof dispose!=='function')throw Error('Cleanup function required');
  const required=experience==='writing'?['editor','suggestions','research','models','outline','provenance']:['reader','lenses','annotations'];if(experience==='reading'&&variant==='B')required.push('exploration');
  for(const n of required)if(!root.contains(widgets[n]))throw Error(`${experience}/${variant} missing ${n}`);
  if(widgets.editor.children.length!==1||text.value!=='Preserved author writing')throw Error('Shared editor content changed');
  const buttons=[];const walk=n=>{if(n.tagName==='button')buttons.push(n);for(const c of n.children)walk(c);};walk(root);
  if(buttons.some(b=>['Start','Try A','Try B','Prefer A','Prefer B','Neither'].includes(b.textContent)))throw Error('Duplicate outer comparison controls');
  if(experience==='writing'&&variant==='B'&&!buttons.some(b=>/review|inbox/i.test(b.textContent)&&typeof (b.onclick||b.listeners.click)==='function'))throw Error('Separate review inbox needs a working selector');
  if(experience==='writing'&&variant==='B'){const b=buttons.find(b=>/review|inbox/i.test(b.textContent));const parent=widgets.suggestions.parentNode;const before=parent.style.display;b.click();if(parent.style.display===before)throw Error('Inbox click does not change visibility');}
  for(const n of names)if(Object.keys(widgets[n].style).length)throw Error('Shared widget styles changed');
  dispose();if(root.children.length)throw Error('Cleanup leaves abandoned layout containers');if(widgets.editor.children.length!==1)throw Error('Cleanup destroyed author widget');tests.push(`${experience}/${variant}`);
 }
 return {passed:true,tests,environment:'Native Node DOM contract probe; browser verification remains separate'};
}
