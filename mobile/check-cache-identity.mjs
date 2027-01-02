import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {runInNewContext} from 'node:vm'

const code=readFileSync(new URL('./sw.js',import.meta.url),'utf8')
const origin='http://127.0.0.1:4178'
const version='aaos-mobile-fixture-test'
const header='X-AAOS-Mobile-Build'
const response=(body='ok',build=version)=>new Response(body,{headers:{[header]:build}})

function harness({backend=async()=>response(),failPut=false,failOpen=false,failMatch=false,build=version,stores=new Map()}={}){
  const listeners=new Map(),calls=[]
  let skipped=0,claimed=0
  function seed(key,path,value){
    if(!stores.has(key))stores.set(key,new Map())
    stores.get(key).set(path,value)
  }
  const caches={
    async open(key){
      if(failOpen)throw Error('storage fixture')
      if(!stores.has(key))stores.set(key,new Map())
      const store=stores.get(key)
      return {
        async match(path){return store.get(path)?.clone()},
        async put(path,value){if(failPut)throw Error('quota fixture');store.set(path,value.clone())},
      }
    },
    async match(path,{cacheName}={}){
      if(failMatch)throw Error('cache lookup fixture')
      if(cacheName)return stores.get(cacheName)?.get(path)?.clone()
      for(const store of stores.values())if(store.has(path))return store.get(path).clone()
    },
    async keys(){return [...stores.keys()]},
    async delete(key){return stores.delete(key)},
  }
  const self={
    location:{origin},addEventListener(name,fn){listeners.set(name,fn)},
    async skipWaiting(){skipped++},clients:{async claim(){claimed++}},
  }
  const fetch=async(url,options)=>{calls.push({url,options});return backend(url,options)}
  runInNewContext(code.replace('aaos-mobile-v1',build),{self,caches,fetch,URL,Response,Error})
  return {
    stores,calls,seed,skipped:()=>skipped,claimed:()=>claimed,
    install(){let result;listeners.get('install')({waitUntil(p){result=p}});return result},
    activate(){let result;listeners.get('activate')({waitUntil(p){result=p}});return result},
    async status(type='AAOS_OFFLINE_CACHE_STATUS'){
      let result;const replies=[];let closed=false;
      listeners.get('message')({data:{type},ports:[{postMessage(v){replies.push(v)},close(){closed=true}}],
        waitUntil(p){result=p}})
      await result
      return {reply:replies[0],closed}
    },
    request(url,method='GET'){let result;listeners.get('fetch')({request:{url,method},respondWith(p){result=p}});return result},
  }
}

test('installation verifies every response before caching a coherent build',async()=>{
  const h=harness()
  await h.install()
  assert.equal(h.stores.get(version).size,16)
  assert.equal(h.skipped(),0)
  assert.equal(h.calls.length,16)
  assert.ok(h.calls.every(c=>c.options.cache==='no-store'&&c.options.mode==='same-origin'&&c.options.redirect==='error'))
})
test('updates wait without forcing old clients onto new lazy assets',async()=>{
  const previousBuild='aaos-mobile-fixture-previous'
  const stores=new Map()
  // This fixture explicitly drives the standard waiting and activation stages;
  // it does not simulate a browser's native service-worker scheduler.
  const previous=harness({build:previousBuild,stores,backend:async()=>{throw Error('offline')}})
  previous.seed(previousBuild,'/pdf.mjs',response('old pdf module',previousBuild))
  previous.seed(previousBuild,'/pdf.worker.mjs',response('old pdf worker',previousBuild))
  previous.seed('other-origin-app-cache','/keep',response('unrelated'))
  const update=harness({stores})
  await update.install()
  // Forcing skipWaiting here would let an already-loaded app request the new
  // PDF module/worker while its own JS/UI still belongs to the previous build.
  assert.equal(update.skipped(),0)
  assert.equal(update.claimed(),0)
  assert.equal(stores.get(version).size,16)
  assert.equal(await (await previous.request(origin+'/pdf.mjs')).text(),'old pdf module')
  assert.equal(await (await previous.request(origin+'/pdf.worker.mjs')).text(),'old pdf worker')
  assert.equal((await previous.request(origin+'/NOTICE.txt')).status,503)
  assert.equal(previous.request(origin+'/pdf.mjs?other-build'),undefined)
  assert.equal(previous.request('https://example.invalid/pdf.mjs'),undefined)
  assert.ok(stores.has(previousBuild))
  // Once the browser can activate, retire only the previous app cache.
  await update.activate()
  assert.equal(update.claimed(),1)
  assert.equal(stores.has(previousBuild),false)
  assert.equal(stores.get(version).size,16)
  assert.equal(await stores.get('other-origin-app-cache').get('/keep').text(),'unrelated')
})

test('installation refuses cross-build responses without disturbing prior cache',async()=>{
  const h=harness({backend:async url=>response('asset',url.endsWith('/app.js')?'aaos-mobile-other':version)})
  h.seed('aaos-mobile-prior','/',response('prior','aaos-mobile-prior'))
  await assert.rejects(h.install(),/build mismatch/)
  assert.equal(h.stores.has(version),false)
  assert.equal(await h.stores.get('aaos-mobile-prior').get('/').text(),'prior')
  assert.equal(h.skipped(),0)
})
test('failed cache write removes only incomplete build and does not activate',async()=>{
  const h=harness({failPut:true})
  h.seed('aaos-mobile-prior','/',response('prior','aaos-mobile-prior'))
  await assert.rejects(h.install(),/quota fixture/)
  assert.equal(h.stores.has(version),false)
  assert.ok(h.stores.has('aaos-mobile-prior'))
  assert.equal(h.skipped(),0)
})
test('cached exact data works offline and query/foreign/non-GET requests are not intercepted',async()=>{
  const h=harness({backend:async()=>{throw Error('offline')}})
  h.seed(version,'/',response('cached'))
  assert.equal(await (await h.request(origin+'/')).text(),'cached')
  for(const path of ['/app.js?x=1','/?','/unknown'])assert.equal(h.request(origin+path),undefined)
  assert.equal(h.request(origin+'/','POST'),undefined)
  assert.equal(h.request('https://example.invalid/app.js'),undefined)
  assert.equal(h.calls.length,0)
})
test('missing or mismatched cache is repaired only from the same build',async()=>{
  const h=harness({backend:async()=>response('current')})
  h.seed(version,'/app.js',response('old','aaos-mobile-old'))
  assert.equal(await (await h.request(origin+'/app.js')).text(),'current')
  assert.equal(await h.stores.get(version).get('/app.js').clone().text(),'current')
  assert.equal(await (await h.request(origin+'/app.js')).text(),'current')
  assert.equal(h.calls.length,1)
})
test('missing cache refuses a different build and an unavailable origin',async()=>{
  const wrong=harness({backend:async()=>response('foreign','aaos-mobile-new')})
  assert.equal((await wrong.request(origin+'/app.js')).status,503)
  assert.equal(wrong.stores.get(version).size,0)
  const offline=harness({backend:async()=>{throw Error('offline')}})
  assert.equal((await offline.request(origin+'/app.js')).status,503)
  assert.equal(offline.stores.get(version).size,0)
})

test('unavailable storage still permits verified online recovery, not foreign build',async()=>{
  const h=harness({failOpen:true,backend:async()=>response('current')})
  assert.equal(await (await h.request(origin+'/app.js')).text(),'current')
  const wrong=harness({failOpen:true,backend:async()=>response('foreign','aaos-mobile-new')})
  assert.equal((await wrong.request(origin+'/app.js')).status,503)
})


test('status refuses a stale cache homepage and never creates the current cache',async()=>{
  const h=harness()
  h.seed('aaos-mobile-prior','/',response('prior','aaos-mobile-prior'))
  const result=await h.status()
  assert.equal(result.reply.ready,false)
  assert.equal(result.reply.verified,0)
  assert.equal(result.reply.required,16)
  assert.equal(result.reply.build,version)
  assert.equal(h.stores.has(version),false)
  assert.equal(h.calls.length,0)
  assert.equal(result.closed,true)
})
test('status reports complete same-build cache, no network or write',async()=>{
  const h=harness()
  await h.install()
  const calls=h.calls.length
  const result=await h.status()
  assert.equal(result.reply.ready,true)
  assert.equal(result.reply.verified,16)
  assert.equal(result.reply.required,16)
  assert.equal(h.calls.length,calls)
  assert.equal(h.stores.get(version).size,16)
})
test('status refuses missing asset or mismatched header despite current homepage',async()=>{
  const h=harness();await h.install()
  h.stores.get(version).delete('/app.js')
  assert.equal((await h.status()).reply.ready,false)
  assert.equal((await h.status()).reply.verified,15)
  h.seed(version,'/app.js',response('other','aaos-mobile-wrong'))
  assert.equal((await h.status()).reply.verified,15)
  assert.equal((await h.status()).reply.ready,false)
})
test('status storage refusal stays unknown and unrelated message is ignored',async()=>{
  const h=harness({failMatch:true})
  assert.equal((await h.status()).reply.ready,false)
  assert.equal((await h.status()).reply.verified,0)
  assert.equal((await h.status('UNKNOWN')).reply,undefined)
  assert.equal(h.calls.length,0)
})

// Execute the actual app.js status function, independently of the full DOM renderer.
const app=readFileSync(new URL('./app.js',import.meta.url),'utf8')
const statusCode=app.slice(app.indexOf('const OFFLINE_CACHE_UNKNOWN='),app.indexOf('function show(route,'))
assert.ok(statusCode.startsWith('const OFFLINE_CACHE_UNKNOWN='))
const fullReply={type:'AAOS_OFFLINE_CACHE_STATUS',build:'aaos-mobile-0123456789abcdef',required:16,verified:16,ready:true}
function appHarness(){
  const pending=[],timers=new Map()
  let counter=0,target={isConnected:true,textContent:''}
  const sw={controller:{postMessage(data,[port]){assert.equal(data.type,'AAOS_OFFLINE_CACHE_STATUS');pending.push(port.reply)}}}
  class Channel{
    constructor(){
      this.port1={onmessage:null,close(){this.onmessage=null}}
      this.port2={reply:data=>this.port1.onmessage?.({data}),close(){}}
    }
  }
  const ctx={assets:false,$:()=>target,navigator:{serviceWorker:sw},MessageChannel:Channel,
    setTimeout(cb){timers.set(++counter,cb);return counter},clearTimeout(id){timers.delete(id)}}
  runInNewContext(statusCode+'\nglobalThis.refresh=refreshOfflineCacheStatus;globalThis.unknown=OFFLINE_CACHE_UNKNOWN;globalThis.ready=OFFLINE_CACHE_READY',ctx)
  return {ctx,sw,pending,timers,target:()=>target,rebuild(){target.isConnected=false;target={isConnected:true,textContent:'new target'}}}
}
test('UI reports readiness only for complete active controller acknowledgement',()=>{
  const h=appHarness()
  h.ctx.refresh();assert.equal(h.target().textContent,h.ctx.unknown)
  h.pending.shift()(fullReply)
  assert.equal(h.target().textContent,h.ctx.ready)
  assert.equal(h.timers.size,0)
  h.ctx.refresh();h.pending.shift()({...fullReply,verified:15})
  assert.equal(h.target().textContent,h.ctx.unknown)
  h.ctx.refresh();h.pending.shift()({...fullReply,build:'unknown'})
  assert.equal(h.target().textContent,h.ctx.unknown)
})
test('UI no controller, post failure and timeout never claim complete',()=>{
  const h=appHarness()
  const old=h.sw.controller;h.sw.controller=null;h.ctx.refresh()
  assert.equal(h.target().textContent,h.ctx.unknown);assert.equal(h.pending.length,0)
  h.sw.controller={postMessage(){throw Error('post refused')}};h.ctx.refresh()
  assert.equal(h.target().textContent,h.ctx.unknown);assert.equal(h.timers.size,0)
  h.sw.controller=old;h.ctx.refresh()
  const late=h.pending.shift();[...h.timers.values()][0]()
  late(fullReply);assert.equal(h.target().textContent,h.ctx.unknown);assert.equal(h.timers.size,0)
})
test('UI old controller, removed node and older request cannot overwrite current status',()=>{
  const h=appHarness()
  h.ctx.refresh();const a=h.pending.shift()
  h.sw.controller={postMessage(data,[port]){h.pending.push(port.reply)}}
  h.ctx.refresh();const b=h.pending.shift()
  b({...fullReply,verified:0,ready:false});a(fullReply)
  assert.equal(h.target().textContent,h.ctx.unknown)
  h.ctx.refresh();const removed=h.pending.shift();h.rebuild();removed(fullReply)
  assert.equal(h.target().textContent,'new target')
  h.ctx.refresh();const older=h.pending.shift();h.ctx.refresh();const newest=h.pending.shift()
  newest({...fullReply,ready:false,verified:0});older(fullReply)
  assert.equal(h.target().textContent,h.ctx.unknown)
})
