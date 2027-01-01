import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import vm from 'node:vm'
import {verifiedNoticeRoute, distributedVisualRoutes, REQUIRED_VISUALS, DISTRIBUTED_VISUALS, VISUAL_SLOTS} from './authority.mjs'
import {renderPortable} from './portable.mjs'

const read=name=>readFileSync(new URL(name,import.meta.url))
const notice=read('NOTICE.txt')
const routes=new Map()
for(const name of ['brand-icon.png','brand-glass.png','wave.webp','arch.webp','city.webp','leaf.webp','pdf.mjs','pdf.worker.mjs'])routes.set('/'+name,['application/octet-stream',Buffer.from('synthetic fixture '+name)])
routes.set('/app.js',['text/javascript',read('app.js')])
routes.set('/app.css',['text/css',read('app.css')])
routes.set('/exchange.js',['text/javascript',Buffer.from('// synthetic fixture')])
routes.set('/',['text/html',Buffer.from('<!doctype html><head><script type="module" src="/app.js"></script></head><body></body>')])
routes.set('/NOTICE.txt',verifiedNoticeRoute(notice))

test('verified NOTICE bytes, strict MIME and fail closed on missing/tampered notice',()=>{
 assert.deepEqual(verifiedNoticeRoute(notice),['text/plain; charset=utf-8',notice])
 assert.throws(()=>verifiedNoticeRoute(null),e=>e.code==='MOBILE_NOTICE_HASH_MISMATCH')
 assert.throws(()=>verifiedNoticeRoute(Buffer.concat([notice,Buffer.from('tamper')])),e=>e.code==='MOBILE_NOTICE_HASH_MISMATCH')
 assert.match(read('authority.mjs').toString(),/routes\.set\('\/NOTICE\.txt', verifiedNoticeRoute\(readCode\(/)
})

test('portable actual renderer includes exact PWA notice bytes and data-only URI',async()=>{
 const html=renderPortable(routes)
 const bundle=JSON.parse(html.match(/globalThis\.AAOS_BUNDLE=(\{[^\n]+\});/)[1])
 const [prefix,encoded]=bundle['NOTICE.txt'].split(',')
 assert.equal(prefix,'data:text/plain; charset=utf-8;base64')
 assert.deepEqual(Buffer.from(encoded,'base64'),notice)
 const response=await fetch(bundle['NOTICE.txt'])
 assert.equal(response.ok,true)
 assert.deepEqual(Buffer.from(await response.arrayBuffer()),notice)
 assert.match(html,/connect-src data: blob:/)
 assert.match(html,/fetch\(asset\('NOTICE\.txt'\)\)/)
 assert.throws(()=>renderPortable(new Map([...routes].filter(([k])=>k!=='/NOTICE.txt'))))
})

test('PWA cache includes NOTICE on install, exact offline content, no unknown external route',async()=>{
 const events={};const cache=new Map();let online=true
 const serviceWorker=read('sw.js').toString()
 const prior=new Set(['aaos-mobile-previous','aaos-mobile-v1','unrelated-app-cache'])
 const scope={
 self:{addEventListener:(name,handler)=>{events[name]=handler},skipWaiting:async()=>{},clients:{claim:async()=>{}},location:{origin:'http://127.0.0.1:4178'}},
 caches:{open:async()=>({addAll:async urls=>{for(const u of urls)cache.set(u,u==='/NOTICE.txt'?notice:Buffer.from(u))},match:async url=>cache.get(url)}),keys:async()=>[...prior],delete:async key=>prior.delete(key)},
 URL,fetch:async()=>{if(!online)throw Error('offline');throw Error('unexpected network')}
 }
 vm.runInNewContext(serviceWorker,scope)
 let ready;events.install({waitUntil:p=>ready=p});await ready
 assert.equal(cache.size,14);assert.deepEqual(cache.get('/NOTICE.txt'),notice)
 events.activate({waitUntil:p=>ready=p});await ready
 assert.deepEqual([...prior],['aaos-mobile-v1','unrelated-app-cache'])
 for(const k of ['lake','sea','night'])assert.ok(!cache.has('/'+k+'.webp'))
 online=false;let response;events.fetch({request:{method:'GET',url:'http://127.0.0.1:4178/NOTICE.txt'},respondWith:p=>response=p})
 assert.deepEqual(await response,notice)
 for(const url of ['https://outside.invalid/NOTICE.txt','http://127.0.0.1:4178/not-allowed.txt','http://127.0.0.1:4178/lake.webp','http://127.0.0.1:4178/sea.webp','http://127.0.0.1:4178/night.webp']){
   response=undefined;events.fetch({request:{method:'GET',url},respondWith:p=>{response=p}})
   assert.equal(response,undefined)
 }
})

test('actual appearance handler sets textContent, toggles and reports fetch error; stale output ignored',async()=>{
 const script=read('app.js').toString()
 assert.match(script,/id="appearance-notice" aria-expanded="false" aria-controls="appearance-notice-text"/)
 const start=script.indexOf("  dialog.onclick=e=>{\n    const id=e.target.closest('button')?.id\n    if(id==='appearance-notice')")
 assert.ok(start>=0)
 const end=script.indexOf("    if(id==='appearance-save')",start)
 const code=script.slice(start,end)+'}'
 const button={setAttribute(k,v){this[k]=v}},output={hidden:true,isConnected:true,textContent:''},dialog={open:true}
 let mode='success'
 const scope={dialog,$:q=>q==='#appearance-notice'?button:output,asset:()=>'/NOTICE.txt',fetch:async()=>mode==='failure'?{ok:false}:{ok:true,text:async()=>notice.toString()}}
 vm.runInNewContext(code,scope)
 const click=()=>dialog.onclick({target:{closest:()=>({id:'appearance-notice'})}})
 click();await new Promise(r=>setImmediate(r))
 assert.equal(button['aria-expanded'],'true');assert.equal(output.textContent,notice.toString())
 click();assert.equal(output.hidden,true);assert.equal(button['aria-expanded'],'false')
 mode='failure';click();await new Promise(r=>setImmediate(r));assert.match(output.textContent,/无法读取/)
 click();mode='success';click();output.isConnected=false;await new Promise(r=>setImmediate(r));assert.equal(output.textContent,'正在读取本机软件许可…')
})

test('license denotes actual scopes and unresolved formal qualification',()=>{
 for(const marker of ['core-js 3.50.0','Copyright 2017 Google Inc. All Rights Reserved.','LICENSE_PDFJS_JBIG2','LICENSE_PDFJS_QCMS','LICENSE_PDFJS_OPENJPEG','Copyright (c) 2026 ArcheAxis Knowledge OS Contributors','Lucide Icons and Contributors','Unknown origin','not a certification'])assert.ok(notice.toString().includes(marker),marker)
})

test('only four active card visual routes are distributed; seven historical source records are unchanged',()=>{
 const all={visuals:new Map(REQUIRED_VISUALS.map(k=>[k,{url:VISUAL_SLOTS[k].url,data:Buffer.from('synthetic '+k)}]))}
 const selected=new Map(distributedVisualRoutes(all))
 assert.equal(all.visuals.size,7)
 assert.equal(selected.size,4)
 assert.deepEqual([...selected.keys()].sort(),['/arch.webp','/wave.webp','/leaf.webp','/city.webp'].sort())
 const source=read('authority.mjs').toString()
 assert.match(source,/for \(const \[url,asset\] of distributedVisualRoutes\(manifest\)\)routes\.set\(url,asset\)/)
 for(const k of ['lake','sea','night'])assert.ok(!selected.has('/'+k+'.webp'))
 all.visuals.delete('wave')
 assert.throws(()=>distributedVisualRoutes(all),e=>e.code==='MOBILE_VISUALS_PENDING')
})
test('portable drops legacy background bytes even when injected routes remain, and refuses retired runtime reference',()=>{
 const expanded=new Map(routes)
 for(const k of ['lake','sea','night'])expanded.set('/'+k+'.webp',['image/webp',Buffer.from('unreachable historical '+k)])
 const html=renderPortable(expanded)
 const bundle=JSON.parse(html.match(/globalThis\.AAOS_BUNDLE=(\{[^\n]+\});/)[1])
 for(const k of DISTRIBUTED_VISUALS)assert.ok(Object.hasOwn(bundle,k+'.webp'))
 for(const k of ['lake','sea','night'])assert.ok(!Object.hasOwn(bundle,k+'.webp'))
 expanded.set('/app.css',['text/css',Buffer.from('x{background:url(/lake.webp)}')])
 assert.throws(()=>renderPortable(expanded),/Retired background reference/)
})

test('actual mobile app and CSS have no reachable retired background path; card mapping stays complete',()=>{
 const app=read('app.js').toString(),css=read('app.css').toString()
 assert.doesNotMatch(app+css,/(?:lake|sea|night)\.webp/i)
 const art=app.match(/const art=i=>\(\{([^}]+)\}\[i\.kind\]\)/)
 assert.ok(art)
 assert.deepEqual([...art[1].matchAll(/(\w+):'(\w+)'/g)].map(m=>m[2]).sort(),[...DISTRIBUTED_VISUALS].sort())
 assert.match(app,/asset\(art\(i\)\+'\.webp'\)/)
 assert.match(app,/const src=f\.kind==='image'&&f\.image\?f\.image:undefined/)
 assert.doesNotMatch(css,/url\(\/(?:lake|sea|night)\.webp\)/i)
})
test('rights ledger retains six unresolved shipped assets and three excluded historical assets, without invented grants',()=>{
 const ledger=JSON.parse(read('MOBILE-RIGHTS-LEDGER.json'))
 assert.equal(ledger.release_status,'HOLD')
 assert.equal(ledger.assets.length,9)
 assert.equal(ledger.assets.filter(r=>r.distribution==='RETAINED_FORMAL_HOLD').length,6)
 assert.deepEqual(ledger.assets.filter(r=>r.distribution==='EXCLUDED_NOT_REACHABLE').map(r=>r.url).sort(),['/lake.webp','/night.webp','/sea.webp'])
 assert.ok(ledger.assets.every(r=>r.transfer_or_relicense_rights==='UNKNOWN' && r.commercial_redistribution_rights==='UNKNOWN'))
 assert.equal(ledger.summary.excluded_source_bytes,4637382)
 assert.equal(ledger.other_rights.inline_glyphs_unknown.length,19)
})
