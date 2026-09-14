const VERSION='midian-lab-20260914-1';const files=['/','/styles.css','/web.mjs','/outbox.mjs','/core.mjs','/variants/build-a.mjs','/variants/build-b.mjs'];
self.addEventListener('install',event=>event.waitUntil(caches.open(VERSION).then(c=>c.addAll(files)).then(()=>self.skipWaiting())));
self.addEventListener('activate',event=>event.waitUntil(caches.keys().then(keys=>Promise.all(keys.filter(x=>x!==VERSION).map(x=>caches.delete(x)))).then(()=>self.clients.claim())));
self.addEventListener('fetch',event=>{if(event.request.method==='GET'&&files.includes(new URL(event.request.url).pathname))event.respondWith(fetch(event.request).then(r=>{if(r.ok){const copy=r.clone();void caches.open(VERSION).then(c=>c.put(event.request,copy));}return r;}).catch(()=>caches.match(event.request)));});
