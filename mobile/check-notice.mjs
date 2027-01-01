import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import vm from 'node:vm'
import {verifiedNoticeRoute, verifiedInstallIconRoute, verifiedInstallManifest, INSTALL_ICONS, distributedVisualRoutes, REQUIRED_VISUALS, DISTRIBUTED_VISUALS, VISUAL_SLOTS} from './authority.mjs'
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
 const build='aaos-mobile-v1'
 const origin='http://127.0.0.1:4178'
 const prior=new Set(['aaos-mobile-previous',build,'unrelated-app-cache'])
 const allowed=['/', '/app.css', '/app.js', '/exchange.js', '/app.webmanifest', '/brand-icon.png',
   ...INSTALL_ICONS.map(icon=>icon.url), '/brand-glass.png',
   ...DISTRIBUTED_VISUALS.map(k=>VISUAL_SLOTS[k].url), '/pdf.mjs', '/pdf.worker.mjs', '/NOTICE.txt']
 const scope={
 self:{addEventListener:(name,handler)=>{events[name]=handler},skipWaiting:async()=>{},clients:{claim:async()=>{}},location:{origin}},
 caches:{open:async()=>({put:async(url,value)=>cache.set(url,value.clone()),match:async url=>cache.get(url)?.clone()}),
   keys:async()=>[...prior],delete:async key=>prior.delete(key)},
 URL,Response,fetch:async(url,options)=>{
   if(!online)throw Error('offline')
   const path=new URL(url).pathname
   assert.ok(allowed.includes(path)&&url===origin+path&&options.redirect==='error')
   const icon=INSTALL_ICONS.find(i=>i.url===path)
   return new Response(path==='/NOTICE.txt'?notice:icon?read(icon.file):Buffer.from(path),
     {headers:{'X-AAOS-Mobile-Build':build}})
 }
 }
 vm.runInNewContext(serviceWorker,scope)
 let ready;events.install({waitUntil:p=>ready=p});await ready
 assert.deepEqual([...cache.keys()].sort(),[...allowed].sort())
 assert.equal(cache.size,16)
 assert.deepEqual(Buffer.from(await cache.get('/NOTICE.txt').clone().arrayBuffer()),notice)
 for(const icon of INSTALL_ICONS)assert.deepEqual(Buffer.from(await cache.get(icon.url).clone().arrayBuffer()),read(icon.file))
 events.activate({waitUntil:p=>ready=p});await ready
 assert.deepEqual([...prior],[build,'unrelated-app-cache'])
 for(const k of ['lake','sea','night'])assert.ok(!cache.has('/'+k+'.webp'))
 online=false;let response;events.fetch({request:{method:'GET',url:origin+'/NOTICE.txt'},respondWith:p=>response=p})
 assert.deepEqual(Buffer.from(await (await response).arrayBuffer()),notice)
 for(const icon of INSTALL_ICONS){
   let reply;events.fetch({request:{method:'GET',url:origin+icon.url},respondWith:p=>reply=p})
   assert.deepEqual(Buffer.from(await (await reply).arrayBuffer()),read(icon.file))
 }
 for(const url of ['https://outside.invalid/NOTICE.txt',origin+'/not-allowed.txt',origin+'/lake.webp',origin+'/sea.webp',origin+'/night.webp',origin+'/brand-icon-192.png?x=1']){
   response=undefined;events.fetch({request:{method:'GET',url},respondWith:p=>{response=p}})
   assert.equal(response,undefined)
 }
})

test('install sizes are pinned exact user brand derivatives and manifest matches both',()=>{
 const manifest=read('app.webmanifest')
 assert.deepEqual(verifiedInstallManifest(manifest),['application/manifest+json',manifest])
 const json=JSON.parse(manifest)
 assert.deepEqual(json.icons.map(i=>i.sizes).sort(),['192x192','512x512','639x639'])
 for(const icon of INSTALL_ICONS){
   const data=read(icon.file)
   assert.deepEqual(verifiedInstallIconRoute(icon,data),['image/png',data])
   assert.deepEqual([data.readUInt32BE(16),data.readUInt32BE(20)],[icon.size,icon.size])
   assert.throws(()=>verifiedInstallIconRoute(icon,Buffer.concat([data,Buffer.from('x')])),e=>e.code==='INSTALL_ICON_MISMATCH')
   assert.ok(json.icons.some(i=>i.src===icon.url&&i.sizes===icon.size+'x'+icon.size&&i.type==='image/png'))
 }
 const withInstallIcons=new Map(routes)
 for(const icon of INSTALL_ICONS)withInstallIcons.set(icon.url,verifiedInstallIconRoute(icon,read(icon.file)))
 const portable=JSON.parse(renderPortable(withInstallIcons).match(/globalThis\.AAOS_BUNDLE=(\{[^\n]+\});/)[1])
 for(const icon of INSTALL_ICONS)assert.ok(!Object.hasOwn(portable,icon.file),'portable uses only original brand')
 json.icons.pop()
 assert.throws(()=>verifiedInstallManifest(Buffer.from(JSON.stringify(json))),e=>e.code==='INSTALL_MANIFEST_MISMATCH')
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
