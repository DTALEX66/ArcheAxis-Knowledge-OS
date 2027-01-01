// Independent browser gate using the served PWA.
// No Core executable, no desktop receipt or source admission claim.
import {chromium} from 'playwright-core'
import {execFileSync} from 'node:child_process'
import {root,python,browserOptions,qaRoot,qaProfile} from './check-env.mjs'
import {prepare,receive,state0,sha,raw,cues} from './exchange.js'
import {join} from 'node:path'
import {readFileSync,writeFileSync,mkdirSync,existsSync} from 'node:fs'
import {createHash} from 'node:crypto'
import {buildRoutes} from './authority.mjs'
import assert from 'node:assert/strict'
const out=process.env.AAOS_MOBILE_QA_OUT||join(qaRoot,'mobile-browser-only-'+Date.now())
assert.ok(!existsSync(out));mkdirSync(out,{recursive:true})
execFileSync(python,[join(root,'mobile/fixture.py'),out])
const digest=b=>createHash('sha256').update(b).digest('hex')
const sourceSnapshot=()=>{
 const mobileDir=join(root,'mobile'),contract=buildRoutes({designRoot:root,mobileDir})
 const files=['index.html','app.css','app.js','exchange.js','app.webmanifest','sw.js','server.mjs','authority.mjs','portable.mjs','assets.manifest.json','package-lock.json']
 return {build:contract.build,routes:Object.fromEntries([...contract.routes].map(([url,[type,data]])=>[url,{type,bytes:data.length,sha256:digest(data)}])),files:Object.fromEntries(files.map(name=>[name,digest(readFileSync(join(mobileDir,name)))]))}
}
const report={scope:'REAL_CHROMIUM_MOBILE_PWA_NO_CORE_NO_REAL_DEVICE',source:execFileSync('git',['rev-parse','HEAD'],{cwd:root,encoding:'utf8'}).trim(),tree:execFileSync('git',['rev-parse','HEAD^{tree}'],{cwd:root,encoding:'utf8'}).trim(),
 node:process.version,playwright:'1.56.1',events:[],shots:[],visualReds:[],errors:[],external:[],http:[],boundary:'synthetic legitimate aaos.target/1 only; no Core, receipt, admission, cross-host sync or device claim'}
report.sourceBytes=sourceSnapshot()
const flush=()=>writeFileSync(join(out,'receipt.json'),JSON.stringify(report,null,2))
const record=(tag,info={})=>{report.events.push({tag,info});flush();console.log(tag)}
const port=process.env.PORT||'4187';process.env.PORT=port
const {server}=await import('./server.mjs'),origin='http://127.0.0.1:'+port+'/'
await new Promise((resolve,reject)=>server.listening?resolve():server.once('listening',resolve).once('error',reject))
let ctx,p,closed=false
const allowed=new Set(['home','resources','learn','collect','resource-filter','resource-layout','resource-open','local-page','local-top',
 'resource-new-group','resource-remove','resource-clear','resource-close','resource-apply','resource-read','resource-star','resource-tags','resource-member','resource-create','queue','search','device','theme','back','read','capture','clear-capture-files','import','export','original','resume','prev','next','bookmark','reconcile-request','redraft','resend'])
async function launch(offline=false,profile='default'){
 ctx=await chromium.launchPersistentContext(qaProfile(profile),{...browserOptions(),headless:true,viewport:{width:390,height:844},isMobile:true,hasTouch:true,deviceScaleFactor:1,offline,locale:'zh-CN',acceptDownloads:true,
 args:['--no-sandbox','--disable-dev-shm-usage','--disable-background-networking','--disable-component-update','--no-default-browser-check','--disable-sync','--no-proxy-server','--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1']})
 report.chrome=ctx.browser().version();ctx.setDefaultTimeout(10000);p=ctx.pages()[0]||await ctx.newPage()
 // Observe all requests including service worker and block non-loopback routes.
 ctx.on('request',r=>{if(/^https?:/.test(r.url())&&!r.url().startsWith(origin))report.external.push(r.url())})
 await ctx.route('**/*',route=>/^https?:/.test(route.request().url())&&!route.request().url().startsWith(origin)?route.abort():route.continue())
 p.on('pageerror',e=>report.errors.push(String(e)))
 p.on('response',r=>{if(r.status()>=400)report.http.push([r.status(),r.url()])})
 await p.goto(origin);await p.locator('h1').waitFor()
}
const visible=s=>p.getByText(s,{exact:false}).first().waitFor()
const btn=a=>p.locator('[data-a="'+a+'"]').first()
async function act(a){await btn(a).waitFor({state:'visible'});await btn(a).click();if(a==='theme'){const black=await p.locator('html').getAttribute('data-theme')==='dark';await p.locator('#appearance-mode').selectOption(black?'white':'black');await p.locator('#appearance-save').click();await p.locator('#appearance-dialog').waitFor({state:'hidden'});await p.waitForFunction(()=>document.documentElement.dataset.mobileWallpaperReady==='true')}}
async function hit(loc){
 await loc.scrollIntoViewIfNeeded()
 const g=await loc.evaluate(e=>{const r=e.getBoundingClientRect(),x=r.left+r.width/2,y=r.top+r.height/2,v=document.elementFromPoint(x,y);return {rect:r.toJSON(),viewport:[innerWidth,innerHeight],hit:!!v&&(v===e||e.contains(v)),whole:r.left>=0&&r.right<=innerWidth+1&&r.top>=0&&r.bottom<=innerHeight+1}})
 assert.ok(g.hit&&g.whole,JSON.stringify(g));return g
}
// Use the actual live region and computed rectangles, not merely pointer hit.
// A pointer-transparent fixed toast can obscure content while passing click tests.
const noticeGeometry=()=>p.evaluate(()=>{
 const toast=document.querySelector('#toast'),main=document.querySelector('main'),nav=document.querySelector('nav'),header=document.querySelector('header')
 const rect=e=>e.getBoundingClientRect().toJSON(),style=getComputedStyle(toast)
 return {text:toast.textContent,role:toast.getAttribute('role'),ariaLive:toast.getAttribute('aria-live'),position:style.position,
  toast:rect(toast),main:rect(main),nav:rect(nav),header:rect(header),navVisible:getComputedStyle(nav).display!=='none',
  viewport:[innerWidth,innerHeight],scroll:[main.scrollTop,main.scrollHeight,main.clientHeight],noticeScroll:[toast.scrollHeight,toast.clientHeight]}
})
const noticeFlow=g=>g.role==='status'&&g.ariaLive==='polite'&&g.main.height>0&&
 (!g.text?g.toast.height<=.5:
  !['absolute','fixed'].includes(g.position)&&g.toast.height>0&&g.main.bottom<=g.toast.top+1&&
  g.toast.left>=-1&&g.toast.right<=g.viewport[0]+1&&g.toast.bottom<=(g.navVisible?g.nav.top:g.viewport[1])+1)
const noticeBusiness=()=>p.evaluate(async()=>{
 const s=await(await import('/exchange.js')).readState()
 return {seq:s.seq,ops:s.ops.map(o=>[o.id,o.digest,o.progress,o.items.map(i=>i.sha256)]),mark:s.mark,notes:s.notes,target:s.target}
})
async function proveLiveNotice(name,width,height=width===320?700:844,{reader=false,expire=false}={}){
 await p.setViewportSize({width,height})
 if(expire)await p.waitForFunction(()=>document.querySelector('#toast').textContent==='',null,{timeout:7000})
 const before=await noticeGeometry(),business=await noticeBusiness(),mode=await p.locator('html').getAttribute('data-theme')
 // Actually save the present appearance. Do not inject a fake toast, change a
 // business field, toggle modes or create a new note to exercise the notice.
 const opener=btn('theme'),openerName=await opener.getAttribute('aria-label')
 assert.equal(openerName,'外观设置');assert.equal(await opener.getAttribute('aria-haspopup'),'dialog')
 await opener.focus();await opener.press('Enter')
 await p.getByRole('dialog',{name:'外观'}).waitFor({state:'visible'})
 assert.ok(await p.evaluate(()=>document.querySelector('#appearance-dialog').contains(document.activeElement)))
 await p.keyboard.press('Tab')
 assert.ok(await p.evaluate(()=>document.querySelector('#appearance-dialog').contains(document.activeElement)))
 await p.locator('#appearance-save').click()
 await p.locator('#appearance-dialog').waitFor({state:'hidden'})
 await p.waitForFunction(()=>document.activeElement===document.querySelector('header [data-a="theme"]'))
 await p.waitForFunction(()=>document.querySelector('#toast').textContent==='已保存本机外观')
 const visible=await noticeGeometry()
 assert.ok(visible.noticeScroll[0]<=visible.noticeScroll[1]+1,'short live message must be fully visible')
 assert.equal(visible.navVisible,!reader)
 assert.ok(noticeFlow(visible),JSON.stringify(visible))
 // The currently required real end control stays fully readable and tappable
 // inside main, even while the allocated status row is visible.
 const last=reader?btn('bookmark'):p.locator('main [data-a="import"]').last()
 const lastHit=await hit(last),during=await noticeGeometry()
 assert.ok(during.text&&noticeFlow(during),JSON.stringify(during))
 assert.ok(lastHit.rect.top>=during.main.top-1&&lastHit.rect.bottom<=during.main.bottom+1,JSON.stringify({lastHit,during}))
 assert.deepEqual(await noticeBusiness(),business,'appearance notice must not write local business state')
 assert.equal(await p.locator('html').getAttribute('data-theme'),mode)
 let after=null
 if(expire){
  await p.waitForFunction(()=>document.querySelector('#toast').textContent==='',null,{timeout:7000})
  after=await noticeGeometry()
  assert.ok(noticeFlow(after)&&Math.abs(after.main.height-before.main.height)<=1&&Math.abs(after.nav.top-before.nav.top)<=1,JSON.stringify({before,after}))
  assert.deepEqual(await noticeBusiness(),business)
 }
 record('actual appearance notice flow · '+name,{width,height,reader,visible,lastHit,during,before,after,openerName,dialogFocusAndReturn:true,physicalKeyboard:false})
}
// Hit testing alone missed a painted-but-empty rail on a cold 320px resize.
// Read only the label and icon boxes of the exact screenshot under review.
async function tabInk(p,buffer){
  return p.evaluate(async encoded=>{
    const img=await createImageBitmap(new Blob([Uint8Array.from(atob(encoded),c=>c.charCodeAt(0))],{type:'image/png'}))
    const canvas=document.createElement('canvas')
    canvas.width=img.width;canvas.height=img.height
    const ctx=canvas.getContext('2d',{willReadFrequently:true})
    ctx.drawImage(img,0,0);img.close()
    const sx=canvas.width/innerWidth,sy=canvas.height/innerHeight
    return [...document.querySelectorAll('body>nav button')].map(button=>{
      const r=button.getBoundingClientRect(), icon=button.querySelector('svg').getBoundingClientRect()
      const range=document.createRange()
      range.selectNodeContents(button.lastChild)
      const label=range.getBoundingClientRect()
      const details=[label,icon].map(d=>{
        if(!d.width||!d.height)return 0
        const {data}=ctx.getImageData(Math.floor(d.x*sx),Math.floor(d.y*sy),Math.ceil(d.width*sx),Math.ceil(d.height*sy))
        const light=[]
        for(let j=0;j<data.length;j+=4)light.push(.2126*data[j]+.7152*data[j+1]+.0722*data[j+2])
        light.sort((a,b)=>a-b)
        return Math.round(light[Math.floor(light.length*.96)]-light[Math.floor(light.length*.04)])
      })
      return {key:button.dataset.a,ink:details,hit:button.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2))}
    })
  },buffer.toString('base64'))
}
async function shot(name,width=390){
 await p.setViewportSize({width,height:width===320?700:844})
 await p.evaluate(async()=>{await document.fonts.ready;await Promise.all([...document.images].map(i=>i.decode()));document.querySelector('main')?.scrollTo(0,0);window.scrollTo(0,0)})
 await p.waitForTimeout(130)
 // Actual logo bytes, aspect and no collision, same original check.mjs guard.
 const logo=await p.locator('header .brand .aaos-brand-mark').evaluate(async img=>{
  const rect=img.getBoundingClientRect(),tools=document.querySelector('.tools').getBoundingClientRect(),head=document.querySelector('header').getBoundingClientRect(),back=document.querySelector('header [data-a="back"]')?.getBoundingClientRect()
  const buf=await(await fetch(img.src)).arrayBuffer(),hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',buf)),b=>b.toString(16).padStart(2,'0')).join('')
  return {hash,theme:document.documentElement.dataset.theme,width:rect.width,height:rect.height,fits:rect.left>=(back?.right??head.left)-.5&&rect.right<=tools.left+.5&&rect.top>=head.top-.5&&rect.bottom<=head.bottom+.5,filter:getComputedStyle(img).filter,clear:[img,img.parentElement].every(el=>{const s=getComputedStyle(el);return s.backgroundColor==='rgba(0, 0, 0, 0)'&&s.backgroundImage==='none'&&s.boxShadow==='none'&&!el.hasAttribute('data-aaos-wall-readable')})}
 })
 const g=await p.evaluate(()=>{
  const r=e=>e.getBoundingClientRect(),shown=e=>{const s=getComputedStyle(e),a=r(e);return !!e.getClientRects().length&&a.width>0&&a.height>0&&s.display!=='none'&&s.visibility!=='hidden'&&s.pointerEvents!=='none'}
  const actions=[...document.querySelectorAll('[data-a]')].filter(shown).map(e=>({a:e.dataset.a,tag:e.tagName,text:(e.getAttribute('aria-label')||e.innerText||'').slice(0,72),width:r(e).width,height:r(e).height,disabled:e.disabled===true}))
  const active=[...document.querySelectorAll('button:not(:disabled),input:not([type=hidden]):not([type=file]):not(:disabled),select:not(:disabled),textarea:not(:disabled),summary')].filter(shown).map(e=>({a:e.dataset.a||e.id||e.tagName,text:(e.getAttribute('aria-label')||e.innerText||'').slice(0,55),width:r(e).width,height:r(e).height}))
  const main=document.querySelector('main'),nav=document.querySelector('nav'),cards=[...document.querySelectorAll('.cards .card')].map(e=>{const q=t=>r(e.querySelector(t));return [r(e).bottom,q('img').top,q('strong').top,q('small').bottom]})
  return {viewport:[innerWidth,innerHeight],scrollWidth:document.documentElement.scrollWidth,theme:document.documentElement.dataset.theme,page:document.body.dataset.page,header:r(document.querySelector('header')).toJSON(),nav:r(nav).toJSON(),navVisible:shown(nav),tabs:[...nav.querySelectorAll('button')].map(e=>[e.dataset.a,e.textContent]),main:r(main).toJSON(),mainScroll:[main.scrollHeight,main.clientHeight],actions,active,cards}
 })
 const small=g.active.filter(x=>x.width<43.5||x.height<43.5)
 const unknown=g.actions.filter(x=>!allowed.has(x.a.split(':')[0]))
 const equalCards=g.cards.length!==2||g.cards[0].every((y,i)=>Math.abs(y-g.cards[1][i])<=.5)
 const nAction=a=>g.actions.filter(x=>x.a===a).length
 const uniqueEntrances=nAction('search')<=1&&nAction('device')<=1&&(g.page!=='home'||(nAction('search')===1&&nAction('device')===1))
 const checks={fourTabs:JSON.stringify(g.tabs)===JSON.stringify([['home','工作台'],['resources','我的资源'],['learn','资料库'],['collect','收集']]),samePageSearchDeviceUnique:uniqueEntrances,sameBrand:logo.hash==='605334d1398f3224aa84f696ed606d84fd562be680fd83b5f84b8bf561a85e3f',brandGeometry:logo.fits&&logo.width>=142&&Math.abs(logo.height-logo.width*557/1772)<1,themeFilter:logo.filter==='none',transparentLogo:logo.clear,noHorizontalOverflow:g.viewport[0]===width&&g.scrollWidth===width,all44px:small.length===0,onlySupportedActions:unknown.length===0,equalCards}
 const notice=await noticeGeometry()
 checks.liveNoticeNoOverlap=noticeFlow(notice)
 const png=await p.screenshot({path:join(out,name+'.png'),animations:'disabled'})
 const rail=g.page==='reader'?[]:await tabInk(p,png)
 checks.paintedTabs=g.page==='reader'||(rail.length===4&&rail.every(tab=>tab.hit&&tab.ink.every(value=>value>=32)))
 const item={name,width,logo,geometry:g,small,unknown,checks,notice,rail}
 report.shots.push(item);for(const [key,value] of Object.entries(checks))if(!value)report.visualReds.push({name,width,key})
 assert.ok(checks.sameBrand,'authority logo hash changed')
 flush()
 assert.ok(checks.paintedTabs,'Missing rendered tab content '+name+' '+JSON.stringify(rail))
}
async function closeServer(){if(!closed){await new Promise(r=>server.close(r));closed=true}}
async function download(action,name){
 const event=p.waitForEvent('download');await act(action);const file=await event,path=join(out,name||file.suggestedFilename());await file.saveAs(path);return readFileSync(path)
}
const PDF='潮汐观测手册.pdf',SRT='月球引力与潮汐.srt',notePdf='合成PDF第2页的本机笔记。',noteSrt='合成字幕第二条的本机笔记。'
const srtText=()=>p.locator('blockquote').first().textContent()
const packetTarget={ticket:'2'.repeat(32),workspace_id:'1'.repeat(32),restore_epoch:'initial'}
// A separate local profile exercises real file selection and IndexedDB writes.
// Keep the routine check small. Set AAOS_MOBILE_1000=1 for the full 125 batches.
async function verifyPagedLists(){
 await launch(false,'paging')
 await p.waitForFunction(()=>!!navigator.serviceWorker.controller)
 await ctx.setOffline(true)
 await p.setViewportSize({width:320,height:700})
 const count=process.env.AAOS_MOBILE_1000==='1'?1000:56
 for(let n=0;n<count;n+=8){
  await act('collect')
  const files=Array.from({length:8},(_,j)=>{
   const id=String(n+j+1).padStart(4,'0')
   return {name:'离线观测 '+id+'.srt',mimeType:'text/plain',buffer:Buffer.from('1\n00:00:00,000 --> 00:00:01,000\n记录 '+id+'\n')}
  })
  await p.locator('#files').setInputFiles(files)
  await act('capture')
  await p.locator('body[data-page=queue]').waitFor()
 }
 const pages={}
 for(const [scope,rows,limit] of [['queue','article .row',48],['learn','#results .row',24],['search','#results .row',24],['resources','.resource-tile',24]]){
  if(scope!=='queue')await act(scope)
  const picker=p.locator('select[data-range="'+scope+'"]'),tiles=p.locator(rows)
  await picker.waitFor()
  const total=Math.ceil(count/limit)
  assert.equal(await picker.locator('option').count(),total)
  const seen=new Set()
  for(let i=0;i<total;i++){
   if(i){
    await act('local-page:'+scope+':'+i)
    await p.waitForFunction(([selector,index])=>document.querySelector(selector)?.value===String(index),
      ['select[data-range="'+scope+'"]',i])
   }
   assert.equal(await tiles.count(),Math.min(count-i*limit,limit))
   for(const title of await tiles.locator('strong').allTextContents())seen.add(title)
   assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth),320)
  }
  assert.equal(seen.size,count)
  pages[scope]=total
  const next=btn('local-page:'+scope+':'+total)
  assert.ok(await next.isDisabled())
  await act('local-top:'+scope)
  assert.ok(await picker.evaluate(el=>el===document.activeElement))
  if(scope==='resources'){
   await act('resource-layout')
   assert.equal(await picker.inputValue(),String(total-1))
   await shot('offline-resources-last-page',320)
   await tiles.last().click();await act('resource-read')
  }else await tiles.last().click()
  await p.locator('.reader-title').waitFor()
  await act('back');await picker.waitFor()
  assert.equal(await picker.inputValue(),String(total-1))
  assert.ok(await tiles.last().evaluate(el=>el===document.activeElement))
 }
 await p.fill('#resource-search','观测 0005')
 await p.waitForFunction(()=>document.querySelectorAll('.resource-tile').length===1)
 assert.equal(await p.locator('[data-range]').count(),0)
 assert.ok((await p.locator('.resource-tile').innerText()).includes('0005'))
 record('Offline paging, each title once, fixed page size, grid, reading return and search reset',{count,pages})
 await ctx.close();ctx=null
}
try{
 await verifyPagedLists()
 await launch()
 await p.waitForFunction(()=>!!navigator.serviceWorker.controller)
 record('actual service worker active',await p.evaluate(async()=>({controlled:!!navigator.serviceWorker.controller,caches:await caches.keys()})))
 for(const mode of ['dark','light']){
  if(await p.locator('html').getAttribute('data-theme')!==mode)await act('theme')
  for(const w of [320,390,430]){
   await shot('home-empty-'+mode+'-'+w,w)
   if(w===320){
    const last=p.locator('main [data-a=import]').last(),before=await p.locator('main').evaluate(e=>({top:e.scrollTop,height:e.scrollHeight,client:e.clientHeight}))
    const firstView=await last.evaluate(e=>e.getBoundingClientRect().bottom<=e.closest('main').getBoundingClientRect().bottom+1)
    assert.ok(firstView,'Empty home clips final transfer action at 320×700 '+mode)
    const full=await hit(last)
    const g=await last.evaluate(e=>{const r=e.getBoundingClientRect(),nav=document.querySelector('nav'),n=nav.getBoundingClientRect();return {bottom:r.bottom,navTop:n.top,navVisible:getComputedStyle(nav).display!=='none',mainTop:e.closest('main').scrollTop}})
    assert.ok(!g.navVisible||g.bottom<=g.navTop+1,JSON.stringify(g))
    const event=p.waitForEvent('filechooser');await last.click();const chooser=await event;await chooser.setFiles([])
    record('320 home actual last import full hit and real chooser '+mode,{before,firstView,hit:full,after:g})
   }
  }
 }
 // Three explicit real status lifecycles, normal-sized home and all existing
 // 4 navigation entries. The last checks natural expiry and the exact main box.
 for(const w of [320,390,430])await proveLiveNotice('home-'+w,w,undefined,{expire:w===430})
 await act('theme');await act('collect');await shot('collect-dark-390')
 await p.locator('#files').setInputFiles([join(out,PDF),join(out,SRT)])
 await act('capture');await visible('手机已保存 · 待发');await p.waitForTimeout(500)
 await shot('queue-originals-dark-390');await shot('queue-originals-dark-320',320)
 // Actual single search entry, typed exact text, filtered list, theme and window
 // changes on the live page. Separate reader-return preservation measurement.
 await act('home');assert.equal(await p.locator('[data-a=search]:visible').count(),1)
 await act('search');const q=p.locator('#query');await q.fill('月球引力')
 assert.equal(await q.inputValue(),'月球引力')
 assert.equal(await p.locator('#results [data-a^="read:"]').count(),1)
 assert.match(await p.locator('#results').innerText(),/月球引力与潮汐/)
 assert.equal(await p.locator('[data-a=search]:visible').count(),0)
 await shot('search-typed-dark-320',320);await act('theme');await shot('search-typed-light-390')
 assert.equal(await q.inputValue(),'月球引力');assert.equal(await p.locator('#results [data-a^="read:"]').count(),1)
 await p.locator('#results [data-a^="read:"]').first().click();await visible('第 1 条字幕');await act('back')
 const returnedQuery=await p.locator('#query').inputValue(),returnedRows=await p.locator('#results [data-a^="read:"]').count()
 record('actual local search query retained during filtering/theme/resize; reader return measured',{typed:'月球引力',returnedQuery,returnedRows,retainedAcrossReader:returnedQuery==='月球引力'&&returnedRows===1})
 if(returnedQuery!=='月球引力'||returnedRows!==1)report.visualReds.push({name:'search-reader-back',key:'searchReaderReturnRetention',returnedQuery,returnedRows})
 await act('home');await act('queue');await act('theme')
 const pdfrow=p.locator('.row').filter({hasText:'潮汐观测手册'}).first()
 await pdfrow.click();await visible('原件 · 第 1 / 2 页');await act('next');await visible('原件 · 第 2 / 2 页')
 const pixel=await p.locator('main canvas').evaluate(e=>{const c=e.getContext('2d'),d=c.getImageData(0,0,e.width,e.height).data;let ink=0;for(let i=0;i<d.length;i+=4)if(d[i+3]&&Math.min(d[i],d[i+1],d[i+2])<200)ink++;return {width:e.width,height:e.height,ink}})
 assert.ok(pixel.width>0&&pixel.height>0&&pixel.ink>100)
 await p.locator('#annotation').fill(notePdf);const pdfHit=await hit(btn('bookmark'));await act('bookmark');await visible('上次读到')
 await p.reload();await act('resume');await visible('原件 · 第 2 / 2 页');assert.equal(await p.inputValue('#annotation'),notePdf)
 await shot('pdf-page2-dark-390');await shot('pdf-page2-dark-320',320);await act('theme');await shot('pdf-page2-light-430',430)
 // The reader has no bottom navigation. Verify at its real fixed page-2
 // note, including a shorter viewport (not a physical OS keyboard).
 for(const w of [320,390,430])await proveLiveNotice('pdf-reader-'+w,w,undefined,{reader:true})
 await proveLiveNotice('pdf-reader-short-viewport',320,460,{reader:true,expire:true})
 assert.equal(await p.inputValue('#annotation'),notePdf);await visible('原件 · 第 2 / 2 页')
 record('actual PDF rendered and exact page2/note after reload',{pixel,pdfHit,sha:digest(readFileSync(join(out,PDF)))})
 await ctx.close();ctx=null;await closeServer()
 await launch(true);await act('resume');await visible('原件 · 第 2 / 2 页');assert.equal(await p.inputValue('#annotation'),notePdf)
 record('PDF exact cold profile restart OFFLINE after HTTP server stopped')
 await act('home');await act('queue')
 const srtrow=p.locator('.row').filter({hasText:'月球引力与潮汐'}).first()
 await srtrow.click();await visible('第 1 条字幕');assert.match(await srtText(),/🌊 e\u0301/)
 await act('next');await visible('第 2 条字幕');await visible('00:00:26.500')
 assert.match(await srtText(),/🌊 e\u0301/);await p.locator('#annotation').fill(noteSrt)
 const srtHit=await hit(btn('bookmark'));await act('bookmark');await visible('上次读到');await ctx.close();ctx=null
 await launch(true);await act('resume');await visible('第 2 条字幕');await visible('00:00:26.500')
 assert.equal(await p.inputValue('#annotation'),noteSrt);assert.match(await srtText(),/🌊 e\u0301/)
 await shot('srt-second-light-390');await shot('srt-second-light-320',320);await act('theme');await shot('srt-second-dark-430',430)
 record('SRT exact ordinal2/time26.500/CJK + combining note cold offline',{srtHit,sourceSha:digest(readFileSync(join(out,SRT)))})
 await act('home');await act('device');await shot('unpaired-offline-device-390')
 await visible('当前未直连');await visible('尚未指定工作区')
 assert.equal(await p.getByText('工作区详情',{exact:true}).count(),0)
 record('unpaired actual no target and desktop status unknown')
 const target={format:'aaos.target/1',target:packetTarget}
 await p.locator('#exchange').setInputFiles({name:'synthetic-target.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(target))})
 await visible('已记住工作区');await act('device')
 await visible('当前未直连');await visible('已记住工作区')
 const detail=p.locator('details').filter({has:p.getByText('工作区详情',{exact:true})})
 assert.equal(await detail.count(),1);assert.equal(await detail.getAttribute('open'),null)
 assert.ok(!(await detail.innerText()).includes(packetTarget.workspace_id))
 await detail.locator('summary').click();assert.ok((await detail.innerText()).includes(packetTarget.workspace_id));assert.match(await detail.innerText(),/initial/)
 await shot('synthetic-target-details-open-390')
 record('actual synthetic target details only explicit disclosure, not a real desktop connection',{target:packetTarget,desktopConnection:false})
 await act('queue')
 const exportId=await p.locator('[data-a^="export:"]').first().getAttribute('data-a')
 assert.ok(exportId);const wire=await download(exportId,'capture.aaoshandoff'),packet=JSON.parse(wire)
 assert.equal(packet.format,'aaoshandoff/1');assert.deepEqual(packet.target,packetTarget);assert.equal(packet.items.length,2);assert.equal(packet.progress,null)
 for(const file of [PDF,SRT]){
  const item=packet.items.find(i=>i.name===file);assert.ok(item);assert.equal(item.sha256,digest(readFileSync(join(out,file))));assert.deepEqual(Buffer.from(raw(item)),readFileSync(join(out,file)))
 }
 const proof=structuredClone(state0);await receive(proof,target)
 const draft={id:packet.operation_id,items:packet.items,progress:packet.progress,copies:[]}
 const expected=await prepare(draft,proof.target)
 assert.deepEqual(Buffer.from(expected),wire);assert.equal(draft.digest,digest(wire));assert.equal(await sha(raw(packet.items[0])),packet.items[0].sha256)
 const sr=packet.items.find(i=>i.kind==='srt'),entries=cues(sr);assert.equal(entries.length,2);assert.equal(entries[1].locator.start_ms,26500)
 await p.reload();await act('queue');const replay=await download(exportId,'capture-replay.aaoshandoff');assert.deepEqual(wire,replay)
 await shot('reference-exported-queue-dark-390')
 const receiptDetail=p.locator('details').filter({has:p.getByText('交接记录',{exact:true})})
 assert.equal(await receiptDetail.count(),1);assert.equal(await receiptDetail.getAttribute('open'),null)
 assert.ok(!(await receiptDetail.innerText()).includes(packet.operation_id))
 await receiptDetail.locator('summary').click();assert.ok((await receiptDetail.innerText()).includes(packet.operation_id));assert.match(await receiptDetail.innerText(),/尚未带回/)
 await shot('exported-operation-details-open-390')
 record('actual export details reveal operation only on explicit disclosure, no desktop receipt')
 record('actual offline export and byte-identical retry, JS contract only, no Core receive',{operation:packet.operation_id,sha:digest(wire),items:packet.items.map(({name,sha256,size})=>({name,sha256,size})),progress:packet.progress,replayIdentical:true})
 // Real PWA still offline, two originals and two saved annotations. Inspecting
 // a list does not write business state, start reading or create a handoff.
 const business=()=>p.evaluate(async()=>{
   const s=await (await import('/exchange.js')).readState()
   return {seq:s.seq,ops:s.ops.map(o=>[o.id,o.digest,o.progress,o.items.map(i=>i.sha256)]),
     mark:s.mark,notes:s.notes,sourceCount:s.ops.filter(o=>o.sources).length,target:s.target}
 })
 const beforeList=await business()
 let dialog=p.locator('#resource-dialog')
 const closeDialog=()=>dialog.waitFor({state:'hidden'})
 const section=value=>p.locator('#resource-section').selectOption(value)
 const expectCount=async n=>p.waitForFunction(n=>document.querySelectorAll('.resource-tile').length===n,n)
 await act('resources');await expectCount(4)
 assert.equal(await p.locator('nav [aria-current=page]').innerText(),'我的资源')
 assert.equal(await p.locator('nav [aria-current=page] svg rect').count(),4)
 for(const w of [320,390,430]){
   await shot('resources-list-'+w,w)
   const fits=await p.locator('#resource-search').evaluate(input=>{
     const css=getComputedStyle(input),ctx=document.createElement('canvas').getContext('2d')
     ctx.font=css.font||css.fontSize+' '+css.fontFamily
     return ctx.measureText(input.placeholder).width<=input.clientWidth-parseFloat(css.paddingLeft)-parseFloat(css.paddingRight)-24
   })
   assert.ok(fits,'Resource search hint clipped at '+w)
 }
 await act('resource-layout')
 for(const w of [430,390,320])await shot('resources-grid-'+w,w)
 assert.equal(await p.locator('.resource-list').getAttribute('data-columns'),'2')
 assert.equal(await p.locator('.resource-list').evaluate(el=>getComputedStyle(el).gridTemplateColumns.split(/\s+/).length),2)
 await p.fill('#resource-search','月球引力')
 await expectCount(2)
 assert.deepEqual(await business(),beforeList)
 await act('resource-filter')
 await dialog.waitFor()
 await p.selectOption('#resource-kind','srt')
 await p.selectOption('#resource-form','source')
 await p.locator('#resource-grouped').check()
 assert.ok(await p.locator('#resource-grouped').evaluate(e=>{
   const rect=e.getBoundingClientRect()
   return e.checked&&rect.width>=44&&rect.height>=44&&
     (matchMedia('(forced-colors:active)').matches||parseFloat(getComputedStyle(e,'::before').width)<=24)
 }))
 await p.fill('#resource-view-name','月球字幕')
 await hit(btn('resource-apply'))
 await p.screenshot({path:join(out,'resources-filter.png'),animations:'disabled'})
 // A short viewport approximates keyboard pressure, not a native keyboard test.
 await p.setViewportSize({width:320,height:460})
 await p.locator('#resource-view-name').focus()
 const filterBounds=await dialog.evaluate(d=>{
   const field=d.querySelector('.resource-filter-fields')
   field.scrollTop=field.scrollHeight
   const at=e=>{const r=e.getBoundingClientRect();return e.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2))}
   const m=field.getBoundingClientRect(),f=d.querySelector('.resource-filter-actions').getBoundingClientRect()
   const h=d.querySelector('.resource-heading').getBoundingClientRect()
   return {content:field.scrollHeight,visible:field.clientHeight,scroll:field.scrollTop,
     fits:m.top>=h.bottom-1&&m.bottom<=f.top+1&&f.bottom<=innerHeight,
     hit:['#resource-view-name','[data-a="resource-close"]','[data-a="resource-apply"]','[data-a="resource-clear"]'].every(s=>at(d.querySelector(s)))}
 })
 assert.ok(filterBounds.fits&&filterBounds.hit&&filterBounds.scroll>0,JSON.stringify(filterBounds))
 await p.screenshot({path:join(out,'resources-filter-320-short.png'),animations:'disabled'})
 record('Filter fields scroll without covering actions at 320 x 460',filterBounds)
 await p.setViewportSize({width:320,height:700})
 await act('resource-apply');await closeDialog()
 await expectCount(1)
 assert.equal(await p.inputValue('#resource-section'),'views')
 const firstTile=p.locator('.resource-tile').first()
 await firstTile.press('Enter');await dialog.waitFor()
 assert.ok(await dialog.getByText('资源详情',{exact:true}).isVisible())
 assert.equal(await dialog.evaluate(e=>e.scrollWidth<=e.clientWidth+1),true)
 await p.screenshot({path:join(out,'resources-detail.png'),animations:'disabled'})
 await act('resource-star')
 await p.locator('[data-a=resource-star][aria-pressed=true]').waitFor()
 await p.fill('#resource-tags','月球，潮汐，月球')
 await act('resource-tags')
 await p.waitForFunction(()=>document.querySelector('#resource-tags').value==='月球，潮汐')
 await p.fill('#resource-group-name','观察 <潮汐>')
 await hit(btn('resource-create'));await act('resource-create')
 await dialog.locator('[data-a^="resource-member:"][aria-pressed=true]').waitFor()
 await act('resource-read')
 await visible('第 1 条字幕');assert.equal(await p.locator('nav').isVisible(),false)
 await act('back');await firstTile.waitFor()
 assert.equal(await p.inputValue('#resource-search'),'月球引力')
 assert.equal(await firstTile.evaluate(e=>e===document.activeElement),true)
 await firstTile.press('Enter');await dialog.waitFor();await p.keyboard.press('Escape');await closeDialog()
 assert.equal(await firstTile.evaluate(e=>e===document.activeElement),true)
 await section('stars');await expectCount(1)
 await section('group');await expectCount(1)
 assert.equal(await p.locator('#resource-saved option:checked').innerText(),'观察 <潮汐>')
 await section('views');await expectCount(1)
 const beforeRestart=await business()
 assert.deepEqual(beforeRestart.ops,beforeList.ops)
 assert.deepEqual(beforeRestart.notes,beforeList.notes)
 assert.deepEqual(beforeRestart.mark,beforeList.mark)
 assert.equal(beforeRestart.sourceCount,0)
 await ctx.close();ctx=null;await launch(true)
 dialog=p.locator('#resource-dialog')
 await act('resources');await expectCount(4)
 await section('stars');await expectCount(1)
 await section('group');await expectCount(1)
 await section('views');await expectCount(1)
 assert.equal(await p.inputValue('#resource-search'),'月球引力')
 assert.deepEqual(await business(),beforeRestart)
 await section('all')
 await p.fill('#resource-search','潮汐 月球')
 await act('resource-filter');await dialog.waitFor()
 await p.selectOption('#resource-form','source')
 await p.fill('#resource-tag','潮汐')
 await act('resource-apply');await closeDialog()
 await expectCount(1)
 await act('resource-filter');await p.fill('#resource-view-name','月球字幕')
 await act('resource-apply')
 await dialog.locator('[role=alert]').filter({hasText:'名称已使用'}).waitFor()
 await p.keyboard.press('Escape');await closeDialog()
 assert.deepEqual(await business(),beforeRestart)
 await act('collect')
 await p.fill('#note','只在草稿里的说明')
 await p.locator('#files').setInputFiles(join(out,SRT))
 await act('resources');await p.locator('#resource-search').fill('只在草稿里的说明')
 await expectCount(0)
 await act('collect')
 assert.equal(await p.inputValue('#note'),'只在草稿里的说明')
 assert.equal(await p.locator('#files').evaluate(el=>el.files[0].name),SRT)
 assert.deepEqual(await business(),beforeRestart)
 record('Local resource scope, 4 tabs, 320/390/430 list and grid, explicit metadata, reader return and offline restart without business changes',{sources:2,annotations:2,views:1,groups:1})
 assert.deepEqual(report.external,[]);assert.deepEqual(report.errors,[]);assert.deepEqual(report.http,[])
 report.sourceBytesAfter=sourceSnapshot();assert.deepEqual(report.sourceBytesAfter,report.sourceBytes,'served route/source bytes changed during gate')
 report.businessPass=true;report.visualPass=report.visualReds.length===0
 report.status=report.visualPass?'PASS_REAL_CHROMIUM_PWA_BROWSER_ONLY':'BUSINESS_PASS_VISUAL_HARD_RED'
}catch(e){report.businessPass=false;report.status='FAIL';report.failure=String(e.stack||e)
 if(p)try{await p.screenshot({path:join(out,'first-failure.png')})}catch{}
 console.error(report.failure)
}finally{await ctx?.close();await closeServer();flush();console.log(report.status,report.visualReds.length,join(out,'receipt.json'));process.exitCode=report.status==='PASS_REAL_CHROMIUM_PWA_BROWSER_ONLY'?0:2}
