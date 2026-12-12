const name = 'adeste-__BUILD_STAMP__';
const files = ['index.html','app.webmanifest','style.css','app.js','season.js','context.js','songs.js','collection.js','globe.js','land.js','poland.js','polish-map.js',
  'visits.js','visits.css','instruments.js','instruments.css','echo.js','variants.js','rhythm.js','../js/playhead.js','memory.js','memory.css','book.js','book.css','cards.js','cards.css','../js/carols.js','../js/qr.js','../icons/icon.svg'];
self.addEventListener('install', e => e.waitUntil(caches.open(name).then(c =>
  c.addAll(files.map(path => new Request(new URL(path,location.href), {cache:'reload'}))))));
self.addEventListener('activate', e => e.waitUntil((async()=>{
  for(const key of await caches.keys()) if(key.startsWith('adeste-') && key!==name) await caches.delete(key);
  await self.clients.claim();
})()));
self.addEventListener('fetch', e=>{
  if(e.request.method!=='GET') return;
  const url = new URL(e.request.url);
  if(url.origin!==location.origin || url.pathname.startsWith('/api/')) return;
  e.respondWith(caches.open(name).then(async c=>await c.match(url.pathname) || fetch(e.request)));
});
