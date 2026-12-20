import {spawn} from 'node:child_process'
import assert from 'node:assert/strict'
import {join} from 'node:path'
import {createHash,randomUUID} from 'node:crypto'
import {fileURLToPath} from 'node:url'
import {readFileSync,writeFileSync,mkdirSync} from 'node:fs'
const root=fileURLToPath(new URL('../',import.meta.url))
const lab='desk-'+Date.now()
const dir=join(root,'.project-local',lab)
mkdirSync(dir)
const proc=spawn(process.execPath,['mobile/desk.mjs',lab],{cwd:root,windowsHide:true})
let data=''
proc.stdout.setEncoding('utf8')
proc.stderr.pipe(process.stderr)
proc.stdout.on('data',text=>data+=text)
let start=0
async function prompt(s,response){
  const time=Date.now()
  while(!data.slice(start).includes(s)){
    if(Date.now()-time>10000)throw Error('prompt missing '+s+': '+data.slice(-280))
    await new Promise(r=>setTimeout(r,40))
  }
  const prev=data.slice(start)
  start=data.length
  if(response!==undefined)proc.stdin.write(response+'\n')
  return prev
}
const fileOf=(text)=>JSON.parse(readFileSync(text.match(/请手动将文件带回手机 (.*\.aaoshandoff)/)[1]))
const id=()=>randomUUID().replaceAll('-','')
const send=async packet=>{
  const path=join(dir,packet.operation_id+'.aaoshandoff')
  writeFileSync(path,JSON.stringify(packet))
  await prompt('拖入手机',path)
}
try{
  await prompt('请选择','1')
  const {target}=fileOf(await prompt('请选择','2'))
  const items=['https://example.org/','收藏记录','1\n00:00:01,000 --> 00:00:03,000\n风与海\n'].map((s,k)=>({name:['链接.txt','说明.txt','字幕.srt'][k],kind:['link','note','srt'][k],size:Buffer.byteLength(s),sha256:createHash('sha256').update(s).digest('hex'),content_base64:Buffer.from(s).toString('base64')}))
  const packet={format:'aaoshandoff/1',operation_id:id(),target,items,progress:null}
  await send(packet)
  const ack=fileOf(await prompt('请选择','3'))
  assert.equal(ack.state,'inbox')
  await prompt('输入序号','1')
  await prompt('输入“入库”','入库')
  const admission=fileOf(await prompt('请选择','4'))
  assert.equal(admission.sources.length,3)
  await prompt('输入序号','1')
  await prompt('输入序号','3')
  await prompt('输入已有解析版号','解析')
  const copy=fileOf(await prompt('请选择','2'))
  assert.equal(copy.pins[0].quote.trim(),'风与海')
  await send({...packet,operation_id:id(),items:[],progress:{pin:copy.pins[0],note:'重读'}})
  await prompt('请选择','5')
  await prompt('输入序号','1')
  await prompt('输入“继续”','继续')
  assert.match(await prompt('请选择','7'),/工作台续点已读回/)
  await prompt('输入序号','2')
  assert.deepEqual(fileOf(await prompt('请选择','6')),ack)
  await prompt('输入“撤销”','撤销')
  assert.equal(fileOf(await prompt('请选择','0')).format,'aaos.revoked/1')
  writeFileSync(join(dir,'desk.txt'),data)
  console.log('PASS',dir)
}finally{proc.stdin.end()}
