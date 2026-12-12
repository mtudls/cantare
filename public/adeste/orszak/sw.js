const name='adesteRoute-__BUILD_STAMP__';
const files=['index.html','event.js','../style.css','../../js/carols.js','../../js/playhead.js','../../js/cue.js'];
self.addEventListener('install',event=>event.waitUntil(caches.open(name).then(cache=>
  cache.addAll(files.map(path=>new Request(new URL(path,location.href),{cache:'reload'}))))));
self.addEventListener('activate',event=>event.waitUntil((async()=>{
  for(const key of await caches.keys())if(key.startsWith('adesteRoute-') && key!==name)await caches.delete(key);
  await self.clients.claim();
})()));
self.addEventListener('fetch',event=>{
  const url=new URL(event.request.url);
  if(event.request.method!=='GET'||url.origin!==location.origin||!files.some(f=>new URL(f,location.href).pathname===url.pathname))return;
  event.respondWith(caches.open(name).then(async c=>await c.match(url.pathname)||fetch(event.request)));
});
