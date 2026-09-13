import {readdirSync,readFileSync,realpathSync,statSync} from 'node:fs';
import {resolve,extname} from 'node:path';
import {atlasRoot,repositoryRoot} from '../atlas.ts';

const root=realpathSync(resolve(process.argv[2]??resolve(atlasRoot,'renderer')));
if(!root.startsWith(atlasRoot+'/')&&!root.startsWith(repositoryRoot+'/fleet/.local/insight-atlas/'))throw new Error('unowned site root');
const port=Number(process.argv[3]??8768);
const types:Record<string,string>={'.html':'text/html; charset=utf-8','.css':'text/css; charset=utf-8','.js':'text/javascript; charset=utf-8','.png':'image/png','.svg':'image/svg+xml','.woff2':'font/woff2'};
const allowed=new Map<string,string>();
function walk(dir:string,prefix=''){
  for(const name of readdirSync(dir)){
    if(name.startsWith('.'))continue;
    const path=resolve(dir,name),actual=realpathSync(path);
    if(actual!==path||!actual.startsWith(root+'/'))throw new Error('site symlink or escape');
    if(statSync(path).isDirectory())walk(path,prefix+name+'/');
    else if(types[extname(name)])allowed.set('/'+prefix+name,path);
  }
}
walk(root);
if(!allowed.has('/index.html'))throw new Error('site index missing');
const server=Bun.serve({hostname:'127.0.0.1',port,fetch(request){
  const url=new URL(request.url);
  const path=allowed.get(url.pathname==='/'?'/index.html':url.pathname);
  if(request.method!=='GET'||!path)return new Response('Not found',{status:404});
  return new Response(readFileSync(path),{headers:{'Content-Type':types[extname(path)]!,'Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer'}});
}});
process.stdout.write(JSON.stringify({url:`http://127.0.0.1:${server.port}`,servedAssets:[...allowed.keys()]})+'\n');
