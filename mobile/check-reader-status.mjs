// Targeted source execution for the existing mobile reader's truthful
// status. A synthetic canvas/PDF object is not real browser or PDF decoding.
import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {runInNewContext} from 'node:vm'
const source=readFileSync(new URL('./app.js',import.meta.url),'utf8')
const from=source.indexOf('function reading(){'),to=source.indexOf('async function bookmark(){',from)
assert.ok(from>=0&&to>from)
const readerCode=source.slice(from,to)
function harness({kind='pdf',fallback='',withPdf=false,failPaint=false}={}){
  const i={kind,name:'fixture.'+kind,sha256:'a'.repeat(64),content_base64:'Zml4dHVyZQ=='}
  const reader={id:'fixture',k:0,v:0,cursor:0,entries:withPdf?[{locator:{page:1}}]:undefined,copy:null,fallback,note:''}
  const status={textContent:''}
  const canvas={clientWidth:240,getContext:()=>({})}
  const p={pageNumber:1,getViewport:({scale})=>({width:120*scale,height:160*scale}),render:()=>({promise:Promise.resolve(),cancel(){}})}
  const pdf=withPdf?{numPages:1,getPage:async()=>{if(failPaint)throw Error('fixture: page unavailable');return p}}:null
  const context={reader,pdf,renderId:0,renderTask:null,devicePixelRatio:1,
    opBy:()=>({items:[i]}),versions:()=>[],label:x=>({pdf:'PDF',srt:'字幕',note:'笔记',link:'链接'}[x.kind]),
    title:()=>i.name,ver:()=> '手机原件',esc:s=>String(s??''),
    text:()=> '本机原文夹具',at:()=> '第 1 页',clock:()=>'',icon:()=>'',ib:()=> '',
    btn:(a,t)=>'<button data-a="'+a+'">'+t+'</button>',stale:()=>false,
    $:q=>q==='main canvas'?canvas:q==='#pdfStatus'?status:null,
    ensure:(ok,msg)=>{if(!ok)throw Error(msg)}}
  runInNewContext(readerCode,context)
  return {reading:()=>context.reading(),paint:()=>context.paintPdf(),status}
}
test('raw PDF unable to open preserves original, does not claim it is readable',()=>{
  const {reading}=harness({fallback:'此设备不能显示这份 PDF。原件已保留，请在桌面打开。'})
  const html=reading()
  assert.match(html,/PDF · 本机原件/)
  assert.doesNotMatch(html,/本机可读|aria-label="PDF 原件"/)
  assert.match(html,/此设备不能显示这份 PDF/)
  assert.match(html,/另存原件/)
})
test('actual per-page status is pending then successful; header does not pre-claim readability',async()=>{
  const h=harness({withPdf:true})
  assert.match(h.reading(),/PDF · 本机原件/)
  assert.doesNotMatch(h.reading(),/本机可读/)
  assert.match(h.reading(),/id="pdfStatus" role="status">正在展示原件…/)
  await h.paint()
  assert.equal(h.status.textContent,'原件 · 第 1 / 1 页')
})
test('page rendering failure is explicit rather than contradicting the header',async()=>{
  const h=harness({withPdf:true,failPaint:true})
  assert.doesNotMatch(h.reading(),/本机可读/)
  await h.paint()
  assert.equal(h.status.textContent,'此页无法展示，请在桌面查看原件。')
})
test('unlocatable subtitles preserve original text without parsed readability claim',()=>{
  const html=harness({kind:'srt',fallback:'字幕无法定位。保留原文，请在桌面核对。'}).reading()
  assert.match(html,/字幕 · 本机原文/)
  assert.match(html,/字幕无法定位/)
  assert.match(html,/本机原文夹具/)
  assert.doesNotMatch(html,/本机可读/)
  assert.match(html,/另存原件/)
})
test('normal locally readable note and link keep existing user-facing status',()=>{
  for(const kind of ['note','link']){
    const html=harness({kind}).reading()
    assert.match(html,/本机可读/)
    assert.match(html,/本机原文夹具/)
  }
})
