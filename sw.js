/* PriceLog Ver.1.00 Rev.26 official root PWA. Replaces the former v0.93 root worker. */
const VERSION='pricelog-v100-root-rev26-20261220';
const APP_ROOT='/PriceLog/';
const ASSETS=['./','./index.html','./v100.css?v=1.00.26','./cloud-v100.js?v=1.00.26',
  './sync-v100.js?v=1.00.26','./reading-v100.js?v=1.00.26','./v100.js?v=1.00.26','./guide.html','./manifest.webmanifest','./icon-pricelog-v093.png','./icon-512.png'];
self.addEventListener('install',event=>{
  event.waitUntil(caches.open(VERSION).then(cache=>cache.addAll(ASSETS)).then(()=>self.skipWaiting()));
});
self.addEventListener('activate',event=>{
  event.waitUntil(caches.keys().then(keys=>Promise.all(keys.filter(key=>
    key==='pricelog-v093' || (key.startsWith('pricelog-v100-root-') && key!==VERSION)
  ).map(key=>caches.delete(key)))).then(()=>self.clients.claim()));
});
self.addEventListener('fetch',event=>{
  if(event.request.method!=='GET')return;
  const url=new URL(event.request.url);
  if(url.origin!==self.location.origin||!url.pathname.startsWith(APP_ROOT))return;
  event.respondWith(fetch(event.request).then(response=>{
    if(response.ok){const copy=response.clone();event.waitUntil(caches.open(VERSION).then(cache=>cache.put(event.request,copy)));}
    return response;
  }).catch(async()=>{
    const cached=await caches.match(event.request);
    return cached||(event.request.mode==='navigate'?await caches.match('./index.html'):new Response('Offline',{status:503}));
  }));
});
