import test from 'node:test'
import assert from 'node:assert/strict'
import {resourcePage,resourceShelf,receiveLocal,bytes,collect,deliveryState,moveUnsentDraft,prepare,receive,sha,raw,state0,reconciliationRequest,resendMissingCapture} from './exchange.js'
const first={workspace_id:'1'.repeat(32), restore_epoch:'initial',ticket:'2'.repeat(32)}
const restored={...first,restore_epoch:'3'.repeat(32),ticket:'4'.repeat(32)}
const elsewhere={...first,workspace_id:'5'.repeat(32),ticket:'6'.repeat(32)}
const envelope=target=>({format:'aaos.target/1',target})
test('catch unsupported desktop packet names and subtitle bytes before saving the mobile draft',async()=>{
  for(const [name,contents,reason] of [
    ['pdf','%PDF-1.7',/扩展名/],['srt','1 --> 2',/扩展名/],
    ['a\u0081.pdf','%PDF-1.7',/控制字符/],['a.srt','1 --> 2\0',/无效字符/],
    ['b.srt',new Uint8Array([255,255]),/UTF-8/],
  ])await assert.rejects(collect([new File([contents],name)],'',''),reason)
  await assert.rejects(collect([],'',' \n'),/说明为空/)
  const valid=await collect([new File(['%PDF-1.7'],'文件.PDF'),new File(['1 --> 2'],'字幕.SRT')],'','')
  assert.deepEqual(valid.items.map(i=>i.kind),['pdf','srt'])
})
const open=async(target=first)=>{
  const state=structuredClone(state0); await receive(state,envelope(target))
  const data='1\r\n00:00:02,000 --> 00:00:03,000\r\n汉字🙂e\u0301\r\n\r\n2\r\n00:00:26,500 --> 00:00:29,900\r\n汉字🙂e\u0301\r\n'
  const op=await collect([new File([data],'合成字幕.srt')],'','')
  state.ops.push(op)
  return {state,op,data}
}
const send=async(op,target=first)=>{
  await prepare(op,target)
  return {format:'aaos.receipt/1',target,operation_id:op.id,receipt_id:'7'.repeat(32),request_sha256:op.digest,state:'inbox',desktop:null}
}
const admission=(op,ack)=>({format:'aaos.admitted/1',receipt:ack,sources:[{source_id:'src_'+'8'.repeat(24),source_revision:op.items[0].sha256,kind:'srt'}]})
const makeCopy=async(admission)=>{
  const quote='汉字🙂e\u0301',version=1
  return {format:'aaos.copy/1',admission,item:0,version,total:1,pins:[{version,
    place:{kind:'source',source_id:admission.sources[0].source_id,source_revision:admission.sources[0].source_revision,anchor_id:'anc_'+'9'.repeat(24)},
    locator:{type:'time',cue_index:1,start_ms:26500,end_ms:29900,job_id:'mobile-'+'a'.repeat(32),
      attempt:1,result_sha256:'b'.repeat(64),checksum:await sha(bytes(quote))},quote}]}
}
globalThis.confirm=()=>true
test('old receipt remains historical after a target change; phone original and exact offline pin remain',async()=>{
  const {state,op,data}=await open()
  const ack=await send(op),admit=admission(op,ack),copy=await makeCopy(admit)
  await receive(state,copy)
  assert.equal(deliveryState(state.target,op),'acknowledged')
  await receive(state,envelope(restored))
  assert.equal(deliveryState(state.target,op),'historical')
  assert.equal(new TextDecoder().decode(raw(op.items[0])),data)
  assert.equal(op.copies[0].pins[0].locator.start_ms,26500)
  assert.equal(state.ops.length,1)
  await assert.rejects(prepare(op,state.target),/已失效/)
  assert.throws(()=>moveUnsentDraft(op,state.target),/先在桌面核对/)
  await assert.rejects(receive(state,ack),/工作区不符/)
  await assert.rejects(receive(state,envelope(first)),/已失效/)
  assert.deepEqual(op.ack,ack)
  await receive(state,{format:'aaos.revoked/1',target:restored})
  assert.equal(deliveryState(state.target,op),'historical')
  assert.equal(op.copies.length,1)
})
test('exported-without-reply is not treated as known missing or retargeted',async()=>{
  const {op,state}=await open()
  const ack=await send(op)
  await receive(state,envelope(restored))
  assert.equal(deliveryState(state.target,op),'unconfirmed')
  assert.throws(()=>moveUnsentDraft(op,state.target),/先在桌面核对/)
  await assert.rejects(receive(state,ack),/工作区不符/)
  assert.equal(state.ops.length,1)
  assert.equal(op.ack,undefined)
})
test('only truly unsent selected drafts may be moved; this keeps stable identity and does not send',async()=>{
  const {op,state}=await open()
  op.target={...first}
  const id=op.id
  await receive(state,envelope(elsewhere))
  assert.equal(deliveryState(state.target,op),'retired_draft')
  moveUnsentDraft(op,state.target)
  assert.equal(deliveryState(state.target,op),'pending')
  assert.equal(op.id,id)
  assert.equal(op.digest,undefined)
  assert.equal(op.ack,undefined)
  assert.equal(state.ops.length,1)
  assert.throws(()=>moveUnsentDraft(op,state.target),/先在桌面核对/)
})
test('invalid copies do not set receipt or source; replay cannot alter original receipt or pinned source',async()=>{
  const {op,state}=await open()
  const ack=await send(op),admit=admission(op,ack)
  const copy=await makeCopy(admit),malformed=structuredClone(copy)
  malformed.total=0
  await assert.rejects(receive(state,malformed),/阅读版本不可用/)
  assert.equal(op.ack,undefined)
  assert.equal(op.sources,undefined)
  assert.deepEqual(op.copies,[])
  await receive(state,copy)
  const expected=structuredClone(op)
  const reordered=Object.fromEntries(Object.entries(ack).reverse())
  await receive(state,reordered)
  const shifted={...admit,sources:[{...admit.sources[0],source_id:'src_'+'c'.repeat(24)}]}
  const altered={...ack,desktop:{status:'test-only stale fixture'}}
  await assert.rejects(receive(state,shifted),/原件身份或版本不符/)
  await assert.rejects(receive(state,altered),/工作区不符/)
  await assert.rejects(receive(state,{...copy,total:2}),/版本冲突/)
  assert.deepEqual(op,expected)
})
const proof=(state,op,kind,receipt)=>({
  format:'aaos.reconciliation/1',target:structuredClone(state.target),operation_id:op.id,
  request_sha256:op.digest,state:kind,receipt
})
test('post-ACK S0 restore: only exact absent proof opens one explicit unsent draft, preserving H1',async()=>{
  const {op,state,data}=await open()
  const ack=await send(op)
  await receive(state,ack)
  await receive(state,envelope(restored))
  assert.equal(deliveryState(state.target,op),'historical')
  assert.throws(()=>resendMissingCapture(state,op.id),/确认缺失/)
  assert.deepEqual(reconciliationRequest(state.target,op),{format:'aaos.reconcile-request/1',operation_id:op.id,original_workspace_id:first.workspace_id,request_sha256:op.digest})
  const absent=proof(state,op,'absent',null)
  await assert.rejects(receive(state,{...absent,target:first}),/不属于当前工作区/)
  await assert.rejects(receive(state,{...absent,request_sha256:'0'.repeat(64)}),/不属于当前工作区/)
  await receive(state,absent)
  assert.equal(deliveryState(state.target,op),'reconciled_absent')
  assert.equal(state.ops.length,1)
  const draft=resendMissingCapture(state,op.id)
  assert.deepEqual(op.ack,ack)
  assert.equal(new TextDecoder().decode(raw(draft.items[0])),data)
  assert.equal(draft.replayOf,op.id)
  assert.notEqual(draft.id,op.id)
  assert.equal(draft.ack,undefined)
  assert.equal(draft.digest,undefined)
  assert.equal(draft.sources,undefined)
  assert.deepEqual(draft.copies,[])
  assert.deepEqual(draft.target,restored)
  assert.throws(()=>resendMissingCapture(state,op.id),/已有后续/)
  assert.equal(state.ops.length,2)
  await receive(state,envelope({...restored,restore_epoch:'e'.repeat(32),ticket:'f'.repeat(32)}))
  assert.equal(deliveryState(state.target,op),'historical')
  await receive(state,proof(state,op,'absent',null))
  assert.throws(()=>resendMissingCapture(state,op.id),/已有后续/)
})
test('S1 with H1 present is current receipt evidence only, stale proof cannot overrule it',async()=>{
  const {op,state}=await open()
  const ack=await send(op)
  await receive(state,envelope(restored))
  assert.equal(deliveryState(state.target,op),'unconfirmed')
  const present=proof(state,op,'present',ack)
  await assert.rejects(receive(state,{...present,receipt:{...ack,target:restored}}),/与原交接不符/)
  await receive(state,present)
  assert.equal(deliveryState(state.target,op),'reconciled_present')
  assert.deepEqual(op.ack,ack)
  assert.equal(op.sources,undefined)
  assert.equal(state.ops.length,1)
  await assert.rejects(receive(state,proof(state,op,'absent',null)),/不能用较旧的缺失结果/)
  assert.throws(()=>resendMissingCapture(state,op.id),/确认缺失/)
  await receive(state,envelope(elsewhere))
  assert.throws(()=>reconciliationRequest(state.target,op),/只能为当前工作区/)
  await assert.rejects(receive(state,proof(state,op,'absent',null)),/不属于当前工作区/)
  assert.equal(deliveryState(state.target,op),'historical')
})

test('two restored-workspace outcomes never move or duplicate the original fixed V1 reading pin',async()=>{
  const {op,state,data}=await open()
  const ack=await send(op)
  const copy=await makeCopy(admission(op,ack))
  await receive(state,copy)
  const fixed=structuredClone(op.copies[0])
  const stable=()=>{
    assert.deepEqual(op.copies,[fixed])
    assert.deepEqual(op.ack,ack)
    assert.equal(new TextDecoder().decode(raw(op.items[0])),data)
    assert.deepEqual(fixed.pins.map(({version,locator})=>[version,locator.cue_index,locator.start_ms,locator.end_ms]),[[1,1,26500,29900]])
  }

  // Restoring a snapshot from after delivery preserves evidence without replay.
  await receive(state,envelope(restored))
  await receive(state,proof(state,op,'present',ack))
  assert.equal(deliveryState(state.target,op),'reconciled_present')
  assert.throws(()=>resendMissingCapture(state,op.id),/确认缺失/)
  assert.equal(state.ops.length,1)
  stable()

  // In a later restore the workspace requires newly verified proof; a former
  // snapshot's result and a query error do not say the material is missing.
  const previous=proof(state,op,'present',ack)
  const beforeDelivery={...restored,restore_epoch:'a'.repeat(32),ticket:'b'.repeat(32)}
  await receive(state,envelope(beforeDelivery))
  await assert.rejects(receive(state,previous),/不属于当前工作区/)
  await assert.rejects(receive(state,proof(state,op,'query_error',null)),/不属于当前工作区/)
  assert.throws(()=>resendMissingCapture(state,op.id),/确认缺失/)
  assert.equal(state.ops.length,1)
  stable()

  // Verified absence permits only a manual draft. Revoke before draft creation
  // to prove that an old absence receipt cannot authorize a new queued draft.
  await receive(state,proof(state,op,'absent',null))
  assert.equal(deliveryState(state.target,op),'reconciled_absent')
  assert.equal(state.ops.length,1)
  await receive(state,{format:'aaos.revoked/1',target:beforeDelivery})
  assert.throws(()=>resendMissingCapture(state,op.id),/确认缺失/)
  assert.equal(state.ops.length,1)
  stable()
})

test('revoked persisted snapshot preserves old V1 and cannot reactivate through stale envelopes',async()=>{
  const {state,op}=await open()
  const ack=await send(op)
  const pin=await makeCopy(admission(op,ack))
  await receive(state,pin)
  await receive(state,{format:'aaos.revoked/1',target:first})
  const reloaded=JSON.parse(JSON.stringify(state))
  const prior=structuredClone(reloaded)
  await assert.rejects(receive(reloaded,envelope(first)),/已失效/)
  await assert.rejects(receive(reloaded,ack),/工作区不符/)
  await assert.rejects(receive(reloaded,pin),/工作区不符/)
  assert.throws(()=>resendMissingCapture(reloaded,op.id),/确认缺失/)
  await assert.rejects(prepare(reloaded.ops[0],reloaded.target),/先导入/)
  assert.deepEqual(reloaded,prior)
  assert.equal(reloaded.target,null)
  assert.deepEqual(reloaded.ops[0].copies[0].pins[0],pin.pins[0])
})

test('SRT copy text must match its exact source cue and rejected import is atomic',async()=>{
  const {state,op}=await open()
  const ack=await send(op)
  const copy=await makeCopy(admission(op,ack))
  const changed=structuredClone(copy)
  changed.pins[0].quote='这不是原件中的字幕'
  changed.pins[0].locator.checksum=await sha(bytes(changed.pins[0].quote))
  const before=structuredClone(state)
  await assert.rejects(receive(state,changed),/字幕内容与原件不符/)
  assert.deepEqual(state,before)
  await receive(state,copy)
  assert.equal(op.copies[0].pins[0].locator.cue_index,1)
})
test('SRT cue text keeps significant spacing and multiple lines like the desktop worker',async()=>{
  const {cues}=await import('./exchange.js')
  const [op]=[await collect([new File(['1\r\n00:00:02,000 --> 00:00:03,000\r\n  原文  \r\n第二行  \r\n'],'spacing.srt')],'','')]
  assert.equal(cues(op.items[0])[0].quote,'  原文  \n第二行  ')
})

test('PDF copy keeps the exact two-part path and numeric character range',async()=>{
  const state=structuredClone(state0)
  await receive(state,envelope(first))
  const op=await collect([new File(['%PDF-1.7\nsynthetic'],'样例.pdf')],'','')
  state.ops.push(op)
  const ack=await send(op)
  const admit=admission(op,ack)
  admit.sources[0].kind='pdf'
  const copy=await makeCopy(admit)
  const pin=copy.pins[0]
  pin.locator={type:'pdf_line',kind:'line',path:['page-2','line-5'],char_start:10,
    char_end:10+Array.from(pin.quote).length,job_id:'mobile-'+'a'.repeat(32),
    attempt:1,result_sha256:'b'.repeat(64),checksum:await sha(bytes(pin.quote))}
  for(const locator of [{...pin.locator,path:['page-2','line-5','line-99']},
    {...pin.locator,path:{0:'page-2',1:'line-5'}},{...pin.locator,char_end:String(pin.locator.char_end)}]){
    const previous=structuredClone(state)
    await assert.rejects(receive(state,{...copy,pins:[{...pin,locator}]}),/PDF 页段无法定位/)
    assert.deepEqual(state,previous)
  }
  await receive(state,copy)
  assert.deepEqual(op.copies[0].pins[0],pin)
})


test('SRT copy windows cannot reorder or duplicate one original cue under another anchor',async()=>{
  const {state,op}=await open()
  const ack=await send(op)
  const copy=await makeCopy(admission(op,ack))
  const second=copy.pins[0]
  const firstPin={...second,place:{...second.place,anchor_id:'anc_'+'a'.repeat(24)},
    locator:{...second.locator,cue_index:0,start_ms:2000,end_ms:3000}}
  const prior=structuredClone(state)
  await assert.rejects(receive(state,{...copy,pins:[second,firstPin],total:2}),/原件顺序/)
  assert.deepEqual(state,prior)
  await receive(state,{...copy,pins:[firstPin],total:2})
  const window={...copy,format:'aaos.copy-window/1',start_ordinal:1,next_ordinal:null,total:2}
  const altered={...firstPin,place:{...firstPin.place,anchor_id:'anc_'+'c'.repeat(24)}}
  const pinned=structuredClone(state)
  await assert.rejects(receive(state,{...window,pins:[altered]}),/原件顺序/)
  assert.deepEqual(state,pinned)
  await receive(state,window)
  await receive(state,window)
  assert.deepEqual(op.copies[0].pins.map(p=>p.locator.cue_index),[0,1])
})

test('SRT copy cannot announce more positions than the original contains',async()=>{
  const {state,op}=await open()
  const ack=await send(op), copy=await makeCopy(admission(op,ack))
  const before=structuredClone(state)
  await assert.rejects(receive(state,{...copy,total:3}),/位置总数超过原件/)
  assert.deepEqual(state,before)
  const first={...copy.pins[0],place:{...copy.pins[0].place,anchor_id:'anc_'+'c'.repeat(24)},
    locator:{...copy.pins[0].locator,cue_index:0,start_ms:2000,end_ms:3000}}
  await receive(state,{...copy,total:2,pins:[first]})
  const window={...copy,format:'aaos.copy-window/1',total:2,start_ordinal:1,next_ordinal:null}
  await receive(state,window)
  await receive(state,window)
  assert.deepEqual(op.copies[0].pins.map(p=>p.locator.cue_index),[0,1])
})

test('desktop-compatible padded SRT headers and empty cues keep the later fixed ordinal', async()=>{
  const {cues}=await import('./exchange.js')
  const original=' 001 \r\n  00:00:01,000 --> 00:00:01,000  \r\n\r\n 002 \r\n 00:00:02,5 --> 00:00:04.5  X1:10 \r\n  第二条 🌊  \r\n'
  const op=await collect([new File([original],'desktop-compatible.srt')],'','')
  const result=cues(op.items[0])
  assert.deepEqual(result,[
    {quote:'',locator:{type:'time',cue_index:0,start_ms:1000,end_ms:1000}},
    {quote:'  第二条 🌊  ',locator:{type:'time',cue_index:1,start_ms:2500,end_ms:4500}}
  ])
})

test('a bounded fixed copy can cite the original cue beyond the optional raw preview limit',async()=>{
  const {cues}=await import('./exchange.js')
  const state=structuredClone(state0)
  await receive(state,envelope(first))
  const prelude='1\n00:00:00,000 --> 00:00:00,000\n\n'.repeat(5000)
  const original=prelude+'5001\n00:00:26,500 --> 00:00:29,900\n汉字🙂e\u0301\n'
  const op=await collect([new File([original],'long-course.srt')],'','')
  state.ops.push(op)
  const ack=await send(op)
  assert.throws(()=>cues(op.items[0]),/字幕暂不可定位/)
  const fixed=await makeCopy(admission(op,ack))
  const pin=fixed.pins[0]
  pin.locator.cue_index=5000
  await receive(state,fixed)
  assert.deepEqual(op.copies[0].pins,[pin])
  const previous=structuredClone(state)
  const wrong=structuredClone(fixed)
  wrong.pins[0].locator.cue_index=5001
  await assert.rejects(receive(state,wrong),/字幕序号或时间/)
  assert.deepEqual(state,previous)
})


test('a fixed phone reading copy does not authorize an unsupported knowledge or practice handoff',async()=>{
  const {state,op}=await open()
  const ack=await send(op),admit=admission(op,ack)
  await receive(state,await makeCopy(admit))
  const before=structuredClone(state)
  // Deliberately unregistered negative fixture, not a supported production protocol.
  await assert.rejects(receive(state,{format:'unsupported.knowledge-practice.test/1',target:first,
    knowledge:{status:'accepted'},practice:{state:'created'}}),/请选择桌面导出的工作区、回执或阅读副本/)
  assert.deepEqual(state,before)
  assert.equal(op.copies[0].pins[0].locator.start_ms,26500)
  assert.equal(deliveryState(state.target,op),'acknowledged')
})

test('my resources reads existing v1 objects without upgrading the store, opening anything or changing wire bytes',async()=>{
  const {state,op}=await open()
  const body=await prepare(op,first)
  state.notes={[op.id+'-0-0-1']:'第二处的笔记'}
  state.ops.unshift({id:'e'.repeat(32),progress:{note:'only an outbound operation'},items:[],copies:[]})
  const snapshot=structuredClone(state)
  const {items,total}=resourcePage(state)
  assert.equal(total,2)
  assert.deepEqual(new Set(items.map(r=>r.form)),new Set(['source','annotation']))
  assert.equal(items.find(r=>r.form==='annotation').cursor,1)
  assert.ok(items.every(r=>!r.added&&!r.viewed&&!r.updated))
  assert.equal(resourcePage(state,{section:'recent',sort:'viewed'}).total,0)
  assert.deepEqual(state,snapshot)
  const key=items.find(r=>r.form==='source').key
  resourceShelf(state).stars.push(key)
  state.resources.groups.push({id:'g',name:'测试集合',members:[key]})
  state.resources.labels[key]=['现场观察']
  assert.equal(resourcePage(state,{section:'stars',tag:'现场观察'}).total,1)
  assert.equal(resourcePage(state,{section:'group',group:'g'}).items[0].key,key)
  assert.equal(resourcePage(state,{section:'stars',tag:'未知'}).total,0)
  assert.equal(await prepare(op,first),body)
  assert.ok(!JSON.stringify(state.resources).includes('content_base64'))
  assert.deepEqual(state.ops,snapshot.ops)
})
test('my resources keeps fixed versions independent and a revoked handoff historical without redirecting a missing reference',async()=>{
  const {state,op}=await open(),ack=await send(op),admit=admission(op,ack)
  await receiveLocal(state,ack)
  assert.equal(resourcePage(state,{stage:'received'}).total,1)
  assert.equal(resourcePage(state,{stage:'admitted'}).total,0)
  const copy=await makeCopy(admit)
  await receiveLocal(state,copy)
  const before=structuredClone(state)
  await receiveLocal(state,copy)
  assert.deepEqual(state,before)
  const v1=resourcePage(state,{form:'copy'}).items[0]
  assert.equal(v1.v,1);assert.ok(v1.added>0)
  const next=structuredClone(copy)
  next.version=next.pins[0].version=2
  next.pins[0].locator.result_sha256='c'.repeat(64)
  next.pins[0].place.anchor_id='anc_'+'d'.repeat(24)
  resourceShelf(state).stars.push(v1.key)
  await receiveLocal(state,next)
  state.notes={[copy.pins[0].place.anchor_id]:'只属于固定第一版'}
  assert.equal(resourcePage(state,{kind:'annotation'}).items[0].v,1)
  assert.equal(resourcePage(state,{stage:'admitted'}).total,3)
  assert.equal(resourcePage(state,{form:'copy'}).total,2)
  assert.equal(resourcePage(state,{section:'stars'}).items[0].v,1)
  const recent=sort=>resourcePage(state,{section:'recent',sort}).items.map(r=>r.key)
  const sorts=['viewed','added','updated']
  for(const sort of sorts)assert.deepEqual(recent(sort),[])
  resourceShelf(state).opened[v1.key]=Date.now()
  for(const sort of sorts){
    assert.deepEqual(recent(sort),[v1.key])
    assert.equal(resourcePage(state,{sort}).total,4)
  }
  await receiveLocal(state,{format:'aaos.revoked/1',target:first})
  assert.equal(resourcePage(state,{stage:'admitted'}).total,0)
  assert.equal(resourcePage(state,{stage:'historical'}).total,3)
  assert.equal(resourcePage(state,{section:'stars'}).items[0].key,v1.key)
  op.copies=op.copies.filter(c=>c.version!==1)
  assert.equal(resourcePage(state,{section:'stars'}).total,0)
  for(const sort of sorts)assert.deepEqual(recent(sort),[])
  assert.equal(resourcePage(state,{kind:'annotation'}).total,0)
  assert.equal(resourcePage(state,{form:'copy'}).items[0].v,2)
  op.items[0].content_base64=''
  assert.equal(resourcePage(state).total,0)
})
test('a material replay adds no duplicate original and never retargets unrelated titles',async()=>{
  const {state,op}=await open()
  const key=resourcePage(state).items[0].key
  await send(op);await receive(state,envelope(restored))
  await receive(state,{format:'aaos.reconciliation/1',operation_id:op.id,target:restored,
    request_sha256:op.digest,state:'absent',receipt:null})
  resendMissingCapture(state,op.id)
  assert.equal(resourcePage(state).total,1)
  assert.equal(resourcePage(state).items[0].key,key)
  const separate=await collect([new File(['1 --> 2'],'合成字幕.srt')],'','')
  state.ops.unshift(separate)
  assert.equal(resourcePage(state,{q:'合成字幕'}).total,2)
})
test('resource visibility and filters precede pagination, with stable equal-time and equal-name keys and bound cursors',async()=>{
  const {state,op}=await open()
  const now=Date.UTC(2026,11,28)
  state.ops=Array.from({length:1051},(_,i)=>({...op,id:(i+1).toString(16).padStart(32,'0'),savedAt:now}))
  const shelf=resourceShelf(state)
  const all=resourcePage(state,{sort:'title'},{limit:1200,now})
  assert.equal(all.total,1051)
  shelf.stars=all.items.slice(-37).map(r=>r.key)
  shelf.labels[shelf.stars.at(-1)]=['本地']
  const starred=resourcePage(state,{section:'stars',days:7},{limit:30,now})
  assert.equal(starred.total,37)
  assert.equal(starred.items.length,30)
  assert.equal(resourcePage(state,{section:'stars',q:'本地'},{now}).total,1)
  assert.equal(resourcePage(state,{days:7},{now:now+8*86400000}).total,0)
  let after=null
  const ids=[]
  do{
    const result=resourcePage(state,{sort:'title'},{limit:23,after,now})
    ids.push(...result.items.map(r=>r.key));after=result.next
  }while(after)
  assert.deepEqual(ids,all.items.map(r=>r.key))
  assert.equal(new Set(ids).size,1051)
  const page=resourcePage(state)
  assert.throws(()=>resourcePage(state,{kind:'srt'},{after:page.next}),/刷新/)
  assert.throws(()=>resourcePage({...state,target:restored},{},{after:page.next}),/刷新/)
  assert.throws(()=>resourcePage({...state,target:elsewhere},{},{after:page.next}),/刷新/)
  assert.throws(()=>resourcePage({...state,seq:1},{},{after:page.next}),/刷新/)
  assert.throws(()=>resourcePage(state,{},{after:{...page.next,time:now+1}}),/刷新/)
})
