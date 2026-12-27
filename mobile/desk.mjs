// Friendly prompts over the same offline adapter. No sockets, extraction or shell execution.
import {createInterface} from 'node:readline/promises'
import {join} from 'node:path'
import {fileURLToPath} from 'node:url'
import {closeSync,fstatSync,mkdirSync,openSync,readSync,writeFileSync} from 'node:fs'
import {spawnSync} from 'node:child_process'
import {randomUUID} from 'node:crypto'
import {qaRoot} from './check-env.mjs'
const base=fileURLToPath(new URL('../',import.meta.url))
const lab=process.argv[2]||'manual'
const folder=join(qaRoot,'handoff-out')
mkdirSync(folder,{recursive:true})
const terminal=createInterface({input:process.stdin,output:process.stdout})
const ask=async s=>(await terminal.question(s+'  ')).trim()
const log=console.log
const safe=s=>JSON.stringify(s)
function core(...args){
  const r=spawnSync(process.execPath,[join(base,'mobile/core.mjs'),lab,...args],{encoding:'utf8',windowsHide:true,maxBuffer:16*1024*1024})
  if(r.error)throw r.error
  if(r.status!==0)throw Error(r.stderr.trim().slice(0,300))
  return JSON.parse(r.stdout)
}
function send(value){
  const name=[value.format.split('/')[0],randomUUID().slice(0,8)].join('-')+'.aaoshandoff'
  const path=join(folder,name)
  writeFileSync(path,JSON.stringify(value),{flag:'wx'})
  log('请手动将文件带回手机',path)
}
function at(l){
  if(!l)return '暂无可定位的续点'
  return l.type==='time'?'第 '+(l.cue_index+1)+' 条字幕 · '+l.start_ms+'–'+l.end_ms+' ms':safe(l.path)
}
async function select(rows,describe){
  rows.forEach((r,i)=>log(i+1,describe(r)))
  if(!rows.length){log('没有可选记录。');return}
  const n=Number(await ask('输入序号，直接回车取消'))
  if(Number.isInteger(n)&&n>0)return rows[n-1]
}
// This read-only request has identifiers only. Bound reading independently of file size changes.
function reconciliationRequest(path){
  // Only the old phone export name is supported here, never on the import path.
  if(!path.toLowerCase().endsWith('.aaoshandoff')&&!/(?:^|[/\\])[0-9a-f]{32}-reconcile\.json$/i.test(path))
    throw Error('请选择核查请求文件。')
  const file=openSync(path,'r')
  try{
    const limit=4096, buffer=Buffer.alloc(limit+1)
    if(!fstatSync(file).isFile())throw Error('请选择核查请求文件。')
    let total=0
    while(total<=limit){
      const n=readSync(file,buffer,total,buffer.length-total,null)
      if(!n)break
      total+=n
    }
    if(total>limit)throw Error('核查请求超过大小限制。')
    const v=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(buffer.subarray(0,total)))
    const keys=Object.keys(v??{}).sort().join(',')
    if(keys!=='format,operation_id,original_workspace_id,request_sha256'||v.format!=='aaos.reconcile-request/1'||
       ![v.operation_id,v.original_workspace_id].every(x=>typeof x==='string'&&/^[0-9a-f]{32}$/.test(x))||
       typeof v.request_sha256!=='string'||!/^[0-9a-f]{64}$/.test(v.request_sha256))
      throw Error('核查请求无效。请从手机重新导出。')
    return v
  }finally{closeSync(file)}
}
async function action(key){
  if(key==='1'){
    const file=core('target')
    log('工作区',file.target.workspace_id)
    return send(file)
  }
  if(key==='2'){
    const file=(await ask('拖入手机导出的 .aaoshandoff 文件或输入完整路径')).replace(/^"(.*)"$/,'$1')
    if(!file.toLowerCase().endsWith('.aaoshandoff'))return log('未选择交接包。')
    const ack=core('receive',file)
    log(ack.state==='candidate'?'续点已保留，请用选项 5 比较。':'收件成功，尚未入库。')
    return send(ack)
  }
  if(key==='6'){
    if(await ask('撤销当前交接标识？旧包将失效。输入“撤销”确认')==='撤销')send(core('revoke'))
    return
  }
  if(key==='8'){
    const path=(await ask('拖入手机导出的核查请求，直接回车取消')).replace(/^"(.*)"$/,'$1')
    if(!path)return
    const q=reconciliationRequest(path)
    const proof=core('reconcile',q.operation_id,q.original_workspace_id,q.request_sha256)
    log(proof.state==='present'?'当前隔离库仍有相同收件；没有重新导入。':'当前隔离库未找到该操作；没有重新导入。')
    return send(proof)
  }
  if(!['3','4','5','7'].includes(key))return
  const rows=core('list').filter(r=>r.active)
  if(key==='5'){
    const current=core('current')
    log('保留桌面续点可直接回车',at(current.locator))
    const candidate=await select(rows.filter(r=>r.progress),r=>{
      const {pin,note}=r.progress
      return ['手机 V'+pin.version,at(pin.locator),safe(pin.quote),safe(note),pin.place.source_id].join(' · ')
    })
    if(candidate&&await ask('把所选位置设为工作台续点？输入“继续”确认')==='继续'){
      const pin=candidate.progress.pin
      const saved=core('choose',pin.place.anchor_id,String(current.revision))
      const observed=core('current')
      if(observed.status!=='resumable'||observed.revision!==saved.revision||observed.place?.anchor_id!==pin.place.anchor_id)
        throw Error('所选续点已变化，请刷新桌面结果，未生成回件。')
      const receipt=core('receipt',candidate.operation_id)
      if(receipt.target.workspace_id!==observed.workspace_id||receipt.target.restore_epoch!==observed.restore_epoch)
        throw Error('工作区已变化，未生成续点回件。')
      log('工作台续点已读回',at(observed.locator))
      // Only return the selected phone candidate, not another desktop-only source.
      return send({format:'aaos.choice/1',receipt,selection:observed})
    }
    return
  }
  const row=await select(rows.filter(r=>key==='7'||(!r.progress&&r.admitted===(key==='4'))),
    r=>[r.operation_id.slice(0,8),r.progress?at(r.progress.pin.locator):r.items.map(i=>safe(i.name)).join(' · ')].join('   '))
  if(!row)return
  const op=row.operation_id
  if(key==='7')return send(core('receipt',op))
  if(key==='3'){
    row.items.forEach(i=>log(safe(i.name),i.size,'bytes',i.sha256))
    if(await ask('确认这批原件可以进入隔离资料库？输入“入库”确认')==='入库')send(core('admit',op))
    return
  }
  const item=await select(row.items,i=>safe(i.name))
  if(!item)return
  const index=String(row.items.indexOf(item))
  let v=await ask('输入已有解析版号（续段用 版号:已带回数量，如 1:64），或输入“解析”生成新版本。只支持文本 PDF 和 SRT')
  if(v==='解析'){
    v=String(core('parse',op,index).version)
    log('桌面解析完成 V'+v+'，内容待核对。')
  }
  const match=/^([1-9]\d*)(?::([1-9]\d*))?$/.exec(v)
  if(!match)return
  if(!match[2])return send(core('copy',op,index,match[1]))
  const fixed=core('copy',op,index,match[1])
  return send(core('copy-window',op,index,match[1],match[2],fixed.pins[0].locator.result_sha256))
}
log('星环 · 手机文件交接  /  隔离工作区',lab)
log('仅使用合成资料。本机未连接正式资料库。')
try{
  for(;;){
    log('\n1 工作区文件    2 接收手机包    3 确认入库    4 解析或取回副本\n5 选择续点      6 撤销交接      7 补发回执    8 恢复后查收件    0 退出')
    const key=await ask('请选择')
    if(!key||key==='0')break
    try{await action(key)}catch(e){log('操作未完成，请保留原包。',safe(e.message))}
  }
}finally{terminal.close()}
