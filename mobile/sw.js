const version='aaos-mobile-v1'
const cacheFiles=['/','/app.css','/app.js','/exchange.js','/app.webmanifest','/brand-icon.png','/brand-icon-192.png','/brand-icon-512.png','/brand-glass.png','/arch.webp','/leaf.webp','/city.webp','/wave.webp','/pdf.mjs','/pdf.worker.mjs','/NOTICE.txt']
const buildHeader='X-AAOS-Mobile-Build'
const validForBuild=response=>response?.ok&&response.headers.get(buildHeader)===version
async function fetchBuildAsset(path){
  const response=await fetch(new URL(path,self.location.origin).href,{cache:'no-store',credentials:'same-origin',mode:'same-origin',redirect:'error'})
  if(!validForBuild(response))throw Error('AAOS mobile cache build mismatch')
  return response
}
async function installBuild(){
  // A restart during precaching must not mix bytes from two server builds.
  const assets=await Promise.all(cacheFiles.map(async path=>[path,await fetchBuildAsset(path)]))
  const cache=await caches.open(version)
  try{for(const [path,response] of assets)await cache.put(path,response)}
  catch(error){await caches.delete(version);throw error}
  // Let the browser wait until clients controlled by the previous build close.
  // Forcing activation can mix their already-loaded shell with new lazy PDF assets.
}
self.addEventListener('install',e=>e.waitUntil(installBuild()))
self.addEventListener('activate',e=>e.waitUntil((async()=>{
  for(const key of await caches.keys())if(key.startsWith('aaos-mobile-')&&key!==version)await caches.delete(key)
  await self.clients.claim()
})()))
// Only the active controller can describe its own complete verified cache.
async function offlineCacheStatus(){
  let verified=0
  try{
    const cached=await Promise.all(cacheFiles.map(path=>caches.match(path,{cacheName:version})))
    verified=cached.filter(validForBuild).length
  }catch{/* no trustworthy completeness result */}
  return {type:'AAOS_OFFLINE_CACHE_STATUS',build:version,required:cacheFiles.length,
    verified,ready:verified===cacheFiles.length}
}
self.addEventListener('message',e=>{
  if(e.data?.type!=='AAOS_OFFLINE_CACHE_STATUS'||!e.ports[0])return
  const port=e.ports[0]
  e.waitUntil(offlineCacheStatus().then(result=>port.postMessage(result)).catch(()=>{}).finally(()=>port.close()))
})
function unavailable(){
  return new Response('应用缓存缺失或版本已更改，请重新打开应用。',{status:503,headers:{'Content-Type':'text/plain; charset=utf-8'}})
}
async function serveBuildAsset(path){
  let cache,cached
  try{cache=await caches.open(version);cached=await cache.match(path)}catch{/* allow verified online recovery if storage is unavailable */}
  if(validForBuild(cached))return cached
  // Browser eviction or a partial cache must not silently mix an old shell
  // with a new server build. Recover only a verified response of this build.
  let response
  try{response=await fetchBuildAsset(path)}catch{return unavailable()}
  try{if(cache)await cache.put(path,response.clone())}catch{/* online response is still usable */}
  return response
}
self.addEventListener('fetch',e=>{
  const url=new URL(e.request.url)
  // Match the loopback server's exact route contract, including no query variants.
  if(e.request.method==='GET'&&url.origin===self.location.origin
      &&url.href===new URL(url.pathname,self.location.origin).href&&cacheFiles.includes(url.pathname))
    e.respondWith(serveBuildAsset(url.pathname))
})
