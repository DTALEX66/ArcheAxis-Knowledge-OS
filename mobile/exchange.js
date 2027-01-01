// The browser owns only drafts, receipts and selected reading copies.
// One atomic transaction per action. A stale tab cannot overwrite a newer queue.
const encoder=new TextEncoder()
export const uuid=()=>crypto.randomUUID().replaceAll('-','')
export const bytes=s=>encoder.encode(s)
export const sha=async b=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',b)),n=>n.toString(16).padStart(2,'0')).join('')
export const ensure=(test,reason)=>{if(!test) throw Error(reason)}
export const raw=item=>Uint8Array.from(atob(item.content_base64),c=>c.charCodeAt(0))
export const text=item=>new TextDecoder('utf-8',{fatal:true}).decode(raw(item))
export const limit=8*1024*1024
export const same=(a,b)=>!!a&&!!b&&a.workspace_id===b.workspace_id&&a.restore_epoch===b.restore_epoch&&a.ticket===b.ticket
// A historical receipt is not evidence about the current desktop generation.
export function deliveryState(current,op){
  if(!op.target||same(current,op.target))return op.ack?'acknowledged':'pending'
  if(same(current,op.reconciliation?.target))return op.reconciliation.state==='present'?'reconciled_present':'reconciled_absent'
  if(op.ack)return 'historical'
  return op.digest?'unconfirmed':'retired_draft'
}
export function moveUnsentDraft(op,current){
  ensure(current&&deliveryState(current,op)==='retired_draft'&&!op.progress&&!op.digest&&!op.ack&&!op.sources
      &&op.items.length&&!op.copies.length,'此旧包可能已经送达。请保留原件，先在桌面核对。')
  op.target={...current}
}
export function reconciliationRequest(current,op){
  ensure(current&&op?.target&&op.digest&&!op.progress&&op.items.length&&op.target.workspace_id===current.workspace_id
    &&!same(current,op.target),'只能为当前工作区中的旧资料交接导出核查请求。')
  return {format:'aaos.reconcile-request/1',operation_id:op.id,original_workspace_id:op.target.workspace_id,request_sha256:op.digest}
}
export function resendMissingCapture(state,id){
  const old=state.ops.find(op=>op.id===id)
  ensure(old&&deliveryState(state.target,old)==='reconciled_absent'&&!old.progress
    &&old.items.length&&old.items.every(i=>i.content_base64),'只能重新提交在当前库确认缺失且仍保有原件的资料。')
  ensure(!state.ops.some(op=>op.replayOf===id),'已有后续重送草稿，请在那里核对，避免再增加一份。')
  const draft={id:uuid(),items:old.items,progress:null,copies:[],target:{...state.target},replayOf:id}
  state.ops.unshift(draft)
  return draft
}
function sameDocument(a,b){
  if(a===b)return true
  if(a===null||b===null||typeof a!=='object'||typeof b!=='object'||Array.isArray(a)!==Array.isArray(b))return false
  const keys=Object.keys(a)
  return keys.length===Object.keys(b).length&&keys.every(k=>Object.hasOwn(b,k)&&sameDocument(a[k],b[k]))
}
const validHash=v=>typeof v==='string'&&/^[0-9a-f]{64}$/.test(v)
const validId=v=>typeof v==='string'&&/^[0-9a-f]{32}$/.test(v)
export const state0={seq:0,ops:[],theme:'dark'}
let db
export async function open(){
  db=await new Promise((ok,no)=>{
    const r=indexedDB.open('aaos-companion',1)
    r.onupgradeneeded=()=>r.result.createObjectStore('local')
    r.onsuccess=()=>ok(r.result)
    r.onerror=()=>no(r.error)
  })
  return readState()
}
export function readState(){
  return new Promise((ok,no)=>{
    const r=db.transaction('local').objectStore('local').get('state')
    r.onsuccess=()=>ok(r.result||structuredClone(state0))
    r.onerror=()=>no(r.error)
  })
}
export class StateChanged extends Error{
  constructor(){super('另一个窗口已保存新内容。请先保留未保存的编辑，再重新打开。')}
}
export function commit(next){
  return new Promise((ok,no)=>{
    const tx=db.transaction('local','readwrite',{durability:'strict'})
    const store=tx.objectStore('local')
    const r=store.get('state')
    tx.onabort=()=>no(Error('存储空间不足或写入中断。请保留原件，释放空间后重试。'))
    let sequence
    tx.oncomplete=()=>{next.seq=sequence;ok(next)}
    r.onsuccess=()=>{
      if((r.result?.seq||0)!==next.seq){no(new StateChanged());tx.abort();return}
      sequence=next.seq+1
      store.put({...next,seq:sequence},'state')
    }
  })
}
function* subtitleTimeline(item){
  const ms=s=>s.split(/[:,.]/).reduce((v,n,i)=>v*(i===3?1000:60)+Number(i===3?n.padEnd(3,'0'):n),0)
  let i=0
  for(const block of text(item).replace(/\r\n?/g,'\n').split(/\n\s*\n/)){
    const lines=block.split('\n').filter(line=>line.trim())
    if(!lines.length)continue
    // Match the desktop worker's header whitespace without altering cue text.
    // Keep empty and zero-duration cues in the timeline so later Core ordinals
    // stay stable even when an empty cue is not exported as a reading pin.
    const firstTiming=/^\d+$/.test(lines[0].trim())?1:0
    const match=(lines[firstTiming]||'').trim().match(/^(\d+:[0-5]\d:[0-5]\d[,.]\d{1,3})\s*-->\s*(\d+:[0-5]\d:[0-5]\d[,.]\d{1,3})(?:\s+(.*))?$/)
    const start=match?ms(match[1]):NaN,end=match?ms(match[2]):NaN
    ensure(match&&!match[3]?.includes('-->')&&Number.isSafeInteger(start)&&Number.isSafeInteger(end)&&end>=start,
      '字幕暂不可定位。请在桌面核对时间和编码。')
    yield {quote:lines.slice(firstTiming+1).join('\n'),locator:{type:'time',cue_index:i++,start_ms:start,end_ms:end}}
  }
}
export function cues(item){
  const preview=[]
  for(const cue of subtitleTimeline(item)){
    ensure(preview.length<5000,'字幕暂不可定位。请在桌面核对时间和编码。')
    preview.push(cue)
  }
  return preview
}

async function item(name,kind,b){
  ensure(b.length>0&&b.length<=limit,'原件为空或超过 8 MiB。请在桌面处理。')
  ensure(bytes(name).length<=240&&!/^[.]|[\\/:<>"|?*\x00-\x1f\x7f-\x9f\u202a-\u202e\u2066-\u2069]/.test(name)&&name.trim()===name,'文件名过长或含路径、控制字符。请改名后再选。')
  let data=''
  for(let i=0;i<b.length;i+=16384)data+=String.fromCharCode(...b.subarray(i,i+16384))
  const value={name,kind,size:b.length,sha256:await sha(b),content_base64:btoa(data)}
  if(kind==='pdf')ensure(data.startsWith('%PDF-'),'文件头无法识别，请核对 PDF。')
  if(kind==='srt'){
    let subtitle
    try{subtitle=text(value)}catch{throw Error('请用 UTF-8 编码保存字幕后再选。')}
    ensure(!subtitle.includes('\0'),'字幕含无效字符。请用 UTF-8 编码保存后再选。')
    ensure(subtitle.includes('-->'),'请核对字幕时间轴。')
  }
  return value
}
export async function collect(files,url,note){
  ensure(files.length+Number(!!url)+Number(!!note)<=8,'每次最多收 8 项，请分开保存。')
  const incoming=files.reduce((sum,f)=>sum+f.size,0)+bytes(url+note).length
  ensure(incoming<=limit,'选中的文件超过 8 MiB，请分开收集或在桌面处理。')
  const space=await navigator.storage?.estimate?.().catch(()=>null)
  if(space?.quota>0)ensure(space.usage+Math.ceil(incoming*4/3)<=space.quota,'存储空间不足。请保留原件，释放空间后再保存。')
  const items=[]
  let total=0
  for(const f of files){
    total+=f.size
    ensure(total<=limit,'选中的文件超过 8 MiB，请分开收集或在桌面处理。')
    const kind=f.name.split('.').pop().toLowerCase()
    ensure(/\.(srt|pdf)$/i.test(f.name),'请选择扩展名为 .pdf 或 .srt 的原件。照片、扫描件和音视频请在桌面处理。')
    items.push(await item(f.name,kind,new Uint8Array(await f.arrayBuffer())))
  }
  if(url){
    const u=new URL(url)
    ensure(['https:','http:'].includes(u.protocol)&&!u.username&&!u.password&&!u.href.includes('@')&&bytes(u.href).length<=4096,'请使用不带账户信息的网页链接。')
    items.push(await item('网页链接.txt','link',bytes(u.href)))
  }
  if(note){
    ensure(note.trim()&&bytes(note).length<=65536&&!note.includes('\0'),'说明为空、过长或含无效字符。')
    items.push(await item('收集说明.txt','note',bytes(note)))
  }
  ensure(items.length&&items.reduce((s,i)=>s+i.size,0)<=limit,'请选择原件、粘贴链接或填写说明，合计最多 8 MiB。')
  ensure(new Set(items.map(i=>i.sha256)).size===items.length,'选中了相同内容，请只保留一份。')
  return {id:uuid(),items,progress:null,copies:[]}
}
export function wire(op){
  return JSON.stringify({format:'aaoshandoff/1',operation_id:op.id,target:op.target,items:op.items,progress:op.progress})
}
export async function prepare(op,target){
  ensure(target,'先导入桌面工作区文件。草稿已保存在手机。')
  ensure(!op.target||same(target,op.target),'旧交接标识已失效。请核对工作区，另存为新草稿。')
  op.target=target
  const body=wire(op)
  const digest=await sha(bytes(body))
  ensure(!op.digest||digest===op.digest,'原包内容已改变，请另存新草稿。')
  op.digest=digest
  return body
}
export async function receive(state,data){
  const f=data.format
  if(f==='aaos.target/1'){
    const t=data.target
    ensure(validId(t.ticket)&&validId(t.workspace_id)&&(t.restore_epoch==='initial'||validId(t.restore_epoch)),'工作区文件无效。')
    const target={ticket:t.ticket,workspace_id:t.workspace_id,restore_epoch:t.restore_epoch}
    ensure(!state.retired?.includes(t.ticket),'已失效的工作区文件。请从桌面重新取得。')
    if(state.target&&!same(state.target,t)){
      ensure(state.target.ticket!==target.ticket,'工作区文件无效，请从桌面重新取得。')
      ensure(confirm('更换交接工作区或恢复代次？旧包保留，不能自动重发。'),'已保留原工作区。')
      state.retired=[...(state.retired||[]),state.target.ticket]
    }
    state.target=target
    return '已记住工作区。仍通过文件交接。'
  }
  if(f==='aaos.revoked/1'){
    ensure(same(state.target,data.target),'撤销记录不属于此工作区。')
    state.retired=[...(state.retired||[]),state.target.ticket]
    state.target=null
    return '交接已撤销。手机副本保留。'
  }
  if(f==='aaos.reconciliation/1'){
    const op=state.ops.find(o=>o.id===data.operation_id)
    ensure(state.target&&same(state.target,data.target)&&op?.digest&&op.target&&!op.progress&&op.items.length
      &&op.target.workspace_id===state.target.workspace_id&&!same(state.target,op.target)
      &&data.request_sha256===op.digest&&['absent','present'].includes(data.state),'复核结果不属于当前工作区或原交接操作。')
    const ack=data.receipt
    if(data.state==='present'){
      ensure(ack?.format==='aaos.receipt/1'&&ack.operation_id===op.id&&validId(ack.receipt_id)
        &&same(ack.target,op.target)&&ack.request_sha256===op.digest&&ack.state==='inbox'
        &&(!op.ack||sameDocument(op.ack,ack)),'复核回执与原交接不符。')
    }else{
      ensure(ack===null,'缺失结果不能更改原回执。')
    }
    const prior=op.reconciliation
    ensure(!same(state.target,prior?.target)||prior.state!=='present'||data.state==='present','当前库已确认存在，不能用较旧的缺失结果覆盖。')
    if(data.state==='present')op.ack??=ack
    op.reconciliation={target:{...state.target},state:data.state}
    return data.state==='present'?'当前收件箱已确认存在。':'当前收件箱未找到原交接。'
  }
  if(f==='aaos.choice/1'){
    const a=data.receipt, v=data.selection
    const op=state.ops.find(o=>o.id===a?.operation_id)
    const pin=op?.progress?.pin
    ensure(pin&&op.digest===a.request_sha256&&a.format==='aaos.receipt/1'
      &&a.state==='candidate'&&validId(a.receipt_id)&&same(op.target,a.target)&&same(state.target,a.target)
      &&(!op.ack||sameDocument(op.ack,a))&&v?.workspace_id===a.target.workspace_id
      &&v.restore_epoch===a.target.restore_epoch&&v.status==='resumable'
      &&Number.isSafeInteger(v.revision)&&v.revision>0
      &&sameDocument(v.place,pin.place)&&sameDocument(v.locator,pin.locator),
      '续点选择与当前工作区或原候选不符。')
    const record={revision:v.revision,place:v.place,locator:v.locator}
    ensure(!op.choice||v.revision>op.choice.revision||sameDocument(op.choice,record),
      '此选择回件早于已收到的结果。')
    op.ack??=a
    op.choice=record
    return '桌面已明确采用这处续点。手机自己的阅读进度未改动。'
  }
  const isWindow=f==='aaos.copy-window/1'
  const isCopy=f==='aaos.copy/1'||isWindow
  ensure(f==='aaos.receipt/1'||f==='aaos.admitted/1'||isCopy,'请选择桌面导出的工作区、回执或阅读副本。')
  const admission=isCopy?data.admission:f==='aaos.admitted/1'?data:null
  const ack=admission?admission.receipt:data
  const op=state.ops.find(o=>o.id===ack.operation_id)
  ensure(op?.digest&&validId(ack.receipt_id)&&ack.format==='aaos.receipt/1'&&same(ack.target,op.target)&&same(state.target,op.target)
      &&ack.request_sha256===op.digest&&(!op.ack||sameDocument(ack,op.ack))&&ack.state===(op.progress?'candidate':'inbox'),'回执与原包或工作区不符。待发内容已保留。')
  if(!admission){
    op.ack??=ack
    return op.progress?'桌面已保留候选续点。':'桌面收件箱已收到。'
  }
  ensure(!op.progress&&admission.format==='aaos.admitted/1'&&Array.isArray(admission.sources)
    &&admission.sources.length===op.items.length&&op.items.every((i,k)=>{
      const s=admission.sources[k]
      return s.source_revision===i.sha256&&s.kind===i.kind&&/^src_[0-9a-f]{24}$/.test(s.source_id)
    })&&(!op.sources||sameDocument(op.sources,admission.sources)),'原件身份或版本不符，请在桌面重导。')
  if(!isCopy){
    op.ack??=ack
    op.sources??=admission.sources
    return '已正式入库。解析和核对请在桌面进行。'
  }
  const {item,version,pins,total}=data
  const s=admission.sources[item]
  ensure(Number.isSafeInteger(item)&&item>=0&&s&&Number.isSafeInteger(version)&&version>0&&Array.isArray(pins)&&pins.length
    &&pins.length<=64&&Number.isSafeInteger(total)&&total>=pins.length,'阅读版本不可用。')
  const start=isWindow?data.start_ordinal:0
  const end=start+pins.length
  ensure(Number.isSafeInteger(start)&&start>=0&&end<=total
    &&(!isWindow||data.next_ordinal===(end<total?end:null)),'补充位置范围无效，请在桌面重新导出。')
  const old=op.copies.find(c=>c.item===item&&c.version===version)
  // Do not allow a window to stand in for position zero or to skip a missing range.
  ensure(start<=(old?.pins.length??0),'缺少前面的固定位置，请先导入前一段。')
  let timeline
  if(s.kind==='srt'){
    ensure(op.items[item].size<=limit,'字幕原件超过 8 MiB，请在桌面查看。')
    timeline=new Map()
    let previous=start>0?old.pins[start-1].locator.cue_index:-1
    for(const p of pins){
      const index=p.locator.cue_index
      ensure(Number.isSafeInteger(index)&&index>previous,'字幕位置需按原件顺序且不能重复。')
      timeline.set(index,null)
      previous=index
    }
    // Core returns a bounded window, not a local preview. Count every original
    // cue to verify total, but keep only this window's positions in memory.
    let count=0
    for(const cue of subtitleTimeline(op.items[item])){
      if(timeline.has(cue.locator.cue_index))timeline.set(cue.locator.cue_index,cue)
      count++
    }
    ensure(total<=count,'字幕副本声明的位置总数超过原件。请在桌面重新导出。')
  }
  const job=pins[0].locator.job_id
  for(const p of pins){
    const l=p.locator
    ensure(p.version===version&&p.place.source_id===s.source_id&&p.place.source_revision===s.source_revision
      &&/^anc_[0-9a-f]{24}$/.test(p.place.anchor_id)&&p.place.kind==='source'&&l.job_id===job&&/^mobile-[0-9a-f]{32}$/.test(job)
      &&l.attempt===pins[0].locator.attempt&&Number.isInteger(l.attempt)&&l.attempt>0&&validHash(l.result_sha256)
      &&l.result_sha256===pins[0].locator.result_sha256&&typeof p.quote==='string'&&l.checksum===await sha(bytes(p.quote)),'定位校验失败，请重新导出该版本。')
    if(timeline){
      const cue=timeline.get(l.cue_index)
      const line=cue?.locator
      ensure(l.type==='time'&&Number.isInteger(l.cue_index)&&line&&line.start_ms===l.start_ms&&line.end_ms===l.end_ms,'字幕序号或时间与原件不符。')
      ensure(p.quote===cue.quote,'字幕内容与原件不符，请在桌面重新导出。')
    }else{
      ensure(s.kind==='pdf'&&l.type==='pdf_line'&&l.kind==='line'&&Array.isArray(l.path)&&l.path.length===2&&l.path.every(x=>typeof x==='string')
        &&/^page-[1-9]\d*$/.test(l.path[0])&&/^line-[1-9]\d*$/.test(l.path[1])
        &&Number.isSafeInteger(l.char_start)&&l.char_start>=0&&Number.isSafeInteger(l.char_end)
        &&l.char_end-l.char_start===Array.from(p.quote).length,'PDF 页段无法定位。')
    }
  }
  ensure(new Set(pins.map(p=>p.place.anchor_id)).size===pins.length,
    '重复的固定位置，请在桌面重新导出。')
  if(old){
    const base=old.pins[0].locator
    const incoming=pins[0].locator
    const matches=old.total===total&&base.job_id===incoming.job_id&&base.attempt===incoming.attempt
      &&base.result_sha256===incoming.result_sha256
    const overlap=Math.min(pins.length,old.pins.length-start)
    ensure(matches&&sameDocument(old.pins.slice(start,start+overlap),pins.slice(0,overlap)),
      '版本冲突。保留旧版，请在桌面核对。')
    if(overlap<pins.length){
      const existing=new Set(old.pins.map(p=>p.place.anchor_id))
      ensure(pins.slice(overlap).every(p=>!existing.has(p.place.anchor_id)),
        '重复的固定位置，请在桌面重新导出。')
      old.pins.push(...pins.slice(overlap))
    }
  }else{
    op.copies.push({item,version,pins,total})
  }
  op.ack??=ack
  op.sources??=admission.sources
  return '已留存 V'+version+'，可在手机继续。'
}

// Local references only. Never include these fields in wire(), receipts or
// reading pins. Existing v1 databases need no upgrade or guessed timestamps.
export function resourceShelf(s){
  return s.resources??={stars:[],groups:[],views:[],labels:{},opened:{},noted:{}}
}
export function resourceIdentity(s,o,k,copy=null,byId=null){
  const item=o.items[k]
  if(copy)return ['copy',o.id,k,item.sha256,copy.version,copy.pins[0].locator.result_sha256].join('/')
  // A confirmed-missing resend refers to an existing original. An independent
  // capture with the same title or even the same bytes has its own identity.
  const seen=new Set()
  while(o.replayOf&&!seen.has(o.id)){
    seen.add(o.id)
    const prior=byId?byId.get(o.replayOf):s.ops.find(x=>x.id===o.replayOf)
    const match=prior?.items[k]
    if(!match||match.kind!==item.kind||match.sha256!==item.sha256)break
    o=prior
  }
  return ['source',o.id,k,item.sha256].join('/')
}
const timeValue=t=>Number.isSafeInteger(t)&&t>0&&t<=8640000000000000?t:0
const resourceKinds={pdf:'PDF',srt:'字幕',note:'笔记',link:'链接'}
export const resourceTime=(r,sort)=>sort==='viewed'?r.viewed:sort==='updated'?r.updated:r.added
export function localResources(s){
  const shelf=s.resources,byId=new Map(s.ops.map(o=>[o.id,o])),rows=new Map(),positions=new Map(),anchors=new Map()
  const starSet=new Set(shelf?.stars)
  const decorate=r=>({...r,star:starSet.has(r.key),tags:shelf?.labels[r.key]||[],viewed:timeValue(shelf?.opened[r.key])||
    (r.form!=='annotation'&&r.o.last?.[r.k]===r.v?timeValue(r.o.seen?.[r.k]):0)})
  for(const o of s.ops){
    if(o.progress||!validId(o.id))continue
    const old=!!o.target&&!same(o.target,s.target)
    const stage=old?'historical':o.sources?'admitted':o.ack?'received':'saved'
    for(const [k,i] of o.items.entries()){
      if(!i?.content_base64||!validHash(i.sha256)||!Object.hasOwn(resourceKinds,i.kind))continue
      let content=''
      if(i.kind==='link'||i.kind==='note'){
        try{content=text(i)}catch{continue}
      }
      const name=content||i.name
      const key=resourceIdentity(s,o,k,null,byId),base=byId.get(key.split('/')[1])||o
      const original={o,k,i,key,name,kind:i.kind,format:resourceKinds[i.kind],form:'source',
        v:0,stage,old,added:timeValue(base.savedAt),updated:timeValue(o.updatedAt)||timeValue(base.savedAt)}
      positions.set(o.id+'-'+k,original)
      // ops are newest first. Preserve the latest handoff status for replays.
      if(!rows.has(key))rows.set(key,decorate(original))
      for(const c of o.copies){
        if(c.item!==k||!c.pins?.length||!Number.isSafeInteger(c.version)||c.version<1)continue
        const fixed=o.sources?.[k],pin=c.pins[0]
        if(!fixed||fixed.source_revision!==i.sha256||fixed.source_id!==pin.place?.source_id||
           pin.place.source_revision!==i.sha256||pin.version!==c.version||!validHash(pin.locator?.result_sha256))continue
        const ref=resourceIdentity(s,o,k,c),added=timeValue(c.savedAt)
        const copy={...original,key:ref,form:'copy',copy:c,v:c.version,added,updated:timeValue(c.updatedAt)||added}
        rows.set(ref,decorate(copy))
        for(const [cursor,p] of c.pins.entries()){
          const id=p.place?.anchor_id
          if(!id||!s.notes?.[id]?.trim()||p.version!==c.version)continue
          const binding=shelf?.noted[id]?.ref
          if(binding&&binding!==ref)continue
          // Do not infer an old annotation's version from the newest copy.
          anchors.set(id,anchors.has(id)?null:{row:copy,cursor})
        }
      }
    }
  }
  for(const [id,note] of Object.entries(s.notes||{})){
    if(!note?.trim())continue
    const match=/^([0-9a-f]{32})-(\d+)-0-(\d+)$/.exec(id)
    const target=match?{row:positions.get(match[1]+'-'+match[2]),cursor:Number(match[3])}:anchors.get(id)
    if(!target?.row||!Number.isSafeInteger(target.cursor))continue
    const {row,cursor}=target,stamp=shelf?.noted[id]
    if(stamp&&stamp.ref!==row.key)continue
    const key='annotation/'+row.key+'/'+id
    rows.set(key,decorate({...row,key,form:'annotation',kind:'annotation',format:'批注',stage:'saved',note,cursor,
      name:note,parent:row.name,added:timeValue(stamp?.added),updated:timeValue(stamp?.updated)}))
  }
  return [...rows.values()]
}

export const resourceDefaults=Object.freeze({
  section:'all',group:'',q:'',kind:'',form:'',stage:'',days:0,tag:'',sort:'added',grouped:false
})
const normalizeSearch=value=>String(value).normalize('NFKC').toLowerCase().trim()
const compareText=new Intl.Collator('zh-CN',{numeric:true,sensitivity:'base'})
const bucket=r=>r.form==='copy'?1:0
export function resourcePage(s,query={},options={}){
  const q={...resourceDefaults,...query}
  const signature=JSON.stringify([s.seq,s.target?.workspace_id,s.target?.restore_epoch,q])
  const after=options.after
  ensure(!after||after.signature===signature,'资源有变化，请刷新后继续。')
  const now=after?.now??options.now??Date.now(),limit=options.limit??24
  ensure(Number.isSafeInteger(limit)&&limit>0,'请重新打开我的资源。')
  const terms=normalizeSearch(q.q).split(/\s+/).filter(Boolean)
  const members=new Set(s.resources?.groups.find(g=>g.id===q.group)?.members)
  const stamp=r=>resourceTime(r,q.sort)
  const list=localResources(s).filter(r=>{
    if(q.section==='stars'&&!r.star||q.section==='group'&&!members.has(r.key))return false
    // Sorting by added or updated time must not count as opening this version.
    if(q.section==='recent'&&!r.viewed)return false
    if(q.kind&&r.kind!==q.kind||q.form&&r.form!==q.form||q.stage&&r.stage!==q.stage)return false
    if(q.tag&&!r.tags.some(t=>normalizeSearch(t)===normalizeSearch(q.tag)))return false
    if(q.days&&(!stamp(r)||stamp(r)<now-q.days*86400000))return false
    if(!terms.length)return true
    const haystack=normalizeSearch([r.name,r.parent||'',r.i.name,...r.tags].join(' '))
    return terms.every(t=>haystack.includes(t))
  })
  list.sort((a,b)=>(q.grouped&&bucket(a)-bucket(b))||
    (q.sort==='title'?compareText.compare(a.name,b.name):stamp(b)-stamp(a))||
    (a.key<b.key?-1:a.key>b.key?1:0))
  let start=0
  if(after){
    start=1+list.findIndex(r=>r.key===after.key&&stamp(r)===after.time)
    ensure(start>0,'资源有变化，请刷新后继续。')
  }
  const items=list.slice(start,start+limit),last=items.at(-1)
  return {items,total:list.length,next:start+items.length<list.length?
    {signature,now,time:stamp(last),key:last.key}:null}
}

// Browser timestamps belong to this installation. They are never inferred
// from file modification dates, past clocks on the desktop or a fresh import
// of an identical packet.
export async function receiveLocal(s,data){
  const ack=data?.admission?.receipt||data?.receipt||data
  const o=ack?.operation_id&&s.ops.find(x=>x.id===ack.operation_id)
  const copy=()=>o?.copies?.find(c=>c.item===data.item&&c.version===data.version)
  const before=copy()?.pins.length||0,received=!!o?.ack,admitted=!!o?.sources
  const result=await receive(s,data)
  if(o&&!o.progress){
    if(received!==!!o.ack||admitted!==!!o.sources)o.updatedAt=Date.now()
    const current=copy()
    if(current&&current.pins.length>before){
      current.updatedAt=Date.now()
      if(!before)current.savedAt=current.updatedAt
    }
  }
  return result
}
