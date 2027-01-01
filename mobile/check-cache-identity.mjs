import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {runInNewContext} from 'node:vm'

const code=readFileSync(new URL('./sw.js',import.meta.url),'utf8')
const origin='http://127.0.0.1:4178'
const version='aaos-mobile-fixture-test'
const header='X-AAOS-Mobile-Build'
const response=(body='ok',build=version)=>new Response(body,{headers:{[header]:build}})

function harness({backend=async()=>response(),failPut=false,failOpen=false}={}){
  const stores=new Map(),listeners=new Map(),calls=[]
  let skipped=0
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
    async keys(){return [...stores.keys()]},
    async delete(key){return stores.delete(key)},
  }
  const self={
    location:{origin},addEventListener(name,fn){listeners.set(name,fn)},
    async skipWaiting(){skipped++},clients:{async claim(){}},
  }
  const fetch=async(url,options)=>{calls.push({url,options});return backend(url,options)}
  runInNewContext(code.replace('aaos-mobile-v1',version),{self,caches,fetch,URL,Response,Error})
  return {
    stores,calls,seed,skipped:()=>skipped,
    install(){let result;listeners.get('install')({waitUntil(p){result=p}});return result},
    request(url,method='GET'){let result;listeners.get('fetch')({request:{url,method},respondWith(p){result=p}});return result},
  }
}

test('installation verifies every response before caching a coherent build',async()=>{
  const h=harness()
  await h.install()
  assert.equal(h.stores.get(version).size,14)
  assert.equal(h.skipped(),1)
  assert.equal(h.calls.length,14)
  assert.ok(h.calls.every(c=>c.options.cache==='no-store'&&c.options.mode==='same-origin'&&c.options.redirect==='error'))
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
