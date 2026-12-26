// Real Core + Chromium IndexedDB, no visual application or substitute design assets.
import {chromium} from 'playwright-core'
import {execFileSync} from 'node:child_process'
import {createServer} from 'node:http'
import {once} from 'node:events'
import {readFileSync,mkdtempSync,writeFileSync,mkdirSync} from 'node:fs'
import {join} from 'node:path'
import assert from 'node:assert/strict'
import {root,python,coreBin,browserOptions} from './check-env.mjs'

const local=join(root,'.project-local')
mkdirSync(local,{recursive:true})
const out=mkdtempSync(join(local,'mobile-protocol-'))
const lab=out.split(/[\\/]/).at(-1)
execFileSync(python,[join(root,'mobile/fixture.py'),out])
const call=(args,input)=>JSON.parse(execFileSync(coreBin,[lab,...args],{cwd:root,input,stdio:['pipe','pipe','pipe']}))
const source=readFileSync(new URL('./exchange.js',import.meta.url))
const paths=new Map([
  ['/',['text/html','<!doctype html><meta charset=utf-8><title>Protocol testing only</title><p>IndexedDB and Core contract test. Not a visual specimen.</p>']],
  ['/exchange.js',['text/javascript',source]],
  ['/test-only-sw.js',['text/javascript',`
    const c='aaos-protocol-fixture';
    self.addEventListener('install',e=>e.waitUntil(caches.open(c).then(x=>x.addAll(['/','/exchange.js'])).then(()=>self.skipWaiting())));
    self.addEventListener('activate',e=>e.waitUntil(self.clients.claim()));
    self.addEventListener('fetch',e=>{const u=new URL(e.request.url);if(e.request.method==='GET' && u.origin===self.location.origin && ['/', '/exchange.js'].includes(u.pathname))e.respondWith(caches.open(c).then(x=>x.match(u.pathname)));});
  `]]
])
const server=createServer((req,res)=>{
  const asset=paths.get(req.url)
  if(req.method!=='GET'||!asset){res.writeHead(404).end();return}
  res.writeHead(200,{'Content-Type':asset[0],'X-Content-Type-Options':'nosniff',
    'Content-Security-Policy':"default-src 'self'; object-src 'none'; base-uri 'none'; form-action 'none'"}).end(asset[1])
})
server.listen(0,'127.0.0.1'); await once(server,'listening')
const origin='http://127.0.0.1:'+server.address().port
const profile=join(out,'profile')
let ctx,p
const events=[],external=[]
const info={scope:'Isolated actual Core + Chromium exchange.js/IndexedDB; harness cache only. No product visuals, PDF.js rendering or native host.',platform:process.platform,node:process.version,events,external}
async function launch(offline=false,limited=false){
  ctx=await chromium.launchPersistentContext(profile,{...browserOptions(),headless:true,offline})
  info.browser=ctx.browser().version()
  p=ctx.pages()[0]||await ctx.newPage()
  p.on('request',r=>{if(/^https?:/.test(r.url())&&new URL(r.url()).origin!==origin)external.push(r.url())})
  if(limited){
    // Impose the quota before opening IndexedDB. An open connection can retain space.
    const cdp=await ctx.newCDPSession(p)
    await cdp.send('Storage.overrideQuotaForOrigin',{origin,quotaSize:4096})
    const {usage,quota,overrideActive}=await cdp.send('Storage.getUsageAndQuota',{origin})
    assert.ok(overrideActive&&usage>quota)
    info.quota={usage,quota,overrideActive}
  }
  await p.goto(origin)
}
const add=msg=>{events.push(msg);console.log(msg)}
async function apply(data){
  return p.evaluate(async x=>{
    const m=await import('/exchange.js')
    const s=await m.open()
    const msg=await m.receive(s,x)
    await m.commit(s)
    return msg
  },data)
}
try{
  await launch()
  await p.evaluate(async()=>{
    await navigator.serviceWorker.register('/test-only-sw.js')
    await navigator.serviceWorker.ready
    if(!navigator.serviceWorker.controller)await new Promise(ok=>navigator.serviceWorker.addEventListener('controllerchange',ok,{once:true}))
  })
  const names=['潮汐观测手册.pdf','月球引力与潮汐.srt']
  const items=names.map(name=>({name,bytes:[...readFileSync(join(out,name))]}))
  const target=call(['target'])
  const wire=await p.evaluate(async ({items,target})=>{
    const m=await import('/exchange.js')
    const s=await m.open()
    const op=await m.collect(items.map(i=>new File([Uint8Array.from(i.bytes)],i.name)),'','')
    s.ops.push(op)
    await m.receive(s,target)
    const wire=await m.prepare(op,s.target)
    await m.commit(s)
    return wire
  },{items,target})
  const {operation_id:op}=JSON.parse(wire)
  const first=call(['receive'],wire)
  assert.deepEqual(call(['receive'],wire),first)
  assert.deepEqual(call(['receipt',op]),first)
  assert.equal(call(['list']).length,1)
  const broken=structuredClone(JSON.parse(wire));broken.items[1].name='同内容改名.srt'
  assert.throws(()=>call(['receive'],JSON.stringify(broken)),/operation_conflict/)
  // A routine mismatching receipt must not change the browser's persisted draft.
  await assert.rejects(apply({...first,request_sha256:'0'.repeat(64)}))
  assert.equal(await p.evaluate(async()=>!!(await (await import('/exchange.js')).open()).ops[0].ack),false)
  await apply(first)
  await apply(call(['admit',op]))
  const v1=[]
  for(let item=0;item<2;item++){
    for(let v=1;v<=2;v++){
      assert.equal(call(['parse',op,String(item)]).version,v)
      const copy=call(['copy',op,String(item),String(v)])
      if(item===1&&v===1){
        // Bind the negative case to the actual Core export and the exact
        // original recovered from Chromium's persistent IndexedDB.
        const snapshot=()=>p.evaluate(async()=>await (await import('/exchange.js')).open())
        const before=await snapshot()
        const fixed=before.ops.find(o=>o.id===op)
        assert.equal(fixed.items[1].kind,'srt')
        assert.equal(copy.total,2)
        await assert.rejects(apply({...copy,total:copy.total+1}),/位置总数超过原件/)
        assert.deepEqual(await snapshot(),before)
        add('Chromium + Core：拒绝多报的字幕位置总数，IndexedDB 的回执与固定副本保持不变')
      }
      if(v===1)v1[item]=copy
      await apply(copy)
    }
    assert.deepEqual(call(['copy',op,String(item),'1']),v1[item])
  }
  add('实际 Core：同包重试只收一次；错回执不落手机；两种原件四次解析、两版共存')
  const longWire=await p.evaluate(async()=>{
    const m=await import('/exchange.js')
    const s=await m.open()
    const stamp=n=>new Date(n*1000).toISOString().slice(11,23).replace('.',',')
    const srt=Array.from({length:66},(_,n)=>[n+1,stamp(n*2)+' --> '+stamp(n*2+1),'同文 🌊 e\u0301',''].join('\r\n')).join('\r\n')
    const op=await m.collect([new File([srt],'长字幕.srt')],'','')
    s.ops.push(op)
    const wire=await m.prepare(op,s.target)
    await m.commit(s)
    return wire
  })
  const long=JSON.parse(longWire).operation_id
  await apply(call(['receive'],longWire))
  await apply(call(['admit',long]))
  call(['parse',long,'0'])
  const firstPage=call(['copy',long,'0','1'])
  const lastPage=call(['copy-window',long,'0','1','64',firstPage.pins[0].locator.result_sha256])
  assert.equal(lastPage.start_ordinal,64)
  await assert.rejects(apply(lastPage),/缺少前面/)
  await apply(firstPage);await apply(lastPage);await apply(lastPage);await apply(firstPage)
  const longCopy=await p.evaluate(async id=>{
    const m=await import('/exchange.js')
    return (await m.open()).ops.find(o=>o.id===id).copies[0]
  },long)
  assert.equal(longCopy.pins.length,66)
  assert.deepEqual(longCopy.pins[64],lastPage.pins[0])
  assert.equal(longCopy.pins[64].locator.cue_index,64)
  assert.equal(longCopy.pins[64].locator.start_ms,128000)
  add('Chromium + Core：66 条同文字幕，缺前段拒绝；顺序导入后第 65 条准确且重导不重复')

  // Some ordinary editor exports pad the cue headers and include empty cues.
  // The desktop still returns a fixed pin for the following cue, at its original ordinal.
  const longCourseWire=await p.evaluate(async ()=>{
    const m=await import('/exchange.js'), s=await m.open()
    const n=5001
    const original=Array.from({length:n},(_,i)=>i+1+'\n00:00:01,000 --> 00:00:02,000\nCue '+(i+1)+'\n').join('\n')
    const o=await m.collect([new File([original],'long-course.srt')],'','')
    s.ops.push(o)
    const wire=await m.prepare(o,s.target);await m.commit(s)
    return wire
  })
  const longId=call(['receive'],longCourseWire).operation_id
  call(['admit',longId])
  assert.equal(call(['parse',longId,'0']).version,1)
  const longV1=call(['copy',longId,'0','1'])
  assert.equal(longV1.total,5001)
  assert.equal(longV1.pins.length,64)
  const tail=call(['copy-window',longId,'0','1','5000',longV1.pins[0].locator.result_sha256])
  assert.equal(tail.pins[0].locator.cue_index,5000)
  assert.equal(tail.pins[0].quote,'Cue 5001')
  assert.equal(tail.next_ordinal,null)
  await apply(longV1)
  await assert.rejects(apply(tail),/缺少前面/)
  const next=call(['copy-window',longId,'0','1','64',longV1.pins[0].locator.result_sha256])
  await apply(next)
  await apply(next)
  add('Long SRT: real Core positions 1..5001, 64-position first window, next window and idempotency; reject jumping to tail')
  const paddedWire=await p.evaluate(async()=>{
    const m=await import('/exchange.js'),s=await m.open()
    const srt='\uFEFF 001 \r\n  00:00:01,000 --> 00:00:01,000  \r\n\r\n 002 \r\n 00:00:02,5 --> 00:00:04.5  X1:10 \r\n  第二条 🌊  \r\n'
    const op=await m.collect([new File([srt],'留白字幕.srt')],'','')
    s.ops.push(op)
    const wire=await m.prepare(op,s.target)
    await m.commit(s)
    return wire
  })
  const paddedId=JSON.parse(paddedWire).operation_id
  await apply(call(['receive'],paddedWire))
  await apply(call(['admit',paddedId]))
  assert.equal(call(['parse',paddedId,'0']).version,1)
  const paddedV1=call(['copy',paddedId,'0','1'])
  assert.equal(paddedV1.total,1)
  assert.deepEqual(
    [paddedV1.pins[0].locator.cue_index,paddedV1.pins[0].locator.start_ms,paddedV1.pins[0].locator.end_ms,paddedV1.pins[0].quote],
    [1,2500,4500,'  第二条 🌊  '])
  await apply(paddedV1)
  assert.equal(call(['parse',paddedId,'0']).version,2)
  await apply(call(['copy',paddedId,'0','2']))
  assert.deepEqual(call(['copy',paddedId,'0','1']),paddedV1)
  add('Chromium + Core：含 BOM、空字幕及头部缩进的原件可读；第二条保持原序号、时间及正文空格，V1/V2 独立')

  const pin=v1[1].pins[1]
  const pdfPin=v1[0].pins.find(p=>p.locator.path[0]==='page-2')
  assert.equal(pdfPin.locator.path[1],'line-5')
  assert.equal(pin.locator.cue_index,1)
  assert.equal(pin.locator.start_ms,26500)
  assert.equal(pin.locator.end_ms,29900)
  assert.match(pin.quote,/🌊 e\u0301/)
  const savedMark={id:op,k:1,v:1,cursor:1,anchor:pin.place.anchor_id,locator:pin.locator,sha:pin.place.source_revision}
  await p.evaluate(async mark=>{
    const m=await import('/exchange.js')
    const s=await m.open();s.mark=mark;await m.commit(s)
  },savedMark)
  await ctx.close();ctx=null
  const closed=once(server,'close');server.close();await closed
  await launch(true)
  const restored=await p.evaluate(async()=>{const m=await import('/exchange.js');return await m.open()})
  assert.deepEqual(restored.mark,savedMark)
  const kept=restored.ops[0].copies.find(c=>c.item===1&&c.version===1)
  assert.deepEqual(kept.pins[1],pin)
  assert.deepEqual(restored.ops.find(o=>o.id===paddedId).copies.find(c=>c.version===1).pins[0],paddedV1.pins[0])
  assert.equal(restored.ops.find(o=>o.id===paddedId).copies.length,2)
  assert.deepEqual(restored.ops.find(o=>o.id===longId).copies[0].pins,[...longV1.pins,...next.pins])

  add('Chromium 冷启离线：HTTP 已停；IndexedDB 保留同一 V1 字幕锚和旧版 PDF 副本')
  const before=call(['choose',v1[1].pins[0].place.anchor_id,'0'])
  const progress=await p.evaluate(async pin=>{
    const m=await import('/exchange.js'),s=await m.open()
    const op={id:m.uuid(),items:[],copies:[],progress:{pin,note:'合成批注'}}
    const wire=await m.prepare(op,s.target)
    s.ops.push(op);await m.commit(s)
    return wire
  },pin)
  const progressAck=call(['receive'],progress)
  assert.deepEqual(progressAck.desktop,before)
  await apply(progressAck)
  assert.deepEqual(call(['current']),before)
  assert.throws(()=>call(['choose',pin.place.anchor_id,'0']),/conflict/)
  const chosen=call(['choose',pin.place.anchor_id,'1'])
  assert.deepEqual(chosen.locator,pin.locator)
  assert.deepEqual(call(['current']),chosen)
  const choice={format:'aaos.choice/1',selection:chosen,receipt:progressAck}
  await assert.rejects(apply({...choice,selection:{...chosen,locator:before.locator}}))
  assert.match(await apply(choice),/桌面已明确采用/)
  const localChoice=await p.evaluate(async id=>{
    const s=await (await import('/exchange.js')).open()
    return {choice:s.ops.find(o=>o.id===id).choice,mark:s.mark}
  },progressAck.operation_id)
  assert.equal(localChoice.choice.revision,chosen.revision)
  assert.deepEqual(localChoice.mark,savedMark)
  await apply(call(['revoke']))
  await assert.rejects(apply(choice))
  await assert.rejects(apply(first))
  assert.throws(()=>call(['copy',op,'1','1']),/ticket_revoked/)
  await ctx.close();ctx=null
  await launch(true)
  const revoked = await p.evaluate(async ({id,progressId})=>{
    const m=await import('/exchange.js'),s=await m.open(),a=s.ops.find(o=>o.id===id)
    const progressOp=s.ops.find(o=>o.id===progressId)
    let exportRejected=false,resendRejected=false
    try{await m.prepare(structuredClone(a),s.target)}catch(e){exportRejected=/先导入/.test(e.message)}
    try{m.resendMissingCapture(structuredClone(s),id)}catch(e){resendRejected=/确认缺失/.test(e.message)}
    return {target:s.target,mark:s.mark,pin:a.copies.find(c=>c.item===1&&c.version===1).pins[1],receipt:a.ack.receipt_id,
      note:progressOp.progress.note,status:m.deliveryState(s.target,a),exportRejected,resendRejected,
      replay:s.ops.filter(x=>x.replayOf===id).length,offline:!navigator.onLine}
  },{id:op,progressId:progressAck.operation_id})
  assert.deepEqual(revoked,{target:null,mark:savedMark,pin,receipt:first.receipt_id,note:'合成批注',status:'historical',
    exportRejected:true,resendRejected:true,replay:0,offline:true})
  await assert.rejects(apply({format:'aaos.target/1',target:first.target}),/已失效/)
  await assert.rejects(apply(first),/工作区不符/)
  add('撤权后离线冷启：保留固定 V1 续点和回执，旧目标与旧回执均被拒绝')
  await apply(call(['target']))
  const req=await p.evaluate(async id=>{
    const m=await import('/exchange.js'),s=await m.open()
    return m.reconciliationRequest(s.target,s.ops.find(o=>o.id===id))
  },op)
  const proof=call(['reconcile',req.operation_id,req.original_workspace_id,req.request_sha256])
  assert.equal(proof.state,'present')
  const reconciliation=await apply(proof)
  assert.match(reconciliation,/确认存在/)
  const now=await p.evaluate(async id=>{
    const m=await import('/exchange.js'),s=await m.open(),a=s.ops.find(o=>o.id===id)
    return {status:m.deliveryState(s.target,a),receipt:a.ack.receipt_id,count:s.ops.filter(x=>x.replayOf===id).length,copy:a.copies.find(c=>c.item===1&&c.version===1).pins[1]}
  },op)
  assert.deepEqual(now,{status:'reconciled_present',receipt:first.receipt_id,count:0,copy:pin})
  add('真实回件：撤销后重新设交接目标，只读确认历史收件仍存在，不自动重发')

  await ctx.close();ctx=null
  await launch(true,true)
  info.quota.estimate=await p.evaluate(()=>navigator.storage.estimate())
  const beforeQuota=await p.evaluate(async()=>await (await import('/exchange.js')).open())
  // Chrome may hide the actual quota in estimate(). Exercise the same collect
  // and commit sequence as the app, including an actual IndexedDB write.
  await assert.rejects(p.evaluate(async()=>{
    const m=await import('/exchange.js'),s=await m.open()
    const data=new Uint8Array(2*1024*1024)
    for(let n=0;n<data.length;n+=65536)crypto.getRandomValues(data.subarray(n,n+65536))
    data.set(m.bytes('%PDF-1.7'))
    const op=await m.collect([new File([data],'容量检查.pdf')],'','这次收集不能在空间不足时冒充成功')
    s.ops.unshift(op)
    await m.commit(s)
  }),/存储空间不足/)
  const afterQuota=await p.evaluate(async()=>await (await import('/exchange.js')).open())
  assert.deepEqual(afterQuota,beforeQuota)
  assert.deepEqual(afterQuota.mark,savedMark)
  add('Chromium 人工压低配额：新收件明确失败，原来的固定续点仍可读回')
  assert.deepEqual(external,[])
  add('续点候选不抢桌面；旧修订拒绝，显式选择后准确读回；撤销保留现有手机副本')
  info.passed=true
}finally{
  if(ctx)await ctx.close()
  if(server.listening)await new Promise(ok=>server.close(ok))
  writeFileSync(join(out,'protocol.json'),JSON.stringify(info,null,2))
  console.log('Evidence:',out)
}
