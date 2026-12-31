const version='aaos-mobile-v1'
const cacheFiles=['/','/app.css','/app.js','/exchange.js','/app.webmanifest','/brand-icon.png','/brand-glass.png','/lake.webp','/night.webp','/sea.webp','/arch.webp','/leaf.webp','/city.webp','/wave.webp','/pdf.mjs','/pdf.worker.mjs']
self.addEventListener('install',e=>e.waitUntil(caches.open(version).then(c=>c.addAll(cacheFiles)).then(()=>self.skipWaiting())))
self.addEventListener('activate',e=>e.waitUntil((async()=>{
  for(const key of await caches.keys())if(key.startsWith('aaos-mobile-')&&key!==version)await caches.delete(key)
  await self.clients.claim()
})()))
self.addEventListener('fetch',e=>{
  const url=new URL(e.request.url)
  if(e.request.method==='GET'&&url.origin===self.location.origin&&cacheFiles.includes(url.pathname))
    e.respondWith(caches.open(version).then(c=>c.match(url.pathname)).then(r=>r||fetch(e.request)))
})
