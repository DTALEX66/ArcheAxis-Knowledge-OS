// AAOS Android installed PWA P0 diagnostic. Scoped to one authorized disposable Android emulator. No desktop fallback.
// No SDK installs, no LAN listener, no product modifications, no physical device.
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {execFileSync,spawn} from 'node:child_process'
import {once} from 'node:events'
import {resolve,join,dirname} from 'node:path'
import {fileURLToPath,pathToFileURL} from 'node:url'
import {mkdirSync,writeFileSync,existsSync} from 'node:fs'
import {setTimeout as delay} from 'node:timers/promises'
const digest=b=>createHash('sha256').update(b).digest('hex')
const root=resolve(dirname(fileURLToPath(import.meta.url)),'..')
const PDF='P0-synthetic-two-pages.pdf', SRT='P0-synthetic-two-cues.srt'
const quote1='SYNTHETIC PAGE ONE',quote2='SYNTHETIC PAGE TWO'
const note='ANDROID P0 synthetic page two memo'
const target={ticket:'2'.repeat(32),workspace_id:'1'.repeat(32),restore_epoch:'initial'}
// Use native hierarchy, not guessed coordinate positions, flags, or JS install events.
const parseUi=xml=>JSON.parse(execFileSync('python3',['-c',`import json,sys,xml.etree.ElementTree as ET
r=ET.fromstring(sys.stdin.read())
assert r.tag=='hierarchy'
out=[]
def walk(n, parent=None):
    a=dict(n.attrib)
    if n.tag=='node':
        if a.get('clickable')=='true' and a.get('enabled')=='true': parent=a
        elif parent and a.get('package')==parent.get('package') and a.get('enabled')=='true':
            a['clickable']='true';a['bounds']=parent.get('bounds','')
        out.append(a)
    for child in n: walk(child,parent)
walk(r)
print(json.dumps(out,ensure_ascii=False))`],{input:xml,encoding:'utf8',timeout:3000}))
const matchNodes=(rows,options)=>rows.filter(n=>options.packages.includes(n.package)&&n.enabled==='true'&&(!options.clickable||n.clickable==='true')&&(
  options.ids?.includes(n['resource-id'])||options.labels?.includes(n.text)||options.labels?.includes(n['content-desc'])
))
function uniqueTap(rows,options){
  const hits=matchNodes(rows,options), coords=[...new Set(hits.map(n=>n.bounds))]
  if(!coords.length)return null
  assert.equal(coords.length,1,'ambiguous native UI control')
  const b=coords[0].match(/^\[(\d+),(\d+)\]\[(\d+),(\d+)\]$/);assert.ok(b,'invalid native bounds')
  const [x1,y1,x2,y2]=b.slice(1).map(Number);assert.ok(x2>x1&&y2>y1)
  return {x:Math.floor((x1+x2)/2),y:Math.floor((y1+y2)/2),id:hits[0]['resource-id'],label:hits[0].text||hits[0]['content-desc'],package:hits[0].package}
}
function pdfBytes(){
  const ops=[quote1,quote2].map(q=>'BT /F1 22 Tf 18 120 Td ('+q+') Tj ET')
  const objects=['<< /Type /Catalog /Pages 2 0 R >>','<< /Type /Pages /Kids [3 0 R 4 0 R] /Count 2 >>',
   ...[5,6].map(id=>'<< /Type /Page /Parent 2 0 R /MediaBox [0 0 360 430] /Resources << /Font << /F1 7 0 R >> >> /Contents '+id+' 0 R >>'),
   ...ops.map(s=>'<< /Length '+Buffer.byteLength(s)+' >>\nstream\n'+s+'\nendstream'),'<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>']
  let out='%PDF-1.4\n', offsets=[0]
  objects.forEach((obj,i)=>{offsets.push(Buffer.byteLength(out));out+=(i+1)+' 0 obj\n'+obj+'\nendobj\n'})
  const xref=Buffer.byteLength(out)
  out+='xref\n0 '+offsets.length+'\n0000000000 65535 f \n'+offsets.slice(1).map(x=>String(x).padStart(10,'0')+' 00000 n \n').join('')
   +'trailer\n<< /Size '+offsets.length+' /Root 1 0 R >>\nstartxref\n'+xref+'\n%%EOF\n'
  return Buffer.from(out,'ascii')
}
const pdf=pdfBytes(),srt=Buffer.from('1\n00:00:01,000 --> 00:00:04,000\nSYNTHETIC ONE\n\n2\n00:00:26,500 --> 00:00:29,900\nSYNTHETIC TWO\n')
function fixtureCopies(op){
  assert.ok(/^[0-9a-f]{32}$/.test(op.id)&&/^[0-9a-f]{64}$/.test(op.digest))
  assert.deepEqual(op.target,target)
  const k=op.items.findIndex(x=>x.name===PDF);assert.ok(k>=0)
  assert.equal(op.items[k].sha256,digest(pdf))
  const sources=op.items.map((x,i)=>({source_id:'src_'+String(i+1).repeat(24),source_revision:x.sha256,kind:x.kind}))
  const ack={format:'aaos.receipt/1',target,operation_id:op.id,receipt_id:'7'.repeat(32),request_sha256:op.digest,state:'inbox',desktop:null}
  const admission={format:'aaos.admitted/1',receipt:ack,sources}
  const copies=[1,2].map(version=>({format:'aaos.copy/1',admission,item:k,version,total:2,pins:[quote1,quote2].map((quote,i)=>({
    version,place:{kind:'source',source_id:sources[k].source_id,source_revision:sources[k].source_revision,anchor_id:'anc_'+digest('synthetic:'+version+':'+i).slice(0,24)},
    locator:{type:'pdf_line',kind:'line',path:['page-'+(i+1),'line-1'],char_start:0,char_end:[...quote].length,job_id:'mobile-'+String(version).repeat(32),attempt:1,result_sha256:digest('synthetic-result:'+version),checksum:digest(quote)},quote
  }))}))
  return {copies,k}
}
const reverseRow=(listing,port)=>listing.trim().split(/\r?\n/).map(x=>x.trim().split(/\s+/)).find(x=>x.length===3&&x[1]==='tcp:'+port)
const identity=async(dir,expected)=>{
  const git=(...a)=>execFileSync('git',a,{cwd:dir,encoding:'utf8',timeout:10000}).trim()
  const tree=git('rev-parse','HEAD^{tree}')
  assert.match(expected,/^[0-9a-f]{40}$/);assert.equal(tree,expected,'candidate tree mismatch')
  assert.equal(git('status','--porcelain','--untracked-files=no'),'','tracked checkout changed')
  const {buildRoutes}=await import(pathToFileURL(join(dir,'mobile','authority.mjs')).href)
  const c=buildRoutes({designRoot:dir,mobileDir:join(dir,'mobile')})
  return {commit:git('rev-parse','HEAD'),tree,build:c.build,routes:Object.fromEntries([...c.routes].map(([url,[type,data]])=>[url,{type,bytes:data.length,sha256:digest(data)}]))}
}
async function main(){
  const E=process.env, serial=E.AAOS_ANDROID_EMULATOR_SERIAL||'', appPort=Number(E.AAOS_ANDROID_APP_PORT||4178), cdpPort=Number(E.AAOS_ANDROID_CDP_PORT)
  assert.equal(E.AAOS_ANDROID_DISPOSABLE_PROFILE,'YES','requires expressly authorized disposable emulator/profile')
  assert.match(serial,/^emulator-[0-9]+$/,'physical/network devices not admitted')
  for(const p of [appPort,cdpPort])assert.ok(Number.isInteger(p)&&p>=1024&&p<=65535)
  assert.notEqual(appPort,cdpPort)
  assert.ok(E.AAOS_ANDROID_QA_OUT,'choose fresh evidence directory')
  const out=resolve(E.AAOS_ANDROID_QA_OUT);assert.ok(!existsSync(out));mkdirSync(out,{recursive:true})
  const origin='http://127.0.0.1:'+appPort+'/',cdp='http://127.0.0.1:'+cdpPort
  const adb=(...a)=>execFileSync('adb',['-s',serial,...a],{encoding:'utf8',timeout:15000}).trim()
  const report={status:'HOLD',scope:'ANDROID_EMULATOR_NATIVE_INSTALL_AND_OFFLINE_P0_SYNTHETIC_ONLY',nativeDevice:false,coreReceipt:false,publicInstall:false,sourceRights:'UNCHANGED_HOLD',events:[],errors:[],external:[],p0:'NOT_RUN',update:'NOT_RUN',install:'NOT_RUN',installationMode:'NOT_RUN',launcherSurface:'NOT_RUN',nativeFilePickerAndDownload:'NOT_RUN'}
  const flush=()=>writeFileSync(join(out,'receipt.json'),JSON.stringify(report,null,2))
  const record=(tag,info={})=>{report.events.push({tag,info});flush();console.log(tag)}
  let server,browser,p,owned=false,A,oldMark,phase='preflight',installedPackage=null,launcherPackage=null,appLabels=[],uiOwned=false
  const checkLocalOffline=async()=>{try{await fetch(origin,{signal:AbortSignal.timeout(1500)})}catch{return}throw Error('another application listener answers this port')}
  async function stop(){
    if(!server)return
    const child=server;server=null
    if(child.exitCode===null&&child.signalCode===null){const ended=once(child,'exit');child.kill();await Promise.race([ended,delay(5000)]);if(child.exitCode===null&&child.signalCode===null){child.kill('SIGKILL');await ended}}
    await checkLocalOffline()
  }
  async function start(dir,id){
    await checkLocalOffline()
    server=spawn(process.execPath,[join(dir,'mobile','server.mjs')],{cwd:dir,env:{...E,PORT:String(appPort),AAOS_DESIGN_ROOT:dir},stdio:['ignore','pipe','pipe']})
    let messages='',spawnError=null
    server.on('error',e=>spawnError=e)
    for(const io of [server.stdout,server.stderr])io.on('data',b=>messages=(messages+b.toString()).slice(-6000))
    const expires=Date.now()+15000
    while(Date.now()<expires){
      if(spawnError)throw spawnError
      if(server.exitCode!==null||server.signalCode!==null)throw Error('admitted server failed: '+messages)
      if(messages.includes(origin)){
        try{const r=await fetch(origin,{signal:AbortSignal.timeout(1000)});if(r.ok&&digest(Buffer.from(await r.arrayBuffer()))===id.routes['/'].sha256)return}catch{}
      }
      await delay(150)
    }
    throw Error('server readiness or bytes mismatch: '+messages)
  }
  const reconnect=async()=>{const {chromium}=await import('playwright-core')
    const deadline=Date.now()+20000
    let last
    while(Date.now()<deadline){try{browser=await chromium.connectOverCDP(cdp,{timeout:3000});break}catch(e){last=e;await delay(200)}}
    if(!browser)throw last||Error('CDP unavailable')
    const ctx=browser.contexts()[0];assert.ok(ctx,'Chrome default test profile absent')
    p=ctx.pages().find(x=>x.url()===origin)||await ctx.newPage()
    p.setDefaultTimeout(15000)
    p.on('pageerror',e=>report.errors.push(String(e)))
    p.on('request',r=>{const u=new URL(r.url());if(/^https?:$/.test(u.protocol)&&u.origin!==new URL(origin).origin)report.external.push(u.origin)})
    await p.goto(origin,{waitUntil:'domcontentloaded'});await p.locator('main h1').waitFor()
    return ctx
  }
  const chromePkg='com.android.chrome', uiPath='/sdcard/aaos-p0-native-ui.xml'
  const chromePackages=[chromePkg]
  const ui=()=>{if(!uiOwned){adb('shell','test','!','-e',uiPath);uiOwned=true}adb('shell','uiautomator','dump',uiPath);return parseUi(adb('shell','cat',uiPath))}
  const waitUi=async (options,visible=()=>true)=>{
    const deadline=Date.now()+12000
    while(Date.now()<deadline){const rows=ui();const match=uniqueTap(rows,options);if(match&&visible(rows))return {rows,match};await delay(350)}
    throw Error('ordinary native UI control unavailable: '+JSON.stringify(options))
  }
  const tap=target=>adb('shell','input','tap',String(target.x),String(target.y))
  const appVisible=(rows,packages)=>matchNodes(rows,{packages,labels:appLabels}).length>0
  const packages=()=>new Set(adb('shell','pm','list','packages').split(/\r?\n/).filter(x=>x.startsWith('package:')).map(x=>x.slice(8)))
  async function waitStandalone(){
    const {chromium}=await import('playwright-core'),deadline=Date.now()+30000
    while(Date.now()<deadline){
      if(!browser||!browser.isConnected()){try{browser=await chromium.connectOverCDP(cdp,{timeout:2500})}catch{await delay(300);continue}}
      const matches=[]
      for(const ctx of browser.contexts())for(const q of ctx.pages()){
        if(q.url()!==origin)continue
        const state=await q.evaluate(()=>({origin:location.origin,mode:matchMedia('(display-mode: standalone)').matches,secure:isSecureContext,ua:navigator.userAgent})).catch(()=>null)
        if(state?.mode&&state.secure&&state.origin===new URL(origin).origin&&/Android.*Chrome\//.test(state.ua))matches.push(q)
      }
      assert.ok(matches.length<=1,'ambiguous standalone target')
      if(matches.length===1){
        p=matches[0];p.setDefaultTimeout(15000)
        p.on('pageerror',e=>report.errors.push(String(e)))
        p.on('request',r=>{const u=new URL(r.url());if(/^https?:$/.test(u.protocol)&&u.origin!==new URL(origin).origin)report.external.push(u.origin)})
        await p.locator('main h1').waitFor()
        return
      }
      await delay(300)
    }
    throw Error('launcher did not expose a real Android standalone same-origin Chrome target')
  }
  async function launchFromLauncher(){
    adb('shell','input','keyevent','KEYCODE_HOME')
    const resolved=adb('shell','cmd','package','resolve-activity','--brief','-a','android.intent.action.MAIN','-c','android.intent.category.HOME').split(/\r?\n/).at(-1)
    const launcher=resolved?.split('/')[0]
    assert.ok(['com.google.android.apps.nexuslauncher','com.android.launcher3'].includes(launcher),'unexpected home launcher')
    if(launcherPackage)assert.equal(launcher,launcherPackage);launcherPackage=launcher
    try{
      const {match}=await waitUi({packages:[launcher],labels:appLabels,clickable:true})
      tap(match);report.launcherSurface='HOME_ICON'
    }catch(e){
      // A normal installed WebAPK may live in the app drawer. Its verified launcher
      // intent is allowed; this does not claim an on-screen home icon was observed.
      if(!installedPackage||!String(e).includes('ordinary native UI control unavailable:'))throw e
      const activity=adb('shell','cmd','package','resolve-activity','--brief','-a','android.intent.action.MAIN','-c','android.intent.category.LAUNCHER','-p',installedPackage).split(/\r?\n/).at(-1)
      assert.ok(activity?.startsWith(installedPackage+'/'),'new package lacks normal launcher intent')
      adb('shell','am','start','-a','android.intent.action.MAIN','-c','android.intent.category.LAUNCHER','-p',installedPackage)
      report.launcherSurface='VERIFIED_LAUNCHER_INTENT_ONLY'
    }
    await waitStandalone()
  }
  async function installThroughChrome(){
    const r=await fetch(origin+'app.webmanifest',{signal:AbortSignal.timeout(3000)});assert.ok(r.ok)
    const m=await r.json();assert.equal(m.display,'standalone');assert.equal(m.start_url,'/')
    appLabels=[...new Set([m.name,m.short_name])];assert.deepEqual(appLabels,['星环知识系统 · 手机伴侣 · V0.1 BETA','星环'])
    const before=packages()
    assert.ok(![...before].some(x=>x.startsWith('org.chromium.webapk.')),'disposable profile already has a WebAPK')
    await p.bringToFront()
    const more=await waitUi({packages:chromePackages,labels:['More options'],ids:['com.android.chrome:id/menu_button'],clickable:true});tap(more.match)
    const menu=await waitUi({packages:chromePackages,labels:['Add to Home screen','Add to home screen','Install app'],clickable:true});tap(menu.match)
    report.nativeMenu=menu.match.label
    // Require the admitted application identity in the browser's own confirmation UI.
    // Never accept sign-in, terms, first-run, shortcut-only, or generic dialogs.
    const consent=await waitUi({packages:chromePackages,labels:['Install','Install app'],clickable:true},rows=>appVisible(rows,chromePackages))
    assert.ok(appVisible(consent.rows,chromePackages),'native install dialog does not display exact manifest title')
    tap(consent.match);report.nativeInstallConsent='CHROME_VISIBLE_INSTALL_BUTTON'
    await delay(1500)
    const deadline=Date.now()+25000
    while(Date.now()<deadline){
      const after=packages(),added=[...after].filter(x=>!before.has(x)&&x.startsWith('org.chromium.webapk.'))
      assert.ok(added.length<=1,'multiple new WebAPK packages')
      if(added.length===1){installedPackage=added[0];break}
      // Only an observed normal app-labelled Add-to-Home dialog (not Create shortcut)
      // may be completed. It is not a WebAPK proof on its own.
      const rows=ui()
      const add=uniqueTap(rows,{packages:[chromePkg,'com.google.android.apps.nexuslauncher','com.android.launcher3'],labels:['Add to Home screen','Add automatically'],clickable:true})
      if(add&&appVisible(rows,[chromePkg,'com.google.android.apps.nexuslauncher','com.android.launcher3'])){tap(add);await delay(1200);break}
      const standalone=await Promise.all(browser.contexts().flatMap(c=>c.pages()).filter(q=>q.url()===origin).map(q=>q.evaluate(()=>matchMedia('(display-mode: standalone)').matches).catch(()=>false)))
      if(standalone.some(Boolean))break
      await delay(350)
    }
    await launchFromLauncher()
    report.installationMode=installedPackage?'NEW_WEBAPK_PACKAGE_OBSERVED':'STANDALONE_LAUNCH_ONLY_WEBAPK_NOT_PROVEN'
    report.install='PASS_ANDROID_EMULATOR_STANDALONE'
    record('native Chrome installation and Android launcher returned true standalone app',{menu:report.nativeMenu,consent:report.nativeInstallConsent,launchSurface:report.launcherSurface,mode:report.installationMode})
  }
  const cold=async()=>{
    await browser?.close().catch(()=>{});browser=null;p=null
    const stopping=[chromePkg,...(installedPackage?[installedPackage]:[])]
    for(const pkg of stopping)adb('shell','am','force-stop',pkg)
    const deadline=Date.now()+12000
    let processes
    do{processes=adb('shell','ps','-A','-o','NAME').split(/\r?\n/).map(x=>x.trim())
      if(stopping.every(pkg=>!processes.some(x=>x===pkg||x.startsWith(pkg+':'))))break
      await delay(350)
    }while(Date.now()<deadline)
    assert.ok(stopping.every(pkg=>!processes.some(x=>x===pkg||x.startsWith(pkg+':'))),'installed app/Chrome process remains alive')
    await checkLocalOffline()
    await launchFromLauncher()
  }
  const vis=text=>p.getByText(text,{exact:false}).first().waitFor()
  const act=a=>p.locator('[data-a="'+a+'"]').first().click()
  const read=()=>p.evaluate(async()=>{const s=await(await import('/exchange.js')).readState();return s})
  const load=async data=>{await p.locator('#exchange').setInputFiles({name:'P0-fixture.aaoshandoff',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(data))})}
  const cache=()=>p.evaluate(async()=>({secure:isSecureContext,origin:location.origin,controller:!!navigator.serviceWorker.controller,keys:await caches.keys(),displayMode:matchMedia('(display-mode: standalone)').matches?'standalone':'browser'}))
  const controlled=async id=>{await p.waitForFunction(async build=>!!navigator.serviceWorker.controller&&(await caches.keys()).filter(k=>k.startsWith('aaos-mobile-')).join('')===build,id.build);const info=await cache();assert.ok(info.secure&&info.controller&&info.origin===new URL(origin).origin);return info}
  async function readBack(){
    await act('resume');await vis('原件 · 第 2 / 2 页');await vis('正在读 V1')
    assert.equal(await p.locator('#versions').inputValue(),'1');assert.equal(await p.locator('#annotation').inputValue(),note)
    const s=await read();assert.deepEqual(s.mark,oldMark)
    assert.equal(s.ops.find(o=>o.id===s.mark.id).items[s.mark.k].sha256,digest(pdf))
    assert.equal(s.notes[s.mark.anchor],note)
    return {version:s.mark.v,locator:s.mark.locator,sourceSha:s.mark.sha,anchor:s.mark.anchor,noteMatches:true}
  }
  try{
    // All preflight reads before creating a reverse mapping or stopping Chrome.
    const list=adb('devices','-l').split(/\r?\n/).filter(l=>l.trim().startsWith(serial+'\t')||l.trim().startsWith(serial+' '))
    assert.equal(list.length,1);assert.match(list[0],/\sdevice(?:\s|$)/)
    assert.equal(adb('shell','getprop','sys.boot_completed'),'1')
    assert.ok(['1','true'].includes(adb('shell','getprop','ro.kernel.qemu'))||adb('shell','getprop','ro.boot.qemu')==='1')
    const forwards=adb('forward','--list').split(/\r?\n/).map(l=>l.trim().split(/\s+/))
    assert.ok(forwards.some(x=>x[0]===serial&&x[1]==='tcp:'+cdpPort&&x[2]==='localabstract:chrome_devtools_remote'),'operator must establish authorized Chrome CDP loopback on this emulator first')
    assert.match(adb('shell','pm','path','com.android.chrome'),/^package:/)
    assert.ok(!reverseRow(adb('reverse','--list'),appPort),'reverse port already mapped; never replace it')
    report.device={serial,android:adb('shell','getprop','ro.build.version.release'),api:adb('shell','getprop','ro.build.version.sdk'),chrome:adb('shell','dumpsys','package','com.android.chrome').match(/versionName=([^\r\n]+)/)?.[1]}
    A=await identity(root,E.AAOS_ANDROID_EXPECTED_TREE);report.source=A
    assert.ok(!E.AAOS_ANDROID_UPDATE_ROOT,'this one-shot install lane does not run a second update source')
    record('authority and disposable emulator preflight')
    await start(root,A)
    adb('reverse','--no-rebind','tcp:'+appPort,'tcp:'+appPort);owned=true
    await reconnect()
    assert.match(await p.evaluate(()=>navigator.userAgent),/Android.*Chrome\//)
    const baseline=await controlled(A);const initial=await read()
    assert.ok(initial.ops.length===0&&!initial.mark&&!initial.target,'origin must be empty; never clear existing profile data')
    record('secure controlled exact-origin current build',baseline)
    phase='native_install';await installThroughChrome();const installed=await controlled(A);assert.equal(installed.displayMode,'standalone')
    phase='business'
    await act('collect')
    await p.locator('#files').setInputFiles([{name:PDF,mimeType:'application/pdf',buffer:pdf},{name:SRT,mimeType:'text/plain',buffer:srt}])
    await act('capture');await vis('手机已保存')
    await act('device');await load({format:'aaos.target/1',target});await vis('已记住工作区')
    await act('queue');const original=(await read()).ops.find(o=>o.items?.some(x=>x.name===PDF))
    assert.ok(original)
    await act('export:'+original.id)
    await p.waitForFunction(async id=>!!(await(await import('/exchange.js')).readState()).ops.find(o=>o.id===id)?.digest,original.id)
    const op=(await read()).ops.find(o=>o.id===original.id)
    assert.equal(op.items.find(x=>x.name===SRT).sha256,digest(srt))
    // UI export saved exact wire digest; no claim of Android download staging.
    const wire=await p.evaluate(async id=>{const x=await import('/exchange.js');const s=await x.readState();return x.wire(s.ops.find(o=>o.id===id))},op.id)
    assert.equal(digest(wire),op.digest)
    const {copies,k}=fixtureCopies(op)
    // These are synthetic protocol fixtures, not production Core receipts.
    await act('device');for(const copy of copies){await load(copy);await vis('已留存 V'+copy.version)}
    await act('home');await act('learn');await act('read:'+op.id+':'+k+':2')
    await p.locator('#versions').selectOption('1');await vis('正在读 V1');await vis('原件 · 第 1 / 2 页')
    await act('next');await vis('原件 · 第 2 / 2 页');await p.locator('#annotation').fill(note);await act('bookmark');await vis('上次读到')
    oldMark=(await read()).mark;assert.equal(oldMark.v,1);assert.equal(oldMark.sha,digest(pdf));assert.deepEqual(oldMark.locator.path,['page-2','line-1']);assert.equal(oldMark.anchor,copies[0].pins[1].place.anchor_id)
    record('synthetic local PDF/SRT, synthetic fixed V1 + V2, explicit mark on V1 page2',{sourceSha:oldMark.sha,version:1,anchor:oldMark.anchor,declaredCoreReceipt:false,uiExportPersistedDigest:op.digest,nativeDownloadVerified:false})
    await stop();await cold();const offline=await controlled(A);assert.equal(offline.displayMode,'standalone')
    record('cold installed-app launcher restart with host listener stopped',await readBack());assert.deepEqual(report.errors,[]);assert.deepEqual(report.external,[]);report.p0='PASS'
    assert.deepEqual(report.errors,[]);assert.deepEqual(report.external,[])
    assert.deepEqual(await identity(root,A.tree),A)
    report.status='PASS_ANDROID_EMULATOR_INSTALLED_PWA_LOCAL_ONLY'
  }catch(e){report.status=phase==='preflight'?'HOLD_ENV_OR_AUTHORITY_PREFLIGHT':phase==='native_install'?'HOLD_NATIVE_INSTALL_UI_OR_STANDALONE':phase==='update'?'FAIL_OR_HOLD_UPDATE':'FAIL_OR_HOLD_ANDROID_P0';if(phase==='native_install')report.install='HOLD_NATIVE_INSTALL';if(report.p0!=='PASS'&&phase==='business')report.p0='FAIL_OR_HOLD';if(phase==='update')report.update='FAIL_OR_HOLD';report.failure=String(e.stack||e);process.exitCode=2}
  finally{
    if(uiOwned)try{adb('shell','rm','-f',uiPath)}catch(e){report.cleanupUi=String(e);process.exitCode=2}
    await browser?.close().catch(()=>{})
    try{await stop()}catch(e){report.cleanupServer=String(e);process.exitCode=2}
    if(owned)try{const row=reverseRow(adb('reverse','--list'),appPort);if(row?.[2]==='tcp:'+appPort){adb('reverse','--remove','tcp:'+appPort);report.cleanupReverse='OWN_MAPPING_REMOVED'}else{report.cleanupReverse='MAPPING_MISSING_OR_CHANGED_NOT_TOUCHED';process.exitCode=2}}catch(e){report.cleanupReverse=String(e);process.exitCode=2}
    if(process.exitCode&&report.status.startsWith('PASS'))report.status='HOLD_CLEANUP'
    flush();console.log(report.status,join(out,'receipt.json'))
  }
}
export {pdfBytes,fixtureCopies,reverseRow,digest,parseUi,matchNodes,uniqueTap}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url))await main()
