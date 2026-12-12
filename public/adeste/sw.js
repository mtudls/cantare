// Wait for old tabs to close before activating an update. A performance
// must never switch its code or cached song files halfway through.
const version = '__BUILD_STAMP__';
const prefix = 'adeste-';
const cacheName = prefix + version;
const files = ['index.html','app.webmanifest','style.css','app.js','season.js','context.js','songs.js','collection.js','globe.js','land.js','poland.js','polish-map.js',
  'visits.js','visits.css','instruments.js','instruments.css','echo.js','variants.js','rhythm.js','../js/playhead.js','memory.js','memory.css','book.js','book.css','cards.js','cards.css','../js/carols.js','../js/qr.js','../icons/icon.svg'];

const home = new URL('index.html',location.href);
const directory = new URL('.',location.href);
const assets = new Map(files.map(file=>{
  const url = new URL(file,location.href);
  url.searchParams.set('v',version);
  return [url.pathname,url.href];
}));
self.addEventListener('install',event=>event.waitUntil((async()=>{
  const cache=await caches.open(cacheName);
  await cache.addAll(Array.from(assets.values(),url=>new Request(url,{cache:'reload'})));
})()));
self.addEventListener('activate',event=>event.waitUntil((async()=>{
  for(const key of await caches.keys()){
    if(key.startsWith(prefix) && key!==cacheName)await caches.delete(key);
  }
  await self.clients.claim();
})()));
self.addEventListener('fetch',event=>{
  const url=new URL(event.request.url);
  if(event.request.method!=='GET'||url.origin!==location.origin)return;
  if(url.pathname===directory.pathname && event.request.mode==='navigate')url.pathname=home.pathname;
  const key=assets.get(url.pathname);
  if(!key)return;
  event.respondWith(caches.open(cacheName).then(async cache=>await cache.match(key)||fetch(event.request)));
});
