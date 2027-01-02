// Actual browser-only appearance regression. No Core, no real device or sync claim.
import {chromium} from 'playwright-core'
import {checkNavigationBrand} from './check-navigation-brand.mjs'
import {execFileSync} from 'node:child_process'
import {fileURLToPath,pathToFileURL} from 'node:url'
import {join,resolve} from 'node:path'
import {readFileSync,writeFileSync,mkdirSync,existsSync} from 'node:fs'
import {createHash} from 'node:crypto'
import assert from 'node:assert/strict'
import {root,python as py,browserOptions,qaRoot,qaProfile} from './check-env.mjs'
const out=resolve(process.env.AAOS_MOBILE_QA_OUT||join(qaRoot,'appearance-browser-'+Date.now()))
assert.ok(!existsSync(out));mkdirSync(out,{recursive:true})
execFileSync(py,[join(root,'mobile/fixture.py'),out])
execFileSync(py,['-c','from PIL import Image;import sys;im=Image.new("RGB",(96,64),(178,116,81));im.paste((40,100,120),(48,0,96,64));im.save(sys.argv[1])',join(out,'synthetic-background.png')])
execFileSync(py,['-c','from PIL import Image;import sys;im=Image.new("RGB",(96,64),"white");im.paste("black",(48,0,96,64));im.save(sys.argv[1])',join(out,'contrast-background.png')])
const digest=v=>createHash('sha256').update(v).digest('hex')
const report={scope:'REAL_CHROMIUM_MOBILE_APPEARANCE_PWA_NO_CORE_NO_DEVICE_NO_SYNC',source:{},events:[],shots:[],errors:[],external:[],http:[]}
const write=()=>writeFileSync(join(out,'receipt.json'),JSON.stringify(report,null,2))
const record=(tag,info={})=>{report.events.push({tag,info});write();console.log(tag)}
const hashFiles=r=>Object.fromEntries(['app.js','app.css','index.html','authority.mjs','portable.mjs','sw.js','assets.manifest.json'].map(k=>[k,digest(readFileSync(join(r,'mobile',k)))]))
report.source.candidate=hashFiles(root)
let ctx,p,server,origin
const act=a=>p.locator('[data-a="'+a+'"]').first().click()
const ready=()=>p.waitForFunction(()=>document.documentElement.dataset.mobileWallpaperReady==='true')
async function startServer(repo,port){
 process.env.PORT=String(port);delete process.env.AAOS_DESIGN_ROOT
 const {server:s}=await import(pathToFileURL(join(repo,'mobile/server.mjs')).href)
 server=s;origin='http://127.0.0.1:'+port+'/'
 await new Promise((ok,no)=>s.listening?ok():s.once('listening',ok).once('error',no))
}
async function launch(profile,offline=false,fileUrl=null){
 ctx=await chromium.launchPersistentContext(qaProfile(profile),{...browserOptions(),headless:true,viewport:{width:390,height:844},isMobile:true,hasTouch:true,deviceScaleFactor:1,offline,locale:'zh-CN',acceptDownloads:true,args:['--no-sandbox','--disable-dev-shm-usage','--disable-background-networking','--disable-component-update','--no-default-browser-check','--disable-sync','--no-proxy-server','--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1']})
 p=ctx.pages()[0]||await ctx.newPage();p.setDefaultTimeout(10000)
 // Timing-only adversarial probe: actual native image decode still occurs and
 // returns the actual bitmap, but test can hold the result until user cancels.
 await p.addInitScript(()=>{const native=createImageBitmap.bind(globalThis);globalThis.__qaHold=false;globalThis.__qaHeld=[];globalThis.__qaClosed=0;globalThis.createImageBitmap=async(...args)=>{const bitmap=await native(...args);if(globalThis.__qaHold){await new Promise(resolve=>globalThis.__qaHeld.push(resolve));const close=bitmap.close.bind(bitmap);bitmap.close=()=>{close();globalThis.__qaClosed++}}return bitmap}})

 const own=fileUrl?null:origin
 ctx.on('request',r=>{if(/^https?:/.test(r.url())&&(!own||!r.url().startsWith(own)))report.external.push(r.url())})
 await ctx.route('**/*',route=>/^https?:/.test(route.request().url())&&(!own||!route.request().url().startsWith(own))?route.abort():route.continue())
 p.on('pageerror',e=>report.errors.push(String(e)))
 p.on('response',r=>{if(r.status()>=400)report.http.push([r.status(),r.url()])})
 await p.goto(fileUrl||origin);await p.locator('h1').waitFor()
}
async function snapshot(){
 const state=await p.evaluate(async()=>await new Promise((ok,no)=>{const r=indexedDB.open('aaos-companion',1);r.onerror=no;r.onsuccess=()=>{const db=r.result,t=db.transaction('local'),q=t.objectStore('local').get('state');q.onsuccess=()=>{db.close();ok(q.result||null)};q.onerror=no}}))
 return {seq:state?.seq??0,ops:state?.ops?.length??0,mark:state?.mark?.locator??null,hash:digest(JSON.stringify(state))}
}
async function fixture(){
 await act('collect')
 await p.locator('#files').setInputFiles([join(out,'潮汐观测手册.pdf'),join(out,'月球引力与潮汐.srt')])
 await act('capture')
 await p.locator('main .row').filter({hasText:'月球引力与潮汐'}).first().click()
 await p.locator('main blockquote').waitFor();await act('back')
 await p.locator('main .row').filter({hasText:'潮汐观测手册'}).first().click()
 await p.getByText('原件 · 第 1 / 2 页').waitFor()
 await act('next');await p.getByText('原件 · 第 2 / 2 页').waitFor()
 await p.locator('#annotation').fill('合成PDF第2页的本机笔记。')
 await act('bookmark');await p.getByText('上次读到').waitFor()
 assert.equal(await p.locator('.home-peer .card').count(),2)
}
async function shot(name,w=390,candidate=true){
 await p.setViewportSize({width:w,height:844})
 if(candidate)await ready()
 await p.evaluate(async()=>{await document.fonts.ready;await Promise.all([...document.images].map(i=>i.decode()));document.querySelector('main').scrollTo(0,0)})
 await p.waitForFunction(()=>!document.querySelector('#toast')?.textContent)
 await p.waitForTimeout(120)
 const g=await p.evaluate(()=>{const e=document.documentElement,nav=document.querySelector('nav'),peer=document.querySelector('main>.panel'),css=peer&&getComputedStyle(peer),r=e=>e.getBoundingClientRect();return {width:innerWidth,scrollWidth:e.scrollWidth,theme:e.dataset.theme,style:e.dataset.aaosSurfaceStyle,source:e.dataset.mobileBackdrop,frame:peer?{background:css.backgroundImage,backgroundColor:css.backgroundColor,boxShadow:css.boxShadow,blur:css.backdropFilter,edge:getComputedStyle(peer,'::after').backgroundImage,edgeWidth:parseFloat(getComputedStyle(peer,'::after').paddingTop),edgeContent:getComputedStyle(peer,'::after').content,edgePointerEvents:getComputedStyle(peer,'::after').pointerEvents}:null,nav:[r(nav).width,r(nav).height],title:document.querySelector('h1')?.textContent,cardNames:[...document.querySelectorAll('.card strong')].map(n=>n.textContent),resume:document.querySelector('.home-resume-text')?.textContent,brand:r(document.querySelector('.aaos-brand-mark')).width,overflow:[...document.querySelectorAll('header button,nav button')].filter(x=>r(x).width>0&&r(x).height>0&&getComputedStyle(x).visibility!=='hidden').filter(x=>r(x).width<43.5||r(x).height<43.5).length}})
 assert.equal(g.width,w);assert.equal(g.scrollWidth,w);assert.equal(g.overflow,0)
 if(candidate)await checkNavigationBrand(p)
 else assert.ok(g.brand>=142,'original baseline must retain its full PNG lockup')
 // Keep the existing wallpaper contrast guard, but measure its real text owner.
 // The stock/portable welcome must not paint a full-row rectangular bar.
 if(candidate){
  const welcome=await p.evaluate(()=>{
   const intro=document.querySelector('.home-orbit-intro');if(!intro)return null
   const host=intro.getBoundingClientRect()
   return Array.from(intro.querySelectorAll(':scope > .home-greeting,:scope > h1'),el=>{
    const box=el.getBoundingClientRect(),range=document.createRange();range.selectNodeContents(el)
    const text=range.getBoundingClientRect(),css=getComputedStyle(el)
    const padding=[parseFloat(css.paddingInlineStart),parseFloat(css.paddingInlineEnd)],radius=parseFloat(css.borderTopLeftRadius)
    return {role:el.dataset.aaosWallReadable,box:box.toJSON(),text:text.toJSON(),host:host.toJSON(),padding,radius,
     guard:el.dataset.aaosBackdropGuard==='true',fill:el.style.getPropertyValue('--aaos-wall-readable-fill'),background:css.backgroundColor}
   })
  })
  if(welcome){
   assert.equal(welcome.length,2)
   for(const row of welcome){
    const {box,text,host,padding,radius,guard,fill,background}=row
    assert.ok(text.width>0&&box.width>0&&box.width<=text.width+padding[0]+padding[1]+2,JSON.stringify(row))
    assert.ok(box.left>=host.left-1&&box.right<=host.right+1&&Math.abs((box.left+box.right-host.left-host.right)/2)<=1,JSON.stringify(row))
    assert.ok(box.left<=text.left+.5&&box.right>=text.right-.5,JSON.stringify(row))
    if(guard)assert.ok(fill.startsWith('rgb(')&&background!=='rgba(0, 0, 0, 0)'&&padding.every(v=>v>=radius-.1),JSON.stringify(row))
   }
   g.welcomeText=welcome
  }
 }
 const file=join(out,name+'.png');await p.screenshot({path:file,animations:'disabled'})
 report.shots.push({name,...g,sha256:digest(readFileSync(file))});write();console.log('SHOT',name)
 return g
}
async function choose(mode,modify){
 await act('theme')
 await p.locator('#appearance-mode').selectOption(mode)
 assert.equal(await p.locator('#appearance-style').count(),0)
 if(modify)await modify()
 await p.locator('#appearance-save').scrollIntoViewIfNeeded();await p.locator('#appearance-save').click()
 await p.locator('#appearance-dialog').waitFor({state:'hidden'})
 await ready()
}
// Independent oracle for the owner-approved mobile neutral static default.
// No old desktop wallpaper or user-owned dynamic PNG is loaded to construct it.
async function stockPixels(mode){
 const res=await p.evaluate(({mode})=>{
 const c=document.querySelector('#appearance-wall'),w=c.width,h=c.height,other=document.createElement('canvas');other.width=w;other.height=h;const x=other.getContext('2d')
 x.fillStyle=mode==='black'?'#101012':'#f5f5f7';x.fillRect(0,0,w,h)
 const a=c.getContext('2d').getImageData(0,0,w,h).data,b=x.getImageData(0,0,w,h).data;let differing=0,max=0
 for(let i=0;i<a.length;i++){const d=Math.abs(a[i]-b[i]);if(d)differing++;if(d>max)max=d}
 return {w,h,differing,max}
 },{mode})
 assert.ok(res.max<=1&&res.differing<=res.w*res.h*3,JSON.stringify(res))
 return res
}
async function prefs(){return p.evaluate(()=>Object.fromEntries(['aaos.ui.theme.v1','aaos.ui.appearance.v1','aaos.ui.surface.v1'].map(k=>[k,localStorage.getItem(k)])))}
async function close(){await ctx?.close();ctx=null;if(server){await new Promise(r=>server.close(r));server=null}}
try{
 const base=process.env.AAOS_MOBILE_BASELINE_ROOT
 if(base){
  report.source.baseline=hashFiles(base)
  await startServer(base,Number(process.env.PORT||4370));await launch('baseline-profile')
  await fixture();await shot('BEFORE-white-390',390,false)
  if(await p.locator('html').getAttribute('data-theme')!=='dark')await act('theme')
  await shot('BEFORE-black-390',390,false)
  record('baseline same real PDF/SRT and page-2 bookmark; legacy has no separate flat material',await snapshot())
  await close()
 }
 await startServer(root,Number(process.env.AAOS_APPEARANCE_PORT||4371));await launch('candidate-profile')
 await p.waitForFunction(()=>!!navigator.serviceWorker.controller);await ready()
 assert.equal(await p.locator('html').getAttribute('data-aaos-theme'),'white')
 assert.equal(await p.locator('html').getAttribute('data-aaos-surface-style'),'sideglass')
 const storedBeforeLegacy=await prefs()
 const legacyRaw=await p.evaluate(()=>{
   const raw=JSON.stringify({version:1,white:{name:'历史默认样本',canvas:'#f5f5f7',panel:'#ffffff',text:'#1d1d1f',muted:'#505056',accent:'#0066cc',outline:'#85858a',finish:{kind:'pearl',stop:'#adbddd',angle:125,fit:'cover',x:50,y:50,size:100,veil:75,transparency:42,blur:2,refraction:28,light:65,shadow:24,motion:45,solidControls:false}}})
   localStorage.setItem('aaos.ui.appearance.v1',raw);return raw
 })
 await p.reload();await ready();assert.equal(await p.locator('html').getAttribute('data-mobile-backdrop'),'solid')
 assert.equal((await prefs())['aaos.ui.appearance.v1'],legacyRaw)
 record('legacy desktop stock reads as neutral static without rewriting preference',await stockPixels('white'))
 await p.evaluate(saved=>{saved===null?localStorage.removeItem('aaos.ui.appearance.v1'):localStorage.setItem('aaos.ui.appearance.v1',saved)},storedBeforeLegacy['aaos.ui.appearance.v1'])
 await p.reload();await ready()
 // Migrate a real stored legacy surface on cold read, preserving both tone
 // records and the desktop advanced fields until the next explicit save.
 const legacySurface=await p.evaluate(()=>{
  const raw=JSON.stringify({version:2,style:'classic-flat',tones:{white:{hue:205,saturation:35,lightness:65,strength:11},black:{hue:210,saturation:28,lightness:42,strength:7}},advanced:{reading:'125',corners:'soft',spacing:'compact',edge:'clear'}})
  localStorage.setItem('aaos.ui.surface.v1',raw);return raw
 })
 await p.reload();await ready();assert.equal(await p.locator('html').getAttribute('data-aaos-surface-style'),'sideglass')
 assert.equal((await prefs())['aaos.ui.surface.v1'],legacySurface)
 await act('theme');assert.equal(await p.locator('#appearance-style').count(),0);assert.equal(await p.locator('#appearance-tone-strength').inputValue(),'11')
 await p.locator('#appearance-save').click();await p.locator('#appearance-dialog').waitFor({state:'hidden'})
 const migrated=JSON.parse((await prefs())['aaos.ui.surface.v1']),oldSurface=JSON.parse(legacySurface)
 assert.deepEqual(migrated,{...oldSurface,style:'sideglass'})
 record('legacy surface normalized to glass without auto-write; explicit save preserves both tones and advanced values')
 await p.evaluate(saved=>{saved===null?localStorage.removeItem('aaos.ui.surface.v1'):localStorage.setItem('aaos.ui.surface.v1',saved)},storedBeforeLegacy['aaos.ui.surface.v1'])
 await p.reload();await ready()
 await fixture();const noWrites=await snapshot()
 const names=await p.locator('.card strong').allTextContents()
 for(const mode of ['white','black']){
  if(mode!=='white')await choose(mode)
  for(const w of [390,320,540]){
    const g=await shot('AFTER-sideglass-'+mode+'-'+w,w)
    assert.equal(g.style,'sideglass');assert.equal(g.theme,mode==='black'?'dark':'light')
    assert.equal(g.source,'solid')
    assert.deepEqual(g.cardNames,names);assert.match(g.resume,/第 2 页/)
      assert.match(g.frame.background,/linear-gradient/);assert.notEqual(g.frame.edge,'none')
      // One thin desktop-derived highlight, one residual soft interior glint,
      // and no pointer interception. Keep the true 44px, geometry and state gates.
      assert.equal(g.frame.edgeWidth,0.95,JSON.stringify(g.frame))
      assert.notEqual(g.frame.edgeContent,'none');assert.equal(g.frame.edgePointerEvents,'none')
      assert.equal((g.frame.boxShadow.match(/\binset\b/g)||[]).length,1)
    if(w===390)record('mobile neutral static default glass '+mode,await stockPixels(mode))
  }
  assert.deepEqual(await snapshot(),noWrites)
 }
 await p.setViewportSize({width:390,height:844})
 const before=await prefs()
 await act('theme');await p.locator('#appearance-mode').selectOption('white')
 await p.locator('#appearance-colors summary').click();await p.locator('#appearance-accent').fill('#663399')
 await p.waitForFunction(()=>document.documentElement.style.getPropertyValue('--appearance-accent')==='#663399'&&document.documentElement.dataset.aaosTheme==='white');assert.deepEqual(await prefs(),before);assert.deepEqual(await snapshot(),noWrites)
 await p.locator('#appearance-cancel').click();await p.waitForFunction(()=>document.documentElement.dataset.aaosTheme==='black');await ready();assert.deepEqual(await prefs(),before);assert.deepEqual(await snapshot(),noWrites)
 record('live preview applies actual new palette without storing; Cancel restored saved black glass with unchanged UI prefs and business record',before)
 await act('theme');await p.locator('#appearance-mode').selectOption('white');await p.waitForFunction(()=>document.documentElement.dataset.aaosTheme==='white');assert.deepEqual(await prefs(),before);await p.keyboard.press('Escape');await p.locator('#appearance-dialog').waitFor({state:'hidden'});await p.waitForFunction(()=>document.documentElement.dataset.aaosTheme==='black'&&document.documentElement.dataset.aaosSurfaceStyle==='sideglass');assert.deepEqual(await snapshot(),noWrites);record('native Esc restored actual saved black glass appearance without writing')
 await choose('white',async()=>{
  await p.locator('#appearance-colors summary').click()
  for(const [k,v] of Object.entries({canvas:'#f0f5ff',panel:'#f1f3ff',text:'#1d1d1f',muted:'#52525b',accent:'#663399',outline:'#62626a'}))await p.locator('#appearance-'+k).fill(v)
  await p.locator('#appearance-background summary').click();await p.locator('#appearance-background-kind').selectOption('gradient');assert.equal(await p.locator('#appearance-veil').inputValue(),'27');await p.locator('#appearance-stop').fill('#bfd5ea')
  await p.locator('#appearance-tones summary').click();await p.locator('#appearance-tone-strength').press('End')
 })
 const custom=await prefs(),palette=JSON.parse(custom['aaos.ui.appearance.v1']).white,surface=JSON.parse(custom['aaos.ui.surface.v1'])
 assert.equal(palette.accent,'#663399');assert.equal(palette.canvas,'#f0f5ff');assert.equal(palette.finish.kind,'gradient');assert.equal(palette.finish.stop,'#bfd5ea');assert.equal(palette.finish.veil,27);assert.equal(surface.tones.white.strength,25)
 assert.equal(await p.locator('html').getAttribute('data-mobile-backdrop'),'gradient')
 assert.deepEqual(await snapshot(),noWrites);await shot('custom-colors-gradient-tone-390')
 await act('theme');await p.locator('#appearance-colors summary').click();await p.locator('#appearance-text').fill('#ffffff');await p.locator('#appearance-save').click()
 await p.locator('#appearance-error').waitFor({state:'visible'});await p.waitForFunction(()=>document.documentElement.style.getPropertyValue('--appearance-text')==='#1d1d1f');assert.match(await p.locator('#appearance-error').textContent(),/对比度/);assert.deepEqual(await prefs(),custom);await p.locator('#appearance-cancel').click()
 record('PC contrast validation rejects invalid six-color change, no business write')
 await choose('white',async()=>{
  await p.locator('#appearance-background summary').click()
  await p.locator('#appearance-file').setInputFiles(join(out,'synthetic-background.png'))
  await p.getByText('已选择本机背景图 · 不上传',{exact:true}).waitFor();assert.equal(await p.locator('#appearance-veil').inputValue(),'27');await p.locator('#appearance-veil').press('Home');assert.equal(await p.locator('#appearance-veil').inputValue(),'0')
 })
 const withImage=await prefs(),ip=JSON.parse(withImage['aaos.ui.appearance.v1']).white.finish
 assert.equal(ip.kind,'image');assert.equal(ip.veil,0);assert.match(ip.image,/^data:image\/jpeg;base64,/);assert.ok(ip.image.length<=550000)
 assert.equal(await p.locator('html').getAttribute('data-mobile-backdrop'),'local-image')
 assert.deepEqual(await snapshot(),noWrites);await shot('local-image-tone-390')
 await choose('white',async()=>{
  await p.locator('#appearance-background summary').click();await p.locator('#appearance-file').setInputFiles(join(out,'synthetic-background.png'));await p.getByText('已选择本机背景图 · 不上传',{exact:true}).waitFor();assert.equal(await p.locator('#appearance-veil').inputValue(),'0')
 })
 const replaced=JSON.parse((await prefs())['aaos.ui.appearance.v1']).white
 assert.equal(replaced.finish.veil,0)
 await choose('white',async()=>{
  await p.locator('#appearance-background summary').click();await p.locator('#appearance-restore-background').click();await p.waitForFunction(()=>document.documentElement.dataset.mobileBackdrop==='solid')
  assert.equal(await p.locator('#appearance-background-kind').inputValue(),'solid')
 })
 const restored=JSON.parse((await prefs())['aaos.ui.appearance.v1']).white
 assert.equal(restored.canvas,'#f5f5f7');assert.equal(restored.accent,replaced.accent);assert.equal(restored.panel,replaced.panel);assert.equal(restored.finish.kind,'solid');assert.equal(restored.finish.veil,0);assert.equal(Object.hasOwn(restored.finish,'image'),false)
 assert.deepEqual(await snapshot(),noWrites);record('default wallpaper restore keeps actual other palette, veil, tone and business state',restored)
 // Explicit adversarial late real decode. Cancel through the real visible
 // control, change background, release native result and await actual close.
 const preLate=await prefs()
 await act('theme');await p.locator('#appearance-background summary').click()
 await p.evaluate(()=>{globalThis.__qaHold=true})
 await p.locator('#appearance-file').setInputFiles(join(out,'synthetic-background.png'))
 await p.waitForFunction(()=>globalThis.__qaHeld.length===1)
 await p.locator('#appearance-image-cancel').click()
 await p.locator('#appearance-background-kind').selectOption('gradient')
 await p.evaluate(()=>{globalThis.__qaHold=false;globalThis.__qaHeld.shift()()})
 await p.waitForFunction(()=>globalThis.__qaClosed===1);await p.waitForFunction(()=>document.documentElement.dataset.mobileBackdrop==='gradient')
 assert.equal(await p.locator('#appearance-background-kind').inputValue(),'gradient');assert.equal(await p.locator('#appearance-image-state').textContent(),'未使用本机图片')
 assert.deepEqual(await prefs(),preLate);await p.locator('#appearance-cancel').click();await ready();assert.deepEqual(await snapshot(),noWrites)
 record('actual native delayed image decode after explicit Cancel cannot overwrite newer gradient draft; bitmap closed')
 // A true high-contrast user image with zero veil demonstrates the current
 // PC local safety algorithm; stock glass screenshots above remain exact.
 await choose('white',async()=>{
  await p.locator('#appearance-background summary').click()
  await p.locator('#appearance-file').setInputFiles(join(out,'contrast-background.png'))
  await p.getByText('已选择本机背景图 · 不上传',{exact:true}).waitFor()
  assert.equal(await p.locator('#appearance-veil').inputValue(),'0')
 })
 await p.waitForFunction(()=>!!document.querySelector('[data-aaos-material-guard],[data-aaos-backdrop-guard],[data-aaos-wall-ink]'))
 const readable=await p.evaluate(()=>({backdrop:document.documentElement.dataset.mobileBackdrop,marks:[...document.querySelectorAll('[data-aaos-material-guard],[data-aaos-backdrop-guard],[data-aaos-wall-ink]')].map(e=>({element:e.tagName,className:e.className,material:e.dataset.aaosMaterialGuard,wall:e.dataset.aaosBackdropGuard,ink:e.dataset.aaosWallInk,background:getComputedStyle(e).backgroundColor,color:getComputedStyle(e).color})),localLink:document.documentElement.style.getPropertyValue('--aaos-readable-link-ink')}))
 assert.equal(readable.backdrop,'local-image');assert.ok(readable.marks.length>0);assert.ok(readable.localLink.startsWith('rgb('))
 assert.deepEqual(await snapshot(),noWrites);await shot('extreme-custom-local-veil0-protected-390');record('PC local material/wall contrast protection applied only to actual complex wallpaper',readable)
 await choose('white',async()=>{await p.locator('#appearance-background summary').click();await p.locator('#appearance-restore-background').click()})
 await p.waitForFunction(()=>!document.querySelector('[data-aaos-material-guard]')&&!document.documentElement.style.getPropertyValue('--aaos-readable-link-ink'))
 // Real browser quota, not a mocked save API: a separate test-only key fills
 // this isolated origin and is removed after the expected storage failure.
 const beforeQuota=await prefs()
 const quota=await p.evaluate(()=>{let l=0,h=6000000;while(l+1<h){const m=Math.floor((l+h)/2);try{localStorage.setItem('__aaos_qa_quota','x'.repeat(m));l=m}catch{h=m}}localStorage.setItem('__aaos_qa_quota','x'.repeat(l));return l})
 assert.ok(quota>1000000)
 await act('theme');await p.locator('#appearance-mode').selectOption('black');await p.locator('#appearance-tones summary').click();await p.locator('#appearance-tone-strength').press('End');await p.waitForFunction(()=>document.documentElement.dataset.aaosTheme==='black'&&document.documentElement.style.getPropertyValue('--aaos-ambient-strength')==='0.25')
 await p.locator('#appearance-save').click();await p.locator('#appearance-error').waitFor({state:'visible'});await p.waitForFunction(()=>document.documentElement.dataset.aaosTheme==='white'&&document.documentElement.dataset.aaosSurfaceStyle==='sideglass')
 assert.match(await p.locator('#appearance-error').textContent(),/无法保存外观设置/);assert.deepEqual(await prefs(),beforeQuota);assert.deepEqual(await snapshot(),noWrites)
 assert.equal(await p.locator('#appearance-mode').inputValue(),'black');assert.equal(await p.locator('#appearance-tone-strength').inputValue(),'25')
 await p.evaluate(()=>localStorage.removeItem('__aaos_qa_quota'));await p.locator('#appearance-save').click();await p.locator('#appearance-dialog').waitFor({state:'hidden'});await p.waitForFunction(()=>document.documentElement.dataset.aaosTheme==='black'&&document.documentElement.dataset.aaosSurfaceStyle==='sideglass')
 assert.equal(JSON.parse((await prefs())['aaos.ui.surface.v1']).tones.black.strength,25)
 record('real browser storage quota denies save, restores saved preview without clearing draft; retry after freeing test-only space succeeds',{bytes:quota})
 await choose('white')

 await choose('system');await p.emulateMedia({colorScheme:'dark'});await p.waitForFunction(()=>document.documentElement.dataset.aaosTheme==='black');await ready()
 await p.emulateMedia({colorScheme:'light'});await p.waitForFunction(()=>document.documentElement.dataset.aaosTheme==='white');await ready()
 assert.equal((await prefs())['aaos.ui.theme.v1'],'system');assert.deepEqual(await snapshot(),noWrites)
 await choose('white')
 await act('collect');await p.locator('#note').fill('未保存的外观切换草稿');await p.locator('#url').fill('https://example.invalid/appearance')
 await p.locator('#files').setInputFiles(join(out,'月球引力与潮汐.srt'))
 await p.evaluate(()=>{globalThis.__draftForm=document.querySelector('#capture');globalThis.__draftFile=document.querySelector('#files').files[0]})
 await choose('black')
 const draft=await p.evaluate(()=>({sameForm:document.querySelector('#capture')===globalThis.__draftForm,sameFile:document.querySelector('#files').files[0]===globalThis.__draftFile,note:document.querySelector('#note').value,url:document.querySelector('#url').value,dirty:!document.querySelector('#capture-draft-status').hidden}))
 assert.deepEqual(draft,{sameForm:true,sameFile:true,note:'未保存的外观切换草稿',url:'https://example.invalid/appearance',dirty:true});assert.deepEqual(await snapshot(),noWrites)
 record('real draft form File identity and notes survive appearance switch; same business seq',draft)
 // Finish the temporary draft explicitly, then verify prior saved mark survives
 // appearance cold offline. Never imply browser draft survives a closed document.
 await act('clear-capture-files');await p.locator('#note').fill('');await p.locator('#url').fill('');await act('home')
 const coldPrefs=await prefs();await ctx.close();ctx=null
 await launch('candidate-profile',true);await ready()
 assert.deepEqual(await prefs(),coldPrefs);assert.deepEqual(await snapshot(),noWrites)
 assert.equal(await p.locator('html').getAttribute('data-aaos-surface-style'),'sideglass')
 await shot('offline-cold-glass-black-390');await act('resume');await p.getByText('原件 · 第 2 / 2 页').waitFor();await shot('offline-reader-glass-black-390')
 await p.getByText('来源、纠错与 AI 使用',{exact:true}).click();const tech=p.locator('summary').filter({hasText:'技术详情（固定来源）'});await tech.waitFor({state:'visible'});assert.equal(await p.getByText(/原件 SHA-256/).first().isVisible(),false);await tech.click();assert.equal(await p.getByText(/原件 SHA-256/).first().isVisible(),true);record('truthful source details progressively reveal exact technical fields, real paper retained')
 const pdf=await p.locator('main canvas').evaluate(c=>{const d=c.getContext('2d').getImageData(0,0,c.width,c.height).data;return {width:c.width,height:c.height,ink:d.some((v,i)=>i%4===0&&v<180)}})
 assert.ok(pdf.width>0&&pdf.height>0&&pdf.ink);record('actual PDF original after cold offline and exact mark',pdf)
 await act('device');await p.getByText('手机资料、笔记与续读保存在此浏览器的本机副本。清除站点数据会丢失，需要保留的原件请另存、需送桌面的内容请从队列交接。应用离线缓存不等于资料。',{exact:true}).waitFor();record('device truth: local copies distinct from app cache; no unsupported cleanup button')
 await close()
 const file=execFileSync(process.execPath,['mobile/server.mjs','--portable'],{cwd:root,encoding:'utf8'}).trim();report.portable={sha256:digest(readFileSync(file)),bytes:readFileSync(file).length}
 await launch('portable-profile',true,pathToFileURL(file).href);await ready()
 await choose('black');await shot('portable-glass-black-390')
 await choose('white');await shot('portable-glass-white-390')
 await p.reload();await ready();assert.equal(await p.locator('html').getAttribute('data-aaos-surface-style'),'sideglass');assert.equal(await p.locator('html').getAttribute('data-aaos-theme'),'white')
 await close()
 assert.deepEqual(report.external,[]);assert.deepEqual(report.errors,[]);assert.deepEqual(report.http,[])
 assert.deepEqual(hashFiles(root),report.source.candidate)
 report.status='PASS_REAL_SHARED_PC_APPEARANCE';write();console.log('PASS',out)
}catch(e){report.status='FAIL';report.failure=String(e.stack||e);write();if(p)await p.screenshot({path:join(out,'failure.png')}).catch(()=>{});throw e}
finally{await close()}
