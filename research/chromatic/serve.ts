import { realpathSync } from "node:fs";
import { resolve, sep } from "node:path";
const root=realpathSync(resolve(import.meta.dir,"dist"));
const server=Bun.serve({hostname:"127.0.0.1",port:Number(process.env.CHROMATIC_PORT??4318),async fetch(req){
 if(req.method!=="GET"&&req.method!=="HEAD")return new Response("Method not allowed",{status:405});
 let path:string;try{path=realpathSync(resolve(root,'.'+decodeURIComponent(new URL(req.url).pathname === '/' ? '/index.html' : new URL(req.url).pathname)));}catch{return new Response("Document not found",{status:404});}
 if(!path.startsWith(root+sep))return new Response("Document not found",{status:404});
 const file=Bun.file(path);if(!await file.exists())return new Response("Document not found",{status:404});
 return new Response(req.method==='HEAD'?null:file,{headers:{"Content-Type":path.endsWith('.rn')?'text/plain; charset=utf-8':file.type,"X-Content-Type-Options":"nosniff","Cache-Control":"no-store","Content-Security-Policy":"default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; object-src 'none'; base-uri 'none'; frame-ancestors 'none'"}});
}});
console.log(`Chromatic local preview: ${server.url}`);
