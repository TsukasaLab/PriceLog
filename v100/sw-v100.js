/* Ver.1.00 scoped PWA cache: never touch /PriceLog/ (the operational v0.93). */
const VERSION = 'pricelog-v100-live-20261213-e-importfix';
const ASSETS = ['./','./index.html','./v100.css?v=1.00.14','./cloud-v100.js?v=1.00.11',
  './v100.js?v=1.00.15','./guide.html','./manifest.webmanifest','./icon-pricelog-v093.png','./icon-512.png'];
self.addEventListener('install',event=>{
  event.waitUntil(caches.open(VERSION).then(cache=>cache.addAll(ASSETS)).then(()=>self.skipWaiting()));
});
self.addEventListener('activate',event=>{
  event.waitUntil(caches.keys().then(keys=>Promise.all(keys.filter(key=>key.startsWith('pricelog-v100-')&&key!==VERSION).map(key=>caches.delete(key)))).then(()=>self.clients.claim()));
});
self.addEventListener('fetch',event=>{
  if(event.request.method!=='GET')return;
  const url=new URL(event.request.url);
  if(url.origin!==self.location.origin||!url.pathname.startsWith('/PriceLog/v100/'))return;
  event.respondWith(fetch(event.request).then(response=>{
    if(response.ok){const copy=response.clone();event.waitUntil(caches.open(VERSION).then(cache=>cache.put(event.request,copy)));}
    return response;
  }).catch(async()=>{
    const cached=await caches.match(event.request);
    return cached||(event.request.mode==='navigate'?await caches.match('./index.html'):new Response('Offline',{status:503}));
  }));
});
