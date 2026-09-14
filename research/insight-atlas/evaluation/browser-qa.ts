import {createObserver} from './browser-observer.ts';
const url=process.argv[2]??'http://127.0.0.1:8768';
for(const narrow of [false,true]){
  const observer=await createObserver(url+'#overview',narrow?'qa-phone':'qa-desktop',narrow?{width:390,height:844}:{width:1360,height:960});
  try{
    const overview=await observer.observe('overview','viewport');
    const overflow=await observer.page.evaluate(()=>({viewport:innerWidth,body:document.documentElement.scrollWidth}));
    await observer.page.goto(url+'#insight/iso-001');
    const insight=await observer.observe('insight','viewport');
    await observer.page.getByRole('button',{name:'Show source evidence for iso-001',exact:true}).click();
    await observer.page.waitForTimeout(200);
    const sources=await observer.observe('sources','viewport');
    process.stdout.write(JSON.stringify({narrow,overview:overview.image,insight:insight.image,sources:sources.image,overflow,errors:observer.errors,controls:sources.visible})+'\n');
  }finally{await observer.close();}
}
